import { describe, expect, it } from "vitest";
import { errorText, heldTextOf, isRetained, launchAvailability, queueCount, queueErrorText, reviewSessionOf, segmentOf, statusOf, trainOf, waitingOf, workbenchParams } from "./workbenchView.ts";

describe("workbenchParams (workbench FR-01, FR-03)", () => {
  it("names the project, the segment and the entry when given", () => {
    expect(workbenchParams("p", "ideas")).toEqual({ atelier: "p", tab: "ideas" });
    expect(workbenchParams("p", "landings", "size-guide")).toEqual({ atelier: "p", tab: "landings", entry: "size-guide" });
  });
});

describe("workbenchView", () => {
  it("opens on « Tableau » unless the address names « Recette », the former segments opening the board (workbench FR-01)", () => {
    expect(segmentOf(null)).toBe("board");
    expect(segmentOf("qa")).toBe("qa");
    for (const old of ["landings", "todos", "ideas", "bugs", "queue", "nope"]) expect(segmentOf(old)).toBe("board");
  });

  it("reads an orphan entry « Orphelin » whatever its status", () => {
    expect(statusOf({ status: "ready", isOrphan: true, stall: null })).toBe("orphan");
    expect(statusOf({ status: "failed", isOrphan: false, stall: null })).toBe("failed");
  });

  it("reads a stalled entry interrupted, launched as a « Prêt » one, or already landed, never launched (project BR-17)", () => {
    const stalled = { status: "landing" as const, isOrphan: false, isLaunched: false, isHeld: false, isInGuidedReview: false };
    expect(statusOf({ ...stalled, stall: "interrupted" })).toBe("interrupted");
    expect(launchAvailability({ ...stalled, stall: "interrupted" })).toBe("ready");
    expect(launchAvailability({ ...stalled, stall: "interrupted" }, true)).toBe("running");
    expect(statusOf({ ...stalled, stall: "on_base" })).toBe("on_base");
    expect(launchAvailability({ ...stalled, stall: "on_base" })).toBe("hidden");
    expect(statusOf({ ...stalled, stall: null })).toBe("landing");
  });

  it("shows « Lancer le merge » for a « Prêt » entry not orphan, disabled once launched for its commit", () => {
    const ready = { status: "ready" as const, isOrphan: false, stall: null, isLaunched: false, isHeld: false, isInGuidedReview: false };
    expect(launchAvailability(ready)).toBe("ready");
    expect(launchAvailability({ ...ready, isLaunched: true })).toBe("launched");
    // `session` BR-49: another landing of the project runs.
    expect(launchAvailability(ready, true)).toBe("running");
    expect(launchAvailability({ ...ready, isLaunched: true }, true)).toBe("launched");
    expect(launchAvailability({ ...ready, status: "landing" })).toBe("hidden");
    expect(launchAvailability({ ...ready, isOrphan: true })).toBe("hidden");
  });

  it("shows it for a « Échec » entry, disabled while a landing runs, but where its work goes through « File de test »", () => {
    const failed = { status: "failed" as const, isOrphan: false, stall: null, isLaunched: false, isHeld: false, isInGuidedReview: false };
    const place = { isTested: true, isAwaiting: false, isMergeAsked: false, rank: null, underTest: null, freeBlock: null };
    expect(launchAvailability(failed)).toBe("ready");
    expect(launchAvailability(failed, true)).toBe("running");
    expect(launchAvailability({ ...failed, isOrphan: true })).toBe("hidden");
    expect(launchAvailability({ ...failed, isHeld: true })).toBe("hidden");
    expect(launchAvailability({ ...failed, test: { ...place, isTested: false } })).toBe("ready");
    expect(launchAvailability({ ...failed, test: place })).toBe("hidden");
  });

  it("words a failure by its code, any other one as unknown", () => {
    expect(errorText("no_dev_agent")).not.toBe(errorText(null));
    expect(errorText("worktree_not_recorded")).not.toBe(errorText(null));
    for (const code of ["landing_launched", "landing_on_base", "cli_launch_off", "claude_not_found", "launch_failed", "launch_timeout", "git_failed"]) expect(errorText(code)).not.toBe(errorText(null));
    expect(errorText("folder_not_trusted", "Claude Code does not trust C:/p")).toBe("Claude Code ne fait pas confiance à ce dossier");
    expect(errorText("agent_disabled")).toBe("l'agent dev est désactivé");
    // `session` BR-113: the branch under test named when the refusal gives it.
    expect(errorText("checkout_under_test", "worktree-menus")).toBe("le checkout teste worktree-menus : lance dans un nouveau worktree, ou attends la fin du test");
    expect(errorText("checkout_under_test")).toBe("le checkout teste une branche : lance dans un nouveau worktree, ou attends la fin du test");
    for (const code of ["branch_under_test", "merge_started", "no_test_choice"]) expect(errorText(code)).not.toBe(errorText(null));
    expect(errorText("something")).toBe(errorText(null));
  });

  it("words the refusals of « File de test », naming the branch or the session the detail gives (project BR-56 to BR-62)", () => {
    const codes = ["landing_awaiting_test", "test_queue_unreadable", "test_queue_off", "test_not_ready", "test_failed", "test_action_running", "merge_pending", "checkout_session_working", "session_working", "checkout_other_branch", "checkout_dirty", "branch_not_waiting", "branch_not_under_test", "worktree_not_freed", "worktree_not_restored", "attachment_unknown", "landing_ended", "landing_failed", "plugin_missing", "plugin_too_old"];
    for (const code of codes) expect(errorText(code), code).not.toBe(errorText(null));
    expect(errorText("checkout_session_working", "Refonte")).toContain("« Refonte »");
    expect(errorText("merge_pending", "footer")).toContain("footer, sans test");
    expect(queueErrorText("branch_under_test", "menus")).toBe("la branche menus est en test");
    expect(queueErrorText("landing_running")).toBe(errorText("landing_running"));
  });

  it("launches no work of « File de test », nor any while the checkout is on a branch under test (workbench FR-79, FR-83)", () => {
    const place = { isTested: false, isAwaiting: false, isMergeAsked: false, rank: null, underTest: null, freeBlock: null };
    const ready = { status: "ready" as const, isOrphan: false, stall: null, isLaunched: false, isHeld: false, isInGuidedReview: false, test: place };
    expect(launchAvailability(ready)).toBe("ready");
    expect(launchAvailability(ready, false, true)).toBe("testing");
    expect(launchAvailability(ready, true, true)).toBe("running");
    expect(launchAvailability({ ...ready, test: { ...place, isTested: true, isAwaiting: true, rank: 1 } })).toBe("hidden");
    expect(launchAvailability({ ...ready, test: { ...place, isTested: true, underTest: { state: "merge-failed" as const, since: "" } } })).toBe("hidden");
  });
});

describe("waitingOf (workbench FR-25)", () => {
  it("keeps the « Prêt », « Échec » and interrupted entries not orphan and not launched, oldest first", () => {
    const at = (w: string, readyAt: string, rest: Partial<{ status: "ready" | "landing" | "failed"; isOrphan: boolean; stall: "interrupted" | "on_base"; isLaunched: boolean }> = {}) => ({ worktree: w, readyAt, status: "ready" as const, isOrphan: false, stall: null, isLaunched: false, ...rest });
    const entries = [
      at("newest", "2026-11-19T10:00:00.000Z"),
      at("oldest", "2026-11-18T10:00:00.000Z"),
      at("launched", "2026-11-17T10:00:00.000Z", { isLaunched: true }),
      at("orphan", "2026-11-17T10:00:00.000Z", { isOrphan: true }),
      at("merging", "2026-11-17T10:00:00.000Z", { status: "landing" }),
      at("landed", "2026-11-17T10:00:00.000Z", { status: "landing", stall: "on_base" }),
      at("interrupted", "2026-11-18T12:00:00.000Z", { status: "landing", stall: "interrupted" }),
      at("failed", "2026-11-17T10:00:00.000Z", { status: "failed" }),
    ];
    expect(waitingOf(entries).map((e) => e.worktree)).toEqual(["failed", "oldest", "interrupted", "newest"]);
    expect(waitingOf([])).toEqual([]);
    // `project` BR-56: it waits for its test, or is under it.
    const place = { isTested: true, isAwaiting: true, isMergeAsked: false, rank: 1, underTest: null, freeBlock: null };
    const tests = [{ ...at("to-test", "2026-11-18T10:00:00.000Z"), test: place }, { ...at("tested", "2026-11-18T10:00:00.000Z"), test: { ...place, isAwaiting: false, rank: null, underTest: { state: "merge-failed" as const, since: "" } } }, { ...at("skips", "2026-11-18T10:00:00.000Z"), test: { ...place, isTested: false, isAwaiting: false, rank: null } }];
    expect(waitingOf(tests).map((e) => e.worktree)).toEqual(["skips"]);
  });
});

describe("trainOf (workbench FR-35)", () => {
  const waiting = [{ worktree: "a", isHeld: false, isInGuidedReview: false }, { worktree: "b", isHeld: false, isInGuidedReview: false }, { worktree: "c", isHeld: false, isInGuidedReview: false }];

  it("leaves a held entry out, checked or not, and never launches it (`project` BR-20)", () => {
    const queue = [{ worktree: "a", isHeld: false, isInGuidedReview: false }, { worktree: "held", isHeld: true, isInGuidedReview: false }, { worktree: "c", isHeld: false, isInGuidedReview: false }];
    expect(trainOf(queue, new Set())).toEqual(["a", "c"]);
    expect(trainOf(queue, new Set(["a", "held"]))).toEqual(["a", "c"]);
    expect(trainOf([{ worktree: "held", isHeld: true, isInGuidedReview: false }], new Set())).toEqual([]);
    expect(launchAvailability({ status: "ready", isOrphan: false, stall: null, isLaunched: false, isHeld: true, isInGuidedReview: false })).toBe("hidden");
    expect(errorText("landing_held")).not.toBe(errorText(null));
  });

  it("leaves a « Échec » entry out, checked or not: it lands alone", () => {
    const queue = [{ ...waiting[0]!, status: "failed" as const }, { ...waiting[1]!, status: "ready" as const }, { ...waiting[2]!, status: "landing" as const }];
    expect(trainOf(queue, new Set())).toEqual(["b", "c"]);
    expect(trainOf(queue, new Set(["a", "b"]))).toEqual(["b", "c"]);
    expect(trainOf(queue.slice(0, 1), new Set())).toEqual([]);
  });

  it("takes every waiting entry while fewer than two are checked", () => {
    expect(trainOf(waiting, new Set())).toEqual(["a", "b", "c"]);
    expect(trainOf(waiting, new Set(["b"]))).toEqual(["a", "b", "c"]);
    // A single entry waiting is landed on its own (FR-11).
    expect(trainOf([{ worktree: "a", isHeld: false, isInGuidedReview: false }], new Set(["a"]))).toEqual(["a"]);
  });

  it("takes the checked entries still waiting, in the queue's order, once two are", () => {
    expect(trainOf(waiting, new Set(["c", "a"]))).toEqual(["a", "c"]);
    // An entry no longer waiting does not count.
    expect(trainOf(waiting, new Set(["c", "gone"]))).toEqual(["a", "b", "c"]);
  });
});

describe("queueCount (workbench FR-25)", () => {
  it("counts the worktrees landing now and the entries waiting", () => {
    expect(queueCount(null, [])).toBe(0);
    expect(queueCount(null, [{}, {}])).toBe(2);
    expect(queueCount({ sessionId: "s", worktree: "a", worktrees: ["a", "b"] }, [{}])).toBe(3);
  });
});

describe("an entry held by a launched guided review (workbench FR-75, `project` BR-55)", () => {
  const held = { worktree: "w", isHeld: false, isInGuidedReview: true };

  it("is landed by nothing: no « Lancer le merge », no train, its refusal worded", () => {
    expect(isRetained(held)).toBe(true);
    expect(isRetained({ isHeld: false, isInGuidedReview: false })).toBe(false);
    expect(launchAvailability({ ...held, status: "ready", isOrphan: false, stall: null, isLaunched: false })).toBe("hidden");
    expect(trainOf([held, { ...held, worktree: "a", isInGuidedReview: false }], new Set(["w", "a"]))).toEqual(["a"]);
    expect(errorText("landing_guided_review")).not.toBe(errorText(null));
  });

  it("reads « relecture guidée en cours » before its own review's reason, also while its session works", () => {
    const entry = { review: { kind: "code" as const, reason: "migration", points: [] }, isReviewUnreadable: false, isInGuidedReview: true };
    expect(heldTextOf(entry, true)).toBe("Retenu : relecture guidée en cours");
    expect(heldTextOf({ ...entry, isInGuidedReview: false }, false)).toBe("Retenu : migration");
    expect(heldTextOf({ ...entry, isInGuidedReview: false }, true)).toBe("Retenu : corrections en cours");
    expect(heldTextOf({ ...entry, review: null, isInGuidedReview: false }, false)).toBe("Retenu : review attendue");
    expect(heldTextOf({ ...entry, review: null, isReviewUnreadable: true, isInGuidedReview: false }, false)).toBe("Retenu : review illisible");
  });

  it("opens the session it was launched on, at work or not, else the entry's own", () => {
    const known = (id: string, launchedReview: { state: string } | null) => ({ id, updatedAt: "2026-12-22T10:00:00.000Z", state: "working", landingEntry: { worktree: "w" }, launchedReview });
    expect(reviewSessionOf({ ...held, sessionId: "own" }, [known("own", null), known("reviewed", { state: "sent" })])).toEqual({ id: "reviewed", isCorrecting: false });
    expect(reviewSessionOf({ ...held, sessionId: "own" }, [known("own", null)])).toEqual({ id: "own", isCorrecting: false });
  });
});

describe("reviewSessionOf (workbench FR-75)", () => {
  const sessions = [
    { id: "old", updatedAt: "2026-12-16T10:00:00.000Z", state: "job-done", landingEntry: { worktree: "w" }, launchedReview: null },
    { id: "new", updatedAt: "2026-12-17T10:00:00.000Z", state: "job-done", landingEntry: { worktree: "w" }, launchedReview: null },
    { id: "other", updatedAt: "2026-12-17T11:00:00.000Z", state: "job-done", landingEntry: { worktree: "x" }, launchedReview: null },
    { id: "none", updatedAt: "2026-12-17T12:00:00.000Z", state: "job-done", landingEntry: null, launchedReview: null },
  ];

  it("takes the entry's own session, else the newest one of its worktree, else none", () => {
    expect(reviewSessionOf({ worktree: "w", sessionId: "s1", isInGuidedReview: false }, sessions)).toEqual({ id: "s1", isCorrecting: false });
    // Registered again after a conflict by the landing session: found by its worktree.
    expect(reviewSessionOf({ worktree: "w", sessionId: null, isInGuidedReview: false }, sessions)).toEqual({ id: "new", isCorrecting: false });
    expect(reviewSessionOf({ worktree: "z", sessionId: null, isInGuidedReview: false }, sessions)).toBeNull();
    expect(reviewSessionOf({ worktree: "w", sessionId: null, isInGuidedReview: false })).toBeNull();
  });

  it("reads its corrections pass at work while its session works, nothing to review until its next footer", () => {
    const working = [{ ...sessions[1]!, state: "working" }];
    expect(reviewSessionOf({ worktree: "w", sessionId: "new", isInGuidedReview: false }, working)).toEqual({ id: "new", isCorrecting: true });
    expect(reviewSessionOf({ worktree: "w", sessionId: "new", isInGuidedReview: false }, [{ ...sessions[1]!, state: "turn-ended" }])).toEqual({ id: "new", isCorrecting: false });
  });
});
