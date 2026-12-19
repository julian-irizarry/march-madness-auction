import { vi } from "vitest";
import { act, renderHook } from "@testing-library/react";

import type { ServerMessage } from "../api/protocol";
import { snapshot } from "./testing";
import { backoff, useGame } from "./useGame";

class MockWebSocket {
  static OPEN = 1;
  static instances: MockWebSocket[] = [];

  url: string;
  readyState = 0;
  sent: unknown[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }

  send(data: string) {
    this.sent.push(JSON.parse(data));
  }

  close() {
    this.readyState = 3;
  }

  open() {
    this.readyState = 1;
    this.onopen?.();
  }

  receive(msg: ServerMessage) {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }

  drop(code = 1006) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
}

const latest = () =>
  MockWebSocket.instances[MockWebSocket.instances.length - 1];

function connected() {
  const hook = renderHook(() => useGame("K7P2QX"));
  act(() => {
    latest().open();
    latest().receive(snapshot());
  });
  return hook;
}

describe("useGame", () => {
  beforeAll(() => {
    Object.defineProperty(globalThis, "WebSocket", {
      configurable: true,
      writable: true,
      value: MockWebSocket,
    });
  });

  beforeEach(() => {
    MockWebSocket.instances = [];
    Object.defineProperty(globalThis, "fetch", {
      configurable: true,
      writable: true,
      value: vi.fn().mockReturnValue(new Promise(() => {})),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("starts from the snapshot and folds events in order", () => {
    const { result } = connected();
    expect(latest().url).toMatch(/\/api\/games\/K7P2QX\/ws$/);
    expect(result.current.connection).toBe("live");

    act(() =>
      latest().receive({
        type: "event",
        seq: 2,
        now: Date.now(),
        event: "player_joined",
        player: 1,
        name: "Dev",
      }),
    );
    expect(result.current.state?.seq).toBe(2);
    expect(result.current.state?.game.players[1]?.name).toBe("Dev");
    expect(result.current.state?.last).toEqual({
      event: "player_joined",
      player: 1,
      name: "Dev",
    });
  });

  it("asks for a fresh snapshot after a gap, and ignores repeats", () => {
    const { result } = connected();
    const joined = {
      type: "event",
      now: Date.now(),
      event: "player_joined",
      player: 1,
      name: "Dev",
    } as const;

    act(() => latest().receive({ ...joined, seq: 1 }));
    expect(result.current.state?.seq).toBe(1);

    act(() => latest().receive({ ...joined, seq: 3 }));
    expect(result.current.state?.seq).toBe(1);
    expect(latest().sent).toEqual([{ cmd: "resync" }]);
  });

  it("resolves commands on their ack or reject", async () => {
    const { result } = connected();

    let start!: Promise<unknown>;
    let bid!: Promise<unknown>;
    act(() => {
      start = result.current.send({ cmd: "start" });
      bid = result.current.send({ cmd: "bid", lot: 0, amount: 5 });
    });
    expect(latest().sent).toEqual([
      { req: 1, cmd: "start" },
      { req: 2, cmd: "bid", lot: 0, amount: 5 },
    ]);

    act(() => {
      latest().receive({ type: "reject", req: 2, reason: "too_low", high: 7 });
      latest().receive({ type: "ack", req: 1, seq: 2 });
    });
    await expect(start).resolves.toEqual({ ok: true });
    await expect(bid).resolves.toEqual({
      ok: false,
      reject: { reason: "too_low", high: 7 },
    });
  });

  it("counts down on the server's clock", () => {
    const { result } = renderHook(() => useGame("K7P2QX"));
    act(() => {
      latest().open();
      latest().receive({ ...snapshot(), now: Date.now() + 60_000 });
    });
    expect(result.current.now() - Date.now()).toBeGreaterThan(59_000);
  });

  it("reconnects after a drop and fails what was in flight", async () => {
    vi.useFakeTimers();
    const { result } = connected();

    let pending!: Promise<unknown>;
    act(() => {
      pending = result.current.send({ cmd: "start" });
      latest().drop();
    });
    await expect(pending).resolves.toEqual({
      ok: false,
      error: "disconnected",
    });
    expect(result.current.connection).toBe("reconnecting");

    act(() => vi.advanceTimersByTime(backoff(0)));
    expect(MockWebSocket.instances).toHaveLength(2);
    act(() => {
      latest().open();
      latest().receive(snapshot(undefined, 4));
    });
    expect(result.current.connection).toBe("live");
    expect(result.current.state?.seq).toBe(4);
  });

  it("stops when the server closes for abuse", () => {
    const { result } = connected();
    act(() => latest().drop(1008));
    expect(result.current.connection).toBe("failed");
  });

  it("closes the socket on unmount", () => {
    const { unmount } = connected();
    const socket = latest();
    unmount();
    expect(socket.readyState).toBe(3);
  });
});
