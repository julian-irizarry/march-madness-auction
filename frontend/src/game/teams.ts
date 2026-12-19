// Turns the server's field and lots into the shapes the rails and bracket draw.
//
// A lot is one bracket line, or every line of a bundled seed. A line whose First
// Four game is unplayed holds both teams and shows as "A/B".
import type {
  Field,
  Game,
  Lot,
  Match,
  Round,
  Scoring,
  Slot,
  Standing,
} from "../api/protocol";
import type { PlayerInfo, TeamInfo } from "../Utils";

export type Names = Map<string, string>;

const ROUND_NUMBER: Record<Round, number> = {
  play_in: 0,
  round_of64: 1,
  round_of32: 2,
  sweet16: 3,
  elite8: 4,
  final_four: 5,
  title: 6,
};

/** Team names by ESPN id, from every side of every game. */
export function teamNames(matches: Map<string, Match>): Names {
  const names: Names = new Map();
  matches.forEach((m) => m.sides.forEach((s) => names.set(s.team, s.name)));
  return names;
}

/** ESPN's logo for a team id; empty for anything that isn't one. */
export function logoUrl(team?: string): string {
  return team && /^\d+$/.test(team)
    ? `https://a.espncdn.com/i/teamlogos/ncaa/500/${team}.png`
    : "";
}

function slotOf(field: Field, id: number): Slot | undefined {
  return field.slots.find((s) => s.id === id);
}

export function slotTeam(slot: Slot, names: Names): TeamInfo {
  const label = slot.teams.map((t) => names.get(t) ?? "TBD").join("/");
  return {
    shortName: label || `${slot.region} ${slot.seed}`,
    urlName: slot.teams.length === 1 ? slot.teams[0] : `slot${slot.id}`,
    seed: slot.seed,
    region: slot.region,
  };
}

/** What a lot looks like on the block: a line, or a seed bundle. */
export function lotTeam(lot: Lot, field: Field, names: Names): TeamInfo {
  const slots = lot.slots
    .map((id) => slotOf(field, id))
    .filter((s): s is Slot => Boolean(s));
  if (slots.length === 1) {
    return slotTeam(slots[0], names);
  }
  const seed = slots[0]?.seed ?? 0;
  return {
    shortName: `${seed}-seed bundle`,
    urlName: "",
    seed,
    region: "bundle",
  };
}

/** Every line of the bracket, one team (or First Four pair) each. */
export function allTeams(field: Field, names: Names): TeamInfo[] {
  return field.slots.map((s) => slotTeam(s, names));
}

function lotById(game: Game, id: number): Lot | undefined {
  return game.lots.find((l) => l.id === id);
}

/** The lots still to come after the one on the block, as bracket lines. */
export function remainingTeams(
  game: Game,
  field: Field,
  names: Names,
): TeamInfo[] {
  const phase = game.phase;
  const upcoming =
    phase.phase === "auction"
      ? phase.order.slice(phase.index + 1)
      : phase.phase === "lobby"
        ? game.lots.map((l) => l.id)
        : [];
  return upcoming.flatMap((id) =>
    (lotById(game, id)?.slots ?? [])
      .map((s) => slotOf(field, s))
      .filter((s): s is Slot => Boolean(s))
      .map((s) => slotTeam(s, names)),
  );
}

/** Points a lot has earned: wins by its teams in games that started after it sold. */
export function lotPoints(
  lot: Lot,
  boughtAt: number,
  field: Field,
  matches: Map<string, Match>,
  scoring: Scoring,
): number {
  const teams = new Set(
    lot.slots.flatMap((id) => slotOf(field, id)?.teams ?? []),
  );
  let points = 0;
  matches.forEach((m) => {
    const round = ROUND_NUMBER[m.round];
    if (
      m.status.state === "final" &&
      round >= 1 &&
      teams.has(m.status.winner) &&
      m.starts_at >= boughtAt
    ) {
      points += scoring === "doubling" ? 2 ** (round - 1) : 1;
    }
  });
  return points;
}

/** Players keyed by name, with what they own, in seat order. */
export function playerInfos(
  game: Game,
  field: Field,
  names: Names,
  code: string,
  matches: Map<string, Match>,
  standings: Standing[],
): Map<string, PlayerInfo> {
  const points = new Map(standings.map((s) => [s.player, s.points]));
  const infos = new Map<string, PlayerInfo>();
  Object.entries(game.players)
    .sort(([a], [b]) => Number(a) - Number(b))
    .forEach(([id, player]) => {
      const teams = player.won.flatMap((purchase) => {
        const lot = lotById(game, purchase.lot);
        if (!lot) {
          return [];
        }
        return [
          {
            ...lotTeam(lot, field, names),
            purchasePrice: purchase.price,
            points: lotPoints(
              lot,
              purchase.at,
              field,
              matches,
              game.settings.scoring,
            ),
          },
        ];
      });
      infos.set(player.name, {
        name: player.name,
        gameId: code,
        balance: player.balance,
        points: points.get(Number(id)) ?? 0,
        teams,
      });
    });
  return infos;
}

/** Who owns a lot, and for how much. */
export function ownerOf(
  game: Game,
  lot: number,
): { player: number; name: string; price: number; at: number } | null {
  for (const [id, p] of Object.entries(game.players)) {
    const w = p.won.find((x) => x.lot === lot);
    if (w) {
      return { player: Number(id), name: p.name, price: w.price, at: w.at };
    }
  }
  return null;
}
