import { type Mock, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import type { Game } from "./api/protocol";
import { snapshot } from "./game/testing";
import type { GameState, UseGame } from "./game/useGame";
import LobbyPage from "./LobbyPage";

function lobby(you: number | null): GameState {
  const msg = snapshot(undefined, 2, you);
  const game: Game = {
    ...msg.game,
    players: { ...msg.game.players, 1: { name: "Dev", balance: 100, won: [] } },
    next_player: 2,
  };
  return { ...msg, game, last: null };
}

function fakeGame(): UseGame {
  return {
    connection: "live",
    state: null,
    matches: new Map(),
    send: vi.fn().mockResolvedValue({ ok: true }),
    now: () => Date.now(),
    reconnect: vi.fn(),
  };
}

describe("LobbyPage", () => {
  beforeEach(() => {
    localStorage.clear();
    Object.defineProperty(globalThis, "fetch", {
      configurable: true,
      writable: true,
      value: vi.fn(),
    });
  });

  it("lets the host start the game and kick players", async () => {
    const game = fakeGame();
    render(<LobbyPage game={game} state={lobby(0)} />);

    expect(screen.getByText("Priya")).toBeInTheDocument();
    expect(screen.getByText("Dev")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /start game/i }));
    await waitFor(() =>
      expect(game.send).toHaveBeenCalledWith({ cmd: "start" }),
    );

    fireEvent.click(screen.getByRole("button", { name: /kick/i }));
    await waitFor(() =>
      expect(game.send).toHaveBeenCalledWith({ cmd: "kick", player: 1 }),
    );
  });

  it("shows why the server refused to start", async () => {
    const game = fakeGame();
    (game.send as Mock).mockResolvedValue({
      ok: false,
      reject: { reason: "tournament_started" },
    });
    render(<LobbyPage game={game} state={lobby(0)} />);

    fireEvent.click(screen.getByRole("button", { name: /start game/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/tipped off/i);
  });

  it("has players wait for the host", () => {
    render(<LobbyPage game={fakeGame()} state={lobby(1)} />);

    expect(
      screen.queryByRole("button", { name: /start game/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /kick/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/waiting for the host to start the game/i),
    ).toBeInTheDocument();
  });

  it("lets someone with the link join, then reconnects as them", async () => {
    const game = fakeGame();
    (globalThis.fetch as Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ code: "K7P2QX", player: 2 }),
    });
    render(<LobbyPage game={game} state={lobby(null)} />);

    fireEvent.change(screen.getByLabelText(/your name/i), {
      target: { value: "Maya" },
    });
    fireEvent.click(screen.getByRole("button", { name: /join game/i }));

    await waitFor(() => expect(game.reconnect).toHaveBeenCalled());
    expect(globalThis.fetch).toHaveBeenCalledWith(
      "/api/games/K7P2QX/join",
      expect.objectContaining({ body: JSON.stringify({ name: "Maya" }) }),
    );
  });
});
