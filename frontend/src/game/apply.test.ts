import type { Event } from "../api/protocol";
import { applyEvent } from "./apply";
import { lobbyGame } from "./testing";

const log: Event[] = [
  { event: "player_joined", player: 1, name: "Dev" },
  {
    event: "configured",
    settings: { ...lobbyGame().settings, budget: 50 },
  },
  { event: "auction_started", order: [2, 0, 1, 3] },
  { event: "lot_opened", lot: 2, deadline: 1000 },
  { event: "bid_placed", lot: 2, player: 1, amount: 7, deadline: 9000 },
  { event: "bid_placed", lot: 2, player: 0, amount: 9, deadline: 9500 },
  { event: "lot_sold", lot: 2, player: 0, price: 9, at: 9500, next: 12500 },
  { event: "lot_opened", lot: 0, deadline: 27500 },
  { event: "paused", remaining: 4000 },
  { event: "resumed", deadline: 40000 },
  { event: "lot_unsold", lot: 0, next: 43000 },
];

describe("applyEvent", () => {
  it("folds a log the way core does", () => {
    const game = log.reduce(applyEvent, lobbyGame());
    expect(game.settings.budget).toBe(50);
    expect(game.next_player).toBe(2);
    expect(game.players[0]).toEqual({
      name: "Priya",
      balance: 41,
      won: [{ lot: 2, price: 9, at: 9500, bids: 2, rival: 1 }],
      bids: 1,
    });
    expect(game.players[1]).toEqual({
      name: "Dev",
      balance: 50,
      won: [],
      bids: 1,
    });
    expect(game.phase).toEqual({
      phase: "auction",
      order: [2, 0, 1, 3],
      index: 1,
      lot: { state: "between", deadline: 43000 },
      paused: null,
      bids: 0,
      rival: null,
    });
  });

  it("keeps the deadline through a pause and takes the new one on resume", () => {
    const paused = log.slice(0, 9).reduce(applyEvent, lobbyGame());
    expect(paused.phase).toMatchObject({
      paused: 4000,
      lot: { state: "open", deadline: 27500 },
    });
    const resumed = applyEvent(paused, log[9]);
    expect(resumed.phase).toMatchObject({
      paused: null,
      lot: { state: "open", deadline: 40000 },
    });
  });

  it("removes players who leave and ends in the drafted phase", () => {
    let game = log.slice(0, 1).reduce(applyEvent, lobbyGame());
    game = applyEvent(game, { event: "player_kicked", player: 1 });
    expect(Object.keys(game.players)).toEqual(["0"]);
    game = applyEvent(game, { event: "auction_ended", at: 5 });
    expect(game.phase).toEqual({ phase: "drafted", at: 5 });
  });

  it("doesn't change the input", () => {
    const before = lobbyGame();
    const copy = structuredClone(before);
    log.reduce(applyEvent, before);
    expect(before).toEqual(copy);
  });
});
