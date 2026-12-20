// The standings room: the bracket chalked on a brick wall, a doorway, candles, a monitor and a ledger.
import {
  BAYER,
  clamp,
  FLOOR,
  hex,
  inside,
  lut,
  PAINT,
  type Pen,
  pen,
  pick,
  QPAL,
  type RGB,
  rng,
} from "../home/pixels";
import type { PlayerId } from "../api/protocol";
import type { StandingsModel } from "./model";
import {
  buildWall,
  candleX,
  CHAMP,
  DOOR,
  H,
  type Line,
  W,
  type Wall,
  waxUnit,
} from "./wall";

export type Hot = "chain" | "crt" | "ledger" | null;

/** What the page tells the scene each frame. */
export type RoomView = {
  model: StandingsModel;
  still: boolean;
  /** The player being looked at: their teams and line light up. */
  hi: PlayerId | null;
  hot: Hot;
};

const FLAME = ["#fff6d0", "#ffd25a", "#ff8a1e", "#d8392c"];
const BRICK = [
  "#070404",
  "#0f0706",
  "#190c09",
  "#26130d",
  "#381c13",
  "#4e2b1b",
];
const FLOOR_B = [
  "#040202",
  "#090505",
  "#110808",
  "#1a0d0b",
  "#271310",
  "#361a15",
];
const GLOW: RGB[] = ["#5e1416", "#aea38a", "#efe6dc"].map(hex);
const rgb = (c: RGB) => `rgb(${c[0]},${c[1]},${c[2]})`;
export const BASE = 262;

type Layer = HTMLCanvasElement & {
  edge?: [number, number][];
  top?: [number, number];
};

function layer(w = W, h = H): [Layer, CanvasRenderingContext2D] {
  const k = document.createElement("canvas") as Layer;
  k.width = w;
  k.height = h;
  return [k, k.getContext("2d", { willReadFrequently: true })!];
}

type Shape = {
  w: number;
  top: number[];
  drips: { col: number; len: number }[];
  ph: number;
};

function candleShape(i: number): Shape {
  const R = rng(i * 131 + 7),
    w = 8;
  const slant = (R() < 0.5 ? -1 : 1) * (2 + R() * 4);
  const top = Array.from({ length: w }, (_, k) => {
    const t = k / (w - 1);
    return Math.max(
      0,
      Math.round(
        (slant > 0 ? t : 1 - t) ** 1.6 * Math.abs(slant) + (R() < 0.25 ? 1 : 0),
      ),
    );
  });
  const drips: Shape["drips"] = [];
  for (let k = 0; k < 3 + Math.floor(R() * 3); k++)
    drips.push({
      col: Math.floor(R() * (w + 2)) - 1,
      len: 3 + Math.floor(R() * 10),
    });
  return { w, top, drips, ph: R() * 6.28 };
}

// One wobbly chalk stroke; dots skip and smudge like the home page's wall.
function chalkPen(p: Pen, R: () => number) {
  const dot = (x: number, y: number, col: string) => {
    if (R() < 0.13) return;
    p.px(x, y, col);
  };
  const stroke = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    col: () => string,
  ) => {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    let wob = 0;
    for (let i = 0; i <= n; i++) {
      if (i % 6 === 0) wob = R() < 0.25 ? (R() < 0.5 ? -1 : 1) : 0;
      const t = n ? i / n : 0,
        x = Math.round(x0 + (x1 - x0) * t),
        y = Math.round(y0 + (y1 - y0) * t);
      if (y0 === y1) dot(x, y + (R() < 0.8 ? 0 : wob), col());
      else dot(x + (R() < 0.8 ? 0 : wob), y, col());
    }
  };
  return { dot, stroke };
}

// A 3x5 chalk hand for the note by the door.
const GLYPHS: Record<string, string> = {
  L: "100100100100111",
  O: "010101101101010",
  K: "101101110101101",
  C: "011100100100011",
  S: "111100111001111",
  E: "111100110100111",
  R: "110101110101101",
  I: "111010010010111",
  G: "011100101101011",
  H: "101101111101101",
  T: "111010010010010",
  P: "110101110100100",
  U: "101101101101111",
  F: "111100110100100",
  A: "010101111101101",
  N: "110101101101101",
  V: "101101101101010",
  W: "1000110001101011010101010",
  " ": "000000000000000",
};

type Px = [number, number, string][];

// Writes `s` in a 5-row chalk hand at (x, y); glyphs are 3 wide but W, which needs 5.
function chalkWord(
  out: Px,
  ink: () => string,
  s: string,
  x: number,
  y: number,
) {
  let at = x;
  for (const ch of s) {
    const g = GLYPHS[ch],
      w = g.length / 5;
    for (let k = 0; k < g.length; k++)
      if (g[k] === "1") out.push([at + (k % w), y + Math.floor(k / w), ink()]);
    at += w + 1;
  }
}

/** The note by the lamp: what the chain does, and an arrow down to its bead. */
export function chainNote(): Px {
  const R = rng(91),
    out: Px = [];
  const ink = () => (R() < 0.6 ? "#7e7a5e" : "#58563f");
  chalkWord(out, ink, "LIGHTS", 254, 29);
  chalkWord(out, ink, "PULL FOR", 254, 36);
  chalkWord(out, ink, "PLAIN VIEW", 254, 43);
  for (let i = 0; i <= 12; i++)
    out.push([263 - i, 50 + Math.round((i * 7) / 12), ink()]);
  for (let i = 1; i <= 3; i++)
    out.push([251, 57 - i, ink()], [251 + i, 57, ink()]);
  return out;
}
// An up arrow inside a keycap, as offsets from the cap's middle.
const KEY_ARROW = [
  [0, -2],
  [-1, -1],
  [0, -1],
  [1, -1],
  [0, 0],
  [0, 1],
  [0, 2],
];

const MOUSE = [
  "0111110",
  "1001001",
  "1001001",
  "1001001",
  "1111111",
  "1000001",
  "1000001",
  "1000001",
  "1000001",
  "0100010",
  "0011100",
];

/** The note by the door, as pixels: "LOOK CLOSER" and the four arrow keys. */
export function doorNote(): [number, number, string][] {
  const R = rng(77),
    out: [number, number, string][] = [];
  const ink = () => (R() < 0.6 ? "#7e7a5e" : "#58563f");
  const word = (s: string, x: number, y: number) =>
    chalkWord(out, ink, s, x, y);
  word("LOOK", 194, 123);
  word("CLOSER", 190, 130);
  // Keycaps: up on top, then left, down, right; each arrow turned to point its way.
  const key = (x: number, y: number, turn: number) => {
    for (let i = 1; i < 6; i++) {
      for (const [px, py] of [
        [i, 0],
        [i, 6],
        [0, i],
        [6, i],
      ])
        if (R() > 0.12) out.push([x + px, y + py, ink()]);
    }
    for (const [ax, ay] of KEY_ARROW) {
      let [u, v] = [ax, ay];
      for (let t = 0; t < turn; t++) [u, v] = [-v, u];
      out.push([x + 3 + u, y + 3 + v, "#aea38a"]);
    }
  };
  key(198, 140, 0);
  key(190, 148, 3);
  key(198, 148, 2);
  key(206, 148, 1);
  // "OR" and a mouse under the keys: either one steers the glass.
  word("OR", 191, 163);
  MOUSE.forEach((row, y) =>
    [...row].forEach((c, x) => {
      if (c === "1") out.push([201 + x, 159 + y, ink()]);
    }),
  );
  out.push([204, 158, ink()], [205, 157, ink()]);
  return out;
}

export class StandingsScene {
  private ctx: CanvasRenderingContext2D;
  private model: StandingsModel | null = null;
  private wall: Wall | null = null;
  private shapes = new Map<PlayerId, Shape>();
  private rm: { mat: Float32Array; kind: Uint8Array } | null = null;
  private chalks = new Map<string, Layer>();
  private lampLayer: Layer | null = null;
  private crtLayer: Layer | null = null;
  private ledgerLayer: Layer | null = null;
  private vig: Float32Array | null = null;
  private note = doorNote();
  private chainWords = chainNote();

  constructor(ctx: CanvasRenderingContext2D) {
    this.ctx = ctx;
    ctx.imageSmoothingEnabled = false;
  }

  private use(model: StandingsModel): Wall {
    if (this.model !== model || !this.wall) {
      this.model = model;
      this.wall = buildWall(model);
      this.chalks.clear();
    }
    return this.wall;
  }

  private shape(id: PlayerId): Shape {
    let s = this.shapes.get(id);
    if (!s) {
      s = candleShape(id);
      this.shapes.set(id, s);
    }
    return s;
  }

  // The room: brick wall, a doorway under the final, baseboard, then the court floor.
  private room() {
    if (this.rm) return this.rm;
    const mat = new Float32Array(W * H),
      kind = new Uint8Array(W * H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        let m = 1,
          k = 0;
        if (y < 182) {
          const off = (Math.floor(y / 9) % 2) * 9;
          const hsh =
            ((Math.floor((x + off) / 18) * 73856093) ^
              (Math.floor(y / 9) * 19349663)) >>>
            0;
          m = 0.82 + (hsh % 100) / 600;
          if (y % 9 === 8 || (x + off) % 18 === 17) m *= 0.55;
          const dx = x - (DOOR.x + DOOR.w / 2),
            ar = DOOR.w / 2;
          const inDoor =
            x >= DOOR.x &&
            x < DOOR.x + DOOR.w &&
            y >= DOOR.y &&
            (y >= DOOR.y + ar || dx * dx + (y - DOOR.y - ar) ** 2 <= ar * ar);
          const nearDoor =
            x >= DOOR.x - 3 &&
            x < DOOR.x + DOOR.w + 3 &&
            y >= DOOR.y - 3 &&
            (y >= DOOR.y + ar ||
              dx * dx + (y - DOOR.y - ar) ** 2 <= (ar + 3) ** 2);
          if (inDoor) k = 5;
          else if (nearDoor) m = 0.5;
          if (y >= 176) {
            k = 2;
            m = y === 176 ? 1.3 : 0.7;
          }
        } else {
          const s = 0.78 + 0.5 * (y / H),
            fx = (x - 240) / s,
            plank = Math.floor(fx / 9),
            fr = fx / 9 - plank;
          const hsh =
            ((plank * 73856093) ^
              (Math.floor((y + ((plank * 41) & 127)) / 128) * 19349663)) >>>
            0;
          m = 0.8 + (hsh % 100) / 450;
          if (fr < 0.1) m *= 0.45;
          if ((y + ((plank * 41) & 127)) % 128 === 0) m *= 0.5;
          k = 3;
          if (Math.abs(y - 194) < 1 && (x * 31 + y * 17) % 13 > 2) k = 4;
        }
        mat[i] = m;
        kind[i] = k;
      }
    return (this.rm = { mat, kind });
  }

  // The bracket in chalk, from across the room: lines, scrawled names, red crosses.
  private chalk(model: StandingsModel, wall: Wall, hi: PlayerId | null): Layer {
    const key = String(hi);
    const hit = this.chalks.get(key);
    if (hit) return hit;
    const [k, kc] = layer();
    const p = pen(kc),
      R = rng(23);
    const { stroke, dot } = chalkPen(p, R);
    const bone = () => {
      const r = R();
      return r < 0.35 ? "#7e7a5e" : r < 0.85 ? "#58563f" : "#3a3a2e";
    };
    for (const l of wall.lines) {
      stroke(l.x0, l.y, l.x1, l.y, bone);
      if (l.c < 4 && l.j % 2 === 0) {
        const nx = wall.at(l.region, l.c, l.j + 1);
        const vx = l.side ? l.x0 : l.x1;
        if (nx) stroke(vx, l.y, vx, nx.y, bone);
      }
    }
    for (const side of [0, 1]) {
      const a = wall.at(model.sides[side][0], 4, 0),
        b = wall.at(model.sides[side][1], 4, 0);
      if (!a || !b) continue;
      const vx = side ? a.x0 : a.x1;
      stroke(vx, a.y, vx, b.y, bone);
      stroke(side ? 266 : vx, wall.f4y, side ? vx : 214, wall.f4y, bone);
    }
    for (let a = 0; a < 70; a++) {
      const t = (a / 70) * Math.PI * 2,
        rr = 1 + (R() - 0.5) * 0.1;
      if (R() > 0.15)
        p.px(
          CHAMP.x + Math.round(13 * rr * Math.cos(t)),
          CHAMP.y + Math.round(8 * rr * Math.sin(t)),
          R() < 0.7 ? "#9a2620" : "#5e1416",
        );
    }
    if (model.champion) {
      const ink = model.champion.owner === model.you ? "#d8392c" : "#aea38a";
      for (let x = CHAMP.x - 9; x < CHAMP.x + 9; x++) {
        if (R() < 0.55) dot(x, CHAMP.y, ink);
        if (R() < 0.25) dot(x, CHAMP.y - 1, ink);
      }
    } else {
      [
        [-1, -3],
        [0, -4],
        [1, -3],
        [1, -2],
        [0, -1],
        [0, 0],
        [0, 2],
      ].forEach(([dx, dy]) => p.px(CHAMP.x + dx, CHAMP.y + dy, "#7e7a5e"));
    }
    stroke(214, wall.f4y, 228, CHAMP.y + 6, bone);
    stroke(266, wall.f4y, 252, CHAMP.y + 6, bone);
    for (const l of wall.lines) {
      const t = l.cell;
      if (!t) continue;
      const mine = t.owner !== null && t.owner === model.you,
        picked = hi !== null && t.owner === hi;
      const len = Math.min(
        l.x1 - l.x0 - 8,
        Math.round(t.name.length * 2.3) + 4,
      );
      const x0 = l.side ? l.x1 - 2 - len : l.x0 + 2;
      const ink = () => {
        const r = R();
        if (picked) return r < 0.7 ? "#efe6dc" : "#d9cfbd";
        if (mine) return r < 0.6 ? "#d8392c" : "#9a2620";
        return r < 0.4 ? "#aea38a" : r < 0.85 ? "#7e7a5e" : "#58563f";
      };
      for (let x = x0; x < x0 + len; x++) {
        if (R() < 0.45) dot(x, l.y - 2, ink());
        if (R() < 0.18) dot(x, l.y - 3, ink());
      }
      if (t.state === "lost") {
        const cx = x0 + Math.floor(len / 2) - 3;
        for (let i = 0; i <= 6; i++) {
          if (R() < 0.15) continue;
          p.px(cx + i, l.y - 5 + Math.round(i * 0.6), "#5e1416");
          p.px(cx + 6 - i, l.y - 5 + Math.round(i * 0.6), "#5e1416");
        }
      }
    }
    for (const [x, y, c] of this.note) p.px(x, y, c);
    for (const [x, y, c] of this.chainWords) p.px(x, y, c);
    this.chalks.set(key, k);
    return k;
  }

  // The caged light over the final, switched off, and its pull chain.
  lamp(): Layer {
    if (this.lampLayer) return this.lampLayer;
    const [k, kc] = layer();
    const p = pen(kc),
      lx = 240;
    p.rect(lx, 0, 1, 10, "#181112");
    p.rect(lx + 1, 0, 1, 10, "#070505");
    p.rect(lx - 2, 9, 5, 2, "#3b2a2b");
    for (let i = 0; i < 6; i++) {
      const w = 12 + i * 4,
        x0 = lx - Math.floor(w / 2),
        a = Math.floor(w / 3);
      p.rect(x0, 11 + i, a, 1, "#3b2a2b");
      p.rect(x0 + a, 11 + i, w - 2 * a, 1, "#22181a");
      p.rect(x0 + w - a, 11 + i, a, 1, "#181112");
    }
    p.rect(lx - 4, 17, 8, 3, "#2e2123");
    for (const kk of [-13, -6, 0, 6, 13])
      p.line(lx + kk, 17, lx + Math.round(kk * 0.25), 27, "#3a3a2e");
    p.rect(lx - 9, 22, 18, 1, "#3a3a2e");
    for (let y = 18; y < 56; y++)
      p.px(lx + 6, y, y % 2 ? "#58563f" : "#3a3a2e");
    p.rect(lx + 5, 56, 3, 4, "#7e7a5e");
    p.px(lx + 5, 56, "#aea38a");
    return (this.lampLayer = k);
  }

  // A heart monitor on the floor, its screen kept for the race.
  private crtArt(): Layer {
    if (this.crtLayer) return this.crtLayer;
    const [k, kc] = layer();
    const p = pen(kc);
    for (let y = 286; y < 298; y++)
      for (let x = 14; x < 156; x++)
        if (((x - 85) / 74) ** 2 + ((y - 291) / 6) ** 2 < 1)
          p.px(x, y, "#070505");
    p.rr(10, 190, 140, 100, 5, "#070505");
    const BODY = ["#181112", "#22181a", "#2e2123", "#3b2a2b", "#4d3533"].map(
      hex,
    );
    for (let y = 191; y < 289; y++)
      for (let x = 11; x < 149; x++) {
        if (!inside(x, y, 11, 191, 138, 98, 5)) continue;
        const v =
          0.3 +
          0.5 * clamp(1 - Math.hypot((x - 60) / 160, (y - 190) / 120), 0, 1);
        p.px(x, y, rgb(pick(BODY, v, x, y)));
      }
    p.rect(14, 191, 132, 1, "#61423b");
    p.rr(17, 195, 126, 76, 6, "#070505");
    p.rr(18, 196, 124, 74, 6, "#0f0a0a");
    for (let y = 197; y < 270; y += 2)
      for (let x = 19; x < 141; x++)
        if (inside(x, y, 18, 196, 124, 74, 6)) p.px(x, y, "#0b0606");
    for (let y = 209; y < 258; y += 6)
      for (let x = 27; x < 114; x += 6) p.px(x, y, "#2a0b0b");
    p.disc(32, 280, 4, "#070505");
    p.disc(32, 280, 3, "#2e2123");
    p.px(31, 278, "#61423b");
    p.disc(48, 280, 4, "#070505");
    p.disc(48, 280, 3, "#2e2123");
    p.px(47, 278, "#61423b");
    p.rect(64, 277, 44, 6, "#070505");
    p.rect(65, 278, 42, 4, "#22181a");
    for (let x = 67; x < 105; x += 3) p.px(x, 280, "#3b2a2b");
    p.rect(118, 276, 22, 8, "#070505");
    p.rect(119, 277, 20, 6, "#61423b");
    p.rect(121, 279, 12, 1, "#3b2a2b");
    p.rect(121, 281, 8, 1, "#3b2a2b");
    p.sag(150, 220, 168, 296, 10, "#181112");
    p.sag(150, 232, 176, 298, 8, "#140c0c");
    return (this.crtLayer = k);
  }

  // The ledger, lying open on the floor in perspective, a toe tag on a string.
  private ledgerArt(): Layer {
    if (this.ledgerLayer) return this.ledgerLayer;
    const [k, kc] = layer();
    const p = pen(kc),
      R = rng(61);
    const ox = 404,
      oy = 262,
      BW = 128,
      BH = 66,
      K = 0.46,
      cs = Math.cos(0.1),
      sn = Math.sin(0.1);
    const uv = (x: number, y: number) => {
      const dx = x - ox,
        dy = (y - oy) / K;
      return [dx * cs + dy * sn + BW / 2, -dx * sn + dy * cs + BH / 2];
    };
    const on = (x: number, y: number) => {
      const [u, v] = uv(x, y);
      return u >= 0 && u < BW && v >= 0 && v < BH;
    };
    const lit = (x: number, y: number) =>
      clamp(1 - Math.hypot((x - 250) / 300, (y - 240) / 160), 0, 1);
    const PAPER = ["#4d3533", "#61423b", "#7e7a5e", "#aea38a", "#d9cfbd"].map(
      hex,
    );
    const COVER = ["#22181a", "#2e2123", "#3b1214", "#5e1416"].map(hex);
    for (let y = 226; y < H; y++)
      for (let x = 330; x < 478; x++) {
        if (!on(x, y)) {
          if (on(x - 2, y - 2)) p.px(x, y, "#070505");
          continue;
        }
        const [u, v] = uv(x, y),
          L = lit(x, y);
        if (u < 2 || u >= BW - 2 || v < 2 || v >= BH - 2) {
          p.px(x, y, rgb(pick(COVER, 0.3 + L * 0.8, x, y)));
          continue;
        }
        if (Math.abs(u - BW / 2) < 2) {
          p.px(x, y, "#22181a");
          continue;
        }
        const curl = 1 - Math.min(1, Math.abs(u - BW / 2) / 10) * 0.25;
        let c = pick(
          PAPER,
          (0.45 + L * 0.65) * (Math.abs(u - BW / 2) < 10 ? curl : 1),
          x,
          y,
        );
        if (v > 10 && (Math.floor(v) - 10) % 6 === 0)
          c = pick(PAPER, 0.3 + L * 0.4, x, y);
        p.px(x, y, rgb(c));
        const row = Math.floor((v - 11) / 6),
          inRow = (v - 11) % 6;
        if (row >= 0 && row < 8 && inRow >= 2 && inRow < 4) {
          const uu = u < BW / 2 ? u : u - BW / 2;
          if (uu > 6 && uu < 40 && R() < 0.5) p.px(x, y, "#3b2a2b");
          if (uu > 46 && uu < 58 && R() < 0.6)
            p.px(x, y, row % 3 === 1 ? "#9a2620" : "#3b2a2b");
        }
        if (u > 10 && u < 50 && v > 4 && v < 8 && R() < 0.6)
          p.px(x, y, "#22181a");
        if (u > 74 && u < 114 && v > 4 && v < 8 && R() < 0.6)
          p.px(x, y, "#22181a");
        const sx = u - 52,
          sy = v - 14,
          ang = Math.atan2(sy, sx),
          rr = Math.hypot(sx, sy);
        if (rr < 3.4 * (0.6 + 0.4 * Math.abs(Math.cos(ang * 2.5))))
          p.px(x, y, "#d8392c");
      }
    for (let t = 0; t < 22; t++) {
      const x = ox + Math.round(t * 0.4) + 2,
        y = oy + 10 + t;
      if (y < H) {
        p.px(x, y, "#9a2620");
        p.px(x + 1, y, "#5e1416");
      }
    }
    const tx = 456,
      ty = 276;
    p.line(448, 266, tx, ty, "#7e7a5e", 1);
    p.rr(tx - 1, ty, 14, 8, 1, "#070505");
    p.rr(tx, ty + 1, 12, 6, 1, "#aea38a");
    p.px(tx + 2, ty + 3, "#22181a");
    p.rect(tx + 5, ty + 3, 5, 1, "#61423b");
    p.rect(tx + 5, ty + 5, 3, 1, "#61423b");
    return (this.ledgerLayer = k);
  }

  // An old-game "clue" highlight: a shimmering outline and a glint.
  private glint(p: Pen, k: Layer, f: number, still: boolean) {
    if (!k.edge) {
      const d = k
        .getContext("2d", { willReadFrequently: true })!
        .getImageData(0, 0, W, H).data;
      const solid = (x: number, y: number) => {
        const i = (y * W + x) * 4;
        return d[i + 3] > 0 && d[i] + d[i + 1] + d[i + 2] > 40;
      };
      const edge: [number, number][] = [];
      let top: [number, number] = [0, H];
      for (let y = 1; y < H - 1; y++)
        for (let x = 1; x < W - 1; x++) {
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
      k.edge = edge;
      k.top = top;
    }
    const lv = still ? 0.85 : 0.55 + 0.4 * Math.sin(f * 0.4);
    for (const [x, y] of k.edge)
      p.px(
        x,
        y,
        rgb(pick(GLOW, lv + (((x + y + f) >> 2) & 1 ? 0.1 : -0.1), x, y)),
      );
    const s = still ? 2 : [0, 1, 2, 3, 2, 1][Math.floor(f / 3) % 6];
    const [gx, gy] = [k.top![0] + 4, k.top![1] - 3];
    if (s) {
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
  }

  // A black doorway in a stone frame; the auctioneer leans out from behind its right side.
  private doorway(p: Pen, f: number, still: boolean) {
    const { x: X, y: Y, w: DW } = DOOR,
      ar = DW / 2,
      cx = X + ar,
      BOT = 181;
    const inArch = (x: number, y: number, r: number) =>
      y >= Y + ar || (x - cx + 0.5) ** 2 + (y - Y - ar + 0.5) ** 2 <= r * r;
    for (let y = Y - 3; y < BOT; y++)
      for (let x = X - 3; x < X + DW + 3; x++) {
        if (inArch(x, y, ar) && x >= X && x < X + DW) continue;
        if (!inArch(x, y, ar + 3)) continue;
        const edge = !inArch(x, y, ar + 2) || x === X - 3 || x === X + DW + 2;
        const left = x < cx,
          top = y < Y + ar;
        const stone = edge
          ? "#120b0b"
          : top
            ? y % 4 === 0
              ? "#2e2123"
              : "#3b2a2b"
            : left
              ? (y - Y) % 6 === 0
                ? "#2e2123"
                : "#3b2a2b"
              : (y - Y) % 6 === 0
                ? "#1a1213"
                : "#22181a";
        p.px(x, y, stone);
      }
    for (let y = Y; y < BOT; y++)
      for (let x = X; x < X + DW; x++)
        if (inArch(x, y, ar)) p.px(x, y, "#030202");
    for (let x = X - 4; x < X + DW + 4; x++) {
      p.px(x, BOT, x < cx ? "#4d3533" : "#3b2a2b");
      p.px(x, BOT + 1, "#120b0b");
    }
    // What leans out: a hat brim, half a face, a shoulder, four fingers on the stone.
    const E = X + DW - 1,
      body = "#0c0707",
      rim = "#1f1516";
    for (let y = Y + 9; y < Y + 17; y++)
      for (let x = E - 7; x <= E; x++) p.px(x, y, x === E - 7 ? rim : body);
    for (let x = E - 11; x <= E; x++)
      p.px(x, Y + 17, x < E - 9 ? rim : "#140c0c");
    for (let y = Y + 18; y < Y + 28; y++) {
      const x0 = E - 6 + (y > Y + 25 ? 1 : 0);
      for (let x = x0; x <= E; x++)
        p.px(x, y, x === x0 ? "#2a1d1e" : "#120b0b");
    }
    for (let y = Y + 29; y < Y + 50; y++) {
      const x0 = E - 8 - Math.min(4, Math.floor((y - Y - 29) / 2));
      for (let x = x0; x <= E; x++) {
        if (y > Y + 44 && (x + y) % 2) continue;
        p.px(
          x,
          y,
          x === x0 && y < Y + 40 ? rim : y > Y + 40 ? "#070404" : body,
        );
      }
    }
    for (let k = 0; k < 4; k++) {
      const fy = Y + 31 + k * 2;
      p.px(E + 1, fy, "#4d3533");
      p.px(E + 2, fy, "#61423b");
      p.px(E + 3, fy, k === 3 ? "#3b2a2b" : "#4d3533");
    }
    const blink = !still && f % 97 <= 3,
      glow = !still && f % 160 < 10;
    if (!blink) p.px(E - 4, Y + 21, glow ? "#ff5a4e" : "#d8392c");
    for (let x = E - 4; x <= E - 1; x++)
      p.px(x, Y + 25, (x + f) % 7 === 0 && !still ? "#3b2a2b" : "#2e2123");
  }

  private candle(
    p: Pen,
    view: RoomView,
    id: PlayerId,
    slot: number,
    f: number,
  ) {
    const { model, hi } = view;
    const row = model.players.find((r) => r.id === id)!;
    const c = this.shape(id),
      x = candleX(slot, model.players.length),
      unit = waxUnit(model);
    const w = model.players.length > 10 ? 6 : c.w,
      bx = x - Math.floor(w / 2);
    const h = Math.round(6 + row.points * unit),
      hMax = Math.round(6 + row.max * unit),
      lit = row.canWin;
    const picked = hi === id,
      you = row.you;
    const body = you
      ? ["#3b1214", "#5e1416", "#9a2620"]
      : lit
        ? ["#7e7a5e", "#aea38a", "#d9cfbd"]
        : ["#22181a", "#3b2a2b", "#61423b"];
    for (let y = BASE - hMax; y < BASE - h; y++) {
      if (y % 2 === 0) {
        p.px(bx, y, picked ? "#7e7a5e" : "#3b2a2b");
        p.px(bx + w - 1, y, picked ? "#7e7a5e" : "#3b2a2b");
      }
    }
    if (hMax > h)
      for (let xx = bx; xx < bx + w; xx += 2)
        p.px(xx, BASE - hMax, picked ? "#aea38a" : "#4d3533");
    for (let y = -2; y <= 2; y++)
      for (let xx = -w; xx <= w; xx++)
        if ((xx / w) ** 2 + (y / 2.2) ** 2 <= 1)
          p.px(x + xx, BASE + y, y < 0 ? body[1] : body[0]);
    for (let kk = 0; kk < w; kk++) {
      const top = BASE - h + (c.top[kk] || 0);
      p.rect(
        bx + kk,
        top,
        1,
        BASE - top,
        kk === 0 || kk === w - 1 ? body[0] : kk < w / 2 ? body[2] : body[1],
      );
      p.px(bx + kk, top, lit ? (you ? "#d8392c" : "#efe6dc") : "#0f0a0a");
    }
    for (const d of c.drips) {
      const xx = bx + Math.max(-1, Math.min(w, d.col)),
        len = Math.min(d.len, h - 2);
      if (len > 0)
        p.rect(
          xx,
          BASE - h + 1,
          1,
          len,
          you ? "#9a2620" : lit ? "#d9cfbd" : "#3b2a2b",
        );
    }
    const wy = BASE - h + Math.min(...c.top.slice(0, w)) - 1;
    p.rect(x, wy - 1, 1, 2, "#0f0a0a");
    if (picked)
      for (let xx = bx - 2; xx < bx + w + 2; xx++)
        if ((xx + f) % 3) p.px(xx, BASE + 4, "#aea38a");
    return { x, y: wy - 1, lit, ph: c.ph, you };
  }

  draw(f: number, view: RoomView): void {
    const c = this.ctx,
      { model, still, hi, hot } = view,
      p = pen(c);
    const wall = this.use(model);
    const { mat, kind } = this.room();
    const unit = waxUnit(model);
    const n = model.players.length;
    const lights: { x: number; y: number; k: number }[] = [];
    model.order.forEach((id, slot) => {
      const row = model.players.find((r) => r.id === id)!;
      if (!row.canWin) return;
      const ph = this.shape(id).ph;
      const fl = still
        ? 1
        : 1 + 0.14 * Math.sin(f * 0.9 + ph) + 0.08 * Math.sin(f * 2.3 + ph * 3);
      lights.push({
        x: candleX(slot, n),
        y: BASE - 6 - row.points * unit,
        k: (fl * 0.5 * 6) / Math.max(6, n),
      });
    });
    lights.push({ x: 80, y: 232, k: 0.32 });
    const img = c.createImageData(W, H),
      d = img.data;
    const PAL = [BRICK, BRICK, FLOOR_B, FLOOR, PAINT].map((r) => r.map(hex));
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x,
          kd = kind[i],
          o = i * 4;
        if (kd === 5) {
          d[o] = 7;
          d[o + 1] = 5;
          d[o + 2] = 5;
          d[o + 3] = 255;
          continue;
        }
        let v = y < 182 ? 0.16 + 0.1 * (y / 182) : 0.03;
        for (const L of lights) {
          const dx = (x - L.x) / (y < 182 ? 110 : 60),
            dy = (y - L.y) / (y < 182 ? 90 : 26);
          v += (L.k * 0.5) / (1 + dx * dx + dy * dy);
        }
        v *= mat[i];
        const col = pick(PAL[kd], Math.min(1, v), x, y);
        d[o] = col[0];
        d[o + 1] = col[1];
        d[o + 2] = col[2];
        d[o + 3] = 255;
      }
    c.putImageData(img, 0, 0);
    this.quantize(c);

    c.drawImage(this.chalk(model, wall, hi), 0, 0);
    for (const l of wall.lines) {
      const t = l.cell;
      if (!t || t.state !== "live" || !(still || f % 8 < 5)) continue;
      const len = Math.min(
          l.x1 - l.x0 - 8,
          Math.round(t.name.length * 2.3) + 4,
        ),
        x0 = l.side ? l.x1 - 2 - len : l.x0 + 2;
      for (let x = x0; x < x0 + len; x += 2)
        p.px(x, l.y - 2, t.owner === model.you ? "#ff8a1e" : "#efe6dc");
      p.px(l.side ? x0 - 3 : x0 + len + 2, l.y - 3, "#d8392c");
    }
    c.drawImage(this.lamp(), 0, 0);
    if (hot === "chain") {
      this.glint(p, this.lamp(), f, still);
      for (const [x, y, c] of this.chainWords)
        p.px(x, y, c === "#58563f" ? "#d9cfbd" : "#efe6dc");
    }
    this.doorway(p, f, still);

    c.drawImage(this.crtArt(), 0, 0);
    race(p, model, hi, 26, 210, 86, 44, f, still, 1);
    if (still || f % 10 < 6) p.px(144, 280, "#d8392c");
    c.drawImage(this.ledgerArt(), 0, 0);
    if (hot === "crt") this.glint(p, this.crtArt(), f, still);
    if (hot === "ledger") this.glint(p, this.ledgerArt(), f, still);

    const flames = model.order.map((id, slot) =>
      this.candle(p, view, id, slot, f),
    );
    for (const fl of flames) {
      if (!fl.lit) {
        const age = still ? 6 : f % 40;
        for (let k = 0; k < 14; k++) {
          const yy = fl.y - 2 - k - Math.floor(age / 3),
            xx = fl.x + Math.round(Math.sin((k + age) * 0.5) * (1 + k / 6));
          if (k * 3 < 40 - age) p.px(xx, yy, k < 5 ? "#7e7a5e" : "#3b2a2b");
        }
        continue;
      }
      const jit = still ? 0 : Math.round(Math.sin(f * 1.7 + fl.ph * 5));
      const h =
          6 + (still ? 0 : (f + Math.floor(fl.ph * 10)) % 5 === 0 ? 1 : 0),
        x = fl.x,
        y = fl.y - 1;
      for (let r = -5; r <= 5; r++)
        for (let q = -4; q <= 4; q++)
          if (q * q + r * r * 0.6 <= 16 && ((x + q + y + r) & 1) === 0)
            p.px(x + q, y - 2 + r, "#8a4a28");
      for (let k = 0; k < h; k++) {
        const t = k / h,
          wdt = t < 0.6 ? 1 : 0;
        p.rect(
          x + (k > h * 0.6 ? jit : 0) - wdt,
          y - k,
          1 + wdt * 2,
          1,
          t < 0.3 ? FLAME[1] : t < 0.7 ? FLAME[2] : FLAME[3],
        );
      }
      p.px(x, y - 1, FLAME[0]);
      if (fl.you) p.px(x + jit, y - h, "#d8392c");
    }
  }

  private quantize(c: CanvasRenderingContext2D) {
    const L = lut(),
      img = c.getImageData(0, 0, W, H),
      d = img.data;
    if (!this.vig) {
      this.vig = new Float32Array(W * H);
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const e = Math.hypot((x - 240) / 290, (y - 150) / 200);
          this.vig[y * W + x] =
            e < 0.6 ? 1 : Math.max(0.1, 1 - (e - 0.6) * 1.8);
        }
    }
    for (let i = 0, n = W * H; i < n; i++) {
      const x = i % W,
        y = (i / W) | 0,
        o = i * 4;
      const off = (BAYER[(y & 3) * 4 + (x & 3)] / 16 - 0.47) * 26,
        v = this.vig[i];
      const r = clamp(d[o] * v + off, 0, 255) >> 3,
        g = clamp(d[o + 1] * v + off, 0, 255) >> 3,
        b = clamp(d[o + 2] * v + off, 0, 255) >> 3;
      const q = QPAL[L[(r << 10) | (g << 5) | b]];
      d[o] = q[0];
      d[o + 1] = q[1];
      d[o + 2] = q[2];
    }
    c.putImageData(img, 0, 0);
  }
}

/** The race on a monitor: a step per day, a spike where someone scored. Returns where each line ends. */
export function race(
  p: Pen,
  model: StandingsModel,
  hi: PlayerId | null,
  X0: number,
  Y0: number,
  RW: number,
  RH: number,
  f: number,
  still: boolean,
  scale: number,
): { id: PlayerId; y: number }[] {
  const days = Math.max(2, model.days.length),
    step = RW / (days - 1);
  const top = raceTop(model);
  const Y = (v: number) => Math.round(Y0 + RH - (v / top) * RH);
  const rows = [...model.players].sort(
    (a, b) =>
      Number(a.you) - Number(b.you) ||
      Number(a.id === hi) - Number(b.id === hi),
  );
  const ends: { id: PlayerId; y: number }[] = [];
  for (const row of rows) {
    const pts = row.race.length ? row.race : [0],
      dead = !row.canWin;
    const col =
      row.id === hi
        ? "#efe6dc"
        : row.you
          ? "#d8392c"
          : dead
            ? "#3b2a2b"
            : "#7d0a11";
    let lx = X0,
      ly = Y(pts[0]);
    for (let d = 1; d < pts.length; d++) {
      const x = Math.round(X0 + d * step),
        y = Y(pts[d]);
      if (y !== ly) {
        p.line(lx, ly, x - 3 * scale, ly, col, scale);
        p.line(x - 3 * scale, ly, x - 2 * scale, ly - 4 * scale, col, scale);
        p.line(
          x - 2 * scale,
          ly - 4 * scale,
          x - 1 * scale,
          ly + 2 * scale,
          col,
          scale,
        );
        p.line(x - 1 * scale, ly + 2 * scale, x, y, col, scale);
      } else p.line(lx, ly, x, y, col, scale);
      lx = x;
      ly = y;
    }
    if (dead) p.line(lx, ly, lx + 4 * scale, ly, col, scale);
    const beat = still || (f + row.id * 5) % 12 < 6;
    if (!dead && beat)
      p.rect(
        lx - scale,
        ly - scale,
        2 * scale + 1,
        2 * scale + 1,
        row.you ? "#ff8a1e" : "#d8392c",
      );
    ends.push({ id: row.id, y: ly });
  }
  return ends;
}

/** The race's top tick: a round number over the leader. */
export function raceTop(model: StandingsModel): number {
  const most = Math.max(4, ...model.players.map((p) => p.points));
  const step = most > 40 ? 10 : most > 14 ? 5 : 2;
  return Math.ceil(most / step) * step;
}

// Pixel text: drawn once in white, then stamped in one colour with no soft edges.
let stampCanvas: HTMLCanvasElement | null = null;
export function stamp(
  c: CanvasRenderingContext2D,
  s: string,
  x: number,
  y: number,
  font: string,
  col: string,
  align?: "right",
): number {
  if (!stampCanvas) {
    stampCanvas = document.createElement("canvas");
    stampCanvas.width = 240;
    stampCanvas.height = 20;
  }
  const kc = stampCanvas.getContext("2d", { willReadFrequently: true });
  if (!kc) return 0;
  kc.clearRect(0, 0, 240, 20);
  kc.font = font;
  kc.fillStyle = "#fff";
  kc.textBaseline = "alphabetic";
  kc.fillText(s, 1, 15);
  const w = Math.min(238, Math.ceil(kc.measureText(s).width) + 2);
  const d = kc.getImageData(0, 0, w, 20).data;
  const ox = align === "right" ? x - w : x;
  c.fillStyle = col;
  for (let yy = 0; yy < 20; yy++)
    for (let xx = 0; xx < w; xx++)
      if (d[(yy * w + xx) * 4 + 3] > 120)
        c.fillRect(ox + xx, y - 15 + yy, 1, 1);
  return w;
}

export const LENS = { Z: 2.5, C: 170, RIN: 118, S: 340 };
const SMALL = "8px 'Silkscreen'";

/** The magnifier: the wall under (sx, sy), closer and in finer pixels, names and owners readable. */
export function drawLens(
  c: CanvasRenderingContext2D,
  model: StandingsModel,
  wall: Wall,
  sx: number,
  sy: number,
  hi: PlayerId | null,
  f: number,
  still: boolean,
): void {
  const { Z, C, RIN, S } = LENS;
  const L = (x: number, y: number) => [
    Math.round((x - sx) * Z + C),
    Math.round((y - sy) * Z + C),
  ];
  const nameOf = (id: PlayerId | null) =>
    id === null
      ? ""
      : (model.players.find((p) => p.id === id)?.name ?? "").toUpperCase();
  c.clearRect(0, 0, S, S);
  const img = c.createImageData(S, S),
    d = img.data;
  const B = ["#120c0c", "#1c1314", "#22181a", "#0f0a0a"].map(hex);
  for (let y = C - RIN; y <= C + RIN; y++)
    for (let x = C - RIN; x <= C + RIN; x++) {
      if ((x - C) ** 2 + (y - C) ** 2 > RIN * RIN) continue;
      const wx = sx + (x - C) / Z,
        wy = sy + (y - C) / Z;
      const off = (Math.floor(wy / 9) % 2) * 9;
      const mortar = wy % 9 > 8.5 || (wx + off) % 18 > 17.5;
      const hsh =
        ((Math.floor((wx + off) / 18) * 73856093) ^
          (Math.floor(wy / 9) * 19349663)) >>>
        0;
      const col = wy > 176 ? B[3] : mortar ? B[0] : hsh % 3 === 0 ? B[2] : B[1],
        o = (y * S + x) * 4;
      d[o] = col[0];
      d[o + 1] = col[1];
      d[o + 2] = col[2];
      d[o + 3] = 255;
    }
  c.putImageData(img, 0, 0);
  c.save();
  c.beginPath();
  c.arc(C, C, RIN, 0, Math.PI * 2);
  c.clip();
  // The doorway stays empty under the glass: whatever was in it is gone when you look.
  const [dx0, dy0] = L(DOOR.x, DOOR.y),
    dr = (DOOR.w / 2) * Z;
  c.fillStyle = "#030202";
  c.beginPath();
  c.moveTo(dx0, dy0 + dr);
  c.arc(dx0 + dr, dy0 + dr, dr, Math.PI, 0);
  c.lineTo(dx0 + DOOR.w * Z, dy0 + DOOR.h * Z);
  c.lineTo(dx0, dy0 + DOOR.h * Z);
  c.closePath();
  c.fill();
  for (const [x, y, col] of doorNoteCache()) {
    const [px, py] = L(x, y);
    c.fillStyle = col;
    c.fillRect(px, py, Math.ceil(Z), Math.ceil(Z));
  }
  const R = rng(99);
  const chalkCol = () => (R() < 0.7 ? "#aea38a" : "#7e7a5e");
  const lo = C - RIN - 4,
    hiB = C + RIN + 4;
  const hline = (x0: number, x1: number, y: number) => {
    const [a, yy] = L(x0, y),
      [b] = L(x1, y);
    if (yy < lo || yy > hiB) return;
    for (let x = Math.max(a, lo); x <= Math.min(b, hiB); x++)
      if (R() > 0.06) {
        c.fillStyle = chalkCol();
        c.fillRect(x, yy + (R() < 0.08 ? 1 : 0), 1, 2);
      }
  };
  const vline = (x: number, y0: number, y1: number) => {
    const [xx, a] = L(x, y0),
      [, b] = L(x, y1);
    if (xx < lo || xx > hiB) return;
    for (
      let y = Math.max(Math.min(a, b), lo);
      y <= Math.min(Math.max(a, b), hiB);
      y++
    )
      if (R() > 0.06) {
        c.fillStyle = chalkCol();
        c.fillRect(xx + (R() < 0.08 ? 1 : 0), y, 2, 1);
      }
  };
  for (const l of wall.lines) {
    hline(l.x0, l.x1, l.y);
    if (l.c < 4 && l.j % 2 === 0) {
      const nl = wall.at(l.region, l.c, l.j + 1);
      if (nl) vline(l.side ? l.x0 : l.x1, l.y, nl.y);
    }
  }
  for (const side of [0, 1]) {
    const a = wall.at(model.sides[side][0], 4, 0),
      b = wall.at(model.sides[side][1], 4, 0);
    if (!a || !b) continue;
    const vx = side ? a.x0 : a.x1;
    vline(vx, a.y, b.y);
    hline(side ? 266 : vx, side ? vx : 214, wall.f4y);
  }
  const [cx, cy] = L(CHAMP.x, CHAMP.y);
  c.strokeStyle = "#9a2620";
  c.lineWidth = 2;
  c.beginPath();
  c.ellipse(cx, cy, 13 * Z, 8 * Z, 0, 0, Math.PI * 2);
  c.stroke();
  stamp(c, "CHAMPION", cx - 22, cy - 10, SMALL, "#7e7a5e");
  if (model.champion) {
    const ch = model.champion;
    const w = stamp(c, ch.name.toUpperCase(), -999, cy + 6, SMALL, "#000");
    stamp(
      c,
      ch.name.toUpperCase(),
      cx - Math.round(w / 2),
      cy + 6,
      SMALL,
      ch.owner === model.you ? "#ff5a4e" : "#efe6dc",
    );
    if (ch.owner !== null) {
      const tag = nameOf(ch.owner);
      const tw = stamp(c, tag, -999, cy + 17, SMALL, "#000");
      stamp(c, tag, cx - Math.round(tw / 2), cy + 17, SMALL, "#8f7f76");
    }
  } else stamp(c, "?", cx - 3, cy + 10, "20px 'Jersey 10'", "#aea38a");
  for (const l of wall.lines) lensLine(c, model, l, L, hi, nameOf, f, still);
  for (const r of wall.labels) {
    const [rx, ry] = L(r.sx, r.sy);
    if (rx > lo - 60 && rx < hiB + 60 && ry > lo - 6 && ry < hiB + 6)
      stamp(c, r.name, rx - 14, ry + 6, SMALL, "#8f7f76");
  }
  c.restore();
  // Glass: a glare, an iron rim, a wooden handle.
  for (let a = 0; a < 50; a++) {
    const t = Math.PI * (1.08 + a / 100);
    c.fillStyle = a % 3 ? "rgba(239,230,220,0.12)" : "rgba(239,230,220,0.26)";
    c.fillRect(
      Math.round(C + (RIN - 14) * Math.cos(t)),
      Math.round(C + (RIN - 14) * Math.sin(t)),
      3,
      3,
    );
  }
  for (let y = C - RIN - 10; y < C + RIN + 10; y++)
    for (let x = C - RIN - 10; x < C + RIN + 10; x++) {
      const r = Math.hypot(x - C + 0.5, y - C + 0.5);
      if (r < RIN || r > RIN + 9) continue;
      const lit = (-(x - C) - (y - C)) / (r * 1.4);
      c.fillStyle =
        r > RIN + 7.5 || r < RIN + 1.5
          ? "#070505"
          : lit > 0.45
            ? "#aea38a"
            : lit > 0
              ? "#7e7a5e"
              : lit > -0.45
                ? "#58563f"
                : "#3a3a2e";
      c.fillRect(x, y, 1, 1);
    }
  for (let t = 0; t < 140; t++) {
    const x = Math.round(C + RIN * 0.76 + t * 0.71),
      y = Math.round(C + RIN * 0.76 + t * 0.71);
    if (x > S - 4 || y > S - 4) break;
    for (let w = -8; w <= 8; w++) {
      const col =
        t < 14
          ? Math.abs(w) > 5
            ? "#070505"
            : w < 0
              ? "#7e7a5e"
              : "#3a3a2e"
          : Math.abs(w) >= 7
            ? "#070505"
            : w < -3
              ? "#7a5446"
              : w < 2
                ? "#61423b"
                : "#3b2a2b";
      c.fillStyle = col;
      c.fillRect(x + Math.round(w * 0.71), y - Math.round(w * 0.71), 2, 2);
    }
  }
}

let noteCache: [number, number, string][] | null = null;
const doorNoteCache = () => (noteCache ??= [...doorNote(), ...chainNote()]);

// One line under the glass: seed and team, then the owner's tag; a finished score gives way first.
function lensLine(
  c: CanvasRenderingContext2D,
  model: StandingsModel,
  l: Line,
  L: (x: number, y: number) => number[],
  hi: PlayerId | null,
  nameOf: (id: PlayerId | null) => string,
  f: number,
  still: boolean,
) {
  const { C, RIN } = LENS;
  const t = l.cell,
    [ax, ay] = L(l.x0, l.y),
    [bx] = L(l.x1, l.y);
  if (!t) return;
  if (
    ay < C - RIN - 10 ||
    ay > C + RIN + 10 ||
    bx < C - RIN - 10 ||
    ax > C + RIN + 10
  )
    return;
  const own = t.owner,
    lost = t.state === "lost",
    live = t.state === "live",
    picked = hi !== null && own === hi,
    you = own !== null && own === model.you;
  const nameCol = picked ? "#efe6dc" : lost ? "#7e7a5e" : "#d9cfbd";
  const nx = ax + 3;
  const sw = stamp(c, String(t.seed), nx, ay - 3, SMALL, "#a0705a");
  const nw = stamp(
    c,
    t.name.toUpperCase(),
    nx + sw + 1,
    ay - 3,
    SMALL,
    nameCol,
  );
  if (lost) {
    c.fillStyle = "#9a2620";
    c.fillRect(nx + sw + 1, ay - 7, nw - 2, 1);
  }
  c.font = SMALL;
  const hasScore = t.score !== null,
    scW = hasScore ? Math.ceil(c.measureText(String(t.score)).width) + 4 : 0;
  const x0 = nx + sw + nw + 3,
    room = bx - 3 - x0;
  let tag = nameOf(own),
    ty = ay - 3,
    tx = x0,
    showScore = hasScore;
  const wOf = (s: string) => (s ? Math.ceil(c.measureText(s).width) + 4 : 0);
  if (tag && wOf(tag) + scW > room) {
    const short = tag.slice(0, 3);
    if (wOf(short) + scW <= room) tag = short;
    else if (!live && wOf(tag) <= room) showScore = false;
    else if (!live && wOf(short) <= room) {
      tag = short;
      showScore = false;
    } else if (l.c >= 2) {
      tx = nx;
      ty = ay + 11;
    } else tag = "";
  }
  if (showScore)
    stamp(
      c,
      String(t.score),
      bx - 3,
      ay - 3,
      SMALL,
      live ? "#ff8a1e" : t.state === "won" ? "#efe6dc" : "#7e7a5e",
      "right",
    );
  let liveX = nx;
  if (tag) {
    const tw = wOf(tag) - 4;
    c.fillStyle = you ? "#9a2620" : picked ? "#d9cfbd" : "#3b2a2b";
    c.fillRect(tx, ty - 8, tw + 4, 9);
    stamp(
      c,
      tag,
      tx + 1,
      ty,
      SMALL,
      you ? "#efe6dc" : picked ? "#120c0c" : "#c9b0a4",
    );
    if (ty > ay) liveX = tx + tw + 8;
  }
  if (live && (still || f % 8 < 5))
    stamp(
      c,
      `LIVE ${model.clocks[l.region] ?? ""}`.trim(),
      liveX,
      ay + 11,
      SMALL,
      "#ff5a4e",
    );
}

// The things you can pick up, painted once and kept, so lifting one only copies a picture.
const kept = new Map<string, HTMLCanvasElement>();
function held(
  name: string,
  w: number,
  h: number,
  paint: (c: CanvasRenderingContext2D) => void,
): HTMLCanvasElement | null {
  const hit = kept.get(name);
  if (hit) return hit;
  const k = document.createElement("canvas");
  k.width = w;
  k.height = h;
  const c = k.getContext("2d");
  if (!c) return null;
  paint(c);
  kept.set(name, k);
  return k;
}

/** Paints the monitor, the case file and the ledger ahead of time, one per idle moment. */
export function prepareHeld(): () => void {
  const jobs: [
    string,
    number,
    number,
    (c: CanvasRenderingContext2D) => void,
  ][] = [
    ["book", 300, 170, paintBook],
    ["crt", 260, 170, paintCrt],
    ["file", 170, 190, paintFile],
  ];
  let timer = 0;
  const next = () => {
    const job = jobs.shift();
    if (!job) return;
    held(...job);
    timer = window.setTimeout(next, 50);
  };
  timer = window.setTimeout(next, 300);
  return () => window.clearTimeout(timer);
}

/** The monitor, picked up: drawn at 260x170 and shown at 4x. */
export function drawBigCrt(
  c: CanvasRenderingContext2D,
  model: StandingsModel,
  hi: PlayerId | null,
): { id: PlayerId; y: number }[] {
  c.clearRect(0, 0, 260, 170);
  const art = held("crt", 260, 170, paintCrt);
  if (art) c.drawImage(art, 0, 0);
  return race(pen(c), model, hi, 20, 34, 116, 82, 0, true, 1);
}

function paintCrt(c: CanvasRenderingContext2D): void {
  const p = pen(c);
  const BODY = ["#181112", "#22181a", "#2e2123", "#3b2a2b", "#4d3533"].map(hex);
  p.rr(0, 0, 260, 170, 8, "#070505");
  for (let y = 1; y < 169; y++)
    for (let x = 1; x < 259; x++) {
      if (!inside(x, y, 1, 1, 258, 168, 8)) continue;
      p.px(
        x,
        y,
        rgb(
          pick(
            BODY,
            0.3 + 0.55 * clamp(1 - Math.hypot((x - 60) / 300, y / 200), 0, 1),
            x,
            y,
          ),
        ),
      );
    }
  p.rect(8, 1, 244, 1, "#61423b");
  p.rr(9, 9, 242, 142, 8, "#070505");
  p.rr(10, 10, 240, 140, 8, "#0f0a0a");
  for (let y = 11; y < 150; y += 2)
    for (let x = 11; x < 249; x++)
      if (inside(x, y, 10, 10, 240, 140, 8)) p.px(x, y, "#0b0606");
  for (let y = 34; y < 132; y += 8)
    for (let x = 20; x < 156; x += 8) p.px(x, y, "#2a0b0b");
  p.rect(173, 16, 1, 128, "#3b1214");
  p.disc(24, 160, 4, "#070505");
  p.disc(24, 160, 3, "#2e2123");
  p.disc(40, 160, 4, "#070505");
  p.disc(40, 160, 3, "#2e2123");
  p.rect(232, 158, 4, 4, "#d8392c");
}

/** A case file, picked up: 170x190 at 4x. */
export function drawFile(c: CanvasRenderingContext2D): void {
  c.clearRect(0, 0, 170, 190);
  const art = held("file", 170, 190, paintFile);
  if (art) c.drawImage(art, 0, 0);
}

function paintFile(c: CanvasRenderingContext2D): void {
  const p = pen(c),
    R = rng(13);
  const FOLDER = ["#3b2a2b", "#4d3533", "#61423b", "#7a5446"].map(hex),
    PAPER = ["#7e7a5e", "#aea38a", "#d9cfbd", "#efe6dc"].map(hex);
  p.rr(4, 0, 50, 14, 3, "#070505");
  p.rr(5, 1, 48, 13, 3, "#61423b");
  p.rr(0, 8, 170, 182, 3, "#070505");
  for (let y = 9; y < 189; y++)
    for (let x = 1; x < 169; x++)
      if (inside(x, y, 1, 9, 168, 180, 3))
        p.px(
          x,
          y,
          rgb(
            pick(
              FOLDER,
              0.45 +
                0.4 * clamp(1 - Math.hypot((x - 170) / 260, y / 260), 0, 1),
              x,
              y,
            ),
          ),
        );
  for (let y = 18; y < 186; y++)
    for (let x = 10; x < 162; x++) {
      const v =
        0.55 +
        0.45 * clamp(1 - Math.hypot((x - 170) / 240, (y - 10) / 260), 0, 1);
      p.px(x, y, rgb(pick(PAPER, v, x, y)));
    }
  p.rect(162, 20, 1, 166, "#3b2a2b");
  p.rr(84, 12, 10, 22, 4, "#3a3a2e");
  p.rr(86, 14, 6, 18, 3, "#58563f");
  p.rr(87, 15, 4, 14, 2, "#3a3a2e");
  for (let y = -6; y <= 6; y++)
    for (let x = -4; x <= 4; x++)
      if (
        (x / 4) ** 2 + (y / 6) ** 2 <= 1 &&
        Math.round(Math.hypot(x, y * 0.8) * 1.2) & 1
      )
        p.px(150 + x, 30 + y, "#9a2620");
  for (let t = 0; t < 140; t++) {
    const a = (t / 140) * 6.28,
      r = 9 + (R() - 0.5) * 1.4;
    if (R() < 0.75)
      p.px(
        Math.round(146 + r * Math.cos(a)),
        Math.round(176 + r * 0.8 * Math.sin(a)),
        R() < 0.7 ? "#5e1416" : "#9a2620",
      );
  }
}

/** The ledger, picked up: 300x170 at 4x. */
export function drawBook(c: CanvasRenderingContext2D): void {
  c.clearRect(0, 0, 300, 170);
  const art = held("book", 300, 170, paintBook);
  if (art) c.drawImage(art, 0, 0);
}

function paintBook(c: CanvasRenderingContext2D): void {
  const p = pen(c),
    R = rng(29);
  const COVER = ["#22181a", "#2e2123", "#3b1214", "#5e1416"].map(hex),
    PAPER = ["#7e7a5e", "#aea38a", "#d9cfbd", "#efe6dc"].map(hex);
  p.rr(0, 4, 300, 166, 4, "#070505");
  for (let y = 5; y < 169; y++)
    for (let x = 1; x < 299; x++)
      if (inside(x, y, 1, 5, 298, 164, 4))
        p.px(
          x,
          y,
          rgb(
            pick(
              COVER,
              0.35 +
                0.5 * clamp(1 - Math.hypot((x - 150) / 300, y / 220), 0, 1),
              x,
              y,
            ),
          ),
        );
  for (let y = 9; y < 165; y++)
    for (let x = 6; x < 294; x++) {
      const fromSpine = Math.abs(x - 150);
      if (fromSpine < 2) {
        p.px(x, y, "#22181a");
        continue;
      }
      let v =
        0.6 +
        0.35 * clamp(1 - Math.hypot((x - 120) / 300, (y - 20) / 240), 0, 1);
      if (fromSpine < 12) v *= 0.75 + fromSpine / 48;
      if (y > 26 && (y - 26) % 9 === 0) v -= 0.12;
      p.px(x, y, rgb(pick(PAPER, v, x, y)));
    }
  p.rect(150, 0, 3, 8, "#9a2620");
  for (let y = 165; y < 170; y++) {
    p.px(151, y, "#9a2620");
    p.px(152, y, "#5e1416");
  }
  for (let t = 0; t < 120; t++) {
    const a = (t / 120) * 6.28,
      r = 8 + (R() - 0.5) * 1.2;
    if (R() < 0.75)
      p.px(
        Math.round(44 + r * Math.cos(a)),
        Math.round(150 + r * 0.8 * Math.sin(a)),
        R() < 0.7 ? "#5e1416" : "#9a2620",
      );
  }
}

/** Labels at the line ends, pushed apart so none overlap. */
export function spread<T extends { y: number }>(ends: T[], gap: number): T[] {
  const s = ends.map((e) => ({ ...e })).sort((a, b) => a.y - b.y);
  for (let k = 1; k < s.length; k++)
    if (s[k].y - s[k - 1].y < gap) s[k].y = s[k - 1].y + gap;
  return s;
}
