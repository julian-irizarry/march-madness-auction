import { useEffect, useRef } from "react";

import { H, Scene, type SceneView, W } from "./scene";

const FRAME_MS = 83;

/** The animated room behind the menu, about 12 frames a second. */
export function SceneCanvas(view: SceneView) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<Scene | null>(null);
  const latest = useRef(view);
  const frame = useRef(0);

  useEffect(() => {
    latest.current = view;
    if (view.still) {
      scene.current?.draw(frame.current, view);
    }
  });

  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) {
      return;
    }
    const s = new Scene(ctx, () => s.draw(frame.current, latest.current));
    scene.current = s;
    let timer: number | undefined;
    const tick = () => {
      frame.current++;
      s.draw(frame.current, latest.current);
      if (!latest.current.still) {
        timer = window.setTimeout(tick, FRAME_MS);
      }
    };
    tick();
    return () => {
      window.clearTimeout(timer);
      scene.current = null;
    };
  }, [view.still]);

  return (
    <canvas
      ref={canvas}
      width={W}
      height={H}
      aria-hidden="true"
      className="home-canvas"
    />
  );
}
