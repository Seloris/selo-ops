import { describe, expect, it } from "vitest";
import { errorText, firstLineOf, handOffBlock, ideaKey, ideaRequest, ideaTitle, isAsked, landAvailability, launchAvailability, launcherText, originLabel, parallelismLabel, reasonText, statusOf, tabOf, workbenchParams } from "./workbenchView.ts";

describe("workbenchParams (workbench FR-01, FR-03)", () => {
  it("names the project, the segment and the entry when given", () => {
    expect(workbenchParams("p", "ideas")).toEqual({ atelier: "p", tab: "ideas" });
    expect(workbenchParams("p", "landings", "size-guide")).toEqual({ atelier: "p", tab: "landings", entry: "size-guide" });
    expect(workbenchParams("p", "queue", "t1")).toEqual({ atelier: "p", tab: "queue", task: "t1" });
  });
});

describe("handOffBlock (workbench FR-14, FR-16)", () => {
  it("blocks the hand-off only while the project has no dev agent", () => {
    expect(handOffBlock({ devAgentId: null })).toBe("Démarre l'agent dev du projet (« Agent dev » dans Sessions live) pour lui confier des tâches");
    expect(handOffBlock({ devAgentId: "dev-1" })).toBeNull();
    expect(handOffBlock(undefined)).toBeNull();
  });
});

describe("workbenchView", () => {
  it("opens on « File » unless the address names another segment, the journal being no segment", () => {
    expect(tabOf(null)).toBe("queue");
    expect(tabOf("nope")).toBe("queue");
    expect(tabOf("ideas")).toBe("ideas");
    expect(tabOf("landings")).toBe("landings");
    expect(tabOf("changelog")).toBe("queue");
  });

  it("words a task « À voir » by its reason, a failed start by its problem's code (workbench FR-13)", () => {
    expect(reasonText({ reason: null, error: null })).toBeNull();
    expect(reasonText({ reason: "failed", error: "launch_failed" })).toBe("Démarrage refusé : Claude Code n'a pas pu démarrer la session");
    expect(reasonText({ reason: "done", error: null })).toBe("Sa session a fini sans rien à merger");
    expect(originLabel("typed")).toBeNull();
    expect(originLabel("bug")).toBe("Bug");
    expect(originLabel("launch")).toBeNull();
    expect(parallelismLabel(0)).toBe("En pause");
    expect(parallelismLabel(3)).toBe("3");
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

describe("a task's launcher and request (workbench FR-13)", () => {
  it("names the person, the dev agent, else the orchestrator, and keeps the request's first line", () => {
    // Assert
    expect(launcherText({ launcher: "person", launcherName: null })).toBe("Toi");
    expect(launcherText({ launcher: "dev-agent", launcherName: "selo-ops/dev" })).toBe("Agent dev");
    expect(launcherText({ launcher: "orchestrator", launcherName: "Version 2.4" })).toBe("Version 2.4");
    expect(launcherText({ launcher: "orchestrator", launcherName: null })).toBe("Orchestrateur");
    expect(firstLineOf("  Ajoute un tri\nsur la date")).toBe("Ajoute un tri");
  });
});
