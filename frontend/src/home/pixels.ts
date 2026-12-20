// The pixel-art engine the home and lobby scenes share: one palette, a Bayer dither, a pen.
export type RGB = [number, number, number];
export type Pen = ReturnType<typeof pen>;

export const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
export const hex = (h: string): RGB => [
  parseInt(h.slice(1, 3), 16),
  parseInt(h.slice(3, 5), 16),
  parseInt(h.slice(5, 7), 16),
];
export const clamp = (v: number, a: number, b: number) =>
  Math.max(a, Math.min(b, v));

export function pick<T>(pal: T[], v: number, x: number, y: number): T {
  const n = pal.length - 1;
  const f = clamp(v, 0, 1) * n;
  let i = Math.floor(f);
  if ((f - i) * 16 > BAYER[(y & 3) * 4 + (x & 3)] + 0.5) i++;
  return pal[Math.min(n, i)];
}

// The gym floor and its line paint, shared by the home room and the lobby.
export const FLOOR = [
  "#050303",
  "#0d0806",
  "#1a0f09",
  "#2a180d",
  "#3c2312",
  "#523018",
];
export const PAINT = [
  "#0a0807",
  "#1c1812",
  "#322b22",
  "#4e4436",
  "#6e6250",
  "#8e826c",
];

// The palette every scene is dithered to; overlays may also use the two oranges at the end.
export const QPAL = [
  "#070505",
  "#0f0a0a",
  "#181112",
  "#22181a",
  "#2e2123",
  "#3b2a2b",
  "#4d3533",
  "#61423b",
  "#7a5446",
  "#3a3a2e",
  "#58563f",
  "#7e7a5e",
  "#aea38a",
  "#d9cfbd",
  "#efe6dc",
  "#5e1416",
  "#9a2620",
  "#d8392c",
].map(hex);

let LUT: Uint8Array | null = null;
export function lut(): Uint8Array {
  if (LUT) return LUT;
  LUT = new Uint8Array(32768);
  for (let r = 0; r < 32; r++)
    for (let g = 0; g < 32; g++)
      for (let b = 0; b < 32; b++) {
        const R = r * 8 + 4,
          G = g * 8 + 4,
          B = b * 8 + 4;
        let best = 0,
          bd = Infinity;
        QPAL.forEach((q, i) => {
          const dr = R - q[0],
            dg = G - q[1],
            db = B - q[2];
          const d =
            dr * dr * 0.3 +
            dg * dg * 0.59 +
            db * db * 0.11 +
            Math.abs(R - G - (q[0] - q[1])) * 6;
          if (d < bd) {
            bd = d;
            best = i;
          }
        });
        LUT[(r << 10) | (g << 5) | b] = best;
      }
  return LUT;
}

export function rng(seed: number): () => number {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function insets(r: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < r; i++)
    out.push(r - Math.floor(Math.sqrt(r * r - (r - i - 0.5) * (r - i - 0.5))));
  return out;
}

export function inside(
  x: number,
  y: number,
  rx: number,
  ry: number,
  w: number,
  h: number,
  r: number,
): boolean {
  if (x < rx || y < ry || x >= rx + w || y >= ry + h) return false;
  const row = Math.min(y - ry, ry + h - 1 - y);
  if (row >= r) return true;
  const ins = insets(r)[row];
  return x >= rx + ins && x < rx + w - ins;
}

export function pen(c: CanvasRenderingContext2D) {
  const rect = (x: number, y: number, w: number, h: number, col: string) => {
    c.fillStyle = col;
    c.fillRect(x, y, w, h);
  };
  const px = (x: number, y: number, col: string) => rect(x, y, 1, 1, col);
  const rr = (
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    col: string,
  ) => {
    const ins = insets(r);
    c.fillStyle = col;
    for (let i = 0; i < r; i++) {
      c.fillRect(x + ins[i], y + i, w - 2 * ins[i], 1);
      c.fillRect(x + ins[i], y + h - 1 - i, w - 2 * ins[i], 1);
    }
    c.fillRect(x, y + r, w, h - 2 * r);
  };
  const line = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    col: string,
    t = 1,
  ) => {
    const dx = Math.abs(x1 - x0),
      dy = -Math.abs(y1 - y0),
      sx = x0 < x1 ? 1 : -1,
      sy = y0 < y1 ? 1 : -1;
    let e = dx + dy;
    c.fillStyle = col;
    for (;;) {
      c.fillRect(x0, y0, t, t);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * e;
      if (e2 >= dy) {
        e += dy;
        x0 += sx;
      }
      if (e2 <= dx) {
        e += dx;
        y0 += sy;
      }
    }
  };
  const disc = (cx: number, cy: number, r: number, col: string) => {
    c.fillStyle = col;
    for (let y = -r; y <= r; y++) {
      const w = Math.floor(Math.sqrt(r * r - y * y) + 0.5);
      c.fillRect(cx - w, cy + y, 2 * w + 1, 1);
    }
  };
  const sag = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    s: number,
    col: string,
  ) => {
    let last: [number, number] | null = null;
    for (let i = 0; i <= 40; i++) {
      const t = i / 40;
      const x = Math.round(x0 + (x1 - x0) * t),
        y = Math.round(y0 + (y1 - y0) * t + s * 4 * t * (1 - t));
      if (last) line(last[0], last[1], x, y, col, 2);
      last = [x, y];
    }
  };
  return { rect, px, rr, line, disc, sag };
}
