import { describe, expect, it } from "vitest";
import { autoCleanupText, cleanupToastOf, sizeText } from "./cleanup.ts";

// toLocaleString's French group and decimal spacing may be a narrow no-break space.
const nbsp = (s: string) => s.replace(new RegExp("[\\u00a0\\u202f]", "g"), " ");

describe("sizeText (workbench FR-59)", () => {
  it("gives bytes, kilobytes and megabytes whole, gigabytes with one decimal", () => {
    expect(sizeText(0)).toBe("0 o");
    expect(sizeText(2048)).toBe("2 Ko");
    expect(sizeText(200 * 1024 * 1024)).toBe("200 Mo");
    expect(nbsp(sizeText(17.25 * 1024 ** 3))).toBe("17,3 Go");
  });
});

describe("cleanupToastOf (workbench FR-59)", () => {
  it("counts the worktrees removed with the space freed, and names those not removed with their reason", () => {
    // Act
    const toast = cleanupToastOf({
      removed: [{ worktree: "a", sizeBytes: 1024 ** 3 }, { worktree: "b", sizeBytes: 1024 ** 3 }],
      failed: [{ worktree: "c", reason: "uncommitted", message: null }, { worktree: "d", reason: "remove_failed", message: "fatal: locked" }],
      freedBytes: 2 * 1024 ** 3,
    });

    // Assert
    expect(nbsp(toast.title)).toBe("2 worktrees supprimés · 2,0 Go libérés");
    expect(toast.hint).toBe("Non supprimés : c (modifications non commitées), d (refusé par git)");
  });

  it("says one worktree removed in the singular, with no hint when none failed", () => {
    expect(cleanupToastOf({ removed: [{ worktree: "a", sizeBytes: 2048 }], failed: [], freedBytes: 2048 })).toEqual({ title: "1 worktree supprimé · 2 Ko libérés", hint: undefined });
  });
});

describe("autoCleanupText (workbench FR-59, project BR-18)", () => {
  it("counts the worktrees its own pass removed with the space freed, and says nothing before any", () => {
    expect(nbsp(autoCleanupText({ at: "2026-12-07T10:00:00.000Z", removedCount: 3, freedBytes: 1.5 * 1024 ** 3 }) ?? "")).toBe("3 worktrees nettoyés · 1,5 Go libérés");
    expect(autoCleanupText({ at: "2026-12-07T10:00:00.000Z", removedCount: 1, freedBytes: 2048 })).toBe("1 worktree nettoyé · 2 Ko libérés");
    expect(autoCleanupText(null)).toBeNull();
  });
});
