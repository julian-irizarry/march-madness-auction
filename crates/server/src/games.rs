//! One task per live game, and the registry that finds or wakes them.
//!
//! A lobby or auction has a task that owns its state. Every change goes through the
//! task's mailbox, is written to the store, then broadcast, so commands are decided one
//! at a time and nobody sees an event that isn't saved. When the auction ends the task
//! stops: a drafted game is read-only, served from the store and a cache.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use axum::extract::ws::Utf8Bytes;
use mma_core::{Actor, Command, Envelope, Event, Field, Game, Millis, Phase, PlayerId, Reject};
use tokio::sync::{broadcast, mpsc, oneshot, watch};
use tracing::{error, info, warn};

use crate::clock::Clock;
use crate::code::{GameCode, Token};
use crate::protocol::{ServerMessage, View};
use crate::store::{Store, StoredGame};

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

/// A lobby or auction with no message and nobody watching this long stops its task.
const IDLE: Millis = 10 * 60_000;
const SNAPSHOT_EVERY: u64 = 200;
const MAILBOX: usize = 64;
const BROADCAST: usize = 256;
const DRAFTED_CACHE: usize = 1_000;

enum Msg {
    Command {
        actor: Actor,
        command: Command,
        reply: oneshot::Sender<Result<Option<u64>, Failure>>,
    },
    Join {
        name: String,
        reply: oneshot::Sender<Result<Joined, Failure>>,
    },
    Watch {
        reply: oneshot::Sender<(View, broadcast::Receiver<Outbound>)>,
    },
    View {
        reply: oneshot::Sender<View>,
    },
}

#[derive(Clone)]
struct Handle {
    tx: mpsc::Sender<Msg>,
}

impl Handle {
    async fn ask<T>(&self, msg: impl FnOnce(oneshot::Sender<T>) -> Msg) -> Result<T, Failure> {
        let (reply, answer) = oneshot::channel();
        self.tx.send(msg(reply)).await.map_err(|_| Failure::Gone)?;
        answer.await.map_err(|_| Failure::Gone)
    }
}

struct Task {
    code: GameCode,
    year: i32,
    field: Arc<Field>,
    game: Game,
    seq: u64,
    /// The state as last handed out, until the next event.
    shared: Option<Arc<Game>>,
    since_snapshot: u64,
    store: Store,
    clock: Clock,
    events: broadcast::Sender<Outbound>,
    /// After a failed write, the clock waits until this before trying again.
    hold_until: Millis,
}

impl Task {
    fn spawn(
        code: GameCode,
        stored: StoredGame,
        store: Store,
        clock: Clock,
        shutdown: watch::Receiver<bool>,
    ) -> Handle {
        let (tx, rx) = mpsc::channel(MAILBOX);
        let task = Task {
            code,
            year: stored.year,
            field: Arc::new(stored.field),
            game: stored.game,
            seq: stored.seq,
            shared: None,
            since_snapshot: 0,
            store,
            clock,
            events: broadcast::channel(BROADCAST).0,
            hold_until: 0,
        };
        tokio::spawn(task.run(rx, shutdown));
        Handle { tx }
    }

    async fn run(mut self, mut rx: mpsc::Receiver<Msg>, mut shutdown: watch::Receiver<bool>) {
        if let Err(e) = self.command(Actor::Server, Command::Recover).await {
            warn!(game = %self.code, error = ?e, "can't restart the clock");
        }
        let clock = self.clock.clone();
        let mut last_active = clock.now();
        while !matches!(self.game.phase, Phase::Drafted { .. }) {
            let wake = self.game.next_wakeup().map(|at| at.max(self.hold_until));
            tokio::select! {
                msg = rx.recv() => match msg {
                    Some(msg) => {
                        last_active = clock.now();
                        self.handle(msg).await;
                    }
                    None => break,
                },
                _ = clock.sleep_until(wake.unwrap_or(Millis::MAX)), if wake.is_some() => {
                    if let Err(Failure::Storage) = self.command(Actor::Server, Command::Tick).await {
                        self.hold_until = clock.now() + 1_000;
                    }
                }
                _ = clock.sleep_until(last_active + IDLE), if wake.is_none() => {
                    if self.events.receiver_count() == 0 {
                        break;
                    }
                    last_active = clock.now();
                }
                _ = crate::stopping(&mut shutdown) => break,
            }
        }
        // Whatever is still queued was never decided, so the sender may safely retry.
        rx.close();
        while let Some(msg) = rx.recv().await {
            if let Msg::Command { reply, .. } = msg {
                let _ = reply.send(Err(Failure::Gone));
            } else if let Msg::Join { reply, .. } = msg {
                let _ = reply.send(Err(Failure::Gone));
            }
        }
        if self.since_snapshot > 0 {
            self.snapshot().await;
        }
    }

    async fn handle(&mut self, msg: Msg) {
        match msg {
            Msg::Command {
                actor,
                command,
                reply,
            } => {
                let _ = reply.send(self.command(actor, command).await);
            }
            Msg::Join { name, reply } => {
                let _ = reply.send(self.join(name).await);
            }
            Msg::Watch { reply } => {
                let _ = reply.send((self.view(), self.events.subscribe()));
            }
            Msg::View { reply } => {
                let _ = reply.send(self.view());
            }
        }
    }

    fn view(&mut self) -> View {
        let game = self
            .shared
            .get_or_insert_with(|| Arc::new(self.game.clone()))
            .clone();
        View {
            code: self.code.clone(),
            year: self.year,
            seq: self.seq,
            game,
            field: self.field.clone(),
        }
    }

    async fn command(&mut self, actor: Actor, command: Command) -> Result<Option<u64>, Failure> {
        let at = self.clock.now();
        let events = self
            .game
            .decide(&Envelope { actor, at, command })
            .map_err(Failure::Rejected)?;
        if events.is_empty() {
            return Ok(None);
        }
        self.commit(at, &events, None).await?;
        Ok(Some(self.seq))
    }

    async fn join(&mut self, name: String) -> Result<Joined, Failure> {
        let at = self.clock.now();
        let command = Command::Join { name };
        let events = self
            .game
            .decide(&Envelope {
                actor: Actor::Guest,
                at,
                command,
            })
            .map_err(Failure::Rejected)?;
        let Some(&Event::PlayerJoined { player, .. }) = events.first() else {
            return Err(Failure::Storage);
        };
        let token = Token::new();
        self.commit(at, &events, Some((&token.hash(), player)))
            .await?;
        Ok(Joined { player, token })
    }

    /// Saves events, then applies and broadcasts them. A failed save changes nothing.
    async fn commit(
        &mut self,
        at: Millis,
        events: &[Event],
        session: Option<(&[u8; 32], PlayerId)>,
    ) -> Result<(), Failure> {
        if let Err(e) = self
            .store
            .append(&self.code, self.seq + 1, at, events, session)
            .await
        {
            error!(game = %self.code, error = %e, "can't save events");
            return Err(Failure::Storage);
        }
        self.shared = None;
        let now = self.clock.now();
        for event in events {
            self.game.apply(event);
            self.seq += 1;
            self.since_snapshot += 1;
            let text = ServerMessage::Event {
                seq: self.seq,
                now,
                event,
            }
            .to_json();
            let _ = self.events.send(Outbound {
                seq: self.seq,
                text: text.into(),
            });
            match event {
                Event::AuctionStarted { .. } => {
                    info!(game = %self.code, players = self.game.players.len(), "auction started")
                }
                Event::AuctionEnded { .. } => info!(game = %self.code, "auction ended"),
                _ => {}
            }
        }
        if self.since_snapshot >= SNAPSHOT_EVERY || matches!(self.game.phase, Phase::Drafted { .. })
        {
            self.snapshot().await;
        }
        Ok(())
    }

    async fn snapshot(&mut self) {
        match self
            .store
            .save_snapshot(&self.code, self.seq, &self.game)
            .await
        {
            Ok(()) => self.since_snapshot = 0,
            Err(e) => warn!(game = %self.code, error = %e, "can't save a snapshot"),
        }
    }
}

/// Finds games by code, starting a task for a lobby or auction when none is running.
pub struct Games {
    store: Store,
    clock: Clock,
    shutdown: watch::Receiver<bool>,
    max_live: usize,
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
        max_live: usize,
    ) -> Self {
        Games {
            store,
            clock,
            shutdown,
            max_live,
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
        if self.live_count() >= self.max_live || *self.shutdown.borrow() {
            return Err(Failure::Busy);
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
        if live.len() >= self.max_live {
            return Err(Failure::Busy);
        }
        let handle = Task::spawn(
            code.clone(),
            stored,
            self.store.clone(),
            self.clock.clone(),
            self.shutdown.clone(),
        );
        live.insert(code.clone(), handle.clone());
        Ok(Found::Live(handle))
    }
}
