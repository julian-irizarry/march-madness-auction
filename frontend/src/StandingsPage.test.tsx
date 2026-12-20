import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";

import type { Match } from "./api/protocol";
import type { GameState } from "./game/useGame";
import StandingsPage from "./StandingsPage";
import sample from "./standings/sample-2026.json";

// A 2026 practice game frozen on the Sweet 16's first night; players and prices are made up.
const data = sample as unknown as GameState & { now: number; matches: Match[] };
const matches = new Map(data.matches.map((m) => [m.id, m]));

function show() {
  return render(
    <MemoryRouter>
      <StandingsPage state={data} matches={matches} now={() => data.now} />
    </MemoryRouter>,
  );
}

describe("StandingsPage", () => {
  beforeAll(() => {
    // jsdom has no canvas; the room simply doesn't draw.
    HTMLCanvasElement.prototype.getContext = vi.fn(() => null);
  });

  it("shows the leader and a candle per player", () => {
    show();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Sam leads by 2",
    );
    expect(
      screen.getAllByRole("button", { name: /Open the case file/ }),
    ).toHaveLength(6);
    expect(screen.getByText("2 LIVE")).toBeInTheDocument();
  });

  it("puts a case file down with Escape, the button, or a click outside", () => {
    show();
    const open = () =>
      fireEvent.click(
        screen.getByRole("button", { name: /^Priya, 10 points/ }),
      );
    const file = () =>
      screen.queryByRole("region", { name: "Case file: Priya" });

    open();
    expect(file()).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(file()).not.toBeInTheDocument();

    open();
    fireEvent.click(screen.getByRole("button", { name: "PUT IT DOWN" }));
    expect(file()).not.toBeInTheDocument();

    open();
    fireEvent.click(
      screen.getByRole("button", { name: "Close the case file" }),
    );
    expect(file()).not.toBeInTheDocument();
  });

  it("flips between players' files with the arrow keys", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: /^Sam, 12 points/ }));
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(
      screen.getByRole("region", { name: /^Case file: (Priya|Tasha)$/ }),
    ).toBeInTheDocument();
  });

  it("opens the monitor and the ledger", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: /heart monitor/ }));
    expect(screen.getByRole("region", { name: "Up next" })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: /ledger/ }));
    expect(
      screen.getByRole("region", { name: "Steals and busts" }),
    ).toBeInTheDocument();
  });

  it("turns the lights on and off", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: /turn the lights on/ }));
    expect(
      screen.getByRole("heading", { name: "Standings" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("table")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: /turn the lights off/ }),
    );
    expect(
      screen.getAllByRole("button", { name: /Open the case file/ }),
    ).toHaveLength(6);
  });
});
