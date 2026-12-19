//! The NCAA tournament as the auction sees it.
//!
//! A `Tournament` holds one season's games as the source has published them, from
//! placeholders before Selection Sunday to the title game. From it come the field the
//! auction sells (`field`), the start cutoff (`cutoff`), the results that score
//! (`results`) and how soon to ask again (`next_poll`). Fetching is behind `Source`,
//! with ESPN's scoreboard and a JSON file as the two kinds.

pub mod espn;
pub mod model;
pub mod source;
pub mod time;

pub use model::{Match, Round, Side, Status, Tournament, retry_delay};
pub use source::{ESPN_BASE, Espn, File, Source, SourceError};
