mod common;

use common::*;
use mma_core::*;

/// Runs the auction to the end. Dev (1) buys the lots in `dev`, Tasha (2) the lots in
/// `tasha`, each for $1; everything else goes unsold. Each sale happens before time 10^7.
fn draft(dev: &[TeamId], tasha: &[TeamId]) -> Game {
    let f = field();
    let lot_of = |t: &TeamId| {
        let slot = f.slot_of(t).unwrap();
        f.lots()
            .into_iter()
            .find(|l| l.slots.contains(&slot))
            .unwrap()
            .id
    };
    let dev: Vec<LotId> = dev.iter().map(lot_of).collect();
    let tasha: Vec<LotId> = tasha.iter().map(lot_of).collect();
    let (mut game, mut log) = auction();
    while matches!(game.phase, Phase::Auction(_)) {
        let lot = current(&game);
        let at = deadline(&game) - 1_000;
        let buyer = if dev.contains(&lot) {
            Some(1)
        } else if tasha.contains(&lot) {
            Some(2)
        } else {
            None
        };
        if let Some(n) = buyer {
            game.handle(&env(p(n), at, Command::Bid { lot, amount: 1 }))
                .unwrap();
        }
        finish_lot(&mut game, &mut log);
    }
    game
}

fn win(round: u8, winner: &str, loser: &str) -> MatchResult {
    MatchResult {
        round,
        winner: team(winner),
        loser: team(loser),
        started_at: 10_000_000 + i64::from(round),
    }
}

fn row<'a>(rows: &'a [Standing], name: &str) -> &'a Standing {
    rows.iter().find(|r| r.name == name).unwrap()
}

#[test]
fn each_win_scores_one_point() {
    let game = draft(&[team("east-1")], &[team("west-1")]);
    let results = [
        win(1, "east-1", "east-16"),
        win(2, "east-1", "east-8"),
        win(3, "east-1", "east-4"),
        win(1, "west-1", "west-16a"),
        win(2, "west-8", "west-1"),
    ];
    let rows = standings(&game, &field(), &results);
    assert_eq!(rows[0].name, "Dev");
    assert_eq!(row(&rows, "Dev").points, 3);
    assert_eq!(row(&rows, "Tasha").points, 1);
    assert_eq!((row(&rows, "Dev").alive, row(&rows, "Tasha").alive), (1, 0));
}

#[test]
fn an_unplayed_first_four_pair_scores_through_the_team_that_advances() {
    // Dev bought East's 11 line while East 11a and 11b still had to play each other.
    let game = draft(&[team("east-11a")], &[]);
    let results = [win(0, "east-11b", "east-11a"), win(1, "east-11b", "east-6")];
    let rows = standings(&game, &field(), &results);
    // The First Four win is worth nothing; the round-of-64 win counts.
    assert_eq!(row(&rows, "Dev").points, 1);
    assert_eq!(row(&rows, "Dev").alive, 1);
}

#[test]
fn a_bundle_scores_for_any_member_and_dies_with_the_last() {
    let game = draft(&[team("south-15")], &[]);
    let mut results = vec![win(1, "south-15", "south-2"), win(2, "south-7", "south-15")];
    // The other three 15 seeds haven't played, so the bundle is still alive.
    let rows = standings(&game, &field(), &results);
    assert_eq!((row(&rows, "Dev").points, row(&rows, "Dev").alive), (1, 1));
    for region in ["east", "west", "midwest"] {
        results.push(win(1, &format!("{region}-2"), &format!("{region}-15")));
    }
    let rows = standings(&game, &field(), &results);
    assert_eq!((row(&rows, "Dev").points, row(&rows, "Dev").alive), (1, 0));
}

#[test]
fn games_before_the_sale_do_not_count() {
    let game = draft(&[team("east-1")], &[]);
    let early = MatchResult {
        round: 1,
        winner: team("east-1"),
        loser: team("east-16"),
        started_at: 0,
    };
    assert_eq!(row(&standings(&game, &field(), &[early]), "Dev").points, 0);
}

#[test]
fn a_practice_game_scores_games_played_before_the_sale() {
    let mut game = draft(&[team("east-1")], &[]);
    game.practice = true;
    let early = MatchResult {
        round: 1,
        winner: team("east-1"),
        loser: team("east-16"),
        started_at: 0,
    };
    assert_eq!(row(&standings(&game, &field(), &[early]), "Dev").points, 1);
}

#[test]
fn flat_scoring_is_one_per_win() {
    assert_eq!((1..=6).map(|r| Scoring::PerWin.points(r)).sum::<u32>(), 6);
    assert_eq!(
        (1..=6).map(|r| Scoring::Doubling.points(r)).sum::<u32>(),
        63
    );
    assert_eq!(Scoring::Doubling.points(0), 0);
}
