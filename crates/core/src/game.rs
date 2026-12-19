use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::model::{Dollars, Field, Lot, LotId, Millis, PlayerId, Settings};

pub const MAX_NAME_CHARS: usize = 20;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Player {
    pub name: String,
    pub balance: Dollars,
    pub won: Vec<Purchase>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Purchase {
    pub lot: LotId,
    pub price: Dollars,
    /// A team only scores for games that start after this.
    pub at: Millis,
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
            LotState::Open { deadline }
            | LotState::Bidding { deadline, .. }
            | LotState::Between { deadline } => deadline,
        }
    }

    fn set_deadline(&mut self, at: Millis) {
        match self {
            LotState::Open { deadline }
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
    pub phase: Phase,
    next_player: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(tag = "cmd", rename_all = "snake_case")]
pub enum Command {
    Join {
        name: String,
    },
    Leave,
    Kick {
        player: PlayerId,
    },
    Configure {
        settings: Settings,
    },
    /// `seed` shuffles the lot order; the server picks it at random.
    Start {
        seed: u64,
    },
    Bid {
        lot: LotId,
        amount: Dollars,
    },
    Pause,
    Resume,
    /// From the server's timer: act on a deadline that has passed.
    Tick,
    /// From the server after a restart: give the lot on the block a fresh clock.
    Recover,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(tag = "kind", content = "id", rename_all = "snake_case")]
pub enum Actor {
    /// Someone without a seat yet; may only join.
    Guest,
    Player(PlayerId),
    /// The server itself: timers and recovery.
    Server,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Envelope {
    pub actor: Actor,
    pub at: Millis,
    pub command: Command,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(tag = "event", rename_all = "snake_case")]
pub enum Event {
    Created {
        settings: Settings,
        host_name: String,
        lots: Vec<Lot>,
        cutoff: Millis,
    },
    PlayerJoined {
        player: PlayerId,
        name: String,
    },
    PlayerLeft {
        player: PlayerId,
    },
    PlayerKicked {
        player: PlayerId,
    },
    Configured {
        settings: Settings,
    },
    AuctionStarted {
        order: Vec<LotId>,
    },
    LotOpened {
        lot: LotId,
        deadline: Millis,
    },
    BidPlaced {
        lot: LotId,
        player: PlayerId,
        amount: Dollars,
        deadline: Millis,
    },
    LotSold {
        lot: LotId,
        player: PlayerId,
        price: Dollars,
        at: Millis,
        next: Millis,
    },
    LotUnsold {
        lot: LotId,
        next: Millis,
    },
    Paused {
        remaining: Millis,
    },
    Resumed {
        deadline: Millis,
    },
    AuctionEnded {
        at: Millis,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(tag = "reason", rename_all = "snake_case")]
pub enum Reject {
    NotAPlayer,
    AlreadyJoined,
    NotHost,
    NotInLobby,
    NotInAuction,
    BadName,
    NameTaken,
    GameFull,
    HostCannotLeave,
    BadSettings,
    NoField,
    TooFewPlayers,
    TournamentStarted,
    Paused,
    NotPaused,
    WrongLot { current: LotId },
    LotClosed,
    TooLow { high: Dollars },
    AlreadyHigh,
    OverBalance { balance: Dollars },
}

/// Trims a player name and checks it: 1 to 20 letters, digits, spaces or `-_.'`.
pub fn clean_name(name: &str) -> Option<String> {
    let name = name.split_whitespace().collect::<Vec<_>>().join(" ");
    let ok = (1..=MAX_NAME_CHARS).contains(&name.chars().count())
        && name
            .chars()
            .all(|c| c.is_alphanumeric() || " -_.'".contains(c));
    ok.then_some(name)
}

impl Game {
    /// The first event of every game. The host is player 0.
    pub fn create(
        settings: Settings,
        host_name: &str,
        field: &Field,
        cutoff: Millis,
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
        } = event
        else {
            return None;
        };
        let host = PlayerId(0);
        let player = Player {
            name: host_name.clone(),
            balance: settings.budget,
            won: vec![],
        };
        Some(Game {
            settings: settings.clone(),
            host,
            players: BTreeMap::from([(host, player)]),
            lots: lots.clone(),
            cutoff: *cutoff,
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
                shuffle(&mut order, *seed);
                let first = *order.first().ok_or(Reject::NoField)?;
                Ok(vec![
                    Event::AuctionStarted { order },
                    Event::LotOpened {
                        lot: first,
                        deadline: at + self.settings.open_clock_ms,
                    },
                ])
            }
            Command::Bid { lot, amount } => {
                let player = self.player(env.actor)?;
                let a = self.auction()?;
                if a.paused.is_some() {
                    return Err(Reject::Paused);
                }
                if matches!(a.lot, LotState::Between { .. }) || at >= a.lot.deadline() {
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

    /// Applies an event that `decide` produced. Never fails: events are facts.
    pub fn apply(&mut self, event: &Event) {
        match event {
            Event::Created { .. } => {}
            Event::PlayerJoined { player, name } => {
                let budget = self.settings.budget;
                self.players.insert(
                    *player,
                    Player {
                        name: name.clone(),
                        balance: budget,
                        won: vec![],
                    },
                );
                self.next_player = self.next_player.max(player.0 + 1);
            }
            Event::PlayerLeft { player } | Event::PlayerKicked { player } => {
                self.players.remove(player);
            }
            Event::Configured { settings } => {
                for p in self.players.values_mut() {
                    p.balance = settings.budget;
                }
                self.settings = settings.clone();
            }
            Event::AuctionStarted { order } => {
                self.phase = Phase::Auction(Auction {
                    order: order.clone(),
                    index: 0,
                    lot: LotState::Between { deadline: 0 },
                    paused: None,
                });
            }
            Event::LotOpened { lot, deadline } => {
                if let Phase::Auction(a) = &mut self.phase {
                    a.index = a.order.iter().position(|l| l == lot).unwrap_or(a.index);
                    a.lot = LotState::Open {
                        deadline: *deadline,
                    };
                }
            }
            Event::BidPlaced {
                player,
                amount,
                deadline,
                ..
            } => {
                if let Phase::Auction(a) = &mut self.phase {
                    a.lot = LotState::Bidding {
                        high: Bid {
                            player: *player,
                            amount: *amount,
                        },
                        deadline: *deadline,
                    };
                }
            }
            Event::LotSold {
                lot,
                player,
                price,
                at,
                next,
            } => {
                if let Some(p) = self.players.get_mut(player) {
                    p.balance -= price;
                    p.won.push(Purchase {
                        lot: *lot,
                        price: *price,
                        at: *at,
                    });
                }
                if let Phase::Auction(a) = &mut self.phase {
                    a.lot = LotState::Between { deadline: *next };
                }
            }
            Event::LotUnsold { next, .. } => {
                if let Phase::Auction(a) = &mut self.phase {
                    a.lot = LotState::Between { deadline: *next };
                }
            }
            Event::Paused { remaining } => {
                if let Phase::Auction(a) = &mut self.phase {
                    a.paused = Some(*remaining);
                }
            }
            Event::Resumed { deadline } => {
                if let Phase::Auction(a) = &mut self.phase {
                    a.paused = None;
                    a.lot.set_deadline(*deadline);
                }
            }
            Event::AuctionEnded { at } => self.phase = Phase::Drafted { at: *at },
        }
    }

    /// Who owns a lot, if it sold.
    pub fn owner(&self, lot: LotId) -> Option<(PlayerId, &Purchase)> {
        self.players
            .iter()
            .find_map(|(id, p)| p.won.iter().find(|w| w.lot == lot).map(|w| (*id, w)))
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
