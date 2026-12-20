//! Tournament seasons, shared by every game, and the one poller that keeps them fresh.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use mma_core::Millis;
use mma_tournament::model::POLL_OFF_SEASON;
use mma_tournament::time::season_for;
use mma_tournament::{Match, Source, Tournament, retry_delay};
use tokio::sync::{broadcast, watch};
use tracing::{error, info, warn};

use crate::clock::Clock;
use crate::store::{Store, StoreResult};

/// What changed in a season after a poll.
pub struct SeasonUpdate {
    pub year: i32,
    pub tournament: Arc<Tournament>,
    pub changed: Vec<Match>,
}

pub struct Seasons {
    store: Store,
    clock: Clock,
    fixed: Option<i32>,
    years: Mutex<HashMap<i32, Arc<Tournament>>>,
    updates: broadcast::Sender<Arc<SeasonUpdate>>,
}

/// Years the API answers for, which also bounds the cache.
pub const YEARS: std::ops::RangeInclusive<i32> = 2000..=2100;

impl Seasons {
    pub fn new(store: Store, clock: Clock, fixed: Option<i32>) -> Self {
        Seasons {
            store,
            clock,
            fixed,
            years: Mutex::new(HashMap::new()),
            updates: broadcast::channel(16).0,
        }
    }

    /// The season new games are for: the pinned year, or the coming (or just-ended) March.
    pub fn current_year(&self) -> i32 {
        self.fixed.unwrap_or_else(|| season_for(self.clock.now()))
    }

    /// The season practice games use: the one before the current one.
    pub fn practice_year(&self) -> i32 {
        self.current_year() - 1
    }

    pub async fn current(&self) -> StoreResult<Arc<Tournament>> {
        self.get(self.current_year()).await
    }

    pub async fn get(&self, year: i32) -> StoreResult<Arc<Tournament>> {
        if let Some(t) = self.years.lock().unwrap().get(&year) {
            return Ok(t.clone());
        }
        let mut tournament = Tournament::new(year);
        tournament.update(self.store.load_matches(year).await?);
        Ok(self
            .years
            .lock()
            .unwrap()
            .entry(year)
            .or_insert_with(|| Arc::new(tournament))
            .clone())
    }

    pub fn subscribe(&self) -> broadcast::Receiver<Arc<SeasonUpdate>> {
        self.updates.subscribe()
    }

    /// Takes the source's copy of a season; saves and announces what changed.
    pub async fn update(&self, year: i32, matches: Vec<Match>) -> StoreResult<usize> {
        let mut tournament = (*self.get(year).await?).clone();
        let changed = tournament.update(matches);
        if changed.is_empty() {
            return Ok(0);
        }
        self.store.save_matches(year, &changed).await?;
        let tournament = Arc::new(tournament);
        self.years.lock().unwrap().insert(year, tournament.clone());
        let n = changed.len();
        let _ = self.updates.send(Arc::new(SeasonUpdate {
            year,
            tournament,
            changed,
        }));
        Ok(n)
    }
}

/// Asks the source about the current season for as long as the server runs, as often
/// as `Tournament::next_poll` says, backing off when the source fails. The practice
/// season is fetched too until it is saved to the end.
pub async fn poll<S: Source>(
    seasons: &Seasons,
    source: S,
    clock: Clock,
    mut shutdown: watch::Receiver<bool>,
) {
    let mut failures = 0u32;
    let mut past_failures = 0u32;
    loop {
        let year = seasons.current_year();
        let mut wait: Millis = match source.season(year).await {
            Ok(matches) => {
                failures = 0;
                match seasons.update(year, matches).await {
                    Ok(0) => {}
                    Ok(n) => info!(year, changed = n, "tournament updated"),
                    Err(e) => error!(year, error = %e, "can't save the tournament"),
                }
                match seasons.get(year).await {
                    Ok(t) => t.next_poll(clock.now()).unwrap_or(POLL_OFF_SEASON),
                    Err(_) => retry_delay(0),
                }
            }
            Err(e) => {
                warn!(year, failures, error = %e, "tournament poll failed");
                failures += 1;
                retry_delay(failures - 1)
            }
        };
        let past = seasons.practice_year();
        if !seasons.get(past).await.is_ok_and(|t| t.is_over()) {
            match source.season(past).await {
                Ok(matches) => {
                    past_failures = 0;
                    match seasons.update(past, matches).await {
                        Ok(0) => {}
                        Ok(n) => info!(year = past, changed = n, "practice season updated"),
                        Err(e) => error!(year = past, error = %e, "can't save the tournament"),
                    }
                }
                Err(e) => {
                    warn!(year = past, failures = past_failures, error = %e, "practice season poll failed");
                    wait = wait.min(retry_delay(past_failures));
                    past_failures += 1;
                }
            }
        }
        tokio::select! {
            _ = clock.sleep_until(clock.now() + wait) => {}
            _ = crate::stopping(&mut shutdown) => return,
        }
    }
}
