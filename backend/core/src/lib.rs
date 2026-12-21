//! The rules of the auction, with no I/O: commands come in with the time, events come out.
//!
//! `Game::decide` checks a command and returns the events it causes, or why it was
//! refused. `Game::apply` folds an event into the state. A game is its events applied
//! in order, so the server stores events and can rebuild any game with `Game::replay`.
//!
//! Reading order: `model` (the field, lots and settings), `game` (the state),
//! `command` and `event`, then `decide` and `apply`, and `scoring` for standings.

mod apply;
pub mod command;
mod decide;
pub mod event;
pub mod game;
pub mod model;
pub mod scoring;

pub use command::{Actor, Command, Envelope, MAX_NAME_CHARS, Reject, clean_name};
pub use event::Event;
pub use game::{Auction, Bid, Game, LotState, Phase, Player, Purchase};
pub use model::{
    Dollars, Field, Lot, LotId, MAX_PLAYERS, Millis, PlayerId, START_COUNTDOWN_MS, Scoring,
    Settings, Slot, SlotId, TeamId,
};
pub use scoring::{MatchResult, Standing, standings};
