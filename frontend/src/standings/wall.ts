// Where everything sits on the wall, in scene pixels (480x300, shown at 3x).
import { clamp } from "../home/pixels";
import type { Cell, StandingsModel } from "./model";

export const W = 480;
export const H = 300;
export const ROW0 = 44;
export const RH = 4.1;
export const GAP = 4;
export const LX = [8, 58, 98, 132, 160, 186];
export const DOOR = { x: 226, y: 118, w: 28, h: 62 };
export const CHAMP = { x: 240, y: 92 };

export const rowY = (k: number) => ROW0 + k * RH + (k >= 16 ? GAP : 0);

export type Line = {
  region: string;
  side: 0 | 1;
  half: 0 | 1;
  c: number;
  j: number;
  y: number;
  x0: number;
  x1: number;
  cell: Cell | null;
};

export type Wall = {
  lines: Line[];
  at: (region: string, c: number, j: number) => Line | undefined;
  /** The height of the line into the final. */
  f4y: number;
  labels: { name: string; sx: number; sy: number }[];
};

export function buildWall(model: StandingsModel): Wall {
  const lines: Line[] = [];
  model.sides.forEach((pair, side) =>
    pair.forEach((region, half) => {
      const cols = model.bracket[region] ?? [];
      for (let c = 0; c < 5; c++) {
        for (let j = 0; j < 16 >> c; j++) {
          let y = 0;
          for (let k = j << c; k < (j + 1) << c; k++) y += rowY(k + half * 16);
          y /= 1 << c;
          let x0 = LX[c],
            x1 = LX[c + 1];
          if (side) [x0, x1] = [W - x1, W - x0];
          lines.push({
            region,
            side: side as 0 | 1,
            half: half as 0 | 1,
            c,
            j,
            y: Math.round(y),
            x0,
            x1,
            cell: cols[c]?.[j] ?? null,
          });
        }
      }
    }),
  );
  const at = (region: string, c: number, j: number) =>
    lines.find((l) => l.region === region && l.c === c && l.j === j);
  const top = model.sides[0][0],
    bottom = model.sides[0][1];
  const f4y = Math.round(
    ((at(top, 4, 0)?.y ?? 75) + (at(bottom, 4, 0)?.y ?? 145)) / 2,
  );
  const labels = model.sides.flatMap((pair, side) =>
    pair.map((name, half) => ({
      name: name.toUpperCase(),
      sx: side ? W - 146 : 146,
      sy: half ? rowY(16) - 9 : rowY(0) - 9,
    })),
  );
  return { lines, at, f4y, labels };
}

// The glass may rest inside one outline through the corners of the bracket's steps.
export function bracketShape(f4y: number): [number, number][] {
  const top: [number, number][] = [],
    bot: [number, number][] = [];
  for (let c = 0; c < 5; c++) {
    const n = 16 >> c;
    let t = 0,
      b = 0;
    for (let k = 0; k < 1 << c; k++) {
      t += rowY(k);
      b += rowY(16 + (n - 1) * (1 << c) + k);
    }
    t = Math.round(t / (1 << c)) - 5;
    b = Math.round(b / (1 << c)) + 3;
    if (c === 0) {
      top.push([LX[0], t]);
      bot.push([LX[0], b]);
    }
    top.push([LX[c + 1], t]);
    bot.push([LX[c + 1], b]);
  }
  top.push([214, CHAMP.y - 10]);
  bot.push([214, f4y + 2]);
  const mirror = (pts: [number, number][]) =>
    pts
      .slice()
      .reverse()
      .map(([x, y]) => [W - x, y] as [number, number]);
  return top.concat(mirror(top), mirror(bot).reverse(), bot.slice().reverse());
}

function insideShape(shape: [number, number][], x: number, y: number) {
  let inn = false;
  for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) {
    const [xi, yi] = shape[i],
      [xj, yj] = shape[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
      inn = !inn;
  }
  return inn;
}

/** The nearest place inside the outline, and how far away that was. */
export function snapTo(
  shape: [number, number][],
  x: number,
  y: number,
): { x: number; y: number; d: number } {
  if (insideShape(shape, x, y)) return { x, y, d: 0 };
  let best = { x, y, d: Infinity };
  for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) {
    const [ax, ay] = shape[j],
      [bx, by] = shape[i],
      vx = bx - ax,
      vy = by - ay;
    const t = clamp(
      ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy || 1),
      0,
      1,
    );
    const px = ax + vx * t,
      py = ay + vy * t,
      d = Math.hypot(px - x, py - y);
    if (d < best.d) best = { x: px, y: py, d };
  }
  return best;
}

/** Candle positions on the floor between the monitor and the ledger. */
export function candleX(slot: number, n: number): number {
  const step = n > 1 ? Math.min(30, 150 / (n - 1)) : 0;
  const span = step * (n - 1);
  return Math.round(247 - span / 2 + slot * step);
}

/** Wax per point, so the tallest possible candle still fits on the floor. */
export function waxUnit(model: StandingsModel): number {
  const most = Math.max(1, ...model.players.map((p) => p.max));
  return Math.min(3, 60 / most);
}
