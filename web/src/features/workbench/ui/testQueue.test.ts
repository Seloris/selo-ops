import { describe, expect, it } from "vitest";
import { actionsOfTest, agentAtWork, blockToneOf, checkoutHoldOf, dotOf, failureText, freeBlockText, goesAlone, instanceStateText, landedTestOf, nthText, testCount, testTagOf, testWaitingOf, updateText, waitingTitle, type LandingTest, type Queue, type UnderTest } from "./testQueue.ts";
import { statusLabel } from "./workbenchView.ts";

const NOW = Date.parse("2026-12-22T10:00:00.000Z");
const under = (rest: Partial<UnderTest> = {}): UnderTest => ({ branch: "claude/menus", state: "testing", since: "2026-12-22T09:35:00.000Z", passes: 1, conflicts: [], sessionId: null, agent: null, failure: null, problem: null, problemFiles: [], fix: null, instance: null, restartFailure: null, ...rest });
const test = (rest: Partial<LandingTest> = {}): LandingTest => ({ isTested: true, isAwaiting: true, isMergeAsked: false, rank: null, underTest: null, freeBlock: null, ...rest });
const entry = (worktree: string, rest: Partial<LandingTest> = {}) => ({ worktree, branch: `claude/${worktree}`, status: "ready" as const, isOrphan: false, stall: null, isLaunched: false, isHeld: false, isInGuidedReview: false, migrations: [] as string[], test: test(rest) });
const queue = (underTest: UnderTest | null): Queue => ({ checkoutBranch: "main", underTest, waiting: [], abandoned: [] });
const blocks = (u: UnderTest, isHeld = false) => Object.fromEntries(actionsOfTest(u, { isHeld, now: NOW }).map((a) => [a.action, a.blocked]));

describe("the waiting list (workbench FR-77, FR-79)", () => {
  it("ranks the branches waiting, the one under test and those skipping their test left out", () => {
    const entries = [entry("c", { rank: 2 }), entry("tested", { underTest: { state: "testing", since: "" } }), entry("a", { rank: 1 }), entry("skips", { isTested: false, isAwaiting: false }), { ...entry("off"), test: null }];
    expect(testWaitingOf(entries).map((e) => e.worktree)).toEqual(["a", "c"]);
    expect(testCount(queue(under()), entries)).toBe(3);
    expect(testCount(queue(null), entries)).toBe(2);
    expect(testCount(queue(null), [])).toBe(0);
  });

  it("words why a worktree is not freed, its files named", () => {
    const codes = ["session_working", "live_session", "running_app", "locked", "uncommitted", "moved", "plugin_too_old", "failed"] as const;
    expect(new Set(codes.map((code) => freeBlockText({ code, message: null, files: [] }))).size).toBe(codes.length);
    expect(freeBlockText({ code: "uncommitted", message: null, files: [{ file: "a.ts", change: "modified" }, { file: "b.ts", change: "new" }] })).toContain("a.ts, b.ts");
  });
});

describe("the branch under test (workbench FR-78)", () => {
  it("offers its three actions while it is tested or to test again", () => {
    for (const state of ["testing", "retest"] as const) expect(blocks(under({ state }))).toEqual({ validate: null, problem: null, abandon: null });
  });

  it("keeps « Validé » from a held branch until its review is validated (project BR-20)", () => {
    expect(blocks(under(), true)).toEqual({ validate: "held", problem: null, abandon: null });
    expect(blocks(under({ state: "merge-failed" }), true)).toEqual({ relaunch: "held", retest: null, abandon: null });
  });

  it("blocks every action while an agent works or waits on the person, and frees them once it stopped (project BR-61)", () => {
    const all = (blocked: string | null) => ({ validate: blocked, problem: blocked, abandon: blocked });
    expect(blocks(under({ state: "correcting", sessionId: "s", agent: "working" }))).toEqual(all("correcting"));
    expect(blocks(under({ state: "correcting", sessionId: "s", agent: "waiting" }))).toEqual(all("waiting"));
    expect(blocks(under({ state: "correcting", sessionId: "s", agent: "stopped" }))).toEqual(all(null));
    // Just launched, the export does not list it yet; long after, it never will.
    expect(blocks(under({ state: "correcting", sessionId: "s", since: "2026-12-22T09:59:30.000Z" }))).toEqual(all("correcting"));
    expect(blocks(under({ state: "correcting", sessionId: "s" }))).toEqual(all(null));
    expect(blocks(under({ state: "correcting" }))).toEqual(all(null));
  });

  it("tests nothing before the update is done: abandoned or run again once it stopped (project BR-59, BR-62)", () => {
    expect(blocks(under({ state: "updating" }))).toEqual({ validate: "updating", problem: "updating", abandon: "updating" });
    expect(blocks(under({ state: "updating", sessionId: "s", agent: "working" }))).toEqual({ validate: "updating", problem: "updating", abandon: "updating" });
    expect(blocks(under({ state: "updating", sessionId: "s", agent: "stopped" }))).toEqual({ validate: "updating", problem: "updating", resume: null, abandon: null });
    expect(blocks(under({ state: "updating", failure: { code: "quota_near", message: null } }))).toEqual({ validate: "updating", problem: "updating", resume: null, abandon: null });
  });

  it("offers nothing during the merge, three ways out once it failed (project BR-60)", () => {
    expect(blocks(under({ state: "merging" }))).toEqual({});
    expect(blocks(under({ state: "merge-failed" }))).toEqual({ relaunch: null, retest: null, abandon: null });
  });

  it("takes the colour of what it waits for", () => {
    expect(blockToneOf(under(), NOW)).toBe("warn");
    expect(blockToneOf(under({ state: "correcting", sessionId: "s", agent: "working" }), NOW)).toBe("working");
    expect(blockToneOf(under({ state: "correcting", sessionId: "s", agent: "waiting" }), NOW)).toBe("warn");
    expect(blockToneOf(under({ state: "updating" }), NOW)).toBe("working");
    expect(blockToneOf(under({ state: "updating", failure: { code: "test_failed", message: null } }), NOW)).toBe("warn");
    expect(blockToneOf(under({ state: "merging" }), NOW)).toBe("landing");
    expect(blockToneOf(under({ state: "merge-failed" }), NOW)).toBe("failed");
    expect([dotOf(null, NOW), dotOf(under(), NOW), dotOf(under({ state: "merging" }), NOW), dotOf(under({ state: "merge-failed" }), NOW)]).toEqual([null, "warn", "pulse", "warn"]);
    expect(agentAtWork(under({ sessionId: "s", agent: "working" }), NOW)).toBe("working");
  });

  it("says what the update does, and why a merge failed", () => {
    expect(updateText(under({ state: "updating" }), "main")).toBe("La branche reçoit les commits de main ; le test commence après.");
    expect(updateText(under({ state: "updating", conflicts: ["a"] }), "main")).toBe("Conflit sur 1 fichier. L’agent le règle dans le checkout ; le test commence après.");
    expect(updateText(under({ state: "updating", conflicts: ["a", "b"] }), "main")).toContain("Conflit sur 2 fichiers");
    expect(failureText({ code: "landing_failed", message: "Les tests échouent" })).toBe("Les tests échouent");
    expect(failureText({ code: "landing_failed", message: null })).not.toBe("");
    // Its own words by its code, never the detail.
    expect(failureText({ code: "test_failed", message: "fatal: bad object" })).not.toContain("fatal");
    expect(failureText({ code: "landing_ended", message: null })).toContain("arrêtée");
  });
});

describe("the app's one instance (project BR-78, workbench FR-78, FR-85)", () => {
  const waiting = { state: "waiting" as const, rank: 2, sessionId: null, sessionTitle: null };
  const lent = { state: "lent" as const, rank: null, sessionId: "s", sessionTitle: "Page des menus" };

  it("keeps « Validé » alone from a branch that waits for it or lent it", () => {
    expect(blocks(under({ instance: waiting }))).toEqual({ validate: "instance", problem: null, abandon: null });
    expect(blocks(under({ state: "retest", instance: lent }), true)).toEqual({ validate: "lent", problem: null, abandon: null });
    expect(blocks(under({ state: "correcting", sessionId: "s", agent: "working", instance: lent }))).toEqual({ validate: "correcting", problem: "correcting", abandon: "correcting" });
  });

  it("says so, asking nothing of the person", () => {
    expect(instanceStateText(under())).toBeNull();
    expect(instanceStateText(under({ instance: waiting }))).toBe("En attente de l’instance");
    expect(instanceStateText(under({ instance: lent }))).toBe("Instance prêtée à Page des menus");
    expect(instanceStateText(under({ instance: { ...lent, sessionTitle: null } }))).toBe("Instance prêtée à une session");
    expect(instanceStateText(under({ state: "merging", instance: lent }))).toBeNull();
    expect([blockToneOf(under({ instance: waiting }), NOW), dotOf(under({ state: "retest", instance: lent }), NOW)]).toEqual(["idle", "idle"]);
    // An agent at work, or waiting on the person, still shows as such.
    expect(blockToneOf(under({ state: "correcting", sessionId: "s", agent: "working", instance: lent }), NOW)).toBe("working");
    expect(blockToneOf(under({ state: "correcting", sessionId: "s", agent: "waiting", instance: lent }), NOW)).toBe("warn");
  });

  it("shows a waiting session's number once", () => {
    expect(waitingTitle({ title: "#12 Menus", ticketId: 12 })).toBe("Menus");
    expect(waitingTitle({ title: "#123 Menus", ticketId: 12 })).toBe("#123 Menus");
    expect(waitingTitle({ title: "Menus", ticketId: 12 })).toBe("Menus");
    expect(waitingTitle({ title: "#12 Menus", ticketId: null })).toBe("#12 Menus");
  });
});

describe("what a test holds elsewhere (workbench FR-83, FR-42)", () => {
  it("holds the checkout while a branch is under test, not once its merge started or failed", () => {
    expect(checkoutHoldOf(null)).toEqual({ testedBranch: null, isMerging: false });
    expect(checkoutHoldOf(queue(null))).toEqual({ testedBranch: null, isMerging: false });
    for (const state of ["updating", "testing", "correcting", "retest"] as const) expect(checkoutHoldOf(queue(under({ state })))).toEqual({ testedBranch: "claude/menus", isMerging: false });
    expect(checkoutHoldOf(queue(under({ state: "merging" })))).toEqual({ testedBranch: null, isMerging: true });
    expect(checkoutHoldOf(queue(under({ state: "merge-failed" })))).toEqual({ testedBranch: null, isMerging: false });
  });

  it("sends a branch to the merge alone once asked, or by the automatic merge but for a migration (project BR-63)", () => {
    const skips = entry("a", { isTested: false, isAwaiting: false });
    const asked = { ...skips, test: { ...skips.test, isMergeAsked: true } };
    expect(goesAlone(skips, false)).toBe(false);
    expect(goesAlone(skips, true)).toBe(true);
    expect(goesAlone({ ...skips, migrations: ["0002"] }, true)).toBe(false);
    expect(goesAlone({ ...asked, migrations: ["0002"] }, false)).toBe(true);
    expect(goesAlone({ ...asked, isHeld: true }, true)).toBe(false);
    expect(goesAlone({ ...asked, isInGuidedReview: true }, true)).toBe(false);
    expect(goesAlone(entry("b", { rank: 1 }), true)).toBe(false);
    expect(goesAlone({ ...skips, test: null }, true)).toBe(false);
    expect(goesAlone({ ...skips, status: "failed" }, true)).toBe(false);
  });

  it("tags a finished branch by its place in the queues", () => {
    expect(testTagOf(entry("a", { rank: 1 }))?.label).toBe("À tester · 1re");
    expect(testTagOf(entry("a", { rank: 2 }))?.label).toBe("À tester · 2e");
    expect(testTagOf(entry("a", { isTested: false, isAwaiting: false }))?.label).toBe("Sans test");
    for (const state of ["updating", "testing", "correcting", "retest"] as const) expect(testTagOf(entry("a", { underTest: { state, since: "" } }))?.label).toBe("En test");
    expect(testTagOf(entry("a", { underTest: { state: "merge-failed", since: "" } }))?.label).toBe("Merge échoué");
    expect(testTagOf(entry("a", { underTest: { state: "merging", since: "" } }))?.label).toBe(statusLabel("landing"));
    // Its own status says it best: failed, launched, orphan, or no queue at all.
    expect(testTagOf({ ...entry("a", { isTested: false, isAwaiting: false }), status: "failed" })).toBeNull();
    expect(testTagOf({ ...entry("a", { isTested: false, isAwaiting: false }), isLaunched: true })).toBeNull();
    expect(testTagOf({ ...entry("a", { isTested: false, isAwaiting: false }), isOrphan: true })).toBeNull();
    expect(testTagOf({ ...entry("a"), test: null })).toBeNull();
    expect([nthText(1), nthText(4)]).toEqual(["1re", "4e"]);
  });

  it("sees the validated branch merged once its entry is gone, never one whose merge failed", () => {
    const merging = { worktree: "menus", branch: "claude/menus" };
    expect(landedTestOf(merging, queue(null), [entry("next", { rank: 1 })])).toBe("landed");
    expect(landedTestOf(merging, queue(under({ state: "merging" })), [entry("menus")])).toBe("running");
    expect(landedTestOf(merging, queue(under({ state: "merging" })), [])).toBe("running");
    expect(landedTestOf(merging, queue(under({ state: "merge-failed" })), [entry("menus")])).toBe("over");
    expect(landedTestOf(merging, queue(null), [entry("menus")])).toBe("over");
    expect(landedTestOf(merging, null, [])).toBe("over");
  });
});
