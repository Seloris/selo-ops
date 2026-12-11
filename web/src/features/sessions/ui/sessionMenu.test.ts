import { describe, expect, it } from "vitest";
import { sessionMenuOf } from "./sessionMenu.ts";

const base: Parameters<typeof sessionMenuOf>[0] = { flow: "fastlane", isArchived: false, canArchive: true, nextAction: null, nextSteps: [], isBugMonitor: false, isDevAgent: false, isOrchestrator: false, isLanding: false, isResearch: false, isRecette: false };

describe("sessionMenuOf", () => {
  it("holds the row's actions, then the copies, then « Archiver »", () => {
    expect(sessionMenuOf(base)).toEqual([["reply", "pin", "rename", "open"], ["copyId", "copyResume"], ["archive"]]);
  });

  it("leads with « Action suivante » when the session has one", () => {
    expect(sessionMenuOf({ ...base, nextAction: "/selo-flow:build x.md" })[0]).toEqual(["next", "reply", "pin", "rename", "open"]);
  });

  it("offers « Désarchiver » on an archived session", () => {
    expect(sessionMenuOf({ ...base, isArchived: true, canArchive: false })[2]).toEqual(["unarchive"]);
  });

  it("offers no pin on an always pinned agent", () => {
    expect(sessionMenuOf({ ...base, isDevAgent: true })[0]).toEqual(["reply", "rename", "open"]);
  });

  it("offers « Recréer · Réexécuter » and « Recréer · Continuer dans une nouvelle session » before « Archiver » on a session of an outdated plugin", () => {
    expect(sessionMenuOf(base, true)[2]).toEqual(["recreate", "recreateContinue", "archive"]);
  });

  it("offers no recreation on an archived session, an orchestrator, an agent, a landing, a research or a recette", () => {
    expect(sessionMenuOf({ ...base, isArchived: true, canArchive: false }, true)[2]).toEqual(["unarchive"]);
    for (const flag of ["isOrchestrator", "isDevAgent", "isBugMonitor", "isLanding", "isResearch", "isRecette"] as const) expect(sessionMenuOf({ ...base, [flag]: true }, true)[2]).toEqual(["archive"]);
  });

  it("is empty on a launch the export has not seen yet", () => {
    expect(sessionMenuOf({ ...base, flow: "launch" })).toEqual([]);
  });
});
