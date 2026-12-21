// The lobby: a séance circle of candles on center court, drawn at 480x300 and shown at 3x.
import {
  BAYER,
  clamp,
  FLOOR,
  glint,
  hex,
  inside,
  lut,
  PAINT,
  pen,
  type Pen,
  pick,
  QPAL,
  type RGB,
  rng,
} from "../home/pixels";
import { CX, CY, MAX_PLACES, placeAt, RX, RY } from "./seats";

export const W = 480;
export const H = 300;

/** A lit candle: who holds the place. */
export type Lit = { place: number; host: boolean };

/** What the page tells the scene each frame. */
export type LobbyView = {
  still: boolean;
  places: number;
  lit: Lit[];
  /** The clue highlight: the clipboard or the matchbox. */
  hot: "clip" | "match" | null;
  /** A place whose flame gutters, as if about to be snuffed. */
  gutter: number | null;
  /** The start countdown on `Date.now()`: the light goes a notch at a time, to black. */
  countdown: { from: number; to: number } | null;
};

type Shape = {
  w: number;
  h: number;
  stub: number;
  top: number[];
  drips: { col: number; len: number }[];
  ph: number;
};
type Flame = {
  x: number;
  y: number;
  s: number;
  ph: number;
  host: boolean;
  gutter: boolean;
};

const FLAME = ["#fff6d0", "#ffd25a", "#ff8a1e", "#d8392c"];
// Frames: the match burns over 40, smoke rises over 40.
const STRIKE = 40;
// The countdown: the flames leap this much brighter, then COUNT_FROM numbers take them to black.
const FLARE_LIGHT = 1.9;
export const COUNT_FROM = 3;
const SMOKE = 40;

// Things nearer the bottom are nearer the camera.
const depth = (y: number) => 0.78 + 0.5 * (y / 300);
const lit = (x: number, y: number) =>
  clamp(1 - Math.hypot((x - 240) / 300, (y - 172) / 190), 0, 1);
const rgb = (c: RGB) => `rgb(${c[0]},${c[1]},${c[2]})`;

// The candles' light through the countdown: they leap up, then lose a notch on each number,
// guttering as it drops, to black at the end. 1 without a countdown.
function lightOf(v: LobbyView, f: number): number {
  const cd = v.countdown;
  if (!cd) return 1;
  const now = Date.now(),
    ms = cd.to - now;
  if (ms <= 0) return 0;
  const counted = COUNT_FROM * 1000;
  if (ms > counted)
    return v.still
      ? FLARE_LIGHT
      : 1 + (FLARE_LIGHT - 1) * Math.min(1, (now - cd.from) / 300);
  const k = Math.ceil(ms / 1000),
    level = k / COUNT_FROM;
  if (v.still) return level;
  const flared = cd.to - cd.from > counted;
  const prev =
    k === COUNT_FROM ? (flared ? FLARE_LIGHT : 1) : (k + 1) / COUNT_FROM;
  const since = k * 1000 - ms;
  const eased = level + (prev - level) * Math.exp(-since / 140);
  return since < 220 && f & 1 ? eased * 0.55 : eased;
}

// How far the flames have leapt, 0 to 1: they surge as the countdown starts and fall back on its first number.
function surgeOf(v: LobbyView, f: number): number {
  const cd = v.countdown;
  if (!cd) return 0;
  const now = Date.now(),
    ms = cd.to - now,
    counted = COUNT_FROM * 1000;
  if (ms <= 0 || cd.to - cd.from <= counted) return 0;
  if (ms > counted)
    return v.still
      ? 1
      : Math.min(1, (now - cd.from) / 250) * (0.88 + 0.12 * Math.sin(f * 1.3));
  return v.still ? 0 : Math.exp(-(counted - ms) / 110);
}

function layer(w = W, h = H): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const k = document.createElement("canvas");
  k.width = w;
  k.height = h;
  return [k, k.getContext("2d", { willReadFrequently: true })!];
}

function candleShape(i: number): Shape {
  const R = rng(i * 97 + 3);
  const w = 8;
  // Melted lower on one side, with a notch or two bitten out of the rim.
  const slant = (R() < 0.5 ? -1 : 1) * (2 + R() * 4);
  const top = Array.from({ length: w }, (_, k) => {
    const t = k / (w - 1);
    return Math.max(
      0,
      Math.round(
        (slant > 0 ? t : 1 - t) ** 1.6 * Math.abs(slant) +
          (R() < 0.25 ? 1 + Math.floor(R() * 2) : 0),
      ),
    );
  });
  const drips = [];
  for (let k = 0; k < 3 + Math.floor(R() * 3); k++)
    drips.push({
      col: Math.floor(R() * (w + 2)) - 1,
      len: 2 + Math.floor(R() * 9),
    });
  return {
    w,
    h: 9 + Math.floor(R() * 14),
    stub: 4 + Math.floor(R() * 4),
    top,
    drips,
    ph: R() * 6.28,
  };
}

/** The rules sheet up close: a clipboard with a stained, ruled page and a pencilled play. */
export function drawRulesSheet(c: CanvasRenderingContext2D): void {
  const p = pen(c),
    R = rng(91),
    [x0, y0, w, h, u] = [0, 6, 150, 184, 2];
  const light = (x: number, y: number) =>
    clamp(1 - Math.hypot((x - 150) / 260, y / 260), 0, 1);
  const BOARD = ["#22181a", "#2e2123", "#3b2a2b", "#4d3533", "#61423b"].map(
    hex,
  );
  const PAPER = ["#61423b", "#7e7a5e", "#aea38a", "#d9cfbd", "#efe6dc"].map(
    hex,
  );
  c.clearRect(0, 0, 150, 190);
  for (let y = y0; y < y0 + h; y++)
    for (let x = x0; x < x0 + w; x++) {
      if (!inside(x, y, x0, y0, w, h, 3)) continue;
      const grain = (x * 7 + (y >> 1) * 3) % 11 < 2 ? -0.1 : 0;
      p.px(x, y, rgb(pick(BOARD, 0.22 + light(x, y) * 0.7 + grain, x, y)));
    }
  p.rect(x0 + 3, y0, w - 6, 1, "#7a5446");
  const px0 = x0 + 3 * u + 1,
    py0 = y0 + 6 * u,
    pw = w - 2 * (3 * u + 1),
    ph = h - 8 * u;
  for (let y = py0; y < py0 + ph; y++)
    for (let x = px0; x < px0 + pw; x++) {
      let v = 0.52 + light(x, y) * 0.5;
      if (y > py0 + 14 && (y - py0) % 8 === 0) v -= 0.16;
      p.px(x, y, rgb(pick(PAPER, v, x, y)));
    }
  p.rect(px0 + pw, py0 + 2, 1, ph, "#22181a");
  // A rusty clip.
  const cw = Math.round(w * 0.36),
    cx = x0 + Math.round((w - cw) / 2),
    cy = y0 - 3 * u,
    ch = 5 * u + 4;
  p.rr(cx, cy, cw, ch, 2, "#070505");
  p.rr(cx + 1, cy + 1, cw - 2, ch - 2, 2, "#58563f");
  p.rect(cx + 3, cy + 1, cw - 6, 1, "#aea38a");
  for (let i = 0; i < 32; i++)
    p.px(
      cx + 1 + Math.floor(R() * (cw - 2)),
      cy + 1 + Math.floor(R() * (ch - 2)),
      R() < 0.5 ? "#8a4a28" : "#61423b",
    );
  p.rect(cx + 4, cy + ch - 4, 2, 2, "#22181a");
  p.rect(cx + cw - 6, cy + ch - 4, 2, 2, "#22181a");
  // A ring where something wet was set down, and a thumbprint.
  const rx = px0 + Math.round(pw * 0.26),
    ry = py0 + Math.round(ph * 0.8);
  for (let t = 0; t < 120; t++) {
    const a = (t / 120) * Math.PI * 2,
      r = 13 + (R() - 0.5) * 1.2;
    if (R() < 0.8)
      p.px(
        Math.round(rx + r * Math.cos(a)),
        Math.round(ry + r * 0.8 * Math.sin(a)),
        R() < 0.7 ? "#5e1416" : "#9a2620",
      );
  }
  const fx = px0 + Math.round(pw * 0.7),
    fy = py0 + 10;
  for (let y = -6; y <= 6; y++)
    for (let x = -4; x <= 4; x++)
      if (
        (x / 4) ** 2 + (y / 6) ** 2 <= 1 &&
        Math.round(Math.hypot(x, y * 0.8)) & 1
      )
        p.px(fx + x, fy + y, "#9a2620");
  // A coach's play in pencil, one arrow gone over in red.
  const by = py0 + Math.round(ph * 0.72),
    PEN = "#7e7a5e";
  const O = (x: number, y: number) => {
    for (let a = 0; a < 16; a++)
      p.px(
        x + Math.round(3 * Math.cos((a / 16) * 6.28)),
        y + Math.round(3 * Math.sin((a / 16) * 6.28)),
        PEN,
      );
  };
  const X = (x: number, y: number) => {
    p.line(x - 2, y - 2, x + 2, y + 2, PEN);
    p.line(x - 2, y + 2, x + 2, y - 2, PEN);
  };
  O(66, by);
  O(82, by + 14);
  O(100, by + 4);
  X(72, by + 22);
  X(92, by + 26);
  X(110, by + 16);
  p.line(69, by + 2, 80, by + 11, PEN);
  p.line(103, by + 6, 118, by + 18, PEN);
  p.line(85, by + 16, 120, by + 24, "#9a2620");
  p.line(118, by + 21, 121, by + 24, "#9a2620");
  p.line(117, by + 26, 121, by + 24, "#9a2620");
}

export class LobbyScene {
  private readonly c: CanvasRenderingContext2D;
  private readonly shapes = Array.from({ length: MAX_PLACES }, (_, i) =>
    candleShape(i),
  );
  private floorData?: { mat: Float32Array; paint: Uint8Array };
  private vig?: Float32Array;
  private sprites: Partial<
    Record<"props" | "chalk" | "clip" | "match", HTMLCanvasElement>
  > = {};
  private auctioneerData?: Uint8ClampedArray;
  private matchHead: [number, number] = [0, 0];
  private was = new Set<number>();
  private smoke = new Map<number, number>();
  private strikeLeft = 0;
  private light = 1;
  private surge = 0;
  private places = MAX_PLACES;

  constructor(c: CanvasRenderingContext2D) {
    this.c = c;
    c.imageSmoothingEnabled = false;
  }

  /** Strike the match: sparks and a flame; the candles answer when the countdown starts. */
  strike(still: boolean): void {
    if (!still) this.strikeLeft = STRIKE;
  }

  draw(f: number, v: LobbyView): void {
    const c = this.c,
      p = pen(c),
      still = v.still;
    if (v.places !== this.places) {
      this.places = v.places;
      this.sprites.chalk = undefined;
      this.was.clear();
      this.smoke.clear();
    }
    // A candle that just went out smokes.
    const now = new Set(v.lit.map((l) => l.place));
    for (const place of this.was) if (!now.has(place)) this.smoke.set(place, f);
    for (const place of now) this.smoke.delete(place);
    this.was = now;
    this.light = lightOf(v, f);
    this.surge = surgeOf(v, f);

    this.floor(f, v);
    this.quantize();
    c.drawImage(this.chalk(), 0, 0);
    c.drawImage(this.clip(), 0, 0);
    c.drawImage(this.matchbox(), 0, 0);
    if (v.hot)
      glint(p, v.hot === "clip" ? this.clip() : this.matchbox(), f, still);
    this.auctioneer(p, f, still);

    const flames: Flame[] = [];
    const smokes: { x: number; y: number; age: number }[] = [];
    const hosts = new Map(v.lit.map((l) => [l.place, l.host]));
    const order = Array.from({ length: v.places }, (_, i) => ({
      i,
      ...placeAt(i, v.places),
    })).sort((a, b) => a.y - b.y);
    for (const s of order) {
      const on = hosts.has(s.i),
        host = hosts.get(s.i) ?? false;
      const tip = this.candle(p, this.shapes[s.i % MAX_PLACES], s, on, host);
      if (on)
        flames.push({
          ...tip,
          ph: v.countdown === null ? this.shapes[s.i % MAX_PLACES].ph : 0,
          host,
          gutter: v.gutter === s.i,
        });
      else if (this.smoke.has(s.i)) {
        const age = still ? 6 : f - this.smoke.get(s.i)!;
        if (age < SMOKE) smokes.push({ ...tip, age });
      }
    }
    this.strikeFx(p, f, v.hot === "match");
    for (const s of smokes)
      for (let k = 0; k < 14; k++) {
        const yy = s.y - 2 - k - Math.floor(s.age / 2);
        const xx = s.x + Math.round(Math.sin((k + s.age) * 0.5) * (1 + k / 6));
        if (k * 3 < SMOKE - s.age) p.px(xx, yy, k < 5 ? "#7e7a5e" : "#3b2a2b");
      }
    if (this.light > 0.1) for (const fl of flames) this.flame(p, fl, f, still);
    this.fade(1 - this.light);
  }

  private floor(f: number, v: LobbyView): void {
    const { mat, paint } = this.floorMap();
    const boost = this.light;
    const lights = v.lit.map((l) => {
      const s = placeAt(l.place, v.places),
        ph = v.countdown === null ? this.shapes[l.place % MAX_PLACES].ph : 0;
      const fl = v.still
        ? 1
        : 1 + 0.14 * Math.sin(f * 0.9 + ph) + 0.08 * Math.sin(f * 2.3 + ph * 3);
      return { x: s.x, y: s.y, k: fl * boost * (l.host ? 1.15 : 1) };
    });
    // A full circle shouldn't blind: the light is shared out.
    const share = 1 / Math.sqrt(Math.max(1, lights.length / 4));
    const img = this.c.createImageData(W, H),
      d = img.data;
    const FA = FLOOR.map(hex),
      PA = PAINT.map(hex);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        let b = 0.025;
        for (const L of lights) {
          const dx = (x - L.x) / 54,
            dy = (y - L.y) / 25;
          b += (L.k * share * 0.5) / (1 + dx * dx + dy * dy);
        }
        const i = y * W + x;
        const col = pick(paint[i] ? PA : FA, Math.min(1, b * mat[i]), x, y),
          o = i * 4;
        d[o] = col[0];
        d[o + 1] = col[1];
        d[o + 2] = col[2];
        d[o + 3] = 255;
      }
    this.c.putImageData(img, 0, 0);
    this.c.drawImage(this.props(), 0, 0);
  }

  // Planks, board ends, the painted circle and a short stretch of the half-court line.
  private floorMap() {
    if (this.floorData) return this.floorData;
    const mat = new Float32Array(W * H),
      paint = new Uint8Array(W * H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const fx = (x - 240) / depth(y),
          plank = Math.floor(fx / 9),
          fr = fx / 9 - plank;
        const run = y + ((plank * 41) & 127);
        const hsh =
          ((plank * 73856093) ^ (Math.floor(run / 128) * 19349663)) >>> 0;
        let m = 0.8 + (hsh % 100) / 450;
        if (fr < 0.1) m *= 0.45;
        if (run % 128 === 0) m *= 0.5;
        const e = Math.hypot((x - CX) / RX, (y - CY) / RY);
        const ring = Math.abs(e - 1) < 0.022 || Math.abs(e - 0.34) < 0.032;
        const half =
          Math.abs(y - CY) < 1 && e > 0.34 && Math.abs(x - CX) < RX * 1.3;
        const worn = (hsh >> 5) % 5 === 0 || (x * 31 + y * 17) % 13 < 3;
        paint[y * W + x] = (ring || half) && !worn ? 1 : 0;
        mat[y * W + x] = m;
      }
    return (this.floorData = { mat, paint });
  }

  // A deflated ball at the edge of the light, and spent matches by the host's candle.
  private props(): HTMLCanvasElement {
    if (this.sprites.props) return this.sprites.props;
    const [k, c] = layer(),
      p = pen(c);
    const bx = 446,
      by = 104;
    for (let y = -7; y <= 5; y++)
      for (let x = -9; x <= 9; x++) {
        if ((x / 9) ** 2 + (y / 7) ** 2 > 1) continue;
        if (((x - 2) / 4) ** 2 + ((y + 7) / 3) ** 2 < 1) continue;
        const n = (x * 0.7 - y) / 10;
        let col = n > 0.4 ? "#61423b" : n > -0.2 ? "#3b2a2b" : "#22181a";
        if (
          y === Math.round((x * x) / 40) - 1 ||
          x === Math.round((y * y) / 20) - 1
        )
          col = "#0f0a0a";
        p.px(bx + x, by + y, col);
      }
    for (const [x0, y0, x1, y1] of [
      [262, 116, 270, 119],
      [258, 121, 264, 118],
      [266, 123, 273, 123],
    ]) {
      p.line(x0, y0, x1, y1, "#3a3a2e");
      p.px(x0, y0, "#0f0a0a");
    }
    return (this.sprites.props = k);
  }

  // Red chalk: a double ring, runes between the places, a pentagram pointing at the host.
  private chalk(): HTMLCanvasElement {
    if (this.sprites.chalk) return this.sprites.chalk;
    const [k, c] = layer(),
      p = pen(c),
      R = rng(41);
    // No chalk under the code, so it stays readable.
    const clear = (x: number, y: number) =>
      x > 176 && x < 304 && y > 152 && y < 190;
    const dot = (x: number, y: number, faint: 0 | 1 | 2) => {
      if (clear(x, y)) return;
      const r = R();
      if (r < [0.2, 0.35, 0.55][faint]) return;
      p.px(x, y, r < [0.7, 0.85, 0.93][faint] ? "#5e1416" : "#9a2620");
    };
    const ring = (scale: number, gaps: number, faint: 0 | 1) => {
      for (let t = 0; t < 1000; t++) {
        const a = (t / 1000) * Math.PI * 2;
        if (Math.sin(a * gaps + scale * 9) > 0.94) continue;
        const wob = scale + Math.sin(a * 5) * 0.008 + (R() - 0.5) * 0.01;
        dot(
          Math.round(CX + RX * wob * Math.cos(a)),
          Math.round(CY + RY * wob * Math.sin(a)),
          faint,
        );
      }
    };
    ring(0.88, 3, 0);
    ring(0.81, 4, 1);
    const at = (a: number, sc: number) => [
      CX + RX * sc * Math.cos(a),
      CY + RY * sc * Math.sin(a),
    ];
    const RUNES = [
      ["010", "111", "010"],
      ["101", "010", "101"],
      ["110", "010", "011"],
      ["111", "101", "100"],
      ["011", "110", "010"],
      ["100", "111", "001"],
    ];
    for (let i = 0; i < this.places; i++) {
      const [x, y] = at(
        -Math.PI / 2 + ((i + 0.5) / this.places) * Math.PI * 2,
        0.845,
      );
      RUNES[i % RUNES.length].forEach((row, gy) =>
        [...row].forEach((bit, gx) => {
          if (bit === "1" && R() > 0.15)
            p.px(
              Math.round(x) + gx - 1,
              Math.round(y) + gy - 1,
              R() < 0.5 ? "#5e1416" : "#9a2620",
            );
        }),
      );
    }
    const pts = Array.from({ length: 5 }, (_, i) =>
      at(-Math.PI / 2 + (i / 5) * Math.PI * 2, 0.81),
    );
    for (let i = 0; i < 5; i++) {
      const [x0, y0] = pts[i],
        [x1, y1] = pts[(i + 2) % 5];
      const n = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 1.4);
      for (let j = 0; j <= n; j++) {
        const t = j / n;
        if (Math.sin(t * 23 + i) > 0.9) continue;
        dot(Math.round(x0 + (x1 - x0) * t), Math.round(y0 + (y1 - y0) * t), 2);
      }
    }
    return (this.sprites.chalk = k);
  }

  // The rules: a clipboard lying flat on the floor, squashed like the circle and turned a little.
  private clip(): HTMLCanvasElement {
    if (this.sprites.clip) return this.sprites.clip;
    const [k, c] = layer(),
      p = pen(c),
      R = rng(77);
    const ox = 72,
      oy = 262,
      BW = 56,
      BH = 76,
      K = 0.45,
      cs = Math.cos(-0.35),
      sn = Math.sin(-0.35);
    const uv = (x: number, y: number) => {
      const dx = x - ox,
        dy = (y - oy) / K;
      return [dx * cs + dy * sn + BW / 2, -dx * sn + dy * cs + BH / 2];
    };
    const on = (x: number, y: number) => {
      const [u, v] = uv(x, y);
      return u >= 0 && u < BW && v >= 0 && v < BH;
    };
    const BOARD = ["#22181a", "#2e2123", "#3b2a2b", "#4d3533", "#61423b"].map(
      hex,
    );
    const PAPER = ["#4d3533", "#61423b", "#7e7a5e", "#aea38a", "#d9cfbd"].map(
      hex,
    );
    const METAL = ["#22181a", "#3a3a2e", "#58563f", "#7e7a5e"].map(hex);
    const ink = Array.from({ length: 5 }, () => [
      6 + Math.floor(R() * 10),
      4 + Math.floor(R() * 6),
      30 + Math.floor(R() * 8),
    ]);
    for (let y = 225; y < H; y++)
      for (let x = 20; x < 130; x++) {
        if (!on(x, y)) {
          if (on(x - 2, y - 2)) p.px(x, y, "#070505");
          else if (on(x, y - 1)) p.px(x, y, "#140c0c");
          continue;
        }
        const [u, v] = uv(x, y),
          L = lit(x, y);
        const fu = Math.floor(u),
          fv = Math.floor(v);
        if (fu >= 18 && fu < 38 && fv >= 2 && fv < 12) {
          p.px(x, y, rgb(pick(METAL, (fv < 4 ? 0.9 : 0.55) + L * 0.3, x, y)));
          if (R() < 0.18) p.px(x, y, R() < 0.5 ? "#8a4a28" : "#61423b");
          continue;
        }
        if (fu < 4 || fu >= BW - 4 || fv < 8 || fv >= BH - 3) {
          const grain = (fu * 7 + fv * 3) % 11 < 2 ? -0.12 : 0;
          p.px(x, y, rgb(pick(BOARD, 0.25 + L * 0.9 + grain, x, y)));
          continue;
        }
        const ruled = fv > 20 && (fv - 20) % 7 === 0;
        p.px(
          x,
          y,
          rgb(pick(PAPER, ruled ? 0.25 + L * 0.5 : 0.45 + L * 0.7, x, y)),
        );
        // Pencilled title and entries.
        if (fv >= 12 && fv < 16 && fu > 7 && fu < 34 && R() < 0.55)
          p.px(x, y, "#22181a");
        const row = Math.floor((fv - 21) / 7),
          inRow = (fv - 21) % 7;
        if (row >= 0 && row < 5 && inRow >= 3 && inRow < 6) {
          const [a1, a2, b1] = ink[row];
          if (
            ((fu > 7 && fu < 7 + a1 * 1.4) || (fu > b1 && fu < b1 + a2)) &&
            R() < 0.6
          )
            p.px(x, y, "#3b2a2b");
        }
        // A blood ring and a thumbprint.
        if (Math.abs(Math.hypot(u - 38, v - 62) - 6) < 0.9 && R() < 0.8)
          p.px(x, y, R() < 0.6 ? "#5e1416" : "#9a2620");
        const tp = Math.hypot((u - 45) / 3, (v - 16) / 4);
        if (tp < 1 && Math.round(tp * 5) & 1) p.px(x, y, "#9a2620");
      }
    return (this.sprites.clip = k);
  }

  // The start button: a matchbox tossed on the floor, drawer half out, a loose match in front.
  private matchbox(): HTMLCanvasElement {
    if (this.sprites.match) return this.sprites.match;
    const [k, c] = layer(),
      p = pen(c);
    const K = 0.45,
      cs = Math.cos(0.24),
      sn = Math.sin(0.24),
      cx = 412,
      cy = 264 / K;
    const toS = (a: number, b: number, h: number) => [
      cx + a * cs - b * sn,
      (cy + a * sn + b * cs) * K - h,
    ];
    const toL = (x: number, y: number, h: number) => {
      const fx = x - cx,
        fy = (y + h) / K - cy;
      return [fx * cs + fy * sn, -fx * sn + fy * cs];
    };
    const COVER = ["#2e2123", "#5e1416", "#9a2620", "#d8392c"].map(hex);
    const CARD = ["#22181a", "#3b2a2b", "#61423b", "#7e7a5e", "#aea38a"].map(
      hex,
    );
    const put = (x: number, y: number, ramp: RGB[], v: number) => {
      x = Math.round(x);
      y = Math.round(y);
      p.px(x, y, rgb(pick(ramp, v, x, y)));
    };
    const L = 54,
      BW = 30,
      BH = 9,
      dA0 = -L / 2 - 20,
      dA1 = L / 2 - 20;
    const inBox = (a: number, b: number, a0: number, a1: number, w: number) =>
      a >= a0 && a <= a1 && Math.abs(b) <= w;
    const face = (
      a0: number,
      b0: number,
      a1: number,
      b1: number,
      h0: number,
      h1: number,
      paint: (x: number, y: number, t: number, h: number) => void,
    ) => {
      const len = Math.hypot(a1 - a0, b1 - b0),
        n = Math.ceil(len * 2);
      for (let i = 0; i <= n; i++)
        for (let h = h0; h <= h1; h += 0.5) {
          const t = i / n,
            [x, y] = toS(a0 + (a1 - a0) * t, b0 + (b1 - b0) * t, h);
          paint(x, y, t * len, h);
        }
    };
    const scan = (
      h: number,
      test: (a: number, b: number) => boolean,
      paint: (x: number, y: number, a: number, b: number) => void,
    ) => {
      for (let y = 225; y < H; y++)
        for (let x = 340; x < 475; x++) {
          const [a, b] = toL(x, y, h);
          if (test(a, b)) paint(x, y, a, b);
        }
    };
    for (let y = 225; y < H; y++)
      for (let x = 340; x < 475; x++) {
        const [a, b] = toL(x - 2, y - 1, 0);
        if (inBox(a, b, dA0, L / 2, BW / 2)) p.px(x, y, "#070505");
      }
    // The drawer: its back wall's inside, the matches, then its front wall and rim.
    face(dA0, -BW / 2 + 1, dA1, -BW / 2 + 1, 2, BH - 1, (x, y) =>
      put(x, y, CARD, 0.15 + lit(x, y) * 0.3),
    );
    const rows = [-11, -7, -3, 1, 5, 9];
    scan(
      2,
      (a, b) => inBox(a, b, dA0 + 1, dA1, BW / 2 - 2),
      (x, y, a, b) => {
        const r = rows.find((r) => Math.abs(b - r) < 1.6);
        if (r === undefined) return put(x, y, CARD, 0.05 + lit(x, y) * 0.2);
        if (a < dA0 + 4 + (((r + 11) / 4) & 1) * 1.5)
          p.px(x, y, Math.abs(b - r) < 0.7 ? "#d8392c" : "#9a2620");
        else put(x, y, CARD, (r < -5 ? 0.75 : 0.6) + lit(x, y) * 0.2);
      },
    );
    face(dA0, BW / 2 - 1, dA1, BW / 2 - 1, 0, BH - 1, (x, y) =>
      put(x, y, CARD, 0.3 + lit(x, y) * 0.5),
    );
    face(dA0, -BW / 2 + 1, dA0, BW / 2 - 1, BH - 1, BH - 1, (x, y) =>
      put(x, y, CARD, 0.75 + lit(x, y) * 0.3),
    );
    face(dA0, BW / 2 - 1, dA1, BW / 2 - 1, BH - 1, BH - 1, (x, y) =>
      put(x, y, CARD, 0.75 + lit(x, y) * 0.3),
    );
    // The sleeve: the striker, scratched where matches were struck, its end, then the lid.
    const grit = (t: number, h: number) => {
      const g =
        Math.sin(Math.round(t) * 12.9898 + Math.round(h * 2) * 78.233) *
        43758.5;
      return g - Math.floor(g);
    };
    face(-L / 2, BW / 2, L / 2, BW / 2, 0, BH, (x, y, t, h) => {
      if (h < 1 || h > BH - 1) return put(x, y, COVER, 0.2 + lit(x, y) * 0.5);
      const g = grit(t, h),
        scratch =
          Math.abs(((t * 0.6 + h) % 9) - 4) < 0.5 &&
          g > 0.4 &&
          t > 10 &&
          t < 46;
      p.px(
        Math.round(x),
        Math.round(y),
        scratch
          ? "#7e7a5e"
          : g < 0.45
            ? "#2e2123"
            : g < 0.8
              ? "#3b2a2b"
              : "#61423b",
      );
    });
    face(L / 2, -BW / 2, L / 2, BW / 2, 0, BH, (x, y) =>
      put(x, y, COVER, 0.1 + lit(x, y) * 0.45),
    );
    scan(
      BH,
      (a, b) => inBox(a, b, -L / 2, L / 2, BW / 2),
      (x, y, a, b) => {
        let col = rgb(pick(COVER, 0.35 + lit(x, y) * 0.8, x, y));
        if (a < -L / 2 + 1.2 || Math.abs(b) > BW / 2 - 1.5) col = "#d8392c";
        else if (Math.abs(Math.abs(b) - (BW / 2 - 4)) < 0.9) col = "#efe6dc";
        // A basketball on the lid.
        const rb = Math.hypot(a, b / 1.1);
        if (rb < 8.5)
          col =
            rb > 7.4 || Math.abs(a) < 0.7 || Math.abs(b) < 1.3
              ? "#22181a"
              : "#d9cfbd";
        p.px(x, y, col);
      },
    );
    const [h0x, h0y] = toS(-14, BW / 2 + 16, 0),
      [e0x, e0y] = toS(14, BW / 2 + 19, 0);
    const hx = Math.round(h0x),
      hy = Math.round(h0y);
    p.line(hx + 2, hy + 1, Math.round(e0x), Math.round(e0y) + 1, "#070505");
    p.line(hx + 2, hy, Math.round(e0x), Math.round(e0y), "#d9cfbd");
    p.rect(hx - 1, hy - 1, 3, 3, "#9a2620");
    p.px(hx, hy, "#d8392c");
    this.matchHead = [hx, hy];
    return (this.sprites.match = k);
  }

  // The auctioneer from home, gripping the edge of the screen and leaning in, barely visible.
  private auctioneer(p: Pen, f: number, still: boolean): void {
    const SW = 48,
      SH = 160;
    if (!this.auctioneerData) {
      const [, c] = layer(SW, SH),
        q = pen(c),
        body = "#0f0a0a",
        cx = 24,
        oy = 6;
      for (let y = 38; y < SH; y++) {
        const w = Math.min(24, 6 + (y - 38) * 2);
        q.rect(cx - w, oy + y - 6, w * 2, 1, body);
      }
      q.rect(cx - 9, oy + 14, 18, 18, body);
      q.rect(cx - 8, oy + 13, 16, 1, body);
      q.rect(cx - 8, oy + 32, 16, 1, body);
      q.rect(cx - 4, oy + 33, 8, 4, body);
      q.rect(cx - 16, oy + 11, 32, 2, body);
      q.rect(cx - 9, oy - 4, 18, 15, body);
      q.rect(cx - 9, oy + 8, 18, 2, "#1a0707");
      // A faint rim where the candlelight catches him.
      const d = c.getImageData(0, 0, SW, SH).data;
      const solid = (x: number, y: number) =>
        x >= 0 && y >= 0 && x < SW && y < SH && d[(y * SW + x) * 4 + 3] > 0;
      for (let y = 0; y < SH; y++)
        for (let x = 0; x < SW; x++)
          if (solid(x, y) && (!solid(x + 1, y) || !solid(x, y - 1)))
            q.px(x, y, "#1e1415");
      for (let i = -6; i <= 6; i += 2)
        q.px(cx + i, oy + 27 + (Math.abs(i) > 4 ? -1 : 0), "#22181a");
      this.auctioneerData = c.getImageData(0, 0, SW, SH).data;
    }
    const a = this.auctioneerData;
    // Turned about his neck, just off the left edge, so the head tips in.
    const th = 0.52,
      cs = Math.cos(th),
      sn = Math.sin(th),
      PX = 1,
      PY = 150,
      LX = 24,
      LY = 42;
    for (let y = 95; y < H; y++)
      for (let x = 0; x < SW; x++) {
        const dx = x - PX,
          dy = y - PY;
        const u = Math.round(LX + dx * cs + dy * sn),
          v = Math.round(LY - dx * sn + dy * cs);
        if (u < 0 || v < 0 || u >= SW || v >= SH) continue;
        const i = (v * SW + u) * 4;
        if (a[i + 3] === 0) continue;
        p.px(x, y, `rgb(${a[i]},${a[i + 1]},${a[i + 2]})`);
      }
    // Dim eyes that catch the flames now and then, and a blink.
    if (still || f % 71 >= 2) {
      const glow = !still && f % 140 < 10;
      for (const [lx, bright] of [
        [18, false],
        [19, false],
        [27, false],
        [28, true],
      ] as const) {
        const dx = lx - LX,
          dy = 26 - LY;
        const col = bright
          ? glow
            ? "#d8392c"
            : "#9a2620"
          : glow
            ? "#9a2620"
            : "#5e1416";
        p.px(
          Math.round(PX + dx * cs - dy * sn),
          Math.round(PY + dx * sn + dy * cs),
          col,
        );
      }
    }
    for (const [y, len] of [
      [98, 4],
      [101, 5],
      [104, 5],
      [107, 4],
    ]) {
      p.rect(0, y, len, 2, "#0f0a0a");
      p.px(len - 1, y, "#22181a");
    }
  }

  private strikeFx(p: Pen, f: number, warm: boolean): void {
    this.matchbox();
    const [hx, hy] = this.matchHead;
    if (this.strikeLeft > 0) {
      const t = STRIKE - this.strikeLeft,
        N = rng(f * 3 + 1);
      if (t < 6)
        for (let i = 0; i < 10; i++)
          p.px(
            hx + Math.round((N() - 0.5) * 12),
            hy - Math.round(N() * 8),
            N() < 0.5 ? FLAME[1] : FLAME[0],
          );
      const h = Math.min(8, 2 + t);
      for (let k = 0; k < h; k++) {
        const tt = k / h,
          wd = tt < 0.6 ? 1 : 0;
        p.rect(
          hx - wd + (k > h * 0.6 && f & 1 ? 1 : 0),
          hy - 1 - k,
          1 + wd * 2,
          1,
          tt < 0.3 ? FLAME[1] : tt < 0.7 ? FLAME[2] : FLAME[3],
        );
      }
      p.px(hx, hy - 2, FLAME[0]);
      this.strikeLeft--;
    } else if (warm) {
      for (let r = -3; r <= 3; r++)
        for (let q = -3; q <= 3; q++)
          if (q * q + r * r <= 9 && ((q + r + f) & 1) === 0)
            p.px(hx + q, hy + r, "#8a4a28");
      p.rect(hx - 1, hy - 1, 3, 3, "#d8392c");
    }
  }

  private candle(
    p: Pen,
    c: Shape,
    seat: { x: number; y: number },
    on: boolean,
    host: boolean,
  ) {
    const s = depth(seat.y),
      w = Math.max(5, Math.round(c.w * s)),
      bx = Math.round(seat.x - w / 2),
      by = Math.round(seat.y);
    const red = host && on;
    const h = Math.round((on ? c.h + (red ? 7 : 0) : c.stub) * s);
    const body = red
      ? ["#3b1214", "#5e1416", "#9a2620"]
      : on
        ? ["#7e7a5e", "#aea38a", "#d9cfbd"]
        : ["#22181a", "#3b2a2b", "#61423b"];
    // A puddle of melted wax.
    const pw = on ? w : Math.ceil(w * 0.6);
    for (let y = -2; y <= 2; y++)
      for (let x = -pw; x <= pw; x++)
        if ((x / pw) ** 2 + (y / 2.2) ** 2 <= 1)
          p.px(bx + Math.floor(w / 2) + x, by + y, y < 0 ? body[1] : body[0]);
    for (let k = 0; k < w; k++) {
      const top =
        by -
        h +
        (c.top[k % c.top.length] || 0) +
        (on ? 0 : k === 1 || k === w - 2 ? 1 : 0);
      p.rect(
        bx + k,
        top,
        1,
        by - top,
        k === 0 || k === w - 1 ? body[0] : k < w / 2 ? body[2] : body[1],
      );
      p.px(bx + k, top, on ? (red ? "#d8392c" : "#efe6dc") : "#0f0a0a");
    }
    for (const d of on ? c.drips : c.drips.slice(0, 1)) {
      const x = bx + Math.max(-1, Math.min(w, d.col)),
        y0 = by - h + 1,
        len = Math.min(Math.round(d.len * s), h - 1);
      p.rect(x, y0, 1, len, red ? "#9a2620" : on ? "#d9cfbd" : "#3b2a2b");
      p.rect(x, y0 + len, d.col < 0 || d.col >= w ? 1 : 2, 2, body[1]);
    }
    const wx = bx + Math.floor(w / 2),
      wy = by - h + Math.min(...c.top) - 1;
    p.rect(wx, wy - 1, 1, 2, "#0f0a0a");
    return { x: wx, y: wy - 1, s };
  }

  private flame(p: Pen, fl: Flame, f: number, still: boolean): void {
    const jit = still
      ? 0
      : fl.gutter
        ? f & 1
          ? 2
          : -2
        : Math.round(Math.sin(f * 1.7 + fl.ph * 5));
    const tall =
      6 + (still ? 0 : (f + Math.floor(fl.ph * 10)) % 5 === 0 ? 1 : 0);
    const s = this.surge,
      shrink = Math.min(1, this.light);
    const h = Math.max(
      1,
      Math.round(
        (fl.gutter ? 3 + (f & 1) : tall) * fl.s * shrink * (1 + 8 * s),
      ),
    );
    const x = fl.x,
      y = fl.y - 1;
    // The glow, stretched up the flame as it leaps.
    const rx = 4 * (1 + 2.4 * s),
      ry = 5 * (1 + 4 * s),
      cy = y - 2 - Math.round(h * 0.35 * s);
    for (let r = -Math.ceil(ry); r <= ry; r++)
      for (let q = -Math.ceil(rx); q <= rx; q++) {
        const d = (q / rx) ** 2 + (r / ry) ** 2;
        if (d <= shrink && ((x + q + cy + r) & 1) === 0)
          p.px(x + q, cy + r, d < 0.3 * s ? "#c8642a" : "#8a4a28");
      }
    // The body: wider, swaying and ragged at the tip while it leaps, with a white-hot core.
    let tip = x;
    for (let k = 0; k < h; k++) {
      const t = k / h,
        hw =
          s < 0.05
            ? t < 0.6
              ? 1
              : 0
            : Math.round((1 + 3.4 * s) * (1 - t) ** 0.6),
        sway = still
          ? 0
          : Math.round(Math.sin(f * 0.8 + k * 0.3 + fl.ph * 6) * 3.5 * s * t),
        cx = x + (k > h * 0.6 ? jit : 0) + sway;
      tip = cx;
      if (s > 0.3 && t > 0.8 && (k + f) & 1) continue;
      p.rect(
        cx - hw,
        y - k,
        1 + hw * 2,
        1,
        t < 0.3 ? FLAME[1] : t < 0.7 ? FLAME[2] : FLAME[3],
      );
      if (s > 0.3 && t < 0.5 && hw > 1)
        p.rect(cx - hw + 1, y - k, hw * 2 - 1, 1, FLAME[0]);
    }
    p.px(x, y - 1, FLAME[0]);
    // Embers spat off the top.
    if (s > 0.3 && !still)
      for (let i = 0; i < 4; i++) {
        const e = (f * 3 + i * 11 + Math.floor(fl.ph * 37)) % 18;
        if (e < 14)
          p.px(
            tip + Math.round(Math.sin(i * 2.1 + f * 0.4) * (2 + e / 4)),
            y - h - 2 - e,
            e < 6 ? FLAME[1] : FLAME[3],
          );
      }
    if (fl.host) p.px(tip, y - h, "#d8392c");
  }

  // Black dithered over the whole room, `dark` from 0 (none) to 1 (all).
  private fade(dark: number): void {
    if (dark <= 0) return;
    const img = this.c.getImageData(0, 0, W, H),
      d = img.data,
      t = dark * 16;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        if (BAYER[(y & 3) * 4 + (x & 3)] + 0.5 < t) {
          const o = (y * W + x) * 4;
          d[o] = 5;
          d[o + 1] = 3;
          d[o + 2] = 3;
        }
    this.c.putImageData(img, 0, 0);
  }

  // Map every pixel to the palette through a Bayer dither, darkening toward the edges.
  private quantize(): void {
    const L = lut(),
      img = this.c.getImageData(0, 0, W, H),
      d = img.data;
    if (!this.vig) {
      this.vig = new Float32Array(W * H);
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const e = Math.hypot((x - 240) / 270, (y - 160) / 175);
          this.vig[y * W + x] =
            e < 0.45 ? 1 : Math.max(0.05, 1 - (e - 0.45) * 1.9);
        }
    }
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4,
          o = (BAYER[(y & 3) * 4 + (x & 3)] / 16 - 0.47) * 26,
          v = this.vig[y * W + x];
        const q =
          QPAL[
            L[
              ((clamp(d[i] * v + o, 0, 255) >> 3) << 10) |
                ((clamp(d[i + 1] * v + o, 0, 255) >> 3) << 5) |
                (clamp(d[i + 2] * v + o, 0, 255) >> 3)
            ]
          ];
        d[i] = q[0];
        d[i + 1] = q[1];
        d[i + 2] = q[2];
      }
    this.c.putImageData(img, 0, 0);
  }
}
