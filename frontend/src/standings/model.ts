// Everything the standings page shows, worked out from the drafted game and the season's games.
import type {
  Field,
  Game,
  Match,
  PlayerId,
  Round,
  Scoring,
  Slot,
  Standing,
  TeamId,
} from "../api/protocol";

export const ROUND: Record<Round, number> = {
  play_in: 0,
  round_of64: 1,
  round_of32: 2,
  sweet16: 3,
  elite8: 4,
  final_four: 5,
  title: 6,
};

/** Seeds down a region, top to bottom, as the round of 64 pairs them. */
export const SEED_ORDER = [
  1, 16, 8, 9, 5, 12, 4, 13, 6, 11, 3, 14, 7, 10, 2, 15,
];

const STAGE: Record<Round, string> = {
  play_in: "FIRST FOUR",
  round_of64: "FIRST ROUND",
  round_of32: "SECOND ROUND",
  sweet16: "SWEET 16",
  elite8: "ELITE EIGHT",
  final_four: "FINAL FOUR",
  title: "TITLE GAME",
};

export type CellState = "won" | "lost" | "live" | "";

/** One line on the wall: who stands on it and how their game there went. */
export type Cell = {
  team: TeamId;
  name: string;
  seed: number;
  score: number | null;
  state: CellState;
  owner: PlayerId | null;
};

export type PlayerRow = {
  id: PlayerId;
  name: string;
  you: boolean;
  points: number;
  /** The most they can still finish with, if every game breaks their way. */
  max: number;
  spent: number;
  lots: number;
  alive: number;
  canWin: boolean;
  leading: boolean;
  rank: number;
  tied: boolean;
  /** Points after each day in `days`. */
  race: number[];
};

export type LotRow = {
  lot: number;
  region: string;
  seed: number;
  name: string;
  /** One lot for every region's line at this seed. */
  bundle: boolean;
  owner: PlayerId | null;
  price: number;
  points: number;
  alive: boolean;
  live: boolean;
  /** Points won beyond what the price should have bought at this game's going rate. */
  value: number;
  /** Place in the order of sales, from 0; -1 if it went unsold. */
  sale: number;
};

export type Side = {
  team: TeamId;
  name: string;
  seed: number | null;
  score: number | null;
  owner: PlayerId | null;
};

export type GameCard = {
  id: string;
  live: boolean;
  when: string;
  region: string | null;
  sides: Side[];
  tag: string;
  mine: boolean;
};

export type SeedRow = { seed: string; paid: number; points: number; n: number };

export type StandingsModel = {
  you: PlayerId | null;
  players: PlayerRow[];
  /** Player ids by standing: most points first, then most still reachable. */
  order: PlayerId[];
  /** Regions on each half of the wall, top then bottom; each half meets in one semifinal. */
  sides: [string[], string[]];
  bracket: Record<string, (Cell | null)[][]>;
  clocks: Record<string, string>;
  champion: Cell | null;
  lots: LotRow[];
  /** Dollars per point across every sold lot; null before anyone scores. */
  rate: number | null;
  days: string[];
  live: GameCard[];
  next: GameCard[];
  market: SeedRow[];
  sales: number;
  stage: string;
  title: string;
  lede: string;
  scoring: Scoring;
};

export function pointsFor(scoring: Scoring, round: number): number {
  if (round <= 0 || round > 6) return 0;
  return scoring === "doubling" ? 2 ** (round - 1) : 1;
}

const ET = "America/New_York";
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: ET });
const dayLabel = new Intl.DateTimeFormat("en-US", {
  timeZone: ET,
  weekday: "short",
  day: "numeric",
});
const timeLabel = new Intl.DateTimeFormat("en-US", {
  timeZone: ET,
  weekday: "short",
  hour: "numeric",
  minute: "2-digit",
});

/** "TUE 17" for the day a game tipped off, in Eastern time. */
function dayName(ms: number): string {
  const parts = dayLabel.formatToParts(ms);
  const wd = parts.find((p) => p.type === "weekday")?.value ?? "";
  const d = parts.find((p) => p.type === "day")?.value ?? "";
  return `${wd} ${d}`.toUpperCase();
}

/** "FRI 7:10 PM ET". */
export function whenName(ms: number): string {
  return `${timeLabel.format(ms).replace(",", "").toUpperCase()} ET`;
}

export function clockName(period: number, clock: string): string {
  const half =
    period === 1
      ? "1ST"
      : period === 2
        ? "2ND"
        : period === 3
          ? "OT"
          : `${period - 2}OT`;
  return `${half} ${clock}`.trim();
}

/** Which regions meet in each semifinal: from the Final Four once it's set, else the usual pairing. */
export function pairRegions(
  regions: string[],
  regionOf: (t: TeamId) => string | undefined,
  matches: Match[],
): [string[], string[]] {
  const sorted = [...regions].sort();
  for (const m of matches) {
    if (m.round !== "final_four") continue;
    const rs = m.sides
      .map((s) => regionOf(s.team))
      .filter((r): r is string => Boolean(r));
    const first = rs[0];
    if (!first) continue;
    let mate = rs[1];
    if (!mate) {
      // One semifinalist known: the other comes from the region it doesn't share a half with.
      const other = matches.find(
        (x) => x.round === "final_four" && x !== m && x.sides.length > 0,
      );
      const taken = other
        ? other.sides.map((s) => regionOf(s.team)).filter(Boolean)
        : [];
      const left = sorted.filter((r) => r !== first && !taken.includes(r));
      if (left.length === 1 || (taken.length === 2 && left.length >= 1)) {
        mate = left[0];
      }
    }
    if (mate) {
      const rest = sorted.filter((r) => r !== first && r !== mate);
      return [[first, mate].sort(byWall), rest.sort(byWall)];
    }
  }
  const usual = ["East", "South", "West", "Midwest"];
  if (usual.every((r) => sorted.includes(r)) && sorted.length === 4) {
    return [
      ["East", "South"],
      ["West", "Midwest"],
    ];
  }
  return [sorted.slice(0, 2), sorted.slice(2, 4)];
}

const WALL_ORDER = ["East", "West", "South", "Midwest"];
function byWall(a: string, b: string): number {
  const ia = WALL_ORDER.indexOf(a),
    ib = WALL_ORDER.indexOf(b);
  return (ia < 0 ? 9 : ia) - (ib < 0 ? 9 : ib) || a.localeCompare(b);
}

type Input = {
  game: Game;
  field: Field;
  matches: Map<string, Match>;
  standings: Standing[];
  you: PlayerId | null;
  now: number;
};

export function buildModel({
  game,
  field,
  matches,
  standings,
  you,
  now,
}: Input): StandingsModel {
  const scoring = game.settings.scoring;
  const all = [...matches.values()].sort((a, b) => a.starts_at - b.starts_at);
  const names = new Map<TeamId, string>();
  all.forEach((m) => m.sides.forEach((s) => names.set(s.team, s.name)));
  const nameOf = (t: TeamId) => names.get(t) ?? "TBD";

  const slotOfTeam = new Map<TeamId, Slot>();
  field.slots.forEach((s) => s.teams.forEach((t) => slotOfTeam.set(t, s)));
  const lotOfSlot = new Map<number, number>();
  game.lots.forEach((l) => l.slots.forEach((s) => lotOfSlot.set(s, l.id)));
  const purchase = new Map<
    number,
    { player: PlayerId; price: number; at: number }
  >();
  Object.entries(game.players).forEach(([id, p]) =>
    p.won.forEach((w) =>
      purchase.set(w.lot, { player: Number(id), price: w.price, at: w.at }),
    ),
  );
  const lotOfTeam = (t: TeamId) => {
    const s = slotOfTeam.get(t);
    return s ? lotOfSlot.get(s.id) : undefined;
  };
  const ownerOf = (t: TeamId): PlayerId | null => {
    const l = lotOfTeam(t);
    return l === undefined ? null : (purchase.get(l)?.player ?? null);
  };

  // Results by team and round; who is out; points per lot and per day.
  const out = new Set<TeamId>();
  const result = new Map<string, { score: number | null; state: CellState }>();
  const lotPoints = new Map<number, number>();
  const scored: { day: string; player: PlayerId; points: number }[] = [];
  const dayOrder: string[] = [];
  const dayNames = new Map<string, string>();
  const liveTeams = new Set<TeamId>();
  for (const m of all) {
    const r = ROUND[m.round];
    for (const s of m.sides) {
      const state: CellState =
        m.status.state === "final"
          ? m.status.winner === s.team
            ? "won"
            : "lost"
          : m.status.state === "live"
            ? "live"
            : "";
      result.set(`${s.team}:${r}`, { score: s.score, state });
      if (state === "lost") out.add(s.team);
      if (state === "live") liveTeams.add(s.team);
    }
    if (m.status.state !== "final" || r < 1) continue;
    const day = dayKey.format(m.starts_at);
    if (!dayNames.has(day)) {
      dayNames.set(day, dayName(m.starts_at));
      dayOrder.push(day);
    }
    const lot = lotOfTeam(m.status.winner);
    const buy = lot === undefined ? undefined : purchase.get(lot);
    if (lot === undefined || !buy) continue;
    if (!game.practice && m.starts_at < buy.at) continue;
    const pts = pointsFor(scoring, r);
    lotPoints.set(lot, (lotPoints.get(lot) ?? 0) + pts);
    scored.push({ day, player: buy.player, points: pts });
  }

  // The wall: four regions of five columns each.
  const regions = [...new Set(field.slots.map((s) => s.region))];
  const sides = pairRegions(regions, (t) => slotOfTeam.get(t)?.region, all);
  const cellFor = (team: TeamId, col: number, label?: string): Cell => {
    const res = result.get(`${team}:${col + 1}`);
    return {
      team,
      name: label ?? nameOf(team),
      seed: slotOfTeam.get(team)?.seed ?? 0,
      score: res?.score ?? null,
      state: res?.state ?? "",
      owner: ownerOf(team),
    };
  };
  const bracket: Record<string, (Cell | null)[][]> = {};
  const clocks: Record<string, string> = {};
  for (const region of regions) {
    const lines = SEED_ORDER.map((seed) =>
      field.slots.find((s) => s.region === region && s.seed === seed),
    );
    const cols: (Cell | null)[][] = [];
    for (let c = 0; c < 5; c++) {
      const col: (Cell | null)[] = [];
      for (let j = 0; j < 16 >> c; j++) {
        const group = lines.slice(j << c, (j + 1) << c);
        const teams = group.flatMap((s) => s?.teams ?? []);
        if (c === 0) {
          const slot = group[0];
          if (!slot || slot.teams.length === 0) {
            col.push(null);
            continue;
          }
          const alive = slot.teams.filter((t) => !out.has(t));
          const team = alive.length === 1 ? alive[0] : slot.teams[0];
          const label =
            alive.length > 1 ? alive.map(nameOf).join("/") : undefined;
          col.push(cellFor(team, 0, label));
          continue;
        }
        const reached = teams.find(
          (t) => result.get(`${t}:${c}`)?.state === "won",
        );
        col.push(reached ? cellFor(reached, c) : null);
      }
      cols.push(col);
    }
    bracket[region] = cols;
  }
  for (const m of all) {
    if (m.status.state === "live" && m.region && !clocks[m.region]) {
      clocks[m.region] = clockName(m.status.period, m.status.clock);
    }
  }
  const titleGame = all.find((m) => m.round === "title");
  const champion =
    titleGame && titleGame.status.state === "final"
      ? {
          ...cellFor(titleGame.status.winner, 6),
          state: "won" as CellState,
        }
      : null;

  // Lots, their value at the going rate, and the order they sold in.
  const saleOrder = [...purchase.entries()]
    .sort((a, b) => a[1].at - b[1].at || a[0] - b[0])
    .map(([lot]) => lot);
  const lotAlive = (id: number) =>
    (game.lots.find((l) => l.id === id)?.slots ?? []).some((sid) =>
      (field.slots.find((s) => s.id === sid)?.teams ?? []).some(
        (t) => !out.has(t),
      ),
    );
  const lotLive = (id: number) =>
    (game.lots.find((l) => l.id === id)?.slots ?? []).some((sid) =>
      (field.slots.find((s) => s.id === sid)?.teams ?? []).some((t) =>
        liveTeams.has(t),
      ),
    );
  let spentAll = 0,
    pointsAll = 0;
  purchase.forEach((b, lot) => {
    spentAll += b.price;
    pointsAll += lotPoints.get(lot) ?? 0;
  });
  const rate = pointsAll > 0 ? spentAll / pointsAll : null;
  const lots: LotRow[] = game.lots.map((l) => {
    const slots = l.slots
      .map((id) => field.slots.find((s) => s.id === id))
      .filter((s): s is Slot => Boolean(s));
    const first = slots[0];
    const lineName = (s: Slot) => {
      const alive = s.teams.filter((t) => !out.has(t));
      const shown = alive.length === 1 ? alive : s.teams;
      return shown.map(nameOf).join("/");
    };
    const buy = purchase.get(l.id);
    const points = lotPoints.get(l.id) ?? 0;
    return {
      lot: l.id,
      region: first?.region ?? "",
      seed: first?.seed ?? 0,
      name: slots.map(lineName).join(" / "),
      bundle: slots.length > 1,
      owner: buy?.player ?? null,
      price: buy?.price ?? 0,
      points,
      alive: lotAlive(l.id),
      live: lotLive(l.id),
      value: buy && rate ? points - buy.price / rate : 0,
      sale: buy ? saleOrder.indexOf(l.id) : -1,
    };
  });

  // Players: points from the server, the rest worked out here.
  const seat = Object.keys(game.players)
    .map(Number)
    .sort((a, b) => a - b);
  const pointsOf = new Map(standings.map((s) => [s.player, s.points]));
  const days = dayOrder.map((d) => dayNames.get(d) ?? d);
  const maxOf = (p: PlayerId) =>
    (pointsOf.get(p) ?? 0) + bestFrom(field, sides, out, ownerOf, p, scoring);
  const base = seat.map((id) => {
    const p = game.players[id];
    const mine = lots.filter((l) => l.owner === id);
    let run = 0;
    const race = dayOrder.map((d) => {
      run += scored
        .filter((s) => s.day === d && s.player === id)
        .reduce((a, s) => a + s.points, 0);
      return run;
    });
    return {
      id,
      name: p.name,
      you: id === you,
      points: pointsOf.get(id) ?? run,
      max: 0,
      spent: p.won.reduce((a, w) => a + w.price, 0),
      lots: p.won.length,
      alive: mine.filter((l) => l.alive).length,
      race,
    };
  });
  base.forEach((b) => (b.max = maxOf(b.id)));
  const top = Math.max(0, ...base.map((b) => b.points));
  const players: PlayerRow[] = base.map((b) => {
    const others = base.filter((o) => o.id !== b.id).map((o) => o.points);
    return {
      ...b,
      canWin: others.length === 0 || b.max >= Math.max(...others),
      leading: b.points === top && top > 0,
      rank: 1 + base.filter((o) => o.points > b.points).length,
      tied: base.filter((o) => o.points === b.points).length > 1,
    };
  });
  const order = [...players]
    .sort((a, b) => b.points - a.points || b.max - a.max || a.id - b.id)
    .map((p) => p.id);

  // Tonight: games on now, then what's next with both teams known.
  const card = (m: Match): GameCard => {
    const s = m.sides.map((x) => ({
      team: x.team,
      name: x.name,
      seed: x.seed,
      score: x.score,
      owner: ownerOf(x.team),
    }));
    const owners = s.map((x) => x.owner);
    const nameP = (id: PlayerId | null) =>
      id === null ? "" : (game.players[id]?.name ?? "").toUpperCase();
    const live = m.status.state === "live";
    const mine = you !== null && owners.includes(you);
    let tag = "";
    if (owners[0] !== null && owners[0] === owners[1]) {
      tag = `${nameP(owners[0])} WINS EITHER WAY`;
    } else if (owners[0] !== null && owners[1] !== null) {
      tag = `${live ? "BLOOD FEUD" : "FEUD"}: ${nameP(owners[0])} V ${nameP(owners[1])}`;
    } else if (mine) {
      tag = "YOUR TEAM IS IN THIS ONE";
    } else {
      const o = owners.find((x) => x !== null);
      if (o !== undefined && o !== null) tag = `${nameP(o)} HAS A TEAM IN IT`;
    }
    return {
      id: m.id,
      live,
      when:
        live && m.status.state === "live"
          ? `LIVE NOW · ${clockName(m.status.period, m.status.clock)}`
          : whenName(m.starts_at),
      region: m.region,
      sides: s,
      tag,
      mine,
    };
  };
  const live = all.filter((m) => m.status.state === "live").map(card);
  const next = all
    .filter(
      (m) =>
        m.status.state === "scheduled" &&
        m.sides.length === 2 &&
        m.starts_at > now,
    )
    .slice(0, Math.max(0, 6 - live.length))
    .map(card);

  // Seeds: what each went for and what it has won.
  const market: SeedRow[] = [];
  for (let seed = 1; seed <= 15; seed++) {
    const sold = lots.filter(
      (l) => l.owner !== null && (seed === 15 ? l.seed >= 15 : l.seed === seed),
    );
    const n = sold.length;
    market.push({
      seed: seed === 15 ? "15+" : String(seed),
      paid: n ? sold.reduce((a, l) => a + l.price, 0) / n : 0,
      points: n ? sold.reduce((a, l) => a + l.points, 0) / n : 0,
      n,
    });
  }

  const pending = all.find((m) => m.status.state !== "final");
  const stage = pending ? STAGE[pending.round] : all.length ? "FINAL" : "";
  const byPoints = order.map((id) => players.find((p) => p.id === id)!);
  return {
    you,
    players,
    order,
    sides,
    bracket,
    clocks,
    champion,
    lots,
    rate,
    days,
    live,
    next,
    market,
    sales: saleOrder.length,
    stage,
    title: headline(byPoints, champion !== null),
    lede: lede(byPoints, live.length),
    scoring,
  };
}

function headline(rows: PlayerRow[], over: boolean): string {
  const top = rows[0];
  if (!top || top.points === 0) return "The candles are lit";
  const leaders = rows.filter((r) => r.points === top.points);
  if (over) {
    return leaders.length === 1
      ? `${top.name} takes it`
      : `${leaders.map((r) => r.name).join(" and ")} share it`;
  }
  if (leaders.length === 2) {
    return `${leaders[0].name} and ${leaders[1].name} are tied`;
  }
  if (leaders.length > 2) return `${leaders.length} tied at the top`;
  const second = rows[1];
  return second
    ? `${top.name} leads by ${top.points - second.points}`
    : `${top.name} leads`;
}

function lede(rows: PlayerRow[], live: number): string {
  const parts: string[] = [];
  if (live) parts.push(`${live} game${live === 1 ? "" : "s"} on the floor.`);
  const outs = rows.filter((r) => !r.canWin).map((r) => r.name);
  const top = rows[0];
  if (outs.length && top && top.points > 0) {
    const list =
      outs.length === 1
        ? outs[0]
        : `${outs.slice(0, -1).join(", ")} and ${outs[outs.length - 1]}`;
    const left = rows.length - outs.length - 1;
    parts.push(
      `${list} ${outs.length === 1 ? "is" : "are"} out${
        left > 0 ? `; everyone else can still catch ${top.name}.` : "."
      }`,
    );
  } else if (top && top.points > 0 && rows.length > 1) {
    parts.push(`Everyone can still catch ${top.name}.`);
  }
  return parts.join(" ");
}

/**
 * The most points `p` can still add: every remaining game, played the best way for them.
 * Each subtree maps a surviving team to the best `p` can bank if that team comes out of it.
 */
function bestFrom(
  field: Field,
  sides: [string[], string[]],
  out: Set<TeamId>,
  ownerOf: (t: TeamId) => PlayerId | null,
  p: PlayerId,
  scoring: Scoring,
): number {
  type Node = Map<TeamId, number>;
  const merge = (a: Node, b: Node, round: number): Node => {
    if (a.size === 0) return b;
    if (b.size === 0) return a;
    const bestA = Math.max(...a.values()),
      bestB = Math.max(...b.values());
    const res: Node = new Map();
    const win = (t: TeamId) =>
      ownerOf(t) === p ? pointsFor(scoring, round) : 0;
    a.forEach((v, t) => res.set(t, v + bestB + win(t)));
    b.forEach((v, t) => res.set(t, v + bestA + win(t)));
    return res;
  };
  const region = (name: string): Node => {
    let level: Node[] = SEED_ORDER.map((seed) => {
      const slot = field.slots.find(
        (s) => s.region === name && s.seed === seed,
      );
      const n: Node = new Map();
      (slot?.teams ?? []).forEach((t) => {
        if (!out.has(t)) n.set(t, 0);
      });
      return n;
    });
    for (let round = 1; level.length > 1; round++) {
      const up: Node[] = [];
      for (let i = 0; i < level.length; i += 2) {
        up.push(merge(level[i], level[i + 1], round));
      }
      level = up;
    }
    return level[0] ?? new Map();
  };
  const semi = (pair: string[]) =>
    merge(region(pair[0]), region(pair[1] ?? ""), 5);
  const root = merge(semi(sides[0]), semi(sides[1]), 6);
  return root.size ? Math.max(...root.values()) : 0;
}
