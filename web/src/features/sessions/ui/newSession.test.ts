import { describe, expect, it } from "vitest";
import type { Agent, Session } from "../data/sessionView.ts";
import {
  EMPTY_FORM,
  attachedExchange,
  buildableBlueprints,
  canOpen,
  canOrchestrateFrom,
  commandOf,
  folderOf,
  launchFailureText,
  launchNameOf,
  launchTitleOf,
  nextLaunchOf,
  isNewWorktree,
  isRawForm,
  isGuidedReview,
  offersNewWorktree,
  offersGuidedReview,
  offersTestQueue,
  mockupChoiceOf,
  orchestratePresetOf,
  subSessionPresetOf,
  canAddSubSession,
  agentChoicesOf,
  parentOf,
  canStartUnder,
  parsePrefs,
  projectOfFolder,
  sessionsOfProject,
  shownCommandOf,
  withoutExchange,
  sendsAttachments,
  type Blueprint,
  type Mockup,
  type NewSessionForm,
  type ProjectOverview,
  modelSentOf,
  recetteOf,
} from "./newSession.ts";

const simple = (overrides: Partial<NewSessionForm> = {}): NewSessionForm => ({ ...EMPTY_FORM, newWorktree: false, ...overrides });
const form = (overrides: Partial<NewSessionForm> = {}): NewSessionForm => simple({ mode: "advanced", ...overrides });

const blueprint = (file: string, state: Blueprint["state"]): Blueprint => ({
  name: file,
  file: `.planning/blueprints/${file}.md`,
  title: file,
  sheets: [],
  components: [],
  state,
  touchedSheets: [],
  delta: { added: 0, changed: 0, removed: 0 },
  stages: [],
  isReviewDone: false,
  isSpecMerged: false,
  nextPrompt: null,
  sessionIds: [],
  worktreeBranch: null,
  modifiedAt: null,
});

const mockup = (name: string, worktreeBranch: string | null = null): Mockup => ({ file: `.planning/mockups/${name}.html`, title: name, worktreeBranch });

const project = (id: string, root: string, worktrees: string[] = [], blueprints: Blueprint[] = [], mockups: Mockup[] = []): ProjectOverview => ({
  id,
  name: id,
  root,
  branch: "main",
  baseBranch: "main",
  seloVersion: "2.4.0",
  feedVersion: "2.4.0",
  changedCount: 0,
  unpushedCount: 0,
  error: null,
  worktrees: worktrees.map((w) => ({ root: w, branch: "wt", aheadCount: 0, changedCount: 0 })),
  sheets: [],
  blueprints,
  mockups,
  ideaCount: 0,
  debtCount: 0,
  landingCount: 0,
  landingReadyCount: 0,
  sessionIds: [],
  slots: [],
  autoCleanup: null,
});

describe("commandOf in « Simple » (sessions-live FR-45, FR-47, FR-95)", () => {
  it("opens on « Rapide » and « Nouveau worktree » on, the questions last: the pilot's fastlane on the request", () => {
    expect(commandOf({ ...EMPTY_FORM, request: "  Archiver en lot  " })).toBe("/selo-flow:pilot Archiver en lot --fastlane --worktree --questions all");
  });

  it("drops `--worktree` with « Nouveau worktree » off, and writes each « Questions » choice", () => {
    expect(commandOf(simple({ request: "x" }))).toBe("/selo-flow:pilot x --fastlane --questions all");
    expect(commandOf(simple({ request: "x", questions: "none" }))).toBe("/selo-flow:pilot x --fastlane --questions none");
    expect(commandOf(simple({ request: "x", questions: "business", newWorktree: true }))).toBe("/selo-flow:pilot x --fastlane --worktree --questions business");
    expect(commandOf(simple({ request: "x", questions: "unforeseen" }))).toBe("/selo-flow:pilot x --fastlane --questions unforeseen");
  });

  it("forces the blueprint lane on « Prendre le temps », draws a mockup first on « Maquetter d'abord »", () => {
    expect(commandOf(simple({ request: "x", card: "deliberate", questions: "none" }))).toBe("/selo-flow:pilot x --blueprint --questions none");
    expect(commandOf(simple({ request: "x", card: "mockup", newWorktree: true, questions: "none" }))).toBe("/selo-flow:pilot x --mockup --worktree --questions none");
  });

  it("hands a chosen blueprint to the pilot with the questions chosen, never in a new worktree", () => {
    const resume = { kind: "blueprint", file: ".planning/blueprints/b.md", isWorktreeOnly: false } as const;
    expect(commandOf(simple({ resume, request: "ignored", questions: "all", newWorktree: true }))).toBe("/selo-flow:pilot .planning/blueprints/b.md --questions all");
    expect(commandOf(simple({ resume, card: "deliberate", newWorktree: true, questions: "none" }))).toBe("/selo-flow:pilot .planning/blueprints/b.md --questions none");
    expect(isNewWorktree(simple({ resume, newWorktree: true }))).toBe(false);
  });

  it("gives the pilot a base checkout's mockup before the lane, then `--worktree`, then the questions", () => {
    const resume = { kind: "mockup", file: ".planning/mockups/m.html", isWorktreeOnly: false } as const;
    expect(commandOf(simple({ resume, request: "x" }))).toBe("/selo-flow:pilot x --mockup .planning/mockups/m.html --fastlane --questions all");
    expect(commandOf(simple({ resume, request: "x", card: "mockup", newWorktree: true, questions: "none" }))).toBe("/selo-flow:pilot x --mockup .planning/mockups/m.html --worktree --questions none");
  });

  it("leaves out `--worktree` for a mockup only a worktree holds", () => {
    const resume = { kind: "mockup", file: ".planning/mockups/w.html", isWorktreeOnly: true } as const;
    expect(commandOf(simple({ resume, request: "x", card: "deliberate", newWorktree: true }))).toBe("/selo-flow:pilot x --mockup .planning/mockups/w.html --blueprint --questions all");
    expect(isNewWorktree(simple({ resume, request: "x", newWorktree: true }))).toBe(false);
  });

  it("gives « Plusieurs sujets » the request alone, Selo Ops adding its instructions (FR-90)", () => {
    expect(commandOf(simple({ card: "orchestrate", request: " Prépare la 2.4 ", newWorktree: true }))).toBe("Prépare la 2.4");
    expect(isNewWorktree(simple({ card: "orchestrate", request: "x", newWorktree: true }))).toBe(false);
    expect(canOpen(simple({ card: "orchestrate", request: " " }))).toBe(false);
  });


  it("ignores what only « Avancé » sets", () => {
    expect(commandOf(simple({ skill: "fastlane", request: "x", iterate: true, noBrowser: true, touches: ["a.md"], mockupFile: "m.html" }))).toBe("/selo-flow:pilot x --fastlane --questions all");
  });
});

describe("commandOf in « Avancé » (sessions-live FR-46, FR-47)", () => {
  it("opens on « Confier à l'agent », the request after the skill and `--questions none` last, whatever « Questions » says", () => {
    expect(commandOf(form({ request: "  Archiver en lot  ", questions: "all" }))).toBe("/selo-flow:pilot Archiver en lot --questions none");
  });

  it("adds the autonomous pilot's forced lane, its stop at the blueprint and no browser, then `--questions none`", () => {
    expect(commandOf(form({ request: "x", lane: "blueprint", untilBlueprint: true, noBrowser: true }))).toBe(
      "/selo-flow:pilot x --blueprint --until-blueprint --no-browser --questions none",
    );
  });

  it("drops the stop at the blueprint when the lane is fastlane", () => {
    expect(commandOf(form({ request: "x", lane: "fastlane", untilBlueprint: true }))).toBe("/selo-flow:pilot x --fastlane --questions none");
  });

  it("starts the autonomous pilot from a blueprint's file, without lane options", () => {
    expect(commandOf(form({ fromBlueprint: true, blueprintFile: ".planning/blueprints/b.md", lane: "fastlane", noBrowser: true }))).toBe(
      "/selo-flow:pilot .planning/blueprints/b.md --no-browser --questions none",
    );
  });

  it("lets selo pick the lane from a request, with no browser only", () => {
    expect(commandOf(form({ skill: "pilot", request: "x", lane: "blueprint", untilBlueprint: true, noBrowser: true }))).toBe("/selo-flow:pilot x --no-browser");
    expect(commandOf(form({ skill: "pilot", request: "x", fromBlueprint: true, blueprintFile: "b.md" }))).toBe("/selo-flow:pilot x");
  });

  it("gives fastlane its iterate mode", () => {
    expect(commandOf(form({ skill: "fastlane", request: "x", iterate: true, noBrowser: true }))).toBe("/selo-flow:fastlane x --iterate --no-browser");
  });

  it("builds a blueprint, one stage when asked", () => {
    expect(commandOf(form({ skill: "build", blueprintFile: ".planning/blueprints/b.md", stage: 2 }))).toBe("/selo-flow:build .planning/blueprints/b.md --stage 2");
  });

  it("ignores options a skill does not take", () => {
    expect(commandOf(form({ skill: "grill", request: "x", iterate: true, noBrowser: true, lane: "blueprint" }))).toBe("/selo-flow:grill x");
  });

  it("leaves review alone when no scope is given", () => {
    expect(commandOf(form({ skill: "review" }))).toBe("/selo-flow:review");
  });

  it("gives an orchestrator the request and its files alone, Selo Ops adding its instructions (FR-90)", () => {
    expect(commandOf(form({ skill: "orchestrate", request: "Prépare la 2.4", touches: [".planning/pages/projects.md"] }))).toBe("Prépare la 2.4 @.planning/pages/projects.md");
    expect(canOpen(form({ skill: "orchestrate", request: " " }))).toBe(false);
  });

  it("gives a free session the request alone", () => {
    expect(commandOf(form({ skill: "free", request: "Pourquoi le hook échoue ?" }))).toBe("Pourquoi le hook échoue ?");
  });

  it("mentions each file the request touches after it, before the flags", () => {
    const touches = [".planning/pages/projects.md", ".planning/domain/project.md"];
    expect(commandOf(form({ skill: "fastlane", request: "x", touches, iterate: true }))).toBe("/selo-flow:fastlane x @.planning/pages/projects.md @.planning/domain/project.md --iterate");
    expect(commandOf(form({ skill: "free", request: "x", touches }))).toBe("x @.planning/pages/projects.md @.planning/domain/project.md");
    expect(commandOf(form({ skill: "review", touches }))).toBe("/selo-flow:review @.planning/pages/projects.md @.planning/domain/project.md");
  });

  it("mentions no file for a blueprint's file", () => {
    expect(commandOf(form({ skill: "build", blueprintFile: "b.md", touches: ["a.md"] }))).toBe("/selo-flow:build b.md");
  });

  it("adds `--worktree` after `--no-browser`, before `--questions none`, for both pilot choices from a request (FR-95)", () => {
    expect(commandOf(form({ request: "x", noBrowser: true, newWorktree: true }))).toBe("/selo-flow:pilot x --no-browser --worktree --questions none");
    expect(commandOf(form({ skill: "pilot", request: "x", newWorktree: true }))).toBe("/selo-flow:pilot x --worktree");
  });

  it("offers « Nouveau worktree » to fastlane too, its `--worktree` after the other flags (FR-46, FR-95)", () => {
    expect(offersNewWorktree(form({ skill: "fastlane", request: "x" }))).toBe(true);
    expect(commandOf(form({ skill: "fastlane", request: "x", newWorktree: true }))).toBe("/selo-flow:fastlane x --worktree");
    expect(commandOf(form({ skill: "fastlane", request: "x", mockupFile: "m.html", iterate: true, noBrowser: true, newWorktree: true }))).toBe(
      "/selo-flow:fastlane x --mockup m.html --iterate --no-browser --worktree",
    );
    expect(commandOf(form({ skill: "fastlane", request: "x", newWorktree: false }))).toBe("/selo-flow:fastlane x");
  });

  it("leaves out « Nouveau worktree » for fastlane on a mockup only a worktree holds (FR-95)", () => {
    const f = form({ skill: "fastlane", request: "x", mockupFile: "w.html", isMockupWorktreeOnly: true, newWorktree: true });
    expect(offersNewWorktree(f)).toBe(false);
    expect(commandOf(f)).toBe("/selo-flow:fastlane x --mockup w.html");
  });

  it("knows a chosen mockup only a worktree holds from the project's mockups (FR-95)", () => {
    const mockups = [mockup("m"), mockup("w", "wt")];
    expect(mockupChoiceOf(mockups, mockup("w").file)).toEqual({ mockupFile: mockup("w").file, isMockupWorktreeOnly: true });
    expect(mockupChoiceOf(mockups, mockup("m").file)).toEqual({ mockupFile: mockup("m").file, isMockupWorktreeOnly: false });
    expect(mockupChoiceOf(mockups, null)).toEqual({ mockupFile: null, isMockupWorktreeOnly: false });
  });

  it("leaves out `--worktree` for a blueprint and for the other skills", () => {
    expect(commandOf(form({ fromBlueprint: true, blueprintFile: "b.md", newWorktree: true }))).toBe("/selo-flow:pilot b.md --questions none");
    expect(commandOf(form({ skill: "blueprint", request: "x", newWorktree: true }))).toBe("/selo-flow:blueprint x");
    expect(commandOf(form({ skill: "build", blueprintFile: "b.md", newWorktree: true }))).toBe("/selo-flow:build b.md");
  });

  it("gives fastlane and blueprint the chosen mockup as their first flag", () => {
    expect(commandOf(form({ skill: "fastlane", request: "x", mockupFile: "m.html", iterate: true }))).toBe("/selo-flow:fastlane x --mockup m.html --iterate");
    expect(commandOf(form({ skill: "blueprint", request: "x", mockupFile: "m.html" }))).toBe("/selo-flow:blueprint x --mockup m.html");
    expect(commandOf(form({ skill: "pilot", request: "x", mockupFile: "m.html" }))).toBe("/selo-flow:pilot x");
  });
});

describe("attached files in the command (sessions-live FR-47, FR-133, `session` BR-55)", () => {
  const attachments = ["C:\\data\\a\\shot.png", "C:\\data\\b\\spec.pdf"];
  const refs = "[attached: C:\\data\\a\\shot.png] [attached: C:\\data\\b\\spec.pdf]";

  it("puts each file's reference right after the request, before every flag and the questions", () => {
    expect(commandOf(simple({ request: "x", attachments }))).toBe(`/selo-flow:pilot x ${refs} --fastlane --questions all`);
    expect(commandOf(simple({ card: "grill", request: "x", attachments }))).toBe(`/selo-flow:grill x ${refs}`);
    expect(commandOf(simple({ card: "question", request: "x", attachments }))).toBe(`x ${refs}`);
  });

  it("puts them after the request's files in « Avancé »", () => {
    expect(commandOf(form({ skill: "fastlane", request: "x", touches: ["a.md"], iterate: true, attachments }))).toBe(`/selo-flow:fastlane x @a.md ${refs} --iterate`);
  });

  it("leaves them out when a blueprint takes the request's place", () => {
    const resume = { kind: "blueprint", file: "b.md", isWorktreeOnly: false } as const;
    expect(commandOf(simple({ resume, attachments }))).toBe("/selo-flow:pilot b.md --questions all");
    expect(commandOf(form({ skill: "build", blueprintFile: "b.md", attachments }))).toBe("/selo-flow:build b.md");
    expect(sendsAttachments(simple({ resume }))).toBe(false);
    expect(sendsAttachments(form({ skill: "build" }))).toBe(false);
    expect(sendsAttachments(form({ skill: "free" }))).toBe(true);
  });

  it("refuses files with no text, even where the request is optional", () => {
    expect(canOpen(form({ skill: "review", attachments }))).toBe(false);
    expect(canOpen(form({ skill: "review" }))).toBe(true);
  });
});

describe("canOpen (sessions-live FR-47)", () => {
  it("waits in « Simple » for the request, a chosen blueprint going without one", () => {
    expect(canOpen(simple({ request: " " }))).toBe(false);
    expect(canOpen(simple({ request: "x" }))).toBe(true);
    expect(canOpen(simple({ resume: { kind: "blueprint", file: "b.md", isWorktreeOnly: false } }))).toBe(true);
    expect(canOpen(simple({ resume: { kind: "mockup", file: "m.html", isWorktreeOnly: false } }))).toBe(false);
  });

  it("waits for the request", () => {
    expect(canOpen(form({ request: "  " }))).toBe(false);
    expect(canOpen(form({ request: "x" }))).toBe(true);
  });

  it("lets review and try go without a request", () => {
    expect(canOpen(form({ skill: "review" }))).toBe(true);
    expect(canOpen(form({ skill: "try" }))).toBe(true);
  });

  it("waits for the blueprint for build and an autonomous pilot started from one", () => {
    expect(canOpen(form({ skill: "build", request: "x" }))).toBe(false);
    expect(canOpen(form({ skill: "build", blueprintFile: "b.md" }))).toBe(true);
    expect(canOpen(form({ fromBlueprint: true, request: "x" }))).toBe(false);
  });
});

describe("launchTitleOf (sessions-live FR-61, `session` BR-24)", () => {
  const inWorktree = { ...blueprint("2026-01-02-tags", "ready"), title: "Tags", worktreeBranch: "wt" };
  const p = project("p", "C:/p", ["C:/p/.claude/worktrees/x"], [inWorktree]);

  it("names the session after the request", () => {
    expect(launchTitleOf(p, simple({ request: "  Ajoute un tag " }))).toBe("Ajoute un tag");
  });

  it("names it after the chosen blueprint's title", () => {
    expect(launchTitleOf(p, simple({ resume: { kind: "blueprint", file: inWorktree.file, isWorktreeOnly: true } }))).toBe("Tags");
    expect(launchTitleOf(p, form({ skill: "build", blueprintFile: inWorktree.file }))).toBe("Tags");
  });

  it("names a review with no request after its command", () => {
    expect(launchTitleOf(p, form({ skill: "review" }))).toBe("/selo-flow:review");
  });
});

describe("launchNameOf (sessions-live FR-61, `session` BR-37)", () => {
  it("sends the recap's name trimmed", () => {
    expect(launchNameOf("  Tags du grand livre ")).toBe("Tags du grand livre");
  });

  it("sends none for an empty or blank name", () => {
    expect(launchNameOf("")).toBeUndefined();
    expect(launchNameOf("   ")).toBeUndefined();
  });
});

describe("projectOfFolder (sessions-live FR-43)", () => {
  const factory = project("factory", "C:/WS/webapp-factory");
  const sample = project("todo", "C:/WS/webapp-factory/samples/todo-app");
  const ops = project("ops", "C:/WS/ops", ["C:/WS/ops/.claude/worktrees/x"]);

  it("finds the project holding the folder, the deepest root winning", () => {
    expect(projectOfFolder("C:/WS/webapp-factory/samples/todo-app/web", [factory, sample])?.id).toBe("todo");
    expect(projectOfFolder("C:/WS/webapp-factory", [factory, sample])?.id).toBe("factory");
  });

  it("finds a project by one of its worktrees, whatever the slashes and the case", () => {
    expect(projectOfFolder("c:\\WS\\ops\\.claude\\worktrees\\x", [ops])?.id).toBe("ops");
  });

  it("does not take a sibling folder sharing the root's start", () => {
    expect(projectOfFolder("C:/WS/ops-old", [ops])).toBeNull();
  });

  // « Archiver les sessions mergées » never showed: a session's `projectId` is its repository, a project's id a key.
  it("gives a project's sessions by their folder, a removed worktree's included, whatever their `projectId` (`workbench` FR-51)", () => {
    const at = (folder: string) => ({ folder, projectId: "C:/WS/ops/.git" }) as Session;
    const sessions = [at("C:/WS/ops"), at("C:/WS/ops/.claude/worktrees/gone"), at("C:/WS/webapp-factory")];
    expect(sessionsOfProject(sessions, [factory, ops], "ops")).toEqual(sessions.slice(0, 2));
    expect(sessionsOfProject(sessions, [], "ops")).toEqual([]);
  });
});

describe("nextLaunchOf (sessions-live FR-66, `session` BR-24)", () => {
  const ops = project("ops", "C:/WS/ops", ["C:/WS/ops/.claude/worktrees/x"]);
  const sample = project("todo", "C:/WS/ops/samples/todo");
  const step = { summary: "Construire les 2 étapes", command: "/selo-flow:build .planning/blueprints/a.md" };
  const prefs = { mode: "simple" as const, card: "quick" as const, newWorktree: true, isAutoMode: false };

  it("starts in the base checkout holding the session's folder", () => {
    expect(nextLaunchOf("C:/WS/ops", step, [ops], prefs)).toEqual({ project: ops, folder: "C:/WS/ops", command: step.command, title: step.summary, isAutoMode: false });
  });

  it("starts in the worktree holding the session's folder", () => {
    expect(nextLaunchOf("c:\\WS\\ops\\.claude\\worktrees\\x", step, [ops], prefs)?.folder).toBe("C:/WS/ops/.claude/worktrees/x");
  });

  it("starts at the checkout's root for a subfolder, the deepest root winning", () => {
    expect(nextLaunchOf("C:/WS/ops/web/src", step, [ops, sample], prefs)?.folder).toBe("C:/WS/ops");
    const inner = nextLaunchOf("C:/WS/ops/samples/todo/web", step, [ops, sample], prefs);
    expect([inner?.project.id, inner?.folder]).toEqual(["todo", "C:/WS/ops/samples/todo"]);
  });

  it("has nothing to start for a folder in no project", () => {
    expect(nextLaunchOf("C:/WS/elsewhere", step, [ops], prefs)).toBeNull();
  });

  it("names the session after the step's summary, else its command", () => {
    expect(nextLaunchOf("C:/WS/ops", { summary: null, command: step.command }, [ops], prefs)?.title).toBe(step.command);
  });

  it("takes « Mode auto » from the prefs", () => {
    expect(nextLaunchOf("C:/WS/ops", step, [ops], { ...prefs, isAutoMode: true })?.isAutoMode).toBe(true);
  });
});

describe("folderOf (sessions-live FR-47)", () => {
  const inWorktree = { ...blueprint("w", "ready"), worktreeBranch: "wt" };
  const p = project("p", "C:/p", ["C:/p/.claude/worktrees/x"], [blueprint("b", "ready"), inWorktree]);

  it("opens in the project's folder", () => {
    expect(folderOf(p, form({ request: "x" }))).toBe("C:/p");
    expect(folderOf(p, form({ skill: "build", blueprintFile: blueprint("b", "ready").file }))).toBe("C:/p");
  });

  it("opens in the worktree holding a blueprint only it holds", () => {
    expect(folderOf(p, form({ skill: "build", blueprintFile: inWorktree.file }))).toBe("C:/p/.claude/worktrees/x");
    expect(folderOf(p, form({ fromBlueprint: true, blueprintFile: inWorktree.file }))).toBe("C:/p/.claude/worktrees/x");
  });

  it("opens in the worktree holding a mockup only it holds", () => {
    const q = project("q", "C:/q", ["C:/q/.claude/worktrees/x"], [], [mockup("m"), mockup("w", "wt")]);
    expect(folderOf(q, simple({ resume: { kind: "mockup", file: mockup("w").file, isWorktreeOnly: true }, request: "x" }))).toBe("C:/q/.claude/worktrees/x");
    expect(folderOf(q, form({ skill: "fastlane", request: "x", mockupFile: mockup("w").file }))).toBe("C:/q/.claude/worktrees/x");
    expect(folderOf(q, form({ skill: "fastlane", request: "x", mockupFile: mockup("m").file }))).toBe("C:/q");
  });

  it("starts the recap's session in the worktree that alone holds the chosen blueprint (sessions-live FR-61)", () => {
    expect(folderOf(p, simple({ resume: { kind: "blueprint", file: inWorktree.file, isWorktreeOnly: true } }))).toBe("C:/p/.claude/worktrees/x");
  });

  it("opens « Simple » on a chosen blueprint in the worktree that alone holds it", () => {
    expect(folderOf(p, simple({ resume: { kind: "blueprint", file: inWorktree.file, isWorktreeOnly: true } }))).toBe("C:/p/.claude/worktrees/x");
  });

  it("ignores the blueprint once the form takes a request", () => {
    expect(folderOf(p, form({ skill: "fastlane", blueprintFile: inWorktree.file, request: "x" }))).toBe("C:/p");
  });
});

describe("buildableBlueprints (sessions-live FR-45, FR-46)", () => {
  it("keeps the blueprints « Prêt » and « En construction », in the export's order", () => {
    const p = project("p", "C:/p", [], [blueprint("a", "draft"), blueprint("b", "building"), blueprint("c", "done"), blueprint("d", "ready")]);
    expect(buildableBlueprints(p).map((b) => b.name)).toEqual(["b", "d"]);
  });
});

describe("parsePrefs (sessions-live FR-49, FR-61, FR-95)", () => {
  const defaults = { mode: "simple", card: "quick", newWorktree: true, isAutoMode: true };

  it("opens « Simple » on « Rapide », « Nouveau worktree » and « Mode auto » on, the first time", () => {
    expect(parsePrefs(null)).toEqual(defaults);
  });

  it("keeps the mode, the card and the switches chosen last", () => {
    expect(parsePrefs({ mode: "advanced", card: "orchestrate", newWorktree: false, isAutonomous: false, isAutoMode: false })).toEqual({
      mode: "advanced",
      card: "orchestrate",
      newWorktree: false,
      isAutoMode: false,
    });
    for (const card of ["question", "grill", "deliberate", "mockup"]) expect(parsePrefs({ card }).card).toBe(card);
  });

  it("falls back on each value it does not know", () => {
    expect(parsePrefs({ mode: "expert", card: "agent", newWorktree: "no", isAutonomous: "no", isAutoMode: "yes" })).toEqual(defaults);
    expect(parsePrefs("advanced")).toEqual(defaults);
  });
});

describe("« Relecture guidée » (sessions-live FR-223)", () => {
  it("is offered for the three pilot cards of « Simple » only", () => {
    for (const card of ["quick", "deliberate", "mockup"] as const) expect(offersGuidedReview(simple({ card }))).toBe(true);
    for (const card of ["question", "grill", "orchestrate", "raw"] as const) expect(offersGuidedReview(simple({ card }))).toBe(false);
  });

  it("is offered in « Avancé » for the pilot, fastlane and build only, « Itérer » on included", () => {
    for (const skill of ["pilot", "fastlane", "build"] as const) expect(offersGuidedReview(form({ skill }))).toBe(true);
    for (const skill of ["autonomous", "orchestrate", "mockup", "blueprint", "grill", "review", "try", "free", "raw"] as const) expect(offersGuidedReview(form({ skill }))).toBe(false);
    expect(offersGuidedReview(form({ skill: "fastlane", iterate: true }))).toBe(true);
  });

  it("is off at each window, and never among the choices remembered", () => {
    expect(EMPTY_FORM.guidedReview).toBe(false);
    expect(parsePrefs({ guidedReview: true })).not.toHaveProperty("guidedReview");
  });

  it("puts `--guided-review` before `--worktree` and `--questions` in « Simple »", () => {
    expect(commandOf(simple({ request: "x", guidedReview: true, questions: "unforeseen" }))).toBe("/selo-flow:pilot x --fastlane --guided-review --questions unforeseen");
    expect(commandOf(simple({ request: "x", card: "mockup", guidedReview: true, newWorktree: true, questions: "none" }))).toBe("/selo-flow:pilot x --mockup --guided-review --worktree --questions none");
    expect(commandOf(simple({ resume: { kind: "blueprint", file: "b.md", isWorktreeOnly: false }, guidedReview: true }))).toBe("/selo-flow:pilot b.md --guided-review --questions all");
    expect(commandOf(simple({ request: "x", guidedReview: false }))).toBe("/selo-flow:pilot x --fastlane --questions all");
  });

  it("keeps it on the pilot a grill runs once settled", () => {
    expect(commandOf(simple({ request: "x", grill: true, guidedReview: true }))).toBe("/selo-flow:grill x — once settled, run with its answers: /selo-flow:pilot x --fastlane --guided-review --questions all");
  });

  it("puts `--guided-review` before `--worktree` in « Avancé », and drops it where it is not offered", () => {
    expect(commandOf(form({ skill: "pilot", request: "x", guidedReview: true, newWorktree: true }))).toBe("/selo-flow:pilot x --guided-review --worktree");
    expect(commandOf(form({ skill: "fastlane", request: "x", noBrowser: true, guidedReview: true }))).toBe("/selo-flow:fastlane x --no-browser --guided-review");
    expect(commandOf(form({ skill: "build", blueprintFile: "b.md", stage: 2, guidedReview: true }))).toBe("/selo-flow:build b.md --stage 2 --guided-review");
    expect(commandOf(form({ skill: "fastlane", request: "x", iterate: true, guidedReview: true }))).toBe("/selo-flow:fastlane x --iterate --guided-review");
    expect(commandOf(form({ request: "x", guidedReview: true }))).toBe("/selo-flow:pilot x --questions none");
    expect(isGuidedReview(simple({ card: "orchestrate", request: "x", guidedReview: true }))).toBe(false);
  });
});

describe("« Réfléchir » (sessions-live FR-45, FR-47)", () => {
  it("gives « Question / recherche » the request alone, with no worktree nor questions flag", () => {
    const f = simple({ card: "question", request: "Pourquoi le build casse ?", newWorktree: true });
    expect(commandOf(f)).toBe("Pourquoi le build casse ?");
    expect(isNewWorktree(f)).toBe(false);
    expect(canOpen(f)).toBe(true);
    expect(canOpen(simple({ card: "question" }))).toBe(false);
  });

  it("runs the grill on the request for « Me faire challenger »", () => {
    const f = simple({ card: "grill", request: " Un export CSV ? ", newWorktree: true });
    expect(commandOf(f)).toBe("/selo-flow:grill Un export CSV ?");
    expect(isNewWorktree(f)).toBe(false);
    expect(canOpen(simple({ card: "grill", resume: { kind: "blueprint", file: "b.md", isWorktreeOnly: false } }))).toBe(false);
  });
});

describe("« Claude Code brut » (sessions-live FR-143)", () => {
  it("gives the request alone in « Simple », with no worktree, questions nor grill, and needs a request", () => {
    const f = simple({ card: "raw", request: " Range le dossier ", newWorktree: true, grill: true, questions: "none" });
    expect(commandOf(f)).toBe("Range le dossier");
    expect(isNewWorktree(f)).toBe(false);
    expect(isRawForm(f)).toBe(true);
    expect(canOpen(simple({ card: "raw" }))).toBe(false);
  });

  it("gives the request and its files alone in « Avancé », as « Session libre »", () => {
    const f = form({ skill: "raw", request: "x", touches: ["a.md"], noBrowser: true, newWorktree: true });
    expect(commandOf(f)).toBe("x @a.md");
    expect(isRawForm(f)).toBe(true);
    expect(isRawForm(form({ skill: "free", card: "raw" }))).toBe(false);
    expect(isRawForm(simple({ card: "quick", skill: "raw" }))).toBe(false);
  });

  it("is never remembered: the next window opens on « Rapide »", () => {
    expect(parsePrefs({ card: "raw" }).card).toBe("quick");
  });
});

describe("« Ajouter une sous-session » (sessions-live FR-102, `session` BR-38)", () => {
  const orchestrator = (overrides: Partial<Session> = {}) =>
    ({ id: "0b5c7e1a-2f44-4c1e-9a55-3c8d2e6f7a10", isOrchestrator: true, isBugMonitor: false, isDevAgent: false, isArchived: false, name: "dev", title: "dev", request: "x", isRequestCut: false, isRequestImage: false, folder: "C:/code/ledger-api", ...overrides }) as Session;

  it("is offered on an orchestrator not archived", () => {
    expect(canAddSubSession(orchestrator())).toBe(true);
    expect(canAddSubSession(orchestrator({ isOrchestrator: false }))).toBe(false);
    expect(canAddSubSession(orchestrator({ isArchived: true }))).toBe(false);
  });

  it("opens « Simple » with the orchestrator as the parent, kept across cards and modes", () => {
    const f = { ...EMPTY_FORM, ...subSessionPresetOf(orchestrator()) };
    expect(f.mode).toBe("simple");
    expect(f.parent).toEqual({ sessionId: "0b5c7e1a-2f44-4c1e-9a55-3c8d2e6f7a10", label: "dev" });
    expect(commandOf({ ...f, request: "x" })).toBe("/selo-flow:pilot x --fastlane --worktree --questions all");
  });

  it("opens on the agent itself for a dev agent, never offered on the bug monitor", () => {
    expect(subSessionPresetOf(orchestrator({ isDevAgent: true }))).toEqual({ mode: "simple", agent: "devAgent" });
    expect(canAddSubSession(orchestrator({ isOrchestrator: false, isBugMonitor: true }))).toBe(false);
  });
});

describe("« Agent » (sessions-live FR-108)", () => {
  const p = project("C--code-selo-ops", "C:/code/selo-ops");
  const agent = (overrides: Partial<Agent> = {}): Agent => ({ projectId: "selo-ops", targetId: "C--code-selo-ops", kind: "devAgent", sessionId: "dev-1", isEnabled: true, model: "default", pendingProposals: 0, lastRecette: null, ...overrides });

  it("offers the project's dev agent, « Recherche » and « Recette », named after the project, never its bug monitor", () => {
    const choices = agentChoicesOf(p, [agent({ kind: "bugMonitor", sessionId: "mon-1" }), agent(), agent({ targetId: "other", sessionId: "x" })]);
    expect(choices.map((c) => [c.agent.kind, c.label, c.isReady])).toEqual([
      ["devAgent", "C--code-selo-ops/dev", true],
      ["researcher", "C--code-selo-ops/recherche", true],
      ["qaTester", "C--code-selo-ops/recette", true],
    ]);
  });

  it("never greys « Recherche » nor « Recette »: each launch is a session of its own (FR-135, FR-136)", () => {
    const choices = agentChoicesOf(p, [agent({ kind: "researcher", sessionId: null, isEnabled: false })]);
    expect(choices.filter((c) => c.agent.kind !== "devAgent").map((c) => c.isReady)).toEqual([true, true]);
    expect(canStartUnder(simple({ agent: "researcher" }), choices)).toBe(true);
    expect(parentOf(simple({ agent: "qaTester" }), choices)).toBeNull();
  });

  it("greys an agent with no session or switched off, and offers a dev agent the list does not hold yet", () => {
    expect(agentChoicesOf(p, [agent({ isEnabled: false })]).map((c) => c.isReady)).toEqual([false, true, true]);
    const [dev] = agentChoicesOf(p, []);
    expect(dev).toMatchObject({ isReady: false, agent: { targetId: "C--code-selo-ops", kind: "devAgent", sessionId: null } });
  });

  it("starts under the chosen agent's session, else under the orchestrator named, else under none", () => {
    const choices = agentChoicesOf(p, [agent()]);
    const parent = { sessionId: "orch-1", label: "orch" };
    expect(parentOf(simple({ agent: "devAgent", parent }), choices)).toEqual({ sessionId: "dev-1", label: "C--code-selo-ops/dev" });
    expect(parentOf(simple({ agent: "devAgent" }), agentChoicesOf(p, [agent({ sessionId: null })]))).toBeNull();
    expect(parentOf(simple({ parent }), choices)).toEqual(parent);
    expect(parentOf(simple(), choices)).toBeNull();
  });

  it("waits for a chosen agent's session before starting", () => {
    const choices = agentChoicesOf(p, [agent({ sessionId: null })]);
    expect(canStartUnder(simple(), choices)).toBe(true);
    expect(canStartUnder(simple({ agent: "devAgent" }), choices)).toBe(false);
    expect(canStartUnder(simple({ agent: "devAgent" }), agentChoicesOf(p, [agent()]))).toBe(true);
  });
});

describe("« Commencer par un grill » (sessions-live FR-134)", () => {
  it("runs the grill on the request first, then the card's pilot command with its answers", () => {
    const f = simple({ request: "Trier la file", questions: "unforeseen", grill: true });
    expect(commandOf(f)).toBe("/selo-flow:grill Trier la file — once settled, run with its answers: /selo-flow:pilot Trier la file --fastlane --questions unforeseen");
    expect(shownCommandOf(f)).toBe("/selo-flow:grill Trier la file puis /selo-flow:pilot Trier la file --fastlane --questions unforeseen");
  });

  it("is left out of the other cards and of a blueprint resumed", () => {
    expect(commandOf(simple({ card: "orchestrate", request: "a", grill: true }))).toBe("a");
    expect(commandOf(simple({ resume: { kind: "blueprint", file: "b.md", isWorktreeOnly: false }, grill: true }))).toBe("/selo-flow:pilot b.md --questions all");
    expect(commandOf(form({ request: "a", grill: true }))).toBe("/selo-flow:pilot a --questions none");
  });
});

describe("« Orchestrer la suite » (sessions-live FR-90, FR-96)", () => {
  const session = (overrides: Partial<Session> = {}) =>
    ({ id: "free-1", flow: "free", skill: null, isOrchestrator: false, isOutsideSelo: false, name: null, title: "Pourquoi le build casse ?", request: "Pourquoi le build casse ?", isRequestCut: false, isRequestImage: false, folder: "C:/code/ledger-api", ...overrides }) as Session;
  const projects = [project("ledger-api", "C:/code/ledger-api")];

  it("opens « Simple » on « Orchestrer » with the exchange attached and the request filled", () => {
    const f = { ...EMPTY_FORM, ...orchestratePresetOf(session()) };
    expect(f.card).toBe("orchestrate");
    expect(f.request).toBe("Mets en œuvre ce que l’échange a conclu");
    expect(attachedExchange(f)).toEqual({ sessionId: "free-1", label: "Pourquoi le build casse ?" });
    expect(shownCommandOf(f)).toBe("Mets en œuvre ce que l’échange a conclu + échange de la session libre + consignes d’orchestrateur de Selo Ops");
  });

  it("drops the exchange once « Retirer » clears it, and the request it filled with it", () => {
    const f = { ...EMPTY_FORM, ...orchestratePresetOf(session()) };
    const dropped = { ...f, ...withoutExchange(f) };
    expect(attachedExchange(dropped)).toBeNull();
    expect(dropped.request).toBe("");
    expect(shownCommandOf(dropped)).toBe("+ consignes d’orchestrateur de Selo Ops");
    expect(canOpen(dropped)).toBe(false);
  });

  it("keeps a request the person rewrote when the exchange is dropped", () => {
    const f = { ...EMPTY_FORM, ...orchestratePresetOf(session()), request: "Corrige le build" };
    expect({ ...f, ...withoutExchange(f) }.request).toBe("Corrige le build");
  });

  it("keeps the exchange with a card that is no orchestrator, without the orchestrator's instructions", () => {
    const f = { ...EMPTY_FORM, ...orchestratePresetOf(session()) };
    expect(attachedExchange({ ...f, card: "question" })).toEqual({ sessionId: "free-1", label: "Pourquoi le build casse ?" });
    expect(shownCommandOf({ ...f, card: "question" })).toBe("Mets en œuvre ce que l’échange a conclu + échange de la session libre");
    const pilot = { ...f, card: "quick" as const };
    expect(attachedExchange(pilot)?.sessionId).toBe("free-1");
    expect(shownCommandOf(pilot)).toBe("/selo-flow:pilot Mets en œuvre ce que l’échange a conclu --fastlane --worktree --questions all + échange de la session libre");
    expect(attachedExchange({ ...f, mode: "advanced", skill: "pilot" })?.sessionId).toBe("free-1");
  });

  it("sends no exchange when a blueprint replaces the request", () => {
    const f = { ...EMPTY_FORM, ...orchestratePresetOf(session()) };
    expect(attachedExchange({ ...f, card: "quick", resume: { kind: "blueprint", file: ".planning/blueprints/x.md", isWorktreeOnly: false } })).toBeNull();
    expect(attachedExchange({ ...f, mode: "advanced", skill: "build", blueprintFile: ".planning/blueprints/x.md" })).toBeNull();
  });

  it("is offered only on a session whose type of work reads « libre »", () => {
    expect(canOrchestrateFrom(session(), projects)).toBe(true);
    expect(canOrchestrateFrom(session({ skill: "review" }), projects)).toBe(false);
    expect(canOrchestrateFrom(session({ flow: "pilot" }), projects)).toBe(false);
    expect(canOrchestrateFrom(session({ isOrchestrator: true }), projects)).toBe(false);
    expect(canOrchestrateFrom(session({ isOutsideSelo: true }), projects)).toBe(false);
  });

  it("is offered only in a project the export holds", () => {
    expect(canOrchestrateFrom(session({ folder: "C:/code/elsewhere" }), projects)).toBe(false);
  });
});

describe("a recette's request (sessions-live FR-136, workbench FR-39, FR-41)", () => {
  it("sends a model only when the person changed the agent's own", () => {
    expect(modelSentOf(undefined, "sonnet")).toBeUndefined();
    expect(modelSentOf("sonnet", "sonnet")).toBeUndefined();
    expect(modelSentOf("opus", "sonnet")).toBe("opus");
    expect(modelSentOf(null, "sonnet")).toBeNull();
  });

  it("tests the text as written in « Ciblée », leaves it aside in « Libre »", () => {
    expect(recetteOf("targeted", "  lance les tests  ", undefined)).toEqual({ mode: "targeted", request: "lance les tests" });
    expect(recetteOf("free", "ignoré", "haiku")).toEqual({ mode: "free", model: "haiku" });
  });
});

describe("« Passer par la file de test » (sessions-live FR-248)", () => {
  const form = { ...EMPTY_FORM, request: "Trier la liste" };

  it("is offered with « Nouveau worktree » on, in a project whose « File de test » is on", () => {
    expect(offersTestQueue(form, true)).toBe(true);
    expect(offersTestQueue({ ...form, newWorktree: false }, true)).toBe(false);
    expect(offersTestQueue({ ...form, card: "question" }, true)).toBe(false);
    expect(offersTestQueue(form, false)).toBe(false);
  });

  it("starts as the project's setting, on, and is never remembered", () => {
    expect(EMPTY_FORM.isTested).toBe(true);
    expect(parsePrefs({ isTested: false })).not.toHaveProperty("isTested");
  });
});

describe("launchFailureText", () => {
  it("names the branch under test that holds the checkout (`session` BR-113)", () => {
    expect(launchFailureText("checkout_under_test", "worktree-menus")).toBe("Le checkout teste worktree-menus : lance dans un nouveau worktree, ou attends la fin du test.");
  });

  it("says the monitor's listening is off in the page's words alone, not the API's", () => {
    expect(launchFailureText("bug_monitor_not_listening", "Turn on listening")).toBe("Active « Moniteur de bugs : écoute des sessions » dans Réglages");
  });

  it("says a folder Claude Code does not trust in the page's words alone (`project` BR-65)", () => {
    expect(launchFailureText("folder_not_trusted", "Claude Code does not trust C:/p")).toBe("Claude Code ne fait pas confiance à ce dossier : rien n’a été lancé.");
  });

  it("keeps Claude Code's words after the reason", () => {
    expect(launchFailureText("claude_not_found", "spawn claude ENOENT")).toMatch(/ spawn claude ENOENT$/);
  });

  it.each([
    ["not_resumable", "Cette session ne peut pas écrire sa passation maintenant : rien n’a été archivé."],
    ["handover_no_room", "Le premier message de la session est trop long pour y ajouter sa passation : rien n’a été archivé."],
    ["handover_missing", "La session a fini son tour sans écrire sa passation : rien n’a été archivé ni lancé."],
    ["handover_timeout", "La session n’a pas écrit sa passation en 5 minutes : rien n’a été archivé ni lancé."],
  ])("says a refused continuation (%s) in the page's words alone (sessions-live FR-184)", (code, text) => {
    expect(launchFailureText(code, "API detail")).toBe(text);
  });
});
