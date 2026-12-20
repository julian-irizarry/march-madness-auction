import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link } from "react-router-dom";

import type { PlayerId } from "../api/protocol";
import type {
  Cell,
  GameCard,
  LotRow,
  PlayerRow,
  StandingsModel,
} from "./model";
import { download, draftJson, lotsCsv } from "./export";
import { raceTop } from "./scene";

const INK = "#1a1213",
  RED = "#b8281e",
  MUTED = "#6b5a52",
  RULE = "#d6ccbe",
  FAINT = "#b9ab9c";

type Sort = "pts" | "max" | "spent" | "value";

type Props = {
  model: StandingsModel;
  code: string;
  back: string;
  onDark: () => void;
};

const perTen = (p: PlayerRow) => (p.spent ? (p.points / p.spent) * 10 : 0);
const fmt = (v: number) => `${v > 0 ? "+" : "−"}${Math.abs(v).toFixed(1)}`;

// Arrow keys step through a row or column of buttons, the way they walk the dark room.
function stepFocus(e: KeyboardEvent<HTMLElement>, keys: [string, string]) {
  const d = e.key === keys[1] ? 1 : e.key === keys[0] ? -1 : 0;
  if (!d) return;
  const all = Array.from(
    e.currentTarget.querySelectorAll<HTMLButtonElement>("[data-step]"),
  );
  const at = all.indexOf(document.activeElement as HTMLButtonElement);
  if (at < 0) return;
  e.preventDefault();
  all[Math.max(0, Math.min(all.length - 1, at + d))].focus();
}

/** The lights on: the same game as plain tables and charts. */
export function LitView({ model, code, back, onDark }: Props) {
  const [follow, setFollow] = useState<PlayerId | null>(
    model.you ?? model.order[0] ?? null,
  );
  const [sort, setSort] = useState<Sort>("pts");
  const byId = useMemo(
    () => new Map(model.players.map((p) => [p.id, p])),
    [model],
  );
  const nameOf = (id: PlayerId | null) =>
    id === null ? "UNSOLD" : (byId.get(id)?.name ?? "").toUpperCase();
  const followName = nameOf(follow);

  const rows = useMemo(() => {
    const key: Record<Sort, (p: PlayerRow) => number> = {
      pts: (p) => p.points * 1000 + p.max,
      max: (p) => p.max,
      spent: (p) => p.spent,
      value: perTen,
    };
    return [...model.players].sort((a, b) => key[sort](b) - key[sort](a));
  }, [model, sort]);
  const top = Math.max(1, ...model.players.map((p) => p.max));
  const most = Math.max(0, ...model.players.map((p) => p.points));
  const sortBtn = (k: Sort, label: string) => (
    <button
      type="button"
      className="lit-sort"
      aria-pressed={sort === k}
      onClick={() => setSort(k)}
    >
      {label} {sort === k ? "▼" : ""}
    </button>
  );

  const games = [...model.live, ...model.next];
  const rooting = rootingGuide(model, follow, nameOf);
  const sold = model.lots.filter((l) => l.owner !== null);
  const byValue = [...sold].sort((a, b) => b.value - a.value);
  const steals = model.rate
    ? byValue.filter((l) => l.value > 0).slice(0, 5)
    : [];
  const busts = model.rate
    ? byValue
        .filter((l) => !l.alive && l.value < 0)
        .slice(-5)
        .reverse()
    : [];
  const unit = model.scoring === "doubling" ? "P" : "W";
  const mp = Math.max(1, ...model.market.map((m) => m.paid));
  const mw = Math.max(0.01, ...model.market.map((m) => m.points));
  const purse = Math.max(1, ...model.players.map((p) => p.spent));

  const raceRef = useRef<HTMLCanvasElement>(null);
  const scatterRef = useRef<HTMLCanvasElement>(null);
  const draw = useCallback(() => {
    if (raceRef.current) drawRace(raceRef.current, model, follow);
    if (scatterRef.current)
      drawScatter(scatterRef.current, model, follow, nameOf);
    // nameOf follows byId, which follows model.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model, follow]);
  useEffect(() => {
    draw();
    const ro =
      typeof ResizeObserver === "function" ? new ResizeObserver(draw) : null;
    if (raceRef.current) ro?.observe(raceRef.current);
    if (scatterRef.current) ro?.observe(scatterRef.current);
    const fonts = document.fonts;
    fonts?.addEventListener?.("loadingdone", draw);
    void fonts?.ready?.then(draw);
    return () => {
      ro?.disconnect();
      fonts?.removeEventListener?.("loadingdone", draw);
    };
  }, [draw]);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") onDark();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onDark]);

  return (
    <div className="lit">
      <header className="lit-head">
        <div className="lit-tube" aria-hidden="true" />
        <div className="lit-head__in">
          <div className="lit-head__words">
            <p className="lit-channel">
              <Link to={back}>‹ BACK</Link>
              {`   CH 03 · ${model.stage} · ${code}`}
              {model.live.length > 0 && (
                <span className="lit-live"> · {model.live.length} LIVE</span>
              )}
            </p>
            <h1>{model.title}</h1>
            <p className="lit-lede">{model.lede}</p>
          </div>
          <button
            type="button"
            className="lit-chain"
            aria-label="Pull the chain to turn the lights off"
            onClick={onDark}
          >
            <svg
              className="lit-pull"
              width="16"
              height="64"
              viewBox="0 0 8 32"
              aria-hidden="true"
            >
              <path
                d="M3 0h2v2h-2zM3 4h2v2h-2zM3 8h2v2h-2zM3 12h2v2h-2zM3 16h2v2h-2zM3 20h2v2h-2zM2 24h4v6h-4z"
                fill="currentColor"
              />
            </svg>
            <span className="lit-chain__words">
              <span className="lit-chain__big">LIGHTS OFF</span>
              <span className="lit-chain__small">BACK TO THE WALL</span>
            </span>
          </button>
        </div>
      </header>

      <nav className="lit-nav" aria-label="Sections">
        <div className="lit-nav__in">
          <a href="#standings">STANDINGS</a>
          <a href="#race">RACE</a>
          <a href="#next">UP NEXT</a>
          <a href="#steals">STEALS &amp; BUSTS</a>
          <a href="#market">MARKET</a>
          <a href="#bracket">BRACKET</a>
          <span className="lit-nav__dl">
            DOWNLOAD
            <button
              type="button"
              onClick={() =>
                download(`bloodbath-${code}.csv`, "text/csv", lotsCsv(model))
              }
            >
              CSV
            </button>
            <button
              type="button"
              onClick={() =>
                download(
                  `bloodbath-${code}.json`,
                  "application/json",
                  draftJson(model, code),
                )
              }
            >
              JSON
            </button>
          </span>
        </div>
      </nav>

      <main className="lit-main">
        <section
          id="standings"
          aria-labelledby="h-standings"
          className="lit-sec"
        >
          <div className="lit-sec__head">
            <h2 id="h-standings">Standings</h2>
            <p className="lit-note">
              PICK A PLAYER TO FOLLOW THEM DOWN THE PAGE · NOW FOLLOWING{" "}
              <span style={{ color: RED }}>{followName}</span>
            </p>
          </div>
          <div className="lit-card lit-scroll">
            <table className="lit-std">
              <thead>
                <tr>
                  <th scope="col" style={{ width: "5%" }}>
                    #
                  </th>
                  <th scope="col" style={{ width: "15%" }}>
                    PLAYER
                  </th>
                  <th scope="col" style={{ width: "30%" }}>
                    {sortBtn("pts", "POINTS · AND HOW HIGH THEY CAN GO")}
                  </th>
                  <th scope="col" className="lit-r" style={{ width: "10%" }}>
                    {sortBtn("max", "MAX")}
                  </th>
                  <th scope="col" className="lit-r" style={{ width: "10%" }}>
                    ALIVE
                  </th>
                  <th scope="col" className="lit-r" style={{ width: "10%" }}>
                    {sortBtn("spent", "SPENT")}
                  </th>
                  <th scope="col" className="lit-r" style={{ width: "10%" }}>
                    {sortBtn("value", "PTS PER $10")}
                  </th>
                  <th scope="col" style={{ width: "10%" }}>
                    STATUS
                  </th>
                </tr>
              </thead>
              <tbody onKeyDown={(e) => stepFocus(e, ["ArrowUp", "ArrowDown"])}>
                {rows.map((p) => {
                  const on = p.id === follow;
                  const lead = p.canWin && p.points === most && most > 0;
                  return (
                    <tr
                      key={p.id}
                      className={on ? "lit-on" : ""}
                      onClick={() => setFollow(p.id)}
                    >
                      <td style={{ color: MUTED }}>
                        {p.tied ? "T" : ""}
                        {p.rank}
                      </td>
                      <th scope="row">
                        <button
                          type="button"
                          className="lit-who"
                          data-step
                          aria-pressed={on}
                          style={{ color: on ? RED : INK }}
                          onClick={() => setFollow(p.id)}
                        >
                          {p.name}
                          {p.you ? " (YOU)" : ""}
                        </button>
                      </th>
                      <td>
                        <div className="lit-bar">
                          <span className="lit-bar__n">{p.points}</span>
                          <span className="lit-bar__track" aria-hidden="true">
                            <span
                              className="lit-bar__max"
                              style={{ width: `${(p.max / top) * 100}%` }}
                            />
                            <span
                              className="lit-bar__pts"
                              style={{
                                width: `${(p.points / top) * 100}%`,
                                background: on ? RED : INK,
                              }}
                            />
                          </span>
                        </div>
                      </td>
                      <td className="lit-r">{p.max}</td>
                      <td className="lit-r">
                        {p.alive} / {p.lots}
                      </td>
                      <td className="lit-r">${p.spent}</td>
                      <td className="lit-r">{perTen(p).toFixed(2)}</td>
                      <td>
                        <span
                          className="lit-tag"
                          style={{
                            color: p.canWin ? (lead ? RED : INK) : MUTED,
                          }}
                        >
                          {p.canWin ? (lead ? "LEADING" : "CAN WIN") : "OUT"}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="lit-small">
            MAX IS THE MOST A PLAYER CAN STILL REACH IF EVERY GAME BREAKS THEIR
            WAY; TWO OF THEIR OWN TEAMS CAN'T BOTH WIN THE SAME GAME. OUT MEANS
            THEIR MAX IS BELOW SOMEONE'S POINTS ALREADY.
          </p>
        </section>

        <div className="lit-pair">
          <section
            id="race"
            aria-labelledby="h-race"
            className="lit-sec lit-wide"
          >
            <h2 id="h-race">Points race</h2>
            <p className="lit-note">
              POINTS AFTER EACH DAY OF GAMES
              {model.scoring === "doubling" ? ", DOUBLING EACH ROUND." : "."}
            </p>
            <div className="lit-card lit-pad">
              <canvas
                ref={raceRef}
                role="img"
                className="lit-race"
                aria-label={`Points after each day: ${model.players
                  .map((p) => `${p.name} ${p.race.join(", ")}`)
                  .join("; ")}.`}
              />
            </div>
            <div
              className="lit-chips"
              onKeyDown={(e) => stepFocus(e, ["ArrowLeft", "ArrowRight"])}
            >
              {model.order.map((id) => {
                const on = id === follow;
                return (
                  <button
                    key={id}
                    type="button"
                    className="lit-chip"
                    data-step
                    aria-pressed={on}
                    style={{
                      borderColor: on ? RED : INK,
                      color: on ? RED : INK,
                    }}
                    onClick={() => setFollow(id)}
                  >
                    {byId.get(id)?.name}
                  </button>
                );
              })}
            </div>
          </section>
          <section
            id="next"
            aria-labelledby="h-next"
            className="lit-sec lit-narrow"
          >
            <h2 id="h-next">Up next</h2>
            {games.length === 0 && (
              <p className="lit-note">NOTHING ON THE SCHEDULE.</p>
            )}
            {games.map((g) => (
              <NextCard key={g.id} g={g} follow={follow} nameOf={nameOf} />
            ))}
            <p className="lit-small">{rooting}</p>
          </section>
        </div>

        <section id="steals" aria-labelledby="h-steals" className="lit-sec">
          <h2 id="h-steals">Steals and busts</h2>
          <p className="lit-note">
            {model.rate
              ? `EVERY TEAM SOLD, BY PRICE AND ${unit === "W" ? "WINS" : "POINTS"}. THE LINE IS WHAT A DOLLAR BOUGHT IN THIS GAME: A POINT PER $${model.rate.toFixed(2)}. ABOVE IT IS A STEAL, BELOW IT A BUST.`
              : "NOBODY HAS SCORED YET, SO THERE IS NO FAIR PRICE TO MEASURE AGAINST."}
          </p>
          <div className="lit-pair">
            <div className="lit-card lit-pad lit-wide">
              <canvas
                ref={scatterRef}
                role="img"
                className="lit-scatter"
                aria-label={`Price against points for every team sold${
                  model.rate
                    ? `, with a fair-price line at one point per $${model.rate.toFixed(2)}`
                    : ""
                }.`}
              />
            </div>
            <div className="lit-narrow lit-lists">
              <ValueList
                title="Best steals"
                items={steals}
                follow={follow}
                nameOf={nameOf}
                unit={unit}
                red
              />
              <ValueList
                title="Worst busts"
                note="ALREADY OUT"
                items={busts}
                follow={follow}
                nameOf={nameOf}
                unit={unit}
              />
            </div>
          </div>
        </section>

        <section id="market" aria-labelledby="h-market" className="lit-pair">
          <div className="lit-sec lit-half">
            <h2 id="h-market">The seed market</h2>
            <p className="lit-note">
              AVERAGE PRICE AND AVERAGE {unit === "W" ? "WINS" : "POINTS"} SO
              FAR, BY SEED.
            </p>
            <div className="lit-card lit-pad lit-market">
              <div className="lit-market__head">
                <span>SEED</span>
                <span>AVG PRICE</span>
                <span>AVG {unit === "W" ? "WINS" : "POINTS"}</span>
              </div>
              {model.market.map((m) => (
                <div key={m.seed} className="lit-market__row">
                  <span className="lit-market__seed">{m.seed}</span>
                  <span className="lit-market__cell">
                    <span
                      style={{
                        width: `${(m.paid / mp) * 80}%`,
                        background: INK,
                      }}
                    />
                    <span>{m.n ? `$${m.paid.toFixed(0)}` : "—"}</span>
                  </span>
                  <span className="lit-market__cell">
                    <span
                      style={{
                        width: `${(m.points / mw) * 80}%`,
                        background: RED,
                      }}
                    />
                    <span>{m.n ? m.points.toFixed(1) : ""}</span>
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className="lit-sec lit-half">
            <h2>When the money went</h2>
            <p className="lit-note">
              EACH BLOCK IS A TEAM BOUGHT, AS WIDE AS ITS PRICE, ACROSS ALL{" "}
              {model.sales} SALES.
            </p>
            <div className="lit-card lit-pad lit-spend">
              {model.order.map((id) => {
                const p = byId.get(id)!;
                const ink = id === follow ? RED : INK;
                return (
                  <div key={id} className="lit-spend__row">
                    <span className="lit-spend__name" style={{ color: ink }}>
                      {p.name.toUpperCase()}
                    </span>
                    <span className="lit-spend__strip">
                      {model.lots
                        .filter((l) => l.owner === id)
                        .map((l) => (
                          <span
                            key={l.lot}
                            title={`$${l.price} on ${l.name}`}
                            style={{
                              left: `${(l.sale / Math.max(1, model.sales)) * 100}%`,
                              width: `${(l.price / purse) * 30}%`,
                              height: Math.min(
                                26,
                                4 + Math.round((l.price / purse) * 60),
                              ),
                              background: ink,
                            }}
                          />
                        ))}
                    </span>
                    <span className="lit-spend__total">${p.spent}</span>
                  </div>
                );
              })}
              <div className="lit-spend__axis">
                <span>FIRST SALE</span>
                <span>LAST SALE</span>
              </div>
            </div>
          </div>
        </section>

        <section id="bracket" aria-labelledby="h-bracket" className="lit-sec">
          <div className="lit-sec__head">
            <h2 id="h-bracket">The bracket</h2>
            <p className="lit-note">
              {followName}'S TEAMS IN RED · OUT IS STRUCK THROUGH · LIVE IS
              BOXED
            </p>
          </div>
          <div className="lit-card lit-scroll lit-bracket-card">
            <Bracket model={model} follow={follow} nameOf={nameOf} />
          </div>
        </section>
      </main>
    </div>
  );
}

function rootingGuide(
  model: StandingsModel,
  follow: PlayerId | null,
  nameOf: (id: PlayerId | null) => string,
): string {
  if (follow === null) return "";
  const alive = (id: PlayerId) =>
    model.lots
      .filter((l) => l.owner === id && l.alive)
      .map((l) => l.name.toUpperCase());
  const mine = alive(follow);
  if (!mine.length) return `${nameOf(follow)} HAS NO TEAMS LEFT TO ROOT FOR.`;
  const leader = model.order[0];
  const theirs = leader !== undefined && leader !== follow ? alive(leader) : [];
  return `ROOTING GUIDE FOR ${nameOf(follow)}: ${mine.join(", ")}${
    theirs.length
      ? `; AND AGAINST ${nameOf(leader)}'S TEAMS, ${theirs.join(", ")}`
      : ""
  }.`;
}

function NextCard({
  g,
  follow,
  nameOf,
}: {
  g: GameCard;
  follow: PlayerId | null;
  nameOf: (id: PlayerId | null) => string;
}) {
  const theirs = g.sides.some((s) => s.owner !== null && s.owner === follow);
  return (
    <div
      className="lit-card lit-next"
      style={{ borderColor: g.live ? RED : INK }}
    >
      <span className="lit-tag" style={{ color: g.live ? RED : MUTED }}>
        {g.when}
        {g.region ? ` · ${g.region.toUpperCase()}` : ""}
      </span>
      {g.sides.map((s) => (
        <span key={s.team} className="lit-next__side">
          <span className="lit-next__team">
            {s.seed ?? ""} {s.name.toUpperCase()}
          </span>
          <span
            className="lit-tag"
            style={{ color: s.owner === follow ? RED : MUTED }}
          >
            {s.owner === null ? "" : nameOf(s.owner)}
          </span>
          <span className="lit-next__score">
            {g.live ? (s.score ?? "") : ""}
          </span>
        </span>
      ))}
      <span
        className="lit-tag"
        style={{ color: theirs || g.mine ? RED : MUTED }}
      >
        {g.tag}
      </span>
    </div>
  );
}

function ValueList({
  title,
  note,
  items,
  follow,
  nameOf,
  unit,
  red,
}: {
  title: string;
  note?: string;
  items: LotRow[];
  follow: PlayerId | null;
  nameOf: (id: PlayerId | null) => string;
  unit: string;
  red?: boolean;
}) {
  return (
    <div className="lit-list">
      <h3>
        {title}{" "}
        {note && (
          <span className="lit-tag" style={{ color: MUTED }}>
            {note}
          </span>
        )}
      </h3>
      {items.length === 0 && <p className="lit-small">NONE YET.</p>}
      {items.map((l) => (
        <div key={l.lot} className="lit-list__row">
          <span className="lit-list__team">
            {l.name.toUpperCase()} ({l.seed}){" "}
            <span
              className="lit-tag"
              style={{ color: l.owner === follow ? RED : MUTED }}
            >
              {nameOf(l.owner)}
            </span>
          </span>
          <span className="lit-tag" style={{ color: MUTED }}>
            ${l.price} · {l.points}
            {unit}
          </span>
          <span
            className="lit-list__value"
            style={{ color: red ? RED : MUTED }}
          >
            {fmt(l.value)}
          </span>
        </div>
      ))}
    </div>
  );
}

// The whole bracket in plain lines, 1200px wide: four columns a side, the champion in the middle.
const RW = 22,
  COLS = [178, 120, 104, 88, 50],
  BW = 1200;
const rowTop = (k: number) => 20 + k * RW + (k >= 16 ? 26 : 0);

function Bracket({
  model,
  follow,
  nameOf,
}: {
  model: StandingsModel;
  follow: PlayerId | null;
  nameOf: (id: PlayerId | null) => string;
}) {
  const lines: React.ReactNode[] = [],
    conns: { left: number; top: number; h: number }[] = [];
  model.sides.forEach((pair, sd) =>
    pair.forEach((region, half) => {
      let x = 0;
      for (let col = 0; col < 5; col++) {
        const wdt = COLS[col],
          cnt = 16 >> col,
          ys: number[] = [];
        for (let j = 0; j < cnt; j++) {
          let y = 0;
          for (let k = j << col; k < (j + 1) << col; k++)
            y += rowTop(k + half * 16);
          y /= 1 << col;
          ys.push(y);
          const t = model.bracket[region]?.[col]?.[j] ?? null;
          lines.push(
            <BracketLine
              key={`${region}-${col}-${j}`}
              t={t}
              left={sd ? BW - x - wdt : x}
              top={Math.round(y)}
              w={wdt}
              flip={sd === 1}
              tag={col === 0}
              follow={follow}
              nameOf={nameOf}
            />,
          );
        }
        if (col < 4)
          for (let j = 0; j < cnt; j += 2)
            conns.push({
              left: sd ? BW - x - wdt - 1 : x + wdt - 1,
              top: Math.round(ys[j]) + 20,
              h: Math.round(ys[j + 1] - ys[j]) + 2,
            });
        x += wdt;
      }
    }),
  );
  const fx = COLS.reduce((a, b) => a + b, 0);
  const ey = 20 + 7.5 * RW + 20,
    sy = 20 + 23.5 * RW + 26 + 20;
  conns.push(
    { left: fx - 1, top: Math.round(ey), h: Math.round(sy - ey) + 2 },
    { left: BW - fx - 1, top: Math.round(ey), h: Math.round(sy - ey) + 2 },
  );
  const regions = model.sides.flatMap((pair, sd) =>
    pair.map((name, half) => ({
      name: name.toUpperCase(),
      left: sd ? BW - 220 - 4 : 4,
      top: half ? rowTop(16) - 22 : -2,
      align: sd ? ("right" as const) : ("left" as const),
    })),
  );
  const ch = model.champion;
  return (
    <div className="lit-bracket">
      {regions.map((r) => (
        <span
          key={r.name}
          className="lit-bracket__region"
          style={{ left: r.left, top: r.top, textAlign: r.align }}
        >
          {r.name}
        </span>
      ))}
      {conns.map((k, i) => (
        <span
          key={i}
          className="lit-bracket__conn"
          style={{ left: k.left, top: k.top, height: k.h }}
        />
      ))}
      {lines}
      <span className="lit-bracket__stub" style={{ left: 535 }} />
      <span className="lit-bracket__stub" style={{ left: 657 }} />
      <div className="lit-bracket__champ">
        <span className="lit-tag" style={{ color: MUTED }}>
          CHAMPION
        </span>
        <span className="lit-bracket__ring" style={{ color: ch ? INK : MUTED }}>
          {ch ? ch.name.toUpperCase() : "?"}
        </span>
        {ch && ch.owner !== null && (
          <span
            className="lit-tag"
            style={{ color: ch.owner === follow ? RED : MUTED }}
          >
            {nameOf(ch.owner)}
          </span>
        )}
      </div>
    </div>
  );
}

function BracketLine({
  t,
  left,
  top,
  w,
  flip,
  tag,
  follow,
  nameOf,
}: {
  t: Cell | null;
  left: number;
  top: number;
  w: number;
  flip: boolean;
  tag: boolean;
  follow: PlayerId | null;
  nameOf: (id: PlayerId | null) => string;
}) {
  const on = t !== null && t.owner !== null && t.owner === follow,
    out = t?.state === "lost",
    live = t?.state === "live";
  return (
    <div
      className="lit-bracket__line"
      style={{
        left,
        top,
        width: w,
        flexDirection: flip ? "row-reverse" : "row",
        color: !t ? FAINT : on ? RED : out ? "#9a8a80" : INK,
        outline: live ? `2px solid ${RED}` : "none",
        background: on && !out ? "#f3e1d8" : "transparent",
      }}
    >
      <span className="lit-bracket__seed">{t?.seed ?? ""}</span>
      <span
        className="lit-bracket__name"
        style={{ textDecoration: out ? "line-through" : "none" }}
      >
        {t ? t.name.toUpperCase() : ""}
      </span>
      <span style={{ flex: 1 }} />
      {tag && t && (
        <span
          className="lit-bracket__owner"
          style={{ color: on ? RED : MUTED }}
        >
          {nameOf(t.owner)}
        </span>
      )}
      <span style={{ minWidth: t?.score != null ? 18 : 0, textAlign: "right" }}>
        {t?.score ?? ""}
      </span>
    </div>
  );
}

function setup(
  el: HTMLCanvasElement,
): [CanvasRenderingContext2D, number, number] | null {
  const w = el.clientWidth,
    h = el.clientHeight,
    r = window.devicePixelRatio || 1;
  const c = el.getContext("2d");
  if (!c || !w || !h) return null;
  if (el.width !== Math.round(w * r)) el.width = Math.round(w * r);
  if (el.height !== Math.round(h * r)) el.height = Math.round(h * r);
  c.setTransform(r, 0, 0, r, 0, 0);
  c.clearRect(0, 0, w, h);
  return [c, w, h];
}

// Points after each day, as steps; the followed player in red, everyone else in ink.
function drawRace(
  el: HTMLCanvasElement,
  model: StandingsModel,
  f: PlayerId | null,
) {
  const s = setup(el);
  if (!s) return;
  const [c, w, h] = s;
  const L = 40,
    R = 120,
    T = 12,
    B = 30,
    days = Math.max(2, model.days.length),
    top = raceTop(model);
  const X = (d: number) => L + (d / (days - 1)) * (w - L - R),
    Y = (v: number) => T + (1 - v / top) * (h - T - B);
  c.font = "12px 'Silkscreen'";
  c.textBaseline = "middle";
  for (const v of [0, top / 2, top]) {
    c.fillStyle = RULE;
    c.fillRect(L, Math.round(Y(v)), w - L - R, 1);
    c.fillStyle = MUTED;
    c.textAlign = "right";
    c.fillText(String(v), L - 10, Y(v));
  }
  c.textAlign = "center";
  c.textBaseline = "top";
  const every = Math.ceil(
    model.days.length / Math.max(1, Math.floor((w - L - R) / 70)),
  );
  model.days.forEach((d, k) => {
    if (k % every) return;
    c.fillStyle = MUTED;
    c.fillText(d.toUpperCase(), X(k), h - B + 10);
  });
  const rows = [...model.players].sort(
    (a, b) => Number(a.id === f) - Number(b.id === f),
  );
  const ends: { p: PlayerRow; y: number }[] = [];
  for (const p of rows) {
    const pts = p.race.length ? p.race : [0],
      on = p.id === f,
      out = !p.canWin;
    const col = on ? RED : out ? "#c9bcae" : "#8a7a70";
    c.strokeStyle = col;
    c.lineWidth = on ? 4 : 2;
    c.lineJoin = "miter";
    c.lineCap = "square";
    c.beginPath();
    c.moveTo(X(0), Y(pts[0]));
    for (let d = 1; d < pts.length; d++) {
      c.lineTo(X(d), Y(pts[d - 1]));
      c.lineTo(X(d), Y(pts[d]));
    }
    c.stroke();
    const last = pts.length - 1;
    c.fillStyle = col;
    c.fillRect(X(last) - 4, Y(pts[last]) - 4, 8, 8);
    ends.push({ p, y: Y(pts[last]) });
  }
  ends.sort((a, b) => a.y - b.y);
  for (let k = 1; k < ends.length; k++)
    if (ends[k].y - ends[k - 1].y < 16) ends[k].y = ends[k - 1].y + 16;
  c.textAlign = "left";
  c.textBaseline = "middle";
  c.font = "13px 'Silkscreen'";
  for (const e of ends) {
    c.fillStyle = e.p.id === f ? RED : e.p.canWin ? INK : MUTED;
    c.fillText(
      `${e.p.name.toUpperCase()} ${e.p.points}${e.p.canWin ? "" : " OUT"}`,
      w - R + 12,
      e.y,
    );
  }
}

// Price against points for every team sold; the fair-price line from this game's cost of a point.
function drawScatter(
  el: HTMLCanvasElement,
  model: StandingsModel,
  f: PlayerId | null,
  nameOf: (id: PlayerId | null) => string,
) {
  const s = setup(el);
  if (!s) return;
  const [c, w, h] = s;
  const sold = model.lots.filter((l) => l.owner !== null);
  const priceTop = Math.max(
    10,
    Math.ceil(Math.max(0, ...sold.map((l) => l.price)) / 10) * 10,
  );
  const ptsTop = Math.max(2, ...sold.map((l) => l.points));
  const L = 44,
    R = 20,
    T = 14,
    B = 36;
  const X = (v: number) => L + (v / priceTop) * (w - L - R),
    Y = (v: number) => T + (1 - v / ptsTop) * (h - T - B);
  const unit = model.scoring === "doubling" ? "P" : "W";
  c.font = "12px 'Silkscreen'";
  c.textAlign = "right";
  c.textBaseline = "middle";
  const yStep = ptsTop > 12 ? Math.ceil(ptsTop / 6) : 1;
  for (let v = 0; v <= ptsTop; v += yStep) {
    c.fillStyle = RULE;
    c.fillRect(L, Math.round(Y(v)), w - L - R, 1);
    c.fillStyle = MUTED;
    c.fillText(`${v}${unit}`, L - 8, Y(v));
  }
  c.textAlign = "center";
  c.textBaseline = "top";
  const xStep = priceTop > 60 ? 20 : 10;
  for (let v = 0; v <= priceTop; v += xStep) {
    c.fillStyle = MUTED;
    c.fillText(`$${v}`, X(v), h - B + 10);
  }
  const rate = model.rate;
  if (rate) {
    c.strokeStyle = RED;
    c.lineWidth = 2;
    c.setLineDash([6, 6]);
    c.beginPath();
    c.moveTo(X(0), Y(0));
    const endP = Math.min(priceTop, ptsTop * rate);
    c.lineTo(X(endP), Y(endP / rate));
    c.stroke();
    c.setLineDash([]);
    c.fillStyle = RED;
    c.textAlign = "left";
    c.textBaseline = "bottom";
    c.fillText("FAIR PRICE", X(endP * 0.82) + 8, Y((endP * 0.82) / rate) - 4);
  }
  const seen = new Map<string, number>();
  for (const t of [...sold].sort(
    (a, b) => Number(a.owner === f) - Number(b.owner === f),
  )) {
    const key = `${t.price}:${t.points}`,
      n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    const x = X(t.price) + (n % 3) * 7 - (n % 3 ? 3.5 : 0),
      y = Y(t.points) - Math.floor(n / 3) * 7;
    const on = t.owner === f;
    if (t.alive) {
      c.fillStyle = on ? RED : INK;
      c.fillRect(x - 4, y - 4, 9, 9);
    } else {
      c.strokeStyle = on ? RED : "#8a7a70";
      c.lineWidth = 2;
      c.strokeRect(x - 3, y - 3, 7, 7);
    }
  }
  if (!rate) return;
  const v = [...sold].sort((a, b) => b.value - a.value);
  const named = [...v.slice(0, 3), ...v.filter((t) => !t.alive).slice(-2)];
  c.font = "12px 'Silkscreen'";
  c.textBaseline = "middle";
  const placed: { x: number; y: number; w: number }[] = [];
  for (const t of [...new Set(named)].sort((a, b) => a.price - b.price)) {
    const label = `${t.name.toUpperCase()} · ${nameOf(t.owner)}`,
      tw = c.measureText(label).width;
    const right = X(t.price) > w - 180;
    const x = right ? X(t.price) - 12 - tw : X(t.price) + 12;
    // Up from the dot while there's room, then down; the first free slot wins.
    const y0 = Math.max(T + 8, Y(t.points) - 12);
    const clear = (y: number) =>
      !placed.some(
        (q) => x < q.x + q.w + 6 && q.x < x + tw + 6 && Math.abs(q.y - y) < 15,
      );
    let y = y0;
    for (let k = 1; !clear(y) && k < 40; k++) {
      const up = y0 - 16 * k;
      y = up >= T + 8 ? up : y0 + 16 * (k - Math.floor((y0 - T - 8) / 16));
    }
    placed.push({ x, y, w: tw });
    c.textAlign = "left";
    c.fillStyle = t.owner === f ? RED : INK;
    c.fillText(label, x, y);
  }
}
