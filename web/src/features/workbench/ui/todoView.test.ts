import { describe, expect, it } from "vitest";
import { launchBlock, sizeParts, TITLE_MAX, todoCheck } from "./todoView.ts";

const item = { size: null, weeklyPercent: null, fiveHourPercent: null, duration: null, isEstimating: false, launchedOn: null };

const badge = (it: Parameters<typeof sizeParts>[0]) => sizeParts(it).map((p) => p.text).join(" · ");
const tints = (it: Parameters<typeof sizeParts>[0]) => sizeParts(it).map((p) => p.tint);

describe("sizeParts (workbench FR-60, todo BR-02, BR-03)", () => {
  it("shows the size and its shares of the weekly and 5-hour quotas, marked as an estimate, a decimal with a comma", () => {
    expect(badge({ ...item, size: "M", weeklyPercent: 3, fiveHourPercent: 30 })).toBe("M · ~3 % sem. · ~30 % 5 h");
    expect(badge({ ...item, size: "S", weeklyPercent: 0.5, fiveHourPercent: 12.5 })).toBe("S · ~0,5 % sem. · ~12,5 % 5 h");
  });

  it("tints each size from light to strong, no size apart, an earlier duration not at all", () => {
    expect((["S", "M", "L", "XL"] as const).map((size) => tints({ ...item, size })[0])).toEqual(["s", "m", "l", "xl"]);
    expect(tints(item)).toEqual(["none"]);
    expect(tints({ ...item, size: "L", duration: "~1 j" })).toEqual(["l", null]);
  });

  it("tints each quota share by its own thresholds, whatever the size", () => {
    expect(tints({ ...item, size: "S", weeklyPercent: 0.9, fiveHourPercent: 4.9 })).toEqual(["s", "s", "s"]);
    expect(tints({ ...item, size: "S", weeklyPercent: 1, fiveHourPercent: 5 })).toEqual(["s", "m", "m"]);
    expect(tints({ ...item, size: "S", weeklyPercent: 2, fiveHourPercent: 10 })).toEqual(["s", "l", "l"]);
  });

  it("keeps each size's tints on the measured shares (todo BR-02)", () => {
    expect(tints({ ...item, size: "S", weeklyPercent: 0.6, fiveHourPercent: 4 })).toEqual(["s", "s", "s"]);
    expect(tints({ ...item, size: "M", weeklyPercent: 0.9, fiveHourPercent: 6 })).toEqual(["m", "s", "m"]);
    expect(tints({ ...item, size: "L", weeklyPercent: 1.3, fiveHourPercent: 10 })).toEqual(["l", "m", "l"]);
    expect(tints({ ...item, size: "XL", weeklyPercent: 4, fiveHourPercent: 30 })).toEqual(["xl", "l", "l"]);
  });

  it("shows a duration written before the shares as it is, and a size chosen with neither alone", () => {
    expect(badge({ ...item, size: "M", duration: "1–4 h" })).toBe("M · 1–4 h");
    expect(badge({ ...item, size: "XL" })).toBe("XL");
  });

  it("reads « Estimation… » while estimated, « Taille ? » when none", () => {
    expect(badge({ ...item, isEstimating: true })).toBe("Estimation…");
    expect(badge(item)).toBe("Taille ?");
  });

  it("shows a size chosen while its estimate still runs, never « Estimation… »", () => {
    expect(badge({ ...item, size: "L", duration: "~1 j", isEstimating: true })).toBe("L · ~1 j");
  });
});

describe("launchBlock (workbench FR-22)", () => {
  it("blocks while the project has no dev agent, with its own hover text", () => {
    expect(launchBlock(item, null, "ledger")).toBe("Démarre l'agent dev du projet (ledger/dev dans Sessions live) pour lui confier des à-faire");
  });

  it("blocks once launched, naming the day, whatever the dev agent", () => {
    expect(launchBlock({ ...item, launchedOn: "2026-11-19" }, "dev-1", "ledger")).toBe("Déjà confié à l'agent dev le 2026-11-19");
    expect(launchBlock({ ...item, launchedOn: "2026-11-19" }, null, "ledger")).toBe("Déjà confié à l'agent dev le 2026-11-19");
  });

  it("lets it go with a dev agent, or while the sessions are not read yet", () => {
    expect(launchBlock(item, "dev-1", "ledger")).toBeNull();
    expect(launchBlock(item, undefined, "ledger")).toBeNull();
  });
});

describe("todoCheck (workbench FR-20)", () => {
  it("requires a title", () => {
    expect(todoCheck({ title: "  ", description: "" })).toEqual({ title: "Le titre est obligatoire", description: null, isValid: false });
  });

  it("caps the title at 200 characters and the description at 4000", () => {
    expect(todoCheck({ title: "a".repeat(TITLE_MAX + 1), description: "" }).title).toBe("200 caractères au plus");
    expect(todoCheck({ title: "ok", description: "d".repeat(4001) })).toEqual({ title: null, description: "4000 caractères au plus", isValid: false });
    expect(todoCheck({ title: "a".repeat(TITLE_MAX), description: "d".repeat(4000) }).isValid).toBe(true);
  });
});
