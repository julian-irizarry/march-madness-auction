use serde::{Deserialize, Serialize};

/// Unix time in milliseconds. Core never reads a clock; time arrives with each command.
pub type Millis = i64;

/// Dollars. Whole numbers only, so there is no rounding anywhere.
pub type Dollars = u32;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct PlayerId(pub u32);

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct LotId(pub u16);

/// A round-of-64 line of the bracket, 0 to 63.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct SlotId(pub u8);

/// NCAA's stable short name for a school, such as `gonzaga`.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct TeamId(pub String);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum Scoring {
    /// One point per win, whatever the round.
    PerWin,
    /// 1, 2, 4, 8, 16, 32 points for a win in rounds one to six.
    Doubling,
}

impl Scoring {
    /// Points for winning a game in `round` (1 is the round of 64, 0 the First Four).
    pub fn points(self, round: u8) -> u32 {
        match (self, round) {
            (_, 0) | (_, 7..) => 0,
            (Scoring::PerWin, _) => 1,
            (Scoring::Doubling, r) => 1 << (r - 1),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Settings {
    pub budget: Dollars,
    /// A bid keeps the lot open at least this long.
    pub bid_clock_ms: Millis,
    /// How long a lot waits for its first bid before going unsold.
    pub open_clock_ms: Millis,
    /// The pause after a sale, so the call can react.
    pub between_lots_ms: Millis,
    pub max_players: u8,
    pub scoring: Scoring,
}

/// Seats around the lobby's circle; a game never holds more.
pub const MAX_PLAYERS: u8 = 16;

/// From the host starting the auction to the first lot opening: the candles flare, then three
/// seconds are counted down.
pub const START_COUNTDOWN_MS: Millis = 5_000;

impl Default for Settings {
    fn default() -> Self {
        Settings {
            budget: 100,
            bid_clock_ms: 8_000,
            open_clock_ms: 15_000,
            between_lots_ms: 3_000,
            max_players: 16,
            scoring: Scoring::PerWin,
        }
    }
}

impl Settings {
    pub fn is_valid(&self) -> bool {
        (1..=10_000).contains(&self.budget)
            && (3_000..=120_000).contains(&self.bid_clock_ms)
            && (3_000..=120_000).contains(&self.open_clock_ms)
            && (0..=30_000).contains(&self.between_lots_ms)
            && (2..=MAX_PLAYERS).contains(&self.max_players)
    }
}

/// One round-of-64 line. Before the First Four is played a line holds both play-in teams.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Slot {
    pub id: SlotId,
    pub region: String,
    pub seed: u8,
    pub teams: Vec<TeamId>,
}

/// The tournament field as the auction sees it: the 64 round-of-64 lines.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Field {
    pub slots: Vec<Slot>,
}

/// Seeds sold as one lot per seed rather than one lot per team.
pub const BUNDLED_SEEDS: [u8; 2] = [15, 16];

/// What is sold: one slot, or every slot of a bundled seed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Lot {
    pub id: LotId,
    pub slots: Vec<SlotId>,
}

impl Field {
    /// Lots in a fixed order: single slots by slot id, then one lot per bundled seed.
    pub fn lots(&self) -> Vec<Lot> {
        let mut slots: Vec<&Slot> = self.slots.iter().collect();
        slots.sort_by_key(|s| s.id);
        let mut groups: Vec<Vec<SlotId>> = slots
            .iter()
            .filter(|s| !BUNDLED_SEEDS.contains(&s.seed))
            .map(|s| vec![s.id])
            .collect();
        for seed in BUNDLED_SEEDS {
            let bundle: Vec<SlotId> = slots
                .iter()
                .filter(|s| s.seed == seed)
                .map(|s| s.id)
                .collect();
            if !bundle.is_empty() {
                groups.push(bundle);
            }
        }
        groups
            .into_iter()
            .enumerate()
            .map(|(i, slots)| Lot {
                id: LotId(i as u16),
                slots,
            })
            .collect()
    }

    pub fn slot_of(&self, team: &TeamId) -> Option<SlotId> {
        self.slots
            .iter()
            .find(|s| s.teams.contains(team))
            .map(|s| s.id)
    }
}
