import React, { useEffect, useRef } from "react";
import { Link, Navigate, useParams } from "react-router-dom";

import { isGameCode, normalizeCode } from "./api/client";
import { rememberGame } from "./game/recent";
import { useGame } from "./game/useGame";
import GamePage from "./GamePage";
import LobbyPage from "./LobbyPage";
import StandingsPage from "./StandingsPage";
import "./css/Fonts.css";
import "./css/BloodbathPages.css";

/** `/game/:code`: one socket for the game, and the page for its phase. */
function GameRoute() {
  const { code: raw = "" } = useParams();
  const code = normalizeCode(raw);
  if (code !== raw) {
    return <Navigate to={`/game/${code}`} replace />;
  }
  if (!isGameCode(code)) {
    return <Message text="That isn't a game code." />;
  }
  return <GameScreen key={code} code={code} />;
}

function GameScreen({ code }: { code: string }) {
  const game = useGame(code);
  const { state, connection } = game;
  const seated = state?.you !== null && state?.you !== undefined;
  // Whether this page watched the countdown, so the auction opens with its intro.
  const sawStart = useRef(false);

  useEffect(() => {
    if (seated) {
      rememberGame(code);
    }
  }, [code, seated]);

  if (connection === "not_found") {
    return <Message text={`There's no game ${code}.`} />;
  }
  if (connection === "failed") {
    return (
      <Message text="The server closed the connection. Reload to try again." />
    );
  }
  if (!state) {
    return <Message text="Connecting..." plain />;
  }

  const phase = state.game.phase;
  // The countdown before the first lot plays in the lobby.
  const starting = phase.phase === "auction" && phase.lot.state === "starting";
  const page = starting ? "lobby" : phase.phase;
  if (starting) sawStart.current = true;

  const banner = (
    <>
      {connection === "reconnecting" && (
        <div className="connection-banner" role="status">
          Reconnecting...
        </div>
      )}
      {state.game.practice && page !== "lobby" && (
        <div className="practice-banner" role="note">
          Practice · {state.year} bracket · doesn't count
        </div>
      )}
    </>
  );

  switch (page) {
    case "lobby":
      return (
        <>
          {banner}
          <LobbyPage game={game} state={state} />
        </>
      );
    case "auction":
      return (
        <>
          {banner}
          <GamePage game={game} state={state} intro={sawStart.current} />
        </>
      );
    case "drafted":
      return (
        <>
          {banner}
          <StandingsPage state={state} matches={game.matches} now={game.now} />
        </>
      );
  }
}

function Message({ text, plain }: { text: string; plain?: boolean }) {
  return (
    <div className="bloodbath-page">
      <div className="bloodbath-page__inner">
        <div className="game-route__message">
          <p>{text}</p>
          {plain ? null : <Link to="/">Back to the start</Link>}
        </div>
      </div>
    </div>
  );
}

export default GameRoute;
