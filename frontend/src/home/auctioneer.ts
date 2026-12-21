// The auctioneer's silhouette, shared by the lobby and the end of the auction: top hat, broad
// shoulders, a faint rim where light catches him. He's only ever seen in part.
import { pen } from "./pixels";

export const SPRITE_W = 48;
export const SPRITE_H = 160;
/** His eyes in the sprite: x, and whether it's the brighter one. */
export const EYES = [
  [18, false],
  [19, false],
  [27, false],
  [28, true],
] as const;
export const EYE_Y = 26;

let sprite: Uint8ClampedArray | null = null;

/** The sprite's RGBA pixels, drawn once. */
export function auctioneerSprite(): Uint8ClampedArray {
  if (sprite) return sprite;
  const k = document.createElement("canvas");
  k.width = SPRITE_W;
  k.height = SPRITE_H;
  const c = k.getContext("2d", { willReadFrequently: true })!,
    q = pen(c),
    body = "#0f0a0a",
    cx = 24,
    oy = 6;
  for (let y = 38; y < SPRITE_H; y++) {
    const w = Math.min(24, 6 + (y - 38) * 2);
    q.rect(cx - w, oy + y - 6, w * 2, 1, body);
  }
  q.rect(cx - 9, oy + 14, 18, 18, body);
  q.rect(cx - 8, oy + 13, 16, 1, body);
  q.rect(cx - 8, oy + 32, 16, 1, body);
  q.rect(cx - 4, oy + 33, 8, 4, body);
  q.rect(cx - 16, oy + 11, 32, 2, body);
  q.rect(cx - 9, oy - 4, 18, 15, body);
  q.rect(cx - 9, oy + 8, 18, 2, "#1a0707");
  // A faint rim where the light catches him.
  const d = c.getImageData(0, 0, SPRITE_W, SPRITE_H).data;
  const solid = (x: number, y: number) =>
    x >= 0 &&
    y >= 0 &&
    x < SPRITE_W &&
    y < SPRITE_H &&
    d[(y * SPRITE_W + x) * 4 + 3] > 0;
  for (let y = 0; y < SPRITE_H; y++)
    for (let x = 0; x < SPRITE_W; x++)
      if (solid(x, y) && (!solid(x + 1, y) || !solid(x, y - 1)))
        q.px(x, y, "#1e1415");
  for (let i = -6; i <= 6; i += 2)
    q.px(cx + i, oy + 27 + (Math.abs(i) > 4 ? -1 : 0), "#22181a");
  return (sprite = c.getImageData(0, 0, SPRITE_W, SPRITE_H).data);
}
