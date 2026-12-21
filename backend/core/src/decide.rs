//! The rules: whether a command is allowed, and which events it causes.

use crate::command::{Actor, Command, Envelope, Reject, clean_name};
use crate::event::Event;
use crate::game::{Auction, Game, LotState, Phase};
use crate::model::{LotId, Millis, PlayerId, START_COUNTDOWN_MS};

impl Game {
    /// Checks a command against the current state and says what happens. Changes nothing.
    pub fn decide(&self, env: &Envelope) -> Result<Vec<Event>, Reject> {
        let at = env.at;
        match &env.command {
            Command::Join { name } => {
                if env.actor != Actor::Guest {
                    return Err(Reject::AlreadyJoined);
                }
                self.lobby()?;
                let name = clean_name(name).ok_or(Reject::BadName)?;
                if self
                    .players
                    .values()
                    .any(|p| p.name.to_lowercase() == name.to_lowercase())
                {
                    return Err(Reject::NameTaken);
                }
                if self.players.len() >= usize::from(self.settings.max_players) {
                    return Err(Reject::GameFull);
                }
                Ok(vec![Event::PlayerJoined {
                    player: PlayerId(self.next_player),
                    name,
                }])
            }
            Command::Leave => {
                let player = self.player(env.actor)?;
                self.lobby()?;
                if player == self.host {
                    return Err(Reject::HostCannotLeave);
                }
                Ok(vec![Event::PlayerLeft { player }])
            }
            Command::Kick { player } => {
                self.host_only(env.actor)?;
                self.lobby()?;
                if !self.players.contains_key(player) {
                    return Err(Reject::NotAPlayer);
                }
                if *player == self.host {
                    return Err(Reject::HostCannotLeave);
                }
                Ok(vec![Event::PlayerKicked { player: *player }])
            }
            Command::Configure { settings } => {
                self.host_only(env.actor)?;
                self.lobby()?;
                if !settings.is_valid() || usize::from(settings.max_players) < self.players.len() {
                    return Err(Reject::BadSettings);
                }
                if *settings == self.settings {
                    return Ok(vec![]);
                }
                Ok(vec![Event::Configured {
                    settings: settings.clone(),
                }])
            }
            Command::Start { seed } => {
                self.host_only(env.actor)?;
                self.lobby()?;
                if at >= self.cutoff {
                    return Err(Reject::TournamentStarted);
                }
                if self.players.len() < 2 {
                    return Err(Reject::TooFewPlayers);
                }
                let mut order: Vec<LotId> = self.lots.iter().map(|l| l.id).collect();
                if order.is_empty() {
                    return Err(Reject::NoField);
                }
                shuffle(&mut order, *seed);
                Ok(vec![Event::AuctionStarted {
                    order,
                    opens: Some(at + START_COUNTDOWN_MS),
                }])
            }
            Command::Bid { lot, amount } => {
                let player = self.player(env.actor)?;
                let a = self.auction()?;
                if a.paused.is_some() {
                    return Err(Reject::Paused);
                }
                if matches!(a.lot, LotState::Starting { .. } | LotState::Between { .. })
                    || at >= a.lot.deadline()
                {
                    return Err(Reject::LotClosed);
                }
                if *lot != a.current() {
                    return Err(Reject::WrongLot {
                        current: a.current(),
                    });
                }
                if let LotState::Bidding { high, .. } = a.lot {
                    if high.player == player {
                        return Err(Reject::AlreadyHigh);
                    }
                    if *amount <= high.amount {
                        return Err(Reject::TooLow { high: high.amount });
                    }
                }
                if *amount == 0 {
                    return Err(Reject::TooLow { high: 0 });
                }
                let balance = self.players[&player].balance;
                if *amount > balance {
                    return Err(Reject::OverBalance { balance });
                }
                let deadline = a.lot.deadline().max(at + self.settings.bid_clock_ms);
                Ok(vec![Event::BidPlaced {
                    lot: *lot,
                    player,
                    amount: *amount,
                    deadline,
                }])
            }
            Command::Pause => {
                self.host_only(env.actor)?;
                let a = self.auction()?;
                if a.paused.is_some() {
                    return Err(Reject::Paused);
                }
                Ok(vec![Event::Paused {
                    remaining: (a.lot.deadline() - at).max(0),
                }])
            }
            Command::Resume => {
                self.host_only(env.actor)?;
                let remaining = self.auction()?.paused.ok_or(Reject::NotPaused)?;
                Ok(vec![Event::Resumed {
                    deadline: at + remaining,
                }])
            }
            Command::Tick => Ok(self.tick(at)),
            Command::Recover => {
                if env.actor != Actor::Server {
                    return Err(Reject::NotHost);
                }
                match &self.phase {
                    Phase::Auction(a)
                        if a.paused.is_none()
                            && a.lot.deadline() < at + self.settings.bid_clock_ms =>
                    {
                        Ok(vec![Event::Resumed {
                            deadline: at + self.settings.bid_clock_ms,
                        }])
                    }
                    _ => Ok(vec![]),
                }
            }
        }
    }

    /// What a passed deadline does; nothing if none has passed. Anyone may send `Tick`.
    fn tick(&self, at: Millis) -> Vec<Event> {
        let Phase::Auction(a) = &self.phase else {
            return vec![];
        };
        if a.paused.is_some() || at < a.lot.deadline() {
            return vec![];
        }
        let lot = a.current();
        let next = at + self.settings.between_lots_ms;
        match a.lot {
            LotState::Starting { .. } => vec![Event::LotOpened {
                lot,
                deadline: at + self.settings.open_clock_ms,
            }],
            LotState::Open { .. } => vec![Event::LotUnsold { lot, next }],
            LotState::Bidding { high, .. } => {
                vec![Event::LotSold {
                    lot,
                    player: high.player,
                    price: high.amount,
                    at,
                    next,
                }]
            }
            LotState::Between { .. } => match a.order.get(a.index + 1) {
                Some(&lot) => vec![Event::LotOpened {
                    lot,
                    deadline: at + self.settings.open_clock_ms,
                }],
                None => vec![Event::AuctionEnded { at }],
            },
        }
    }

    fn player(&self, actor: Actor) -> Result<PlayerId, Reject> {
        match actor {
            Actor::Player(id) if self.players.contains_key(&id) => Ok(id),
            _ => Err(Reject::NotAPlayer),
        }
    }

    fn host_only(&self, actor: Actor) -> Result<(), Reject> {
        match self.player(actor)? {
            id if id == self.host => Ok(()),
            _ => Err(Reject::NotHost),
        }
    }

    fn lobby(&self) -> Result<(), Reject> {
        match self.phase {
            Phase::Lobby => Ok(()),
            _ => Err(Reject::NotInLobby),
        }
    }

    fn auction(&self) -> Result<&Auction, Reject> {
        match &self.phase {
            Phase::Auction(a) => Ok(a),
            _ => Err(Reject::NotInAuction),
        }
    }
}

/// Fisher-Yates driven by splitmix64, so an order is reproducible from its seed in tests.
fn shuffle<T>(items: &mut [T], seed: u64) {
    let mut state = seed;
    let mut next = || {
        state = state.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = state;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    };
    for i in (1..items.len()).rev() {
        let j = (next() % (i as u64 + 1)) as usize;
        items.swap(i, j);
    }
}
