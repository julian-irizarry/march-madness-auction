import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { api, isGameCode, normalizeCode } from "./api/client";
import { describeError } from "./game/messages";
import { recentGames, rememberGame } from "./game/recent";
import imageSrc from "./images/march_madness_logo_auction.png";
import "./css/Fonts.css";
import "./css/Bracket.css";
import "./css/BloodbathPages.css";

const DIALOG_MODE = {
  CREATE: "CREATE",
  JOIN: "JOIN",
  VIEW: "VIEW",
} as const;

type DialogMode = (typeof DIALOG_MODE)[keyof typeof DIALOG_MODE];

const DIALOG_DETAILS: Record<
  DialogMode,
  {
    title: string;
    submitLabel: string;
    showPlayerField: boolean;
    showGameIdField: boolean;
  }
> = {
  CREATE: {
    title: "Create Game",
    submitLabel: "Create",
    showPlayerField: true,
    showGameIdField: false,
  },
  JOIN: {
    title: "Join Game",
    submitLabel: "Join",
    showPlayerField: true,
    showGameIdField: true,
  },
  VIEW: {
    title: "View Game",
    submitLabel: "View",
    showPlayerField: false,
    showGameIdField: true,
  },
};

function HomePage() {
  const navigate = useNavigate();
  const [dialogMode, setDialogMode] = useState<DialogMode>(DIALOG_MODE.VIEW);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [playerName, setPlayerName] = useState("");
  const [gameId, setGameId] = useState("");
  const [dialogError, setDialogError] = useState("");
  const [isMuted, setIsMuted] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const hasInteractedRef = useRef(false);
  const shouldEnableAudio = import.meta.env.MODE !== "test";

  useEffect(() => {
    if (!shouldEnableAudio) {
      return undefined;
    }

    const audio = new Audio("/audio/metal.mp3");
    audio.loop = true;
    audio.volume = 1.0;
    audioRef.current = audio;

    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, [shouldEnableAudio]);

  useEffect(() => {
    if (!shouldEnableAudio || !audioRef.current) {
      return;
    }

    audioRef.current.muted = isMuted;

    const startAudio = async () => {
      if (!audioRef.current || isPlaying) {
        return;
      }

      try {
        await audioRef.current.play();
        setIsPlaying(true);
        document.removeEventListener("click", handleFirstInteraction);
        document.removeEventListener("keypress", handleFirstInteraction);
        document.removeEventListener("scroll", handleFirstInteraction);
      } catch (error) {
        console.error("Audio playback failed:", error);
      }
    };

    const handleFirstInteraction = () => {
      if (!hasInteractedRef.current) {
        hasInteractedRef.current = true;
        void startAudio();
      }
    };

    document.addEventListener("click", handleFirstInteraction);
    document.addEventListener("keypress", handleFirstInteraction);
    document.addEventListener("scroll", handleFirstInteraction);

    return () => {
      document.removeEventListener("click", handleFirstInteraction);
      document.removeEventListener("keypress", handleFirstInteraction);
      document.removeEventListener("scroll", handleFirstInteraction);
    };
  }, [isMuted, isPlaying, shouldEnableAudio]);

  useEffect(() => {
    if (!isDialogOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsDialogOpen(false);
        setDialogError("");
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isDialogOpen]);

  const toggleMute = () => {
    setIsMuted((currentValue) => !currentValue);
  };

  const handleCloseDialog = () => {
    setIsDialogOpen(false);
    setDialogError("");
  };

  const handleOpenDialog = (mode: DialogMode) => {
    setDialogMode(mode);
    setDialogError("");
    setIsDialogOpen(true);
  };

  const [recent] = useState(recentGames);

  const handleCreateGame = async () => {
    setDialogError("");
    try {
      const seat = await api.create(playerName);
      rememberGame(seat.code);
      navigate(`/game/${seat.code}`);
    } catch (error) {
      setDialogError(describeError(error));
    }
  };

  const checkedCode = () => {
    const code = normalizeCode(gameId);
    if (!isGameCode(code)) {
      setDialogError("A game code is six letters and numbers.");
      return null;
    }
    return code;
  };

  const handleJoinGame = async () => {
    setDialogError("");
    const code = checkedCode();
    if (!code) {
      return;
    }
    try {
      await api.join(code, playerName);
      rememberGame(code);
      navigate(`/game/${code}`);
    } catch (error) {
      setDialogError(describeError(error));
    }
  };

  const handleViewGame = async () => {
    setDialogError("");
    const code = checkedCode();
    if (!code) {
      return;
    }
    try {
      await api.game(code);
      navigate(`/game/${code}`);
    } catch (error) {
      setDialogError(describeError(error));
    }
  };

  const handleSubmitDialog = async (
    event: React.FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault();

    if (dialogMode === DIALOG_MODE.CREATE) {
      await handleCreateGame();
      return;
    }

    if (dialogMode === DIALOG_MODE.JOIN) {
      await handleJoinGame();
      return;
    }

    await handleViewGame();
  };

  const activeDialog = DIALOG_DETAILS[dialogMode];

  return (
    <div className="bloodbath-page bloodbath-page--home">
      <div className="bloodbath-page__inner">
        <div className="bloodbath-simple-home">
          <div className="bloodbath-simple-home__brand">
            <div className="graveyard-bracket__brand">
              <div className="graveyard-bracket__brand-main">Auction</div>
              <div className="graveyard-bracket__brand-accent">Bloodbath</div>
            </div>
          </div>

          <div className="bloodbath-panel bloodbath-simple-home__stage">
            <div className="bloodbath-panel__inner">
              <div className="bloodbath-simple-home__row">
                <div className="bloodbath-simple-home__action bloodbath-simple-home__action--left">
                  <button
                    type="button"
                    className="bloodbath-button bloodbath-button--primary bloodbath-button--large"
                    onClick={() => handleOpenDialog(DIALOG_MODE.CREATE)}
                  >
                    Create Game
                  </button>
                </div>

                <div className="bloodbath-simple-home__logo-block">
                  <div className="bloodbath-home__logo-shell bloodbath-home__logo-shell--simple">
                    <img
                      src={imageSrc}
                      alt="March Madness Auction logo"
                      className="bloodbath-home__logo"
                    />
                  </div>
                </div>

                <div className="bloodbath-simple-home__action bloodbath-simple-home__action--right">
                  <button
                    type="button"
                    className="bloodbath-button bloodbath-button--primary bloodbath-button--large"
                    onClick={() => handleOpenDialog(DIALOG_MODE.JOIN)}
                  >
                    Join Game
                  </button>
                </div>
              </div>

              <div className="bloodbath-simple-home__footer">
                <button
                  type="button"
                  className="bloodbath-button bloodbath-button--secondary bloodbath-button--large"
                  onClick={() => handleOpenDialog(DIALOG_MODE.VIEW)}
                >
                  View Game
                </button>
                {recent.map((code) => (
                  <button
                    type="button"
                    key={code}
                    className="bloodbath-button bloodbath-button--secondary"
                    onClick={() => navigate(`/game/${code}`)}
                  >
                    Back to {code}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      <button
        type="button"
        className="bloodbath-audio-toggle"
        onClick={toggleMute}
      >
        <span className="bloodbath-audio-toggle__label">Soundtrack</span>
        <span className="bloodbath-audio-toggle__value">
          {!isPlaying ? "Arm Audio" : isMuted ? "Muted" : "Live"}
        </span>
      </button>

      {isDialogOpen ? (
        <div className="bloodbath-overlay" onClick={handleCloseDialog}>
          <div
            className="bloodbath-dialog bloodbath-dialog--simple"
            role="dialog"
            aria-modal="true"
            aria-labelledby="bloodbath-dialog-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="bloodbath-dialog__shell">
              <div className="bloodbath-dialog__header bloodbath-dialog__header--simple">
                <h2
                  className="bloodbath-dialog__title"
                  id="bloodbath-dialog-title"
                >
                  {activeDialog.title}
                </h2>
              </div>

              <form
                className="bloodbath-dialog__form"
                onSubmit={handleSubmitDialog}
              >
                {dialogError ? (
                  <div className="bloodbath-dialog__error" role="alert">
                    {dialogError}
                  </div>
                ) : null}

                {activeDialog.showPlayerField ? (
                  <label
                    className="bloodbath-field"
                    htmlFor="player-name-input"
                  >
                    <span className="bloodbath-field__label">Your Name</span>
                    <input
                      id="player-name-input"
                      className="bloodbath-field__input"
                      type="text"
                      maxLength={20}
                      value={playerName}
                      onChange={(event) =>
                        setPlayerName(event.currentTarget.value)
                      }
                    />
                  </label>
                ) : null}

                {activeDialog.showGameIdField ? (
                  <label className="bloodbath-field" htmlFor="game-id-input">
                    <span className="bloodbath-field__label">Game ID</span>
                    <input
                      id="game-id-input"
                      className="bloodbath-field__input"
                      type="text"
                      maxLength={6}
                      autoCapitalize="characters"
                      value={gameId}
                      onChange={(event) => setGameId(event.currentTarget.value)}
                    />
                  </label>
                ) : null}

                <div className="bloodbath-dialog__actions">
                  <button
                    type="button"
                    className="bloodbath-button bloodbath-button--secondary"
                    onClick={handleCloseDialog}
                  >
                    Close
                  </button>
                  <button
                    type="submit"
                    className="bloodbath-button bloodbath-button--primary"
                  >
                    {activeDialog.submitLabel}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default HomePage;
