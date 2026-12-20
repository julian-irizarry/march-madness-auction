// What to tell a player when the server says no.
import { ApiError } from "../api/client";
import type { Reject } from "../api/protocol";
import type { Outcome } from "./useGame";

export function describeReject(reject: Reject): string {
  switch (reject.reason) {
    case "not_a_player":
      return "You're watching this game, not playing in it.";
    case "already_joined":
      return "You're already in this game.";
    case "not_host":
      return "Only the host can do that.";
    case "not_in_lobby":
      return "The auction has already started.";
    case "not_in_auction":
      return "The auction isn't running.";
    case "bad_name":
      return "Names are 1 to 12 letters, numbers, spaces or - _ . '";
    case "name_taken":
      return "Someone in this game already has that name.";
    case "game_full":
      return "This game is full.";
    case "host_cannot_leave":
      return "The host can't leave the game.";
    case "bad_settings":
      return "Those settings aren't allowed.";
    case "no_field":
      return "The bracket isn't out yet. Games open on Selection Sunday.";
    case "too_few_players":
      return "You need at least two players to start.";
    case "tournament_started":
      return "The tournament has tipped off, so new auctions can't start.";
    case "paused":
      return "The host has paused the auction.";
    case "not_paused":
      return "The auction isn't paused.";
    case "wrong_lot":
      return "That team is no longer on the block.";
    case "lot_closed":
      return "Bidding on this team has closed.";
    case "too_low":
      return `Bid more than $${reject.high}.`;
    case "already_high":
      return "You already have the high bid.";
    case "over_balance":
      return `You only have $${reject.balance}.`;
  }
}

export function describeOutcome(outcome: Outcome): string | null {
  if (outcome.ok) {
    return null;
  }
  if ("reject" in outcome) {
    return describeReject(outcome.reject);
  }
  return outcome.error === "rate_limited"
    ? "Slow down a little."
    : "Lost the connection. Reconnecting...";
}

export function describeError(error: unknown): string {
  if (!(error instanceof ApiError)) {
    return "Something went wrong.";
  }
  if (error.reject) {
    return describeReject(error.reject);
  }
  switch (error.kind) {
    case "not_found":
      return "There's no game with that code.";
    case "rate_limited":
      return "Too many tries. Wait a minute and try again.";
    case "network":
      return "Can't reach the server.";
    default:
      return "The server is busy. Try again shortly.";
  }
}
