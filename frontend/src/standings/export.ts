// The draft as files to keep: a CSV of every lot, and JSON with the players too.
import type { StandingsModel } from "./model";

/** One row per lot, in the order they sold; unsold lots last. */
export function lotsCsv(model: StandingsModel): string {
  const owner = new Map(model.players.map((p) => [p.id, p.name]));
  const rows = [...model.lots]
    .sort((a, b) => rank(a.sale) - rank(b.sale) || a.seed - b.seed)
    .map((l) => [
      l.sale < 0 ? "" : l.sale + 1,
      l.name,
      l.seed,
      l.bundle ? "Bundle" : l.region,
      l.owner === null ? "" : (owner.get(l.owner) ?? ""),
      l.owner === null ? "" : l.price,
      l.points,
      l.alive ? "yes" : "no",
    ]);
  const head = [
    "sold",
    "team",
    "seed",
    "region",
    "owner",
    "price",
    "points",
    "alive",
  ];
  return (
    [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n"
  );
}

export function draftJson(model: StandingsModel, code: string): string {
  const owner = new Map(model.players.map((p) => [p.id, p.name]));
  return JSON.stringify(
    {
      code,
      scoring: model.scoring,
      players: model.order
        .map((id) => model.players.find((p) => p.id === id))
        .filter((p) => p !== undefined)
        .map((p) => ({
          name: p.name,
          rank: p.rank,
          points: p.points,
          max: p.max,
          spent: p.spent,
          teams: p.lots,
          alive: p.alive,
        })),
      lots: model.lots.map((l) => ({
        team: l.name,
        seed: l.seed,
        region: l.bundle ? null : l.region,
        owner: l.owner === null ? null : (owner.get(l.owner) ?? null),
        price: l.owner === null ? null : l.price,
        points: l.points,
        alive: l.alive,
        sold: l.sale < 0 ? null : l.sale + 1,
      })),
    },
    null,
    2,
  );
}

/** Starts a download of `text` as a file. */
export function download(name: string, type: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

const rank = (sale: number) => (sale < 0 ? Infinity : sale);

// Quoted when needed; a leading = + - @ is defused so spreadsheets don't run it.
function cell(v: string | number): string {
  let s = String(v);
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
