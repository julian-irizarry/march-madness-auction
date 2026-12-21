// Sample games for How to play, all cut from one 2026 game, so nothing talks to the server.
import type {
  ClientCommand,
  Event,
  Game,
  Match,
  PlayerId,
  Purchase,
} from "../api/protocol";
import { applyEvent } from "../game/apply";
import type { GameState, Outcome } from "../game/useGame";
import sample from "../standings/sample-2026.json";

export type StepId = "lobby" | "auction" | "standings";

export interface Sample {
  state: GameState;
  matches: Match[];
  /** The clock stands still here. */
  now: number;
}

export const SAMPLE_CODE = "SAMPLE";

const recorded = sample as unknown as GameState & {
  now: number;
  matches: Match[];
};

// Each player's bids, counted from the purchases: the buyer placed half of a lot's run (rounded up), its rival the rest.
function tallied(players: Game["players"]): Game["players"] {
  const placed = new Map<number, number>();
  const add = (id: number, n: number) =>
    placed.set(id, (placed.get(id) ?? 0) + n);
  for (const [id, p] of Object.entries(players))
    for (const w of p.won) {
      add(Number(id), Math.ceil(w.bids / 2));
      if (w.rival !== null) add(w.rival, Math.floor(w.bids / 2));
    }
  return Object.fromEntries(
    Object.entries(players).map(([id, p]) => [
      id,
      { ...p, bids: placed.get(Number(id)) ?? 0 },
    ]),
  );
}

// The sample was recorded before bids were counted: each sale gets a made-up run of bids, a third of its price.
const drafted = (() => {
  const players = recorded.game.players,
    ids = Object.keys(players).map(Number);
  const runs = Object.fromEntries(
    Object.entries(players).map(([id, p]) => {
      const others = ids.filter((i) => i !== Number(id));
      const won = p.won.map((w) => {
        const bids = Math.max(1, Math.round(w.price / 3));
        return {
          ...w,
          bids,
          rival: bids > 1 ? others[w.lot % others.length] : null,
        };
      });
      return [id, { ...p, won }];
    }),
  );
  return { ...recorded, game: { ...recorded.game, players: tallied(runs) } };
})();

// How far into the auction it stops: the lot on the block is about this many in.
const FROZEN_LOT = 23;

/** Before the tip-off: every game scheduled, no scores. */
function unplayed(matches: Match[]): Match[] {
  return matches.map((m) => ({
    ...m,
    status: { state: "scheduled" },
    sides: m.sides.map((s) => ({ ...s, score: null })),
  }));
}

function sales(game: Game): (Purchase & { player: PlayerId })[] {
  return Object.entries(game.players)
    .flatMap(([id, p]) => p.won.map((w) => ({ ...w, player: Number(id) })))
    .sort((a, b) => a.at - b.at);
}

function withPlayers(
  game: Game,
  won: (id: PlayerId) => Purchase[],
): Game["players"] {
  return tallied(
    Object.fromEntries(
      Object.entries(game.players).map(([id, p]) => {
        const mine = won(Number(id));
        const spent = mine.reduce((n, w) => n + w.price, 0);
        return [
          id,
          {
            name: p.name,
            balance: game.settings.budget - spent,
            won: mine,
            bids: 0,
          },
        ];
      }),
    ),
  );
}

function base(game: Game, now: number): Sample {
  return {
    state: {
      ...drafted,
      code: SAMPLE_CODE,
      seq: 1,
      standings: [],
      last: null,
      game: { ...game, practice: false },
    },
    matches: unplayed(drafted.matches),
    now,
  };
}

/** The lobby with you hosting and five friends seated. */
export function lobbySample(): Sample {
  const g = drafted.game;
  const first = sales(g)[0].at;
  return base(
    { ...g, players: withPlayers(g, () => []), phase: { phase: "lobby" } },
    first - 10 * 60_000,
  );
}

/** The auction stopped mid-lot, someone else holding the high bid. */
export function auctionSample(): Sample {
  const g = drafted.game;
  const sold = sales(g);
  const unsold = g.lots
    .map((l) => l.id)
    .filter((id) => !sold.some((s) => s.lot === id));
  let index = FROZEN_LOT;
  while (index < sold.length - 1 && sold[index].player === drafted.you) {
    index++;
  }
  const lot = sold[index];
  const kept = sold.slice(0, index);
  const now = lot.at - 20_000;
  return base(
    {
      ...g,
      players: withPlayers(g, (id) =>
        kept.filter((s) => s.player === id).map(({ player: _, ...w }) => w),
      ),
      phase: {
        phase: "auction",
        order: [...sold.map((s) => s.lot), ...unsold],
        index,
        lot: {
          state: "bidding",
          high: {
            player: lot.player,
            amount: Math.max(1, Math.floor(lot.price * 0.6)),
          },
          deadline: now + 5_400,
        },
        paused: null,
        bids: 1,
        rival: null,
      },
    },
    now,
  );
}

/** The Sweet 16's first night, results in. */
export function standingsSample(): Sample {
  return {
    state: { ...drafted, code: SAMPLE_CODE },
    matches: drafted.matches,
    now: drafted.now,
  };
}

export const SAMPLES: Record<StepId, () => Sample> = {
  lobby: lobbySample,
  auction: auctionSample,
  standings: standingsSample,
};

type Result = { outcome: Outcome; event?: Event; start?: true };

const no = (reject: Extract<Outcome, { reject: unknown }>["reject"]) => ({
  outcome: { ok: false, reject } as Outcome,
});

/** What the server would say to a command, worked out here. */
export function answer(
  state: GameState,
  now: number,
  command: ClientCommand,
): Result {
  const g = state.game;
  const ok: Outcome = { ok: true };
  switch (command.cmd) {
    case "configure":
      return { outcome: ok, event: { event: "configured", ...command } };
    case "kick":
      return {
        outcome: ok,
        event: { event: "player_kicked", player: command.player },
      };
    case "leave":
      return no({ reason: "host_cannot_leave" });
    case "start":
      return Object.keys(g.players).length < 2
        ? no({ reason: "too_few_players" })
        : { outcome: ok, start: true };
    case "resync":
      return { outcome: ok };
  }
  if (g.phase.phase !== "auction") {
    return no({ reason: "not_in_auction" });
  }
  const a = g.phase;
  if (command.cmd === "pause") {
    return a.paused !== null
      ? no({ reason: "paused" })
      : {
          outcome: ok,
          event: { event: "paused", remaining: a.lot.deadline - now },
        };
  }
  if (command.cmd === "resume") {
    return a.paused === null
      ? no({ reason: "not_paused" })
      : { outcome: ok, event: { event: "resumed", deadline: now + a.paused } };
  }
  const you = state.you ?? -1;
  const high = a.lot.state === "bidding" ? a.lot.high : null;
  const balance = g.players[you]?.balance ?? 0;
  if (a.paused !== null) return no({ reason: "paused" });
  if (command.lot !== a.order[a.index]) {
    return no({ reason: "wrong_lot", current: a.order[a.index] });
  }
  if (a.lot.state === "between") return no({ reason: "lot_closed" });
  if (high?.player === you) return no({ reason: "already_high" });
  if (high && command.amount <= high.amount) {
    return no({ reason: "too_low", high: high.amount });
  }
  if (command.amount > balance) return no({ reason: "over_balance", balance });
  return {
    outcome: ok,
    event: {
      event: "bid_placed",
      lot: command.lot,
      player: you,
      amount: command.amount,
      deadline: now + g.settings.bid_clock_ms,
    },
  };
}

export function step(state: GameState, event: Event): GameState {
  return {
    ...state,
    seq: state.seq + 1,
    game: applyEvent(state.game, event),
    last: event,
  };
}
