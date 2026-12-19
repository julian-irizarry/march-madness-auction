// What home says about the season: a short tag and a countdown line.
import type { SeasonInfo } from "../api/protocol";

const DAY = 86_400_000;

export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "S"}`;
}

// Selection Sunday falls 20 days before the Final Four, the first Saturday in April.
export function selectionSunday(year: number): number {
  const april = new Date(Date.UTC(year, 3, 1)).getUTCDay();
  return Date.UTC(year, 3, 1 + ((6 - april + 7) % 7) - 20);
}

export function seasonStatus(season: SeasonInfo | null): {
  tag: string;
  line: string;
} {
  if (!season) {
    return { tag: "", line: "" };
  }
  const { year, now } = season;
  if (!season.field) {
    const days = Math.ceil((selectionSunday(year) - now) / DAY);
    return {
      tag: `${year} SOON`,
      line:
        days > 0
          ? `${year} BRACKET IN ${plural(days, "DAY")}`
          : `${year} BRACKET ANY DAY NOW`,
    };
  }
  if (season.open) {
    const left = (season.cutoff ?? 0) - now;
    return {
      tag: `${year} OPEN`,
      line:
        left >= DAY
          ? `TIP-OFF IN ${plural(Math.floor(left / DAY), "DAY")}`
          : left > 0
            ? `TIP-OFF IN ${plural(Math.max(1, Math.floor(left / 3_600_000)), "HOUR")}`
            : "AUCTIONS ARE OPEN",
    };
  }
  if (season.over) {
    return { tag: `${year} FINAL`, line: "SEE YOU NEXT MARCH" };
  }
  return { tag: `${year} LIVE`, line: "THE TOURNAMENT IS ON" };
}
