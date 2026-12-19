//! ESPN's public scoreboard. One request returns a whole season's tournament:
//! `scoreboard?dates=<year>&seasontype=3&groups=100&limit=200`. The NCAA's own
//! scoreboard stopped publishing in 2026, which is what broke the Python backend.

use mma_core::TeamId;
use serde::Deserialize;

use crate::model::{Match, Round, Side, Status};
use crate::time::parse_utc;

const PREFIX: &str = "NCAA Men's Basketball Championship - ";

#[derive(Deserialize)]
struct Board {
    #[serde(default)]
    events: Vec<Event>,
}

#[derive(Deserialize)]
struct Event {
    id: String,
    date: String,
    competitions: Vec<Competition>,
}

#[derive(Deserialize)]
struct Competition {
    #[serde(default)]
    notes: Vec<Note>,
    status: EspnStatus,
    competitors: Vec<Competitor>,
}

#[derive(Deserialize)]
struct Note {
    headline: String,
}

#[derive(Deserialize)]
struct EspnStatus {
    #[serde(rename = "displayClock", default)]
    clock: String,
    #[serde(default)]
    period: u8,
    #[serde(rename = "type")]
    kind: StatusType,
}

#[derive(Deserialize)]
struct StatusType {
    state: String,
    #[serde(default)]
    completed: bool,
}

#[derive(Deserialize)]
struct Competitor {
    #[serde(default)]
    winner: Option<bool>,
    #[serde(default)]
    score: Option<String>,
    #[serde(rename = "curatedRank", default)]
    rank: Option<Rank>,
    team: Team,
}

#[derive(Deserialize)]
struct Rank {
    current: Option<u32>,
}

#[derive(Deserialize)]
struct Team {
    id: String,
    #[serde(rename = "shortDisplayName", default)]
    short: Option<String>,
    #[serde(default)]
    location: Option<String>,
}

/// The tournament's games in a scoreboard response. Other games, and games whose
/// round can't be read, are left out rather than failing the whole response.
pub fn parse(json: &str) -> Result<Vec<Match>, serde_json::Error> {
    let board: Board = serde_json::from_str(json)?;
    Ok(board.events.into_iter().filter_map(convert).collect())
}

/// `"... - West Region - 1st Round"` to its region and round.
pub fn headline(text: &str) -> Option<(Option<String>, Round)> {
    let rest = text.strip_prefix(PREFIX)?;
    let (region, round) = match rest.rsplit_once(" - ") {
        Some((region, round)) => (region.strip_suffix(" Region").map(str::to_string), round),
        None => (None, rest),
    };
    let round = match round {
        "First Four" | "Opening Round" => Round::PlayIn,
        "1st Round" | "First Round" => Round::RoundOf64,
        "2nd Round" | "Second Round" => Round::RoundOf32,
        "Sweet 16" => Round::Sweet16,
        "Elite 8" | "Elite Eight" => Round::Elite8,
        "Final Four" => Round::FinalFour,
        "National Championship" | "Championship" => Round::Title,
        _ => return None,
    };
    Some((region, round))
}

fn convert(event: Event) -> Option<Match> {
    let comp = event.competitions.into_iter().next()?;
    let (region, round) = comp.notes.iter().find_map(|n| headline(&n.headline))?;
    let starts_at = parse_utc(&event.date)?;
    let known: Vec<&Competitor> = comp
        .competitors
        .iter()
        .filter(|c| !is_placeholder(&c.team))
        .collect();
    let sides = known
        .iter()
        .map(|c| Side {
            team: TeamId(c.team.id.clone()),
            name: c
                .team
                .short
                .clone()
                .or(c.team.location.clone())
                .unwrap_or_default(),
            seed: c
                .rank
                .as_ref()
                .and_then(|r| r.current)
                .filter(|s| (1..=16).contains(s))
                .map(|s| s as u8),
            score: c.score.as_deref().and_then(|s| s.parse().ok()),
        })
        .collect();
    let winner = known
        .iter()
        .find(|c| c.winner == Some(true))
        .map(|c| TeamId(c.team.id.clone()));
    let status = match (comp.status.kind.state.as_str(), winner) {
        ("in", _) => Status::Live {
            period: comp.status.period,
            clock: comp.status.clock,
        },
        ("post", Some(winner)) if comp.status.kind.completed && known.len() == 2 => {
            Status::Final { winner }
        }
        _ => Status::Scheduled,
    };
    Some(Match {
        id: event.id,
        round,
        region,
        starts_at,
        sides,
        status,
    })
}

/// ESPN fills undecided games with a team called TBD, id -1.
fn is_placeholder(team: &Team) -> bool {
    team.id.starts_with('-') || team.id.is_empty()
}
