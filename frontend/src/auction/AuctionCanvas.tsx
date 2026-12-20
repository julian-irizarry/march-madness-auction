import { useEffect, useMemo, useRef } from "react";

import { AuctionScene, H, W } from "./scene";
import {
  drawWall,
  logoCache,
  type Sides,
  type Spot,
  stop,
  WALL_H,
  WALL_W,
  type WallSlot,
} from "./wall";

const FRAME_MS = 83;
// The beam rests on the names column: left of centre on the left half, right of it on the right.
const BEAM = { x: [196, 296], y: 138 };
// The wall starts below the top bar.
const TOP = 52;

type Props = {
  still: boolean;
  sides?: Sides;
  regions?: Record<string, WallSlot[]>;
  /** The lit quarter of the bracket. */
  at: Spot;
};

/** The room behind the auction, where a flashlight walks the bracket chalked on the wall. */
export function AuctionCanvas({ still, sides, regions, at }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const walk = Boolean(sides && regions);
  const latest = useRef({ still, sides, regions, at });
  latest.current = { still, sides, regions, at };
  // The chalked wall, dropped whenever the bracket's contents change.
  const wall = useRef<HTMLCanvasElement | null>(null);
  const wallKey = useMemo(
    () => JSON.stringify([sides, regions]),
    [sides, regions],
  );
  useEffect(() => {
    wall.current = null;
  }, [wallKey]);

  useEffect(() => {
    const ctx = canvas.current?.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    const scene = new AuctionScene(ctx, walk ? WALL_W : W, walk ? WALL_H : H);
    const logo = logoCache(() => (wall.current = null));
    const chalked = () => {
      const { sides: sd, regions: rg } = latest.current;
      if (!sd || !rg) return null;
      if (!wall.current) {
        const w = document.createElement("canvas");
        w.width = WALL_W;
        w.height = WALL_H;
        drawWall(
          w.getContext("2d", { willReadFrequently: true })!,
          sd,
          rg,
          logo,
        );
        wall.current = w;
      }
      return wall.current;
    };
    const first = stop(latest.current.at.side, latest.current.at.half);
    let f = 0,
      cx = first[0],
      cy = first[1],
      last = "",
      timer: number | undefined;
    const tick = () => {
      f++;
      const { still: calm, at: a } = latest.current;
      let moving = false;
      if (walk) {
        const [gx, gy] = stop(a.side, a.half);
        const ease = (c: number, g: number) =>
          calm || Math.abs(g - c) < 1 ? g : c + (g - c) * 0.22;
        cx = ease(cx, gx);
        cy = ease(cy, gy);
        moving = cx !== gx || cy !== gy;
        // The beam swings ahead of the wall, then settles back on it.
        const lead = (d: number) => Math.max(-70, Math.min(70, d * 0.35));
        scene.beam = {
          x: BEAM.x[a.side] + lead(gx - cx),
          y: BEAM.y + lead(gy - cy),
        };
      }
      const dim = !calm && scene.dipped(f);
      const w = walk ? chalked() : null;
      // Without a beam the lamp sways, so every frame differs; with one, only movement, a dip or a new wall does.
      const key = walk
        ? `${Math.round(cx)},${Math.round(cy)},${dim},${calm}`
        : `${f}`;
      if (key !== last || w !== latestWall) {
        last = key;
        latestWall = w;
        scene.draw(
          f,
          calm,
          () => {
            if (w)
              ctx.drawImage(
                w,
                0,
                Math.round(cy) + TOP,
                WALL_W,
                H - TOP,
                -Math.round(cx),
                TOP,
                WALL_W,
                H - TOP,
              );
          },
          cx,
          cy,
          dim,
        );
      }
      timer = window.setTimeout(tick, calm && !moving ? 500 : FRAME_MS);
    };
    let latestWall: HTMLCanvasElement | null = null;
    const faces = ["8px 'Silkscreen'", "16px 'Jersey 10'"];
    void Promise.all(faces.map((x) => document.fonts.load(x))).then(tick);
    return () => window.clearTimeout(timer);
  }, [walk]);

  return (
    <canvas
      ref={canvas}
      width={W}
      height={H}
      aria-hidden="true"
      className="auction-canvas"
    />
  );
}
