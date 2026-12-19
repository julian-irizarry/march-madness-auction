use std::collections::{BTreeMap, BTreeSet};

use mma_core::{Field, MatchResult, Millis, Slot, SlotId, TeamId};
use serde::{Deserialize, Serialize};

use crate::time::{MINUTE, march_first};

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum Round {
    /// The First Four, or however many play-in games the year has.
    PlayIn,
    RoundOf64,
    RoundOf32,
    Sweet16,
    Elite8,
    FinalFour,
    Title,
}

impl Round {
    /// 0 for play-in games, 1 for the round of 64, up to 6 for the title game.
    pub fn number(self) -> u8 {
        self as u8
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Side {
    pub team: TeamId,
    pub name: String,
    pub seed: Option<u8>,
    pub score: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum Status {
    Scheduled,
    Live { period: u8, clock: String },
    Final { winner: TeamId },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Match {
    pub id: String,
    pub round: Round,
    /// None for the Final Four and title game, and for placeholders.
    pub region: Option<String>,
    pub starts_at: Millis,
    /// Known teams only: a placeholder has none, a half-decided game one.
    pub sides: Vec<Side>,
    pub status: Status,
}

impl Match {
    pub fn result(&self) -> Option<MatchResult> {
        let Status::Final { winner } = &self.status else {
            return None;
        };
        let loser = self.sides.iter().find(|s| &s.team != winner)?;
        Some(MatchResult {
            round: self.round.number(),
            winner: winner.clone(),
            loser: loser.team.clone(),
            started_at: self.starts_at,
        })
    }
}

pub const POLL_LIVE: Millis = 30_000;
pub const POLL_IDLE: Millis = 60 * MINUTE;
pub const POLL_OFF_SEASON: Millis = 24 * 60 * MINUTE;

/// One season's tournament, built up from whatever the source has published so far.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Tournament {
    pub year: i32,
    pub matches: BTreeMap<String, Match>,
}

impl Tournament {
    pub fn new(year: i32) -> Self {
        Tournament {
            year,
            matches: BTreeMap::new(),
        }
    }

    /// Takes a fresh copy of the source's matches and returns the ones that changed.
    pub fn update(&mut self, matches: Vec<Match>) -> Vec<Match> {
        let mut changed = vec![];
        for m in matches {
            if self.matches.get(&m.id) != Some(&m) {
                changed.push(m.clone());
                self.matches.insert(m.id.clone(), m);
            }
        }
        changed
    }

    /// The 64 round-of-64 lines, once every one has a team.
    ///
    /// Regions are numbered alphabetically, so line ids are stable within a year.
    /// A line fed by a play-in game holds both play-in teams, whether or not it has
    /// been played, so it doesn't change shape when the game ends.
    pub fn field(&self) -> Option<Field> {
        let mut lines: BTreeMap<(&str, u8), BTreeSet<&TeamId>> = BTreeMap::new();
        for m in self.matches.values() {
            if !matches!(m.round, Round::PlayIn | Round::RoundOf64) {
                continue;
            }
            let Some(region) = m.region.as_deref() else {
                continue;
            };
            for side in &m.sides {
                if let Some(seed) = side.seed.filter(|s| (1..=16).contains(s)) {
                    lines.entry((region, seed)).or_default().insert(&side.team);
                }
            }
        }
        let regions: BTreeSet<&str> = lines.keys().map(|(r, _)| *r).collect();
        if regions.len() != 4 || lines.len() != 64 {
            return None;
        }
        let slots = regions
            .iter()
            .enumerate()
            .flat_map(|(i, region)| {
                let lines = &lines;
                (1..=16u8).map(move |seed| Slot {
                    id: SlotId(i as u8 * 16 + seed - 1),
                    region: region.to_string(),
                    seed,
                    teams: lines[&(*region, seed)]
                        .iter()
                        .map(|t| (*t).clone())
                        .collect(),
                })
            })
            .collect();
        Some(Field { slots })
    }

    /// The first round-of-64 tip-off: games can't start from then on.
    pub fn cutoff(&self) -> Option<Millis> {
        self.round_of_64().map(|m| m.starts_at).min()
    }

    pub fn results(&self) -> Vec<MatchResult> {
        let mut results: Vec<_> = self.matches.values().filter_map(Match::result).collect();
        results.sort_by_key(|r| (r.started_at, r.round));
        results
    }

    pub fn is_over(&self) -> bool {
        self.matches
            .values()
            .any(|m| m.round == Round::Title && matches!(m.status, Status::Final { .. }))
    }

    pub fn team_name(&self, team: &TeamId) -> Option<&str> {
        self.matches
            .values()
            .flat_map(|m| &m.sides)
            .find(|s| &s.team == team)
            .map(|s| s.name.as_str())
    }

    /// How long to wait before asking the source again; None once the title game is final.
    ///
    /// Every 30 s while a game is live or about to tip, otherwise up to an hour, and
    /// daily before March when nothing is happening.
    pub fn next_poll(&self, now: Millis) -> Option<Millis> {
        if self.is_over() {
            return None;
        }
        if self
            .matches
            .values()
            .any(|m| matches!(m.status, Status::Live { .. }))
        {
            return Some(POLL_LIVE);
        }
        if self.field().is_none() && now < march_first(self.year) {
            return Some(POLL_OFF_SEASON);
        }
        let next_tip = self
            .matches
            .values()
            .filter(|m| m.status == Status::Scheduled && !m.sides.is_empty())
            .map(|m| m.starts_at)
            .filter(|t| *t + 5 * MINUTE >= now)
            .min();
        Some(match next_tip {
            Some(tip) if tip - now <= 15 * MINUTE => POLL_LIVE,
            Some(tip) => (tip - now - 10 * MINUTE).clamp(POLL_LIVE, POLL_IDLE),
            None => POLL_IDLE,
        })
    }

    fn round_of_64(&self) -> impl Iterator<Item = &Match> {
        self.matches
            .values()
            .filter(|m| m.round == Round::RoundOf64 && m.sides.len() == 2)
    }
}

/// The wait after `failures` failed polls in a row: 30 s doubling to at most 30 min.
pub fn retry_delay(failures: u32) -> Millis {
    (POLL_LIVE << failures.min(6)).min(30 * MINUTE)
}
