//! What happened in a game. Events are stored, sent to every browser, and replayed.

use serde::{Deserialize, Serialize};

use crate::model::{Dollars, Lot, LotId, Millis, PlayerId, Settings};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(tag = "event", rename_all = "snake_case")]
pub enum Event {
    Created {
        settings: Settings,
        host_name: String,
        lots: Vec<Lot>,
        cutoff: Millis,
        /// On a past season's bracket, for trying the game out.
        #[serde(default)]
        practice: bool,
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
        /// When the countdown ends and the first lot opens. Games started before the
        /// countdown existed have none: their first lot opened at once.
        #[serde(default)]
        opens: Option<Millis>,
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
