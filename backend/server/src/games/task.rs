//! The task that owns one lobby or auction: it decides commands one at a time, saves
//! the events, then applies and broadcasts them, and runs the lot clock.

use std::sync::Arc;

use mma_core::{Actor, Command, Envelope, Event, Field, Game, Millis, Phase, PlayerId};
use tokio::sync::{broadcast, mpsc, oneshot, watch};
use tracing::{error, info, warn};

use super::{Failure, Joined, Outbound};
use crate::clock::Clock;
use crate::code::{GameCode, Token};
use crate::protocol::{ServerMessage, View};
use crate::store::{Store, StoredGame};

/// A lobby or auction with no message and nobody watching this long stops its task.
const IDLE: Millis = 10 * 60_000;
const SNAPSHOT_EVERY: u64 = 200;
const MAILBOX: usize = 64;
const BROADCAST: usize = 256;

pub(super) enum Msg {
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

/// The registry's way to reach a task: its mailbox.
#[derive(Clone)]
pub(super) struct Handle {
    pub(super) tx: mpsc::Sender<Msg>,
}

impl Handle {
    pub(super) async fn ask<T>(
        &self,
        msg: impl FnOnce(oneshot::Sender<T>) -> Msg,
    ) -> Result<T, Failure> {
        let (reply, answer) = oneshot::channel();
        self.tx.send(msg(reply)).await.map_err(|_| Failure::Gone)?;
        answer.await.map_err(|_| Failure::Gone)
    }
}

pub(super) struct Task {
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
    /// Past this many events only the clock may add more, so spam can't grow a game.
    max_events: u64,
}

impl Task {
    pub(super) fn spawn(
        code: GameCode,
        stored: StoredGame,
        store: Store,
        clock: Clock,
        shutdown: watch::Receiver<bool>,
        max_events: u64,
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
            max_events,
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
        if actor != Actor::Server {
            self.room()?;
        }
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
        self.room()?;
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

    fn room(&self) -> Result<(), Failure> {
        if self.seq < self.max_events {
            return Ok(());
        }
        warn!(game = %self.code, events = self.seq, "event cap reached");
        Err(Failure::Busy)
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
