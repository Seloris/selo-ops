import { describe, expect, it } from "vitest";
import { errorText, handedToast, handOffBlock, ideaHandOff, ideaKey, ideaRequest, ideaTitle, isAsked, landAvailability, launchAvailability, relaunchAvailability, relaunchToast, statusOf, tabOf, trainOf, waitingOf, workbenchParams } from "./workbenchView.ts";

describe("workbenchParams (workbench FR-01, FR-03)", () => {
  it("names the project, the segment and the entry when given", () => {
    expect(workbenchParams("p", "ideas")).toEqual({ atelier: "p", tab: "ideas" });
    expect(workbenchParams("p", "landings", "size-guide")).toEqual({ atelier: "p", tab: "landings", entry: "size-guide" });
  });
});

describe("handOffBlock (workbench FR-16)", () => {
  it("blocks the hand-off only while the project has no dev agent", () => {
    expect(handOffBlock(null, "ledger")).toBe("Démarre l'agent dev du projet (ledger/dev dans Sessions live) pour lui confier des idées");
    expect(handOffBlock("dev-1", "ledger")).toBeNull();
    expect(handOffBlock(undefined, "ledger")).toBeNull();
  });
});

describe("workbenchView", () => {
  it("opens on « PR » unless the address names the ideas, the former « File » and journal being no segment", () => {
    expect(tabOf(null, false)).toBe("landings");
    expect(tabOf("nope", false)).toBe("landings");
    expect(tabOf("ideas", false)).toBe("ideas");
    expect(tabOf("qa", false)).toBe("qa");
    expect(tabOf("landings", false)).toBe("landings");
    expect(tabOf("queue", false)).toBe("landings");
    expect(tabOf("changelog", false)).toBe("landings");
  });

  it("keeps « Bugs » only in Selo Ops' own project's Dashboard Projet, else opens « PR » (workbench FR-01, FR-17)", () => {
    expect(tabOf("bugs", true)).toBe("bugs");
    expect(tabOf("bugs", false)).toBe("landings");
    expect(tabOf("ideas", true)).toBe("ideas");
    expect(tabOf(null, true)).toBe("landings");
  });

  it("opens « À faire » when the address names it (workbench FR-19)", () => {
    expect(tabOf("todos", false)).toBe("todos");
    expect(tabOf("todos", true)).toBe("todos");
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

  it("titles an idea by its title, else its text cut", () => {
    expect(ideaTitle({ title: "Wishlist", text: "keep" })).toBe("Wishlist");
    expect(ideaTitle({ title: null, text: "x".repeat(100) })).toHaveLength(80);
    expect(ideaRequest({ title: "Wishlist", text: "keep products." })).toBe("Wishlist : keep products.");
    expect(ideaRequest({ title: null, text: "keep products." })).toBe("keep products.");
  });

  it("keys an idea by its date and words, not its place", () => {
    const idea = { date: "2026-11-18", scope: "web", title: "Wishlist", text: "keep products." };
    expect(ideaKey(idea)).toBe(ideaKey({ ...idea }));
    expect(ideaKey(idea)).toMatch(/^2026-11-18-[0-9a-z]+$/);
    expect(ideaKey(idea)).not.toBe(ideaKey({ ...idea, text: "other." }));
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

describe("ideaHandOff (workbench FR-16)", () => {
  it("names the title once, in its own field, the text alone as the request", () => {
    const idea = { date: "2026-11-18", scope: "web", title: "Wishlist", text: "keep products." };
    expect(ideaHandOff(idea)).toEqual({ title: "Wishlist", request: "keep products.", origin: { kind: "idea", key: ideaKey(idea) } });
  });

  it("sends no title for an untitled idea", () => {
    const body = ideaHandOff({ date: "2026-11-18", scope: null, title: null, text: "keep products." });
    expect(body).not.toHaveProperty("title");
    expect(body.request).toBe("keep products.");
  });
});

describe("handedToast (workbench FR-16, FR-22, FR-32)", () => {
  it("says the work goes at once, or is kept while the dev agent is switched off or « En pause »", () => {
    expect(handedToast("idea", false)).toBe("Idée confiée à l'agent dev : il la lance aussitôt");
    expect(handedToast("idea", true)).toBe("Idée gardée pour l'agent dev : elle lui sera envoyée à sa reprise");
    expect(handedToast("todo", false)).toBe("À-faire confié à l'agent dev : il le lance aussitôt");
    expect(handedToast("todo", true)).toBe("À-faire gardé pour l'agent dev : il lui sera envoyé à sa reprise");
    expect(handedToast("check", false)).toBe("Correction confiée à l'agent dev");
    expect(handedToast("check", true)).toBe("Correction gardée pour l'agent dev : elle lui sera envoyée à sa reprise");
  });
});

describe("relaunchToast (workbench FR-34)", () => {
  it("says how many merges went, and the stopped session resumed", () => {
    expect(relaunchToast({ count: 2, isResumed: true, isHeldByQuestion: false })).toEqual({ title: "2 merges renvoyés à l'agent dev", hint: "Sa session arrêtée a été reprise." });
    expect(relaunchToast({ count: 1, isResumed: false, isHeldByQuestion: false })).toEqual({ title: "1 merge renvoyé à l'agent dev" });
    expect(relaunchToast({ count: 0, isResumed: false, isHeldByQuestion: false })).toEqual({ title: "Ces merges attendent déjà l'agent dev" });
  });

  it("never counts as sent the merges a question tool holds", () => {
    expect(relaunchToast({ count: 3, isResumed: false, isHeldByQuestion: true })).toEqual({ title: "L'agent dev attend ta réponse à sa question : 3 merges lui seront envoyés ensuite" });
    expect(relaunchToast({ count: 1, isResumed: false, isHeldByQuestion: true })).toEqual({ title: "L'agent dev attend ta réponse à sa question : 1 merge lui sera envoyé ensuite" });
  });
});

describe("errorText for an idea (workbench FR-16)", () => {
  it("words already_queued for the idea, the bug's wording kept elsewhere", () => {
    expect(errorText("already_queued", "idea")).toBe("cette idée attend déjà l'agent dev");
    expect(errorText("already_queued")).toBe("une correction de ce bug attend déjà l'agent dev");
    expect(errorText("no_dev_agent", "idea")).toBe(errorText("no_dev_agent"));
  });
});
