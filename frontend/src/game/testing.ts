// Small games for tests: two regions' worth of lines are enough for the rules.
import type { Field, Game, ServerMessage } from "../api/protocol";

export const FIELD: Field = {
  slots: [
    { id: 0, region: "East", seed: 1, teams: ["150"] },
    { id: 1, region: "East", seed: 2, teams: ["2509"] },
    { id: 2, region: "East", seed: 11, teams: ["152", "251"] },
    { id: 14, region: "East", seed: 15, teams: ["2449"] },
    { id: 30, region: "West", seed: 15, teams: ["2116"] },
  ],
};

export function lobbyGame(): Game {
  return {
    settings: {
      budget: 100,
      bid_clock_ms: 8000,
      open_clock_ms: 15000,
      between_lots_ms: 3000,
      max_players: 16,
      scoring: "per_win",
    },
    host: 0,
    players: { 0: { name: "Priya", balance: 100, won: [], bids: 0 } },
    lots: [
      { id: 0, slots: [0] },
      { id: 1, slots: [1] },
      { id: 2, slots: [2] },
      { id: 3, slots: [14, 30] },
    ],
    cutoff: 2_000_000_000_000,
    practice: false,
    phase: { phase: "lobby" },
    next_player: 1,
  };
}

export function snapshot(
  game: Game = lobbyGame(),
  seq = 1,
  you: number | null = 0,
): Extract<ServerMessage, { type: "snapshot" }> {
  return {
    type: "snapshot",
    now: Date.now(),
    you,
    standings: [],
    code: "K7P2QX",
    year: 2026,
    seq,
    game,
    field: FIELD,
  };
}
