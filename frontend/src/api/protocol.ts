// Generated from the Rust types by backend/bindings. Don't edit by hand:
// run `UPDATE_BINDINGS=1 cargo test -p mma-bindings` in backend/.

export type GameCode = string;

export type PlayerId = number;

export type LotId = number;

export type SlotId = number;

export type TeamId = string;

export type Scoring = "per_win" | "doubling";

export type Settings = { budget: number, 
/**
 * A bid keeps the lot open at least this long.
 */
bid_clock_ms: number, 
/**
 * How long a lot waits for its first bid before going unsold.
 */
open_clock_ms: number, 
/**
 * The pause after a sale, so the call can react.
 */
between_lots_ms: number, max_players: number, scoring: Scoring, };

export type Slot = { id: SlotId, region: string, seed: number, teams: Array<TeamId>, };

export type Field = { slots: Array<Slot>, };

export type Lot = { id: LotId, slots: Array<SlotId>, };

export type Purchase = { lot: LotId, price: number, 
/**
 * A team only scores for games that start after this.
 */
at: number, 
/**
 * Bids the lot drew.
 */
bids: number, 
/**
 * The last player the buyer outbid, if anyone.
 */
rival: PlayerId | null, };

export type Player = { name: string, balance: number, won: Array<Purchase>, 
/**
 * Every bid this player has placed.
 */
bids: number, };

export type Bid = { player: PlayerId, amount: number, };

export type LotState = { "state": "starting", deadline: number, } | { "state": "open", deadline: number, } | { "state": "bidding", high: Bid, deadline: number, } | { "state": "between", deadline: number, };

export type Auction = { order: Array<LotId>, 
/**
 * Position in `order` of the lot on the block.
 */
index: number, lot: LotState, 
/**
 * Time left on the clock while the host has paused.
 */
paused: number | null, 
/**
 * Bids on the lot on the block so far.
 */
bids: number, 
/**
 * The last player outbid on the lot on the block.
 */
rival: PlayerId | null, };

export type Phase = { "phase": "lobby" } | { "phase": "auction" } & Auction | { "phase": "drafted", at: number, };

export type Game = { settings: Settings, host: PlayerId, players: { [key in PlayerId]: Player }, lots: Array<Lot>, 
/**
 * The first round-of-64 tip-off. Start is refused from then on.
 */
cutoff: number, 
/**
 * On a past season's bracket: every result scores, whenever it was played.
 */
practice: boolean, phase: Phase, next_player: number, };

export type Event = { "event": "created", settings: Settings, host_name: string, lots: Array<Lot>, cutoff: number, 
/**
 * On a past season's bracket, for trying the game out.
 */
practice: boolean, } | { "event": "player_joined", player: PlayerId, name: string, } | { "event": "player_left", player: PlayerId, } | { "event": "player_kicked", player: PlayerId, } | { "event": "configured", settings: Settings, } | { "event": "auction_started", order: Array<LotId>, 
/**
 * When the countdown ends and the first lot opens. Games started before the
 * countdown existed have none: their first lot opened at once.
 */
opens: number | null, } | { "event": "lot_opened", lot: LotId, deadline: number, } | { "event": "bid_placed", lot: LotId, player: PlayerId, amount: number, deadline: number, } | { "event": "lot_sold", lot: LotId, player: PlayerId, price: number, at: number, next: number, } | { "event": "lot_unsold", lot: LotId, next: number, } | { "event": "paused", remaining: number, } | { "event": "resumed", deadline: number, } | { "event": "auction_ended", at: number, };

export type Reject = { "reason": "not_a_player" } | { "reason": "already_joined" } | { "reason": "not_host" } | { "reason": "not_in_lobby" } | { "reason": "not_in_auction" } | { "reason": "bad_name" } | { "reason": "name_taken" } | { "reason": "game_full" } | { "reason": "host_cannot_leave" } | { "reason": "bad_settings" } | { "reason": "no_field" } | { "reason": "too_few_players" } | { "reason": "tournament_started" } | { "reason": "paused" } | { "reason": "not_paused" } | { "reason": "wrong_lot", current: LotId, } | { "reason": "lot_closed" } | { "reason": "too_low", high: number, } | { "reason": "already_high" } | { "reason": "over_balance", balance: number, };

export type Standing = { player: PlayerId, name: string, points: number, spent: number, lots: number, 
/**
 * Lots with at least one team still in the tournament.
 */
alive: number, };

export type Round = "play_in" | "round_of64" | "round_of32" | "sweet16" | "elite8" | "final_four" | "title";

export type Side = { team: TeamId, name: string, seed: number | null, score: number | null, };

export type Status = { "state": "scheduled" } | { "state": "live", period: number, clock: string, } | { "state": "final", winner: TeamId, };

export type Match = { id: string, round: Round, 
/**
 * None for the Final Four and title game, and for placeholders.
 */
region: string | null, starts_at: number, 
/**
 * Known teams only: a placeholder has none, a half-decided game one.
 */
sides: Array<Side>, status: Status, };

export type View = { code: GameCode, year: number, seq: number, game: Game, field: Field, };

export type ClientCommand = { "cmd": "bid", lot: LotId, amount: number, } | { "cmd": "start" } | { "cmd": "pause" } | { "cmd": "resume" } | { "cmd": "kick", player: PlayerId, } | { "cmd": "leave" } | { "cmd": "configure", settings: Settings, } | { "cmd": "resync" };

export type ClientMessage = { req?: number, } & ({ "cmd": "bid", lot: LotId, amount: number, } | { "cmd": "start" } | { "cmd": "pause" } | { "cmd": "resume" } | { "cmd": "kick", player: PlayerId, } | { "cmd": "leave" } | { "cmd": "configure", settings: Settings, } | { "cmd": "resync" });

export type ServerMessage = { "type": "snapshot", now: number, you: PlayerId | null, standings: Array<Standing>, code: GameCode, year: number, seq: number, game: Game, field: Field, } | { "type": "event", seq: number, now: number, } & ({ "event": "created", settings: Settings, host_name: string, lots: Array<Lot>, cutoff: number, 
/**
 * On a past season's bracket, for trying the game out.
 */
practice: boolean, } | { "event": "player_joined", player: PlayerId, name: string, } | { "event": "player_left", player: PlayerId, } | { "event": "player_kicked", player: PlayerId, } | { "event": "configured", settings: Settings, } | { "event": "auction_started", order: Array<LotId>, 
/**
 * When the countdown ends and the first lot opens. Games started before the
 * countdown existed have none: their first lot opened at once.
 */
opens: number | null, } | { "event": "lot_opened", lot: LotId, deadline: number, } | { "event": "bid_placed", lot: LotId, player: PlayerId, amount: number, deadline: number, } | { "event": "lot_sold", lot: LotId, player: PlayerId, price: number, at: number, next: number, } | { "event": "lot_unsold", lot: LotId, next: number, } | { "event": "paused", remaining: number, } | { "event": "resumed", deadline: number, } | { "event": "auction_ended", at: number, }) | { "type": "ack", req: number | null, seq: number | null, } | { "type": "reject", req: number | null, } & ({ "reason": "not_a_player" } | { "reason": "already_joined" } | { "reason": "not_host" } | { "reason": "not_in_lobby" } | { "reason": "not_in_auction" } | { "reason": "bad_name" } | { "reason": "name_taken" } | { "reason": "game_full" } | { "reason": "host_cannot_leave" } | { "reason": "bad_settings" } | { "reason": "no_field" } | { "reason": "too_few_players" } | { "reason": "tournament_started" } | { "reason": "paused" } | { "reason": "not_paused" } | { "reason": "wrong_lot", current: LotId, } | { "reason": "lot_closed" } | { "reason": "too_low", high: number, } | { "reason": "already_high" } | { "reason": "over_balance", balance: number, }) | { "type": "season", now: number, year: number, matches: Array<Match>, standings: Array<Standing>, } | { "type": "error", req: number | null, error: string, };

export type SeasonInfo = { year: number, now: number, 
/**
 * The 64 lines are known, so games can be made.
 */
field: boolean, 
/**
 * The first round-of-64 tip-off, after which games can't start.
 */
cutoff: number | null, 
/**
 * A game made now could still start.
 */
open: boolean, over: boolean, 
/**
 * The past season practice games use, once its bracket is known.
 */
practice: number | null, };

export type SeasonMatches = { year: number, matches: Array<Match>, };

export type CreateBody = { name: string, settings?: Settings, 
/**
 * Use last season's bracket instead, whatever the date.
 */
practice?: boolean, };

export type JoinBody = { name: string, };

export type Seat = { code: GameCode, player: PlayerId, };

export type ApiErrorKind = "not_found" | "forbidden_origin" | "rate_limited" | "rejected" | "unavailable" | "busy";

export type ErrorBody = { error: ApiErrorKind, };
