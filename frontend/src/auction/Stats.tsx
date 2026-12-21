import { useRef, useState } from "react";
import { useFold } from "./fold";
import type { AuctionStats, Sale } from "./stats";

const money = (n: number) => `$${Math.round(n)}`;
const TABS = ["SEEDS", "MARKET", "REGIONS"] as const;
type Tab = (typeof TABS)[number];

/** The STATS button in the top bar and the card that unfolds out of it: prices by seed, the market, the regions. */
export function Stats({
  stats,
  liveSeed,
}: {
  stats: AuctionStats;
  liveSeed: number | null;
}) {
  const [tab, setTab] = useState<Tab>("SEEDS");
  const box = useRef<HTMLDivElement>(null);
  const fold = useFold(box);
  const { shown, open } = fold;

  return (
    <div className={`bd-stats is-${shown}`} ref={box} style={fold.style}>
      <button
        type="button"
        className="bd-tape bd-stats__chip bd-glint"
        aria-expanded={open}
        onClick={(e) => fold.toggle(e.currentTarget)}
      >
        <span className="bd-stats__bars" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span className="bd-tape__tag">STATS</span>
        <span className="bd-host__caret" aria-hidden="true">
          {open ? "▴" : "▾"}
        </span>
      </button>
      {shown !== "shut" ? (
        <section className="bd-stats__card" aria-label="Stats">
          <nav className="bd-filters bd-stats__tabs">
            {TABS.map((t) => (
              <button
                key={t}
                type="button"
                className={`bd-filters__tab${t === tab ? " is-on" : ""}`}
                aria-pressed={t === tab}
                onClick={() => setTab(t)}
              >
                {t}
              </button>
            ))}
          </nav>
          <div className="bd-stats__body">
            {tab === "SEEDS" ? (
              <Seeds stats={stats} liveSeed={liveSeed} />
            ) : tab === "MARKET" ? (
              <Market stats={stats} />
            ) : (
              <Regions stats={stats} />
            )}
          </div>
          <Records stats={stats} />
        </section>
      ) : null}
    </div>
  );
}

function Seeds({
  stats,
  liveSeed,
}: {
  stats: AuctionStats;
  liveSeed: number | null;
}) {
  const top = Math.max(1, ...stats.seeds.map((s) => s.max));
  return (
    <table className="bd-stats__table">
      <thead>
        <tr>
          <th>SEED</th>
          <th>SOLD</th>
          <th>AVG</th>
          <th className="bd-stats__range-head">LOW – HIGH</th>
        </tr>
      </thead>
      <tbody>
        {stats.seeds.map((s) => (
          <tr
            key={s.seed}
            className={`${s.seed === liveSeed ? "is-live" : ""}${s.n ? "" : " is-none"}`}
          >
            <td>#{s.seed}</td>
            <td>{s.n}</td>
            <td className="bd-stats__avg">{s.n ? money(s.avg) : "–"}</td>
            <td>
              {s.n ? (
                <span className="bd-stats__range">
                  <span className="bd-stats__track">
                    <span
                      className="bd-stats__band"
                      style={{
                        left: `${(s.min / top) * 100}%`,
                        width: `${Math.max(1.5, ((s.max - s.min) / top) * 100)}%`,
                      }}
                    />
                    <span
                      className="bd-stats__tick"
                      style={{ left: `${(s.avg / top) * 100}%` }}
                    />
                  </span>
                  <span className="bd-stats__lohi">
                    {money(s.min)}–{money(s.max)}
                  </span>
                </span>
              ) : null}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Market({ stats }: { stats: AuctionStats }) {
  const top = Math.max(1, ...stats.sales.map((s) => s.price));
  return (
    <div className="bd-stats__market">
      <div className="bd-stats__spent">
        <span className="bd-stats__label">SPENT</span>
        <span className="bd-stats__big">{money(stats.spent)}</span>
        <span className="bd-stats__of">OF {money(stats.budget)}</span>
        <span className="bd-stats__meter">
          <span style={{ width: `${(stats.spent / stats.budget) * 100}%` }} />
        </span>
      </div>
      <dl className="bd-stats__figs">
        <Fig label="LEFT IN THE ROOM" value={money(stats.left)} />
        <Fig
          label="MOST LEFT"
          value={stats.richest ? money(stats.richest.left) : "–"}
          sub={stats.richest?.name.toUpperCase()}
        />
        <Fig
          label="AVG LOT"
          value={money(stats.spent / Math.max(1, stats.sales.length))}
        />
        <Fig label="LOTS TO GO" value={String(stats.toGo)} />
        <Fig
          label="GOING RATE"
          value={money(stats.going)}
          sub="LEFT ÷ LOTS TO GO"
          hot
        />
      </dl>
      <div className="bd-stats__trend">
        <span className="bd-stats__label">EVERY SALE, IN ORDER</span>
        <span className="bd-stats__bars-row">
          {stats.sales.map((s, i) => (
            <i
              key={s.lot}
              title={`${s.team} ${money(s.price)}`}
              className={i === stats.sales.length - 1 ? "is-last" : ""}
              style={{ height: `${Math.max(4, (s.price / top) * 100)}%` }}
            />
          ))}
        </span>
      </div>
    </div>
  );
}

function Fig({
  label,
  value,
  sub,
  hot,
}: {
  label: string;
  value: string;
  sub?: string;
  hot?: boolean;
}) {
  return (
    <div className={`bd-stats__fig${hot ? " is-hot" : ""}`}>
      <dt className="bd-stats__label">{label}</dt>
      <dd className="bd-stats__value">{value}</dd>
      {sub ? <dd className="bd-stats__sub">{sub}</dd> : null}
    </div>
  );
}

function Regions({ stats }: { stats: AuctionStats }) {
  const top = Math.max(1, ...stats.regions.map((r) => r.spent));
  return (
    <table className="bd-stats__table bd-stats__table--regions">
      <thead>
        <tr>
          <th>REGION</th>
          <th>SOLD</th>
          <th>SPENT</th>
          <th>AVG</th>
          <th>TOP BUY</th>
        </tr>
      </thead>
      <tbody>
        {stats.regions.map((r) => (
          <tr key={r.region}>
            <td>{r.region.toUpperCase()}</td>
            <td>{r.n}/16</td>
            <td>
              <span className="bd-stats__spend">
                <span style={{ width: `${(r.spent / top) * 100}%` }} />
                {money(r.spent)}
              </span>
            </td>
            <td>{r.n ? money(r.avg) : "–"}</td>
            <td className="bd-stats__top">
              {r.top ? `${short(r.top)} ${money(r.top.price)}` : "–"}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const short = (s: Sale) => s.team.toUpperCase().slice(0, 12);

function Records({ stats }: { stats: AuctionStats }) {
  const hot = stats.regions.reduce<(typeof stats.regions)[number] | null>(
    (r, x) => (x.n && (!r || x.avg > r.avg) ? x : r),
    null,
  );
  const cells = [
    {
      label: "TOP DOLLAR",
      value: stats.priciest
        ? `${short(stats.priciest)} ${money(stats.priciest.price)}`
        : "–",
      sub: stats.priciest?.owner.toUpperCase(),
    },
    {
      label: "STEAL SO FAR",
      value: stats.steal
        ? `#${stats.steal.seed} ${short(stats.steal)} ${money(stats.steal.price)}`
        : "–",
      sub: stats.steal?.owner.toUpperCase(),
    },
    {
      label: "PRICIEST REGION",
      value: hot ? hot.region.toUpperCase() : "–",
      sub: hot ? `${money(hot.avg)} A TEAM` : undefined,
    },
  ];
  return (
    <footer className="bd-stats__records">
      {cells.map((c) => (
        <div key={c.label} className="bd-stats__record">
          <span className="bd-stats__label">{c.label}</span>
          <span className="bd-stats__record-value">{c.value}</span>
          {c.sub ? <span className="bd-stats__sub">{c.sub}</span> : null}
        </div>
      ))}
    </footer>
  );
}
