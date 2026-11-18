import { describe, expect, it } from "vitest";
import { doneRunOf } from "./consultation.ts";
import type { Session } from "./sessionView.ts";

// Only the fields doneRunOf reads.
const child = (overrides: Partial<Session> = {}) => ({ parentId: "parent-1", state: "job-done", isArchived: false, runId: "run-2", ...overrides }) as Session;

describe("doneRunOf", () => {
  it("gives the run of a child in « Job done », not archived", () => {
    expect(doneRunOf(child())).toBe("run-2");
  });

  it("gives nothing for a session with no parent, a child in another state, or one archived", () => {
    expect(doneRunOf(child({ parentId: null }))).toBeNull();
    expect(doneRunOf(child({ state: "turn-ended" }))).toBeNull();
    expect(doneRunOf(child({ isArchived: true }))).toBeNull();
  });
});
