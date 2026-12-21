import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Game } from "../api/protocol";
import { awards } from "./awards";
import { FinaleScene, H, SWEEP_MS, W } from "./finale";
import type { AuctionStats } from "./stats";

const FRAME_MS = 83;
// From the lights going out: the text box, then the smash to GAME OVER, then one award at a time.
const SAY_AT = 1100,
  TYPE_MS = 55,
  OVER_AT = 4300,
  AWARDS_AT = 900,
  AWARD_MS = 300;
const LINE = "THE AUCTIONEER IS COMING...";

type Stage = "sweep" | "dark" | "over";

/** The end of the auction: the sweep, lights out, the auctioneer, GAME OVER and the awards. */
export function Finale({
  stats,
  game,
  still,
  onDone,
}: {
  stats: AuctionStats;
  game: Game;
  still: boolean;
  onDone: () => void;
}) {
  const [stage, setStage] = useState<Stage>(still ? "over" : "sweep");
  const [t, setT] = useState(still ? Infinity : 0);
  const list = awards(stats, game);
  const canvas = useRef<HTMLCanvasElement>(null);
  const out = useRef(0);

  // The clock: the sweep, then time since the lights went out.
  useEffect(() => {
    if (still) return;
    const go = window.setTimeout(() => {
      out.current = performance.now();
      setStage("dark");
    }, SWEEP_MS);
    return () => window.clearTimeout(go);
  }, [still]);
  useEffect(() => {
    if (stage === "sweep" || t === Infinity) return;
    const id = window.setTimeout(() => {
      const now = performance.now() - out.current;
      // Once every award is in, the clock stops.
      setT(
        now > OVER_AT + AWARDS_AT + (list.length + 1) * AWARD_MS
          ? Infinity
          : now,
      );
      if (stage === "dark" && now >= OVER_AT) setStage("over");
    }, 50);
    return () => window.clearTimeout(id);
  }, [stage, t, list.length]);

  // The pixel dark: static, then the auctioneer creeping in; his eyes flare at GAME OVER.
  useLayoutEffect(() => {
    if (stage === "sweep") return;
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    const scene = new FinaleScene(ctx);
    let f = 0,
      timer: number | undefined;
    const tick = () => {
      f++;
      const now = still ? Infinity : performance.now() - out.current;
      scene.draw(now, f, still, now >= OVER_AT && now < OVER_AT + 900);
      if (!still) timer = window.setTimeout(tick, FRAME_MS);
    };
    tick();
    return () => window.clearTimeout(timer);
  }, [stage === "sweep", still]);

  // A click or Escape skips to everything shown.
  const skip = () => {
    out.current = performance.now() - OVER_AT - list.length * AWARD_MS - 2000;
    setStage("over");
    setT(Infinity);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && t !== Infinity) skip();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const typed =
    t === Infinity
      ? LINE
      : LINE.slice(0, Math.max(0, Math.floor((t - SAY_AT) / TYPE_MS)));
  const sinceOver = t === Infinity ? Infinity : t - OVER_AT;
  const shown =
    sinceOver === Infinity
      ? list.length
      : Math.max(0, Math.floor((sinceOver - AWARDS_AT) / AWARD_MS) + 1);

  // On the page itself, over everything, the How to play guide included.
  return createPortal(
    <div
      className={`bd-finale is-${stage}`}
      onClick={stage !== "sweep" && t !== Infinity ? skip : undefined}
    >
      {stage === "sweep" ? (
        <button type="button" className="bd-finale__skip" onClick={skip}>
          SKIP ▸
        </button>
      ) : (
        <>
          <canvas
            ref={canvas}
            width={W}
            height={H}
            className="bd-finale__canvas"
            aria-hidden="true"
          />
        </>
      )}
      {stage === "dark" && typed ? (
        <p className="bd-finale__say" role="status">
          {typed}
          {typed === LINE ? <span aria-hidden="true">▼</span> : null}
        </p>
      ) : null}
      {stage === "over" ? (
        <section className="bd-finale__over" aria-label="Game over">
          <h2 className="bd-finale__gameover">GAME OVER</h2>
          <p className="bd-finale__title">THAT&apos;S THE DRAFT</p>
          <ul className="bd-recap__awards">
            {list.map((a, i) => (
              <li
                key={a.label}
                className={`bd-recap__award${i < shown ? " is-in" : ""}`}
              >
                <span className="bd-recap__label">{a.label}</span>
                <span className="bd-recap__who">{a.who}</span>
                <span className="bd-recap__what">{a.what}</span>
                {a.note ? (
                  <span className="bd-recap__note">{a.note}</span>
                ) : null}
              </li>
            ))}
          </ul>
          <div
            className={`bd-recap__seeds${shown >= list.length ? " is-in" : ""}`}
          >
            <span className="bd-recap__label">AVERAGE PRICE BY SEED</span>
            <ol>
              {stats.seeds.map((s) => (
                <li key={s.seed}>
                  <span>#{s.seed}</span>
                  <b>{s.n ? `$${Math.round(s.avg)}` : "–"}</b>
                </li>
              ))}
            </ol>
          </div>
          <div
            className={`bd-recap__actions${shown >= list.length ? " is-in" : ""}`}
          >
            <button
              type="button"
              className="bd-recap__go bd-glint"
              onClick={onDone}
            >
              TO THE STANDINGS →
            </button>
          </div>
        </section>
      ) : null}
    </div>,
    document.body,
  );
}
