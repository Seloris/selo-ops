import { describe, expect, it } from "vitest";
import type { Ticket } from "./board.ts";
import { passageOf, reviewWaitOf, stepsOf } from "./ticketSteps.ts";

const launched = { type: "dev" as const, passage: 1, review: null, isHeld: false, handedAt: "2026-12-17T08:00:00.000Z", sessionId: "s-1" };
const ticket = (overrides: Partial<Ticket> = {}) => ({ ...launched, status: "building" as const, ...overrides });
const states = (overrides: Partial<Ticket>) => stepsOf(ticket(overrides))?.map((s) => s.state);

describe("stepsOf (`session` BR-91, `workbench` FR-48, `sessions-live` FR-215)", () => {
  it("marks each step done before the current one and the current one", () => {
    // Arrange, Act, Assert
    expect(states({ status: "framing" })).toEqual(["now", "next", "next", "next"]);
    expect(states({ status: "building" })).toEqual(["past", "now", "next", "next"]);
    expect(states({ status: "review" })).toEqual(["past", "past", "now", "next"]);
    expect(states({ status: "done" })).toEqual(["past", "past", "past", "now"]);
  });

  it("gives no steps to a ticket not launched, an archived one or an idea", () => {
    expect(stepsOf(ticket({ status: "new" }))).toBeNull();
    expect(stepsOf(ticket({ status: "accepted" }))).toBeNull();
    expect(stepsOf(ticket({ status: "archived" }))).toBeNull();
    expect(stepsOf(ticket({ type: "idea" }))).toBeNull();
    // Marked « Mergé » by hand before any launch.
    expect(stepsOf(ticket({ status: "done", handedAt: null, sessionId: null }))).toBeNull();
  });

  it("takes a ticket attached to a session but never handed as launched", () => {
    expect(states({ status: "building", handedAt: null })).toEqual(["past", "now", "next", "next"]);
  });

  it("writes the passage on « Construction » once back from « Review », in « Review » again too (`session` BR-92)", () => {
    expect(stepsOf(ticket({ status: "building", passage: 2 }))?.map((s) => s.passage)).toEqual([null, 2, null, null]);
    expect(stepsOf(ticket({ status: "review", passage: 3 }))?.map((s) => s.passage)).toEqual([null, 3, null, null]);
    expect(stepsOf(ticket({ status: "building", passage: 1 }))?.map((s) => s.passage)).toEqual([null, null, null, null]);
  });
});

describe("passageOf (`session` BR-92, `workbench` FR-42)", () => {
  it("reads the passage from the first return until the work is merged", () => {
    expect(passageOf({ status: "building", passage: 2 })).toBe(2);
    expect(passageOf({ status: "review", passage: 2 })).toBe(2);
    expect(passageOf({ status: "done", passage: 2 })).toBeNull();
    expect(passageOf({ status: "building", passage: 1 })).toBeNull();
  });
});

describe("reviewWaitOf and the amber step (`workbench` FR-76, `session` BR-93, `project` BR-20)", () => {
  const code = { kind: "code" as const, reason: "une migration" };

  it("reads « Review attendue » for a review waiting or an entry held, « Plan à relire » for a plan, none otherwise", () => {
    expect(reviewWaitOf({ review: code, isHeld: false })).toBe("review");
    expect(reviewWaitOf({ review: { kind: "plan", reason: null }, isHeld: false })).toBe("plan");
    // Held with its review unreadable.
    expect(reviewWaitOf({ review: null, isHeld: true })).toBe("review");
    expect(reviewWaitOf({ review: { kind: "none", reason: "r" }, isHeld: false })).toBeNull();
    expect(reviewWaitOf({ review: null, isHeld: false })).toBeNull();
  });

  it("marks the current step awaited alone, and none while nothing waits", () => {
    expect(stepsOf(ticket({ status: "review", review: code }))?.map((s) => s.isAwaited)).toEqual([false, false, true, false]);
    expect(stepsOf(ticket({ status: "framing", review: { kind: "plan", reason: null } }))?.map((s) => s.isAwaited)).toEqual([true, false, false, false]);
    expect(stepsOf(ticket({ status: "review" }))?.map((s) => s.isAwaited)).toEqual([false, false, false, false]);
  });
});
