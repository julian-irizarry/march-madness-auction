//! What players and the server ask a game to do, and why it can say no.

use serde::{Deserialize, Serialize};

use crate::model::{Dollars, LotId, Millis, PlayerId, Settings};

pub const MAX_NAME_CHARS: usize = 12;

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

/// Trims a player name and checks it: 1 to 12 letters, digits, spaces or `-_.'`.
pub fn clean_name(name: &str) -> Option<String> {
    let name = name.split_whitespace().collect::<Vec<_>>().join(" ");
    let ok = (1..=MAX_NAME_CHARS).contains(&name.chars().count())
        && name
            .chars()
            .all(|c| c.is_alphanumeric() || " -_.'".contains(c));
    ok.then_some(name)
}
