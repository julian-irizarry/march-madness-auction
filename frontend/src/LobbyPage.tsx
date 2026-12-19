import React, { useState } from "react";

import { api } from "./api/client";
import type { ClientCommand } from "./api/protocol";
import { describeError, describeOutcome } from "./game/messages";
import { rememberGame } from "./game/recent";
import type { GameState, UseGame } from "./game/useGame";
import imageSrc from "./images/march_madness_logo_auction.png";
import CrownIcon from "./icons/crown.svg?react";
import UserIcon from "./icons/user.svg?react";
import "./css/Fonts.css";
import "./css/Bracket.css";
import "./css/BloodbathPages.css";

const ROSTER_ICON_COLORS = [
  "#ff6b4a",
  "#49a7ff",
  "#ffd46f",
  "#69dd8f",
  "#ff8a57",
  "#7cc6ff",
];

interface LobbyPageProps {
  game: UseGame;
  state: GameState;
}

function LobbyPage({ game, state }: LobbyPageProps) {
  const gameId = state.code;
  const host = state.game.host;
  const you = state.you;
  const isCreator = you !== null && you === host;
  const playerName = you !== null ? (state.game.players[you]?.name ?? "") : "";
  const players = Object.entries(state.game.players)
    .map(([id, p]) => ({ id: Number(id), name: p.name }))
    .sort((a, b) => a.id - b.id);
  const [message, setMessage] = useState("");
  const [joinName, setJoinName] = useState("");
  const [busy, setBusy] = useState(false);

  const run = async (command: ClientCommand) => {
    setBusy(true);
    setMessage(describeOutcome(await game.send(command)) ?? "");
    setBusy(false);
  };

  const handleStartGameClick = () => run({ cmd: "start" });

  const handleJoin = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await api.join(gameId, joinName);
      rememberGame(gameId);
      setMessage("");
      game.reconnect();
    } catch (error) {
      setMessage(describeError(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bloodbath-page bloodbath-page--lobby">
      <div className="bloodbath-page__inner">
        <div className="bloodbath-simple-lobby">
          <div className="bloodbath-simple-lobby__brand">
            <div className="graveyard-bracket__brand">
              <div className="graveyard-bracket__brand-main">Game</div>
              <div className="graveyard-bracket__brand-accent">Lobby</div>
            </div>
          </div>

          <div className="bloodbath-panel bloodbath-simple-lobby__stage">
            <div className="bloodbath-panel__inner">
              <div className="bloodbath-simple-lobby__grid">
                <section className="bloodbath-simple-lobby__column bloodbath-simple-lobby__column--players">
                  <div className="bloodbath-simple-lobby__welcome">
                    <h1 className="bloodbath-simple-lobby__title">
                      {playerName ? `Welcome ${playerName}!` : "Welcome!"}
                    </h1>
                    <p className="bloodbath-simple-lobby__subtitle">
                      {you === null
                        ? "You're watching. Join to bid."
                        : isCreator
                          ? "You are the game creator."
                          : "You are a participant."}
                    </p>
                  </div>

                  <div className="bloodbath-simple-lobby__player-list">
                    {players.length > 0 ? (
                      players.map((participant, index) => {
                        const isHost = participant.id === host;
                        const iconColor =
                          ROSTER_ICON_COLORS[index % ROSTER_ICON_COLORS.length];

                        return (
                          <div
                            className="bloodbath-simple-lobby__player-card"
                            key={participant.id}
                          >
                            <div className="bloodbath-simple-lobby__player-main">
                              <span
                                className="bloodbath-simple-lobby__player-icon"
                                aria-hidden="true"
                              >
                                {isHost ? (
                                  <CrownIcon
                                    fill="#ffd989"
                                    width="20px"
                                    height="20px"
                                  />
                                ) : (
                                  <UserIcon
                                    fill={iconColor}
                                    width="16px"
                                    height="16px"
                                  />
                                )}
                              </span>
                              <span className="bloodbath-simple-lobby__player-name">
                                {participant.name}
                              </span>
                            </div>

                            {isHost ? (
                              <span className="bloodbath-simple-lobby__player-badge">
                                Host
                              </span>
                            ) : isCreator ? (
                              <button
                                type="button"
                                className="bloodbath-simple-lobby__player-badge bloodbath-simple-lobby__kick"
                                onClick={() =>
                                  run({ cmd: "kick", player: participant.id })
                                }
                                disabled={busy}
                              >
                                Kick
                              </button>
                            ) : null}
                          </div>
                        );
                      })
                    ) : (
                      <div className="bloodbath-simple-lobby__empty">
                        No players
                      </div>
                    )}
                  </div>
                </section>

                <section className="bloodbath-simple-lobby__column bloodbath-simple-lobby__column--room">
                  <div className="bloodbath-home__logo-shell bloodbath-home__logo-shell--simple">
                    <img
                      src={imageSrc}
                      alt="March Madness Auction logo"
                      className="bloodbath-home__logo"
                    />
                  </div>

                  <div className="bloodbath-simple-lobby__room-code">
                    <span className="bloodbath-simple-lobby__room-label">
                      Your Room Code
                    </span>
                    <strong className="bloodbath-simple-lobby__room-value">
                      {gameId || "------"}
                    </strong>
                  </div>

                  <div className="bloodbath-simple-lobby__action">
                    {isCreator ? (
                      <button
                        type="button"
                        className="bloodbath-button bloodbath-button--primary bloodbath-button--large"
                        onClick={handleStartGameClick}
                        disabled={busy}
                      >
                        Start Game
                      </button>
                    ) : you === null ? (
                      <form
                        className="bloodbath-simple-lobby__join"
                        onSubmit={handleJoin}
                      >
                        <label className="bloodbath-field">
                          <span className="bloodbath-field__label">
                            Your Name
                          </span>
                          <input
                            className="bloodbath-field__input"
                            type="text"
                            maxLength={20}
                            value={joinName}
                            onChange={(event) =>
                              setJoinName(event.currentTarget.value)
                            }
                          />
                        </label>
                        <button
                          type="submit"
                          className="bloodbath-button bloodbath-button--primary"
                          disabled={busy || !joinName.trim()}
                        >
                          Join Game
                        </button>
                      </form>
                    ) : (
                      <div className="bloodbath-simple-lobby__waiting">
                        Waiting for the host to start the game...
                      </div>
                    )}
                    {message ? (
                      <div className="bloodbath-dialog__error" role="alert">
                        {message}
                      </div>
                    ) : null}
                  </div>
                </section>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default LobbyPage;
