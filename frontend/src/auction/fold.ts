import { type CSSProperties, type RefObject, useEffect, useState } from "react";

// How long a card takes to fold back into its button.
const FOLD_MS = 80;

export type Fold = {
  /** "folding" while the card plays its way back into the button. */
  shown: "shut" | "open" | "folding";
  open: boolean;
  toggle: (button: HTMLElement | null) => void;
  close: () => void;
  /** The button's width, which the card unfolds from. */
  style: CSSProperties;
};

/** A card that unfolds out of its button and folds back in; Escape or a click outside closes it. */
export function useFold(box: RefObject<HTMLElement | null>): Fold {
  const [shown, setShown] = useState<Fold["shown"]>("shut");
  const [width, setWidth] = useState(0);
  const open = shown === "open";
  const close = () => setShown((s) => (s === "open" ? "folding" : s));
  useEffect(() => {
    if (shown !== "folding") return;
    const t = window.setTimeout(() => setShown("shut"), FOLD_MS);
    return () => window.clearTimeout(t);
  }, [shown]);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && close();
    const away = (e: PointerEvent) =>
      box.current?.contains(e.target as Node) || close();
    window.addEventListener("keydown", key);
    document.addEventListener("pointerdown", away);
    return () => {
      window.removeEventListener("keydown", key);
      document.removeEventListener("pointerdown", away);
    };
  }, [open, box]);
  return {
    shown,
    open,
    close,
    toggle: (button) => {
      setWidth(button?.offsetWidth ?? 0);
      if (open) close();
      else setShown("open");
    },
    style: { "--chip-w": `${width}px` } as CSSProperties,
  };
}
