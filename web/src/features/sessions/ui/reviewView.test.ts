import { describe, expect, it } from "vitest";
import { isTodo, shownReviewOf, stateOf, type Session } from "../data/sessionView.ts";
import { childReviewCount, codeAlertReasonOf, isBlueprintOf, lineTotals, noReviewReasonOf, reviewErrorText, isCodeAlertOf, reviewPositionOf, reviewTabsOf, unsentAsksOf, untestedMergeOf, validatedHint } from "./reviewView.ts";

const REVIEW: NonNullable<Session["review"]> = { kind: "functional", reason: "2 choix pris sans toi", points: ["a"], isValidated: false, pass: 1, reviewedSha: null };
const session = (id: string, extra: Partial<Session> = {}) =>
  ({ id, state: "job-done", review: REVIEW, isClosed: false, isArchived: false, isStopped: false, isBugMonitor: false, isDevAgent: false, pendingProposals: 0, attention: null, updatedAt: "2026-12-14T10:00:00.000Z", ...extra }) as Session;

describe("validatedHint (`session` BR-94, `project` BR-56)", () => {
  it("says what the validation started, or that the branch waits for its test", () => {
    const hints = [validatedHint("started", "functional", false), validatedHint("queued", "code", false), validatedHint("none", "plan", false), validatedHint("none", "functional", true), validatedHint("none", "functional", false)];
    expect(new Set(hints).size).toBe(5);
    expect(hints[3]).toBe("Sa branche attend maintenant son test dans la file de test.");
  });
});

describe("the shown state of a review (`session` BR-93)", () => {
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

describe("shownReviewOf (`session` BR-94, `project` BR-20)", () => {
  const ENTRY = { worktree: "w", status: "ready" as const, isHeld: true, sha: "a1b2c3d", review: { kind: "code" as const, reason: "migration", points: [] }, isReviewUnreadable: false, isInGuidedReview: false, isAwaitingTest: false, untestedMigrations: [] };

  it("gives the run's review while it waits, else a held entry's whatever the run, else none", () => {
    expect(shownReviewOf(session("a"))).toEqual(REVIEW);
    // The person replied after the footer: the run moved on with no review, the entry still held.
    expect(shownReviewOf(session("a", { state: "turn-ended", review: null, landingEntry: ENTRY }))).toEqual({ kind: "code", reason: "migration", points: [], isValidated: false, pass: 1, reviewedSha: null });
    // A run validated whose entry a resync held again keeps its own review.
    expect(shownReviewOf(session("a", { review: { ...REVIEW, isValidated: true }, landingEntry: ENTRY }))).toEqual({ ...REVIEW, isValidated: true });
    expect(shownReviewOf(session("a", { review: { ...REVIEW, isValidated: true }, landingEntry: { ...ENTRY, isHeld: false } }))).toBeNull();
    expect(shownReviewOf(session("a", { state: "stopped", review: null, landingEntry: null }))).toBeNull();
    // A corrections pass at work: nothing to validate until its footer.
    expect(shownReviewOf(session("a", { state: "working", review: null, landingEntry: ENTRY }))).toBeNull();
    // An entry held for an unreadable review shows a review to validate, with no points.
    expect(shownReviewOf(session("a", { state: "turn-ended", review: null, landingEntry: { ...ENTRY, review: null, isReviewUnreadable: true, isInGuidedReview: false } }))).toEqual({ kind: "functional", reason: null, points: [], isValidated: false, pass: 1, reviewedSha: null });
    expect(shownReviewOf(session("a", { state: "turn-ended", review: null, landingEntry: { ...ENTRY, review: null } }))).toBeNull();
  });
});

describe("untestedMergeOf (`project` BR-63)", () => {
  const entry = { worktree: "w", status: "ready" as const, isHeld: true, sha: "a1b2c3d", review: null, isReviewUnreadable: false, isInGuidedReview: false, isAwaitingTest: false, untestedMigrations: ["0002_theme"] };

  it("asks before a branch merges untested with a migration, never before one that waits for its test, failed or has none", () => {
    expect(untestedMergeOf({ landingEntry: entry })).toEqual({ worktree: "w", migrations: ["0002_theme"] });
    expect(untestedMergeOf({ landingEntry: { ...entry, isAwaitingTest: true, untestedMigrations: [] } })).toBeNull();
    expect(untestedMergeOf({ landingEntry: { ...entry, status: "failed" } })).toBeNull();
    expect(untestedMergeOf({ landingEntry: { ...entry, untestedMigrations: [] } })).toBeNull();
    expect(untestedMergeOf({ landingEntry: null })).toBeNull();
  });
});

describe("isBlueprintOf (sessions-live FR-218)", () => {
  it("finds the project's blueprint from the session's path, by its name or its file", () => {
    const path = ".planning/blueprints/2026-12-10-loyalty-points.md";
    expect(isBlueprintOf({ name: "2026-12-10-loyalty-points", file: "x" }, path)).toBe(true);
    expect(isBlueprintOf({ name: "Loyalty", file: "C:/code/atelier/.planning/blueprints/2026-12-10-loyalty-points.md" }, path)).toBe(true);
    expect(isBlueprintOf({ name: "2026-12-10-tags", file: ".planning/blueprints/2026-12-10-tags.md" }, path)).toBe(false);
  });
});

describe("reviewTabsOf (sessions-live FR-216, FR-218)", () => {
  it("gives « Le code » only when the kind holds code, and no tab to a plan", () => {
    expect(reviewTabsOf("functional")).toEqual(["changes"]);
    expect(reviewTabsOf("code")).toEqual(["changes", "code"]);
    expect(reviewTabsOf("functional+code")).toEqual(["changes", "code"]);
    expect(reviewTabsOf("plan")).toBeNull();
  });

  it("never gives « Le code » under « Fonctionnel » (FR-221)", () => {
    expect(reviewTabsOf("code", true)).toEqual(["changes"]);
    expect(reviewTabsOf("functional+code", true)).toEqual(["changes"]);
    expect(reviewTabsOf("functional", true)).toEqual(["changes"]);
    expect(reviewTabsOf("plan", true)).toBeNull();
  });
});

describe("isCodeAlertOf (sessions-live FR-221)", () => {
  it("alerts only under « Fonctionnel » on a review holding code", () => {
    expect(isCodeAlertOf("code", true)).toBe(true);
    expect(isCodeAlertOf("functional+code", true)).toBe(true);
    expect(isCodeAlertOf("functional", true)).toBe(false);
    expect(isCodeAlertOf("plan", true)).toBe(false);
    expect(isCodeAlertOf("functional+code", false)).toBe(false);
  });
});

describe("codeAlertReasonOf (sessions-live FR-221)", () => {
  it("drops the kind's own label opening the reason, the rest kept", () => {
    expect(codeAlertReasonOf("Code à relire : migration de base (table des retours)")).toBe("migration de base (table des retours)");
    expect(codeAlertReasonOf("code à relire — droits")).toBe("droits");
    expect(codeAlertReasonOf("migration de base")).toBe("migration de base");
    expect(codeAlertReasonOf("Code à relire :")).toBeNull();
    expect(codeAlertReasonOf(null)).toBeNull();
  });
});

describe("reviewPositionOf (sessions-live FR-216)", () => {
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

  it("counts a held entry's session whose run shows no review waiting (`project` BR-20)", () => {
    const held = session("held", { state: "turn-ended", review: null, landingEntry: { worktree: "w", status: "ready", isHeld: true, sha: "a1b2c3d", review: null, isReviewUnreadable: true, isInGuidedReview: false, isAwaitingTest: false, untestedMigrations: [] } });
    expect(reviewPositionOf([session("a"), held], "held")).toEqual({ index: 2, count: 2, nextId: "a" });
    expect(reviewPositionOf([session("a"), held], "a")).toEqual({ index: 1, count: 2, nextId: "held" });
  });

  it("gives none for a session alone in review or not in review", () => {
    expect(reviewPositionOf([session("a")], "a")).toBeNull();
    expect(reviewPositionOf([session("a"), session("b")], "c")).toBeNull();
  });
});

describe("unsentAsksOf (sessions-live FR-216)", () => {
  it("names the points checked, then the line comments by file and line", () => {
    expect(unsentAsksOf([{ text: "Tri par date" }], [{ file: "src/a.ts", line: 12, text: "Nom plus clair" }])).toEqual(["Tri par date", "src/a.ts:12 — Nom plus clair"]);
    expect(unsentAsksOf([], [])).toEqual([]);
  });
});

describe("childReviewCount (sessions-live FR-220)", () => {
  it("counts the open children whose review waits", () => {
    expect(childReviewCount([session("a"), session("b", { review: null }), session("c", { isArchived: true }), session("d", { review: { ...REVIEW, kind: "plan" } })])).toBe(2);
    expect(childReviewCount([])).toBe(0);
  });
});

describe("noReviewReasonOf (sessions-live FR-219)", () => {
  it("gives the reason of a « Terminé » whose footer said none, else nothing", () => {
    expect(noReviewReasonOf({ state: "job-done", review: { ...REVIEW, kind: "none", reason: "rien de risqué" } })).toBe("rien de risqué");
    expect(noReviewReasonOf({ state: "job-done", review: { ...REVIEW, kind: "none", reason: null } })).toBeNull();
    expect(noReviewReasonOf({ state: "job-done", review: null })).toBeNull();
    expect(noReviewReasonOf({ state: "job-done", review: REVIEW })).toBeNull();
    expect(noReviewReasonOf({ state: "working", review: { ...REVIEW, kind: "none" } })).toBeNull();
  });
});

describe("lineTotals (sessions-live FR-217)", () => {
  it("adds the lines of each file, an unknown count as none", () => {
    expect(
      lineTotals([
        { added: 9, removed: 3 },
        { added: null, removed: 1 },
      ]),
    ).toEqual({ added: 9, removed: 4 });
    expect(lineTotals([])).toEqual({ added: 0, removed: 0 });
  });
});

describe("reviewErrorText (`session` BR-94)", () => {
  it("words a known refusal in the page's words, any other with the API's message", () => {
    for (const code of ["landing_guided_review", "run_changed", "review_not_pending", "corrections_empty"]) expect(reviewErrorText(code, "api")).not.toBe("api");
    expect(reviewErrorText("other", "api")).toBe("api");
    // The corrections go as a reply: its refusals in the reply's words, the CLI mode off in French.
    expect(reviewErrorText("folder_not_trusted", "Claude Code does not trust C:/p")).toBe("Claude Code ne fait pas confiance à ce dossier : rien n’a été lancé.");
    expect(reviewErrorText("cli_launch_off", "« Lancer les sessions en CLI » is off")).toBe("Le mode CLI est désactivé : active « Lancer les sessions en CLI » dans Réglages pour envoyer les corrections.");
    expect(reviewErrorText("reply_in_progress", "")).not.toBe("");
    expect(reviewErrorText(null, "api")).toBe("api");
  });
});
