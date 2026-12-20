import { useEffect, useRef } from "react";

export type Dir = "up" | "down" | "left" | "right";
type Box = { x: number; y: number; w: number; h: number };

const KEYS: Record<string, Dir> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
};

// The box closest to `from` in direction `dir`, weighing sideways drift double; -1 if none lies that way.
export function nearest(from: Box, boxes: Box[], dir: Dir): number {
  const cx = from.x + from.w / 2,
    cy = from.y + from.h / 2;
  let best = -1,
    bestScore = Infinity;
  boxes.forEach((b, i) => {
    const dx = b.x + b.w / 2 - cx,
      dy = b.y + b.h / 2 - cy;
    const ahead =
      dir === "right" ? dx : dir === "left" ? -dx : dir === "down" ? dy : -dy;
    const side =
      dir === "left" || dir === "right" ? Math.abs(dy) : Math.abs(dx);
    if (ahead <= 1) return;
    const score = ahead + side * 2;
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  });
  return best;
}

const FOCUSABLE = "button:not([disabled]), a[href], input:not([disabled])";

// Arrow keys move focus to the nearest control on screen inside whatever root is live.
export function useArrowFocus(getRoot: () => HTMLElement | null) {
  const root = useRef(getRoot);
  root.current = getRoot;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const dir = KEYS[e.key];
      if (!dir || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const r = root.current();
      if (!r) return;
      const els = Array.from(r.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.tabIndex >= 0 && el.getClientRects().length > 0,
      );
      if (els.length === 0) return;
      e.preventDefault();
      const at = document.activeElement as HTMLElement | null;
      if (!at || !els.includes(at)) {
        els[0].focus();
        return;
      }
      const box = (el: HTMLElement) => {
        const b = el.getBoundingClientRect();
        return { x: b.left, y: b.top, w: b.width, h: b.height };
      };
      const others = els.filter((el) => el !== at);
      const i = nearest(box(at), others.map(box), dir);
      if (i >= 0) others[i].focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
