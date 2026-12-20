import { type Mock, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import HomePage from "./HomePage";

const mockNavigate = vi.fn();

vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router-dom")>()),
  useNavigate: () => mockNavigate,
}));

const ambience = {
  start: vi.fn(() => true),
  stop: vi.fn(),
  flicker: vi.fn(),
  close: vi.fn(),
};

vi.mock("./home/sound", () => ({
  Ambience: vi.fn(function () {
    return ambience;
  }),
}));

const NOW = Date.UTC(2026, 11, 19, 12);
const CLOSED = {
  year: 2027,
  now: NOW,
  field: false,
  cutoff: null,
  open: false,
  over: false,
  practice: 2026,
};
const OPEN = {
  year: 2026,
  now: NOW,
  field: true,
  cutoff: NOW + 3 * 86_400_000,
  open: true,
  over: false,
  practice: 2025,
};

type Route = { status?: number; body: unknown };

function serve(routes: Record<string, Route>) {
  (globalThis.fetch as Mock).mockImplementation(async (url: string) => {
    const route = routes[url] ?? { status: 404, body: { error: "not_found" } };
    return { ok: (route.status ?? 200) < 400, json: async () => route.body };
  });
}

function lobby(code: string) {
  return {
    type: "snapshot",
    now: NOW,
    you: 0,
    standings: [],
    code,
    year: 2026,
    seq: 2,
    game: {
      settings: {},
      host: 0,
      players: {
        0: { name: "Ryan", balance: 100, won: [] },
        1: { name: "Sam", balance: 100, won: [] },
      },
      lots: [],
      cutoff: OPEN.cutoff,
      practice: false,
      phase: { phase: "lobby" },
      next_player: 2,
    },
    field: { slots: [] },
  };
}

// PLAY, then one of its two cards.
async function pick(card: RegExp) {
  fireEvent.click(await screen.findByRole("button", { name: /^play$/i }));
  fireEvent.click(await screen.findByRole("button", { name: card }));
}

describe("HomePage", () => {
  beforeAll(() => {
    // jsdom has no canvas; the scene simply doesn't draw.
    HTMLCanvasElement.prototype.getContext = vi.fn(() => null);
  });

  beforeEach(() => {
    mockNavigate.mockReset();
    Object.values(ambience).forEach((f) => f.mockClear());
    localStorage.clear();
    Object.defineProperty(globalThis, "fetch", {
      configurable: true,
      writable: true,
      value: vi.fn(),
    });
  });

  it("counts down to the bracket and won't host before it", async () => {
    serve({ "/api/season": { body: CLOSED } });
    render(<HomePage />);

    expect(
      await screen.findByText("2027 BRACKET IN 85 DAYS"),
    ).toBeInTheDocument();
    await pick(/host a lobby/i);
    expect(await screen.findByText("OPENS IN 85 DAYS")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /start the auction/i }),
    ).toBeDisabled();
  });

  it("creates a game and opens it by code", async () => {
    serve({
      "/api/season": { body: OPEN },
      "/api/games": { body: { code: "K7P2QX", player: 0 } },
    });
    render(<HomePage />);

    expect(await screen.findByText("TIP-OFF IN 3 DAYS")).toBeInTheDocument();
    await pick(/host a lobby/i);
    fireEvent.change(await screen.findByLabelText(/enter your name/i), {
      target: { value: "Ryan" },
    });
    fireEvent.click(screen.getByRole("button", { name: /start the auction/i }));

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("/game/K7P2QX");
    });
    expect(globalThis.fetch).toHaveBeenCalledWith(
      "/api/games",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ name: "Ryan" }),
      }),
    );
    expect(JSON.parse(localStorage.getItem("mma:games")!)).toEqual(["K7P2QX"]);
  });

  it("offers last season's bracket to practice on when hosting", async () => {
    serve({
      "/api/season": { body: CLOSED },
      "/api/games": { body: { code: "P4X2QA", player: 0 } },
    });
    render(<HomePage />);

    expect(screen.queryByText(/practice/i)).toBeNull();
    await pick(/host a lobby/i);
    // With this year's bracket locked, practice is the one picked.
    expect(
      await screen.findByText(/practice. it counts for nothing/i),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/enter your name/i), {
      target: { value: "Ryan" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /practice on the 2026/i }),
    );

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("/game/P4X2QA");
    });
    expect(globalThis.fetch).toHaveBeenCalledWith(
      "/api/games",
      expect.objectContaining({
        body: JSON.stringify({ name: "Ryan", practice: true }),
      }),
    );
  });

  it("explains why the server refused a join", async () => {
    serve({
      "/api/season": { body: OPEN },
      "/api/games/K7P2QX/join": {
        status: 409,
        body: { error: "rejected", reason: "name_taken" },
      },
    });
    render(<HomePage />);

    await pick(/join a lobby/i);
    fireEvent.change(await screen.findByLabelText(/game code/i), {
      target: { value: "k7p2qx" },
    });
    fireEvent.change(screen.getByLabelText(/your name/i), {
      target: { value: "Ryan" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^join$/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Someone in this game already has that name.",
    );
    expect(globalThis.fetch).toHaveBeenCalledWith(
      "/api/games/K7P2QX/join",
      expect.anything(),
    );
  });

  it("checks the code before asking the server", async () => {
    serve({ "/api/season": { body: OPEN } });
    render(<HomePage />);

    fireEvent.click(screen.getByRole("button", { name: /continue/i }));
    fireEvent.change(await screen.findByLabelText(/look up a code/i), {
      target: { value: "BAD1" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^open$/i }));

    expect(screen.getByRole("alert")).toHaveTextContent(/six letters/i);
    expect(globalThis.fetch).not.toHaveBeenCalledWith(
      expect.stringContaining("/api/games"),
      expect.anything(),
    );
  });

  it("looks up a game by code and keeps it", async () => {
    serve({
      "/api/season": { body: OPEN },
      "/api/games/K7P2QX": { body: lobby("K7P2QX") },
    });
    render(<HomePage />);

    fireEvent.click(screen.getByRole("button", { name: /continue/i }));
    expect(await screen.findByText(/no tapes yet/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/look up a code/i), {
      target: { value: "k7p2qx" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^open$/i }));

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("/game/K7P2QX");
    });
    expect(JSON.parse(localStorage.getItem("mma:games")!)).toEqual(["K7P2QX"]);
  });

  it("offers a way back to games this browser joined", async () => {
    localStorage.setItem("mma:games", JSON.stringify(["K7P2QX"]));
    serve({
      "/api/season": { body: OPEN },
      "/api/games/K7P2QX": { body: lobby("K7P2QX") },
    });
    render(<HomePage />);

    fireEvent.click(screen.getByRole("button", { name: /saved games · 1/i }));
    expect(await screen.findByText("2 WAITING · YOU HOST")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /back to k7p2qx/i }));
    expect(mockNavigate).toHaveBeenCalledWith("/game/K7P2QX");
  });

  it("plays from the keyboard", async () => {
    serve({ "/api/season": { body: OPEN } });
    render(<HomePage />);

    fireEvent.keyDown(window, { key: "ArrowDown" });
    expect(screen.getByRole("button", { name: /continue/i })).toHaveFocus();
    fireEvent.keyDown(window, { key: "ArrowUp" });
    expect(screen.getByRole("button", { name: /^play$/i })).toHaveFocus();
    fireEvent.keyDown(document.body, { key: "Enter" });
    const join = async () =>
      screen.findByRole("button", { name: /join a lobby/i });
    await waitFor(async () => {
      expect(
        await screen.findByRole("button", { name: /host a lobby/i }),
      ).toHaveFocus();
    });
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(await join()).toHaveFocus();
    fireEvent.keyDown(document.body, { key: "Enter" });
    expect(await screen.findByLabelText(/game code/i)).toBeInTheDocument();

    // Escape steps back one screen at a time.
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(async () => {
      expect(await join()).toHaveFocus();
    });
    fireEvent.keyDown(document.body, { key: "Escape" });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /^play$/i })).toHaveFocus();
    });
  });

  it("starts the soundtrack on the first click", () => {
    serve({ "/api/season": { body: OPEN } });
    render(<HomePage />);

    expect(ambience.start).not.toHaveBeenCalled();
    fireEvent.click(document.body);
    expect(ambience.start).toHaveBeenCalledTimes(1);
    expect(screen.getByText("VOL")).toBeInTheDocument();
  });

  it("leaves a first press on the volume knob to the knob", () => {
    serve({ "/api/season": { body: OPEN } });
    render(<HomePage />);

    const knob = screen.getByRole("button", { name: /soundtrack on/i });
    fireEvent.click(knob);
    expect(ambience.start).toHaveBeenCalledTimes(1);
    expect(knob).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(knob);
    expect(ambience.stop).toHaveBeenCalled();
    expect(screen.getByText("MUTE")).toBeInTheDocument();
    expect(localStorage.getItem("mma:sound")).toBe("off");
  });

  it("stays quiet for someone who turned it off before", () => {
    localStorage.setItem("mma:sound", "off");
    serve({ "/api/season": { body: OPEN } });
    render(<HomePage />);

    fireEvent.click(document.body);
    fireEvent.keyDown(window, { key: "ArrowDown" });
    expect(ambience.start).not.toHaveBeenCalled();
  });

  it("moves one cursor with the mouse and the keys", () => {
    serve({ "/api/season": { body: OPEN } });
    render(<HomePage />);

    const saves = screen.getByRole("button", { name: /continue/i });
    fireEvent.mouseEnter(saves);
    expect(saves).toHaveClass("is-on");
    fireEvent.keyDown(window, { key: "ArrowDown" });
    expect(saves).not.toHaveClass("is-on");
    expect(screen.getByRole("button", { name: /how to play/i })).toHaveClass(
      "is-on",
    );
  });

  it("opens a sample game from How to play, and comes back there", () => {
    serve({ "/api/season": { body: OPEN } });
    window.location.hash = "#how";
    render(<HomePage />);
    fireEvent.click(screen.getByRole("button", { name: /auction/i }));
    expect(mockNavigate).toHaveBeenCalledWith("/how/auction");
    window.location.hash = "";
  });
});
