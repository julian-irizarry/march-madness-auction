import type { Game } from "../api/protocol";
import type { AuctionStats, Sale } from "./stats";

const money = (n: number) => `$${Math.round(n)}`;
const up = (s: string) => s.toUpperCase();

export type Award = { label: string; who: string; what: string; note?: string };

export function awards(stats: AuctionStats, g: Game): Award[] {
  const seedAvg = (s: Sale) => stats.seeds[s.seed - 1].avg || s.price;
  const rated = stats.sales.filter((s) => stats.seeds[s.seed - 1].n > 1);
  const by = <T>(xs: T[], f: (x: T) => number) =>
    xs.reduce<T | null>((a, x) => (a === null || f(x) > f(a) ? x : a), null);
  const people = Object.values(g.players).map((p) => {
    const mine = stats.sales.filter((s) => s.owner === p.name);
    const regions = new Map<string, number>();
    for (const s of mine)
      if (s.region !== "bundle")
        regions.set(s.region, (regions.get(s.region) ?? 0) + 1);
    const [region, inRegion] = by([...regions], ([, n]) => n) ?? ["", 0];
    return {
      name: p.name,
      left: p.balance,
      spent: mine.reduce((a, s) => a + s.price, 0),
      n: mine.length,
      region,
      inRegion,
    };
  });
  const spender = by(people, (p) => p.spent);
  const saver = by(people, (p) => p.left);
  const collector = by(people, (p) => p.n);
  const allIn = by(
    people.filter((p) => p.n >= 3),
    (p) => p.inRegion / p.n,
  );
  const war = by(
    stats.sales.filter((s) => s.bids >= 3),
    (s) => s.bids * 1000 + s.price,
  );
  const bidders = Object.values(g.players);
  const keen = by(bidders, (p) => p.bids ?? 0);
  const shy = by(bidders, (p) => -(p.bids ?? 0));
  const first = by(stats.sales, (s) => -s.at);
  // One award per sale: the steal and the premium skip sales already named.
  const open = rated.filter((s) => s.lot !== first?.lot && s.lot !== war?.lot);
  const steal = by(
    open.filter((s) => s.seed <= 8),
    (s) => -s.price / seedAvg(s),
  );
  const overpay = by(
    open.filter((s) => s.lot !== steal?.lot),
    (s) => s.price / seedAvg(s),
  );
  const pct = (s: Sale) => Math.round(Math.abs(s.price / seedAvg(s) - 1) * 100);
  const list: (Award | null)[] = [
    first && {
      label: "FIRST BLOOD",
      who: up(first.owner),
      what: `#${first.seed} ${up(first.team)} · ${money(first.price)}`,
      note: "THE DRAFT'S FIRST SALE",
    },
    war && {
      label: "BIGGEST BIDDING WAR",
      who: up(war.owner),
      what: `${up(war.team)} · ${money(war.price)}`,
      note: `${war.bids} BIDS${war.rival ? ` · BEAT ${up(war.rival)}` : ""}`,
    },
    // Top dollar stands in for the bidding war when no lot drew one: ten either way.
    !war && stats.priciest
      ? {
          label: "TOP DOLLAR",
          who: up(stats.priciest.owner),
          what: `#${stats.priciest.seed} ${up(stats.priciest.team)} · ${money(stats.priciest.price)}`,
        }
      : null,
    steal && {
      label: "STEAL OF THE DRAFT",
      who: up(steal.owner),
      what: `#${steal.seed} ${up(steal.team)} · ${money(steal.price)}`,
      note: `${pct(steal)}% UNDER THE #${steal.seed} AVERAGE`,
    },
    overpay && {
      label: "PAID THE PREMIUM",
      who: up(overpay.owner),
      what: `#${overpay.seed} ${up(overpay.team)} · ${money(overpay.price)}`,
      note: `${pct(overpay)}% OVER THE #${overpay.seed} AVERAGE`,
    },
    spender && {
      label: "BIG SPENDER",
      who: up(spender.name),
      what: `${money(spender.spent)} ON ${spender.n} TEAMS`,
    },
    saver && {
      label: "LEFT ON THE TABLE",
      who: up(saver.name),
      what: `${money(saver.left)} UNSPENT`,
    },
    collector && {
      label: "COLLECTOR",
      who: up(collector.name),
      what: `${collector.n} TEAMS`,
    },
    keen && {
      label: "MOST LIKELY TO BID",
      who: up(keen.name),
      what: `${keen.bids ?? 0} BIDS`,
    },
    shy && shy !== keen
      ? {
          label: "LEAST LIKELY TO BID",
          who: up(shy.name),
          what: `${shy.bids ?? 0} BIDS`,
        }
      : null,
    allIn && {
      label: `ALL IN ON THE ${up(allIn.region)}`,
      who: up(allIn.name),
      what: `${allIn.inRegion} OF ${allIn.n} TEAMS`,
    },
  ];
  return list.filter((a): a is Award => Boolean(a));
}

/** The end of the auction: the draft's superlatives, then on to the standings. */
