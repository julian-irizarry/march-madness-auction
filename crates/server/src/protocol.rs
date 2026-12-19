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
pub struct ClientMessage {
    #[serde(default)]
    pub req: Option<u32>,
    #[serde(flatten)]
    pub cmd: ClientCommand,
}

/// The commands a socket may send. Joining goes over HTTP, because it sets the cookie;
/// `tick` and `recover` are the server's own.
#[derive(Debug, Deserialize)]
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
pub struct View {
    pub code: GameCode,
    pub year: i32,
    pub seq: u64,
    pub game: Arc<Game>,
    pub field: Arc<Field>,
}

#[derive(Serialize)]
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
