// The client's copy of core's `Game::apply`: folds one event into a game.
// Kept in step with backend/core/src/apply.rs; apply.test.ts replays a real log.
import type { Event, Game, LotState } from "../api/protocol";

export function applyEvent(game: Game, event: Event): Game {
  switch (event.event) {
    case "created":
      return game;
    case "player_joined":
      return {
        ...game,
        players: {
          ...game.players,
          [event.player]: {
            name: event.name,
            balance: game.settings.budget,
            won: [],
            bids: 0,
          },
        },
        next_player: Math.max(game.next_player, event.player + 1),
      };
    case "player_left":
    case "player_kicked": {
      const players = { ...game.players };
      delete players[event.player];
      return { ...game, players };
    }
    case "configured": {
      const players = Object.fromEntries(
        Object.entries(game.players).map(([id, p]) => [
          id,
          { ...p, balance: event.settings.budget },
        ]),
      );
      return { ...game, settings: event.settings, players };
    }
    case "auction_started":
      return {
        ...game,
        phase: {
          phase: "auction",
          order: event.order,
          index: 0,
          lot:
            event.opens === null || event.opens === undefined
              ? { state: "between", deadline: 0 }
              : { state: "starting", deadline: event.opens },
          paused: null,
          bids: 0,
          rival: null,
        },
      };
    case "lot_opened":
      return withAuction(game, (a) => {
        const index = a.order.indexOf(event.lot);
        return {
          ...a,
          index: index >= 0 ? index : a.index,
          lot: { state: "open", deadline: event.deadline },
          bids: 0,
          rival: null,
        };
      });
    case "bid_placed": {
      const bidder = game.players[event.player];
      const players = bidder
        ? {
            ...game.players,
            [event.player]: { ...bidder, bids: (bidder.bids ?? 0) + 1 },
          }
        : game.players;
      return withAuction({ ...game, players }, (a) => ({
        ...a,
        rival:
          a.lot.state === "bidding" && a.lot.high.player !== event.player
            ? a.lot.high.player
            : (a.rival ?? null),
        bids: (a.bids ?? 0) + 1,
        lot: {
          state: "bidding",
          high: { player: event.player, amount: event.amount },
          deadline: event.deadline,
        },
      }));
    }
    case "lot_sold": {
      const buyer = game.players[event.player];
      const block = game.phase.phase === "auction" ? game.phase : null;
      const players = buyer
        ? {
            ...game.players,
            [event.player]: {
              ...buyer,
              balance: buyer.balance - event.price,
              won: [
                ...buyer.won,
                {
                  lot: event.lot,
                  price: event.price,
                  at: event.at,
                  bids: block?.bids ?? 0,
                  rival: block?.rival ?? null,
                },
              ],
            },
          }
        : game.players;
      return withAuction({ ...game, players }, (a) => ({
        ...a,
        lot: { state: "between", deadline: event.next },
      }));
    }
    case "lot_unsold":
      return withAuction(game, (a) => ({
        ...a,
        lot: { state: "between", deadline: event.next },
      }));
    case "paused":
      return withAuction(game, (a) => ({ ...a, paused: event.remaining }));
    case "resumed":
      return withAuction(game, (a) => ({
        ...a,
        paused: null,
        lot: { ...a.lot, deadline: event.deadline } as LotState,
      }));
    case "auction_ended":
      return { ...game, phase: { phase: "drafted", at: event.at } };
  }
}

type AuctionPhase = Extract<Game["phase"], { phase: "auction" }>;

function withAuction(game: Game, f: (a: AuctionPhase) => AuctionPhase): Game {
  return game.phase.phase === "auction"
    ? { ...game, phase: f(game.phase) }
    : game;
}
