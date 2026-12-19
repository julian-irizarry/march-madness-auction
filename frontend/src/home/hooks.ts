import { useEffect, useState } from "react";

const QUERY = "(prefers-reduced-motion: reduce)";

export function useReducedMotion(): boolean {
  const [still, setStill] = useState(
    () =>
      typeof window.matchMedia === "function" &&
      window.matchMedia(QUERY).matches,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== "function") {
      return;
    }
    const mq = window.matchMedia(QUERY);
    const update = () => setStill(mq.matches);
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return still;
}

// The scene is 1440x900; the TV and its knobs span about 860 of that around x 720.
const STAGE_W = 1440;
const STAGE_H = 900;
const TV_W = 860;

export type Stage = { scale: number; left: number; top: number };

/** Fit the whole scene, or crop to the TV when the whole scene would be too small. */
export function stageFor(vw: number, vh: number): Stage {
  const whole = Math.min(vw / STAGE_W, vh / STAGE_H);
  const tv = Math.min(vw / TV_W, vh / STAGE_H);
  const scale = whole >= tv * 0.75 ? whole : tv;
  return {
    scale,
    left: Math.round(vw / 2 - (STAGE_W / 2) * scale),
    top: Math.round(vh / 2 - (STAGE_H / 2) * scale),
  };
}

export function useStage(): Stage {
  const [stage, setStage] = useState(() =>
    stageFor(window.innerWidth, window.innerHeight),
  );
  useEffect(() => {
    const update = () =>
      setStage(stageFor(window.innerWidth, window.innerHeight));
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return stage;
}
