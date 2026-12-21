import { useEffect, useLayoutEffect, useRef } from "react";

import { H, LobbyScene, type LobbyView, W } from "./scene";

const FRAME_MS = 83;

/** The animated circle, about 12 frames a second; `strikes` counts match strikes. */
type Props = LobbyView & { strikes: number };

export function LobbyCanvas({ strikes, ...view }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<LobbyScene | null>(null);
  const latest = useRef(view);
  const frame = useRef(0);

  useEffect(() => {
    latest.current = view;
    if (view.still) {
      scene.current?.draw(frame.current, view);
    }
  });

  useEffect(() => {
    if (strikes > 0) {
      scene.current?.strike(latest.current.still);
      if (latest.current.still)
        scene.current?.draw(frame.current, latest.current);
    }
  }, [strikes]);

  // The first frame is drawn before the page paints, so the room never shows empty.
  useLayoutEffect(() => {
    const ctx = canvas.current?.getContext("2d", { willReadFrequently: true });
    if (!ctx) {
      return;
    }
    const s = new LobbyScene(ctx);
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
      className="lobby-canvas"
    />
  );
}
