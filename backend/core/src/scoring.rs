use std::collections::{BTreeMap, HashSet};

use serde::{Deserialize, Serialize};

use crate::game::Game;
use crate::model::{Dollars, Field, LotId, Millis, PlayerId, SlotId, TeamId};

/// A finished game of the tournament. Round 0 is the First Four, 6 the title game.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct MatchResult {
    pub round: u8,
    pub winner: TeamId,
    pub loser: TeamId,
    pub started_at: Millis,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Standing {
    pub player: PlayerId,
    pub name: String,
    pub points: u32,
    pub spent: Dollars,
    pub lots: usize,
    /// Lots with at least one team still in the tournament.
    pub alive: usize,
}

/// Standings from ownership and final results, best first; ties keep player order.
///
/// A lot scores for every win by a team in one of its slots, so bundles and
/// unplayed First Four pairs score through whichever team wins. Only games that
/// start after the lot sold count, except in practice games, where all of them do.
pub fn standings(game: &Game, field: &Field, results: &[MatchResult]) -> Vec<Standing> {
    let lot_of_slot: BTreeMap<SlotId, LotId> = game
        .lots
        .iter()
        .flat_map(|l| l.slots.iter().map(move |s| (*s, l.id)))
        .collect();
    let lot_of = |team: &TeamId| {
        field
            .slot_of(team)
            .and_then(|s| lot_of_slot.get(&s).copied())
    };

    let mut points: BTreeMap<LotId, u32> = BTreeMap::new();
    let mut out: HashSet<&TeamId> = HashSet::new();
    for r in results {
        out.insert(&r.loser);
        if let Some(lot) = lot_of(&r.winner)
            && game
                .owner(lot)
                .is_some_and(|(_, p)| game.practice || r.started_at >= p.at)
        {
            *points.entry(lot).or_default() += game.settings.scoring.points(r.round);
        }
    }
    let alive = |lot: LotId| {
        game.lots[usize::from(lot.0)]
            .slots
            .iter()
            .filter_map(|s| field.slots.iter().find(|x| x.id == *s))
            .any(|slot| slot.teams.iter().any(|t| !out.contains(t)))
    };

    let mut rows: Vec<Standing> = game
        .players
        .iter()
        .map(|(id, p)| Standing {
            player: *id,
            name: p.name.clone(),
            points: p
                .won
                .iter()
                .map(|w| points.get(&w.lot).copied().unwrap_or(0))
                .sum(),
            spent: p.won.iter().map(|w| w.price).sum(),
            lots: p.won.len(),
            alive: p.won.iter().filter(|w| alive(w.lot)).count(),
        })
        .collect();
    rows.sort_by_key(|r| std::cmp::Reverse(r.points));
    rows
}
