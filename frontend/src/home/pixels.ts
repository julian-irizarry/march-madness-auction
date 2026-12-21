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

// Each Bayer cell as the fraction a value must pass to round up; and as a brightness nudge.
const STEP = BAYER.map((b) => (b + 0.5) / 16);
const NUDGE = BAYER.map((b) => (b / 16 - 0.47) * 26);

export function pick<T>(pal: T[], v: number, x: number, y: number): T {
  const n = pal.length - 1;
  const f = (v < 0 ? 0 : v > 1 ? 1 : v) * n;
  let i = f | 0;
  if (f - i > STEP[((y & 3) << 2) | (x & 3)]) i++;
  return pal[i > n ? n : i];
}

/** Lights' falloff over a scene, worked out once per position; frames only scale it by the flicker. */
export class Falloff {
  private cache = new Map<string, Float32Array>();
  constructor(
    private w: number,
    private h: number,
    private shape: (dx: number, dy: number, y: number) => number,
  ) {}
  at(x: number, y: number): Float32Array {
    const key = `${x},${y}`;
    let m = this.cache.get(key);
    if (!m) {
      if (this.cache.size > 64) this.cache.clear();
      m = new Float32Array(this.w * this.h);
      for (let py = 0; py < this.h; py++)
        for (let px = 0; px < this.w; px++)
          m[py * this.w + px] = this.shape(px - x, py - y, py);
      this.cache.set(key, m);
    }
    return m;
  }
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

let FLAT: Uint8Array | null = null;
/** Snap a scene to the palette through the dither, darkened toward the edges by `vig`. */
export function quantize(
  c: CanvasRenderingContext2D,
  w: number,
  h: number,
  vig: Float32Array,
): void {
  const L = lut(),
    Q = (FLAT ??= Uint8Array.from(QPAL.flat())),
    img = c.getImageData(0, 0, w, h),
    d = img.data;
  for (let y = 0; y < h; y++) {
    const row = (y & 3) << 2;
    for (let x = 0; x < w; x++) {
      const i = y * w + x,
        o = i * 4,
        off = NUDGE[row | (x & 3)],
        v = vig[i];
      let r = d[o] * v + off,
        g = d[o + 1] * v + off,
        b = d[o + 2] * v + off;
      r = r < 0 ? 0 : r > 255 ? 255 : r;
      g = g < 0 ? 0 : g > 255 ? 255 : g;
      b = b < 0 ? 0 : b > 255 ? 255 : b;
      const q = L[((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)] * 3;
      d[o] = Q[q];
      d[o + 1] = Q[q + 1];
      d[o + 2] = Q[q + 2];
    }
  }
  c.putImageData(img, 0, 0);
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

const GLOW: RGB[] = ["#5e1416", "#aea38a", "#efe6dc"].map(hex);
const outlines = new WeakMap<
  HTMLCanvasElement,
  { edge: [number, number][]; top: [number, number] }
>();

/** The "clue" highlight every page uses on what you can pick: a shimmering outline round the shape in `k`, and a glint over it. */
export function glint(
  p: Pen,
  k: HTMLCanvasElement,
  f: number,
  still: boolean,
): void {
  let o = outlines.get(k);
  if (!o) {
    const w = k.width,
      h = k.height;
    const d = k
      .getContext("2d", { willReadFrequently: true })!
      .getImageData(0, 0, w, h).data;
    const solid = (x: number, y: number) => {
      const i = (y * w + x) * 4;
      return d[i + 3] > 0 && d[i] + d[i + 1] + d[i + 2] > 40;
    };
    const edge: [number, number][] = [];
    let top: [number, number] = [0, h];
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        if (solid(x, y)) {
          if (y < top[1]) top = [x, y];
          continue;
        }
        if (
          solid(x - 1, y) ||
          solid(x + 1, y) ||
          solid(x, y - 1) ||
          solid(x, y + 1)
        )
          edge.push([x, y]);
      }
    o = { edge, top };
    outlines.set(k, o);
  }
  const lv = still ? 0.85 : 0.55 + 0.4 * Math.sin(f * 0.4);
  for (const [x, y] of o.edge) {
    const c = pick(GLOW, lv + (((x + y + f) >> 2) & 1 ? 0.1 : -0.1), x, y);
    p.px(x, y, `rgb(${c[0]},${c[1]},${c[2]})`);
  }
  const s = still ? 2 : [0, 1, 2, 3, 2, 1][Math.floor(f / 3) % 6];
  const gx = o.top[0] + 4,
    gy = o.top[1] - 3;
  if (!s) return;
  for (let i = 1; i <= s; i++)
    for (const [dx, dy] of [
      [i, 0],
      [-i, 0],
      [0, i],
      [0, -i],
    ])
      p.px(gx + dx, gy + dy, i === s ? "#aea38a" : "#efe6dc");
  p.px(gx, gy, "#efe6dc");
}
