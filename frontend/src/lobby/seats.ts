// Where everyone sits around the centre circle, in scene pixels (480x300, shown at 3x).
export const CX = 240;
export const CY = 172;
export const RX = 136;
export const RY = 58;
export const MAX_PLACES = 16;

export type Place = { a: number; x: number; y: number };

/** Place 0 is the top of the circle, where the host sits; the rest go round clockwise. */
export function placeAt(i: number, n: number): Place {
  const a = -Math.PI / 2 + (i / n) * Math.PI * 2;
  return { a, x: CX + RX * Math.cos(a), y: CY + RY * Math.sin(a) };
}

/** Places after the host's, alternating sides so a small circle stays balanced. */
export function fillOrder(n: number): number[] {
  const out: number[] = [];
  for (let k = 1; out.length < n - 1; k++) {
    out.push(k);
    if (out.length < n - 1) out.push(n - k);
  }
  return out;
}

/**
 * Each player's place. The host takes the top; everyone else wants a place from
 * their id, taking the next free one if it's gone, so nobody moves when someone leaves.
 */
export function seatPlayers(
  ids: number[],
  host: number,
  n: number,
): Map<number, number> {
  const seats = new Map<number, number>();
  const order = fillOrder(n);
  const taken = new Set<number>();
  if (ids.includes(host)) {
    seats.set(host, 0);
    taken.add(0);
  }
  for (const id of [...ids].sort((a, b) => a - b)) {
    if (id === host || order.length === 0) continue;
    const want = (((id - 1) % order.length) + order.length) % order.length;
    for (let k = 0; k < order.length; k++) {
      const place = order[(want + k) % order.length];
      if (!taken.has(place)) {
        seats.set(id, place);
        taken.add(place);
        break;
      }
    }
  }
  return seats;
}

/** Where a seat's name goes, outside the circle beyond its candle, in stage pixels. */
export function labelAt(
  p: Place,
  host: boolean,
): { left: number; top: number } {
  const out = host ? 40 : p.y < CY ? 30 : 26;
  const lx = CX + (RX + 34) * Math.cos(p.a);
  const ly = CY + (RY + out) * Math.sin(p.a) - (p.y < CY ? 8 : -2);
  return { left: Math.round(lx * 3), top: Math.round(ly * 3) };
}

/** The hover box for a seat: its candle and its name together, in stage pixels. */
export function seatBox(p: Place, host: boolean) {
  const { left, top } = labelAt(p, host);
  const cx = p.x * 3;
  const x0 = Math.min(cx - 27, left - 60);
  const x1 = Math.max(cx + 27, left + 60);
  const y0 = Math.min((p.y - 34) * 3, top - 36);
  const y1 = Math.max(p.y * 3 + 9, top + 40);
  return {
    left: Math.round(x0),
    top: Math.round(y0),
    width: Math.round(x1 - x0),
    height: Math.round(y1 - y0),
    labelLeft: Math.round(left - x0),
    labelTop: Math.round(top - y0),
  };
}
