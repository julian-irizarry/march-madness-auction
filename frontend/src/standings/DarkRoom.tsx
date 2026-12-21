import {
  type MouseEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link } from "react-router-dom";

import type { PlayerId } from "../api/protocol";
import { STAGE_W, useReducedMotion, useStage } from "../home/hooks";
import { clamp } from "../home/pixels";
import type { GameCard, LotRow, PlayerRow, StandingsModel } from "./model";
import {
  drawBigCrt,
  drawBook,
  drawFile,
  drawLens,
  type Hot,
  LENS,
  prepareHeld,
  race,
  raceTop,
  spread,
  StandingsScene,
} from "./scene";
import { pen } from "../home/pixels";
import { bracketShape, buildWall, candleX, CHAMP, H, snapTo, W } from "./wall";

const FRAME_MS = 83;
const WALL_TOP = 112;
const LENS_PX = LENS.S * 2;

type Open =
  { kind: "crt" } | { kind: "ledger" } | { kind: "file"; who: PlayerId } | null;

/** The keyboard's place in the room: a thing on the floor, the wall (steering the glass), or the chain. */
type Sel = "crt" | "ledger" | "wall" | "chain" | number | null;

type Props = {
  model: StandingsModel;
  code: string;
  back: string;
  onLights: () => void;
};

const ordinal = (n: number) =>
  `${n}${n % 10 === 1 && n !== 11 ? "ST" : n % 10 === 2 && n !== 12 ? "ND" : n % 10 === 3 && n !== 13 ? "RD" : "TH"}`;

export function DarkRoom({ model, code, back, onLights }: Props) {
  const stage = useStage(STAGE_W);
  const still = useReducedMotion();
  const [hi, setHi] = useState<PlayerId | null>(null);
  const [hot, setHot] = useState<Hot>(null);
  const [open, setOpen] = useState<Open>(null);
  const [lensOn, setLensOn] = useState(false);
  const sel = useRef<Sel>(null);
  const lastRow = useRef<Sel>(null);

  const wall = useMemo(() => buildWall(model), [model]);
  const shape = useMemo(() => bracketShape(wall.f4y), [wall]);
  const byId = useMemo(
    () => new Map(model.players.map((p) => [p.id, p])),
    [model],
  );

  // The room, about 12 frames a second; the latest view in a ref so the loop never restarts for it.
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<StandingsScene | null>(null);
  const frame = useRef(0);
  const view = useRef({ model, still, hi, hot });
  view.current = { model, still, hi, hot };
  // Whatever is picked up covers the room, so the room holds still until it's put down.
  const paused = useRef(false);
  paused.current = open !== null;
  const wake = useRef<() => void>(() => {});
  const lensCanvas = useRef<HTMLCanvasElement>(null);
  const lensBox = useRef<HTMLDivElement>(null);
  const lens = useRef({ x: CHAMP.x, y: CHAMP.y });
  const lensShown = useRef(false);

  const paintLens = useCallback(() => {
    const c = lensCanvas.current?.getContext("2d", {
      willReadFrequently: true,
    });
    if (!c || !lensShown.current) return;
    const v = view.current;
    drawLens(
      c,
      v.model,
      wall,
      lens.current.x,
      lens.current.y,
      v.hi,
      frame.current,
      v.still,
    );
  }, [wall]);

  useEffect(() => {
    const ctx = canvas.current?.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    const s = new StandingsScene(ctx);
    scene.current = s;
    let timer: number | undefined;
    let asleep = false;
    const run = () => {
      if (paused.current) {
        asleep = true;
        return;
      }
      frame.current++;
      s.draw(frame.current, view.current);
      if (frame.current % 3 === 0) paintLens();
      if (!view.current.still) timer = window.setTimeout(run, FRAME_MS);
    };
    wake.current = () => {
      if (asleep && !view.current.still) {
        asleep = false;
        run();
      }
    };
    run();
    const unprepare = prepareHeld();
    return () => {
      window.clearTimeout(timer);
      unprepare();
      wake.current = () => {};
      scene.current = null;
    };
  }, [still, paintLens]);

  useEffect(() => {
    if (open === null) wake.current();
  }, [open]);

  // Redraw at once when something changes while the room stands still.
  useEffect(() => {
    if (still) scene.current?.draw(frame.current, view.current);
    paintLens();
  }, [still, model, hi, hot, paintLens]);

  const placeLens = useCallback(() => {
    const b = lensBox.current;
    if (b) {
      b.style.left = `${Math.round(lens.current.x * 3 - LENS_PX / 2)}px`;
      b.style.top = `${Math.round(lens.current.y * 3 - LENS_PX / 2)}px`;
    }
    paintLens();
  }, [paintLens]);
  const showLens = useCallback(
    (on: boolean) => {
      if (lensShown.current === on) return;
      lensShown.current = on;
      setLensOn(on);
      if (on) placeLens();
    },
    [placeLens],
  );
  const moveLens = (x: number, y: number) => {
    lens.current = { x, y };
    placeLens();
  };

  const onWallMove = (e: MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect(),
      k = r.width / STAGE_W;
    if (!k) return;
    const to = snapTo(
      shape,
      (e.clientX - r.left) / k / 3,
      ((e.clientY - r.top) / k + WALL_TOP) / 3,
    );
    // Well off the bracket the glass goes down, and it comes back only once you're close again.
    if (to.d > (lensShown.current ? 16 : 8)) {
      showLens(false);
      return;
    }
    lens.current = { x: to.x, y: to.y };
    showLens(true);
    placeLens();
  };

  // The keyboard walks the room the way the mouse does.
  const select = useCallback(
    (w: Sel) => {
      if (w !== null && w !== "wall" && w !== "chain") lastRow.current = w;
      sel.current = w;
      setHot(w === "chain" || w === "crt" || w === "ledger" ? w : null);
      setHi(typeof w === "number" ? model.order[w] : null);
      if (w === "wall" && !lensShown.current) lens.current = { ...CHAMP };
      showLens(w === "wall");
    },
    [model, showLens],
  );
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    const k = e.key,
      dx = k === "ArrowRight" ? 1 : k === "ArrowLeft" ? -1 : 0,
      dy = k === "ArrowDown" ? 1 : k === "ArrowUp" ? -1 : 0;
    const order = model.order;
    if (open) {
      if (k === "Escape") {
        e.preventDefault();
        setOpen(null);
      } else if (dx && open.kind === "file") {
        e.preventDefault();
        const i = order.indexOf(open.who);
        setOpen({
          kind: "file",
          who: order[(i + dx + order.length) % order.length],
        });
      } else if (dx && open.kind === "crt") {
        e.preventDefault();
        const at = hi === null ? (dx > 0 ? -1 : 0) : order.indexOf(hi);
        setHi(order[(at + dx + order.length) % order.length]);
      }
      return;
    }
    const s = sel.current;
    if (k === "Escape") {
      if (s !== null) select(null);
      return;
    }
    if ((k === "Enter" || k === " ") && s !== null) {
      // Buttons answer Enter themselves; this covers the wall and a selection made by arrows.
      if (tag === "BUTTON" || tag === "A") return;
      e.preventDefault();
      if (s === "chain") onLights();
      else if (s === "crt" || s === "ledger") setOpen({ kind: s });
      else if (typeof s === "number") setOpen({ kind: "file", who: order[s] });
      return;
    }
    if (!dx && !dy) return;
    e.preventDefault();
    const row: Sel[] = ["crt", ...order.map((_, i) => i), "ledger"];
    if (s === null) return select(0);
    if (s === "wall") {
      const { x, y } = lens.current,
        to = snapTo(shape, x + dx * 10, y + dy * 6);
      if (Math.hypot(to.x - x, to.y - y) < 1.5) {
        if (dy > 0) select(lastRow.current ?? 0);
        else if (dy < 0) select("chain");
        return;
      }
      moveLens(to.x, to.y);
      return;
    }
    if (s === "chain") {
      if (dy > 0) select("wall");
      return;
    }
    if (dy < 0) return select("wall");
    if (dx) select(row[clamp(row.indexOf(s) + dx, 0, row.length - 1)]);
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  const n = model.players.length;
  const step = n > 1 ? candleX(1, n) - candleX(0, n) : 30;
  const wide = step >= 20;
  const leader = model.order[0];
  const raceLabels = useMemo(() => {
    const scratch = document.createElement("canvas").getContext("2d");
    if (!scratch) return [];
    const ends = race(pen(scratch), model, hi, 26, 210, 86, 44, 0, true, 1);
    return spread(
      ends.map((e) => ({ ...e, y: e.y * 3 - 6 })),
      n > 8 ? 9 : 13,
    );
  }, [model, hi, n]);
  const ticker = useMemo(() => tickerLines(model, byId), [model, byId]);
  const youName = model.you !== null ? byId.get(model.you)?.name : undefined;
  const liveCount = model.live.length;

  const close = () => setOpen(null);
  const backdrop = (e: MouseEvent<HTMLDivElement>) => {
    const t = e.target as HTMLElement;
    if (!t.closest(".st-lifted") || t.closest("[data-close]")) close();
  };

  return (
    <div className="st-room">
      <div
        className="st-stage"
        style={{
          transform: `translate(${stage.left}px, ${stage.top}px) scale(${stage.scale})`,
        }}
      >
        <canvas
          ref={canvas}
          width={W}
          height={H}
          aria-hidden="true"
          className="st-canvas"
        />
        <div
          aria-hidden="true"
          className="st-wall"
          style={{ cursor: lensOn ? "none" : "default" }}
          onMouseMove={onWallMove}
          onMouseLeave={() => showLens(false)}
        />
        {wall.labels.map((r) => (
          <span
            key={r.name}
            aria-hidden="true"
            className="st-region"
            style={{ left: r.sx * 3, top: r.sy * 3 - 8 }}
          >
            {r.name}
          </span>
        ))}

        <header className="st-head">
          <p className="st-head__channel">
            <Link className="st-back" to={back}>
              ‹ BACK
            </Link>
            {`   CH 03 · ${model.stage} · ${code}   `}
            {liveCount > 0 && (
              <span className="st-live">
                <span className="st-blink" />
                {liveCount} LIVE
              </span>
            )}
          </p>
          <h1 className="st-title anim">{model.title}</h1>
        </header>

        <button
          type="button"
          className="st-chain"
          aria-label="Pull the chain to turn the lights on"
          onClick={onLights}
          onMouseEnter={() => setHot("chain")}
          onMouseLeave={() => setHot(null)}
          onFocus={() => setHot("chain")}
          onBlur={() => setHot(null)}
        ></button>

        <button
          type="button"
          className="st-hot st-hot--crt"
          aria-label="Pick up the heart monitor: the points race and the games coming up"
          onClick={() => setOpen({ kind: "crt" })}
          onMouseEnter={() => setHot("crt")}
          onMouseLeave={() => setHot(null)}
          onFocus={() => setHot("crt")}
          onBlur={() => setHot(null)}
        />
        <p
          aria-hidden="true"
          className="st-crt-title"
          style={{ color: hot === "crt" ? "#efe6dc" : "#b0574c" }}
        >
          POINTS RACE
        </p>
        {raceLabels.map((l) => {
          const p = byId.get(l.id)!;
          return (
            <span
              key={l.id}
              aria-hidden="true"
              className="st-race-label"
              style={{ top: l.y, color: lineColor(p, hi) }}
            >
              {p.name.toUpperCase()}
              {p.canWin ? "" : " · FLAT"}
            </span>
          );
        })}
        <Ticker lines={ticker} you={youName} />

        {model.order.map((id, slot) => {
          const p = byId.get(id)!;
          const w = Math.min(90, step * 3);
          return (
            <button
              key={id}
              type="button"
              className={`st-hot st-candle${wide ? "" : " st-candle--narrow"}`}
              style={{ left: candleX(slot, n) * 3 - w / 2, width: w }}
              aria-label={`${p.name}, ${p.points} points, ${
                p.canWin ? `can still reach ${p.max}` : "out of contention"
              }. Open the case file.`}
              onClick={() => setOpen({ kind: "file", who: id })}
              onMouseEnter={() => setHi(id)}
              onMouseLeave={() => setHi((h) => (h === id ? null : h))}
              onFocus={() => setHi(id)}
              onBlur={() => setHi((h) => (h === id ? null : h))}
            >
              <span
                className="st-candle__pts"
                style={{
                  color: p.you ? "#ff5a4e" : p.canWin ? "#efe6dc" : "#6a5048",
                }}
              >
                {p.points}
              </span>
              <span
                className="st-candle__name"
                style={{
                  color: hi === id ? "#efe6dc" : p.you ? "#ff5a4e" : "#aea38a",
                }}
              >
                {wide ? p.name.toUpperCase() : p.name.slice(0, 3).toUpperCase()}
              </span>
              {wide && (
                <span className="st-candle__more">
                  {p.canWin ? `MAX ${p.max}` : "FLATLINED"}
                </span>
              )}
            </button>
          );
        })}

        <button
          type="button"
          className="st-hot st-hot--ledger"
          aria-label="Open the auctioneer's ledger: steals, busts and the market"
          onClick={() => setOpen({ kind: "ledger" })}
          onMouseEnter={() => setHot("ledger")}
          onMouseLeave={() => setHot(null)}
          onFocus={() => setHot("ledger")}
          onBlur={() => setHot(null)}
        />
        <div aria-hidden="true" className="st-ledger-label">
          <span style={{ color: hot === "ledger" ? "#efe6dc" : "#c9b0a4" }}>
            THE LEDGER
          </span>
          <span className="st-ledger-label__more">
            STEALS &amp; BUSTS · THE MARKET
          </span>
        </div>

        <div
          ref={lensBox}
          aria-hidden="true"
          className="st-lens"
          style={{ visibility: lensOn ? "visible" : "hidden" }}
        >
          <canvas ref={lensCanvas} width={LENS.S} height={LENS.S} />
        </div>

        {open?.kind === "crt" && (
          <Lifted label="Put the monitor down" onBackdrop={backdrop}>
            <Monitor model={model} hi={hi} byId={byId} />
          </Lifted>
        )}
        {open?.kind === "file" && (
          <Lifted label="Close the case file" onBackdrop={backdrop} below>
            <CaseFile
              model={model}
              who={open.who}
              byId={byId}
              leader={leader}
            />
          </Lifted>
        )}
        {open?.kind === "ledger" && (
          <Lifted label="Close the ledger" onBackdrop={backdrop}>
            <Ledger model={model} byId={byId} />
          </Lifted>
        )}
      </div>
    </div>
  );
}

function lineColor(p: PlayerRow, hi: PlayerId | null): string {
  return p.id === hi
    ? "#efe6dc"
    : p.you
      ? "#ff5a4e"
      : p.canWin
        ? "#b0574c"
        : "#6a5048";
}

function tickerLines(
  model: StandingsModel,
  byId: Map<PlayerId, PlayerRow>,
): string[] {
  const owner = (id: PlayerId | null) =>
    id === null ? "" : (byId.get(id)?.name ?? "").toUpperCase();
  const line = (g: GameCard) => {
    const [a, b] = g.sides;
    if (!a || !b) return "";
    const head = g.live
      ? `LIVE ${a.name.toUpperCase()} ${a.score ?? 0} · ${b.name.toUpperCase()} ${b.score ?? 0}`
      : `${g.when.split(" ")[0]} ${a.name.toUpperCase()} V ${b.name.toUpperCase()}`;
    const who =
      a.owner !== null && b.owner !== null && a.owner !== b.owner
        ? ` · ${owner(a.owner)} V ${owner(b.owner)}`
        : g.tag
          ? ` · ${g.tag}`
          : "";
    return head + who;
  };
  const out = [...model.live, ...model.next].map(line).filter(Boolean);
  if (model.champion) {
    out.unshift(
      `CHAMPION ${model.champion.name.toUpperCase()}${
        model.champion.owner !== null ? ` · ${owner(model.champion.owner)}` : ""
      }`,
    );
  }
  return out;
}

function Lifted({
  label,
  onBackdrop,
  below,
  children,
}: {
  label: string;
  onBackdrop: (e: MouseEvent<HTMLDivElement>) => void;
  below?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="st-overlay" onClick={onBackdrop}>
      <button
        type="button"
        className="st-overlay__backdrop"
        aria-label={label}
      />
      {children}
      <button
        type="button"
        className={`st-putdown${below ? " st-putdown--low" : ""}`}
        data-close="1"
      >
        PUT IT DOWN
      </button>
    </div>
  );
}

function Monitor({
  model,
  hi,
  byId,
}: {
  model: StandingsModel;
  hi: PlayerId | null;
  byId: Map<PlayerId, PlayerRow>;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [ends, setEnds] = useState<{ id: PlayerId; y: number }[]>([]);
  useEffect(() => {
    const c = ref.current?.getContext("2d");
    if (c) setEnds(drawBigCrt(c, model, hi));
  }, [model, hi]);
  const top = raceTop(model);
  const labels = spread(
    ends.map((e) => ({ ...e, y: e.y * 4 - 64 - 7 })),
    model.players.length > 8 ? 13 : 17,
  );
  const days = model.days.length > 1 ? model.days : ["", ""];
  const every = days.length > 9 ? 2 : 1;
  const owner = (id: PlayerId | null) =>
    id === null ? "" : (byId.get(id)?.name ?? "").toUpperCase();
  const games = [...model.live, ...model.next].slice(0, 6);
  return (
    <div className="st-lifted st-lifted--crt anim">
      <canvas ref={ref} width={260} height={170} aria-hidden="true" />
      <section aria-label="Points race" className="st-crt-race">
        <h2>POINTS RACE</h2>
        <p>
          {model.scoring === "doubling"
            ? "POINTS DOUBLE EACH ROUND"
            : "ONE POINT PER WIN"}{" "}
          · EACH SPIKE IS A DAY SOMEONE SCORED
        </p>
        {labels.map((l) => {
          const p = byId.get(l.id)!;
          return (
            <span
              key={l.id}
              className="st-crt-race__label"
              style={{ top: l.y, color: lineColor(p, hi) }}
            >
              {p.name.toUpperCase()} {p.points}
              {p.canWin ? "" : " OUT"}
            </span>
          );
        })}
        {days.map((d, k) =>
          k % every ? null : (
            <span
              key={k}
              className="st-crt-race__day"
              style={{
                left: Math.round((20 + (k * 116) / (days.length - 1)) * 4 - 76),
              }}
            >
              {d}
            </span>
          ),
        )}
        {[0, top / 2, top].map((v) => (
          <span
            key={v}
            className="st-crt-race__tick"
            style={{ top: Math.round((34 + 82 - (v / top) * 82) * 4 - 64 - 7) }}
          >
            {v}
          </span>
        ))}
      </section>
      <section aria-label="Up next" className="st-crt-next">
        <h2>UP NEXT</h2>
        {games.length === 0 && (
          <p className="st-crt-next__none">NOTHING ON THE SCHEDULE</p>
        )}
        {games.map((g) => (
          <div key={g.id} className="st-crt-next__game">
            <span style={{ color: g.live ? "#ff5a4e" : "#9a6a5e" }}>
              {g.when}
              {g.region ? ` · ${g.region.toUpperCase()}` : ""}
            </span>
            {g.sides.map((s) => (
              <span key={s.team} className="st-crt-next__side">
                <span className="st-crt-next__team">
                  {s.seed ?? ""} {s.name.toUpperCase()}
                </span>
                <span
                  className="st-crt-next__owner"
                  style={{
                    color:
                      s.owner !== null && s.owner === model.you
                        ? "#ff5a4e"
                        : "#c9a49a",
                  }}
                >
                  {owner(s.owner)}
                </span>
                <span className="st-crt-next__score">
                  {g.live ? (s.score ?? "") : ""}
                </span>
              </span>
            ))}
            <span style={{ color: g.mine ? "#ff5a4e" : "#9a6a5e" }}>
              {g.tag}
            </span>
          </div>
        ))}
      </section>
    </div>
  );
}

function CaseFile({
  model,
  who,
  byId,
  leader,
}: {
  model: StandingsModel;
  who: PlayerId;
  byId: Map<PlayerId, PlayerRow>;
  leader: PlayerId | undefined;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current?.getContext("2d");
    if (c) drawFile(c);
  }, []);
  const p = byId.get(who)!;
  const rows = model.lots
    .filter((l) => l.owner === who)
    .sort(
      (a, b) =>
        Number(b.alive) - Number(a.alive) ||
        b.points - a.points ||
        b.price - a.price,
    );
  const stamp = p.canWin
    ? p.leading || (who === leader && p.points > 0)
      ? "LEADING"
      : "ALIVE"
    : "FLATLINED";
  return (
    <div className="st-lifted st-lifted--file anim">
      <canvas ref={ref} width={170} height={190} aria-hidden="true" />
      <section aria-label={`Case file: ${p.name}`} className="st-file">
        <div className="st-file__top">
          <div>
            <span className="st-file__kicker">
              CASE FILE · {p.tied ? "T-" : ""}
              {ordinal(p.rank)}
            </span>
            <h2>{p.name.toUpperCase()}</h2>
          </div>
          <span
            className="st-file__stamp"
            style={{ color: p.canWin ? "#4d3533" : "#9a2620" }}
          >
            {stamp}
          </span>
        </div>
        <div className="st-file__figs">
          {[
            ["POINTS", p.points],
            ["CAN REACH", p.max],
            ["SPENT", `$${p.spent}`],
            ["ALIVE", `${p.alive} OF ${p.lots}`],
          ].map(([k, v]) => (
            <div key={k}>
              <span>{k}</span>
              <strong>{v}</strong>
            </div>
          ))}
        </div>
        <div className="st-file__scroll">
          <table className="st-file__table">
            <thead>
              <tr>
                <th scope="col">TEAM</th>
                <th scope="col">PAID</th>
                <th scope="col">
                  {model.scoring === "doubling" ? "PTS" : "WINS"}
                </th>
                <th scope="col">STATUS</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => (
                <FileRow key={t.lot} t={t} />
              ))}
            </tbody>
          </table>
        </div>
        <p className="st-file__note">
          {model.rate
            ? `A STEAL WON A POINT MORE THAN ITS PRICE BOUGHT; A BUST, A POINT LESS. A POINT COST $${model.rate.toFixed(2)} IN THIS GAME.`
            : "NO POINTS YET, SO NO STEALS OR BUSTS EITHER."}
        </p>
      </section>
    </div>
  );
}

function FileRow({ t }: { t: LotRow }) {
  const state = t.live ? "LIVE" : t.alive ? "ALIVE" : "OUT";
  const tag = t.value >= 1 ? "STEAL" : t.value <= -1 && !t.alive ? "BUST" : "";
  return (
    <tr style={{ color: t.alive ? "#22181a" : "#61423b" }}>
      <th
        scope="row"
        style={{ textDecoration: t.alive ? "none" : "line-through" }}
      >
        <span className="st-file__seed">{t.seed}</span> {t.name.toUpperCase()}
      </th>
      <td>${t.price}</td>
      <td>{t.points}</td>
      <td>
        <span
          style={{
            color: t.live ? "#d8392c" : t.alive ? "#22181a" : "#7a5446",
          }}
        >
          {state}
        </span>{" "}
        <span style={{ color: tag === "STEAL" ? "#9a2620" : "#4d3533" }}>
          {tag}
        </span>
      </td>
    </tr>
  );
}

const fmt = (v: number) => `${v > 0 ? "+" : "−"}${Math.abs(v).toFixed(1)}`;

function Ledger({
  model,
  byId,
}: {
  model: StandingsModel;
  byId: Map<PlayerId, PlayerRow>;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current?.getContext("2d");
    if (c) drawBook(c);
  }, []);
  const sold = model.lots.filter((l) => l.owner !== null);
  const byValue = [...sold].sort((a, b) => b.value - a.value);
  const steals = model.rate
    ? byValue.filter((l) => l.value > 0).slice(0, 3)
    : [];
  const busts = model.rate
    ? byValue
        .filter((l) => !l.alive && l.value < 0)
        .slice(-3)
        .reverse()
    : [];
  const owner = (l: LotRow) => (byId.get(l.owner!)?.name ?? "").toUpperCase();
  const unit = model.scoring === "doubling" ? "P" : "W";
  const deal = (l: LotRow) => `$${l.price} · ${l.points}${unit}`;
  const mp = Math.max(1, ...model.market.map((m) => m.paid));
  const mw = Math.max(0.01, ...model.market.map((m) => m.points));
  const many = model.players.length > 8;
  return (
    <div className="st-lifted st-lifted--book anim">
      <canvas ref={ref} width={300} height={170} aria-hidden="true" />
      <section aria-label="Steals and busts" className="st-book-left">
        <h2>STEALS</h2>
        {steals.length === 0 && <p className="st-book__none">NONE YET</p>}
        {steals.map((l) => (
          <div key={l.lot} className="st-book__row">
            <svg width="22" height="22" viewBox="0 0 11 11" aria-hidden="true">
              <path
                d="M5 0h1v2h1v2h4v1h-1v1h-1v1h1v3h-1v1h-1v-1h-1v-1h-3v1h-1v1h-1v-1h-1v-3h1v-1h-1v-1h-1v-1h4v-2h1z"
                fill="#9a2620"
              />
            </svg>
            <span className="st-book__team">
              {l.name.toUpperCase()} ({l.seed})
              <span className="st-book__owner"> · {owner(l)}</span>
            </span>
            <span className="st-book__deal">{deal(l)}</span>
            <span className="st-book__value st-book__value--steal">
              {fmt(l.value)}
            </span>
          </div>
        ))}
        <h2 className="st-book__gap">BUSTS</h2>
        {busts.length === 0 && <p className="st-book__none">NONE YET</p>}
        {busts.map((l) => (
          <div key={l.lot} className="st-book__row">
            <svg width="26" height="16" viewBox="0 0 13 8" aria-hidden="true">
              <path d="M0 1h1v-1h9l3 3v2l-3 3h-9v-1h-1z" fill="#aea38a" />
              <path d="M10 3h1v2h-1z" fill="#3b2a2b" />
              <path d="M2 2h5v1h-5zM2 5h3v1h-3z" fill="#61423b" />
            </svg>
            <span className="st-book__team st-book__team--out">
              {l.name.toUpperCase()} ({l.seed})
              <span className="st-book__owner"> · {owner(l)}</span>
            </span>
            <span className="st-book__deal">{deal(l)}</span>
            <span className="st-book__value">{fmt(l.value)}</span>
          </div>
        ))}
        <p className="st-book__note">
          {model.rate
            ? `A POINT COST $${model.rate.toFixed(2)} ON AVERAGE. VALUE IS POINTS WON MINUS WHAT THE PRICE SHOULD HAVE BOUGHT.`
            : "THE BOOK OPENS ONCE SOMEONE SCORES."}
        </p>
      </section>
      <section aria-label="The seed market" className="st-book-right">
        <h2>THE SEED MARKET</h2>
        <p className="st-book__key">
          AVERAGE PAID <span style={{ color: "#22181a" }}>▮</span> AGAINST
          AVERAGE {unit === "W" ? "WINS" : "POINTS"}{" "}
          <span style={{ color: "#9a2620" }}>▮</span>, PER SEED
        </p>
        {model.market.map((m) => (
          <div key={m.seed} className="st-market">
            <span className="st-market__seed">#{m.seed}</span>
            <span className="st-market__bars">
              <span
                style={{
                  width: `${(m.paid / mp) * 100}%`,
                  background: "#3b2a2b",
                }}
              />
              <span
                style={{
                  width: `${(m.points / mw) * 100}%`,
                  background: "#9a2620",
                }}
              />
            </span>
            <span className="st-market__text">
              {m.n
                ? `$${m.paid.toFixed(0)} · ${m.points.toFixed(1)}${unit}`
                : "UNSOLD"}
            </span>
          </div>
        ))}
        <h2 className="st-book__sub">WHEN THE MONEY WENT</h2>
        <p className="st-book__key">
          EACH MARK IS A TEAM BOUGHT, AS WIDE AS ITS PRICE, FIRST SALE TO LAST
        </p>
        {model.order.map((id) => {
          const p = byId.get(id)!;
          const ink = p.you ? "#9a2620" : "#3b2a2b";
          return (
            <div
              key={id}
              className={`st-spend${many ? " st-spend--many" : ""}`}
            >
              <span style={{ color: p.you ? "#9a2620" : "#22181a" }}>
                {p.name.toUpperCase()}
              </span>
              <span className="st-spend__strip">
                {model.lots
                  .filter((l) => l.owner === id)
                  .map((l) => (
                    <span
                      key={l.lot}
                      title={`${l.name}: $${l.price}`}
                      style={{
                        left: `${(l.sale / Math.max(1, model.sales)) * 100}%`,
                        width: `${(l.price / Math.max(1, ...model.players.map((q) => q.spent + 1))) * 30}%`,
                        height: Math.min(
                          many ? 7 : 11,
                          3 + Math.round(l.price / 4),
                        ),
                        background: ink,
                      }}
                    />
                  ))}
              </span>
            </div>
          );
        })}
      </section>
    </div>
  );
}

/** The ticker under the candles, a new line every 3 s: it re-renders alone, not the room. */
function Ticker({ lines, you }: { lines: string[]; you?: string }) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setTick((n) => n + 1), 3000);
    return () => window.clearInterval(t);
  }, []);
  const text = lines.length ? lines[tick % lines.length] : "";
  return (
    <p
      aria-hidden="true"
      className="st-ticker"
      style={{
        color: you && text.includes(you.toUpperCase()) ? "#ff5a4e" : "#b0574c",
      }}
    >
      {text}
    </p>
  );
}
