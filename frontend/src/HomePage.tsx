import { type FormEvent, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import "@fontsource/creepster/latin-400.css";
import "@fontsource/jersey-10/latin-400.css";
import "@fontsource/silkscreen/latin-400.css";

import {
  ApiError,
  api,
  isGameCode,
  normalizeCode,
  type Snapshot,
} from "./api/client";
import type { SeasonInfo } from "./api/protocol";
import { describeError, describeReject } from "./game/messages";
import { recentGames, rememberGame } from "./game/recent";
import { SceneCanvas } from "./home/SceneCanvas";
import { useReducedMotion, useSound, useStage } from "./home/hooks";
import { plural, seasonStatus } from "./home/season";
import "./css/Home.css";

type Screen = "menu" | "host" | "join" | "saves" | "how";

const MENU: { id: Exclude<Screen, "menu">; label: string }[] = [
  { id: "host", label: "HOST A GAME" },
  { id: "join", label: "JOIN A GAME" },
  { id: "saves", label: "CONTINUE" },
  { id: "how", label: "HOW TO PLAY" },
];

const CHANNEL: Record<Screen, string> = {
  menu: "CH 01",
  host: "CH 02 NEW GAME",
  join: "CH 03 JOIN",
  saves: "CH 04 TAPES",
  how: "CH 05 RULES",
};

const RULES = [
  "SAME PURSE FOR EVERYONE",
  "THE HIGH BID WHEN THE CLOCK DIES TAKES THE TEAM",
  "EVERY WIN YOUR TEAMS GET IS A POINT",
];

// The server's default purse (Settings::default in backend/core).
const BUDGET = 100;

type Tape = {
  code: string;
  status: string;
  live: boolean;
  detail: string;
  progress: number;
};

function describeTape(code: string, s: Snapshot): Tape {
  const game = s.game;
  const players = Object.values(game.players);
  const me = s.you === null ? null : game.players[s.you];
  const tag = game.practice ? "PRACTICE · " : "";
  switch (game.phase.phase) {
    case "lobby":
      return {
        code,
        status: "LOBBY",
        live: false,
        detail:
          tag +
          `${players.length} WAITING` +
          (s.you === game.host ? " · YOU HOST" : ""),
        progress: 0,
      };
    case "auction": {
      const sold = players.reduce((n, p) => n + p.won.length, 0);
      return {
        code,
        status: "LIVE",
        live: true,
        detail:
          tag +
          `${sold} OF ${game.lots.length} SOLD` +
          (me ? ` · $${me.balance} LEFT` : ""),
        progress: sold / Math.max(1, game.lots.length),
      };
    }
    case "drafted": {
      const rank = s.standings.findIndex((p) => p.player === s.you);
      return {
        code,
        status: "FINAL",
        live: false,
        detail:
          tag +
          (rank < 0
            ? plural(players.length, "PLAYER")
            : `#${rank + 1} OF ${players.length} · ${plural(s.standings[rank].points, "PT")}`),
        progress: 1,
      };
    }
  }
}

function lostTape(code: string, error: unknown): Tape {
  const gone = error instanceof ApiError && error.kind === "not_found";
  return {
    code,
    status: gone ? "GONE" : "?",
    live: false,
    detail: gone ? "THIS GAME IS GONE" : "NO SIGNAL",
    progress: 0,
  };
}

function Arrow({ shown }: { shown: boolean }) {
  return (
    <svg
      aria-hidden="true"
      width="9"
      height="15"
      viewBox="0 0 9 15"
      shapeRendering="crispEdges"
      style={{ visibility: shown ? "visible" : "hidden" }}
    >
      <rect x="0" y="0" width="3" height="15" fill="currentColor" />
      <rect x="3" y="3" width="3" height="9" fill="currentColor" />
      <rect x="6" y="6" width="3" height="3" fill="currentColor" />
    </svg>
  );
}

const HomePage = () => {
  const navigate = useNavigate();
  const still = useReducedMotion();
  const stage = useStage();
  const sound = useSound();

  const [screen, setScreen] = useState<Screen>("menu");
  const [tuning, setTuning] = useState(false);
  const [sel, setSel] = useState(0);
  const [season, setSeason] = useState<SeasonInfo | null>(null);
  const [codes] = useState(recentGames);
  const [tapes, setTapes] = useState<Record<string, Tape>>({});
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [codeFocus, setCodeFocus] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);

  const menuRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const tuneTimer = useRef<number | undefined>(undefined);
  const lastScreen = useRef<Screen>("menu");

  useEffect(() => {
    let live = true;
    api.season().then(
      (s) => live && setSeason(s),
      () => {},
    );
    for (const c of codes) {
      api.game(c).then(
        (s) => live && setTapes((t) => ({ ...t, [c]: describeTape(c, s) })),
        (e) => live && setTapes((t) => ({ ...t, [c]: lostTape(c, e) })),
      );
    }
    return () => {
      live = false;
    };
  }, [codes]);

  useEffect(() => () => window.clearTimeout(tuneTimer.current), []);

  // Back on the menu, keyboard focus returns to the item it left from.
  useEffect(() => {
    if (screen === "menu" && lastScreen.current !== "menu") {
      menuRefs.current[sel]?.focus();
    }
    lastScreen.current = screen;
  }, [screen, sel]);

  const go = (next: Screen) => {
    window.clearTimeout(tuneTimer.current);
    setError(null);
    setConfirm(false);
    if (still) {
      setScreen(next);
      return;
    }
    setTuning(true);
    tuneTimer.current = window.setTimeout(() => {
      setScreen(next);
      setTuning(false);
    }, 260);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (e.key === "Escape" && screen !== "menu") {
        go("menu");
        return;
      }
      if (screen !== "menu" || tag === "INPUT") {
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        const next = (sel + (e.key === "ArrowDown" ? 1 : 3)) % 4;
        setSel(next);
        menuRefs.current[next]?.focus();
        e.preventDefault();
      } else if (e.key === "Enter" && tag !== "BUTTON" && tag !== "A") {
        go(MENU[sel].id);
        e.preventDefault();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const open = (gameCode: string) => {
    rememberGame(gameCode);
    navigate(`/game/${gameCode}`);
  };

  const attempt = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(describeError(e));
      setBusy(false);
    }
  };

  const playerName = () => {
    const n = name.trim();
    if (!n) {
      setError("Enter your name first.");
    }
    return n;
  };

  const gameCode = () => {
    const c = normalizeCode(code);
    if (!isGameCode(c)) {
      setError("A game code is six letters and numbers.");
      return null;
    }
    return c;
  };

  const host = (e: FormEvent) => {
    e.preventDefault();
    const n = playerName();
    if (n) {
      void attempt(async () => open((await api.create(n)).code));
    }
  };

  const practice = (e: FormEvent) => {
    e.preventDefault();
    const n = playerName();
    if (n) {
      void attempt(async () =>
        open((await api.create(n, undefined, true)).code),
      );
    }
  };

  const join = (e: FormEvent) => {
    e.preventDefault();
    const c = gameCode();
    const n = c && playerName();
    if (c && n) {
      void attempt(async () => open((await api.join(c, n)).code));
    }
  };

  const watch = () => {
    const c = gameCode();
    if (c) {
      void attempt(async () => {
        await api.game(c);
        navigate(`/game/${c}`);
      });
    }
  };

  const status = seasonStatus(season);
  const closed =
    season && !season.open
      ? describeReject({
          reason: season.field ? "tournament_started" : "no_field",
        })
      : null;
  const shownCode = normalizeCode(code);

  const back = (
    <button
      type="button"
      className="home-btn home-btn--ghost"
      onClick={() => go("menu")}
    >
      BACK
    </button>
  );
  const alert = error && (
    <p role="alert" className="home-alert">
      {error}
    </p>
  );

  return (
    <div className="home">
      <h1 className="home-sr">Bracket Bloodbath</h1>
      <div
        className="home-stage"
        style={{
          transform: `translate(${stage.left}px, ${stage.top}px) scale(${stage.scale})`,
        }}
      >
        <SceneCanvas
          still={still}
          tuning={tuning}
          showTitle={screen === "menu"}
          channel={sel}
          sound={sound.on}
          onFlicker={sound.flicker}
        />

        <div className="home-screen anim">
          {!tuning && (
            <>
              <div className="home-screen__head">
                <span>{CHANNEL[screen]}</span>
                <span className="home-glow">{status.tag}</span>
              </div>

              {screen === "menu" && (
                <>
                  <div aria-hidden="true" className="home-screen__title" />
                  <nav aria-label="Main menu" className="home-menu">
                    {MENU.map((item, i) => (
                      <button
                        key={item.id}
                        ref={(el) => {
                          menuRefs.current[i] = el;
                        }}
                        type="button"
                        className={`home-menu__item${sel === i ? " is-on" : ""}`}
                        onMouseEnter={() => setSel(i)}
                        onFocus={() => setSel(i)}
                        onClick={() => go(item.id)}
                      >
                        <Arrow shown={sel === i} />
                        <span className="home-menu__label">{item.label}</span>
                        {item.id === "saves" && (
                          <span className="home-menu__count">
                            {codes.length}
                          </span>
                        )}
                      </button>
                    ))}
                  </nav>
                  <p className="home-screen__foot home-glow">{status.line}</p>
                </>
              )}

              {screen === "host" && (
                <form
                  className="home-form"
                  onSubmit={confirm ? practice : host}
                >
                  <label htmlFor="home-host-name" className="home-label">
                    ENTER YOUR NAME
                  </label>
                  <input
                    id="home-host-name"
                    className="home-name"
                    type="text"
                    maxLength={20}
                    placeholder="PLAYER 1"
                    autoComplete="nickname"
                    autoFocus
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                  {confirm ? (
                    <p className="home-note home-note--warn">
                      PRACTICE ON THE {season?.practice} BRACKET? IT COUNTS FOR
                      NOTHING. EVERY RESULT IS ALREADY IN.
                    </p>
                  ) : (
                    <p className="home-note">
                      {closed ??
                        `${season?.year ?? ""} BRACKET · $${BUDGET} EACH`.trim()}
                    </p>
                  )}
                  {!confirm && season?.practice != null && (
                    <button
                      type="button"
                      className="home-link"
                      onClick={() => {
                        setError(null);
                        setConfirm(true);
                      }}
                    >
                      OR PRACTICE ON THE {season.practice} BRACKET ›
                    </button>
                  )}
                  {alert}
                  <div className="home-actions">
                    {confirm ? (
                      <>
                        <button
                          type="submit"
                          className="home-btn"
                          disabled={busy}
                        >
                          YES, PRACTICE
                        </button>
                        <button
                          type="button"
                          className="home-btn home-btn--ghost"
                          onClick={() => setConfirm(false)}
                        >
                          NO
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="submit"
                          className="home-btn"
                          disabled={busy || closed !== null}
                        >
                          START THE AUCTION
                        </button>
                        {back}
                      </>
                    )}
                  </div>
                </form>
              )}

              {screen === "join" && (
                <form className="home-form" onSubmit={join}>
                  <label htmlFor="home-join-code" className="home-label">
                    GAME CODE
                  </label>
                  <div className="home-code">
                    {Array.from({ length: 6 }, (_, i) => (
                      <span
                        key={i}
                        aria-hidden="true"
                        className={`home-code__box${codeFocus && i === Math.min(5, shownCode.length) ? " is-next" : ""}`}
                      >
                        {shownCode[i] ?? ""}
                      </span>
                    ))}
                    <input
                      id="home-join-code"
                      className="home-code__input"
                      type="text"
                      maxLength={6}
                      autoComplete="off"
                      autoCapitalize="characters"
                      spellCheck={false}
                      autoFocus
                      value={code}
                      onFocus={() => setCodeFocus(true)}
                      onBlur={() => setCodeFocus(false)}
                      onChange={(e) =>
                        setCode(e.target.value.replace(/\s/g, ""))
                      }
                    />
                  </div>
                  <label htmlFor="home-join-name" className="home-label">
                    YOUR NAME
                  </label>
                  <input
                    id="home-join-name"
                    className="home-name"
                    type="text"
                    maxLength={20}
                    placeholder="PLAYER 2"
                    autoComplete="nickname"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                  {alert}
                  <div className="home-actions">
                    <button type="submit" className="home-btn" disabled={busy}>
                      JOIN
                    </button>
                    <button
                      type="button"
                      className="home-btn home-btn--ghost"
                      disabled={busy}
                      onClick={watch}
                    >
                      WATCH
                    </button>
                    {back}
                  </div>
                </form>
              )}

              {screen === "saves" && (
                <>
                  {codes.length === 0 ? (
                    <p className="home-note">
                      NO TAPES YET. HOST OR JOIN A GAME AND IT SHOWS UP HERE.
                    </p>
                  ) : (
                    <ul className="home-tapes">
                      {codes.map((c) => {
                        const tape = tapes[c];
                        const filled = Math.round((tape?.progress ?? 0) * 12);
                        return (
                          <li key={c}>
                            <button
                              type="button"
                              className="home-tape"
                              aria-label={`Back to ${c}`}
                              onClick={() => open(c)}
                            >
                              <span className="home-tape__top">
                                <span className="home-tape__code">{c}</span>
                                <span
                                  className={`home-tape__status${tape?.live ? " home-glow" : ""}`}
                                >
                                  {tape?.status ?? ""}
                                </span>
                              </span>
                              <span className="home-tape__detail">
                                {tape?.detail ?? "TUNING IN..."}
                              </span>
                              <span
                                aria-hidden="true"
                                className="home-tape__bar"
                              >
                                {Array.from({ length: 12 }, (_, i) => (
                                  <span
                                    key={i}
                                    className={i < filled ? "is-on" : ""}
                                  />
                                ))}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  <div className="home-actions">{back}</div>
                </>
              )}

              {screen === "how" && (
                <>
                  <ol className="home-rules">
                    {RULES.map((rule, i) => (
                      <li key={rule}>
                        <span className="home-rules__n">{i + 1}</span>
                        <span>{rule}</span>
                      </li>
                    ))}
                  </ol>
                  <div className="home-actions">{back}</div>
                </>
              )}
            </>
          )}
        </div>

        <div aria-hidden="true" className="home-glass">
          <div className="home-glass__lines" />
          <div className="home-glass__roll anim" />
          <div className="home-glass__glare" />
          <div className="home-glass__tint" />
        </div>

        <button
          type="button"
          className="home-knob"
          style={{ top: 255 }}
          aria-label="Next menu item"
          onClick={() => {
            setSel((sel + 1) % 4);
            if (screen !== "menu") {
              go("menu");
            }
          }}
        />
        <span className="home-knob__label" style={{ top: 330 }}>
          CH
        </span>
        <button
          type="button"
          className="home-knob"
          style={{ top: 369 }}
          data-sound-knob
          aria-label={
            sound.on ? "Turn the soundtrack off" : "Turn the soundtrack on"
          }
          aria-pressed={sound.on}
          onClick={sound.toggle}
        />
        <span className="home-knob__label" style={{ top: 444 }}>
          {sound.on ? "VOL" : "MUTE"}
        </span>

        <button type="button" className="home-deck" onClick={() => go("saves")}>
          SAVED GAMES · {codes.length}
        </button>
        <span aria-hidden="true" className="home-live">
          LIVE
        </span>
      </div>
      <p className="home-disclaimer">NOT AFFILIATED WITH THE NCAA</p>
    </div>
  );
};

export default HomePage;
