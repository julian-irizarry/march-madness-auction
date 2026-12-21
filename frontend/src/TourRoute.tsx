import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Link,
  Navigate,
  useLocation,
  useNavigate,
  useParams,
} from "react-router-dom";

import type { ClientCommand } from "./api/protocol";
import type { UseGame } from "./game/useGame";
import GamePage from "./GamePage";
import LobbyPage from "./LobbyPage";
import StandingsPage from "./StandingsPage";
import { answer, SAMPLES, type StepId, step } from "./tour/samples";
import "./css/Fonts.css";
import "./css/BloodbathPages.css";

const STEPS: { id: StepId; title: string; tip: string }[] = [
  {
    id: "lobby",
    title: "THE LOBBY",
    tip: "You host. Pick up the clipboard for the rules, snuff a candle to kick someone, strike the match to start.",
  },
  {
    id: "auction",
    title: "THE AUCTION",
    tip: "The clock is stopped mid-lot. Bid on the team on the block: the high bid when the clock dies takes it.",
  },
  {
    id: "standings",
    title: "THE STANDINGS",
    tip: "The Sweet 16's first night. Look closer at the wall, open a candle's case file, pull the chain for the plain view.",
  },
];

// The server's START_COUNTDOWN_MS: the circle counts down before the auction.
const COUNTDOWN_MS = 5_000;

/** Where the tour's BACK and EXIT lead: How to play on the home screen. */
export const TOUR_HOME = "/#how";

/** `/how/:step`: one screen of a sample game, played out in the browser. */
function TourRoute() {
  const { step: raw = "" } = useParams();
  const at = STEPS.findIndex((s) => s.id === raw);
  if (at < 0) {
    return <Navigate to="/how/lobby" replace />;
  }
  return <TourStep key={raw} at={at} />;
}

function TourStep({ at }: { at: number }) {
  const navigate = useNavigate();
  const intro = Boolean(
    (useLocation().state as { intro?: boolean } | null)?.intro,
  );
  const id = STEPS[at].id;
  const [sample] = useState(SAMPLES[id]);
  const [state, setState] = useState(sample.state);
  const live = useRef(state);
  live.current = state;
  const leave = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(leave.current), []);

  const matches = useMemo(
    () => new Map(sample.matches.map((m) => [m.id, m])),
    [sample],
  );
  const now = useCallback(() => sample.now, [sample]);
  const send = useCallback(
    async (command: ClientCommand) => {
      const r = answer(live.current, sample.now, command);
      if (r.event) {
        const event = r.event;
        setState((s) => step(s, event));
      }
      if (r.start) {
        setState((s) =>
          step(s, {
            event: "auction_started",
            order: s.game.lots.map((l) => l.id),
            opens: sample.now + COUNTDOWN_MS,
          }),
        );
        leave.current = window.setTimeout(
          () => navigate("/how/auction", { state: { intro: true } }),
          COUNTDOWN_MS,
        );
      }
      return r.outcome;
    },
    [sample, navigate],
  );
  const game: UseGame = useMemo(
    () => ({
      connection: "live",
      state,
      matches,
      send,
      now,
      reconnect: () => {},
    }),
    [state, matches, send, now],
  );

  return (
    <>
      {id === "lobby" && (
        <LobbyPage game={game} state={state} back={TOUR_HOME} />
      )}
      {id === "auction" && <GamePage game={game} state={state} intro={intro} />}
      {id === "standings" && (
        <StandingsPage
          state={state}
          matches={matches}
          now={now}
          back={TOUR_HOME}
        />
      )}
      <TourBar at={at} />
    </>
  );
}

function TourBar({ at }: { at: number }) {
  const { id, title, tip } = STEPS[at];
  const prev = STEPS[at - 1];
  const next = STEPS[at + 1];
  const [open, setOpen] = useState(true);

  return (
    <aside className={`tour-bar tour-bar--${id}`} aria-label="Sample game">
      {open && (
        <div id="tour-panel" className="tour-bar__panel">
          <p className="tour-bar__where">{title}</p>
          <p className="tour-bar__tip">{tip}</p>
          <nav className="tour-bar__nav" aria-label="Tour">
            {prev && (
              <Link className="tour-bar__btn" to={`/how/${prev.id}`}>
                ‹ {prev.title.replace("THE ", "")}
              </Link>
            )}
            {next && (
              <Link className="tour-bar__btn" to={`/how/${next.id}`}>
                {next.title.replace("THE ", "")} ›
              </Link>
            )}
            <Link className="tour-bar__btn tour-bar__btn--ghost" to={TOUR_HOME}>
              EXIT
            </Link>
          </nav>
        </div>
      )}
      <button
        type="button"
        className="tour-bar__chip"
        aria-expanded={open}
        aria-controls="tour-panel"
        onClick={() => setOpen(!open)}
      >
        SAMPLE GAME · {at + 1} OF {STEPS.length}
        <span aria-hidden="true">{open ? " ▾" : " ▴"}</span>
      </button>
    </aside>
  );
}

export { STEPS };
export default TourRoute;
