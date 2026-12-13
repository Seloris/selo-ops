import { describe, expect, it } from "vitest";
import { createWorktreeSweep } from "../../src/features/projects/projects.cleanup.js";
import type { AutoCleanup, CleanupResult } from "../../src/features/projects/projects.schema.js";
import { createTestClock } from "../setup.js";

// `project` BR-18: when Selo Ops' own cleanup runs, a fake cleanup counting its passes.

describe("worktree sweep", () => {
  const newSweep = () => {
    const clock = createTestClock();
    const passes: string[] = [];
    const recorded: AutoCleanup[] = [];
    const landingReads: string[][] = [];
    let isLanding = false;
    let result: CleanupResult | null = { removed: [{ worktree: "tags", sizeBytes: 2048 }], failed: [], freedBytes: 2048 };
    const sweep = createWorktreeSweep({
      cleanup: {
        sweep: (id) => {
          passes.push(id);
          if (id === "broken") return Promise.reject(new Error("git failed"));
          return Promise.resolve(result);
        },
      },
      projectIds: () => ["broken", "ledger"],
      isOn: () => Promise.resolve(true),
      landingProjects: (ids) => {
        landingReads.push(ids);
        return Promise.resolve(new Set(isLanding ? ids : []));
      },
      record: (_id, last) => recorded.push(last),
      clock,
    });
    return {
      sweep,
      clock,
      passes,
      recorded,
      landingReads,
      landing: (value: boolean) => (isLanding = value),
      answer: (value: CleanupResult | null) => (result = value),
    };
  };

  it("passes on each project at once, a failed one not stopping the next, and records what it removed", async () => {
    // Arrange
    const { sweep, passes, recorded } = newSweep();

    // Act
    await sweep.tick();

    // Assert
    expect(passes).toEqual(["broken", "ledger"]);
    expect(recorded).toEqual([{ at: "2026-01-01T00:00:00.000Z", removedCount: 1, freedBytes: 2048 }]);
  });

  it("reads the landings once per tick, whatever the projects", async () => {
    // Arrange
    const { sweep, landingReads } = newSweep();

    // Act
    await sweep.tick();

    // Assert
    expect(landingReads).toEqual([["broken", "ledger"]]);
  });

  it("records nothing when no worktree was removed", async () => {
    // Arrange
    const { sweep, recorded, answer } = newSweep();
    answer({ removed: [], failed: [{ worktree: "tags", reason: "remove_failed", message: "denied" }], freedBytes: 0 });

    // Act
    await sweep.tick();

    // Assert
    expect(recorded).toEqual([]);
  });

  it("skips a project while its landing runs, then passes a few seconds after it ended, not 10 minutes", async () => {
    // Arrange
    const { sweep, clock, passes, landing } = newSweep();
    await sweep.tick();
    passes.length = 0;
    landing(true);
    clock.set("2026-01-01T00:01:00.000Z");
    await sweep.tick();
    const duringLanding = [...passes];
    landing(false);

    // Act
    clock.set("2026-01-01T00:01:02.000Z");
    await sweep.tick();
    const tooSoon = [...passes];
    clock.set("2026-01-01T00:01:07.000Z");
    await sweep.tick();

    // Assert
    expect(duringLanding).toEqual([]);
    expect(tooSoon).toEqual([]);
    expect(passes).toEqual(["broken", "ledger"]);
  });
});
