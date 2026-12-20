//! One task per live game, and the registry that finds or wakes them.
//!
//! A lobby or auction has a task that owns its state. Every change goes through the
//! task's mailbox, is written to the store, then broadcast, so commands are decided one
//! at a time and nobody sees an event that isn't saved. When the auction ends the task
//! stops: a drafted game is read-only, served from the store and a cache.

mod task;

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use axum::extract::ws::Utf8Bytes;
use mma_core::{Actor, Command, Envelope, Event, Field, Game, Phase, PlayerId, Reject};
use tokio::sync::{broadcast, watch};
use tracing::{error, info, warn};

use crate::clock::Clock;
use crate::code::{GameCode, Token};
use crate::limits::GameCaps;
use crate::protocol::View;
use crate::store::{Store, StoredGame};
use task::{Handle, Msg, Task};

/// Why a request to a game didn't produce events.
#[derive(Debug)]
pub enum Failure {
    Rejected(Reject),
    NotFound,
    /// The store failed; nothing changed.
    Storage,
    /// Too many live games, or the server is stopping.
    Busy,
    /// The task stopped before answering; the registry retries.
    Gone,
}

/// An event as every socket sends it, serialized once.
#[derive(Clone)]
pub struct Outbound {
    pub seq: u64,
    pub text: Utf8Bytes,
}

pub struct Joined {
    pub player: PlayerId,
    pub token: Token,
}

pub enum Watch {
    Live(View, broadcast::Receiver<Outbound>),
    Drafted(View),
}

const DRAFTED_CACHE: usize = 1_000;

/// Finds games by code, starting a task for a lobby or auction when none is running.
pub struct Games {
    store: Store,
    clock: Clock,
    shutdown: watch::Receiver<bool>,
    caps: GameCaps,
    live: Mutex<HashMap<GameCode, Handle>>,
    drafted: Mutex<HashMap<GameCode, View>>,
}

enum Found {
    Live(Handle),
    Drafted(View),
}

/// Attempts at a request whose task stops while it is queued.
const ATTEMPTS: usize = 3;

impl Games {
    pub fn new(
        store: Store,
        clock: Clock,
        shutdown: watch::Receiver<bool>,
        caps: GameCaps,
    ) -> Self {
        Games {
            store,
            clock,
            shutdown,
            caps,
            live: Mutex::new(HashMap::new()),
            drafted: Mutex::new(HashMap::new()),
        }
    }

    /// Stores a new game and starts its task. The host is player 0.
    pub async fn create(
        &self,
        year: i32,
        field: Field,
        created: Event,
    ) -> Result<(GameCode, Token), Failure> {
        if self.live_count() >= self.caps.live || *self.shutdown.borrow() {
            return Err(Failure::Busy);
        }
        match self.store.count_lobbies().await {
            Ok(n) if n >= self.caps.lobbies => {
                warn!(lobbies = n, "lobby cap reached");
                return Err(Failure::Busy);
            }
            Ok(_) => {}
            Err(e) => {
                error!(error = %e, "can't count lobbies");
                return Err(Failure::Storage);
            }
        }
        let game = Game::from_created(&created).ok_or(Failure::Storage)?;
        let token = Token::new();
        let at = self.clock.now();
        for _ in 0..5 {
            let code = GameCode::random();
            let stored = self
                .store
                .create_game(&code, year, &field, &created, at, &token.hash())
                .await;
            match stored {
                Ok(true) => {
                    info!(game = %code, year, "game created");
                    let stored = StoredGame {
                        year,
                        field,
                        game,
                        seq: 1,
                    };
                    let handle = Task::spawn(
                        code.clone(),
                        stored,
                        self.store.clone(),
                        self.clock.clone(),
                        self.shutdown.clone(),
                        self.caps.events,
                    );
                    self.live.lock().unwrap().insert(code.clone(), handle);
                    return Ok((code, token));
                }
                Ok(false) => continue,
                Err(e) => {
                    error!(error = %e, "can't create a game");
                    return Err(Failure::Storage);
                }
            }
        }
        Err(Failure::Busy)
    }

    pub async fn command(
        &self,
        code: &GameCode,
        actor: Actor,
        command: Command,
    ) -> Result<Option<u64>, Failure> {
        for _ in 0..ATTEMPTS {
            match self.find(code).await? {
                Found::Live(h) => {
                    let command = command.clone();
                    match h
                        .ask(|reply| Msg::Command {
                            actor,
                            command,
                            reply,
                        })
                        .await
                    {
                        Ok(result) => return result,
                        Err(_) => continue,
                    }
                }
                // Core gives the right refusal for a finished game.
                Found::Drafted(view) => {
                    let at = self.clock.now();
                    return match view.game.decide(&Envelope { actor, at, command }) {
                        Err(reject) => Err(Failure::Rejected(reject)),
                        Ok(_) => Ok(None),
                    };
                }
            }
        }
        Err(Failure::Busy)
    }

    pub async fn join(&self, code: &GameCode, name: &str) -> Result<Joined, Failure> {
        for _ in 0..ATTEMPTS {
            match self.find(code).await? {
                Found::Live(h) => {
                    let name = name.to_string();
                    match h.ask(|reply| Msg::Join { name, reply }).await {
                        Ok(Err(Failure::Gone)) | Err(_) => continue,
                        Ok(result) => return result,
                    }
                }
                Found::Drafted(_) => return Err(Failure::Rejected(Reject::NotInLobby)),
            }
        }
        Err(Failure::Busy)
    }

    /// The game now, and for a live one a feed of every event after it.
    pub async fn watch(&self, code: &GameCode) -> Result<Watch, Failure> {
        for _ in 0..ATTEMPTS {
            match self.find(code).await? {
                Found::Live(h) => match h.ask(|reply| Msg::Watch { reply }).await {
                    Ok((view, rx)) => return Ok(Watch::Live(view, rx)),
                    Err(_) => continue,
                },
                Found::Drafted(view) => return Ok(Watch::Drafted(view)),
            }
        }
        Err(Failure::Busy)
    }

    pub async fn view(&self, code: &GameCode) -> Result<View, Failure> {
        for _ in 0..ATTEMPTS {
            match self.find(code).await? {
                Found::Live(h) => match h.ask(|reply| Msg::View { reply }).await {
                    Ok(view) => return Ok(view),
                    Err(_) => continue,
                },
                Found::Drafted(view) => return Ok(view),
            }
        }
        Err(Failure::Busy)
    }

    /// Starts the task of every auction that was running when the server last stopped.
    pub async fn resume(&self) -> Result<usize, Failure> {
        let codes = self.store.games_in_auction().await.map_err(|e| {
            error!(error = %e, "can't list running auctions");
            Failure::Storage
        })?;
        for code in &codes {
            if let Err(e) = self.find(code).await {
                warn!(game = %code, error = ?e, "can't resume the auction");
            }
        }
        Ok(codes.len())
    }

    /// Waits for every task to stop, after the shutdown signal.
    pub async fn stopped(&self) {
        let handles: Vec<Handle> = self.live.lock().unwrap().drain().map(|(_, h)| h).collect();
        for h in handles {
            h.tx.closed().await;
        }
    }

    fn live_count(&self) -> usize {
        let mut live = self.live.lock().unwrap();
        live.retain(|_, h| !h.tx.is_closed());
        live.len()
    }

    async fn find(&self, code: &GameCode) -> Result<Found, Failure> {
        if let Some(h) = self.live.lock().unwrap().get(code)
            && !h.tx.is_closed()
        {
            return Ok(Found::Live(h.clone()));
        }
        if let Some(view) = self.drafted.lock().unwrap().get(code) {
            return Ok(Found::Drafted(view.clone()));
        }
        let stored = self
            .store
            .load_game(code)
            .await
            .map_err(|e| {
                error!(game = %code, error = %e, "can't load a game");
                Failure::Storage
            })?
            .ok_or(Failure::NotFound)?;
        if let Phase::Drafted { .. } = stored.game.phase {
            let view = View {
                code: code.clone(),
                year: stored.year,
                seq: stored.seq,
                game: Arc::new(stored.game),
                field: Arc::new(stored.field),
            };
            let mut drafted = self.drafted.lock().unwrap();
            if drafted.len() >= DRAFTED_CACHE {
                drafted.clear();
            }
            drafted.insert(code.clone(), view.clone());
            return Ok(Found::Drafted(view));
        }
        if *self.shutdown.borrow() {
            return Err(Failure::Busy);
        }
        let mut live = self.live.lock().unwrap();
        live.retain(|_, h| !h.tx.is_closed());
        // Someone else may have started it while this one was loading.
        if let Some(h) = live.get(code) {
            return Ok(Found::Live(h.clone()));
        }
        if live.len() >= self.caps.live {
            return Err(Failure::Busy);
        }
        let handle = Task::spawn(
            code.clone(),
            stored,
            self.store.clone(),
            self.clock.clone(),
            self.shutdown.clone(),
            self.caps.events,
        );
        live.insert(code.clone(), handle.clone());
        Ok(Found::Live(handle))
    }
}
