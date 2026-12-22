import { describe, expect, it } from "vitest";
import { endingOf } from "../../src/features/push/push.service.js";

// `session` BR-41, app FR-35: an orchestrator's child's « Job done » reads its end in the notification centre, in place of
// the turn the orchestrator no longer takes for it.
describe("endingOf", () => {
  const done = { state: "job-done" as const, recap: "Tag ajouté au filtre\nDétails plus bas", commits: [{ sha: "0011aabbccdd", subject: "feat(home): tag" }, { sha: "a1b2c3d4e5f6", subject: "fix(home): review" }], landingEntry: null };

  it("gives the recap's first line and the last commit", () => {
    expect(endingOf(done)).toBe("Tag ajouté au filtre · a1b2c3d4 fix(home): review");
  });

  it("adds « en file de merge » once its work waits for its landing, and not after a failed one", () => {
    expect(endingOf({ ...done, landingEntry: { worktree: "tags", status: "ready" } })).toBe("Tag ajouté au filtre · a1b2c3d4 fix(home): review · en file de merge");
    expect(endingOf({ ...done, landingEntry: { worktree: "tags", status: "failed" } })).toBe("Tag ajouté au filtre · a1b2c3d4 fix(home): review");
  });

  it("says « en file de test » while its work waits for its test (`project` BR-56)", () => {
    const landingEntry = { worktree: "tags", status: "ready" as const, isHeld: false, sha: "a1b2c3d", review: null, isReviewUnreadable: false, isInGuidedReview: false, isAwaitingTest: true, untestedMigrations: [] };
    expect(endingOf({ ...done, landingEntry })).toBe("Tag ajouté au filtre · a1b2c3d4 fix(home): review · en file de test");
  });

  it("gives the recap alone with no commit, and nothing with no recap or in another state", () => {
    expect(endingOf({ ...done, commits: [] })).toBe("Tag ajouté au filtre");
    expect(endingOf({ ...done, recap: null })).toBeNull();
    expect(endingOf({ ...done, recap: "  " })).toBeNull();
    expect(endingOf({ ...done, state: "turn-ended" })).toBeNull();
  });
});
