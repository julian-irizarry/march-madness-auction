import { vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import TourRoute from "./TourRoute";
import {
  answer,
  auctionSample,
  lobbySample,
  standingsSample,
} from "./tour/samples";

function show(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/" element={<p>Home</p>} />
        <Route path="/how/:step?" element={<TourRoute />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("samples", () => {
  it("seats six with full purses in the lobby, you hosting", () => {
    const { state } = lobbySample();
    const players = Object.values(state.game.players);
    expect(players).toHaveLength(6);
    expect(players.every((p) => p.balance === 100 && !p.won.length)).toBe(true);
    expect(state.you).toBe(state.game.host);
    expect(state.game.phase.phase).toBe("lobby");
  });

  it("stops the auction with someone else on the high bid", () => {
    const { state, now, matches } = auctionSample();
    const a = state.game.phase;
    if (a.phase !== "auction" || a.lot.state !== "bidding") {
      throw new Error("not bidding");
    }
    expect(a.lot.high.player).not.toBe(state.you);
    expect(a.lot.deadline).toBeGreaterThan(now);
    const sold = Object.values(state.game.players).flatMap((p) => p.won);
    expect(sold).toHaveLength(a.index);
    expect(matches.every((m) => m.status.state === "scheduled")).toBe(true);
  });

  it("plays the rules of a bid", () => {
    const { state, now } = auctionSample();
    const a = state.game.phase;
    if (a.phase !== "auction" || a.lot.state !== "bidding") {
      throw new Error("not bidding");
    }
    const lot = a.order[a.index];
    const high = a.lot.high.amount;
    const bid = (amount: number, l = lot) =>
      answer(state, now, { cmd: "bid", lot: l, amount });
    expect(bid(high).outcome).toEqual({
      ok: false,
      reject: { reason: "too_low", high },
    });
    expect(bid(1000).outcome).toMatchObject({
      reject: { reason: "over_balance" },
    });
    expect(bid(high + 1, -1).outcome).toMatchObject({
      reject: { reason: "wrong_lot" },
    });
    expect(bid(high + 1).event).toMatchObject({
      event: "bid_placed",
      player: state.you,
      amount: high + 1,
    });
  });

  it("starts from the standings sample's frozen night", () => {
    expect(standingsSample().state.game.phase.phase).toBe("drafted");
  });
});

describe("TourRoute", () => {
  beforeAll(() => {
    HTMLCanvasElement.prototype.getContext = vi.fn(() => null);
    Element.prototype.scrollTo = vi.fn();
  });
  beforeEach(() => {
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

  it("starts at the lobby", () => {
    show("/how");
    expect(screen.getByText(/sample game · 1 of 3/i)).toBeInTheDocument();
  });

  it("kicks in the lobby and strikes the match into the auction", async () => {
    show("/how/lobby");
    expect(screen.getByText(/6 of 16 candles lit/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /kick dev/i }));
    await waitFor(() =>
      expect(screen.getByText(/5 of 16 candles lit/i)).toBeInTheDocument(),
    );
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.click(screen.getByRole("button", { name: /strike the match/i }));
    // The candles flare for two seconds before the count shows.
    await act(() => vi.advanceTimersByTimeAsync(1_500));
    expect(screen.queryByText(/the auction begins in/i)).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(screen.getByText(/the auction begins in/i)).toBeInTheDocument();
    expect(screen.queryByText(/sample game · 2 of 3/i)).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(3_000));
    expect(
      await screen.findByText(/sample game · 2 of 3/i),
    ).toBeInTheDocument();
    vi.useRealTimers();
  });

  it("takes a bid in the frozen auction", async () => {
    show("/how/auction");
    const button = screen.getByRole("button", { name: /^bid \$/i });
    fireEvent.click(button);
    await waitFor(() =>
      expect(screen.getByText(/held by/i).parentElement).toHaveTextContent(
        /you/i,
      ),
    );
  });

  it("walks on to the standings and back out", () => {
    show("/how/auction");
    fireEvent.click(screen.getByRole("link", { name: /standings ›/i }));
    expect(screen.getByText(/sample game · 3 of 3/i)).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      /sam leads by 2/i,
    );
    fireEvent.click(screen.getByRole("link", { name: /exit/i }));
    expect(screen.getByText("Home")).toBeInTheDocument();
  });

  it("keeps the tour note open until its own chip folds it", () => {
    show("/how/standings");
    const chip = screen.getByRole("button", { name: /sample game/i });
    fireEvent.pointerDown(document.body);
    fireEvent.click(document.body);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(chip).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(chip);
    expect(chip).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("link", { name: /exit/i })).toBeNull();
    fireEvent.click(chip);
    expect(screen.getByRole("link", { name: /exit/i })).toBeInTheDocument();
  });
});
