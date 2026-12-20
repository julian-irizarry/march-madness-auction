// HTTP calls to the server. The session cookie is set by create and join.
import type {
  ApiErrorKind,
  CreateBody,
  ErrorBody,
  Reject,
  Seat,
  SeasonInfo,
  SeasonMatches,
  ServerMessage,
  Settings,
} from "./protocol";

export type Snapshot = Extract<ServerMessage, { type: "snapshot" }>;

export class ApiError extends Error {
  readonly kind: ApiErrorKind | "network";
  readonly reject: Reject | null;

  constructor(kind: ApiErrorKind | "network", reject: Reject | null = null) {
    super(reject ? reject.reason : kind);
    this.kind = kind;
    this.reject = reject;
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      credentials: "same-origin",
      ...init,
      headers: init?.body ? { "Content-Type": "application/json" } : undefined,
    });
  } catch {
    throw new ApiError("network");
  }
  if (response.ok) {
    return (await response.json()) as T;
  }
  const body = (await response.json().catch(() => null)) as
    (ErrorBody & Partial<Reject>) | null;
  const reject = body?.reason ? (body as unknown as Reject) : null;
  throw new ApiError(body?.error ?? "unavailable", reject);
}

const post = <T>(path: string, body: unknown) =>
  call<T>(path, { method: "POST", body: JSON.stringify(body) });

export const api = {
  season: () => call<SeasonInfo>("/season"),
  matches: (year: number) => call<SeasonMatches>(`/seasons/${year}`),
  game: (code: string) => call<Snapshot>(`/games/${code}`),
  create: (name: string, settings?: Settings, practice?: boolean) =>
    post<Seat>("/games", { name, settings, practice } satisfies CreateBody),
  join: (code: string, name: string) =>
    post<Seat>(`/games/${code}/join`, { name }),
};

/** Game codes are six of these, typed in any case. */
export function normalizeCode(input: string): string {
  return input.trim().toUpperCase();
}

export function isGameCode(code: string): boolean {
  return /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/.test(code);
}

export function socketUrl(code: string): string {
  const scheme = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${scheme}//${window.location.host}/api/games/${code}/ws`;
}
