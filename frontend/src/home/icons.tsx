// Pixel icons for the Play cards, drawn in the room's palette.

const INK: Record<string, string> = {
  c: "#efe6dc",
  m: "#a8968c",
  g: "#5e504a",
  k: "#140606",
  r: "#e0241f",
};

// A referee's whistle on its cord: the host runs the game.
const WHISTLE = [
  "...............r",
  "..............r.",
  "..............r.",
  ".............r..",
  "...........mmr..",
  "..........m..m..",
  "........cccmm...",
  ".ccccckkccmmmm..",
  ".mmmmmmmmmmmmmm.",
  ".mmmmmmmmmmmmmg.",
  ".gggggggmmmmmgg.",
  "......mmmmmmmgg.",
  "......gmmmmmggg.",
  ".......gmmmggg..",
  "........gggg....",
  "................",
];

// A tank-top jersey with a red number: joining is suiting up.
const JERSEY = [
  "...ccc....ccc...",
  "...ccc....ccc...",
  "...cccc..cccc...",
  "...cccccccccc...",
  "..cccccccccccc..",
  "..ccccrrrrcccc..",
  "..ccccccrrcccc..",
  "..cccccrrccccc..",
  "..cccccrrccccc..",
  "..ccccrrcccccc..",
  "..ccccrrcccccc..",
  "..ccccrccccccc..",
  "..mmmmmmmmmmmm..",
  "..cccccccccrcc..",
  "..ccccccccrrcc..",
  "................",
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

export const Whistle = (p: { className?: string }) => (
  <Pixels rows={WHISTLE} {...p} />
);
export const Jersey = (p: { className?: string }) => (
  <Pixels rows={JERSEY} {...p} />
);
