import { describe, expect, it } from "vitest";
import { errorText, isAsked, landAvailability, launchAvailability, queueCount, relaunchAvailability, segmentOf, statusOf, trainOf, waitingOf, workbenchParams } from "./workbenchView.ts";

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
    expect(statusOf({ status: "ready", isOrphan: true })).toBe("orphan");
    expect(statusOf({ status: "failed", isOrphan: false })).toBe("failed");
  });

  it("shows « Merger » for a « Prêt » entry not orphan outside mode auto, disabled with no dev agent, its yes kept while it is off", () => {
    const ready = { status: "ready" as const, isOrphan: false, isRequested: false, lastSent: null, isLaunched: false };
    const agent = { sessionId: "s1", isEnabled: true };
    expect(landAvailability(ready, "manual", agent)).toBe("ready");
    expect(landAvailability(ready, "supervised", { ...agent, isEnabled: false })).toBe("agentOff");
    expect(landAvailability(ready, "manual", undefined)).toBe("noAgent");
    expect(landAvailability(ready, "manual", { sessionId: null, isEnabled: true })).toBe("noAgent");
    expect(landAvailability(ready, "auto", agent)).toBe("hidden");
    expect(landAvailability(ready, null, agent)).toBe("hidden");
    expect(landAvailability({ ...ready, status: "landing" }, "manual", agent)).toBe("hidden");
    expect(landAvailability({ ...ready, isOrphan: true }, "manual", agent)).toBe("hidden");
  });

  it("disables « Merger » once asked, the entry reading « Demandé à l'agent dev » while « Prêt »", () => {
    const asked = { status: "ready" as const, isOrphan: false, isRequested: true, lastSent: "ask" as const, isLaunched: false };
    expect(landAvailability(asked, "manual", { sessionId: "s1", isEnabled: true })).toBe("requested");
    expect(landAvailability(asked, "manual", { sessionId: "s1", isEnabled: false })).toBe("agentOff");
    expect(isAsked(asked)).toBe(true);
    expect(isAsked({ ...asked, status: "landing" })).toBe(false);
    expect(isAsked({ ...asked, isRequested: false })).toBe(false);
  });

  it("keeps « Merger » in mode auto for an entry whose last event was `ask`, until its `now` goes", () => {
    const ready = { status: "ready" as const, isOrphan: false, isRequested: false, isLaunched: false };
    const agent = { sessionId: "s1", isEnabled: true };
    expect(landAvailability({ ...ready, lastSent: "ask" }, "auto", agent)).toBe("ready");
    expect(landAvailability({ ...ready, lastSent: "now" }, "auto", agent)).toBe("hidden");
  });

  it("shows « Lancer le merge » for a « Prêt » entry not orphan, disabled once launched for its commit", () => {
    const ready = { status: "ready" as const, isOrphan: false, isLaunched: false };
    expect(launchAvailability(ready)).toBe("ready");
    expect(launchAvailability({ ...ready, isLaunched: true })).toBe("launched");
    // `session` BR-49: another landing of the project runs.
    expect(launchAvailability(ready, true)).toBe("running");
    expect(launchAvailability({ ...ready, isLaunched: true }, true)).toBe("launched");
    expect(landAvailability({ ...ready, isRequested: false, lastSent: null, isLaunched: true }, "manual", { sessionId: "s1", isEnabled: true })).toBe("hidden");
    expect(launchAvailability({ ...ready, status: "landing" })).toBe("hidden");
    expect(launchAvailability({ ...ready, status: "failed" })).toBe("hidden");
    expect(launchAvailability({ ...ready, isOrphan: true })).toBe("hidden");
  });

  it("shows « Relancer l'agent dev » while an entry waits, disabled while a landing runs or the dev agent is missing or off", () => {
    const agent = { sessionId: "s1", isEnabled: true };
    expect(relaunchAvailability(2, false, agent)).toBe("ready");
    expect(relaunchAvailability(0, false, agent)).toBe("hidden");
    expect(relaunchAvailability(1, true, agent)).toBe("running");
    expect(relaunchAvailability(1, false, { sessionId: null, isEnabled: true })).toBe("noAgent");
    expect(relaunchAvailability(1, false, undefined)).toBe("noAgent");
    expect(relaunchAvailability(1, false, { ...agent, isEnabled: false })).toBe("agentOff");
    expect(errorText("nothing_waiting")).toBe("aucune PR n'attend son merge");
    expect(errorText("agent_disabled")).toBe("l'agent dev est désactivé");
  });

  it("words a failure by its code, any other one as unknown", () => {
    expect(errorText("no_dev_agent")).not.toBe(errorText(null));
    expect(errorText("worktree_not_recorded")).not.toBe(errorText(null));
    for (const code of ["landing_launched", "cli_launch_off", "claude_not_found", "launch_failed", "launch_timeout"]) expect(errorText(code)).not.toBe(errorText(null));
    expect(errorText("something")).toBe(errorText(null));
  });
});

describe("waitingOf (workbench FR-25)", () => {
  it("keeps the « Prêt » entries not orphan and not launched, oldest first", () => {
    const at = (w: string, readyAt: string, rest: Partial<{ status: "ready" | "landing" | "failed"; isOrphan: boolean; isLaunched: boolean }> = {}) => ({ worktree: w, readyAt, status: "ready" as const, isOrphan: false, isLaunched: false, ...rest });
    const entries = [
      at("newest", "2026-11-19T10:00:00.000Z"),
      at("oldest", "2026-11-18T10:00:00.000Z"),
      at("launched", "2026-11-17T10:00:00.000Z", { isLaunched: true }),
      at("orphan", "2026-11-17T10:00:00.000Z", { isOrphan: true }),
      at("merging", "2026-11-17T10:00:00.000Z", { status: "landing" }),
      at("failed", "2026-11-17T10:00:00.000Z", { status: "failed" }),
    ];
    expect(waitingOf(entries).map((e) => e.worktree)).toEqual(["oldest", "newest"]);
    expect(waitingOf([])).toEqual([]);
  });
});

describe("trainOf (workbench FR-35)", () => {
  const waiting = [{ worktree: "a" }, { worktree: "b" }, { worktree: "c" }];

  it("takes every waiting entry while fewer than two are checked", () => {
    expect(trainOf(waiting, new Set())).toEqual(["a", "b", "c"]);
    expect(trainOf(waiting, new Set(["b"]))).toEqual(["a", "b", "c"]);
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
