//! The auction server.
//!
//! HTTP creates and joins games and hands out the session cookie; a WebSocket per
//! browser carries commands up and numbered events down. Each lobby or auction runs in
//! its own task (`games`), writing every event to SQLite (`store`) before anyone sees
//! it. One poller keeps the tournament current (`seasons`), and drafted games push new
//! standings as results arrive.

pub mod clock;
pub mod code;
pub mod config;
pub mod games;
pub mod http;
pub mod limits;
pub mod protocol;
pub mod seasons;
pub mod store;
mod ws;

use std::ops::Deref;
use std::path::Path;
use std::sync::Arc;

use axum::Router;
use axum::http::HeaderValue;
use axum::http::header::{REFERRER_POLICY, X_CONTENT_TYPE_OPTIONS, X_FRAME_OPTIONS};
use mma_core::Millis;
use mma_tournament::Source;
use tokio::sync::watch;
use tokio::task::JoinHandle;
use tower_http::services::{ServeDir, ServeFile};
use tower_http::set_header::SetResponseHeaderLayer;
use tracing::{error, info};

pub use clock::Clock;
pub use config::Config;
pub use limits::Limits;
pub use store::{Store, StoreError};

use games::Games;
use seasons::Seasons;

/// Lobbies untouched this long are deleted.
const LOBBY_TTL: Millis = 14 * 24 * 60 * 60_000;
const SWEEP_EVERY: Millis = 60 * 60_000;

/// Everything a request handler needs, cheap to clone.
#[derive(Clone)]
pub struct App(Arc<Inner>);

pub struct Inner {
    pub config: Config,
    pub clock: Clock,
    pub store: Store,
    pub games: Games,
    pub seasons: Seasons,
    pub limits: Limits,
    shutdown: watch::Sender<bool>,
}

impl Deref for App {
    type Target = Inner;

    fn deref(&self) -> &Inner {
        &self.0
    }
}

impl App {
    /// Builds the app and restarts the clock of every auction that was running.
    pub async fn start(config: Config, store: Store, clock: Clock, limits: Limits) -> Self {
        let shutdown = watch::Sender::new(false);
        let games = Games::new(
            store.clone(),
            clock.clone(),
            shutdown.subscribe(),
            limits.live_games,
        );
        let seasons = Seasons::new(store.clone(), clock.clone(), config.season);
        let app = App(Arc::new(Inner {
            config,
            clock,
            store,
            games,
            seasons,
            limits,
            shutdown,
        }));
        match app.games.resume().await {
            Ok(0) => {}
            Ok(n) => info!(auctions = n, "resumed running auctions"),
            Err(e) => error!(error = ?e, "can't resume auctions"),
        }
        app
    }

    /// The API under `/api`, and the built frontend for every other path when given.
    pub fn router(&self, frontend: Option<&Path>) -> Router {
        let mut router = Router::new().nest("/api", http::api(self.clone()));
        if let Some(dir) = frontend {
            let spa = ServeDir::new(dir).fallback(ServeFile::new(dir.join("index.html")));
            router = router.fallback_service(spa);
        }
        router
            .layer(SetResponseHeaderLayer::if_not_present(
                X_CONTENT_TYPE_OPTIONS,
                HeaderValue::from_static("nosniff"),
            ))
            .layer(SetResponseHeaderLayer::if_not_present(
                X_FRAME_OPTIONS,
                HeaderValue::from_static("DENY"),
            ))
            .layer(SetResponseHeaderLayer::if_not_present(
                REFERRER_POLICY,
                HeaderValue::from_static("same-origin"),
            ))
    }

    pub fn spawn_poller<S: Source + Send + Sync + 'static>(&self, source: S) -> JoinHandle<()> {
        let app = self.clone();
        tokio::spawn(async move {
            seasons::poll(
                &app.seasons,
                source,
                app.clock.clone(),
                app.shutdown_signal(),
            )
            .await;
        })
    }

    /// Deletes abandoned lobbies every hour.
    pub fn spawn_sweeper(&self) -> JoinHandle<()> {
        let app = self.clone();
        tokio::spawn(async move {
            let mut shutdown = app.shutdown_signal();
            loop {
                match app
                    .store
                    .delete_stale_lobbies(app.clock.now() - LOBBY_TTL)
                    .await
                {
                    Ok(0) => {}
                    Ok(n) => info!(lobbies = n, "deleted abandoned lobbies"),
                    Err(e) => error!(error = %e, "can't delete abandoned lobbies"),
                }
                tokio::select! {
                    _ = app.clock.sleep_until(app.clock.now() + SWEEP_EVERY) => {}
                    _ = crate::stopping(&mut shutdown) => return,
                }
            }
        })
    }

    pub fn shutdown_signal(&self) -> watch::Receiver<bool> {
        self.shutdown.subscribe()
    }

    /// Closes every socket and waits for the game tasks to stop. Events are already
    /// saved, so a restart picks up where this left off.
    pub async fn stop(&self) {
        self.shutdown.send_replace(true);
        self.games.stopped().await;
        self.store.close().await;
    }
}

/// Resolves once the shutdown signal is set.
pub(crate) async fn stopping(shutdown: &mut watch::Receiver<bool>) {
    let _ = shutdown.wait_for(|stop| *stop).await;
}
