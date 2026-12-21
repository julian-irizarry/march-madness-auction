// The whole bracket chalked on one long wall; the view pans on rails between its four regions.
import { pen, rng } from "../home/pixels";
import { keysNote, stamp } from "../standings/scene";

export type WallSlot = {
  seed: number;
  name: string;
  owner: string | null;
  price: number | null;
  mine: boolean;
  live: boolean;
  logo: string;
};

/** The two halves of the bracket, each [top region, bottom region]. */
export type Sides = [[string, string], [string, string]];

const SMALL = "8px 'Silkscreen'";
const LX = 100;
const RX = 780;
const COL = 150;
const TY = 62;
const BY = TY + 230;
// A first-round game is a chalk box of two rows; boxes sit PAIR apart.
const STEP = 8;
const PAIR = 21;
const rowY = (top: number, i: number) =>
  top + Math.floor(i / 2) * PAIR + (i % 2) * STEP;
// Later rounds' lines, measured inward from the edge of the names column.
const ROUNDS = [4, 44, 48, 82, 86, 116, 120, 140];

export const WALL_W = RX + 100;
export const WALL_H = 300 + (BY - TY);

/** Which quarter of the wall is lit: left or right side, top or bottom half. */
export type Spot = { side: number; half: number };

export function spotOf(
  sides: Sides | undefined,
  region: string | undefined,
): Spot {
  if (sides && region)
    for (const side of [0, 1])
      for (const half of [0, 1])
        if (sides[side][half] === region) return { side, half };
  return { side: 0, half: 0 };
}

/** Where the view's left and top edges sit on the wall for a quarter. */
export function stop(side: number, half: number): [number, number] {
  return [side ? RX - 378 : 0, half ? BY - TY : 0];
}

/** The view centred on the championship, where the auction opens. */
export const CENTER: [number, number] = [(RX - 378) / 2, (BY - TY) / 2];

/** Team logos, loaded once; `onLoad` runs as each one arrives. */
export function logoCache(onLoad: () => void) {
  const imgs = new Map<string, HTMLImageElement>();
  return (url: string): HTMLImageElement | null => {
    if (!url) return null;
    let img = imgs.get(url);
    if (!img) {
      img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = onLoad;
      img.src = url;
      imgs.set(url, img);
    }
    return img.complete && img.naturalWidth > 0 ? img : null;
  };
}

// "NAME $12" in at most 11 characters: the name gives way, the price never does.
function ownerLabel(s: WallSlot): string {
  const price = s.price === null ? "" : ` $${s.price}`;
  return (
    (s.owner ?? "")
      .toUpperCase()
      .slice(0, 11 - price.length)
      .trimEnd() + price
  );
}

/** A picked line, lit for a moment: a warm wash, a red edge and its name in fresh chalk; `a` from 0 to 1. */
export function drawGlow(
  c: CanvasRenderingContext2D,
  sides: Sides,
  regions: Record<string, WallSlot[]>,
  pick: { region: string; seed: number },
  ox: number,
  oy: number,
  a: number,
) {
  const { side, half } = spotOf(sides, pick.region);
  const slots = regions[pick.region] ?? [];
  const i = slots.findIndex((s) => s.seed === pick.seed);
  if (sides[side][half] !== pick.region || i < 0) return;
  const y = rowY(half ? BY : TY, i) - oy;
  const x0 = (side ? RX - COL - 2 : LX - 2) - ox;
  const w = COL + 5;
  c.save();
  c.globalAlpha = a;
  c.fillStyle = "rgba(216, 57, 44, 0.28)";
  c.fillRect(x0, y - 8, w, 10);
  c.fillStyle = "#d8392c";
  c.fillRect(side ? x0 + w - 1 : x0, y - 8, 1, 10);
  // A red halo: the name a pixel off each way, then white on top.
  const name = slots[i].name.slice(0, 12);
  const nx = (side ? RX - 24 : LX + 24) - ox;
  const align = side ? "right" : undefined;
  for (const [dx, dy] of [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ])
    stamp(c, name, nx + dx, y + dy, SMALL, "#ff5a3c", align);
  stamp(c, name, nx, y, SMALL, "#fff8ee", align);
  c.restore();
}

/** Chalk the bracket: names on the outer edges, rounds running in, the final in the middle. */
export function drawWall(
  c: CanvasRenderingContext2D,
  sides: Sides,
  regions: Record<string, WallSlot[]>,
  logo: (url: string) => HTMLImageElement | null,
) {
  const R = rng(41);
  const { px } = pen(c);
  const bone = (): string =>
    R() < 0.4 ? "#aea38a" : R() < 0.85 ? "#7e7a5e" : "#58563f";
  const red = (): string => (R() < 0.7 ? "#d8392c" : "#9a2620");
  // A chalk line that skips about one dot in eight.
  const chalk = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    ink = bone,
  ) => {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    for (let i = 0; i <= n; i++) {
      if (R() < 0.12) continue;
      const t = n ? i / n : 0;
      px(Math.round(x0 + (x1 - x0) * t), Math.round(y0 + (y1 - y0) * t), ink());
    }
  };
  c.imageSmoothingEnabled = true;
  const ends: number[][] = [[], []];
  sides.forEach((pair, side) =>
    pair.forEach((region, half) => {
      const slots = regions[region] ?? [];
      const top = half ? BY : TY;
      // Left side reads outward-in from LX; the right side is its mirror ending at RX.
      const edge = side ? RX : LX;
      const dir = side ? -1 : 1;
      const at = (d: number) => edge + dir * d;
      slots.forEach((s, i) => {
        const y = rowY(top, i);
        const seed = String(s.seed).padStart(2, "0");
        const ink = s.live ? "#efe6dc" : s.owner ? "#7e7a5e" : "#d9cfbd";
        const name = s.name.slice(0, 12);
        const img = logo(s.logo);
        if (side) {
          stamp(c, seed, RX + 1, y, SMALL, "#d8392c", "right");
          if (img) c.drawImage(img, RX - 22, y - 7, 8, 8);
          stamp(c, name, RX - 24, y, SMALL, ink, "right");
          if (s.owner && !s.live)
            stamp(c, ownerLabel(s), RX - COL, y, SMALL, "#7e7a5e");
        } else {
          stamp(c, seed, LX, y, SMALL, "#d8392c");
          if (img) c.drawImage(img, LX + 14, y - 7, 8, 8);
          stamp(c, name, LX + 24, y, SMALL, ink);
          if (s.owner && !s.live)
            stamp(c, ownerLabel(s), LX + COL + 1, y, SMALL, "#7e7a5e", "right");
        }
        // Yours: a red chalk mark just outside the box, beside the row.
        if (s.mine && !s.live)
          for (let dy = -6; dy <= 0; dy++)
            for (let dx = 0; dx < 3; dx++)
              if (R() > 0.15) px(at(-9 + dx), y + dy, red());
      });
      // A box around each game; the one on the block is chalked in red.
      for (let k = 0; k < slots.length; k += 2) {
        const y0 = rowY(top, k) - 8,
          y1 = rowY(top, k + 1) + 3;
        const live = slots[k].live || slots[k + 1]?.live;
        const ink = live ? red : bone;
        chalk(at(-3), y0, at(COL + 3), y0, ink);
        chalk(at(-3), y1, at(COL + 3), y1, ink);
        chalk(at(-3), y0, at(-3), y1, ink);
        chalk(at(COL + 3), y0, at(COL + 3), y1, ink);
      }
      // Each game's box feeds a round-two line; later rounds join pairs of lines.
      let ys: number[] = [];
      for (let k = 0; k < slots.length; k += 2) {
        const mid = Math.round((rowY(top, k) - 8 + rowY(top, k + 1) + 3) / 2);
        chalk(at(COL + 3), mid, at(COL + ROUNDS[1]), mid);
        ys.push(mid);
      }
      for (let r = 1; r < 4 && ys.length > 1; r++) {
        const from = COL + ROUNDS[r * 2],
          to = COL + ROUNDS[r * 2 + 1];
        const next: number[] = [];
        for (let i = 0; i + 1 < ys.length; i += 2) {
          const a = ys[i],
            b = ys[i + 1],
            mid = Math.round((a + b) / 2);
          chalk(at(from), a, at(from), b);
          chalk(at(from), mid, at(to), mid);
          next.push(mid);
        }
        ys = next;
      }
      ends[side].push(ys[0] ?? top);
    }),
  );
  // The final four: each half's winners meet, then the two halves meet at the ring.
  const cx = (LX + RX) / 2;
  const mid = Math.round((ends[0][0] + ends[0][1]) / 2);
  for (const side of [0, 1]) {
    const x = side ? RX - COL - ROUNDS[7] : LX + COL + ROUNDS[7];
    const to = side ? cx + 14 : cx - 14;
    const [a, b] = ends[side];
    const join = x + (side ? -8 : 8);
    chalk(x, a, join, a);
    chalk(x, b, join, b);
    chalk(join, a, join, b);
    chalk(join, mid, to, mid);
  }
  for (let a = 0; a < 90; a++) {
    const t = (a / 90) * Math.PI * 2;
    if (R() > 0.15)
      px(
        Math.round(cx + 13 * Math.cos(t)),
        Math.round(mid + 8 * Math.sin(t)),
        R() < 0.7 ? "#9a2620" : "#5e1416",
      );
  }
  // Under each region, the same chalked keys-or-mouse hint as the standings wall.
  const hint: [number, number, string][] = [];
  sides.forEach((pair, side) =>
    pair.forEach((_, half) =>
      keysNote(
        hint,
        bone,
        R,
        side ? RX - 24 : LX + 1,
        (half ? BY : TY) + 8 * PAIR + 2,
      ),
    ),
  );
  for (const [x, y, col] of hint) px(x, y, col);
  c.font = SMALL;
  const ff = "FINAL FOUR";
  stamp(
    c,
    ff,
    Math.round(cx - c.measureText(ff).width / 2),
    mid - 14,
    SMALL,
    "#7e7a5e",
  );
}
