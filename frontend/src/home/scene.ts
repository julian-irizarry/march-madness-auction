// The home page's room, drawn at 480x300 and shown at 3x with one dithered palette.
export const W = 480;
export const H = 300;

/** What the page tells the scene each frame. */
export type SceneView = {
  still: boolean;
  tuning: boolean;
  showTitle: boolean;
  channel: number;
  sound: boolean;
};

type RGB = [number, number, number];
type Pen = ReturnType<typeof pen>;

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const hex = (h: string): RGB => [
  parseInt(h.slice(1, 3), 16),
  parseInt(h.slice(3, 5), 16),
  parseInt(h.slice(5, 7), 16),
];
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

function pick<T>(pal: T[], v: number, x: number, y: number): T {
  const n = pal.length - 1;
  const f = clamp(v, 0, 1) * n;
  let i = Math.floor(f);
  if ((f - i) * 16 > BAYER[(y & 3) * 4 + (x & 3)] + 0.5) i++;
  return pal[Math.min(n, i)];
}

const WALL = [
  "#070404",
  "#0f0706",
  "#190c09",
  "#26130d",
  "#381c13",
  "#4e2b1b",
  "#6a3c25",
];
const PANEL = [
  "#060303",
  "#0d0505",
  "#170908",
  "#240e0c",
  "#351410",
  "#4a1c16",
];
const FLOOR = [
  "#050303",
  "#0d0806",
  "#1a0f09",
  "#2a180d",
  "#3c2312",
  "#523018",
];
const PAINT = [
  "#0a0807",
  "#1c1812",
  "#322b22",
  "#4e4436",
  "#6e6250",
  "#8e826c",
];
const BASE = ["#040202", "#090505", "#110808", "#1a0d0b", "#271310", "#361a15"];
const SCREEN = [
  "#060202",
  "#0c0405",
  "#140607",
  "#1d0909",
  "#290c0b",
  "#38110f",
];
const WOOD = [
  "#2a170e",
  "#3a2016",
  "#4a2a1a",
  "#5a3420",
  "#6a3e24",
  "#7a4a2a",
  "#8e5a32",
];
// The scene's palette; the overlay may also use the two oranges at the end.
const QPAL = [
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
function lut(): Uint8Array {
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

function rng(seed: number): () => number {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function insets(r: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < r; i++)
    out.push(r - Math.floor(Math.sqrt(r * r - (r - i - 0.5) * (r - i - 0.5))));
  return out;
}

function inside(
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

function pen(c: CanvasRenderingContext2D) {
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

function layer(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const k = document.createElement("canvas");
  k.width = W;
  k.height = H;
  const c = k.getContext("2d")!;
  return [k, c];
}

// How far the TV, its stand and the figure sit below where they were drawn.
const DY = 18;
const TITLE_FONT = "Creepster";

export class Scene {
  private readonly c: CanvasRenderingContext2D;
  private readonly bgs = new Map<number, ImageData>();
  private room?: HTMLCanvasElement;
  private tv?: HTMLCanvasElement;
  private front?: HTMLCanvasElement;
  private over?: HTMLCanvasElement;
  private dither?: HTMLCanvasElement;
  private vig?: Float32Array;
  private title?: {
    cv: HTMLCanvasElement;
    drips: { x: number; y: number; max: number; ph: number }[];
  };
  private loading = false;

  constructor(
    c: CanvasRenderingContext2D,
    private readonly onFontReady: () => void,
  ) {
    this.c = c;
    c.imageSmoothingEnabled = false;
  }

  draw(f: number, v: SceneView): void {
    const c = this.c,
      p = pen(c),
      still = v.still;
    const lx = 240 + (still ? 0 : Math.round(3 * Math.sin(f / 9)));
    const dim = !still && [0, 1, 4, 5].includes(f % 113);
    const sway = still ? 0 : Math.round(Math.sin(f / 23));
    this.layers();

    c.putImageData(this.bg(lx), 0, 0);
    c.save();
    c.translate(0, DY);
    this.figure(p, 304 + sway, f, still);
    c.restore();
    c.drawImage(this.room!, 0, 0);
    c.drawImage(this.tv!, 0, DY);
    c.drawImage(this.front!, 0, 0);
    c.save();
    c.translate(0, DY);
    this.hands(p);
    c.restore();

    this.lamp(p, lx, dim);

    c.save();
    c.translate(0, DY);
    if (v.showTitle && !v.tuning) this.drawTitle(p, f, still);
    if (v.tuning) {
      const N = rng(f * 7 + 1),
        G = ["#0a0808", "#3a3434", "#7a7070", "#c8c0b8", "#efe6dc"];
      for (let y = 56; y < 208; y += 2)
        for (let x = 128; x < 316; x += 2)
          if (inside(x, y, 128, 56, 188, 152, 12))
            p.rect(x, y, 2, 2, G[Math.floor(N() * 5)]);
    }
    const knob = (cy: number, ang: number) => {
      const a = (ang * Math.PI) / 180;
      p.line(
        343,
        cy,
        343 + Math.round(8 * Math.sin(a)),
        cy - Math.round(8 * Math.cos(a)),
        "#efe6dc",
      );
    };
    knob(78, -90 + v.channel * 60);
    knob(116, v.sound ? 60 : -60);
    p.rect(290, 234, 4, 4, still || (f >> 3) & 1 ? "#ff3b2e" : "#3a0607");
    c.restore();

    const N2 = rng((f >> 2) * 13 + 5),
      G2 = ["#0c0c0c", "#2a2a2a", "#5a5a58", "#9a9894", "#d8d4ce"];
    for (let y = 82; y < 144; y++)
      for (let x = 400; x < 470; x++)
        if (inside(x, y, 400, 82, 70, 62, 5))
          p.px(x, y, G2[Math.floor(N2() * 5)]);
    p.rect(404, 134, 28, 8, "#b3121b");

    this.heartbeat(p, still ? 51 : f % 52);

    if (dim) {
      c.drawImage(this.darken(), 0, 0);
      const fx = 304 + sway;
      p.rect(fx - 7, 19 + DY, 3, 3, "#efe6dc");
      p.rect(fx + 3, 19 + DY, 3, 3, "#efe6dc");
      for (let i = -8; i <= 8; i += 2)
        p.px(fx + i, 27 + DY + (Math.abs(i) > 5 ? -1 : 0), "#aea38a");
    }
    this.quantize();
    c.drawImage(this.overlay(), 0, 0);
  }

  private bg(lx: number): ImageData {
    const hit = this.bgs.get(lx);
    if (hit) return hit;
    const img = this.c.createImageData(W, H),
      d = img.data;
    const [wall, panel, floor, base, paint] = [
      WALL,
      PANEL,
      FLOOR,
      BASE,
      PAINT,
    ].map((p) => p.map(hex));
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        let v: number, pal: RGB[];
        const edge =
          (1 - Math.pow((x - 240) / 250, 2) * 0.7) *
          (y < 200 ? 1 : 1 - (y - 200) / 260);
        if (y < 196) {
          const cone = clamp(1.3 - (Math.abs(x - lx) / (y + 4)) * 1.5, 0, 1);
          const dist = Math.hypot((x - lx) * 0.75, (y - 30) * 1.15);
          v = (cone * 0.75 + 0.15) * clamp(1 - dist / 240, 0, 1);
          if (y < 150) {
            const off = (Math.floor(y / 12) % 2) * 10;
            if (y % 12 === 11 || (x + off) % 20 === 19) v *= 0.55;
            pal = wall;
          } else {
            v *= 0.85;
            if (y === 150) v = v * 1.4 + 0.05;
            if (y === 151 || x % 40 === 0) v *= 0.45;
            pal = panel;
          }
        } else if (y < 200) {
          v = 0.04;
          pal = base;
        } else {
          // Hardwood planks with a worn court arc and lane, in perspective.
          const wz = 600 / (y - 150),
            wx = ((x - 240) * wz) / 40;
          const plank = Math.floor(wx),
            fr = wx - plank;
          const hsh =
            ((plank * 73856093) ^
              (Math.floor(wz / 2.2 + (plank & 3) * 0.55) * 19349663)) >>>
            0;
          const pool = clamp(
            1 - Math.hypot((x - lx) / 200, (y - 266) / 62),
            0,
            1,
          );
          v = (pool * 0.85 + 0.06) * (0.8 + (hsh % 100) / 500);
          if (fr < 0.08) v *= 0.45;
          const tw = (wz / 40) * 1.6;
          const arc = Math.abs(Math.hypot(wx, wz + 2) - 20) < tw;
          const lane = Math.abs(Math.abs(wx) - 6) < tw;
          const worn = (hsh >> 5) % 6 === 0 || (x * 31 + y * 17) % 11 < 2;
          pal = (arc || lane) && !worn ? paint : floor;
        }
        const col = pick(pal, v * edge, x, y),
          i = (y * W + x) * 4;
        d[i] = col[0];
        d[i + 1] = col[1];
        d[i + 2] = col[2];
        d[i + 3] = 255;
      }
    }
    this.bgs.set(lx, img);
    return img;
  }

  private layers(): void {
    if (this.room) return;
    const [room, rc] = layer(),
      [tv, tc] = layer(),
      [front, fc] = layer();
    const p = pen(rc),
      tp = pen(tc),
      fp = pen(fc),
      R = rng(11);

    p.sag(0, 12, 130, 0, 22, "#0a0605");
    p.sag(60, 0, 180, 0, 34, "#0c0706");
    p.sag(300, 0, 480, 30, 26, "#0a0605");
    p.sag(380, 0, 480, 8, 18, "#0c0706");

    // Heart monitor on its cart.
    p.rect(4, 172, 3, 62, "#140f0d");
    p.rect(68, 172, 3, 58, "#140f0d");
    p.rect(0, 214, 74, 3, "#1a1412");
    p.rect(0, 168, 78, 4, "#2a2420");
    p.rect(0, 168, 78, 1, "#4a423c");
    p.rr(2, 100, 72, 68, 3, "#050303");
    p.rr(3, 101, 70, 66, 3, "#2a2622");
    p.rect(5, 101, 66, 1, "#4a443e");
    p.rect(3, 104, 1, 60, "#3a3530");
    p.rr(9, 107, 54, 42, 4, "#050303");
    p.rr(10, 108, 52, 40, 4, "#0a0404");
    for (let y = 110; y < 148; y += 6)
      for (let x = 12; x < 62; x += 6) p.px(x, y, "#1c0909");
    p.disc(20, 157, 3, "#141010");
    p.px(19, 156, "#5a524a");
    p.disc(32, 157, 3, "#141010");
    p.px(31, 156, "#5a524a");
    p.rect(48, 155, 18, 4, "#141010");

    // The second TV on its crate.
    p.rr(386, 168, 104, 72, 1, "#050303");
    p.rr(387, 169, 102, 70, 1, "#3a2016");
    for (let y = 179; y < 239; y += 10) p.rect(387, y, 102, 1, "#22130c");
    p.rect(387, 169, 102, 1, "#5a3420");
    p.rr(392, 74, 96, 94, 5, "#050303");
    p.rr(393, 75, 94, 92, 5, "#2c2a26");
    p.rect(396, 75, 88, 1, "#4e4a44");
    p.rect(393, 79, 1, 84, "#3e3a35");
    p.rr(399, 81, 72, 64, 6, "#050303");
    p.disc(410, 157, 3, "#141210");
    p.disc(424, 157, 3, "#141210");
    p.rect(440, 154, 30, 6, "#141210");

    this.drawTv(tp, R);

    p.sag(146, 288, 40, 234, 22, "#0a0505");
    p.sag(334, 288, 430, 240, 18, "#0a0505");
    this.props(p, R, fp);

    this.room = room;
    this.tv = tv;
    this.front = front;
  }

  private drawTv(p: Pen, R: () => number): void {
    for (let y = -8; y <= 8; y++)
      for (let x = -130; x <= 130; x++)
        if ((x / 130) ** 2 + (y / 8) ** 2 <= 1 && ((x + y) & 1) === 0)
          p.px(240 + x, 274 + y, "#030202");
    p.line(150, 226, 136, 272, "#141010", 3);
    p.line(151, 226, 137, 272, "#3a3430");
    p.line(330, 226, 344, 272, "#141010", 3);
    p.line(330, 226, 344, 272, "#3a3430");
    p.rect(140, 258, 202, 3, "#141010");
    p.rect(140, 258, 202, 1, "#4a4440");

    p.rr(112, 40, 256, 186, 6, "#070404");
    p.rr(113, 41, 254, 184, 5, WOOD[3]);
    for (let y = 44; y < 222; y++) {
      let x = 115;
      while (x < 365) {
        const run = 6 + Math.floor(R() * 26),
          lit = 5.2 - (y - 40) / 48;
        const tone = clamp(Math.round(lit + (R() - 0.5) * 1.6), 0, 6);
        for (let k = 0; k < run && x < 365; k++, x++) {
          const up = (lit % 1) * 16 > BAYER[(y & 3) * 4 + (x & 3)] && R() < 0.3;
          p.px(x, y, WOOD[up ? Math.min(6, tone + 1) : tone]);
        }
      }
    }
    p.rect(119, 41, 242, 1, "#c08a4e");
    p.rect(116, 42, 248, 1, "#9a663a");
    p.rect(113, 46, 1, 174, "#7a4a2a");
    p.rect(366, 46, 1, 174, "#2a170e");
    p.rect(118, 223, 244, 2, "#1e110a");
    p.rect(116, 222, 248, 1, "#2a170e");

    p.rr(122, 50, 200, 164, 15, "#070404");
    p.rr(123, 51, 198, 162, 14, "#1e1816");
    p.rect(137, 51, 170, 1, "#3a302a");
    p.rect(123, 65, 1, 134, "#2e2622");
    p.rr(126, 54, 192, 156, 13, "#060303");
    for (let y = 56; y < 208; y++)
      for (let x = 128; x < 316; x++) {
        if (!inside(x, y, 128, 56, 188, 152, 12)) continue;
        const dd = Math.hypot((x - 222) / 100, (y - 132) / 82);
        const v = (clamp(1 - dd, 0, 1) * 0.85 + 0.06) * (y % 2 ? 0.72 : 1);
        p.px(x, y, pick(SCREEN, v, x, y));
      }

    for (const cy of [78, 116]) {
      p.disc(345, cy + 2, 11, "#24140c");
      p.disc(343, cy, 11, "#070404");
      p.disc(343, cy, 10, "#3a322c");
      for (let y = -10; y <= 10; y++)
        for (let x = -10; x <= 10; x++)
          if (x * x + y * y <= 100 && x + y < -7)
            p.px(343 + x, cy + y, "#5e5248");
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        p.px(
          343 + Math.round(10 * Math.cos(a)),
          cy + Math.round(10 * Math.sin(a)),
          "#1a1412",
        );
      }
      p.disc(343, cy, 4, "#241e1a");
    }
    for (let y = 142; y < 206; y += 3)
      for (let x = 331; x < 357; x += 3) {
        p.px(x, y, "#160b06");
        p.px(x + 1, y + 1, "#6a3e24");
      }

    // Tape deck.
    p.rr(176, 230, 128, 28, 2, "#070404");
    p.rr(177, 231, 126, 26, 2, "#2a2624");
    p.rect(179, 231, 122, 1, "#6a645c");
    p.rect(177, 233, 1, 22, "#3e3934");
    p.rect(178, 255, 124, 1, "#141210");
    p.rect(196, 234, 88, 7, "#050303");
    p.rect(196, 241, 88, 1, "#4a4440");
    p.rect(202, 235, 76, 5, "#1a1614");
    p.rect(212, 236, 56, 3, "#d8cfc4");
    p.rect(212, 237, 56, 1, "#b3121b");
    p.rect(182, 234, 8, 4, "#4a4440");
    p.rect(182, 234, 8, 1, "#7a726a");
    p.rr(184, 244, 112, 10, 1, "#050303");
    p.rr(185, 245, 110, 8, 1, "#160606");
  }

  private props(p: Pen, R: () => number, fp: Pen): void {
    // Smear on the wall.
    for (let i = 0; i < 4; i++) {
      const x0 = 372 + i * 4,
        len = 24 + Math.floor(R() * 26);
      for (let y = 0; y < len; y++)
        if (((x0 + y) & 1) === 0 || y < len * 0.4)
          p.px(x0 + (y > len * 0.6 ? 1 : 0), 96 + y, "#5e1416");
    }
    p.rr(369, 90, 18, 9, 3, "#5e1416");

    // Specimen jars.
    p.rect(384, 56, 96, 3, "#22181a");
    p.rect(384, 56, 96, 1, "#4d3533");
    p.rect(390, 59, 2, 6, "#1a1112");
    p.rect(468, 59, 2, 6, "#1a1112");
    const jar = (
      x: number,
      w: number,
      h: number,
      thing: (cx: number, cy: number) => void,
    ) => {
      const y = 56 - h;
      p.rect(x + 2, y - 3, w - 4, 3, "#4d3533");
      p.rr(x, y, w, h, 2, "#070505");
      p.rr(x + 1, y + 1, w - 2, h - 2, 2, "#3a3a2e");
      p.rect(
        x + 1,
        y + Math.floor(h * 0.3),
        w - 2,
        h - 2 - Math.floor(h * 0.3),
        "#58563f",
      );
      p.rect(x + 2, y + 2, 1, h - 5, "#7e7a5e");
      thing(x + Math.floor(w / 2), y + Math.floor(h * 0.62));
    };
    jar(392, 18, 22, (cx, cy) => {
      p.disc(cx, cy, 4, "#d9cfbd");
      p.disc(cx, cy, 2, "#22181a");
      p.px(cx - 1, cy - 1, "#efe6dc");
      p.line(cx + 4, cy, cx + 7, cy + 4, "#9a2620");
    });
    jar(418, 16, 18, (cx, cy) => {
      p.disc(cx, cy, 4, "#2e2123");
      p.disc(cx + 2, cy - 2, 2, "#2e2123");
    });
    jar(446, 20, 24, (cx, cy) => {
      for (let k = -3; k <= 3; k++)
        p.line(cx + k, cy - 6, cx + k * 2, cy + 6, "#22181a");
    });

    // Stain, drag marks and drain.
    for (let y = -10; y <= 10; y++)
      for (let x = -34; x <= 34; x++) {
        const blob =
          (x / 34) ** 2 +
          (y / 10) ** 2 +
          Math.sin(x * 0.7) * 0.12 +
          Math.cos(y * 1.3 + x * 0.2) * 0.1;
        if ((blob < 1 && ((x + y) & 1) === 0) || blob < 0.45)
          fp.px(64 + x, 262 + y, "#5e1416");
      }
    for (let k = 0; k < 3; k++)
      for (let x = 96; x < 132; x++)
        if ((x + k) % 3 !== 0)
          fp.px(x, 262 + k * 3 + Math.round((x - 96) * 0.3), "#3b1214");
    for (let y = -3; y <= 3; y++)
      for (let x = -10; x <= 10; x++)
        if ((x / 10) ** 2 + (y / 3) ** 2 <= 1)
          fp.px(68 + x, 264 + y, x % 3 === 0 ? "#3b2a2b" : "#070505");

    // Instrument tray.
    for (let y = 260; y < 300; y++) {
      const left = Math.round(372 - (y - 262) * 0.9);
      fp.px(left - 1, y, "#070505");
      for (let x = left; x < W; x++)
        fp.px(
          x,
          y,
          y < 263
            ? "#aea38a"
            : pick(
                ["#3a3a2e", "#58563f", "#7e7a5e"],
                0.75 - (y - 262) / 60 - (x - 380) / 400,
                x,
                y,
              ),
        );
      fp.px(left, y, "#aea38a");
    }
    fp.rect(372, 259, 108, 1, "#070505");
    for (let y = -6; y <= 6; y++)
      for (let x = -22; x <= 22; x++) {
        if ((x / 22) ** 2 + (y / 6) ** 2 > 1) continue;
        const stain =
          Math.hypot(x - 6, y - 1) < 5 || Math.hypot(x + 12, y + 2) < 3;
        fp.px(
          444 + x,
          292 + y,
          stain ? ((x + y) & 1 ? "#9a2620" : "#5e1416") : "#d9cfbd",
        );
      }
    fp.line(380, 296, 402, 286, "#7e7a5e", 2);
    fp.line(403, 285, 414, 280, "#efe6dc");
    fp.px(414, 280, "#d8392c");
    fp.rect(390, 268, 20, 4, "#070505");
    fp.rect(391, 269, 18, 2, "#d9cfbd");
    fp.rect(399, 269, 10, 2, "#9a2620");
    fp.rect(384, 269, 6, 2, "#7e7a5e");
    fp.rect(383, 267, 1, 6, "#7e7a5e");
    fp.line(410, 270, 420, 270, "#efe6dc");
    fp.line(446, 284, 472, 266, "#aea38a");
    fp.line(448, 286, 474, 270, "#aea38a");
    fp.rect(444, 284, 3, 3, "#aea38a");
  }

  private figure(p: Pen, cx: number, f: number, still: boolean): void {
    const body = "#120b0b",
      rim = "#3b2a2b";
    for (let y = 30; y < 60; y++) {
      const w = Math.min(46, 10 + (y - 30) * 2);
      p.rect(cx - w, y, w * 2, 1, body);
      p.px(cx - w, y, rim);
    }
    p.rect(cx - 9, 14, 18, 18, body);
    p.rect(cx - 8, 13, 16, 1, body);
    p.rect(cx - 8, 32, 16, 1, body);
    p.rect(cx - 9, 15, 1, 16, rim);
    p.rect(cx - 16, 11, 32, 2, body);
    p.rect(cx - 16, 11, 12, 1, "#2e2123");
    p.rect(cx - 9, -4, 18, 15, body);
    p.rect(cx - 9, -4, 1, 15, rim);
    p.rect(cx - 9, 8, 18, 2, "#2a0a0b");
    if (still || f % 71 >= 2) {
      p.rect(cx - 6, 20, 2, 1, "#d8392c");
      p.rect(cx + 3, 20, 2, 1, "#d8392c");
      p.px(cx - 6, 20, "#efe6dc");
    }
    for (let i = -6; i <= 6; i += 2)
      p.px(cx + i, 27 + (Math.abs(i) > 4 ? -1 : 0), "#4d3533");
  }

  private hands(p: Pen): void {
    for (const [x, len] of [
      [340, 4],
      [345, 5],
      [350, 5],
      [355, 4],
    ]) {
      p.rect(x, 36, 3, 4, "#1a1112");
      p.rect(x, 40, 3, len, "#1a1112");
      p.px(x, 36, "#4d3533");
      p.px(x + 1, 36, "#4d3533");
      p.px(x + 1, 40 + len, "#2e2123");
    }
    p.rect(339, 32, 20, 5, "#1a1112");
    p.rect(339, 32, 20, 1, "#3b2a2b");
  }

  private lamp(p: Pen, lx: number, dim: boolean): void {
    p.rect(lx, 0, 1, 14, "#120a08");
    p.rect(lx + 1, 0, 1, 14, "#050303");
    p.rect(lx - 2, 13, 5, 2, "#3a3430");
    for (let i = 0; i < 7; i++) {
      const w = 14 + i * 4,
        x0 = lx - Math.floor(w / 2),
        a = Math.floor(w / 3);
      p.rect(x0, 15 + i, a, 1, i < 1 ? "#24201c" : "#6a625a");
      p.rect(x0 + a, 15 + i, w - 2 * a, 1, "#3a3430");
      p.rect(x0 + w - a, 15 + i, a, 1, "#1e1a17");
    }
    p.rect(lx - 19, 22, 38, 1, "#0c0a09");
    p.rect(lx - 5, 23, 10, 3, dim ? "#8a6a40" : "#ffe9b0");
    p.rect(lx - 2, 23, 4, 1, dim ? "#a08050" : "#ffffff");
    p.rect(lx - 4, 26, 8, 1, dim ? "#6a4a2a" : "#ffc870");
    for (const k of [-15, -8, 0, 8, 15])
      p.line(lx + k, 23, lx + Math.round(k * 0.25), 33, "#58563f");
    p.rect(lx - 11, 28, 22, 1, "#58563f");
    p.rect(lx - 3, 33, 7, 1, "#7e7a5e");
  }

  private heartbeat(p: Pen, head: number): void {
    const P = [
      0, 0, 0, 0, -1, -2, -1, 0, 0, 1, -14, 10, 2, 0, 0, 0, -2, -3, -3, -1, 0,
      0, 0, 0, 0, 0,
    ];
    let last: [number, number] | null = null;
    for (let i = 0; i < 52; i++) {
      const age = (head - i + 52) % 52,
        y = 128 + P[i % 26];
      if (age > 40) {
        last = null;
        continue;
      }
      const col = age < 3 ? "#ffd0c0" : age < 14 ? "#ff3b2e" : "#7d0a11";
      if (last) p.line(last[0], last[1], 10 + i, y, col);
      else p.px(10 + i, y, col);
      last = [10 + i, y];
    }
  }

  private drawTitle(p: Pen, f: number, still: boolean): void {
    const t = this.bakeTitle();
    if (!t) return;
    this.c.drawImage(t.cv, 140, 74);
    for (const d of t.drips) {
      const len = Math.round(
        d.max * (still ? 1 : 0.55 + 0.45 * Math.sin(f / 26 + d.ph)),
      );
      p.rect(140 + d.x, 74 + d.y, 1, len, "#9a2620");
      p.rect(140 + d.x, 74 + d.y + len, 2, 2, "#d8392c");
    }
  }

  // "Bracket Bloodbath" in a horror face, snapped to pixels, with drips off the red line.
  private bakeTitle() {
    if (this.title) return this.title;
    const spec = `20px "${TITLE_FONT}"`;
    if (document.fonts && !document.fonts.check(spec)) {
      if (!this.loading) {
        this.loading = true;
        document.fonts.load(spec).then(
          () => {
            this.loading = false;
            this.onFontReady();
          },
          () => {
            this.loading = false;
          },
        );
      }
      return null;
    }
    const TW = 168,
      TH = 54,
      cv = document.createElement("canvas");
    cv.width = TW;
    cv.height = TH;
    const c = cv.getContext("2d")!;
    const fit = (t: string, max: number, size: number) => {
      c.font = `${size}px "${TITLE_FONT}"`;
      const w = c.measureText(t).width;
      return Math.floor(w > max ? (size * max) / w : size);
    };
    const s1 = fit("Bracket", TW - 3, 20),
      s2 = fit("Bloodbath", TW - 3, 27);
    const y1 = Math.round(s1 * 0.85),
      y2 = y1 + Math.round(s2 * 0.9) + 2;
    c.font = `${s1}px "${TITLE_FONT}"`;
    c.fillStyle = "#efe6dc";
    c.fillText("Bracket", 1, y1);
    c.font = `${s2}px "${TITLE_FONT}"`;
    c.fillStyle = "#d8392c";
    c.fillText("Bloodbath", 1, y2);
    const d = c.getImageData(0, 0, TW, TH).data;
    const solid = new Uint8Array(TW * TH),
      red = new Uint8Array(TW * TH);
    for (let i = 0; i < TW * TH; i++) {
      solid[i] = d[i * 4 + 3] > 120 ? 1 : 0;
      red[i] = solid[i] && d[i * 4 + 1] < 150 ? 1 : 0;
    }
    const out = c.createImageData(TW, TH),
      o = out.data;
    const put = (i: number, col: string) => {
      const q = hex(col);
      o[i * 4] = q[0];
      o[i * 4 + 1] = q[1];
      o[i * 4 + 2] = q[2];
      o[i * 4 + 3] = 255;
    };
    for (let y = 0; y < TH; y++)
      for (let x = 0; x < TW; x++) {
        const i = y * TW + x;
        if (solid[i]) put(i, red[i] ? "#d8392c" : "#efe6dc");
        else if (
          (x > 0 && solid[i - 1]) ||
          (y > 0 && solid[i - TW]) ||
          (x > 0 && y > 0 && solid[i - TW - 1])
        )
          put(i, "#070505");
      }
    c.clearRect(0, 0, TW, TH);
    c.putImageData(out, 0, 0);
    const Rn = rng(5),
      drips: { x: number; y: number; max: number; ph: number }[] = [];
    for (let x = 2; x < TW - 2; x++) {
      let low = -1;
      for (let y = TH - 1; y >= 0; y--)
        if (red[y * TW + x]) {
          low = y;
          break;
        }
      if (low > 0 && Rn() < 0.13)
        drips.push({
          x,
          y: low + 1,
          max: 3 + Math.floor(Rn() * 9),
          ph: Rn() * 6.28,
        });
    }
    this.title = { cv, drips };
    return this.title;
  }

  private darken(): HTMLCanvasElement {
    if (this.dither) return this.dither;
    const [k, c] = layer();
    c.fillStyle = "#000";
    for (let y = 0; y < H; y++)
      for (let x = y & 1; x < W; x += 2) c.fillRect(x, y, 1, 1);
    this.dither = k;
    return k;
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
          const e = Math.hypot((x - 240) / 270, (y - 165) / 180);
          this.vig[y * W + x] =
            e < 0.42 ? 1 : Math.max(0.05, 1 - (e - 0.42) * 1.9);
        }
    }
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4,
          o = (BAYER[(y & 3) * 4 + (x & 3)] / 16 - 0.47) * 26,
          v = this.vig[y * W + x];
        const r = clamp(d[i] * v + o, 0, 255) >> 3,
          g = clamp(d[i + 1] * v + o, 0, 255) >> 3,
          b = clamp(d[i + 2] * v + o, 0, 255) >> 3;
        const q = QPAL[L[(r << 10) | (g << 5) | b]];
        d[i] = q[0];
        d[i + 1] = q[1];
        d[i + 2] = q[2];
      }
    this.c.putImageData(img, 0, 0);
  }

  // Drawn after the dither so they keep their colors: chalk bracket, crate paint, the ball.
  private overlay(): HTMLCanvasElement {
    if (this.over) return this.over;
    const [k, c] = layer();
    const p = pen(c),
      R = rng(23);
    const behindTv = (x: number, y: number) =>
      x >= 112 && x < 368 && y >= 57 && y < 245;
    const chalk = (x: number, y: number, strong = false) => {
      if (behindTv(x, y) || R() < 0.12) return;
      const lit = x > 140 ? 0.7 : x > 110 ? 0.4 : 0.15,
        r = R();
      p.px(
        x,
        y,
        r < lit * 0.5
          ? strong
            ? "#aea38a"
            : "#7e7a5e"
          : r < 0.8
            ? "#58563f"
            : "#3a3a2e",
      );
      if (R() < 0.04 && !behindTv(x, y + 1))
        p.px(x + (R() < 0.5 ? -1 : 1), y + 1 + Math.floor(R() * 2), "#3b2a2b");
    };
    const stroke = (
      x0: number,
      y0: number,
      x1: number,
      y1: number,
      strong = false,
    ) => {
      const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
      let wob = 0;
      for (let i = 0; i <= n; i++) {
        if (i % 5 === 0) wob = R() < 0.3 ? (R() < 0.5 ? -1 : 1) : 0;
        const t = n ? i / n : 0;
        const x = Math.round(x0 + (x1 - x0) * t),
          y = Math.round(y0 + (y1 - y0) * t);
        if (y0 === y1) chalk(x, y + wob, strong);
        else chalk(x + wob, y, strong);
        if (R() < 0.04) chalk(x + 1, y + 1, strong);
      }
    };
    const cross = (x: number, y: number) => {
      for (let i = 0; i <= 5; i++) {
        if (R() < 0.2) continue;
        if (!behindTv(x + i, y - 2 + i))
          p.px(x + i, y - 2 + Math.round(i * 0.8), "#9a2620");
        if (!behindTv(x + 5 - i, y - 2 + i))
          p.px(x + 5 - i, y - 2 + Math.round(i * 0.8), "#9a2620");
      }
    };

    const xs = [96];
    for (const step of [16, 15, 15, 16, 17]) xs.push(xs[xs.length - 1] + step);
    let rows = Array.from(
      { length: 16 },
      (_, i) => 10 + i * 5 + Math.round(i * 0.15),
    );
    const losers = [[1, 2, 4, 7, 9, 10, 13, 15], [0, 3, 5, 6], [1, 2], [1]];
    for (let r = 0; r < 4; r++) {
      const tilt = Math.round((xs[r + 1] - xs[r]) * 0.06);
      rows.forEach((y, i) => {
        stroke(
          xs[r] + (R() < 0.3 ? 1 : 0),
          y,
          xs[r + 1] + (R() < 0.4 ? 1 : 0),
          y - tilt,
        );
        if (r === 0 && R() < 0.5) chalk(xs[0] + 3 + Math.floor(R() * 8), y - 2);
        if (losers[r].includes(i)) cross(xs[r] + 4 + Math.floor(R() * 4), y);
      });
      const next: number[] = [];
      for (let i = 0; i < rows.length; i += 2) {
        stroke(
          xs[r + 1],
          rows[i] - tilt,
          xs[r + 1] + (R() < 0.5 ? 1 : 0),
          rows[i + 1] - tilt,
        );
        next.push(Math.round((rows[i] + rows[i + 1]) / 2) - tilt);
      }
      rows = next;
    }
    stroke(xs[4], rows[0], xs[5], rows[0] - 1, true);
    const cx = xs[5] + 9,
      cy = rows[0] - 1;
    for (let a = 0; a < 56; a++) {
      const t = (a / 56) * Math.PI * 2,
        rr = 1 + (R() - 0.5) * 0.12;
      const x = cx + Math.round(9 * rr * Math.cos(t)),
        y = cy + Math.round(6 * rr * Math.sin(t));
      if (R() > 0.15 && !behindTv(x, y))
        p.px(x, y, R() < 0.7 ? "#d8392c" : "#9a2620");
    }
    for (let y = cy + 6; y < cy + 13; y++)
      if (!behindTv(cx + 2, y)) p.px(cx + 2, y, "#9a2620");
    if (!behindTv(cx + 2, cy + 13)) p.rect(cx + 2, cy + 13, 2, 2, "#d8392c");

    // Worn paint on the crate, in hand-drawn 4x7 letters.
    const G: Record<string, string[]> = {
      M: ["1001", "1111", "1111", "1001", "1001", "1001", "1001"],
      A: ["0110", "1001", "1001", "1111", "1001", "1001", "1001"],
      R: ["1110", "1001", "1001", "1110", "1010", "1001", "1001"],
      C: ["0111", "1000", "1000", "1000", "1000", "1000", "0111"],
      H: ["1001", "1001", "1001", "1111", "1001", "1001", "1001"],
      D: ["1110", "1001", "1001", "1001", "1001", "1001", "1110"],
      N: ["1001", "1101", "1101", "1011", "1011", "1001", "1001"],
      E: ["1111", "1000", "1000", "1110", "1000", "1000", "1111"],
      S: ["0111", "1000", "1000", "0110", "0001", "0001", "1110"],
    };
    const word = (txt: string, x: number, y: number) => {
      for (const ch of txt) {
        G[ch].forEach((row, gy) =>
          [...row].forEach((bit, gx) => {
            if (bit === "1" && R() > 0.06)
              p.rect(
                x + gx * 2,
                y + gy * 2,
                2,
                2,
                R() < 0.3 ? "#58563f" : "#7e7a5e",
              );
          }),
        );
        x += 10;
      }
      return x - 2;
    };
    word("MARCH", 394, 184);
    const tx = word("MADNESS", 394, 201) + 1,
      ty = 201,
      tm = "#7e7a5e";
    p.rect(tx, ty, 3, 1, tm);
    p.rect(tx + 1, ty, 1, 4, tm);
    p.rect(tx + 4, ty, 1, 4, tm);
    p.rect(tx + 8, ty, 1, 4, tm);
    p.px(tx + 5, ty + 1, tm);
    p.px(tx + 6, ty + 2, tm);
    p.px(tx + 7, ty + 1, tm);

    // A deflated ball by the drain.
    const bx = 104,
      by = 278;
    for (let x = -11; x <= 11; x += 2) p.px(bx + x + 2, by + 7, "#070505");
    for (let x = -7; x <= 7; x += 2) p.px(bx + x + 3, by + 8, "#070505");
    for (let y = -8; y <= 6; y++)
      for (let x = -10; x <= 10; x++) {
        if ((x / 10) ** 2 + (y / 8) ** 2 > 1) continue;
        const bite = ((x - 3) / 4.5) ** 2 + ((y + 8) / 3.5) ** 2;
        if (bite < 1) continue;
        const n = (x * 0.7 - y) / 11;
        let col =
          n > 0.6
            ? "#b5662f"
            : n > 0.05
              ? "#8a4a28"
              : n > -0.45
                ? "#61423b"
                : "#2e2123";
        if (
          y === Math.round((x * x) / 45) - 1 ||
          x === Math.round((y * y) / 22) - 1 ||
          Math.abs(Math.hypot(x + 14, y) - 10) < 0.6 ||
          Math.abs(Math.hypot(x - 14, y) - 10) < 0.6
        )
          col = "#0f0a0a";
        if (bite < 1.6) col = "#2e2123";
        p.px(bx + x, by + y, col);
      }
    p.px(bx + 5, by - 4, "#aea38a");
    this.over = k;
    return k;
  }
}
