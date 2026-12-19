import { type Mock, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import HomePage from "./HomePage";

const mockNavigate = vi.fn();

vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router-dom")>()),
  useNavigate: () => mockNavigate,
}));

class MockAudio {
  loop = false;
  volume = 1;
  muted = false;
  play = vi.fn().mockResolvedValue(undefined);
  pause = vi.fn();
  addEventListener = vi.fn();
  removeEventListener = vi.fn();
}

describe("HomePage", () => {
  beforeAll(() => {
    Object.defineProperty(globalThis, "Audio", {
      configurable: true,
      writable: true,
      value: MockAudio,
    });
  });

  beforeEach(() => {
    mockNavigate.mockReset();
    localStorage.clear();
    Object.defineProperty(globalThis, "fetch", {
      configurable: true,
      writable: true,
      value: vi.fn(),
    });
  });

  it("shows the correct overlay fields for create, join, and view flows", () => {
    render(<HomePage />);

    fireEvent.click(screen.getByRole("button", { name: /create game/i }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByLabelText(/your name/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/game id/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /close/i }));
    fireEvent.click(screen.getByRole("button", { name: /join game/i }));
    expect(screen.getByLabelText(/your name/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/game id/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /close/i }));
    fireEvent.click(screen.getByRole("button", { name: /view game/i }));
    expect(screen.queryByLabelText(/your name/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/game id/i)).toBeInTheDocument();
  });

  it("creates a game and opens it by code", async () => {
    (globalThis.fetch as Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ code: "K7P2QX", player: 0 }),
    });

    render(<HomePage />);

    fireEvent.click(screen.getByRole("button", { name: /create game/i }));
    fireEvent.change(screen.getByLabelText(/your name/i), {
      target: { value: "Ryan" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^create$/i }));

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

  it("explains why the server refused a join", async () => {
    (globalThis.fetch as Mock).mockResolvedValue({
      ok: false,
      json: async () => ({ error: "rejected", reason: "name_taken" }),
    });

    render(<HomePage />);

    fireEvent.click(screen.getByRole("button", { name: /join game/i }));
    fireEvent.change(screen.getByLabelText(/your name/i), {
      target: { value: "Ryan" },
    });
    fireEvent.change(screen.getByLabelText(/game id/i), {
      target: { value: "k7p2qx" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^join$/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Someone in this game already has that name.",
      );
    });
    expect(globalThis.fetch).toHaveBeenCalledWith(
      "/api/games/K7P2QX/join",
      expect.anything(),
    );
  });

  it("checks the code before asking the server", () => {
    render(<HomePage />);

    fireEvent.click(screen.getByRole("button", { name: /view game/i }));
    fireEvent.change(screen.getByLabelText(/game id/i), {
      target: { value: "BAD1" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^view$/i }));

    expect(screen.getByRole("alert")).toHaveTextContent(/six letters/i);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("offers a way back to games this browser joined", () => {
    localStorage.setItem("mma:games", JSON.stringify(["K7P2QX"]));
    render(<HomePage />);

    fireEvent.click(screen.getByRole("button", { name: /back to k7p2qx/i }));
    expect(mockNavigate).toHaveBeenCalledWith("/game/K7P2QX");
  });
});
