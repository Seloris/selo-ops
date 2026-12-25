import { describe, expect, it } from "vitest";
import {
  actionOf,
  currentStepOf,
  devAgentErrorText,
  isCardStopped,
  isListed,
  isResumeShown,
  resumeErrorText,
  setupIdOf,
  setupOf,
  setupsByProject,
  stepNameOf,
  stepStateText,
  stepText,
  unlistedSetups,
  type ProjectSetup,
  type SetupState,
  type StepName,
} from "./projectSetup.ts";

const STEPS: StepName[] = ["folder", "trust", "setup", "commit", "listed", "devAgent"];

// The steps before `at` done, `at` in `state`, those after « À venir ».
const setupAt = (at: StepName | null, state: SetupState = "todo", more: Partial<ProjectSetup> = {}): ProjectSetup => {
  const index = at === null ? STEPS.length : STEPS.indexOf(at);
  return {
    id: "C--code-bakery",
    folder: "C:\\code\\bakery",
    kind: "setup",
    mode: "attached",
    startedAt: "2026-12-24T10:00:00.000Z",
    steps: STEPS.map((step, i) => ({ step, state: i < index ? "done" : i === index ? state : "todo" })),
    session: null,
    canResume: false,
    projectId: index > STEPS.indexOf("listed") ? "C--code-bakery" : null,
    devAgentId: at === null ? "agent-1" : null,
    ...more,
  };
};
const session = (state: NonNullable<ProjectSetup["session"]>["state"], more: Partial<NonNullable<ProjectSetup["session"]>> = {}) => ({ id: "s1", state, question: null, permissionTool: null, ...more });

describe("currentStepOf (projects FR-45)", () => {
  it("gives the first step not done", () => {
    for (const step of STEPS) expect(currentStepOf(setupAt(step))?.step).toBe(step);
  });

  it("gives none once every step is done", () => {
    expect(currentStepOf(setupAt(null))).toBeNull();
  });

  it("passes « Confiance » of a project rescanned", () => {
    const setup = setupAt("devAgent");
    const steps = setup.steps.map((s) => (s.step === "trust" ? { ...s, state: "deferred" as const } : s));
    expect(currentStepOf({ ...setup, steps })?.step).toBe("devAgent");
  });
});

describe("a step's words (projects FR-45)", () => {
  it("names each step and each state", () => {
    expect(STEPS.map(stepNameOf)).toEqual(["Dossier", "Confiance", "Setup", "Commit", "Projet listé", "Agent dev"]);
    const states: SetupState[] = ["done", "working", "waiting", "stopped", "todo", "deferred"];
    expect(states.map(stepStateText)).toEqual(["Fait", "En cours", "Attend ta réponse", "Arrêté", "À venir", "Demandée au premier lancement"]);
  });

  it("says a folder gone", () => {
    expect(stepText(setupAt("folder", "stopped"))).toBe("Dossier introuvable");
  });

  it("says something for every step at work, waiting, stopped or to come", () => {
    for (const step of STEPS) for (const state of ["working", "waiting", "stopped", "todo"] as const) expect(stepText(setupAt(step, state))).not.toBe("");
  });

  it("says nothing once every step is done", () => {
    expect(stepText(setupAt(null))).toBe("");
  });
});

describe("what a step waits for (projects FR-46)", () => {
  const waits = (value: ProjectSetup["session"]) => stepText(setupAt("setup", "waiting", { session: value }));

  it("gives the question's text", () => {
    expect(waits(session("awaiting-answer", { question: "Une API et un front ?" }))).toBe("Une API et un front ?");
  });

  it("still says a question whose text is unknown", () => {
    expect(waits(session("awaiting-answer"))).toBe("La session attend ta réponse.");
  });

  it("names the permission, its tool when known", () => {
    expect(waits(session("awaiting-permission", { permissionTool: "Bash" }))).toBe("Attend ta permission : Bash");
    expect(waits(session("awaiting-permission"))).toBe("Attend ta permission");
  });

  it("says a commit and a start blocked", () => {
    expect(stepText(setupAt("commit", "waiting", { session: session("awaiting-commit") }))).toBe("Commit à valider");
    expect(waits(session("start-blocked"))).toBe("Bloquée au démarrage");
  });

  it("says a turn ended may hold a question in plain text", () => {
    expect(waits(session("turn-ended"))).toBe("La session a fini son tour : elle attend peut-être ta réponse.");
  });
});

describe("a stopped commit (projects FR-46)", () => {
  it("names the folder once its session takes no reply", () => {
    expect(stepText(setupAt("commit", "stopped"))).toBe("Le setup est écrit, son commit reste à faire dans C:\\code\\bakery.");
  });

  it("can go on while it does", () => {
    const setup = setupAt("commit", "stopped", { canResume: true, session: session("turn-ended") });
    expect(stepText(setup)).toBe("Le setup s’est arrêté avant son commit.");
    expect(actionOf(setup, "commit")).toBe("resume");
  });
});

describe("actionOf (projects FR-46, FR-48)", () => {
  it("answers a session that waits, views one at work", () => {
    expect(actionOf(setupAt("setup", "waiting", { session: session("awaiting-answer") }), "setup")).toBe("answer");
    expect(actionOf(setupAt("commit", "waiting", { session: session("awaiting-commit") }), "commit")).toBe("answer");
    expect(actionOf(setupAt("setup", "working", { session: session("working") }), "setup")).toBe("view");
  });

  it("offers nothing of a session not known yet", () => {
    expect(actionOf(setupAt("setup", "working"), "setup")).toBeNull();
    expect(actionOf(setupAt("trust", "working"), "trust")).toBeNull();
  });

  it("resumes « Confiance » waiting and « Setup » stopped", () => {
    expect(actionOf(setupAt("trust", "waiting", { canResume: true }), "trust")).toBe("resume");
    expect(actionOf(setupAt("setup", "stopped", { canResume: true, session: session("stopped") }), "setup")).toBe("resume");
  });

  it("keeps « Reprendre » on its step while its own resume is under way", () => {
    const launching = setupAt("trust", "working");
    expect(isResumeShown(launching, true)).toBe(true);
    expect(isResumeShown(launching, false)).toBe(false);
    expect(isResumeShown(setupAt("trust", "waiting", { canResume: true }), false)).toBe(true);
    expect(actionOf(launching, "trust", true)).toBe("resume");
    expect(actionOf(launching, "setup", true)).toBeNull();
    expect(actionOf(setupAt("setup", "working", { session: session("working") }), "setup", true)).toBe("resume");
  });

  it("offers nothing of a stopped commit whose session takes no reply, nor of a folder gone", () => {
    expect(actionOf(setupAt("commit", "stopped", { session: session("stopped") }), "commit")).toBeNull();
    expect(actionOf(setupAt("folder", "stopped", { projectId: "p1" }), "folder")).toBeNull();
    expect(actionOf(setupAt("folder", "stopped", { projectId: "p1" }), "devAgent")).toBeNull();
  });

  it("rescans a project committed and not listed", () => {
    expect(actionOf(setupAt("listed"), "listed")).toBe("rescan");
    expect(actionOf(setupAt("commit", "working"), "listed")).toBeNull();
  });

  it("starts the dev agent once listed, then views it", () => {
    expect(actionOf(setupAt("listed"), "devAgent")).toBeNull();
    expect(actionOf(setupAt("devAgent"), "devAgent")).toBe("devAgent");
    expect(actionOf(setupAt(null), "devAgent")).toBe("viewAgent");
  });

  it("starts it too when the project is listed before its setup is done", () => {
    const setup = setupAt("setup", "working", { projectId: "p1", session: session("working") });
    const steps = setup.steps.map((s) => (s.step === "listed" ? { ...s, state: "done" as const } : s));
    const listed = { ...setup, steps };
    expect(isListed(listed)).toBe(true);
    expect(actionOf(listed, "setup")).toBe("view");
    expect(actionOf(listed, "devAgent")).toBe("devAgent");
  });

  it("gives a step done no action", () => {
    expect(actionOf(setupAt("devAgent"), "setup")).toBeNull();
  });
});

describe("the cards (projects FR-47)", () => {
  it("is « Setup arrêté » while it can be resumed, or has stopped", () => {
    expect(isCardStopped(setupAt("trust", "waiting", { canResume: true }))).toBe(true);
    expect(isCardStopped(setupAt("commit", "stopped"))).toBe(true);
    expect(isCardStopped(setupAt("setup", "waiting"))).toBe(false);
    expect(isCardStopped(setupAt("listed"))).toBe(false);
  });

  it("shows the adds of no project shown, one listed but not read by the page yet included", () => {
    const pending = setupAt("setup", "working", { id: "a" });
    const listed = setupAt("devAgent", "todo", { id: "b", projectId: "p1" });
    expect(unlistedSetups([pending, listed], [{ id: "p1" }]).map((s) => s.id)).toEqual(["a"]);
    expect(unlistedSetups([pending, listed], []).map((s) => s.id)).toEqual(["a", "b"]);
  });

  it("ends a project's card with its add until every step is done", () => {
    const open = setupAt("devAgent", "todo", { id: "b", projectId: "p1" });
    const done = setupAt(null, "todo", { id: "c", projectId: "p2" });
    const map = setupsByProject([open, done, setupAt("setup", "working")]);
    expect([...map.keys()]).toEqual(["p1"]);
    expect(map.get("p1")?.id).toBe("b");
  });

  it("keeps the newest of two adds of one project", () => {
    const at = (id: string) => setupAt("devAgent", "todo", { id, projectId: "p1" });
    expect(setupsByProject([at("new"), at("old")]).get("p1")?.id).toBe("new");
  });
});

describe("the guide's address (projects FR-45)", () => {
  it("makes an add's id from its folder", () => {
    expect(setupIdOf("C:\\code\\mon projet")).toBe("C--code-mon-projet");
    expect(setupIdOf(" /home/me/app/ ")).toBe("-home-me-app");
    expect(setupIdOf("C:\\code\\app\\")).toBe("C--code-app");
  });

  it("finds an add by its id, the case aside when none has it", () => {
    const lower = setupAt("setup", "todo", { id: "c--code-app" });
    const exact = setupAt("setup", "todo", { id: "C--code-app" });
    expect(setupOf([lower, exact], "C--code-app")).toBe(exact);
    expect(setupOf([lower], "C--Code-App")).toBe(lower);
    expect(setupOf([lower], "other")).toBeNull();
    expect(setupOf([lower], null)).toBeNull();
  });
});

describe("refusals (projects FR-46, FR-48)", () => {
  it("words a resume refused by its code", () => {
    const codes = ["setup_running", "setup_done", "commit_left", "folder_missing", "prerequisites_missing", "folder_not_trusted", "cli_launch_off", "quota_near", "claude_not_found"];
    const texts = codes.map((code) => resumeErrorText(code, "API detail"));
    expect(new Set(texts).size).toBe(codes.length);
    for (const text of texts) expect(text).not.toContain("API detail");
  });

  it("words a reply its session refuses as Sessions live does", () => {
    expect(resumeErrorText("reply_in_progress", "API detail")).not.toContain("API detail");
  });

  it("gives another failure's message, or says it is unknown", () => {
    expect(resumeErrorText("launch_failed", "exit 1")).toBe("Le setup n’a pas repris : exit 1");
    expect(resumeErrorText(null, "")).toBe("Le setup n’a pas repris : l’API ne répond pas");
  });

  it("words a dev agent switched off, another failure as a launch", () => {
    expect(devAgentErrorText("agent_disabled", "API detail")).toBe("L’agent dev de ce projet est désactivé : active-le dans Sessions live.");
    expect(devAgentErrorText("launch_failed", "exit 1")).toContain("exit 1");
  });
});
