//! What goes over the socket. Clients send commands with their own request id; the
//! server sends one snapshot, then numbered events, plus an ack or reject per command.

use std::sync::Arc;

use mma_core::{
    Command, Dollars, Event, Field, Game, LotId, Millis, PlayerId, Reject, Settings, Standing,
};
use mma_tournament::Match;
use serde::{Deserialize, Serialize};

use crate::code::GameCode;

#[derive(Debug, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct ClientMessage {
    #[serde(default)]
    #[cfg_attr(feature = "ts", ts(optional))]
    pub req: Option<u32>,
    #[serde(flatten)]
    pub cmd: ClientCommand,
}

/// The commands a socket may send. Joining goes over HTTP, because it sets the cookie;
/// `tick` and `recover` are the server's own.
#[derive(Debug, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(tag = "cmd", rename_all = "snake_case")]
pub enum ClientCommand {
    Bid {
        lot: LotId,
        amount: Dollars,
    },
    Start,
    Pause,
    Resume,
    Kick {
        player: PlayerId,
    },
    Leave,
    Configure {
        settings: Settings,
    },
    /// Send a fresh snapshot: after a gap in event numbers.
    Resync,
}

impl ClientCommand {
    /// The core command, or None for `resync`. The start seed comes from the server.
    pub fn into_command(self) -> Option<Command> {
        Some(match self {
            ClientCommand::Bid { lot, amount } => Command::Bid { lot, amount },
            ClientCommand::Start => {
                let seed = getrandom::u64().expect("the OS random source works");
                Command::Start { seed }
            }
            ClientCommand::Pause => Command::Pause,
            ClientCommand::Resume => Command::Resume,
            ClientCommand::Kick { player } => Command::Kick { player },
            ClientCommand::Leave => Command::Leave,
            ClientCommand::Configure { settings } => Command::Configure { settings },
            ClientCommand::Resync => return None,
        })
    }
}

/// A game as of event `seq`, with the field it was created with.
#[derive(Debug, Clone, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct View {
    pub code: GameCode,
    pub year: i32,
    pub seq: u64,
    pub game: Arc<Game>,
    pub field: Arc<Field>,
}

#[derive(Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ServerMessage<'a> {
    /// Everything a client draws from. `now` is the server's clock, for countdowns.
    Snapshot {
        now: Millis,
        you: Option<PlayerId>,
        #[serde(flatten)]
        view: &'a View,
        standings: Vec<Standing>,
    },
    Event {
        seq: u64,
        now: Millis,
        #[serde(flatten)]
        event: &'a Event,
    },
    /// The command was accepted; `seq` is the last event it caused, already sent.
    Ack { req: Option<u32>, seq: Option<u64> },
    Reject {
        req: Option<u32>,
        #[serde(flatten)]
        reject: &'a Reject,
    },
    /// Tournament games that changed, and the standings they make.
    Season {
        now: Millis,
        year: i32,
        matches: &'a [Match],
        standings: Vec<Standing>,
    },
    /// The message couldn't be handled: `bad_message`, `rate_limited` or `unavailable`.
    Error {
        req: Option<u32>,
        error: &'static str,
    },
}

impl ServerMessage<'_> {
    pub fn to_json(&self) -> String {
        serde_json::to_string(self).expect("server messages serialize")
    }
}

/// `GET /api/season`: the season new games are for.
#[derive(Debug, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct SeasonInfo {
    pub year: i32,
    pub now: Millis,
    /// The 64 lines are known, so games can be made.
    pub field: bool,
    /// The first round-of-64 tip-off, after which games can't start.
    pub cutoff: Option<Millis>,
    /// A game made now could still start.
    pub open: bool,
    pub over: bool,
    /// The past season practice games use, once its bracket is known.
    pub practice: Option<i32>,
}

/// `GET /api/seasons/{year}`: every game of a tournament, in tip-off order.
#[derive(Debug, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct SeasonMatches {
    pub year: i32,
    pub matches: Vec<Match>,
}

/// `POST /api/games` with the host's name, and optionally settings or practice.
#[derive(Debug, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct CreateBody {
    pub name: String,
    #[serde(default)]
    #[cfg_attr(feature = "ts", ts(optional))]
    pub settings: Option<Settings>,
    /// Use last season's bracket instead, whatever the date.
    #[serde(default)]
    #[cfg_attr(feature = "ts", ts(optional))]
    pub practice: Option<bool>,
}

/// `POST /api/games/{code}/join`.
#[derive(Debug, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct JoinBody {
    pub name: String,
}

/// Where the browser now sits; the cookie that goes with it is set alongside.
#[derive(Debug, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Seat {
    pub code: GameCode,
    pub player: PlayerId,
}

/// The body of every HTTP error: `error` names it, and a rejection adds core's `Reject`
/// fields (`reason` and its details), which the TypeScript type leaves to the client.
#[derive(Debug, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct ErrorBody {
    pub error: ApiErrorKind,
    #[serde(flatten)]
    #[cfg_attr(feature = "ts", ts(skip))]
    pub reject: Option<Reject>,
}

#[derive(Debug, Clone, Copy, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum ApiErrorKind {
    NotFound,
    ForbiddenOrigin,
    RateLimited,
    Rejected,
    Unavailable,
    Busy,
}
