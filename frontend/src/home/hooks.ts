import { useCallback, useEffect, useRef, useState } from "react";

import { Ambience } from "./sound";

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
export const STAGE_W = 1440;
const STAGE_H = 900;
const TV_W = 860;

export type Stage = { scale: number; left: number; top: number };

/** Fit the whole scene, or crop to the middle `keep` pixels when the whole scene would be too small. */
export function stageFor(vw: number, vh: number, keep = TV_W): Stage {
  const whole = Math.min(vw / STAGE_W, vh / STAGE_H);
  const tv = Math.min(vw / keep, vh / STAGE_H);
  const scale = whole >= tv * 0.75 ? whole : tv;
  return {
    scale,
    left: Math.round(vw / 2 - (STAGE_W / 2) * scale),
    top: Math.round(vh / 2 - (STAGE_H / 2) * scale),
  };
}

export function useStage(keep = TV_W): Stage {
  const [stage, setStage] = useState(() =>
    stageFor(window.innerWidth, window.innerHeight, keep),
  );
  useEffect(() => {
    const update = () =>
      setStage(stageFor(window.innerWidth, window.innerHeight, keep));
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [keep]);
  return stage;
}

const SOUND_KEY = "mma:sound";

function soundWanted(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) !== "off";
  } catch {
    return true;
  }
}

function rememberSound(on: boolean): void {
  try {
    localStorage.setItem(SOUND_KEY, on ? "on" : "off");
  } catch {
    // Nowhere to remember it; the default holds.
  }
}

/** The soundtrack: it starts on the first click or key unless the visitor turned it off before. */
export function useSound() {
  const ambience = useRef<Ambience | null>(null);
  const [on, setOn] = useState(false);

  const play = useCallback(() => {
    ambience.current ??= new Ambience();
    const started = ambience.current.start();
    setOn(started);
    return started;
  }, []);

  useEffect(() => {
    const events = ["click", "keydown"] as const;
    const done = () =>
      events.forEach((t) => window.removeEventListener(t, first, true));
    // Browsers only allow sound after a gesture, so wait for one.
    function first(e: Event) {
      if (e instanceof KeyboardEvent && e.key === "Escape") return;
      done();
      // A first press on the knob itself is left to the knob.
      if (!(e.target as Element | null)?.closest?.("[data-sound-knob]")) {
        play();
      }
    }
    if (soundWanted()) {
      events.forEach((t) => window.addEventListener(t, first, true));
    }
    return () => {
      done();
      ambience.current?.close();
    };
  }, [play]);

  const toggle = () => {
    if (on) {
      ambience.current?.stop();
      setOn(false);
      rememberSound(false);
    } else {
      rememberSound(play());
    }
  };

  const flicker = useCallback(() => ambience.current?.flicker(), []);

  return { on, toggle, flicker };
}
