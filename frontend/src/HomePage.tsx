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
import { useArrowFocus } from "./arrowFocus";
import type { SeasonInfo } from "./api/protocol";
import { describeError, describeReject } from "./game/messages";
import { recentGames, rememberGame } from "./game/recent";
import { SceneCanvas } from "./home/SceneCanvas";
import { useReducedMotion, useSound, useStage } from "./home/hooks";
import { Jersey, Whistle } from "./home/icons";
import { plural, seasonStatus } from "./home/season";
import "./css/Home.css";

type Screen = "menu" | "play" | "host" | "join" | "saves" | "how";

const MENU: { id: "play" | "saves" | "how"; label: string }[] = [
  { id: "play", label: "PLAY" },
  { id: "saves", label: "CONTINUE" },
  { id: "how", label: "HOW TO PLAY" },
];

const CARDS = [
  {
    id: "host",
    verb: "HOST",
    tag: "P1",
    line: "BLOW THE WHISTLE. SHARE THE CODE.",
    Icon: Whistle,
  },
  {
    id: "join",
    verb: "JOIN",
    tag: "P2+",
    line: "GOT A CODE? SUIT UP.",
    Icon: Jersey,
  },
] as const;

const CHANNEL: Record<Screen, string> = {
  menu: "CH 01",
  play: "CH 02 PLAY",
  host: "CH 02 HOST",
  join: "CH 02 JOIN",
  saves: "CH 03 CONTINUE",
  how: "CH 04 RULES",
};

// Where BACK and Escape lead from each screen.
const PARENT: Record<Screen, Screen> = {
  menu: "menu",
  play: "menu",
  host: "play",
  join: "play",
  saves: "menu",
  how: "menu",
};

const RULES = [
  "SAME PURSE FOR EVERYONE",
  "THE HIGH BID WHEN THE CLOCK DIES TAKES THE TEAM",
  "EVERY WIN YOUR TEAMS GET IS A POINT",
];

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
  const tag = game.practice ? " · PRACTICE" : "";
  switch (game.phase.phase) {
    case "lobby":
      return {
        code,
        status: "LOBBY" + tag,
        live: false,
        detail:
          `${players.length} WAITING` +
          (s.you === game.host ? " · YOU HOST" : ""),
        progress: 0,
      };
    case "auction": {
      const sold = players.reduce((n, p) => n + p.won.length, 0);
      return {
        code,
        status: "LIVE" + tag,
        live: true,
        detail:
          `${sold} OF ${game.lots.length} SOLD` +
          (me ? ` · $${me.balance} LEFT` : ""),
        progress: sold / Math.max(1, game.lots.length),
      };
    }
    case "drafted": {
      const rank = s.standings.findIndex((p) => p.player === s.you);
      return {
        code,
        status: "FINAL" + tag,
        live: false,
        detail:
          rank < 0
            ? plural(players.length, "PLAYER")
            : `#${rank + 1} OF ${players.length} · ${plural(s.standings[rank].points, "PT")}`,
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
  const [card, setCard] = useState(0);
  const [season, setSeason] = useState<SeasonInfo | null>(null);
  const [codes] = useState(recentGames);
  const [tapes, setTapes] = useState<Record<string, Tape>>({});
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [lookup, setLookup] = useState("");
  const [codeFocus, setCodeFocus] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);

  const menuRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const cardRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const tuneTimer = useRef<number | undefined>(undefined);
  const lastScreen = useRef<Screen>("menu");
  const screenRef = useRef<HTMLDivElement>(null);
  // The menu and the Play cards steer themselves; every other screen moves focus by arrow.
  useArrowFocus(() =>
    screen === "menu" || screen === "play" ? null : screenRef.current,
  );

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

  // Arriving on the menu or the cards, keyboard focus goes to the one picked last.
  useEffect(() => {
    if (screen !== lastScreen.current) {
      if (screen === "menu") {
        menuRefs.current[sel]?.focus();
      } else if (screen === "play") {
        cardRefs.current[card]?.focus();
      }
    }
    lastScreen.current = screen;
  }, [screen, sel, card]);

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
        go(PARENT[screen]);
        return;
      }
      if (tag === "INPUT") {
        return;
      }
      const arrow = ["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"].indexOf(
        e.key,
      );
      const pick = e.key === "Enter" && tag !== "BUTTON" && tag !== "A";
      if (screen === "menu") {
        if (arrow === 0 || arrow === 1) {
          const next =
            (sel + (arrow === 0 ? 1 : MENU.length - 1)) % MENU.length;
          setSel(next);
          menuRefs.current[next]?.focus();
          e.preventDefault();
        } else if (pick) {
          go(MENU[sel].id);
          e.preventDefault();
        }
      } else if (screen === "play") {
        if (arrow >= 0) {
          const next = 1 - card;
          setCard(next);
          cardRefs.current[next]?.focus();
          e.preventDefault();
        } else if (pick) {
          go(CARDS[card].id);
          e.preventDefault();
        }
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

  const gameCode = () => checkCode(code);

  const checkCode = (raw: string) => {
    const c = normalizeCode(raw);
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

  const lookUp = (e: FormEvent) => {
    e.preventDefault();
    const c = checkCode(lookup);
    if (c) {
      void attempt(async () => {
        await api.game(c);
        open(c);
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
  const note = !season
    ? ""
    : season.field
      ? (closed ?? `${season.year} BRACKET · ${status.line}`)
      : `${status.line}. GAMES OPEN ON SELECTION SUNDAY.`;
  const shownCode = normalizeCode(code);

  const back = (
    <button
      type="button"
      className="home-btn home-btn--ghost"
      onClick={() => go(PARENT[screen])}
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

        <div ref={screenRef} className="home-screen anim">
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

              {screen === "play" && (
                <>
                  <nav aria-label="Play" className="home-cards">
                    {CARDS.map((c, i) => (
                      <button
                        key={c.id}
                        ref={(el) => {
                          cardRefs.current[i] = el;
                        }}
                        type="button"
                        className={`home-card${card === i ? " is-on" : ""}`}
                        aria-label={`${c.verb} a lobby`}
                        onMouseEnter={() => setCard(i)}
                        onFocus={() => setCard(i)}
                        onClick={() => go(c.id)}
                      >
                        <span className="home-card__tag">{c.tag}</span>
                        <c.Icon className="home-card__icon anim" />
                        <span className="home-card__verb">{c.verb}</span>
                        <span className="home-card__kicker">A LOBBY</span>
                        <span className="home-card__line">{c.line}</span>
                      </button>
                    ))}
                  </nav>
                  {season?.practice != null && (
                    <p className="home-note">
                      HOSTS CAN ALSO PRACTICE ON THE {season.practice} BRACKET.
                    </p>
                  )}
                  <div className="home-actions home-actions--foot">
                    {back}
                    <p className="home-screen__foot home-glow">{status.line}</p>
                  </div>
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
                    <p className="home-note">{note}</p>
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
                    {back}
                  </div>
                </form>
              )}

              {screen === "saves" && (
                <>
                  {codes.length === 0 ? (
                    <p className="home-note">
                      NOTHING YET. HOST OR JOIN A LOBBY AND IT SHOWS UP HERE.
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
                  {alert}
                  <form className="home-lookup" onSubmit={lookUp}>
                    <label htmlFor="home-lookup" className="home-label">
                      LOOK UP A CODE
                    </label>
                    <div className="home-actions">
                      <input
                        id="home-lookup"
                        className="home-name home-lookup__input"
                        type="text"
                        maxLength={6}
                        placeholder="K7P2QX"
                        autoComplete="off"
                        autoCapitalize="characters"
                        spellCheck={false}
                        value={lookup}
                        onChange={(e) =>
                          setLookup(e.target.value.replace(/\s/g, ""))
                        }
                      />
                      <button
                        type="submit"
                        className="home-btn"
                        disabled={busy}
                      >
                        OPEN
                      </button>
                      {back}
                    </div>
                  </form>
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
            setSel((sel + 1) % MENU.length);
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
