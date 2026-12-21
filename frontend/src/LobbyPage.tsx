import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import "@fontsource/creepster/latin-400.css";
import "@fontsource/jersey-10/latin-400.css";
import "@fontsource/silkscreen/latin-400.css";

import { api } from "./api/client";
import { useArrowFocus } from "./arrowFocus";
import type { ClientCommand, Game, Settings } from "./api/protocol";
import { describeError, describeOutcome } from "./game/messages";
import { forgetGame, rememberGame } from "./game/recent";
import type { GameState, UseGame } from "./game/useGame";
import { STAGE_W, useReducedMotion, useStage } from "./home/hooks";
import { plural } from "./home/season";
import { LobbyCanvas } from "./lobby/LobbyCanvas";
import { COUNT_FROM, drawRulesSheet } from "./lobby/scene";
import { MAX_PLACES, placeAt, seatBox, seatPlayers } from "./lobby/seats";
import "./css/Lobby.css";

// How long a candle smokes before the kick goes to the server.
const SNUFF_MS = 900;
const STILL_MS = 300;
const DAY = 86_400_000;

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

type Rule = {
  label: string;
  value: string;
  what: string;
  down: Settings | null;
  up: Settings | null;
};

type Clock = "budget" | "bid_clock_ms" | "open_clock_ms" | "between_lots_ms";

function stepped(
  s: Settings,
  key: Clock,
  by: number,
  lo: number,
  hi: number,
): [Settings | null, Settings | null] {
  const at = (v: number) =>
    v >= lo && v <= hi && v !== s[key] ? { ...s, [key]: v } : null;
  return [at(Math.max(lo, s[key] - by)), at(Math.min(hi, s[key] + by))];
}

/** The rules on the clipboard, each with the settings one step down and up (null at the ends). */
export function rulesFor(s: Settings): Rule[] {
  const secs = (ms: number) => `${Math.round(ms / 1000)}S`;
  const rule = (
    label: string,
    value: string,
    what: string,
    [down, up]: [Settings | null, Settings | null],
  ): Rule => ({ label, value, what, down, up });
  return [
    rule("PURSE", `$${s.budget}`, "purse", stepped(s, "budget", 25, 25, 1000)),
    rule(
      "BID CLOCK",
      secs(s.bid_clock_ms),
      "bid clock",
      stepped(s, "bid_clock_ms", 1000, 3000, 30_000),
    ),
    rule(
      "WAIT FOR A FIRST BID",
      secs(s.open_clock_ms),
      "wait for a first bid",
      stepped(s, "open_clock_ms", 5000, 5000, 60_000),
    ),
    rule(
      "BETWEEN TEAMS",
      secs(s.between_lots_ms),
      "pause between teams",
      stepped(s, "between_lots_ms", 1000, 0, 30_000),
    ),
    rule(
      "SCORING",
      s.scoring === "per_win" ? "PER WIN" : "DOUBLING",
      "scoring",
      [
        s.scoring === "doubling" ? { ...s, scoring: "per_win" } : null,
        s.scoring === "per_win" ? { ...s, scoring: "doubling" } : null,
      ],
    ),
  ];
}

function seasonLine(game: Game, year: number, now: number): string {
  if (game.practice) {
    return `PRACTICE · ${year} BRACKET · DOESN'T COUNT`;
  }
  const left = game.cutoff - now;
  const when =
    left >= DAY
      ? `TIP-OFF IN ${plural(Math.floor(left / DAY), "DAY")}`
      : left > 0
        ? `TIP-OFF IN ${plural(Math.max(1, Math.floor(left / 3_600_000)), "HOUR")}`
        : "TIPPED OFF";
  return `${year} BRACKET · ${when}`;
}

interface LobbyPageProps {
  game: UseGame;
  state: GameState;
  /** Where BACK goes. */
  back?: string;
}

/** The lobby: a circle of candles, one per player, around the game code. */
function LobbyPage({ game, state, back = "/" }: LobbyPageProps) {
  const navigate = useNavigate();
  const still = useReducedMotion();
  const stage = useStage(STAGE_W);
  const { code, you, year } = state;
  const { host, players, settings } = state.game;
  const places = Math.max(2, Math.min(MAX_PLACES, settings.max_players));
  const idKey = Object.keys(players).join();
  const ids = useMemo(
    () => (idKey ? idKey.split(",").map(Number) : []),
    [idKey],
  );
  const seats = useMemo(
    () => seatPlayers(ids, host, places),
    [ids, host, places],
  );
  const isHost = you !== null && you === host;
  const hostName = players[host]?.name ?? "the host";

  // The host has started: the circle counts down to the first lot, on this page's own clock.
  const phase = state.game.phase;
  const opensAt =
    phase.phase === "auction" && phase.lot.state === "starting"
      ? phase.lot.deadline
      : null;
  const clock = useRef(game.now);
  clock.current = game.now;
  const [countdown, setCountdown] = useState<{
    from: number;
    to: number;
  } | null>(null);
  const [left, setLeft] = useState(0);
  useEffect(() => {
    const from = Date.now();
    setCountdown(
      opensAt === null
        ? null
        : { from, to: from + (opensAt - clock.current()) },
    );
  }, [opensAt]);
  useEffect(() => {
    if (countdown === null) return;
    const step = () => setLeft(Math.ceil((countdown.to - Date.now()) / 1000));
    step();
    const t = window.setInterval(step, 100);
    return () => window.clearInterval(t);
  }, [countdown]);
  const counting = countdown !== null;

  const [snuffing, setSnuffing] = useState<number[]>([]);
  const [strikes, setStrikes] = useState(0);
  const [striking, setStriking] = useState(false);
  const [hot, setHot] = useState<"clip" | "match" | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [message, setMessage] = useState("");
  const [joinName, setJoinName] = useState("");
  const [busy, setBusy] = useState(false);
  const copyTimer = useRef<number | undefined>(undefined);
  const stageRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  useArrowFocus(() => (rulesOpen ? sheetRef.current : stageRef.current));

  // Once the server has them gone, they're no longer being snuffed.
  useEffect(() => {
    setSnuffing((s) => s.filter((id) => ids.includes(id)));
  }, [ids]);
  useEffect(() => () => window.clearTimeout(copyTimer.current), []);
  useEffect(() => {
    if (!rulesOpen) return;
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") setRulesOpen(false);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [rulesOpen]);

  const canSnuff = (id: number) =>
    !counting && (isHost ? id !== host : you !== null && id === you);
  const present = ids.filter((id) => !snuffing.includes(id) && seats.has(id));
  const lit = present.map((id) => ({
    place: seats.get(id)!,
    host: id === host,
  }));
  const gutter =
    hover !== null && canSnuff(hover) ? (seats.get(hover) ?? null) : null;

  const run = async (command: ClientCommand) => {
    setBusy(true);
    setMessage(describeOutcome(await game.send(command)) ?? "");
    setBusy(false);
  };

  // The candle goes out first; then the server hears about it.
  const snuff = async (id: number) => {
    if (snuffing.includes(id)) return;
    setMessage("");
    setHover(null);
    setSnuffing((s) => [...s, id]);
    await wait(still ? STILL_MS : SNUFF_MS);
    const leaving = id === you;
    const why = describeOutcome(
      await game.send(leaving ? { cmd: "leave" } : { cmd: "kick", player: id }),
    );
    if (why) {
      setSnuffing((s) => s.filter((x) => x !== id));
      setMessage(why);
    } else if (leaving) {
      forgetGame(code);
      navigate("/");
    }
  };

  // The match strikes as the start goes out; the candles flare when it lands.
  const strike = async () => {
    if (striking) return;
    setMessage("");
    setStriking(true);
    setStrikes((n) => n + 1);
    const why = describeOutcome(await game.send({ cmd: "start" }));
    if (why) {
      setMessage(why);
      setStriking(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(
        `${window.location.origin}/game/${code}`,
      );
      setCopied(true);
      window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setMessage(`Couldn't copy the link. The code is ${code}.`);
    }
  };

  const join = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await api.join(code, joinName);
      rememberGame(code);
      setMessage("");
      game.reconnect();
    } catch (error) {
      setMessage(describeError(error));
    } finally {
      setBusy(false);
    }
  };

  const rules = rulesFor(settings);
  const summary = `$${settings.budget} · ${Math.round(settings.bid_clock_ms / 1000)}S · ${
    settings.scoring === "per_win" ? "PER WIN" : "DOUBLING"
  }`;
  const status = `${present.length} OF ${places} CANDLES LIT. ${
    counting
      ? "THE AUCTION BEGINS."
      : isHost
        ? "TIP OFF WHEN EVERYONE IS HERE."
        : you === null
          ? "TAKE A SEAT TO PLAY."
          : `WAITING FOR ${hostName.toUpperCase()} TO TIP OFF.`
  }`;
  const tooFew = present.length < 2;
  const hint = counting
    ? "THE MATCH IS STRUCK"
    : !isHost
      ? `ONLY ${hostName.toUpperCase()} CAN STRIKE THE MATCH`
      : tooFew
        ? "A CIRCLE NEEDS TWO"
        : "STRIKE THE MATCH";

  return (
    <div className={`lobby${counting ? " is-counting" : ""}`}>
      <div
        ref={stageRef}
        className="lobby-stage"
        style={{
          transform: `translate(${stage.left}px, ${stage.top}px) scale(${stage.scale})`,
        }}
      >
        <LobbyCanvas
          still={still}
          places={places}
          lit={lit}
          hot={hot}
          gutter={gutter}
          strikes={strikes}
          countdown={countdown}
        />

        <header className="lobby-head">
          <p className="lobby-head__channel">CH 02 · LOBBY · {code}</p>
          <h1 className="lobby-title anim">The Circle</h1>
          <p className="lobby-head__status">{status}</p>
        </header>
        {you !== null && !isHost ? (
          <button
            type="button"
            className="lobby-btn lobby-back"
            onClick={() => snuff(you)}
            disabled={counting || snuffing.includes(you)}
          >
            <span className="lobby-back__arrow">‹</span> LEAVE THE CIRCLE
          </button>
        ) : (
          <Link className="lobby-btn lobby-back" to={back}>
            <span className="lobby-back__arrow">‹</span> BACK
          </Link>
        )}

        <p
          className={`lobby-season${state.game.practice ? " lobby-season--practice" : ""}`}
        >
          {seasonLine(state.game, year, game.now())}
        </p>
        {message ? (
          <p className="lobby-alert" role="alert">
            {message}
          </p>
        ) : null}

        <ul className="lobby-seats" aria-label="The circle">
          {present.map((id) => {
            const box = seatBox(placeAt(seats.get(id)!, places), id === host);
            const tag =
              id === host
                ? id === you
                  ? "HOST · YOU"
                  : "HOST"
                : id === you
                  ? "YOU"
                  : "";
            const leaving = id === you;
            return (
              <li
                key={id}
                className="lobby-seat"
                style={{
                  left: box.left,
                  top: box.top,
                  width: box.width,
                  height: box.height,
                }}
                onMouseEnter={() => setHover(id)}
                onMouseLeave={() => setHover((h) => (h === id ? null : h))}
                onFocus={() => setHover(id)}
                onBlur={() => setHover((h) => (h === id ? null : h))}
              >
                <div
                  className="lobby-seat__label"
                  style={{ left: box.labelLeft, top: box.labelTop }}
                >
                  <span
                    className={`lobby-seat__name${id === host ? " is-host" : ""}`}
                  >
                    {players[id].name}
                  </span>
                  {tag ? (
                    <span
                      className={`lobby-seat__tag${id === host ? " is-host" : ""}`}
                    >
                      {tag}
                    </span>
                  ) : null}
                  {canSnuff(id) ? (
                    <button
                      type="button"
                      className="lobby-btn lobby-seat__snuff"
                      aria-label={
                        leaving
                          ? "Leave the circle"
                          : `Kick ${players[id].name}`
                      }
                      onClick={() => snuff(id)}
                    >
                      {leaving ? "LEAVE" : "KICK"}
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>

        {counting ? (
          <div className="lobby-code lobby-count" role="status">
            {left <= COUNT_FROM ? (
              <>
                <p className="lobby-code__say">THE AUCTION BEGINS IN</p>
                <p key={Math.max(1, left)} className="lobby-count__value">
                  {Math.max(1, left)}
                </p>
              </>
            ) : null}
          </div>
        ) : (
          <div className="lobby-code">
            <p className="lobby-code__say">SAY THE CODE</p>
            <p className="lobby-code__value">{code}</p>
            <button
              type="button"
              className="lobby-btn lobby-code__copy"
              onClick={copy}
            >
              {copied ? "INVITE LINK COPIED" : "COPY INVITE LINK"}
            </button>
            {you === null ? (
              <form className="lobby-join" onSubmit={join}>
                <label htmlFor="lobby-name" className="lobby-join__label">
                  YOUR NAME
                </label>
                <input
                  id="lobby-name"
                  className="lobby-join__input"
                  maxLength={12}
                  autoComplete="nickname"
                  value={joinName}
                  onChange={(e) => setJoinName(e.currentTarget.value)}
                />
                <button
                  type="submit"
                  className="lobby-btn lobby-join__go"
                  disabled={busy || !joinName.trim()}
                >
                  TAKE A SEAT
                </button>
              </form>
            ) : null}
          </div>
        )}

        <button
          type="button"
          className="lobby-btn lobby-clip"
          aria-label="Pick up the rules"
          onClick={() => setRulesOpen(true)}
          onMouseEnter={() => setHot("clip")}
          onMouseLeave={() => setHot(null)}
          onFocus={() => setHot("clip")}
          onBlur={() => setHot(null)}
        >
          <span className={`lobby-label${hot === "clip" ? " is-hot" : ""}`}>
            RULES
          </span>
          <span className="lobby-label__sub">{summary}</span>
        </button>

        <div className="lobby-start">
          <span className={`lobby-label${hot === "match" ? " is-hot" : ""}`}>
            START
          </span>
          <span
            className={`lobby-label__sub${isHost && tooFew ? " is-warn" : ""}`}
          >
            {hint}
          </span>
        </div>
        {isHost ? (
          <button
            type="button"
            className="lobby-btn lobby-match"
            aria-label="Strike the match to start"
            onClick={strike}
            onMouseEnter={() => setHot("match")}
            onMouseLeave={() => setHot(null)}
            onFocus={() => setHot("match")}
            onBlur={() => setHot(null)}
            disabled={tooFew || striking || counting}
          />
        ) : null}

        {rulesOpen ? (
          <div
            ref={sheetRef}
            className="lobby-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Rules"
          >
            <button
              type="button"
              className="lobby-sheet__backdrop"
              aria-label="Put the clipboard down"
              tabIndex={-1}
              onClick={() => setRulesOpen(false)}
            />
            <div className="lobby-sheet__board anim">
              <canvas
                ref={(el) => {
                  const c = el?.getContext("2d");
                  if (c) drawRulesSheet(c);
                }}
                width={150}
                height={190}
                aria-hidden="true"
                className="lobby-sheet__art"
              />
              <section className="lobby-sheet__page">
                <h2 className="lobby-sheet__title">RULES</h2>
                <p className="lobby-sheet__by">
                  {isHost
                    ? "AGREE THESE BEFORE TIP-OFF"
                    : `SET BY ${hostName.toUpperCase()} BEFORE TIP-OFF`}
                </p>
                {rules.map((r) => (
                  <div key={r.label} className="lobby-rule">
                    <span className="lobby-rule__label">{r.label}</span>
                    <span className="lobby-rule__value">{r.value}</span>
                    {isHost ? (
                      <>
                        <button
                          type="button"
                          className="lobby-btn lobby-rule__step"
                          aria-label={`Less ${r.what}`}
                          disabled={busy || !r.down}
                          onClick={() =>
                            r.down &&
                            run({ cmd: "configure", settings: r.down })
                          }
                        >
                          −
                        </button>
                        <button
                          type="button"
                          className="lobby-btn lobby-rule__step"
                          aria-label={`More ${r.what}`}
                          disabled={busy || !r.up}
                          onClick={() =>
                            r.up && run({ cmd: "configure", settings: r.up })
                          }
                        >
                          +
                        </button>
                      </>
                    ) : null}
                  </div>
                ))}
              </section>
            </div>
            <button
              type="button"
              className="lobby-btn lobby-sheet__down"
              autoFocus
              onClick={() => setRulesOpen(false)}
            >
              PUT IT DOWN
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export default LobbyPage;
