// Pixel icons for the TV's screens, drawn in the room's palette.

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
// A ball for the live bracket.
const BALL = [
  "................",
  ".....rrkrrr.....",
  "...rcrrkrrrrr...",
  "..rkrrrkrrrkrr..",
  "..rrkrrkrrkrrr..",
  ".rrrkrrkrrkrrrr.",
  ".rrrkrrkrrkrrrr.",
  ".kkkkkkkkkkkkkk.",
  ".rrrkrrkrrkrrrr.",
  ".rrrkrrkrrkrrrr.",
  "..rrkrrkrrkrrr..",
  "..rkrrrkrrrkrr..",
  "...rrrrkrrrrr...",
  ".....rrkrrr.....",
  "................",
  "................",
];

// A cassette for last season's replay.
const TAPE = [
  "................",
  "................",
  "................",
  ".mmmmmmmmmmmmmm.",
  ".mggggggggggggm.",
  ".mgccccccccccgm.",
  ".mgcrrrrrrrrcgm.",
  ".mgccccccccccgm.",
  ".mggggggggggggm.",
  ".mggkkkggkkkggm.",
  ".mgkcmkggkmckgm.",
  ".mggkkkggkkkggm.",
  ".mggggggggggggm.",
  ".mmmmmmmmmmmmmm.",
  "................",
  "................",
];

// A money bag: everyone starts with the same.
const BAG = [
  "................",
  ".....m....m.....",
  "......mccm......",
  ".......mm.......",
  "......mccm......",
  ".....cccccc.....",
  "....cccrcccc....",
  "...cccrrrrccc...",
  "..cccrcrcccccm..",
  "..ccccrrrccccm..",
  "..cccccrcrcccm..",
  "..cccrrrrccccm..",
  "...ccccrccccm...",
  "....mmmmmmmm....",
  "................",
  "................",
];

// A stopwatch: the clock decides.
const WATCH = [
  "......cccc......",
  ".......mm.......",
  ".....gmmmmg.....",
  "...mmccccccmm...",
  "..mccccrcccccm..",
  "..mccccrcccccm..",
  ".mcccccrccccccm.",
  ".mcccccrrrrcccm.",
  ".mccccccccccccm.",
  ".mccccccccccccm.",
  "..mccccccccccm..",
  "..mccccccccccm..",
  "...mmccccccmm...",
  ".....gmmmmg.....",
  "................",
  "................",
];

// A trophy: wins are points.
const TROPHY = [
  "................",
  "...cccccccccc...",
  ".mmccccrrccccmm.",
  ".m.cccrrrcccc.m.",
  ".m.ccccrrcccc.m.",
  "..mccccrrccccm..",
  "....cccrrccc....",
  ".....ccrrcc.....",
  "......cccc......",
  ".......mm.......",
  ".......mm.......",
  "......mmmm......",
  ".....cccccc.....",
  "....mmmmmmmm....",
  "................",
  "................",
];

// A candle for the lobby's circle.
const CANDLE = [
  ".......r........",
  "......rr........",
  "......rcr.......",
  ".....rccr.......",
  "......rr........",
  ".......k........",
  "......cccc......",
  "......cccm......",
  ".....ccccm......",
  "......cccm......",
  "......cccm......",
  "......cccm......",
  "......cccm......",
  "....mmmmmmmm....",
  "...gggggggggg...",
  "................",
];

// A shot clock for the auction: bids run against it.
const SHOT_CLOCK = [
  "................",
  "................",
  ".mmmmmmmmmmmmmm.",
  ".mkkkkkkkkkkkkm.",
  ".mkkrrrkkrkrkkm.",
  ".mkkkkrkkrkrkkm.",
  ".mkkrrrkkrrrkkm.",
  ".mkkrkkkkkkrkkm.",
  ".mkkrrrkkkkrkkm.",
  ".mkkkkkkkkkkkkm.",
  ".mmmmmmmmmmmmmm.",
  "......gmmg......",
  "......gmmg......",
  "....mmmmmmmm....",
  "................",
  "................",
];

// A magnifying glass for the standings wall.
const GLASS = [
  "................",
  "....mmmmm.......",
  "...mgggggm......",
  "..mgcgggggm.....",
  "..mgcgggggm.....",
  "..mgggggggm.....",
  "..mgggggggm.....",
  "..mgggggggm.....",
  "...mgggggm......",
  "....mmmmmmm.....",
  "..........mm....",
  "...........rr...",
  "............rr..",
  ".............rr.",
  "..............r.",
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
export const Ball = (p: { className?: string }) => (
  <Pixels rows={BALL} {...p} />
);
export const Tape = (p: { className?: string }) => (
  <Pixels rows={TAPE} {...p} />
);
export const Bag = (p: { className?: string }) => <Pixels rows={BAG} {...p} />;
export const Watch = (p: { className?: string }) => (
  <Pixels rows={WATCH} {...p} />
);
export const Trophy = (p: { className?: string }) => (
  <Pixels rows={TROPHY} {...p} />
);
export const Candle = (p: { className?: string }) => (
  <Pixels rows={CANDLE} {...p} />
);
export const ShotClock = (p: { className?: string }) => (
  <Pixels rows={SHOT_CLOCK} {...p} />
);
export const Glass = (p: { className?: string }) => (
  <Pixels rows={GLASS} {...p} />
);
