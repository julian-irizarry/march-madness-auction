//! A game's state: who's playing, what they own, and where the auction is.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::command::{Envelope, Reject, clean_name};
use crate::event::Event;
use crate::model::{Dollars, Field, Lot, LotId, Millis, PlayerId, Settings};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Player {
    pub name: String,
    pub balance: Dollars,
    pub won: Vec<Purchase>,
    /// Every bid this player has placed.
    #[serde(default)]
    pub bids: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Purchase {
    pub lot: LotId,
    pub price: Dollars,
    /// A team only scores for games that start after this.
    pub at: Millis,
    /// Bids the lot drew.
    #[serde(default)]
    pub bids: u32,
    /// The last player the buyer outbid, if anyone.
    #[serde(default)]
    pub rival: Option<PlayerId>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Bid {
    pub player: PlayerId,
    pub amount: Dollars,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum LotState {
    /// The countdown before the first lot opens at the deadline.
    Starting {
        deadline: Millis,
    },
    /// No bids yet; goes unsold at the deadline.
    Open {
        deadline: Millis,
    },
    Bidding {
        high: Bid,
        deadline: Millis,
    },
    /// Sold or unsold; the next lot opens at the deadline.
    Between {
        deadline: Millis,
    },
}

impl LotState {
    pub fn deadline(&self) -> Millis {
        match *self {
            LotState::Starting { deadline }
            | LotState::Open { deadline }
            | LotState::Bidding { deadline, .. }
            | LotState::Between { deadline } => deadline,
        }
    }

    pub(crate) fn set_deadline(&mut self, at: Millis) {
        match self {
            LotState::Starting { deadline }
            | LotState::Open { deadline }
            | LotState::Bidding { deadline, .. }
            | LotState::Between { deadline } => *deadline = at,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Auction {
    pub order: Vec<LotId>,
    /// Position in `order` of the lot on the block.
    pub index: usize,
    pub lot: LotState,
    /// Time left on the clock while the host has paused.
    pub paused: Option<Millis>,
    /// Bids on the lot on the block so far.
    #[serde(default)]
    pub bids: u32,
    /// The last player outbid on the lot on the block.
    #[serde(default)]
    pub rival: Option<PlayerId>,
}

impl Auction {
    pub fn current(&self) -> LotId {
        self.order[self.index]
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(tag = "phase", rename_all = "snake_case")]
pub enum Phase {
    Lobby,
    Auction(Auction),
    /// Ownership is final. Standings come from ownership and results, not from the game.
    Drafted {
        at: Millis,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Game {
    pub settings: Settings,
    pub host: PlayerId,
    pub players: BTreeMap<PlayerId, Player>,
    pub lots: Vec<Lot>,
    /// The first round-of-64 tip-off. Start is refused from then on.
    pub cutoff: Millis,
    /// On a past season's bracket: every result scores, whenever it was played.
    #[serde(default)]
    pub practice: bool,
    pub phase: Phase,
    pub(crate) next_player: u32,
}

impl Game {
    /// The first event of every game. The host is player 0.
    pub fn create(
        settings: Settings,
        host_name: &str,
        field: &Field,
        cutoff: Millis,
        practice: bool,
    ) -> Result<Event, Reject> {
        let host_name = clean_name(host_name).ok_or(Reject::BadName)?;
        if !settings.is_valid() {
            return Err(Reject::BadSettings);
        }
        if field.lots().is_empty() {
            return Err(Reject::NoField);
        }
        Ok(Event::Created {
            settings,
            host_name,
            lots: field.lots(),
            cutoff,
            practice,
        })
    }

    /// Rebuilds a game from its log. `None` unless the log starts with `Created`.
    pub fn replay<'a>(events: impl IntoIterator<Item = &'a Event>) -> Option<Game> {
        let mut events = events.into_iter();
        let mut game = Game::from_created(events.next()?)?;
        for event in events {
            game.apply(event);
        }
        Some(game)
    }

    pub fn from_created(event: &Event) -> Option<Game> {
        let Event::Created {
            settings,
            host_name,
            lots,
            cutoff,
            practice,
        } = event
        else {
            return None;
        };
        let host = PlayerId(0);
        let player = Player {
            name: host_name.clone(),
            balance: settings.budget,
            won: vec![],
            bids: 0,
        };
        Some(Game {
            settings: settings.clone(),
            host,
            players: BTreeMap::from([(host, player)]),
            lots: lots.clone(),
            cutoff: *cutoff,
            practice: *practice,
            phase: Phase::Lobby,
            next_player: 1,
        })
    }

    /// When the server should send `Tick`, if anything is waiting on the clock.
    pub fn next_wakeup(&self) -> Option<Millis> {
        match &self.phase {
            Phase::Auction(a) if a.paused.is_none() => Some(a.lot.deadline()),
            _ => None,
        }
    }

    /// Decides and applies a command; the events returned are already applied.
    pub fn handle(&mut self, env: &Envelope) -> Result<Vec<Event>, Reject> {
        let events = self.decide(env)?;
        for event in &events {
            self.apply(event);
        }
        Ok(events)
    }

    /// Who owns a lot, if it sold.
    pub fn owner(&self, lot: LotId) -> Option<(PlayerId, &Purchase)> {
        self.players
            .iter()
            .find_map(|(id, p)| p.won.iter().find(|w| w.lot == lot).map(|w| (*id, w)))
    }
}
