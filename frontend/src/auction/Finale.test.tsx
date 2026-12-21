import { vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

import GamePage from "../GamePage";
import type { UseGame } from "../game/useGame";
import { standingsSample } from "../tour/samples";

describe("the ending", () => {
  it("plays over the drafted auction, then hands on to the standings", () => {
    const { state, matches, now } = standingsSample();
    const game: UseGame = {
      connection: "live",
      state,
      matches: new Map(matches.map((m) => [m.id, m])),
      send: async () => ({ ok: true }) as never,
      now: () => now,
      reconnect: () => {},
    };
    const done = vi.fn();
    render(<GamePage game={game} state={state} onFinaleDone={done} />);

    // The sweep: only the battery and OFF AIR stay, and it can be skipped.
    expect(document.querySelector(".bd-board.is-finale")).not.toBeNull();
    expect(screen.getByText("OFF AIR")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });

    expect(screen.getByText("GAME OVER")).toBeInTheDocument();
    const awards = [...document.querySelectorAll(".bd-recap__award")];
    expect(awards).toHaveLength(10);
    expect(awards.every((a) => a.classList.contains("is-in"))).toBe(true);
    // No sale wins two awards.
    const sales = awards
      .map((a) => a.querySelector(".bd-recap__what")?.textContent ?? "")
      .filter((w) => w.startsWith("#"));
    expect(new Set(sales).size).toBe(sales.length);

    fireEvent.click(screen.getByRole("button", { name: /TO THE STANDINGS/ }));
    expect(done).toHaveBeenCalledOnce();
  });
});
