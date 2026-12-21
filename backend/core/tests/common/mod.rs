#![allow(dead_code)]

use mma_core::*;

pub const REGIONS: [&str; 4] = ["East", "West", "South", "Midwest"];
pub const CUTOFF: Millis = 1_000_000_000;

/// A 64-line field. East's 11 line and West's 16 line still hold their First Four pairs.
pub fn field() -> Field {
    let mut slots = vec![];
    for (r, region) in REGIONS.iter().enumerate() {
        for seed in 1..=16u8 {
            let teams = match (r, seed) {
                (0, 11) => vec![team("east-11a"), team("east-11b")],
                (1, 16) => vec![team("west-16a"), team("west-16b")],
                _ => vec![team(&format!("{}-{seed}", region.to_lowercase()))],
            };
            slots.push(Slot {
                id: SlotId((r * 16) as u8 + seed - 1),
                region: region.to_string(),
                seed,
                teams,
            });
        }
    }
    Field { slots }
}

pub fn team(id: &str) -> TeamId {
    TeamId(id.to_string())
}

pub fn env(actor: Actor, at: Millis, command: Command) -> Envelope {
    Envelope { actor, at, command }
}

pub fn p(n: u32) -> Actor {
    Actor::Player(PlayerId(n))
}

/// A lobby with the host and `others` more players, each log returned alongside.
pub fn lobby(others: &[&str]) -> (Game, Vec<Event>) {
    let created = Game::create(Settings::default(), "Priya", &field(), CUTOFF, false).unwrap();
    let mut game = Game::from_created(&created).unwrap();
    let mut log = vec![created];
    for name in others {
        log.extend(
            game.handle(&env(
                Actor::Guest,
                0,
                Command::Join {
                    name: name.to_string(),
                },
            ))
            .unwrap(),
        );
    }
    (game, log)
}

/// A started auction with players 0 (host), 1 and 2, the first lot open at time 1000.
pub fn auction() -> (Game, Vec<Event>) {
    let (mut game, mut log) = lobby(&["Dev", "Tasha"]);
    let start = 1_000 - START_COUNTDOWN_MS;
    log.extend(
        game.handle(&env(p(0), start, Command::Start { seed: 7 }))
            .unwrap(),
    );
    log.extend(
        game.handle(&env(Actor::Server, 1_000, Command::Tick))
            .unwrap(),
    );
    (game, log)
}

pub fn current(game: &Game) -> LotId {
    match &game.phase {
        Phase::Auction(a) => a.current(),
        other => panic!("not in an auction: {other:?}"),
    }
}

pub fn deadline(game: &Game) -> Millis {
    game.next_wakeup().expect("a running clock")
}

/// Ticks at each deadline until the lot on the block changes or the auction ends.
pub fn finish_lot(game: &mut Game, log: &mut Vec<Event>) {
    let lot = current(game);
    while matches!(game.phase, Phase::Auction(_)) && current(game) == lot {
        let at = deadline(game);
        log.extend(game.handle(&env(Actor::Server, at, Command::Tick)).unwrap());
    }
}
