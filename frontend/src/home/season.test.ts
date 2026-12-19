import { stageFor } from "./hooks";
import { seasonStatus, selectionSunday } from "./season";

const DAY = 86_400_000;

describe("season", () => {
  it("finds Selection Sunday", () => {
    expect(selectionSunday(2024)).toBe(Date.UTC(2024, 2, 17));
    expect(selectionSunday(2025)).toBe(Date.UTC(2025, 2, 16));
    expect(selectionSunday(2026)).toBe(Date.UTC(2026, 2, 15));
    expect(selectionSunday(2027)).toBe(Date.UTC(2027, 2, 14));
  });

  it("says where the season is", () => {
    const base = {
      year: 2026,
      now: 0,
      field: true,
      cutoff: null,
      open: false,
      over: false,
    };
    expect(seasonStatus({ ...base, open: true, cutoff: 1.5 * DAY }).line).toBe(
      "TIP-OFF IN 1 DAY",
    );
    expect(seasonStatus({ ...base, open: true, cutoff: 0.5 * DAY }).line).toBe(
      "TIP-OFF IN 12 HOURS",
    );
    expect(seasonStatus({ ...base, open: true, cutoff: -DAY }).line).toBe(
      "AUCTIONS ARE OPEN",
    );
    expect(seasonStatus(base).line).toBe("THE TOURNAMENT IS ON");
    expect(seasonStatus({ ...base, over: true }).tag).toBe("2026 FINAL");
  });
});

describe("stageFor", () => {
  it("fits the whole scene on a wide window", () => {
    expect(stageFor(1440, 900)).toEqual({ scale: 1, left: 0, top: 0 });
  });

  it("crops to the TV on a phone", () => {
    const stage = stageFor(390, 844);
    expect(stage.scale).toBeCloseTo(390 / 860);
    expect(stage.left + 720 * stage.scale).toBeCloseTo(195, 0);
  });
});
