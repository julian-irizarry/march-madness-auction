use std::collections::BTreeMap;

use mma_core::{Field, MatchResult, Millis, TeamId};
use mma_tournament::time::{MINUTE, parse_utc};
use mma_tournament::*;

const Y2026: &str = include_str!("fixtures/espn-2026.json");
const Y2027: &str = include_str!("fixtures/espn-2027-placeholders.json");

fn season(json: &str, year: i32) -> Tournament {
    let mut t = Tournament::new(year);
    t.update(espn::parse(json).unwrap());
    t
}

fn at(s: &str) -> Millis {
    parse_utc(s).unwrap()
}

fn id(t: &Tournament, name: &str) -> TeamId {
    t.matches
        .values()
        .flat_map(|m| &m.sides)
        .find(|s| s.name == name)
        .unwrap_or_else(|| panic!("no team called {name}"))
        .team
        .clone()
}

fn slot_teams(t: &Tournament, field: &Field, region: &str, seed: u8) -> Vec<String> {
    let slot = field
        .slots
        .iter()
        .find(|s| s.region == region && s.seed == seed)
        .unwrap();
    let mut names: Vec<String> = slot
        .teams
        .iter()
        .map(|id| t.team_name(id).unwrap().to_string())
        .collect();
    names.sort();
    names
}

#[test]
fn reads_every_game_of_2026() {
    let t = season(Y2026, 2026);
    let mut rounds: BTreeMap<Round, usize> = BTreeMap::new();
    for m in t.matches.values() {
        *rounds.entry(m.round).or_default() += 1;
    }
    let counts: Vec<usize> = rounds.values().copied().collect();
    assert_eq!(counts, [4, 32, 16, 8, 4, 2, 1]);
    assert!(
        t.matches
            .values()
            .all(|m| matches!(m.status, Status::Final { .. }))
    );
    assert!(t.is_over());
    assert_eq!(t.next_poll(at("2026-04-07T12:00Z")), None);
}

#[test]
fn the_2026_field_has_its_first_four_pairs_on_their_lines() {
    let t = season(Y2026, 2026);
    let field = t.field().expect("a complete field");
    assert_eq!(field.slots.len(), 64);
    let regions: Vec<&str> = field
        .slots
        .iter()
        .step_by(16)
        .map(|s| s.region.as_str())
        .collect();
    assert_eq!(regions, ["East", "Midwest", "South", "West"]);
    assert_eq!(slot_teams(&t, &field, "West", 11), ["NC State", "Texas"]);
    assert_eq!(slot_teams(&t, &field, "Midwest", 16), ["Howard", "UMBC"]);
    assert_eq!(slot_teams(&t, &field, "East", 1), ["Duke"]);
    assert_eq!(field.slots.iter().filter(|s| s.teams.len() == 2).count(), 4);
    assert_eq!(field.lots().len(), 58);
}

#[test]
fn the_cutoff_is_the_first_round_of_64_tip() {
    let t = season(Y2026, 2026);
    let first = t
        .matches
        .values()
        .filter(|m| m.round == Round::RoundOf64)
        .map(|m| m.starts_at)
        .min();
    assert_eq!(t.cutoff(), first);
    let play_in_last = t
        .matches
        .values()
        .filter(|m| m.round == Round::PlayIn)
        .map(|m| m.starts_at)
        .max();
    assert!(play_in_last < t.cutoff());
}

#[test]
fn results_carry_round_winner_and_loser() {
    let t = season(Y2026, 2026);
    let results = t.results();
    assert_eq!(results.len(), 67);
    let title = results.last().unwrap();
    assert_eq!(
        title,
        &MatchResult {
            round: 6,
            winner: id(&t, "Michigan"),
            loser: id(&t, "UConn"),
            started_at: title.started_at,
        }
    );
    let play_in = results.iter().filter(|r| r.round == 0).count();
    assert_eq!(play_in, 4);
}

#[test]
fn the_field_holds_before_the_first_four_is_played() {
    // Roll 2026 back to Selection Sunday: play-in games scheduled, their slots TBD.
    let mut t = season(Y2026, 2026);
    let play_in_teams: Vec<TeamId> = t
        .matches
        .values()
        .filter(|m| m.round == Round::PlayIn)
        .flat_map(|m| m.sides.iter().map(|s| s.team.clone()))
        .collect();
    for m in t.matches.values_mut() {
        if m.round == Round::PlayIn {
            m.status = Status::Scheduled;
        }
        if m.round == Round::RoundOf64 {
            m.status = Status::Scheduled;
            m.sides.retain(|s| !play_in_teams.contains(&s.team));
        }
        if m.round > Round::RoundOf64 {
            m.sides.clear();
            m.status = Status::Scheduled;
        }
    }
    let field = t.field().expect("play-in games fill their lines");
    assert_eq!(slot_teams(&t, &field, "West", 11), ["NC State", "Texas"]);
    assert_eq!(
        field,
        season(Y2026, 2026).field().unwrap(),
        "same field before and after"
    );
    assert!(t.results().is_empty());
}

#[test]
fn placeholders_before_selection_sunday_have_no_field() {
    let t = season(Y2027, 2027);
    assert!(!t.matches.is_empty());
    assert!(t.matches.values().all(|m| m.sides.is_empty()));
    let play_in = t
        .matches
        .values()
        .filter(|m| m.round == Round::PlayIn)
        .count();
    assert_eq!(play_in, 12, "2027 lists twelve opening-round games");
    assert_eq!(t.field(), None);
    assert_eq!(t.cutoff(), None);
    assert!(t.results().is_empty());
    assert_eq!(t.next_poll(at("2026-12-19T12:00Z")), Some(24 * 60 * MINUTE));
    assert_eq!(t.next_poll(at("2027-03-10T12:00Z")), Some(60 * MINUTE));
}

#[test]
fn polls_fast_around_live_games() {
    let mut t = season(Y2026, 2026);
    let title = t
        .matches
        .values_mut()
        .find(|m| m.round == Round::Title)
        .unwrap();
    let tip = title.starts_at;
    title.status = Status::Scheduled;
    assert_eq!(t.next_poll(tip - 3 * 60 * MINUTE), Some(60 * MINUTE));
    assert_eq!(t.next_poll(tip - 40 * MINUTE), Some(30 * MINUTE));
    assert_eq!(t.next_poll(tip - 10 * MINUTE), Some(30_000));
    let title = t
        .matches
        .values_mut()
        .find(|m| m.round == Round::Title)
        .unwrap();
    title.status = Status::Live {
        period: 2,
        clock: "4:12".into(),
    };
    assert_eq!(t.next_poll(tip + 90 * MINUTE), Some(30_000));
}

#[test]
fn update_reports_only_what_changed() {
    let mut t = season(Y2026, 2026);
    assert!(t.update(espn::parse(Y2026).unwrap()).is_empty());
    let mut again = espn::parse(Y2026).unwrap();
    let m = again.iter_mut().find(|m| m.round == Round::Title).unwrap();
    m.status = Status::Live {
        period: 2,
        clock: "0:31".into(),
    };
    let changed = t.update(again);
    assert_eq!(changed.len(), 1);
    assert!(!t.is_over());
}

#[test]
fn headlines() {
    let h = |s: &str| espn::headline(&format!("NCAA Men's Basketball Championship - {s}"));
    assert_eq!(
        h("West Region - First Four"),
        Some((Some("West".into()), Round::PlayIn))
    );
    assert_eq!(h("Opening Round"), Some((None, Round::PlayIn)));
    assert_eq!(
        h("East Region - 1st Round"),
        Some((Some("East".into()), Round::RoundOf64))
    );
    assert_eq!(h("Final Four"), Some((None, Round::FinalFour)));
    assert_eq!(h("National Championship"), Some((None, Round::Title)));
    assert_eq!(h("Consolation"), None);
    assert_eq!(espn::headline("NIT - Semifinal"), None);
}

#[test]
fn a_bracket_file_round_trips() {
    let matches = espn::parse(Y2026).unwrap();
    let json = serde_json::to_string(&matches).unwrap();
    let back: Vec<Match> = serde_json::from_str(&json).unwrap();
    assert_eq!(back, matches);
}

#[test]
fn retries_back_off_to_half_an_hour() {
    assert_eq!(retry_delay(0), 30_000);
    assert_eq!(retry_delay(1), 60_000);
    assert_eq!(retry_delay(10), 30 * MINUTE);
}

#[test]
fn auction_standings_from_real_results() {
    use mma_core::*;
    let t = season(Y2026, 2026);
    let field = t.field().unwrap();
    let cutoff = t.cutoff().unwrap();
    let created = Game::create(Settings::default(), "Priya", &field, cutoff, false).unwrap();
    let mut game = Game::from_created(&created).unwrap();
    let guest = |name: &str| Envelope {
        actor: Actor::Guest,
        at: 0,
        command: Command::Join { name: name.into() },
    };
    game.handle(&guest("Dev")).unwrap();
    let start = cutoff - 60 * MINUTE;
    game.handle(&Envelope {
        actor: Actor::Player(PlayerId(0)),
        at: start,
        command: Command::Start { seed: 3 },
    })
    .unwrap();
    // Dev buys the lot holding Michigan for $40; every other lot goes unsold.
    let michigan = field.slot_of(&id(&t, "Michigan")).unwrap();
    while let Some(due) = game.next_wakeup() {
        if let Phase::Auction(a) = &game.phase {
            let lot = a.current();
            if game.lots[usize::from(lot.0)].slots.contains(&michigan)
                && matches!(a.lot, LotState::Open { .. })
            {
                let bid = Command::Bid { lot, amount: 40 };
                game.handle(&Envelope {
                    actor: Actor::Player(PlayerId(1)),
                    at: due - 1,
                    command: bid,
                })
                .unwrap();
                continue;
            }
        }
        game.handle(&Envelope {
            actor: Actor::Server,
            at: due,
            command: Command::Tick,
        })
        .unwrap();
    }
    assert!(game.next_wakeup().is_none());
    let rows = standings(&game, &field, &t.results());
    assert_eq!(
        (rows[0].name.as_str(), rows[0].points, rows[0].spent),
        ("Dev", 6, 40)
    );
}
