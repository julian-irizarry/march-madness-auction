//! The rules of the auction, with no I/O: commands come in with the time, events come out.
//!
//! `Game::decide` checks a command and returns the events it causes, or why it was
//! refused. `Game::apply` folds an event into the state. A game is its events applied
//! in order, so the server stores events and can rebuild any game with `Game::replay`.

pub mod game;
pub mod model;
pub mod scoring;

pub use game::{
    Actor, Auction, Bid, Command, Envelope, Event, Game, LotState, Phase, Player, Purchase, Reject,
};
pub use model::{
    Dollars, Field, Lot, LotId, Millis, PlayerId, Scoring, Settings, Slot, SlotId, TeamId,
};
pub use scoring::{MatchResult, Standing, standings};
