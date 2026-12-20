export interface TeamInfo {
  shortName: string;
  urlName: string;
  seed: number;
  region: string;
  purchasePrice?: number;
  points?: number;
}

export interface PlayerInfo {
  name: string;
  gameId: string;
  balance: number;
  points: number;
  teams: TeamInfo[];
}

export function normalizeTeamKey(
  team: Pick<TeamInfo, "shortName" | "urlName" | "region" | "seed">,
) {
  if (team.region === "bundle" && team.seed > 0) {
    return `bundle:${team.seed}`;
  }

  return (team.urlName || team.shortName || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}
