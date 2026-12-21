// The end of the auction in the dark: a burst of static, then the auctioneer creeping in from
// the left edge, never more than his hat, a shoulder and his eyes.
import {
  auctioneerSprite,
  EYE_Y,
  EYES,
  SPRITE_H,
  SPRITE_W,
} from "../home/auctioneer";
import { BAYER, pen, rng } from "../home/pixels";

// The sweep before the lights go out: a pause, each region in turn (a glide, then a rest), then the
// championship, held.
export const SWEEP_START_MS = 600;
export const SWEEP_GLIDE_MS = 1800;
export const SWEEP_STEP_MS = SWEEP_GLIDE_MS + 800;
const SWEEP_HOLD_MS = 1600;
export const SWEEP_MS =
  SWEEP_START_MS + 4 * SWEEP_STEP_MS + SWEEP_GLIDE_MS + SWEEP_HOLD_MS;

export const W = 480;
export const H = 300;
// Timings from the lights going out, in ms.
const STATIC_MS = 420;
const CREEP_FROM = 500,
  CREEP_MS = 2600;

const ease = (t: number) => 1 - (1 - t) ** 3;

export class FinaleScene {
  constructor(private c: CanvasRenderingContext2D) {}

  /** `t`: ms since the lights went out; `flare` lights his eyes up for the smash to GAME OVER. */
  draw(t: number, f: number, still: boolean, flare: boolean): void {
    const c = this.c,
      p = pen(c);
    c.fillStyle = "#030202";
    c.fillRect(0, 0, W, H);
    // A dim red haze behind him, so the silhouette reads.
    const k = still
      ? 1
      : ease(Math.min(1, Math.max(0, (t - CREEP_FROM) / CREEP_MS)));
    for (let y = 60; y < H; y++)
      for (let x = 0; x < 200; x++) {
        const d = Math.hypot((x - 40) / 150, (y - 190) / 120);
        if (d < 1 && (1 - d) * 16 * k > BAYER[(y & 3) * 4 + (x & 3)] + 4)
          p.px(x, y, d < 0.45 ? "#1a0707" : "#120606");
      }
    this.auctioneer(p, k, f, still, flare);
    if (!still && t < STATIC_MS) this.snow(p, f, 1 - t / STATIC_MS);
  }

  private auctioneer(
    p: ReturnType<typeof pen>,
    k: number,
    f: number,
    still: boolean,
    flare: boolean,
  ): void {
    if (k <= 0) return;
    const a = auctioneerSprite(),
      S = 2,
      th = 1.05 - 0.6 * k,
      cs = Math.cos(th),
      sn = Math.sin(th),
      PX = -70 + 120 * k,
      PY = 230,
      LX = 24,
      LY = 42;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < 200; x++) {
        const dx = (x - PX) / S,
          dy = (y - PY) / S;
        const u = Math.round(LX + dx * cs + dy * sn),
          v = Math.round(LY - dx * sn + dy * cs);
        if (u < 0 || v < 0 || u >= SPRITE_W || v >= SPRITE_H) continue;
        const i = (v * SPRITE_W + u) * 4;
        if (a[i + 3] === 0) continue;
        p.px(x, y, `rgb(${a[i]},${a[i + 1]},${a[i + 2]})`);
      }
    if (!still && !flare && f % 53 < 2) return;
    for (const [lx, bright] of EYES) {
      const dx = (lx - LX) * S,
        dy = (EYE_Y - LY) * S;
      const col = flare
        ? bright
          ? "#ff5a4e"
          : "#d8392c"
        : bright
          ? "#9a2620"
          : "#5e1416";
      p.rect(
        Math.round(PX + dx * cs - dy * sn),
        Math.round(PY + dx * sn + dy * cs),
        2,
        2,
        col,
      );
    }
  }

  private snow(p: ReturnType<typeof pen>, f: number, left: number): void {
    const r = rng(f * 7 + 3);
    for (let i = 0; i < 9000 * left; i++) {
      const x = Math.floor(r() * W),
        y = Math.floor(r() * H);
      p.px(x, y, r() < 0.8 ? "#3b2a2b" : r() < 0.5 ? "#aea38a" : "#5e1416");
    }
  }
}
