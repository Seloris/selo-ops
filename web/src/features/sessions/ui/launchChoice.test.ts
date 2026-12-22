import { describe, expect, it } from "vitest";
import { launchChoiceOf, launchedPlaceOf, nextTargetOf } from "./launchChoice.ts";

const idle = { replyBlock: null } as const;

describe("launchChoiceOf", () => {
  it("launches in this session by default while Selo Ops can resume it", () => {
    expect(launchChoiceOf(idle, true)).toEqual({ place: "here", hereReason: null });
  });

  it.each([
    ["waiting", "Indisponible : la session attend ta réponse. Revient une fois le tour fini."],
    ["working", "La session travaille encore"],
    ["held", "Ouverte dans l'app Claude ou un terminal : continue-la là-bas"],
    // An archived session lists no « Action suivante » (FR-21): it only falls back here.
    ["archived", "Session archivée"],
    ["replied", "Réponse envoyée · la session reprend"],
    ["gone", "Dossier de la session introuvable"],
  ] as const)("launches in a new session by default when the session reads %s, saying why", (replyBlock, reason) => {
    expect(launchChoiceOf({ replyBlock }, true)).toEqual({ place: "new", hereReason: reason });
  });

  it("offers no launch while the CLI mode is off", () => {
    expect(launchChoiceOf(idle, false)).toBeNull();
    expect(launchChoiceOf(idle, false, { isDevAgent: true, isOrchestrator: true })).toBeNull();
  });

  // FR-183: a child goes back to its parent's kind of session, even while it could be resumed.
  it("hands a child of the dev agent to the dev agent by default", () => {
    expect(launchChoiceOf(idle, true, { isDevAgent: true, isOrchestrator: true })).toEqual({ place: "devAgent", hereReason: null });
  });

  it("starts an orchestrator by default for a child of an orchestrator, keeping why it takes no reply", () => {
    expect(launchChoiceOf(idle, true, { isDevAgent: false, isOrchestrator: true })).toEqual({ place: "orchestrator", hereReason: null });
    expect(launchChoiceOf({ replyBlock: "working" }, true, { isDevAgent: false, isOrchestrator: true })).toEqual({ place: "orchestrator", hereReason: "La session travaille encore" });
  });

  it("keeps the plain places under a parent that is neither, or one the list does not hold", () => {
    expect(launchChoiceOf(idle, true, { isDevAgent: false, isOrchestrator: false })).toEqual({ place: "here", hereReason: null });
    expect(launchChoiceOf({ replyBlock: "working" }, true, undefined)).toEqual({ place: "new", hereReason: "La session travaille encore" });
  });
});

describe("nextTargetOf", () => {
  const request = { folder: "C:/repo/.claude/worktrees/w", command: "/selo-flow:review --single-commit", title: "Relire", isAutoMode: true };
  const source = { sessionId: "s1", runId: "r1" };

  it("hands the command to the dev agent with its run and folder, the model and the effort only when chosen", () => {
    expect(nextTargetOf("devAgent", request, source, undefined)).toEqual({ kind: "devAgent", work: { request: request.command, source, folder: request.folder } });
    expect(nextTargetOf("devAgent", request, source, { model: "opus", noBrowser: true })).toEqual({ kind: "devAgent", work: { request: request.command, source, folder: request.folder, launch: { model: "opus" } } });
    expect(nextTargetOf("devAgent", request, source, { effort: "high" })).toEqual({ kind: "devAgent", work: { request: request.command, source, folder: request.folder, launch: { effort: "high" } } });
    expect(nextTargetOf("devAgent", request, source, { noBrowser: true })).toEqual({ kind: "devAgent", work: { request: request.command, source, folder: request.folder } });
  });

  it("starts an orchestrator for « Dans un orchestrateur », a plain new session otherwise", () => {
    expect(nextTargetOf("orchestrator", request, source, undefined)).toEqual({ kind: "session", body: { ...request, source, isOrchestrator: true } });
    expect(nextTargetOf("new", request, source, { model: null, effort: "low" })).toEqual({ kind: "session", body: { ...request, source, model: null, effort: "low" } });
  });
});

describe("launchedPlaceOf", () => {
  it("reads every launch outside the session as launched in a new session (FR-89)", () => {
    expect((["here", "new", "devAgent", "orchestrator"] as const).map(launchedPlaceOf)).toEqual(["here", "new", "new", "new"]);
  });
});
