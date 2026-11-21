import { describe, expect, it } from "vitest";
import { launchBlock, sizeBadge, TITLE_MAX, todoCheck } from "./todoView.ts";

const item = { size: null, weeklyPercent: null, fiveHourPercent: null, duration: null, isEstimating: false, launchedOn: null };

describe("sizeBadge (workbench FR-19, todo BR-02, BR-03)", () => {
  it("shows the size and its shares of the weekly and 5-hour quotas, a decimal with a comma", () => {
    expect(sizeBadge({ ...item, size: "M", weeklyPercent: 3, fiveHourPercent: 30 })).toBe("M · 3 % sem. · 30 % 5 h");
    expect(sizeBadge({ ...item, size: "S", weeklyPercent: 0.5, fiveHourPercent: 12.5 })).toBe("S · 0,5 % sem. · 12,5 % 5 h");
  });

  it("shows a duration written before the shares as it is, and a size chosen with neither alone", () => {
    expect(sizeBadge({ ...item, size: "M", duration: "1–4 h" })).toBe("M · 1–4 h");
    expect(sizeBadge({ ...item, size: "XL" })).toBe("XL");
  });

  it("reads « Estimation… » while estimated, « Taille ? » when none", () => {
    expect(sizeBadge({ ...item, isEstimating: true })).toBe("Estimation…");
    expect(sizeBadge(item)).toBe("Taille ?");
  });

  it("shows a size chosen while its estimate still runs, never « Estimation… »", () => {
    expect(sizeBadge({ ...item, size: "L", duration: "~1 j", isEstimating: true })).toBe("L · ~1 j");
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
