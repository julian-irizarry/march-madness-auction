//! Random games: any mix of commands from anyone, at any time, keeps the rules.

mod common;

use std::collections::HashSet;

use common::*;
use mma_core::*;
use proptest::prelude::*;

fn actor() -> impl Strategy<Value = Actor> {
    prop_oneof![
        Just(Actor::Guest),
        Just(Actor::Server),
        (0u32..5).prop_map(|n| Actor::Player(PlayerId(n)))
    ]
}

fn command() -> impl Strategy<Value = Command> {
    prop_oneof![
        1 => "[A-Za-z ]{0,8}".prop_map(|name| Command::Join { name }),
        1 => Just(Command::Leave),
        1 => (0u32..5).prop_map(|n| Command::Kick { player: PlayerId(n) }),
        1 => any::<u64>().prop_map(|seed| Command::Start { seed }),
        4 => (0u16..60, 0u32..120).prop_map(|(lot, amount)| Command::Bid { lot: LotId(lot), amount }),
        1 => Just(Command::Pause),
        1 => Just(Command::Resume),
        4 => Just(Command::Tick),
        1 => Just(Command::Recover),
    ]
}

/// Bids name the lot on the block more often than chance, so lots actually sell.
fn aim(game: &Game, command: Command) -> Command {
    match (command, &game.phase) {
        (Command::Bid { lot, amount }, Phase::Auction(a)) if lot.0 % 2 == 0 => Command::Bid {
            lot: a.current(),
            amount,
        },
        (c, _) => c,
    }
}

fn check(game: &Game) {
    let budget = game.settings.budget;
    let mut sold = HashSet::new();
    for p in game.players.values() {
        let spent: Dollars = p.won.iter().map(|w| w.price).sum();
        assert_eq!(p.balance + spent, budget, "money is neither made nor lost");
        for w in &p.won {
            assert!(sold.insert(w.lot), "lot {:?} has two owners", w.lot);
        }
    }
    if let Phase::Auction(a) = &game.phase {
        assert!(a.index < a.order.len());
        if let LotState::Bidding { high, .. } = a.lot {
            assert!(
                high.amount <= game.players[&high.player].balance,
                "a high bid the bidder can't pay"
            );
        }
    }
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(400))]

    #[test]
    fn rules_hold_and_the_log_rebuilds_the_game(steps in prop::collection::vec((actor(), 0i64..20_000, command()), 1..400)) {
        let (mut game, mut log) = lobby(&["Dev"]);
        let mut at = 0;
        for (who, gap, command) in steps {
            at += gap;
            let command = aim(&game, command);
            let before = game.clone();
            match game.handle(&env(who, at, command)) {
                Ok(events) => log.extend(events),
                Err(_) => prop_assert_eq!(&game, &before, "a refused command changed the game"),
            }
            check(&game);
        }
        prop_assert_eq!(Game::replay(&log), Some(game));
    }

    #[test]
    fn ticking_always_finishes_the_auction(seed in any::<u64>(), bids in prop::collection::vec((0u32..3, 1u32..40), 0..200)) {
        let (mut game, mut log) = lobby(&["Dev", "Tasha"]);
        log.extend(game.handle(&env(p(0), 0, Command::Start { seed })).unwrap());
        let mut bids = bids.into_iter();
        let mut ticks = 0;
        while let Some(at) = game.next_wakeup() {
            if let (Some((n, amount)), Phase::Auction(a)) = (bids.next(), &game.phase) {
                let lot = a.current();
                let _ = game.handle(&env(p(n), at - 1, Command::Bid { lot, amount })).map(|e| log.extend(e));
            }
            let at = game.next_wakeup().unwrap();
            log.extend(game.handle(&env(Actor::Server, at, Command::Tick)).unwrap());
            check(&game);
            ticks += 1;
            prop_assert!(ticks < 10_000, "the auction never ended");
        }
        prop_assert!(matches!(game.phase, Phase::Drafted { .. }), "ended in {:?}", game.phase);
    }
}
