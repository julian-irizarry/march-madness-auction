//! One socket: a snapshot, then events (live games) or season updates (drafted games),
//! with commands going the other way.

use std::sync::Arc;
use std::time::Duration;

use axum::extract::ws::{CloseFrame, Message, Utf8Bytes, WebSocket, WebSocketUpgrade};
use axum::extract::{Path, State};
use axum::http::HeaderMap;
use axum::response::Response;
use mma_core::{Actor, PlayerId, standings};
use tokio::sync::broadcast::{self, error::RecvError, error::TryRecvError};

use crate::App;
use crate::code::GameCode;
use crate::games::{Failure, Outbound, Watch};
use crate::http::{ApiError, ClientIp};
use crate::limits::Bucket;
use crate::protocol::{ClientMessage, ServerMessage, View};
use crate::seasons::SeasonUpdate;

const MAX_MESSAGE: usize = 4 * 1024;
/// Each socket reserves this up front; the default 128 KiB times thousands of sockets is the pod's memory.
const READ_BUFFER: usize = 8 * 1024;
const PING_EVERY: Duration = Duration::from_secs(30);
/// Messages refused for rate in a row before the socket is closed.
const MAX_STRIKES: u32 = 50;

/// Close codes: the server is restarting; the client broke the rules; something failed.
const GOING_AWAY: u16 = 1001;
const POLICY: u16 = 1008;
const INTERNAL: u16 = 1011;

pub async fn upgrade(
    State(app): State<App>,
    ClientIp(ip): ClientIp,
    Path(code): Path<String>,
    headers: HeaderMap,
    ws: WebSocketUpgrade,
) -> Result<Response, ApiError> {
    let code = GameCode::parse(&code).ok_or(ApiError::NotFound)?;
    app.limits
        .read
        .check(ip, app.clock.now())
        .map_err(ApiError::RateLimited)?;
    let guard = app
        .limits
        .sockets
        .open(ip)
        .ok_or(ApiError::RateLimited(1_000))?;
    // Answer 404 before upgrading, so a wrong code fails the way a page load would.
    app.games.view(&code).await?;
    let session = app.session(&code, &headers).await;
    let renewed = app.renew(&code, session.as_ref());
    let you = session.map(|s| s.player);
    let mut res = ws
        .max_message_size(MAX_MESSAGE)
        .max_frame_size(MAX_MESSAGE)
        .read_buffer_size(READ_BUFFER)
        .on_upgrade(move |socket| async move {
            let _guard = guard;
            let bucket = Bucket::full(app.limits.socket_burst, app.clock.now());
            Conn {
                app,
                code,
                you,
                socket,
                seq: 0,
                bucket,
                strikes: 0,
            }
            .run()
            .await;
        });
    res.headers_mut()
        .extend(renewed.map(|c| (axum::http::header::SET_COOKIE, c)));
    Ok(res)
}

struct Conn {
    app: App,
    code: GameCode,
    you: Option<PlayerId>,
    socket: WebSocket,
    /// The last event number this client has.
    seq: u64,
    bucket: Bucket,
    strikes: u32,
}

enum Feed {
    Live(broadcast::Receiver<Outbound>),
    Drafted {
        view: View,
        updates: broadcast::Receiver<Arc<SeasonUpdate>>,
    },
}

enum Item {
    Event(Result<Outbound, RecvError>),
    Season(Result<Arc<SeasonUpdate>, RecvError>),
}

impl Feed {
    async fn next(&mut self) -> Item {
        match self {
            Feed::Live(rx) => Item::Event(rx.recv().await),
            Feed::Drafted { updates, .. } => Item::Season(updates.recv().await),
        }
    }
}

/// What to do after handling something.
enum Flow {
    Go,
    Resync,
    Close,
}

impl Conn {
    async fn run(mut self) {
        let mut shutdown = self.app.shutdown_signal();
        let mut ping = tokio::time::interval(PING_EVERY);
        ping.reset();
        'attach: loop {
            let Some(mut feed) = self.attach().await else {
                break;
            };
            loop {
                let flow = tokio::select! {
                    msg = self.socket.recv() => match msg {
                        Some(Ok(Message::Text(text))) => self.on_text(&text, &mut feed).await,
                        Some(Ok(Message::Binary(_))) => self.error(None, "bad_message").await,
                        Some(Ok(Message::Ping(_) | Message::Pong(_))) => Flow::Go,
                        Some(Ok(Message::Close(_)) | Err(_)) | None => Flow::Close,
                    },
                    item = feed.next() => self.on_feed(item, &feed).await,
                    _ = ping.tick() => self.send(Message::Ping(Default::default())).await,
                    _ = crate::stopping(&mut shutdown) => {
                        self.close(GOING_AWAY, "server restarting").await;
                        Flow::Close
                    }
                };
                match flow {
                    Flow::Go => {}
                    Flow::Resync => continue 'attach,
                    Flow::Close => break 'attach,
                }
            }
        }
    }

    /// Sends a snapshot and returns what follows it.
    async fn attach(&mut self) -> Option<Feed> {
        let watched = self.app.games.watch(&self.code).await;
        let (view, feed) = match watched {
            Ok(Watch::Live(view, rx)) => (view, Feed::Live(rx)),
            Ok(Watch::Drafted(view)) => {
                // Subscribed before the snapshot, so no update falls between them.
                let updates = self.app.seasons.subscribe();
                (view.clone(), Feed::Drafted { view, updates })
            }
            Err(_) => {
                self.close(INTERNAL, "game unavailable").await;
                return None;
            }
        };
        self.seq = view.seq;
        let snapshot = self.app.snapshot(&view, self.you).await;
        match self.send(Message::Text(snapshot.into())).await {
            Flow::Go => Some(feed),
            _ => None,
        }
    }

    async fn on_feed(&mut self, item: Item, feed: &Feed) -> Flow {
        match item {
            Item::Event(Ok(out)) => self.forward(out).await,
            // Too far behind, or the auction ended and the task stopped.
            Item::Event(Err(_)) => Flow::Resync,
            Item::Season(Ok(update)) => {
                let Feed::Drafted { view, .. } = feed else {
                    return Flow::Go;
                };
                if update.year != view.year {
                    return Flow::Go;
                }
                self.season(view, &update.tournament.results(), &update.changed)
                    .await
            }
            Item::Season(Err(RecvError::Lagged(_))) => {
                let Feed::Drafted { view, .. } = feed else {
                    return Flow::Go;
                };
                match self.app.seasons.get(view.year).await {
                    Ok(t) => {
                        let all: Vec<_> = t.matches.values().cloned().collect();
                        self.season(view, &t.results(), &all).await
                    }
                    Err(_) => Flow::Go,
                }
            }
            Item::Season(Err(RecvError::Closed)) => Flow::Close,
        }
    }

    async fn season(
        &mut self,
        view: &View,
        results: &[mma_core::MatchResult],
        changed: &[mma_tournament::Match],
    ) -> Flow {
        let msg = ServerMessage::Season {
            now: self.app.clock.now(),
            year: view.year,
            matches: changed,
            standings: standings(&view.game, &view.field, results),
        };
        self.send(Message::Text(msg.to_json().into())).await
    }

    async fn forward(&mut self, out: Outbound) -> Flow {
        if out.seq <= self.seq {
            return Flow::Go;
        }
        if out.seq != self.seq + 1 {
            return Flow::Resync;
        }
        self.seq = out.seq;
        self.send(Message::Text(out.text)).await
    }

    async fn on_text(&mut self, text: &Utf8Bytes, feed: &mut Feed) -> Flow {
        let parsed = serde_json::from_str::<ClientMessage>(text.as_str());
        let req = parsed.as_ref().ok().and_then(|m| m.req);
        let limits = &self.app.limits;
        let allowed = self.bucket.take(
            self.app.clock.now(),
            f64::from(limits.socket_burst),
            limits.socket_every as f64,
        );
        if allowed.is_err() {
            self.strikes += 1;
            if self.strikes > MAX_STRIKES {
                self.close(POLICY, "too many messages").await;
                return Flow::Close;
            }
            return self.error(req, "rate_limited").await;
        }
        self.strikes = 0;
        let Ok(msg) = parsed else {
            return self.error(None, "bad_message").await;
        };
        let Some(command) = msg.cmd.into_command() else {
            return Flow::Resync;
        };
        let actor = self.you.map_or(Actor::Guest, Actor::Player);
        match self.app.games.command(&self.code, actor, command).await {
            Ok(Some(seq)) => {
                // The task broadcasts before it answers, so the events are already queued:
                // send them first, so the client has them when it reads the ack.
                let mut flow = Flow::Go;
                if let Feed::Live(rx) = feed {
                    while self.seq < seq {
                        flow = match rx.try_recv() {
                            Ok(out) => self.forward(out).await,
                            Err(TryRecvError::Empty) => break,
                            Err(_) => Flow::Resync,
                        };
                        if !matches!(flow, Flow::Go) {
                            break;
                        }
                    }
                }
                match self
                    .send_msg(&ServerMessage::Ack {
                        req,
                        seq: Some(seq),
                    })
                    .await
                {
                    Flow::Go => flow,
                    other => other,
                }
            }
            Ok(None) => self.send_msg(&ServerMessage::Ack { req, seq: None }).await,
            Err(Failure::Rejected(reject)) => {
                self.send_msg(&ServerMessage::Reject {
                    req,
                    reject: &reject,
                })
                .await
            }
            Err(_) => self.error(req, "unavailable").await,
        }
    }

    async fn error(&mut self, req: Option<u32>, error: &'static str) -> Flow {
        self.send_msg(&ServerMessage::Error { req, error }).await
    }

    async fn send_msg(&mut self, msg: &ServerMessage<'_>) -> Flow {
        self.send(Message::Text(msg.to_json().into())).await
    }

    async fn send(&mut self, msg: Message) -> Flow {
        match self.socket.send(msg).await {
            Ok(()) => Flow::Go,
            Err(_) => Flow::Close,
        }
    }

    async fn close(&mut self, code: u16, reason: &'static str) {
        let frame = CloseFrame {
            code,
            reason: reason.into(),
        };
        let _ = self.socket.send(Message::Close(Some(frame))).await;
    }
}
