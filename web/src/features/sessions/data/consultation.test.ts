import { describe, expect, it } from "vitest";
import { doneRunOf } from "./consultation.ts";
import type { Session } from "./sessionView.ts";

// Only the fields doneRunOf reads.
const child = (overrides: Partial<Session> = {}) => ({ parentId: "parent-1", isLanding: false, landedBy: null, state: "job-done", isArchived: false, runId: "run-2", ...overrides }) as Session;

describe("doneRunOf", () => {
  it("gives the run of a child in « Job done », not archived", () => {
    expect(doneRunOf(child())).toBe("run-2");
  });

  it("gives nothing for a session with no parent, a child in another state, or one archived", () => {
    expect(doneRunOf(child({ parentId: null }))).toBeNull();
    expect(doneRunOf(child({ state: "turn-ended" }))).toBeNull();
    expect(doneRunOf(child({ isArchived: true }))).toBeNull();
  });

  it("gives the run of a landing or of a session landed, « Tour terminé » included, with no parent (`session` BR-119)", () => {
    for (const merged of [{ isLanding: true }, { landedBy: "landing-1" }]) {
      for (const state of ["job-done", "turn-ended"] as const) expect(doneRunOf(child({ parentId: null, state, ...merged }))).toBe("run-2");
      expect(doneRunOf(child({ parentId: null, state: "awaiting-answer", ...merged }))).toBeNull();
      expect(doneRunOf(child({ parentId: null, isArchived: true, ...merged }))).toBeNull();
    }
  });
});
