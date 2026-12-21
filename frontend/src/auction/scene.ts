// The auction room: a dark concrete wall under one caged lamp, drawn with the shared pixel engine.
import { BAYER, hex, pen, type Pen, pick, type RGB, rng } from "../home/pixels";

export const W = 480;
export const H = 300;

// Materials: each strip pixel names a palette and a level; the lamp lights it per frame.
const PALS: RGB[][] = [
  ["#070505", "#0f0a0a", "#181112", "#22181a", "#2e2123", "#3b2a2b"],
  ["#050303", "#0b0707", "#130e0e", "#1c1515", "#271d1e", "#33272a"],
  ["#070505", "#181112", "#2e2123", "#3b2a2b", "#58563f", "#7e7a5e"],
  ["#0f0a0a", "#2e2123", "#4d3533", "#61423b", "#7a5446", "#9a2620"],
].map((p) => p.map(hex));
const [WALL, FLOOR, METAL, BALL] = [0, 1, 2, 3];

// Where the floor starts and where the lamp hangs when there is no flashlight.
const FLOOR_Y = 236;
const LAMP = { x: 352, y: 56 };
// Views and dark masks kept for reuse: the resting spots plus a few in between.
const KEEP = 16;

function noise(seed: number) {
  const h = (x: number, y: number) => {
    let n = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const v = (x: number, y: number) => {
    const xi = Math.floor(x),
      yi = Math.floor(y),
      fx = x - xi,
      fy = y - yi;
    const sx = fx * fx * (3 - 2 * fx),
      sy = fy * fy * (3 - 2 * fy);
    const a = h(xi, yi) + (h(xi + 1, yi) - h(xi, yi)) * sx;
    const b = h(xi, yi + 1) + (h(xi + 1, yi + 1) - h(xi, yi + 1)) * sx;
    return a + (b - a) * sy;
  };
  return (x: number, y: number) =>
    v(x, y) * 0.5 +
    v(x * 2.1, y * 2.1) * 0.25 +
    v(x * 4.3, y * 4.3) * 0.15 +
    v(x * 9.1, y * 9.1) * 0.1;
}

export class AuctionScene {
  private ctx: CanvasRenderingContext2D;
  /** The wall's full width; wider than the view when you can walk along it. */
  readonly strip: number;
  readonly tall: number;
  private pal: Uint8Array;
  private lvl: Float32Array;
  private built = false;
  private cache = new Map<string, ImageData>();

  /** A flashlight in place of the lamp: where its beam lands on screen. */
  beam: { x: number; y: number } | null = null;
  private darks = new Map<string, HTMLCanvasElement>();
  private lights = new Map<string, Float64Array>();
  private scratch: ImageData | null = null;

  constructor(ctx: CanvasRenderingContext2D, strip = W, tall = H) {
    this.ctx = ctx;
    this.strip = strip;
    this.tall = tall;
    this.pal = new Uint8Array(strip * tall);
    this.lvl = new Float32Array(strip * tall);
    ctx.imageSmoothingEnabled = false;
  }

  /** How much of the lamp reaches a point on screen, with the corners left in the dark. */
  light(x: number, y: number): number {
    if (this.beam) {
      const dx = (x - this.beam.x) / 200,
        dy = (y - this.beam.y) / 125;
      const r = Math.sqrt(dx * dx + dy * dy);
      const pool =
        Math.exp(-r * r * 1.4) + 0.18 * Math.exp(-(((r - 0.92) / 0.09) ** 2));
      return 0.05 + 1.05 * pool;
    }
    const dx = (x - LAMP.x) / 220,
      dy = (y - LAMP.y) / 200;
    const pool = Math.exp(-(dx * dx + dy * dy) * 1.7);
    const ex = Math.abs(x - W / 2) / (W / 2),
      ey = Math.abs(y - H / 2) / (H / 2);
    const vig = 1 - 0.6 * Math.max(0, ex * ex * 0.9 + ey * ey * 0.6 - 0.12);
    return (0.16 + 0.9 * pool) * vig;
  }

  private set(x: number, y: number, pal: number, v: number) {
    if (x < 0 || y < 0 || x >= this.strip || y >= this.tall) return;
    this.pal[y * this.strip + x] = pal;
    this.lvl[y * this.strip + x] = v;
  }

  // Mottled concrete with hairline cracks, a dark seam, then a cracked slab floor.
  private build() {
    if (this.built) return;
    this.built = true;
    const S = this.strip,
      T = this.tall,
      FY = FLOOR_Y + (T - H);
    const big = noise(3),
      fine = noise(11);
    const crack = new Uint8Array(S * T);
    const R = rng(7);
    const walk = (
      x: number,
      y: number,
      n: number,
      dir: number,
      y0: number,
      y1: number,
    ) => {
      for (let i = 0; i < n; i++) {
        x += Math.cos(dir);
        y += Math.sin(dir);
        dir += (R() - 0.5) * 0.9;
        const xi = Math.round(x),
          yi = Math.round(y);
        if (xi < 0 || xi >= S || yi < y0 || yi >= y1) return;
        crack[yi * S + xi] = 1;
        if (R() < 0.04) walk(x, y, n / 3, dir + (R() - 0.5) * 2, y0, y1);
      }
    };
    for (let k = 0; k < Math.round(S / 90); k++)
      walk(
        R() * S,
        18 + R() * (FY - 60),
        30 + R() * 50,
        Math.PI / 2 + (R() - 0.5) * 1.4,
        16,
        FY - 4,
      );
    for (let k = 0; k < Math.round(S / 70); k++)
      walk(
        R() * S,
        FY + 4 + R() * (T - FY - 8),
        40 + R() * 60,
        (R() - 0.5) * 0.8 + (R() < 0.5 ? 0 : Math.PI),
        FY + 2,
        T,
      );
    for (let y = 0; y < T; y++)
      for (let x = 0; x < S; x++) {
        let pal = WALL,
          m: number;
        if (y < FY) {
          m =
            0.55 +
            0.55 * big(x / 70, y / 45) +
            0.25 * (fine(x / 6, y / 6) - 0.5);
          if (y > FY - 5) m *= 0.45 + (FY - y) * 0.08;
          // A damp streak where the pipe sweats.
          const sx = (x % 520) - 352;
          if (
            sx > -9 &&
            sx < 12 &&
            y > 14 &&
            y < 26 + Math.abs(Math.sin(x * 0.7)) * 80
          )
            m *= 0.72;
        } else {
          pal = FLOOR;
          const s = 0.7 + 0.6 * ((y - FY) / (T - FY));
          m =
            0.6 +
            0.45 * big((x - S / 2) / s / 50 + 40, y / 18) +
            0.2 * (fine(x / 5, y / 5) - 0.5);
          if (y < FY + 3) m *= 0.5;
        }
        const i = y * S + x;
        if (crack[i]) m *= 0.35;
        else if (y > 0 && crack[i - S]) m *= 1.25;
        this.pal[i] = pal;
        this.lvl[i] = m;
      }
    this.pipe();
    this.cart(18, FY + 2);
    this.chair(S - 50, FY - 4);
  }

  // A pipe along the ceiling on brackets.
  private pipe() {
    for (let x = 0; x < this.strip; x++)
      for (let y = 8; y < 14; y++)
        this.set(x, y, METAL, [0.5, 0.9, 0.8, 0.6, 0.45, 0.3][y - 8]);
    for (let x = 30; x < this.strip; x += 90)
      for (let y = 0; y < 16; y++)
        for (let k = 0; k < 4; k++)
          this.set(x + k, y, METAL, y < 8 || y > 13 ? 0.45 : 0.75);
  }

  // A cart of old balls in the left corner.
  private cart(x0: number, y0: number) {
    for (let x = x0; x < x0 + 58; x++) {
      this.set(x, y0 + 4, METAL, 0.7);
      this.set(x, y0 + 22, METAL, 0.5);
    }
    for (const dx of [0, 57])
      for (let y = y0 - 10; y < y0 + 26; y++) this.set(x0 + dx, y, METAL, 0.6);
    for (const dx of [4, 53])
      for (let y = y0 + 26; y < y0 + 30; y++) this.set(x0 + dx, y, METAL, 0.35);
    const balls: [number, number][] = [
      [10, 10],
      [24, 12],
      [38, 10],
      [50, 13],
      [17, -2],
      [31, -1],
      [45, 0],
    ];
    for (const [bx, by] of balls)
      for (let y = -6; y <= 6; y++)
        for (let x = -6; x <= 6; x++) {
          if (x * x + y * y > 38) continue;
          const seam = x === 0 || y === 0 || Math.abs(x * x - y * y * 0.6) < 3;
          this.set(
            x0 + bx + x,
            y0 + by + y,
            BALL,
            seam ? 0.15 : 0.75 - (x + y) * 0.04,
          );
        }
  }

  // A folding chair against the wall on the right.
  private chair(x0: number, y0: number) {
    for (let y = y0 - 34; y < y0 + 38; y++) {
      this.set(x0, y, METAL, 0.55);
      this.set(x0 + 26, y, METAL, 0.55);
    }
    for (let x = x0; x < x0 + 27; x++) {
      for (let y = y0 - 34; y < y0 - 22; y++) this.set(x, y, METAL, 0.4);
      for (let y = y0 + 6; y < y0 + 10; y++) this.set(x, y, METAL, 0.65);
    }
  }

  /** The room seen with the view's corner at (`cx`, `cy`) on the wall, lit by the lamp or the beam. */
  /** `passing`: a frame of a glide, drawn into one reused buffer and not kept. */
  private view(cx: number, cy: number, passing: boolean): ImageData {
    const kx = Math.round(cx),
      ky = Math.round(cy),
      b = this.beam;
    const lit = b ? `${Math.round(b.x)},${Math.round(b.y)}` : "";
    const key = `${kx},${ky},${lit}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    this.build();
    // The light on each screen pixel depends only on the beam: worked out once per beam.
    let lm = this.lights.get(lit);
    if (!lm) {
      lm = new Float64Array(W * H);
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) lm[y * W + x] = this.light(x, y);
      if (this.lights.size >= KEEP) this.lights.clear();
      this.lights.set(lit, lm);
    }
    const img = passing
        ? (this.scratch ??= this.ctx.createImageData(W, H))
        : this.ctx.createImageData(W, H),
      d = img.data,
      S = this.strip;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const sx = Math.min(S - 1, Math.max(0, x + kx)),
          sy = Math.min(this.tall - 1, Math.max(0, y + ky)),
          i = sy * S + sx;
        const c = pick(
          PALS[this.pal[i]],
          this.lvl[i] * lm[y * W + x],
          x + kx,
          y + ky,
        );
        const o = (y * W + x) * 4;
        d[o] = c[0];
        d[o + 1] = c[1];
        d[o + 2] = c[2];
        d[o + 3] = 255;
      }
    if (passing) return img;
    if (this.cache.size >= KEEP) this.cache.clear();
    this.cache.set(key, img);
    return img;
  }

  // The caged lamp on its cord; it sways a little.
  private lamp(p: Pen, f: number, still: boolean) {
    const L = LAMP;
    const sway = still ? 0 : Math.round(Math.sin(f * 0.05));
    const lx = L.x + sway;
    for (let y = 0; y < L.y - 12; y++)
      p.px(L.x + Math.round((sway * y) / (L.y - 12)), y, "#2e2123");
    for (let y = 0; y < 10; y++) {
      const half = 4 + y;
      for (let x = -half; x <= half; x++) {
        const edge = Math.abs(x) >= half - 1;
        p.px(
          lx + x,
          L.y - 12 + y,
          edge || x % 4 === 0 || y === 0
            ? "#3b2a2b"
            : y > 6
              ? "#efe6dc"
              : "#22181a",
        );
      }
    }
    for (let x = -3; x <= 3; x++) p.px(lx + x, L.y - 2, "#efe6dc");
    for (let x = -2; x <= 2; x++) p.px(lx + x, L.y - 1, "#d9cfbd");
  }

  // Outside the beam everything drawn on the wall falls into dithered dark.
  private dark(): HTMLCanvasElement | null {
    const b = this.beam;
    if (!b) return null;
    const key = `${Math.round(b.x)},${Math.round(b.y)}`;
    let k = this.darks.get(key);
    if (k) return k;
    k = document.createElement("canvas");
    k.width = W;
    k.height = H;
    const c = k.getContext("2d")!;
    const img = c.createImageData(W, H),
      d = img.data;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const v = Math.min(1, Math.max(0, (this.light(x, y) - 0.12) * 3));
        if (v * 16 >= BAYER[(y & 3) * 4 + (x & 3)] + 0.5) continue;
        const o = (y * W + x) * 4;
        d[o] = 7;
        d[o + 1] = 5;
        d[o + 2] = 5;
        d[o + 3] = 255;
      }
    c.putImageData(img, 0, 0);
    if (this.darks.size >= KEEP) this.darks.clear();
    this.darks.set(key, k);
    return k;
  }

  /** The room from (`cx`, `cy`), its lamp, then `over`, then the dark outside a beam, then the dip if `dim`. */
  draw(
    f: number,
    still: boolean,
    over: () => void,
    cx: number,
    cy: number,
    dim: boolean,
    passing = false,
  ): void {
    this.ctx.putImageData(this.view(cx, cy, passing), 0, 0);
    if (!this.beam) this.lamp(pen(this.ctx), f, still);
    over();
    const dk = this.dark();
    if (dk) this.ctx.drawImage(dk, 0, 0);
    if (dim) {
      this.ctx.fillStyle = "rgba(7,5,5,0.35)";
      this.ctx.fillRect(0, 0, W, H);
    }
  }

  // A rare stutter of the light, every 40 to 90 seconds at about 12 frames a second.
  private nextDip = 480 + Math.floor(Math.random() * 600);
  /** Whether frame `f` falls in a stutter; call once per frame. */
  dipped(f: number): boolean {
    const step = f - this.nextDip;
    if (step < 0) return false;
    const STUTTER = [1, 0, 1, 1, 0, 0, 1];
    if (step >= STUTTER.length) {
      this.nextDip = f + 480 + Math.floor(Math.random() * 600);
      return false;
    }
    return STUTTER[step] === 1;
  }
}
