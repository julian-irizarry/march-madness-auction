import type { Match } from "../api/protocol";
import type { GameState } from "../game/useGame";
import { draftJson, lotsCsv } from "./export";
import { buildModel, type StandingsModel } from "./model";
import sample from "./sample-2026.json";

const data = sample as unknown as GameState & { now: number; matches: Match[] };
const model = buildModel({
  game: data.game,
  field: data.field,
  matches: new Map(data.matches.map((m) => [m.id, m])),
  standings: data.standings,
  you: data.you,
  now: data.now,
});

test("the CSV has a row per lot, in the order they sold", () => {
  const lines = lotsCsv(model).trimEnd().split("\r\n");
  expect(lines[0]).toBe("sold,team,seed,region,owner,price,points,alive");
  expect(lines).toHaveLength(model.lots.length + 1);
  expect(lines[1].startsWith("1,")).toBe(true);
  expect(lines.some((l) => l.includes(",Bundle,"))).toBe(true);
});

test("CSV cells are quoted and can't start a formula", () => {
  const evil: StandingsModel = {
    ...model,
    players: model.players.map((p, i) =>
      i === 0 ? { ...p, name: "=HYPERLINK()" } : p,
    ),
    lots: model.lots.map((l, i) => (i === 0 ? { ...l, name: 'A "B", C' } : l)),
  };
  const csv = lotsCsv(evil);
  expect(csv).toContain(`"A ""B"", C"`);
  if (model.lots.some((l) => l.owner === model.players[0].id)) {
    expect(csv).toContain("'=HYPERLINK()");
  }
  expect(csv).not.toMatch(/(^|,)=HYPERLINK/m);
});

test("the JSON lists players by standing, with every lot", () => {
  const out = JSON.parse(draftJson(model, "ABC123"));
  expect(out.code).toBe("ABC123");
  expect(out.players.map((p: { name: string }) => p.name)).toEqual(
    model.order.map((id) => model.players.find((p) => p.id === id)?.name),
  );
  expect(out.lots).toHaveLength(model.lots.length);
});
