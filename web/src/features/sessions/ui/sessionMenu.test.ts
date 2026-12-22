import { describe, expect, it } from "vitest";
import { sessionMenuOf } from "./sessionMenu.ts";

const base: Parameters<typeof sessionMenuOf>[0] = { flow: "fastlane", isArchived: false, canArchive: true, nextAction: null, nextSteps: [], isBugMonitor: false, isDevAgent: false, isOrchestrator: false, isLanding: false, isResearch: false, isRecette: false, researchQuestion: null, guidedLaunch: null, note: null };

describe("sessionMenuOf", () => {
  it("holds the row's actions, then the copies, then « Archiver »", () => {
    expect(sessionMenuOf(base)).toEqual([["reply", "pin", "rename", "note", "open"], ["copyId", "copyResume"], ["archive"]]);
  });

  it("leads with « Action suivante » when the session has one", () => {
    expect(sessionMenuOf({ ...base, nextAction: "/selo-flow:build x.md" })[0]).toEqual(["next", "reply", "pin", "rename", "note", "open"]);
  });

  it("adds « Supprimer la note » beside « Modifier la note » on a session with a note, archived or not", () => {
    expect(sessionMenuOf({ ...base, note: "à revoir" })[0]).toEqual(["reply", "pin", "rename", "note", "clearNote", "open"]);
    expect(sessionMenuOf({ ...base, note: "à revoir", isArchived: true, canArchive: false })[0]).toContain("clearNote");
  });

  it("offers « Désarchiver » on an archived session", () => {
    expect(sessionMenuOf({ ...base, isArchived: true, canArchive: false })[2]).toEqual(["unarchive"]);
  });

  it("offers no pin on an always pinned agent", () => {
    expect(sessionMenuOf({ ...base, isDevAgent: true })[0]).toEqual(["reply", "rename", "note", "open"]);
  });

  it("offers « Recréer · Réexécuter » and « Recréer · Continuer dans une nouvelle session » before « Archiver » on a session of an outdated plugin", () => {
    expect(sessionMenuOf(base, true)[2]).toEqual(["recreate", "recreateContinue", "archive"]);
  });

  it("offers « Lancer une relecture guidée » right before « Archiver » or « Désarchiver », only where the session offers it (FR-245)", () => {
    const offered = { ...base, guidedLaunch: { block: null } };
    expect(sessionMenuOf(offered)[2]).toEqual(["guidedReview", "archive"]);
    expect(sessionMenuOf(offered, true)[2]).toEqual(["recreate", "recreateContinue", "guidedReview", "archive"]);
    expect(sessionMenuOf({ ...offered, isArchived: true, canArchive: false })[2]).toEqual(["guidedReview", "unarchive"]);
    // Disabled, it still shows, with its reason.
    expect(sessionMenuOf({ ...base, guidedLaunch: { block: "landing" } })[2]).toEqual(["guidedReview", "archive"]);
  });

  it("offers no recreation on an archived session, an orchestrator, an agent, a landing, a research or a recette", () => {
    expect(sessionMenuOf({ ...base, isArchived: true, canArchive: false }, true)[2]).toEqual(["unarchive"]);
    for (const flag of ["isOrchestrator", "isDevAgent", "isBugMonitor", "isLanding", "isResearch", "isRecette"] as const) expect(sessionMenuOf({ ...base, [flag]: true }, true)[2]).toEqual(["archive"]);
  });

  it("leads with « Lancer un dev » on a research answered and not sent yet (FR-231)", () => {
    const research = { ...base, isResearch: true, researchQuestion: { id: "q1", developedAt: null } };
    expect(sessionMenuOf(research)[0]).toEqual(["develop", "reply", "pin", "rename", "note", "open"]);
    expect(sessionMenuOf({ ...research, nextAction: "/selo-flow:build x.md" })[0]).toEqual(["next", "develop", "reply", "pin", "rename", "note", "open"]);
    // An archived research never sent still offers it.
    expect(sessionMenuOf({ ...research, isArchived: true, canArchive: false })[0]).toContain("develop");
  });

  it("offers no « Lancer un dev » once the research was sent, nor before its answer", () => {
    expect(sessionMenuOf({ ...base, isResearch: true, researchQuestion: { id: "q1", developedAt: "2026-01-01T00:00:00.000Z" } })[0]).not.toContain("develop");
    expect(sessionMenuOf({ ...base, isResearch: true })[0]).not.toContain("develop");
  });

  it("is empty on a launch the export has not seen yet", () => {
    expect(sessionMenuOf({ ...base, flow: "launch" })).toEqual([]);
  });
});
