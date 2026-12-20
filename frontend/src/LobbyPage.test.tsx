import { type Mock, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import type { Game } from "./api/protocol";
import { recentGames, rememberGame } from "./game/recent";
import { snapshot } from "./game/testing";
import type { GameState, UseGame } from "./game/useGame";
import LobbyPage, { rulesFor } from "./LobbyPage";
import { fillOrder, seatPlayers } from "./lobby/seats";

function lobby(you: number | null, extra: Partial<Game> = {}): GameState {
  const msg = snapshot(undefined, 2, you);
  const game: Game = {
    ...msg.game,
    players: { ...msg.game.players, 1: { name: "Dev", balance: 100, won: [] } },
    next_player: 2,
    ...extra,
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

function show(game: UseGame, state: GameState) {
  return render(
    <MemoryRouter initialEntries={["/game/K7P2QX"]}>
      <Routes>
        <Route path="/" element={<p>Home</p>} />
        <Route
          path="/game/:code"
          element={<LobbyPage game={game} state={state} />}
        />
      </Routes>
    </MemoryRouter>,
  );
}

describe("LobbyPage", () => {
  beforeEach(() => {
    localStorage.clear();
    Object.defineProperty(globalThis, "fetch", {
      configurable: true,
      writable: true,
      value: vi.fn(),
    });
    // Reduced motion keeps the candle and match waits short.
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: () => ({
        matches: true,
        addEventListener: () => {},
        removeEventListener: () => {},
      }),
    });
  });

  it("lets the host strike the match and kick players", async () => {
    const game = fakeGame();
    show(game, lobby(0));

    expect(screen.getByText("Priya")).toBeInTheDocument();
    expect(screen.getByText("Dev")).toBeInTheDocument();
    expect(screen.getByText(/2 of 16 candles lit/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /strike the match/i }));
    await waitFor(() =>
      expect(game.send).toHaveBeenCalledWith({ cmd: "start" }),
    );

    fireEvent.click(screen.getByRole("button", { name: /kick dev/i }));
    // The candle goes out before the server hears about it.
    expect(screen.queryByText("Dev")).not.toBeInTheDocument();
    await waitFor(() =>
      expect(game.send).toHaveBeenCalledWith({ cmd: "kick", player: 1 }),
    );
  });

  it("relights the candle and says why when a kick is refused", async () => {
    const game = fakeGame();
    (game.send as Mock).mockResolvedValue({
      ok: false,
      reject: { reason: "not_in_lobby" },
    });
    show(game, lobby(0));

    fireEvent.click(screen.getByRole("button", { name: /kick dev/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /already started/i,
    );
    expect(screen.getByText("Dev")).toBeInTheDocument();
  });

  it("shows why the server refused to start", async () => {
    const game = fakeGame();
    (game.send as Mock).mockResolvedValue({
      ok: false,
      reject: { reason: "tournament_started" },
    });
    show(game, lobby(0));

    fireEvent.click(screen.getByRole("button", { name: /strike the match/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/tipped off/i);
  });

  it("won't start a circle of one", () => {
    const state = lobby(0);
    delete state.game.players[1];
    show(fakeGame(), state);

    expect(
      screen.getByRole("button", { name: /strike the match/i }),
    ).toBeDisabled();
    expect(screen.getByText(/a circle needs two/i)).toBeInTheDocument();
  });

  it("lets the host change the rules on the clipboard", async () => {
    const game = fakeGame();
    show(game, lobby(0));

    fireEvent.click(screen.getByRole("button", { name: /pick up the rules/i }));
    fireEvent.click(screen.getByRole("button", { name: /more purse/i }));
    await waitFor(() =>
      expect(game.send).toHaveBeenCalledWith({
        cmd: "configure",
        settings: expect.objectContaining({ budget: 125 }),
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: /put it down/i }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("has players wait for the host, rules read-only", () => {
    show(fakeGame(), lobby(1));

    expect(
      screen.queryByRole("button", { name: /strike the match/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /kick/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/waiting for priya to tip off/i),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /pick up the rules/i }));
    expect(screen.getByText(/set by priya/i)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /more purse/i }),
    ).not.toBeInTheDocument();
  });

  it("lets a player leave the circle, then goes home and forgets the game", async () => {
    const game = fakeGame();
    rememberGame("K7P2QX");
    show(game, lobby(1));

    fireEvent.click(
      screen.getAllByRole("button", { name: /leave the circle/i })[0],
    );
    expect(await screen.findByText("Home")).toBeInTheDocument();
    expect(game.send).toHaveBeenCalledWith({ cmd: "leave" });
    expect(recentGames()).toEqual([]);
  });

  it("lets someone with the link take a seat, then reconnects as them", async () => {
    const game = fakeGame();
    (globalThis.fetch as Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ code: "K7P2QX", player: 2 }),
    });
    show(game, lobby(null));

    expect(screen.getByText(/take a seat to play/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/your name/i), {
      target: { value: "Maya" },
    });
    fireEvent.click(screen.getByRole("button", { name: /take a seat/i }));

    await waitFor(() => expect(game.reconnect).toHaveBeenCalled());
    expect(globalThis.fetch).toHaveBeenCalledWith(
      "/api/games/K7P2QX/join",
      expect.objectContaining({ body: JSON.stringify({ name: "Maya" }) }),
    );
  });

  it("marks a practice game in the corner", () => {
    show(fakeGame(), lobby(0, { practice: true }));
    expect(screen.getByText(/practice · 2026 bracket/i)).toBeInTheDocument();
  });
});

describe("the circle", () => {
  it("fills places alternately either side of the host", () => {
    expect(fillOrder(16).slice(0, 4)).toEqual([1, 15, 2, 14]);
    expect(fillOrder(5)).toEqual([1, 4, 2, 3]);
  });

  it("keeps everyone in their place when someone leaves", () => {
    const before = seatPlayers([0, 1, 2, 3], 0, 16);
    const after = seatPlayers([0, 1, 3], 0, 16);
    expect(after.get(0)).toBe(0);
    expect(after.get(1)).toBe(before.get(1));
    expect(after.get(3)).toBe(before.get(3));
    expect(new Set(before.values()).size).toBe(4);
  });

  it("finds a free place when ids wrap round", () => {
    const seats = seatPlayers([0, 1, 16], 0, 16);
    expect(seats.get(1)).not.toBe(seats.get(16));
  });
});

describe("rulesFor", () => {
  it("stops at the ends", () => {
    const s = snapshot().game.settings;
    const scoring = rulesFor(s).find((r) => r.label === "SCORING")!;
    expect(scoring.down).toBeNull();
    expect(scoring.up?.scoring).toBe("doubling");
    const clock = rulesFor({ ...s, bid_clock_ms: 3000 }).find(
      (r) => r.label === "BID CLOCK",
    )!;
    expect(clock.down).toBeNull();
    expect(clock.up?.bid_clock_ms).toBe(4000);
  });
});
