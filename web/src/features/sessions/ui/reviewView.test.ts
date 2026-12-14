import { describe, expect, it } from "vitest";
import { isTodo, stateOf, type Session } from "../data/sessionView.ts";
import { childReviewCount, lineTotals, noReviewReasonOf, reviewErrorText, reviewPositionOf, reviewTabsOf } from "./reviewView.ts";

const REVIEW: NonNullable<Session["review"]> = { kind: "functional", reason: "2 choix pris sans toi", points: ["a"], isValidated: false, pass: 1, reviewedSha: null };
const session = (id: string, extra: Partial<Session> = {}) =>
  ({ id, state: "job-done", review: REVIEW, isClosed: false, isArchived: false, isStopped: false, isBugMonitor: false, isDevAgent: false, pendingProposals: 0, attention: null, updatedAt: "2026-12-14T10:00:00.000Z", ...extra }) as Session;

describe("the shown state of a review (`session` BR-83)", () => {
  it("reads « Review attendue » while it waits, « Terminé » once validated, for kind none or with no review", () => {
    expect(stateOf(session("a"))).toBe("awaiting-review");
    expect(isTodo(session("a"))).toBe(true);
    for (const kind of ["code", "functional+code", "plan"] as const) expect(stateOf(session("a", { review: { ...REVIEW, kind } }))).toBe("awaiting-review");
    expect(stateOf(session("a", { review: { ...REVIEW, isValidated: true } }))).toBe("job-done");
    expect(stateOf(session("a", { review: { ...REVIEW, kind: "none" } }))).toBe("job-done");
    expect(stateOf(session("a", { review: null }))).toBe("job-done");
    expect(isTodo(session("a", { review: null }))).toBe(false);
    // A run that resumed after corrections is no longer « Job done »: its review waits on nobody.
    expect(stateOf(session("a", { state: "working" }))).toBe("working");
  });
});

describe("reviewTabsOf (sessions-live FR-188, FR-190)", () => {
  it("gives « Le code » only when the kind holds code, and no tab to a plan", () => {
    expect(reviewTabsOf("functional")).toEqual(["changes"]);
    expect(reviewTabsOf("code")).toEqual(["changes", "code"]);
    expect(reviewTabsOf("functional+code")).toEqual(["changes", "code"]);
    expect(reviewTabsOf("plan")).toBeNull();
  });
});

describe("reviewPositionOf (sessions-live FR-188)", () => {
  it("counts the open sessions in review, the next one after it, the first after the last", () => {
    const list = [
      session("new", { updatedAt: "2026-12-14T11:00:00.000Z" }),
      session("old"),
      session("done", { review: { ...REVIEW, isValidated: true } }),
      session("closed", { isClosed: true }),
    ];
    expect(reviewPositionOf(list, "new")).toEqual({ index: 1, count: 2, nextId: "old" });
    expect(reviewPositionOf(list, "old")).toEqual({ index: 2, count: 2, nextId: "new" });
  });

  it("gives none for a session alone in review or not in review", () => {
    expect(reviewPositionOf([session("a")], "a")).toBeNull();
    expect(reviewPositionOf([session("a"), session("b")], "c")).toBeNull();
  });
});

describe("childReviewCount (sessions-live FR-192)", () => {
  it("counts the open children whose review waits", () => {
    expect(childReviewCount([session("a"), session("b", { review: null }), session("c", { isArchived: true }), session("d", { review: { ...REVIEW, kind: "plan" } })])).toBe(2);
    expect(childReviewCount([])).toBe(0);
  });
});

describe("noReviewReasonOf (sessions-live FR-191)", () => {
  it("gives the reason of a « Terminé » whose footer said none, else nothing", () => {
    expect(noReviewReasonOf({ state: "job-done", review: { ...REVIEW, kind: "none", reason: "rien de risqué" } })).toBe("rien de risqué");
    expect(noReviewReasonOf({ state: "job-done", review: { ...REVIEW, kind: "none", reason: null } })).toBeNull();
    expect(noReviewReasonOf({ state: "job-done", review: null })).toBeNull();
    expect(noReviewReasonOf({ state: "job-done", review: REVIEW })).toBeNull();
    expect(noReviewReasonOf({ state: "working", review: { ...REVIEW, kind: "none" } })).toBeNull();
  });
});

describe("lineTotals (sessions-live FR-189)", () => {
  it("adds the lines of each file, an unknown count as none", () => {
    expect(lineTotals([{ added: 9, removed: 3 }, { added: null, removed: 1 }])).toEqual({ added: 9, removed: 4 });
    expect(lineTotals([])).toEqual({ added: 0, removed: 0 });
  });
});

describe("reviewErrorText (`session` BR-84)", () => {
  it("words a known refusal in the page's words, any other with the API's message", () => {
    for (const code of ["run_changed", "review_not_pending", "corrections_empty"]) expect(reviewErrorText(code, "api")).not.toBe("api");
    expect(reviewErrorText("other", "api")).toBe("api");
    expect(reviewErrorText(null, "api")).toBe("api");
  });
});
