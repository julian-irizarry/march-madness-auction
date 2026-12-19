// One socket per game: a snapshot, then numbered events folded in order.
//
// Every screen draws from `state`, which only changes through server messages, so
// a command's result shows up the same way for the sender as for everyone else.
// A gap in event numbers or a reconnect asks for a fresh snapshot.
import { useCallback, useEffect, useReducer, useRef, useState } from "react";

import { api, socketUrl, type Snapshot } from "../api/client";
import type {
  ClientCommand,
  Event,
  Game,
  Match,
  Reject,
  ServerMessage,
  Standing,
} from "../api/protocol";
import { applyEvent } from "./apply";

export type Connection =
  "connecting" | "live" | "reconnecting" | "not_found" | "failed";

export type Outcome =
  { ok: true } | { ok: false; reject: Reject } | { ok: false; error: string };

export interface GameState {
  code: string;
  year: number;
  seq: number;
  game: Game;
  field: Snapshot["field"];
  you: number | null;
  standings: Standing[];
  /** The last event applied, so screens can react to sales and the like. */
  last: Event | null;
}

type Action =
  | { type: "snapshot"; msg: Snapshot }
  | { type: "event"; seq: number; event: Event }
  | { type: "season"; standings: Standing[] }
  | { type: "reset" };

export function reduce(
  state: GameState | null,
  action: Action,
): GameState | null {
  switch (action.type) {
    case "snapshot": {
      const { msg } = action;
      return {
        code: msg.code,
        year: msg.year,
        seq: msg.seq,
        game: msg.game,
        field: msg.field,
        you: msg.you,
        standings: msg.standings,
        last: null,
      };
    }
    case "event":
      if (!state || action.seq !== state.seq + 1) {
        return state;
      }
      return {
        ...state,
        seq: action.seq,
        game: applyEvent(state.game, action.event),
        last: action.event,
      };
    case "season":
      return state && { ...state, standings: action.standings };
    case "reset":
      return null;
  }
}

/** Waits between reconnects: 0.5 s doubling to 8 s. */
export function backoff(attempt: number): number {
  return Math.min(8000, 500 * 2 ** attempt);
}

interface Pending {
  resolve: (outcome: Outcome) => void;
}

export interface UseGame {
  connection: Connection;
  state: GameState | null;
  /** The tournament's games, by id, kept current while the page is open. */
  matches: Map<string, Match>;
  send: (command: ClientCommand) => Promise<Outcome>;
  /** The server's clock now, as far as this browser can tell. */
  now: () => number;
  /** Opens a fresh socket, so the server sees a cookie set since. */
  reconnect: () => void;
}

export function useGame(code: string): UseGame {
  const [state, dispatch] = useReducer(reduce, null);
  const [connection, setConnection] = useState<Connection>("connecting");
  const [matches, setMatches] = useState<Map<string, Match>>(new Map());
  const socket = useRef<WebSocket | null>(null);
  const seq = useRef(0);
  const nextReq = useRef(1);
  const pending = useRef(new Map<number, Pending>());
  const offset = useRef(0);
  const [generation, setGeneration] = useState(0);

  useEffect(() => {
    let closed = false;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    dispatch({ type: "reset" });
    setConnection("connecting");

    const failPending = () => {
      pending.current.forEach((p) =>
        p.resolve({ ok: false, error: "disconnected" }),
      );
      pending.current.clear();
    };

    const connect = () => {
      const ws = new WebSocket(socketUrl(code));
      socket.current = ws;
      let opened = false;

      ws.onopen = () => {
        opened = true;
        attempt = 0;
      };

      ws.onmessage = (raw) => {
        let msg: ServerMessage;
        try {
          msg = JSON.parse(String(raw.data));
        } catch {
          return;
        }
        handle(ws, msg);
      };

      ws.onclose = (close) => {
        if (socket.current === ws) {
          socket.current = null;
        }
        failPending();
        if (closed) {
          return;
        }
        // 1008: this client broke the rules; don't hammer the server.
        if (close.code === 1008) {
          setConnection("failed");
          return;
        }
        if (!opened && attempt >= 2) {
          // The upgrade keeps failing: find out whether the game exists at all.
          api.game(code).then(
            () => retry(),
            (e) =>
              e?.kind === "not_found" ? setConnection("not_found") : retry(),
          );
          return;
        }
        retry();
      };
    };

    const retry = () => {
      if (closed) {
        return;
      }
      setConnection("reconnecting");
      timer = setTimeout(connect, backoff(attempt));
      attempt += 1;
    };

    const handle = (ws: WebSocket, msg: ServerMessage) => {
      if ("now" in msg) {
        offset.current = msg.now - Date.now();
      }
      switch (msg.type) {
        case "snapshot":
          seq.current = msg.seq;
          dispatch({ type: "snapshot", msg });
          setConnection("live");
          return;
        case "event": {
          if (msg.seq <= seq.current) {
            return;
          }
          if (msg.seq !== seq.current + 1) {
            ws.send(JSON.stringify({ cmd: "resync" }));
            return;
          }
          seq.current = msg.seq;
          const { type: _t, seq: n, now: _n, ...event } = msg;
          dispatch({ type: "event", seq: n, event: event as Event });
          return;
        }
        case "season":
          setMatches((current) => {
            const next = new Map(current);
            msg.matches.forEach((m) => next.set(m.id, m));
            return next;
          });
          dispatch({ type: "season", standings: msg.standings });
          return;
        case "ack":
          settle(msg.req, { ok: true });
          return;
        case "reject": {
          const { type: _t, req, ...reject } = msg;
          settle(req, { ok: false, reject: reject as Reject });
          return;
        }
        case "error":
          settle(msg.req, { ok: false, error: msg.error });
          return;
      }
    };

    const settle = (req: number | null, outcome: Outcome) => {
      if (req === null) {
        return;
      }
      pending.current.get(req)?.resolve(outcome);
      pending.current.delete(req);
    };

    connect();
    return () => {
      closed = true;
      clearTimeout(timer);
      failPending();
      socket.current?.close();
      socket.current = null;
    };
  }, [code, generation]);

  // The whole tournament once per year; `season` messages keep it current.
  const year = state?.year;
  useEffect(() => {
    if (year === undefined) {
      return;
    }
    let cancelled = false;
    api.matches(year).then(
      (season) => {
        if (!cancelled) {
          setMatches(new Map(season.matches.map((m) => [m.id, m])));
        }
      },
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [year]);

  const send = useCallback((command: ClientCommand): Promise<Outcome> => {
    const ws = socket.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      return Promise.resolve({ ok: false, error: "disconnected" });
    }
    const req = nextReq.current++;
    return new Promise((resolve) => {
      pending.current.set(req, { resolve });
      ws.send(JSON.stringify({ req, ...command }));
    });
  }, []);

  const now = useCallback(() => Date.now() + offset.current, []);
  const reconnect = useCallback(() => setGeneration((g) => g + 1), []);

  return { connection, state, matches, send, now, reconnect };
}

/** Re-renders every `ms` while `active`, for countdowns. */
export function useTicker(active: boolean, ms = 250): void {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!active) {
      return;
    }
    const id = setInterval(() => setTick((t) => t + 1), ms);
    return () => clearInterval(id);
  }, [active, ms]);
}
