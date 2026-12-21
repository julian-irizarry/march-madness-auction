mod common;

use common::*;
use mma_core::*;

#[test]
fn field_makes_58_lots_with_two_bundles() {
    let lots = field().lots();
    assert_eq!(lots.len(), 58);
    let bundles: Vec<_> = lots.iter().filter(|l| l.slots.len() > 1).collect();
    assert_eq!(bundles.len(), 2);
    assert!(bundles.iter().all(|l| l.slots.len() == 4));
}

#[test]
fn names_are_trimmed_and_checked() {
    let (mut game, _) = lobby(&[]);
    let join = |name: &str| env(Actor::Guest, 0, Command::Join { name: name.into() });
    assert_eq!(game.decide(&join("")), Err(Reject::BadName));
    assert_eq!(game.decide(&join("   ")), Err(Reject::BadName));
    assert_eq!(game.decide(&join("<script>")), Err(Reject::BadName));
    assert_eq!(game.decide(&join(&"a".repeat(21))), Err(Reject::BadName));
    assert_eq!(game.decide(&join(" priya ")), Err(Reject::NameTaken));
    let events = game.handle(&join("  Mary   Jo ")).unwrap();
    assert_eq!(
        events,
        vec![Event::PlayerJoined {
            player: PlayerId(1),
            name: "Mary Jo".into()
        }]
    );
}

#[test]
fn lobby_fills_up() {
    let (mut game, _) = lobby(&[]);
    let settings = Settings {
        max_players: 2,
        ..Settings::default()
    };
    game.handle(&env(p(0), 0, Command::Configure { settings }))
        .unwrap();
    game.handle(&env(Actor::Guest, 0, Command::Join { name: "Dev".into() }))
        .unwrap();
    let late = env(
        Actor::Guest,
        0,
        Command::Join {
            name: "Tasha".into(),
        },
    );
    assert_eq!(game.decide(&late), Err(Reject::GameFull));
}

#[test]
fn a_circle_seats_sixteen_at_most() {
    let (game, _) = lobby(&[]);
    assert_eq!(Settings::default().max_players, MAX_PLAYERS);
    let crowded = Settings {
        max_players: MAX_PLAYERS + 1,
        ..Settings::default()
    };
    let configure = env(p(0), 0, Command::Configure { settings: crowded });
    assert_eq!(game.decide(&configure), Err(Reject::BadSettings));
}

#[test]
fn configuring_the_same_settings_adds_nothing() {
    let (game, _) = lobby(&[]);
    let settings = game.settings.clone();
    let same = env(p(0), 0, Command::Configure { settings });
    assert_eq!(game.decide(&same), Ok(vec![]));
}

#[test]
fn only_the_host_starts_and_only_before_tip_off() {
    let (mut game, _) = lobby(&[]);
    assert_eq!(
        game.decide(&env(p(0), 0, Command::Start { seed: 1 })),
        Err(Reject::TooFewPlayers)
    );
    game.handle(&env(Actor::Guest, 0, Command::Join { name: "Dev".into() }))
        .unwrap();
    assert_eq!(
        game.decide(&env(p(1), 0, Command::Start { seed: 1 })),
        Err(Reject::NotHost)
    );
    assert_eq!(
        game.decide(&env(Actor::Guest, 0, Command::Start { seed: 1 })),
        Err(Reject::NotAPlayer)
    );
    assert_eq!(
        game.decide(&env(p(0), CUTOFF, Command::Start { seed: 1 })),
        Err(Reject::TournamentStarted)
    );
    game.handle(&env(p(0), CUTOFF - 1, Command::Start { seed: 1 }))
        .unwrap();
    let join = env(
        Actor::Guest,
        0,
        Command::Join {
            name: "Tasha".into(),
        },
    );
    assert_eq!(game.decide(&join), Err(Reject::NotInLobby));
}

#[test]
fn a_countdown_comes_before_the_first_lot() {
    let (mut game, _) = lobby(&["Dev"]);
    let events = game
        .handle(&env(p(0), 0, Command::Start { seed: 7 }))
        .unwrap();
    let [Event::AuctionStarted { order, opens }] = events.as_slice() else {
        panic!("{events:?}")
    };
    assert_eq!(*opens, Some(START_COUNTDOWN_MS));
    let first = order[0];
    let bid = env(
        p(1),
        1_000,
        Command::Bid {
            lot: first,
            amount: 5,
        },
    );
    assert_eq!(game.decide(&bid), Err(Reject::LotClosed));
    let early = env(Actor::Server, START_COUNTDOWN_MS - 1, Command::Tick);
    assert_eq!(game.decide(&early), Ok(vec![]));
    let opened = game
        .handle(&env(Actor::Server, START_COUNTDOWN_MS, Command::Tick))
        .unwrap();
    assert_eq!(
        opened,
        vec![Event::LotOpened {
            lot: first,
            deadline: START_COUNTDOWN_MS + game.settings.open_clock_ms,
        }]
    );
}

#[test]
fn games_started_before_the_countdown_still_replay() {
    let (_, mut log) = lobby(&["Dev"]);
    let old = r#"[{"event":"auction_started","order":[3,1,2]},{"event":"lot_opened","lot":3,"deadline":15000}]"#;
    log.extend(serde_json::from_str::<Vec<Event>>(old).unwrap());
    let game = Game::replay(&log).unwrap();
    let Phase::Auction(a) = &game.phase else {
        panic!()
    };
    assert_eq!(a.current(), LotId(3));
    assert_eq!(a.lot, LotState::Open { deadline: 15_000 });
}

#[test]
fn the_order_is_a_shuffle_of_every_lot() {
    let (game, _) = auction();
    let Phase::Auction(a) = &game.phase else {
        panic!()
    };
    let mut order = a.order.clone();
    order.sort();
    assert_eq!(order, game.lots.iter().map(|l| l.id).collect::<Vec<_>>());
    assert_ne!(a.order, order, "seed 7 should not leave the order sorted");
}

#[test]
fn bids_are_checked() {
    let (mut game, _) = auction();
    let lot = current(&game);
    let bid = |who: Actor, at: Millis, lot: LotId, amount: Dollars| {
        env(who, at, Command::Bid { lot, amount })
    };
    let other = LotId(if lot.0 == 0 { 1 } else { 0 });

    assert_eq!(
        game.decide(&bid(Actor::Guest, 2_000, lot, 5)),
        Err(Reject::NotAPlayer)
    );
    assert_eq!(
        game.decide(&bid(p(9), 2_000, lot, 5)),
        Err(Reject::NotAPlayer)
    );
    assert_eq!(
        game.decide(&bid(p(1), 2_000, other, 5)),
        Err(Reject::WrongLot { current: lot })
    );
    assert_eq!(
        game.decide(&bid(p(1), 2_000, lot, 0)),
        Err(Reject::TooLow { high: 0 })
    );
    assert_eq!(
        game.decide(&bid(p(1), 2_000, lot, 101)),
        Err(Reject::OverBalance { balance: 100 })
    );

    game.handle(&bid(p(1), 2_000, lot, 10)).unwrap();
    assert_eq!(
        game.decide(&bid(p(1), 2_100, lot, 12)),
        Err(Reject::AlreadyHigh)
    );
    assert_eq!(
        game.decide(&bid(p(2), 2_100, lot, 10)),
        Err(Reject::TooLow { high: 10 })
    );
    game.handle(&bid(p(2), 2_100, lot, 11)).unwrap();
}

#[test]
fn a_bid_never_shortens_the_clock() {
    let (mut game, _) = auction();
    let lot = current(&game);
    // The lot opened at 1000 with 15 s to wait; a bid at 2000 keeps that deadline.
    game.handle(&env(p(1), 2_000, Command::Bid { lot, amount: 1 }))
        .unwrap();
    assert_eq!(deadline(&game), 16_000);
    // A bid at 12000 pushes it to 12000 plus the 8 s bid clock.
    game.handle(&env(p(2), 12_000, Command::Bid { lot, amount: 2 }))
        .unwrap();
    assert_eq!(deadline(&game), 20_000);
}

#[test]
fn a_bid_at_the_deadline_is_too_late() {
    let (game, _) = auction();
    let lot = current(&game);
    let at = deadline(&game);
    assert_eq!(
        game.decide(&env(p(1), at, Command::Bid { lot, amount: 1 })),
        Err(Reject::LotClosed)
    );
}

#[test]
fn nobody_bids_and_the_lot_goes_unsold() {
    let (mut game, _) = auction();
    let lot = current(&game);
    assert_eq!(
        game.handle(&env(Actor::Server, deadline(&game) - 1, Command::Tick)),
        Ok(vec![])
    );
    let events = game
        .handle(&env(Actor::Server, deadline(&game), Command::Tick))
        .unwrap();
    assert!(matches!(events[..], [Event::LotUnsold { lot: l, .. }] if l == lot));
    assert_eq!(game.owner(lot), None);
}

#[test]
fn the_high_bidder_wins_and_pays() {
    let (mut game, mut log) = auction();
    let lot = current(&game);
    game.handle(&env(p(1), 2_000, Command::Bid { lot, amount: 30 }))
        .unwrap();
    game.handle(&env(p(2), 3_000, Command::Bid { lot, amount: 31 }))
        .unwrap();
    finish_lot(&mut game, &mut log);
    let (owner, purchase) = game.owner(lot).unwrap();
    assert_eq!((owner, purchase.price), (PlayerId(2), 31));
    assert_eq!(game.players[&PlayerId(2)].balance, 69);
    assert_eq!(game.players[&PlayerId(1)].balance, 100);
    assert_ne!(current(&game), lot);
}

#[test]
fn bids_are_counted_per_player_and_per_lot() {
    let (mut game, mut log) = auction();
    let lot = current(&game);
    for (who, at, amount) in [(1, 2_000, 5), (2, 3_000, 6), (1, 4_000, 7), (2, 5_000, 8)] {
        log.extend(
            game.handle(&env(p(who), at, Command::Bid { lot, amount }))
                .unwrap(),
        );
    }
    finish_lot(&mut game, &mut log);
    let (_, purchase) = game.owner(lot).unwrap();
    assert_eq!((purchase.bids, purchase.rival), (4, Some(PlayerId(1))));
    assert_eq!(game.players[&PlayerId(1)].bids, 2);
    assert_eq!(game.players[&PlayerId(0)].bids, 0);
    // The next lot starts its own count, and a lone bidder beat nobody.
    let next = current(&game);
    let at = deadline(&game) - 1;
    log.extend(
        game.handle(&env(
            p(0),
            at,
            Command::Bid {
                lot: next,
                amount: 1,
            },
        ))
        .unwrap(),
    );
    finish_lot(&mut game, &mut log);
    let (_, bought) = game.owner(next).unwrap();
    assert_eq!((bought.bids, bought.rival), (1, None));
    // Replaying the log counts the same.
    assert_eq!(Game::replay(&log).unwrap().players, game.players);
}

#[test]
fn bids_wait_while_paused_and_time_is_kept() {
    let (mut game, _) = auction();
    let lot = current(&game);
    game.handle(&env(p(1), 2_000, Command::Bid { lot, amount: 5 }))
        .unwrap();
    assert_eq!(
        game.decide(&env(p(1), 3_000, Command::Pause)),
        Err(Reject::NotHost)
    );
    game.handle(&env(p(0), 10_000, Command::Pause)).unwrap();
    assert_eq!(game.next_wakeup(), None);
    assert_eq!(
        game.decide(&env(p(2), 11_000, Command::Bid { lot, amount: 6 })),
        Err(Reject::Paused)
    );
    assert_eq!(
        game.handle(&env(Actor::Server, 99_000, Command::Tick)),
        Ok(vec![])
    );
    game.handle(&env(p(0), 100_000, Command::Resume)).unwrap();
    // 6 s were left at the pause (deadline 16000, paused at 10000).
    assert_eq!(deadline(&game), 106_000);
}

#[test]
fn a_restart_gives_the_lot_a_fresh_clock() {
    let (mut game, _) = auction();
    let at = deadline(&game) + 60_000;
    assert_eq!(
        game.decide(&env(p(0), at, Command::Recover)),
        Err(Reject::NotHost)
    );
    game.handle(&env(Actor::Server, at, Command::Recover))
        .unwrap();
    assert_eq!(deadline(&game), at + Settings::default().bid_clock_ms);
}

#[test]
fn the_auction_ends_after_the_last_lot() {
    let (mut game, mut log) = auction();
    while matches!(game.phase, Phase::Auction(_)) {
        let lot = current(&game);
        let at = deadline(&game) - 1_000;
        let _ = game
            .handle(&env(p(1), at, Command::Bid { lot, amount: 1 }))
            .map(|e| log.extend(e));
        finish_lot(&mut game, &mut log);
    }
    assert!(matches!(game.phase, Phase::Drafted { .. }));
    assert_eq!(game.next_wakeup(), None);
    // Player 1 bid $1 on every lot until the money ran out.
    assert_eq!(game.players[&PlayerId(1)].won.len(), 58);
    assert_eq!(game.players[&PlayerId(1)].balance, 42);
    assert_eq!(
        game.decide(&env(p(1), 0, Command::Pause)),
        Err(Reject::NotHost)
    );
    assert_eq!(
        game.decide(&env(p(0), 0, Command::Pause)),
        Err(Reject::NotInAuction)
    );
}

#[test]
fn replaying_the_log_rebuilds_the_game() {
    let (mut game, mut log) = auction();
    let lot = current(&game);
    log.extend(
        game.handle(&env(p(1), 2_000, Command::Bid { lot, amount: 9 }))
            .unwrap(),
    );
    finish_lot(&mut game, &mut log);
    let json = serde_json::to_string(&log).unwrap();
    let back: Vec<Event> = serde_json::from_str(&json).unwrap();
    assert_eq!(Game::replay(&back), Some(game));
}

#[test]
fn wire_format_is_tagged_snake_case() {
    let cmd: Command = serde_json::from_str(r#"{"cmd":"bid","lot":18,"amount":24}"#).unwrap();
    assert_eq!(
        cmd,
        Command::Bid {
            lot: LotId(18),
            amount: 24
        }
    );
    let reject = serde_json::to_string(&Reject::TooLow { high: 24 }).unwrap();
    assert_eq!(reject, r#"{"reason":"too_low","high":24}"#);
}
