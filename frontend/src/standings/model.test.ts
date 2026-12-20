import { describe, expect, it } from "vitest";

import type { Field, Game, Match, Round, Standing } from "../api/protocol";
import { buildModel, pairRegions, SEED_ORDER } from "./model";

const REGIONS = ["East", "Midwest", "South", "West"];
const DAY = 86_400_000;
const T0 = Date.UTC(2026, 2, 19, 18); // Thu 19 Mar, 2 PM ET

// A field of 64 lines, team ids like "E1"; lot n is slot n.
const field: Field = {
  slots: REGIONS.flatMap((r, ri) =>
    SEED_ORDER.map((seed, k) => ({
      id: ri * 16 + k,
      region: r,
      seed,
      teams: [`${r[0]}${seed}`],
    })),
  ),
};

function game(won: Record<number, [number, number][]>, practice = false): Game {
  return {
    settings: {
      budget: 100,
      bid_clock_ms: 1,
      open_clock_ms: 1,
      between_lots_ms: 1,
      max_players: 16,
      scoring: "per_win",
    },
    host: 0,
    players: Object.fromEntries(
      Object.entries(won).map(([id, lots]) => [
        id,
        {
          name: ["Sam", "Priya", "Dev"][Number(id)],
          balance: 0,
          won: lots.map(([lot, price], i) => ({
            lot,
            price,
            at: T0 - DAY + i,
          })),
        },
      ]),
    ),
    lots: field.slots.map((s) => ({ id: s.id, slots: [s.id] })),
    cutoff: T0,
    practice,
    phase: { phase: "drafted", at: T0 - DAY },
    next_player: 3,
  };
}

let n = 0;
function match(
  round: Round,
  region: string | null,
  a: string,
  b: string,
  at: number,
  winner: string | null,
): Match {
  return {
    id: `m${n++}`,
    round,
    region,
    starts_at: at,
    sides: [a, b].map((t) => ({
      team: t,
      name: t,
      seed: Number(t.slice(1)),
      score: winner ? (t === winner ? 70 : 60) : null,
    })),
    status: winner ? { state: "final", winner } : { state: "scheduled" },
  };
}

// The round of 64 in every region, the better seed winning, over two days.
function firstRound(): Match[] {
  return REGIONS.flatMap((r, ri) =>
    [0, 2, 4, 6, 8, 10, 12, 14].map((k) => {
      const a = `${r[0]}${SEED_ORDER[k]}`,
        b = `${r[0]}${SEED_ORDER[k + 1]}`;
      return match("round_of64", r, a, b, T0 + (ri < 2 ? 0 : DAY), a);
    }),
  );
}

const standings = (pts: [number, number][]): Standing[] =>
  pts.map(([player, points]) => ({
    player,
    name: "",
    points,
    spent: 0,
    lots: 0,
    alive: 0,
  }));

const build = (g: Game, ms: Match[], pts: [number, number][], you = 1) =>
  buildModel({
    game: g,
    field,
    matches: new Map(ms.map((m) => [m.id, m])),
    standings: standings(pts),
    you,
    now: T0 + 2 * DAY,
  });

describe("buildModel", () => {
  // Sam owns East's 1 and 2 seeds; Priya owns East's 16 (out) and West's 1.
  const g = game({
    0: [
      [0, 30],
      [14, 20],
    ],
    1: [
      [1, 5],
      [48, 40],
    ],
  });
  const ms = firstRound();
  const m = build(g, ms, [
    [0, 2],
    [1, 1],
  ]);

  it("puts winners on the next column of the wall", () => {
    expect(m.bracket.East[0][0]).toMatchObject({ team: "E1", state: "won" });
    expect(m.bracket.East[0][1]).toMatchObject({ team: "E16", state: "lost" });
    expect(m.bracket.East[1][0]).toMatchObject({ team: "E1", owner: 0 });
    expect(m.bracket.East[2][0]).toBeNull();
  });

  it("adds up points by day", () => {
    expect(m.days).toHaveLength(2);
    expect(m.players.find((p) => p.id === 0)?.race).toEqual([2, 2]);
    expect(m.players.find((p) => p.id === 1)?.race).toEqual([0, 1]);
  });

  it("finds the most a player can still reach", () => {
    // E1 and E2 each win twice, meet in the Elite Eight, and the survivor wins both national games.
    expect(m.players.find((p) => p.id === 0)?.max).toBe(2 + 2 + 2 + 1 + 2);
    // W1: three regional wins, then the semifinal and the title.
    expect(m.players.find((p) => p.id === 1)?.max).toBe(1 + 5);
  });

  it("orders players and writes the headline", () => {
    expect(m.order).toEqual([0, 1]);
    expect(m.title).toBe("Sam leads by 1");
    expect(m.players.every((p) => p.canWin)).toBe(true);
  });

  it("prices every point and finds the bust", () => {
    // $95 bought 3 points.
    expect(m.rate).toBeCloseTo(95 / 3);
    const e16 = m.lots.find((l) => l.lot === 1)!;
    expect(e16).toMatchObject({ alive: false, points: 0, owner: 1 });
    expect(e16.value).toBeCloseTo(-5 / (95 / 3));
  });

  it("doesn't score games before the sale, except in practice", () => {
    const late = game({ 0: [[0, 30]] });
    late.players[0].won[0].at = T0 + DAY * 10;
    expect(build(late, ms, [[0, 0]]).players[0].race).toEqual([0, 0]);
    late.practice = true;
    expect(build(late, ms, [[0, 1]]).players[0].race).toEqual([1, 1]);
  });

  it("lists the next games with their owners", () => {
    const next = match("round_of32", "East", "E1", "E8", T0 + 3 * DAY, null);
    const mm = build(
      g,
      [...ms, next],
      [
        [0, 2],
        [1, 1],
      ],
    );
    expect(mm.next[0]).toMatchObject({ tag: "SAM HAS A TEAM IN IT" });
    expect(mm.stage).toBe("SECOND ROUND");
  });
});

describe("pairRegions", () => {
  const regionOf = (t: string) =>
    REGIONS.find((r) => r[0] === t[0]) ?? undefined;
  it("reads the semifinals once they're set", () => {
    const semi = match("final_four", null, "E1", "M1", 0, null);
    expect(pairRegions(REGIONS, regionOf, [semi])).toEqual([
      ["East", "Midwest"],
      ["West", "South"],
    ]);
  });
  it("falls back to the usual halves", () => {
    expect(pairRegions(REGIONS, regionOf, [])).toEqual([
      ["East", "South"],
      ["West", "Midwest"],
    ]);
  });
});
