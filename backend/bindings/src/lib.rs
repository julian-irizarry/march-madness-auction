//! Renders every type the frontend sends or receives into one TypeScript file.
//!
//! `tests/current.rs` fails when `frontend/src/api/protocol.ts` is out of date;
//! `UPDATE_BINDINGS=1 cargo test -p mma-bindings` rewrites it.

use mma_core::{
    Auction, Bid, Field, Game, Lot, LotId, LotState, Phase, Player, PlayerId, Purchase, Reject,
    Scoring, Settings, Slot, SlotId, Standing, TeamId,
};
use mma_server::code::GameCode;
use mma_server::protocol::{
    ApiErrorKind, ClientCommand, ClientMessage, CreateBody, ErrorBody, JoinBody, SeasonInfo,
    SeasonMatches, Seat, ServerMessage, View,
};
use mma_tournament::{Match, Round, Side, Status};
use ts_rs::{Config, TS};

/// Where the file lives, from this crate's directory.
pub const PATH: &str = "../../frontend/src/api/protocol.ts";

pub fn render() -> String {
    // Timestamps and event numbers fit in a JS number for millions of years.
    let cfg = Config::default().with_large_int("number");
    let decls = [
        GameCode::decl(&cfg),
        PlayerId::decl(&cfg),
        LotId::decl(&cfg),
        SlotId::decl(&cfg),
        TeamId::decl(&cfg),
        Scoring::decl(&cfg),
        Settings::decl(&cfg),
        Slot::decl(&cfg),
        Field::decl(&cfg),
        Lot::decl(&cfg),
        Purchase::decl(&cfg),
        Player::decl(&cfg),
        Bid::decl(&cfg),
        LotState::decl(&cfg),
        Auction::decl(&cfg),
        Phase::decl(&cfg),
        Game::decl(&cfg),
        mma_core::Event::decl(&cfg),
        Reject::decl(&cfg),
        Standing::decl(&cfg),
        Round::decl(&cfg),
        Side::decl(&cfg),
        Status::decl(&cfg),
        Match::decl(&cfg),
        View::decl(&cfg),
        ClientCommand::decl(&cfg),
        ClientMessage::decl(&cfg),
        ServerMessage::decl(&cfg),
        SeasonInfo::decl(&cfg),
        SeasonMatches::decl(&cfg),
        CreateBody::decl(&cfg),
        JoinBody::decl(&cfg),
        Seat::decl(&cfg),
        ApiErrorKind::decl(&cfg),
        ErrorBody::decl(&cfg),
    ];
    let mut out = String::from(
        "// Generated from the Rust types by backend/bindings. Don't edit by hand:\n\
         // run `UPDATE_BINDINGS=1 cargo test -p mma-bindings` in backend/.\n",
    );
    for decl in decls {
        out.push('\n');
        out.push_str("export ");
        out.push_str(&decl);
        out.push('\n');
    }
    out
}
