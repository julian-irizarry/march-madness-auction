import type { Field, Game, Lot } from "../api/protocol";
import { lotTeam, type Names } from "../game/teams";

/** One sale, with what was bought. */
export type Sale = {
  lot: number;
  team: string;
  seed: number;
  region: string;
  owner: string;
  price: number;
  at: number;
  /** Bids the lot drew, and the last player the buyer outbid. */
  bids: number;
  rival: string | null;
};

export type SeedStat = {
  seed: number;
  n: number;
  avg: number;
  min: number;
  max: number;
};

export type RegionStat = {
  region: string;
  n: number;
  spent: number;
  avg: number;
  top: Sale | null;
};

export type AuctionStats = {
  sales: Sale[];
  seeds: SeedStat[];
  regions: RegionStat[];
  budget: number;
  spent: number;
  left: number;
  toGo: number;
  /** Money left in the room over lots still to sell. */
  going: number;
  richest: { name: string; left: number } | null;
  priciest: Sale | null;
  /** The top-four seed bought furthest under its seed's average. */
  steal: Sale | null;
};

const avg = (xs: number[]) =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;

/** Every sale so far, in the order they happened. */
export function salesOf(g: Game, field: Field, names: Names): Sale[] {
  const lots = new Map<number, Lot>(g.lots.map((l) => [l.id, l]));
  const sales: Sale[] = [];
  for (const p of Object.values(g.players))
    for (const w of p.won) {
      const lot = lots.get(w.lot);
      if (!lot) continue;
      const t = lotTeam(lot, field, names);
      sales.push({
        lot: w.lot,
        team: t.region === "bundle" ? `${t.seed}-SEEDS` : t.shortName,
        seed: t.seed,
        region: t.region,
        owner: p.name,
        price: w.price,
        at: w.at,
        bids: w.bids ?? 0,
        rival:
          w.rival === null || w.rival === undefined
            ? null
            : (g.players[w.rival]?.name ?? null),
      });
    }
  return sales.sort((a, b) => a.at - b.at);
}

export function auctionStats(
  g: Game,
  field: Field,
  names: Names,
): AuctionStats {
  const sales = salesOf(g, field, names);
  const seeds: SeedStat[] = Array.from({ length: 16 }, (_, i) => {
    const ps = sales.filter((s) => s.seed === i + 1).map((s) => s.price);
    return {
      seed: i + 1,
      n: ps.length,
      avg: avg(ps),
      min: ps.length ? Math.min(...ps) : 0,
      max: ps.length ? Math.max(...ps) : 0,
    };
  });
  const regionNames = Array.from(new Set(field.slots.map((s) => s.region)));
  const regions = regionNames.map((region) => {
    const rs = sales.filter((s) => s.region === region);
    return {
      region,
      n: rs.length,
      spent: rs.reduce((a, s) => a + s.price, 0),
      avg: avg(rs.map((s) => s.price)),
      top: rs.reduce<Sale | null>(
        (a, s) => (!a || s.price > a.price ? s : a),
        null,
      ),
    };
  });
  const players = Object.values(g.players);
  const budget = g.settings.budget * players.length;
  const left = players.reduce((a, p) => a + p.balance, 0);
  const a = g.phase.phase === "auction" ? g.phase : null;
  const toGo = a ? a.order.length - a.index : 0;
  const richest = players.reduce<{ name: string; left: number } | null>(
    (r, p) =>
      !r || p.balance > r.left ? { name: p.name, left: p.balance } : r,
    null,
  );
  const priciest = sales.reduce<Sale | null>(
    (r, s) => (!r || s.price > r.price ? s : r),
    null,
  );
  const steal = sales
    .filter((s) => s.seed <= 4 && seeds[s.seed - 1].n > 1)
    .reduce<Sale | null>(
      (r, s) =>
        !r || s.price / seeds[s.seed - 1].avg < r.price / seeds[r.seed - 1].avg
          ? s
          : r,
      null,
    );
  return {
    sales,
    seeds,
    regions,
    budget,
    spent: budget - left,
    left,
    toGo,
    going: toGo ? left / toGo : 0,
    richest,
    priciest,
    steal,
  };
}
