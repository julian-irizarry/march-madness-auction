import { describe, expect, it } from "vitest";
import { nearest } from "./arrowFocus";

const at = (x: number, y: number) => ({ x, y, w: 10, h: 10 });

describe("nearest", () => {
  // A row of candles with a clipboard below the second one.
  const boxes = [at(0, 0), at(100, 0), at(200, 0), at(110, 100)];

  it("steps along a row", () => {
    expect(nearest(at(100, 0), boxes, "right")).toBe(2);
    expect(nearest(at(100, 0), boxes, "left")).toBe(0);
  });

  it("prefers what is straight ahead over what is merely close", () => {
    expect(nearest(at(100, 0), boxes, "down")).toBe(3);
    expect(nearest(at(110, 100), boxes, "up")).toBe(1);
  });

  it("finds nothing past the edge", () => {
    expect(nearest(at(200, 0), boxes, "right")).toBe(-1);
    expect(nearest(at(0, 0), boxes, "up")).toBe(-1);
  });
});
