// Pixel icons for the Play cards, drawn in the room's palette.

const INK: Record<string, string> = {
  c: "#efe6dc",
  m: "#a8968c",
  l: "#c08a5c",
  w: "#8a5a3c",
  d: "#5a3624",
  r: "#e0241f",
};

const GAVEL = [
  "................",
  "................",
  "......mllllllm..",
  ".....mmwwwwwwmm.",
  ".....mmwwwwwwmm.",
  ".....mmddddddmm.",
  "......mddddddm..",
  ".........lw.....",
  "........lw......",
  ".......lw.......",
  "......lw........",
  ".....lw.........",
  "....lw...llllll.",
  "...lw...wwwwwwww",
  "..dd....dddddddd",
  "................",
];

const PADDLE = [
  "....cccccccc....",
  "..cccccccccccc..",
  ".cccccccccccccc.",
  ".cccccrrrrccccc.",
  ".cccccccrrccccc.",
  ".ccccccrrcccccc.",
  ".ccccccrrcccccc.",
  "..cccccrrccccc..",
  "...cccccccccc...",
  ".....cccccc.....",
  "......dwwd......",
  ".......wd.......",
  ".......wd.......",
  ".......wd.......",
  ".......wd.......",
  "......dwwd......",
];

function Pixels({ rows, className }: { rows: string[]; className?: string }) {
  return (
    <svg
      className={className}
      viewBox={`0 0 ${rows[0].length} ${rows.length}`}
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      {rows.flatMap((row, y) =>
        [...row].map((ch, x) =>
          INK[ch] ? (
            <rect
              key={`${x},${y}`}
              x={x}
              y={y}
              width={1}
              height={1}
              fill={INK[ch]}
            />
          ) : null,
        ),
      )}
    </svg>
  );
}

export const Gavel = (p: { className?: string }) => (
  <Pixels rows={GAVEL} {...p} />
);
export const Paddle = (p: { className?: string }) => (
  <Pixels rows={PADDLE} {...p} />
);
