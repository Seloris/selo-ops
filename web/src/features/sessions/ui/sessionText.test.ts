import { describe, expect, it } from "vitest";
import { isPinned, type Session } from "../data/sessionView.ts";
import { ActionFailure } from "../data/actionFailure.ts";
import {
  actionErrorText,
  ageDisplay,
  archiveConfirmOf,
  bulkArchiveConfirmOf,
  mergeArchiveToastOf,
  awaitedOf,
  blockerHint,
  blockerLabel,
  blockerTone,
  calmText,
  changedText,
  closeText,
  createdText,
  endingText,
  desktopLinkOf,
  modelText,
  quotaWaitText,
  pluginLinesOf,
  pluginMarkOf,
  pluginMarksOf,
  pluginMarkText,
  pluginsText,
  requestLineOf,
  fullTitleOf,
  requestText,
  rowContext,
  laneColor,
  nextCommand, nextCommands,
  openLinkOf,
  originLabel,
  stateLabel,
  guidedChipOf,
  stopConfirmOf,
  workLabel,
  sessionPillOf,
  shownBlockers,
  toneOf,
} from "./sessionText.ts";

const NOW = Date.parse("2026-10-22T12:00:00.000Z");
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

function buildSession(overrides: Partial<Session> = {}): Session {
  return {
    id: "s1",
    review: null,
    guidedReview: null,
    guidedLaunch: null,
    launchedReview: null,
    projectId: "p",
    branch: null,
    folder: "~/code/p",
    slot: null,
    worktreeState: null,
    flow: "free",
    skill: null,
    mode: null,
    isIterating: false,
    request: "Fix the build",
    title: "Fix the build",
    isRequestCut: false,
    isRequestImage: false,
    blueprint: null,
    step: null,
    substep: null,
    state: "working",
    isClosed: false,
    isArchived: false,
    archivedAt: null,
    canArchive: false,
    note: null,
    name: null,
    parentId: null,
    isOrchestrator: false,
    isBugMonitor: false,
    isDevAgent: false,
    isResearch: false,
    isRecette: false,
    researchFollows: null,
    researchFollowedBy: null,
    pendingProposals: 0,
    researchQuestion: null,
    attention: null,
    isLanding: false,
    landingOf: null,
    landedBy: null,
    landingEntry: null,
    landingVersion: null,
    landingWorks: [],
    landingRelease: null,
    hasEnded: false,
    question: null,
    permissionTool: null,
    waits: [],
    pendingCommit: null,
    error: null,
    recap: null,
    commits: [],
    nextAction: null,
    nextSteps: [],
    nextLaunches: [],
    model: null,
    effort: null,
    permissionMode: null,
    blockers: [],
    usage: null,
    contextTokens: null,
    workedMs: null,
    workingSince: null,
    autoCompactWindow: null,
    quotaWait: null,
    instanceWait: null,
    touchedFiles: [],
    desktopLink: null,
    origin: null,
    remoteControlLink: null,
    isStopped: false,
    canStop: false,
    isInBackground: false,
    runId: "run-1",
    canReply: false,
    replyBlock: "working",
    isOutsideSelo: false,
    writtenBy: null,
    plugins: null,
    createdAt: ago(60),
    settledAt: null,
    updatedAt: ago(1),
    ...overrides,
  };
}

describe("createdText", () => {
  it("gives the day and time of a session created this year", () => {
    // Arrange
    const created = new Date(2026, 9, 22, 7, 5).toISOString();

    // Act
    const text = createdText(created, NOW);

    // Assert
    expect(text).toBe("créée le 22 oct. à 07:05");
  });

  it("adds the year of a session created an earlier year", () => {
    // Arrange
    const created = new Date(2025, 11, 3, 17, 41).toISOString();

    // Act
    const text = createdText(created, NOW);

    // Assert
    expect(text).toBe("créée le 3 déc. 2025 à 17:41");
  });
});

describe("ageDisplay", () => {
  it("shows the plain age of a fresh open session", () => {
    // Act
    const age = ageDisplay(buildSession({ updatedAt: ago(5) }), NOW);

    // Assert
    expect(age).toEqual({ text: "5 min", isTag: false });
  });

  it("prefixes the age of a finished session with « il y a »", () => {
    // Act
    const age = ageDisplay(buildSession({ state: "job-done", updatedAt: ago(25) }), NOW);

    // Assert
    expect(age).toEqual({ text: "il y a 25 min", isTag: false });
  });

  it("prefers « Archivée » over « Fermée », counted from the archive", () => {
    // Arrange
    const session = buildSession({ isClosed: true, isArchived: true, archivedAt: ago(10), updatedAt: ago(90) });

    // Act
    const age = ageDisplay(session, NOW);

    // Assert
    expect(age).toEqual({ text: "Archivée · 10 min", isTag: true });
  });

  it("shows « Fermée » with the age of a closed session", () => {
    // Act
    const age = ageDisplay(buildSession({ isClosed: true, updatedAt: ago(90) }), NOW);

    // Assert
    expect(age.text).toBe("Fermée · 1 h 30");
  });
});

describe("a guided review's words (`session` BR-97, sessions-live FR-228)", () => {
  type Review = NonNullable<Session["guidedReview"]>;
  const file = (path: string, state: Review["files"][number]["state"]): Review["files"][number] => ({ path, from: null, component: "api", isTest: false, kind: "new", line: "", answer: null, state, isEdited: false, comment: null });
  const review = (over: Partial<Review> = {}): Review => ({
    isWaiting: true,
    isResuming: false,
    lane: "fastlane",
    base: null,
    isLaunched: false,
    checks: { tests: null, browser: null },
    files: [file("a.ts", "validated"), file("b.ts", "to-read"), file("c.ts", "changed"), file("d.ts", "commented")],
    at: ago(1),
    ...over,
  });

  it("reads « Code à relire » and the files left to read", () => {
    const s = buildSession({ state: "turn-ended", guidedReview: review() });
    expect(stateLabel(s)).toBe("Code à relire");
    expect(awaitedOf(s)).toMatchObject({ label: "Code à relire", text: "2 fichiers à relire" });
  });

  it("awaits the review's end once every file is read", () => {
    const s = buildSession({ state: "turn-ended", guidedReview: review({ files: [file("a.ts", "validated")] }) });
    expect(awaitedOf(s)?.text).toBe("Relecture à envoyer ou à terminer");
  });

  it("carries « Relecture · v/N », and « reprend tes retours » while the session works on them", () => {
    expect(guidedChipOf(buildSession({ state: "turn-ended", guidedReview: review() }))).toEqual({ label: "Relecture · 1/4", detail: null });
    expect(guidedChipOf(buildSession({ state: "working", guidedReview: review({ isWaiting: false, isResuming: true }) }))).toEqual({ label: "Relecture · 1/4", detail: "reprend tes retours" });
  });

  it("says « Relecture en préparation » while a launched one's list is rebuilt, nothing once it failed (FR-246)", () => {
    const launched = (state: "preparing" | "failed") => buildSession({ state: "job-done", launchedReview: { state, failure: null, detail: null, fileCount: 3, isMerged: false, followUpId: null, at: "2026-12-22T10:00:00.000Z" } });
    expect(guidedChipOf(launched("preparing"))).toEqual({ label: "Relecture en préparation", detail: null });
    expect(guidedChipOf(launched("failed"))).toBeNull();
  });

  it("is no chip for a session without a guided review, one of the former step-by-step included", () => {
    const s = buildSession({ state: "turn-ended", request: "/selo-flow:fastlane x --step-by-step" });
    expect([guidedChipOf(s), stateLabel(s)]).toEqual([null, "Tour terminé"]);
  });
});

describe("awaitedOf", () => {
  it("shows a selo session's question the export missed as an answer awaited in the session", () => {
    // Act
    const awaited = awaitedOf(buildSession({ state: "awaiting-answer", question: null }));

    // Assert
    expect(awaited).toMatchObject({ kind: "question", text: "Claude attend ta réponse dans la session" });
  });

  it("gives the question of a session awaiting an answer", () => {
    // Act
    const awaited = awaitedOf(buildSession({ state: "awaiting-answer", question: "A or B?" }));

    // Assert
    expect(awaited).toMatchObject({ kind: "question", text: "A or B?", isCode: false });
  });

  it("gives the commit's subject, and its body in the full text", () => {
    // Act
    const awaited = awaitedOf(buildSession({ state: "awaiting-commit", pendingCommit: { subject: "fix(a): b", body: "Spec: none" } }));

    // Assert
    expect(awaited).toMatchObject({ kind: "commit", text: "fix(a): b", full: "fix(a): b\n\nSpec: none", isCode: true });
  });

  it("gives the tool to allow of a session awaiting a permission", () => {
    // Act
    const awaited = awaitedOf(buildSession({ state: "awaiting-permission", permissionTool: "npm run build && npm test" }));

    // Assert
    expect(awaited).toMatchObject({ kind: "permission", label: "Permission demandée", text: "Autoriser : npm run build && npm test", full: "Autoriser : npm run build && npm test", isCode: true });
  });

  it("says Claude awaits a permission when the transcript names no tool", () => {
    // Act
    const awaited = awaitedOf(buildSession({ state: "awaiting-permission", permissionTool: null }));

    // Assert
    expect(awaited).toMatchObject({ kind: "permission", text: "Claude attend ta permission dans la session", isCode: false });
  });

  it("says in French that the usage limit stopped it, a resume cancelled or never planned (FR-254)", () => {
    // Arrange
    const s = buildSession({ state: "stopped", error: "rate_limit" });

    // Act / Assert
    expect(awaitedOf(s)).toMatchObject({ kind: "error", text: "Limite d’utilisation atteinte", full: "Limite d’utilisation atteinte", isCode: false });
    expect(rowContext(s)).toMatchObject({ kind: "awaited", awaited: { text: "Limite d’utilisation atteinte" } });
  });

  it("says « Interrompue » for a stopped session with no error", () => {
    // Act
    const awaited = awaitedOf(buildSession({ state: "stopped", error: null }));

    // Assert
    expect(awaited).toMatchObject({ kind: "error", text: "Interrompue, sans message d’erreur", isCode: false });
  });

  it("says « Arrêtée depuis Selo Ops » for a session Selo Ops stopped, unless the export holds an error (sessions-live FR-15)", () => {
    // Act
    const stopped = awaitedOf(buildSession({ state: "stopped", error: null, isStopped: true }));
    const failed = awaitedOf(buildSession({ state: "stopped", error: "npm test failed", isStopped: true }));

    // Assert
    expect(stopped).toMatchObject({ kind: "error", text: "Arrêtée depuis Selo Ops", isCode: false });
    expect(failed).toMatchObject({ kind: "error", text: "npm test failed", isCode: true });
  });

  it("gives nothing for a session that waits on nobody", () => {
    // Act, Assert
    expect(awaitedOf(buildSession({ state: "turn-ended" }))).toBeNull();
    expect(calmText(buildSession({ state: "working", step: "stage:2", substep: "tests" }))).toBe("Rien : Claude travaille (Étape 2 · tests).");
  });
});

describe("a session waiting for the quota's reset (FR-254)", () => {
  const waiting = (resetsAt: string | null) => buildSession({ state: "working", error: "rate_limit", step: "stage:2", quotaWait: { resetsAt } });
  // Local times, as the person reads them.
  const now = new Date(2026, 11, 23, 10, 0).getTime();
  const later = (day: number, hour: number) => new Date(2026, 11, day, hour, 30).toISOString();

  it.each([
    [later(23, 14), "Quota atteint · reprise vers 14:30"],
    [later(26, 8), "Quota atteint · reprise vers 26 déc. 08:30"],
    [null, "Quota atteint · reprise à la réinitialisation"],
  ])("says when it goes on, the day too when it is not today (%s)", (resetsAt, text) => {
    expect(quotaWaitText(waiting(resetsAt), now)).toBe(text);
  });

  it("reads so on its row and in its detail, its state « Quota atteint », calm", () => {
    // Arrange
    const s = waiting(null);

    // Act / Assert
    expect(stateLabel(s)).toBe("Quota atteint");
    expect(rowContext(s)).toEqual({ kind: "step", text: "Quota atteint · reprise à la réinitialisation" });
    expect(calmText(s)).toBe("Quota atteint · reprise à la réinitialisation");
    expect(toneOf(s)).toBe("idle");
  });

  it("changes nothing for a session that waits for none", () => {
    expect(quotaWaitText(buildSession({ state: "working" }), now)).toBeNull();
  });
});

describe("a session waiting for the app's instance (FR-256, `session` BR-118)", () => {
  const held = { kind: "session" as const, sessionId: "tester", branch: null, ticketId: null, since: null };
  const waiting = (isForPerson: boolean, rest: Partial<Session> = {}) =>
    buildSession({ state: isForPerson ? "awaiting-answer" : "working", step: "stage:2", question: "old question", instanceWait: { rank: isForPerson ? 1 : 2, since: "2026-12-24T10:00:00.000Z", isForPerson, holder: isForPerson ? { ...held, kind: "app", sessionId: null, branch: "main" } : held }, ...rest });
  const titleOf = () => "Page des menus";

  it("asks the person when they alone can free it", () => {
    const s = waiting(true);
    expect(stateLabel(s)).toBe("En attente de l’instance");
    expect(toneOf(s)).toBe("warn");
    expect(awaitedOf(s, titleOf)).toMatchObject({ kind: "instance", text: "l’app de main" });
    expect(rowContext(s, titleOf)).toMatchObject({ kind: "awaited", awaited: { kind: "instance" } });
  });

  it("stays calm behind a browser test, its place said", () => {
    const s = waiting(false);
    const text = "test navigateur de Page des menus · 2e dans la file";
    expect(stateLabel(s)).toBe("En attente de l’instance");
    expect(toneOf(s)).toBe("idle");
    expect(awaitedOf(s, titleOf)).toBeNull();
    expect(rowContext(s, titleOf)).toEqual({ kind: "step", text });
    expect(calmText(s, titleOf)).toBe(text);
  });
});

describe("toneOf", () => {
  it.each([
    [{ state: "awaiting-answer" }, "warn"],
    [{ state: "awaiting-permission" }, "warn"],
    [{ state: "awaiting-permission", isClosed: true }, "off"],
    [{ state: "awaiting-commit" }, "warn"],
    [{ state: "stopped" }, "danger"],
    [{ state: "stopped", isClosed: true }, "off"],
    [{ state: "working" }, "pulse"],
    [{ state: "turn-ended" }, "turn"],
    [{ state: "turn-ended", isClosed: true }, "off"],
    [{ state: "job-done" }, "done"],
    [{ state: "job-done", isClosed: true }, "off"],
    [{ state: "job-done", isArchived: true }, "off"],
    [{ state: "working", isArchived: true }, "off"],
    [{ state: "stopped", isStopped: true, isDevAgent: true }, "idle"],
    [{ state: "turn-ended", isBugMonitor: true }, "idle"],
    [{ state: "stopped", isStopped: true, isClosed: true, isResearch: true, pendingProposals: 1, attention: { kind: "proposals", isRead: false } }, "warn"],
  ] as const)("colours %o as %s", (overrides, tone) => {
    // Act, Assert
    expect(toneOf(buildSession(overrides))).toBe(tone);
  });
});

describe("sessionPillOf (sessions-live FR-161)", () => {
  it("gives the title, and the state's word and tone as the list reads them", () => {
    expect(sessionPillOf(buildSession({ title: "Fix", state: "working" }))).toEqual({ id: "s1", title: "Fix", state: { text: "En cours", tone: "pulse" } });
    expect(sessionPillOf(buildSession({ state: "awaiting-answer" })).state).toEqual({ text: "Attend ta réponse", tone: "warn" });
    expect(sessionPillOf(buildSession({ state: "stopped" })).state).toEqual({ text: "Arrêtée", tone: "danger" });
    expect(sessionPillOf(buildSession({ state: "job-done", isArchived: true })).state).toEqual({ text: "Terminé", tone: "off" });
  });
});

describe("rowContext", () => {
  it("gives what is awaited first, in a session to handle", () => {
    // Act
    const context = rowContext(buildSession({ state: "awaiting-answer", question: "A or B?", nextAction: "/selo-flow:build x" }));

    // Assert
    expect(context).toMatchObject({ kind: "awaited", awaited: { kind: "question", text: "A or B?" } });
  });

  it("gives the step of a working session", () => {
    // Act, Assert
    expect(rowContext(buildSession({ state: "working", step: "stage:2", substep: "tests du web" }))).toEqual({ kind: "step", text: "Étape 2 · tests du web" });
  });

  it("gives the next action when nothing is awaited and no step runs", () => {
    // Act, Assert
    expect(rowContext(buildSession({ state: "job-done", nextAction: "/selo-flow:review" }))).toEqual({ kind: "next", command: "/selo-flow:review" });
    expect(rowContext(buildSession({ state: "working", nextAction: "/selo-flow:review" }))).toEqual({ kind: "next", command: "/selo-flow:review" });
  });

  it("gives nothing for an archived session's next action, a closed session's awaited item or a calm session", () => {
    // Act, Assert
    expect(rowContext(buildSession({ state: "job-done", nextAction: "/selo-flow:review", isArchived: true }))).toEqual({ kind: "none" });
    expect(rowContext(buildSession({ state: "awaiting-answer", question: "A?", isClosed: true }))).toEqual({ kind: "none" });
    expect(rowContext(buildSession({ state: "turn-ended" }))).toEqual({ kind: "none" });
  });
});

describe("requestText", () => {
  it("marks a request cut by the export, and names an empty one", () => {
    // Act, Assert
    expect(requestText(buildSession({ request: "Refais le header", isRequestCut: true }))).toBe("Refais le header…");
    expect(requestText(buildSession({ request: "" }))).toBe("Demande non lisible dans l’export");
    expect(requestText(buildSession({ request: "", isRequestImage: true }))).toBe("Image seule, sans texte");
  });

  it("hides the references of attached files, a cut one included (sessions-live FR-24, `session` BR-55)", () => {
    // Act, Assert
    expect(requestText(buildSession({ request: "Vois l'écran\n\n[attached: C:\\d\\a.png] [attached: C:\\d\\b.pdf]" }))).toBe("Vois l'écran");
    expect(requestText(buildSession({ request: "/selo-flow:pilot Vois [attached: C:\\d\\a.png] — fastlane" }))).toBe("/selo-flow:pilot Vois — fastlane");
    expect(requestText(buildSession({ request: "Vois [attached: C:\\d\\a", isRequestCut: true }))).toBe("Vois…");
  });
});

describe("requestText of a landing (`session` BR-53)", () => {
  it("keeps the command, its « Merge {worktree} » title coming from the API (`session` BR-75)", () => {
    // Act, Assert
    expect(requestText(buildSession({ isLanding: true, request: "Land stats", title: "Merge stats" }))).toBe("Land stats");
  });
});

describe("requestLineOf (sessions-live FR-86)", () => {
  it("hides the request when it reads as the title", () => {
    // Act, Assert
    expect(requestLineOf(buildSession({ request: "Corrige le tri", title: "Corrige le tri" }))).toBeNull();
  });

  it("gives the request when it differs from the title", () => {
    // Act, Assert
    expect(requestLineOf(buildSession({ request: "/selo-flow:fastlane Corrige le tri --questions none", title: "Corrige le tri" }))).toBe("/selo-flow:fastlane Corrige le tri --questions none");
  });
});

describe("fullTitleOf (sessions-live FR-86, `session` BR-75)", () => {
  it("gives the name whole when the title cut it", () => {
    // Arrange
    const name = "Refonte complète du header et de la navigation principale du site web";

    // Act, Assert
    expect(fullTitleOf(buildSession({ name, title: "Refonte complète du header et de la navigation principale…" }))).toBe(name);
  });

  it("gives the request whole when the title cut it and the session has no name", () => {
    // Arrange
    const request = "Une demande assez longue pour être coupée au mot près, avec sa suite";

    // Act, Assert
    expect(fullTitleOf(buildSession({ name: null, request, title: "Une demande assez longue pour être coupée au mot près…" }))).toBe(request);
  });

  it("gives nothing for a title not cut", () => {
    // Act, Assert
    expect(fullTitleOf(buildSession({ name: "Refonte du filtre", title: "#12 Refonte du filtre" }))).toBeNull();
  });
});

describe("desktopLinkOf", () => {
  const link = "claude://claude.ai/epitaxy/local_62342b42-d46b-4dbb-84d3-5d68c3e1f7e9";

  it("gives the desktop app's link of a desktop-app session", () => {
    expect(desktopLinkOf(buildSession({ desktopLink: link }))).toBe(link);
  });

  it.each([
    ["no link", null],
    ["a javascript: URL", "javascript:alert(1)"],
    ["another host", "claude://evil.example/epitaxy/local_62342b42-d46b-4dbb-84d3-5d68c3e1f7e9"],
    ["a trailing path", `${link}/../x`],
  ])("gives null for %s", (_case, desktopLink) => {
    expect(desktopLinkOf(buildSession({ desktopLink }))).toBeNull();
  });
});

describe("openLinkOf (sessions-live FR-20)", () => {
  const desktopLink = "claude://claude.ai/epitaxy/local_62342b42-d46b-4dbb-84d3-5d68c3e1f7e9";
  const remoteControlLink = "claude://claude.ai/code/session_01XTz987cY1i7tcjHwQ7HizK";

  it("opens an App session through its own link, whatever its Remote Control link", () => {
    expect(openLinkOf(buildSession({ desktopLink, remoteControlLink }))).toBe(desktopLink);
  });

  it("opens a session whose Remote Control id is known through Remote Control", () => {
    expect(openLinkOf(buildSession({ remoteControlLink }))).toBe(remoteControlLink);
  });

  it.each([
    ["no link", null],
    ["a javascript: URL", "javascript:alert(1)"],
    ["another host", "claude://evil.example/code/session_01XTz987cY1i7tcjHwQ7HizK"],
    ["a trailing path", `${remoteControlLink}/../x`],
  ])("gives null, so the resume command is copied, for %s", (_case, link) => {
    expect(openLinkOf(buildSession({ remoteControlLink: link }))).toBeNull();
  });
});

describe("originLabel (sessions-live FR-63)", () => {
  it.each([
    ["cli", "CLI"],
    ["app", "App"],
    [null, null],
  ] as const)("reads %s as %s", (origin, label) => {
    expect(originLabel(buildSession({ origin }))).toBe(label);
  });
});

describe("actionErrorText (sessions-live FR-64, FR-65)", () => {
  it("says why a stop failed in the page's words, Claude Code's own as the detail", () => {
    expect(actionErrorText("stop_failed", "No background session 8a34d51d")).toBe("Claude Code n’a pas pu arrêter la session : No background session 8a34d51d");
    expect(actionErrorText("stop_timeout", "")).toBe("Claude Code n’a pas répondu en 30 s : la session n’est peut-être pas arrêtée.");
    expect(actionErrorText("claude_not_found", "spawn claude ENOENT")).toBe("Claude Code introuvable : spawn claude ENOENT");
    expect(actionErrorText("folder_not_trusted", "Claude Code does not trust C:/p")).toBe("Claude Code ne fait pas confiance à ce dossier : rien n’a été lancé.");
    expect(actionErrorText("no_job_id", "The session's job id is unknown")).toBe("L’identifiant du job de la session est inconnu : Selo Ops ne peut pas l’arrêter.");
  });

  it("keeps the problem's detail for any other code, and a fallback with none", () => {
    expect(actionErrorText("not_found", "Session x does not exist")).toBe("Session x does not exist");
    expect(actionErrorText(null, "")).toBe("L’API ne répond pas.");
  });

  it("says why a launched guided review refuses the archive (`project` BR-55)", () => {
    expect(actionErrorText("guided_edited", "API detail")).toContain("« Finir sans moi »");
    expect(actionErrorText("guided_sending", "API detail")).toContain("en cours d’envoi");
  });
});

describe("stopConfirmOf (sessions-live FR-64)", () => {
  it.each([["working"], ["awaiting-answer"], ["awaiting-commit"]] as const)("asks first on a CLI session in state %s, naming it", (state) => {
    // Act
    const confirm = stopConfirmOf(buildSession({ origin: "cli", state }));

    // Assert
    expect(confirm).toMatchObject({ title: "Arrêter la session ?", confirmLabel: "Arrêter" });
    expect(confirm?.message).toContain(`« ${stateLabelOf(state)} »`);
  });

  it.each([["turn-ended"], ["job-done"]] as const)("stops a CLI session in state %s without a question", (state) => {
    expect(stopConfirmOf(buildSession({ origin: "cli", state }))).toBeNull();
  });
});

const stateLabelOf = (state: Session["state"]) =>
  ({ "awaiting-answer": "Attend ta réponse", "awaiting-permission": "Attend ta permission", "awaiting-commit": "Commit à valider", "start-blocked": "Bloquée au démarrage", stopped: "Arrêtée", working: "En cours", starting: "Démarrage…", "turn-ended": "Tour terminé", "job-done": "Job done" })[state];

describe("archiveConfirmOf (sessions-live FR-22, FR-65)", () => {
  it("archives a finished session with no note nor flag at once", () => {
    expect(archiveConfirmOf(buildSession({ state: "job-done" }), false)).toBeNull();
  });

  it("stops and archives a finished CLI session at once", () => {
    expect(archiveConfirmOf(buildSession({ origin: "cli", canStop: true, state: "turn-ended" }), false)).toBeNull();
  });

  it("asks « Archiver cette session ? » on a session that works, naming its state", () => {
    // Act
    const confirm = archiveConfirmOf(buildSession({ state: "working" }), false);

    // Assert
    expect(confirm).toEqual({
      title: "Archiver cette session ?",
      confirmLabel: "Archiver quand même",
      message: "Elle n’est pas terminée (« En cours »). Elle quittera la liste ; tu pourras la désarchiver.",
    });
  });

  it("asks « Arrêter et archiver ? » on a CLI session that works, saying it is stopped first", () => {
    // Act
    const confirm = archiveConfirmOf(buildSession({ origin: "cli", canStop: true, state: "working" }), false);

    // Assert
    expect(confirm).toEqual({
      title: "Arrêter et archiver ?",
      confirmLabel: "Arrêter et archiver",
      message: "Elle sera d’abord arrêtée dans Claude Code. Elle n’est pas terminée (« En cours »). Elle quittera la liste ; tu pourras la désarchiver.",
    });
  });

  it("asks « Arrêter et archiver ? » on a finished CLI session that holds a note or is pinned", () => {
    // Act
    const noted = archiveConfirmOf(buildSession({ origin: "cli", canStop: true, state: "job-done", note: "À relire" }), false);
    const flagged = archiveConfirmOf(buildSession({ origin: "cli", canStop: true, state: "job-done" }), true);

    // Assert
    expect(noted).toMatchObject({ title: "Arrêter et archiver ?", message: "Elle sera d’abord arrêtée dans Claude Code. Elle porte une note. Elle quittera la liste ; tu pourras la désarchiver." });
    expect(flagged).toMatchObject({ title: "Arrêter et archiver ?", message: "Elle sera d’abord arrêtée dans Claude Code. Elle est épinglée. Elle quittera la liste ; tu pourras la désarchiver." });
  });

  it("asks « Archiver cette session ? » on a CLI session already stopped, or whose job id is unknown: nothing to stop", () => {
    // Act
    const confirm = archiveConfirmOf(buildSession({ origin: "cli", state: "stopped", isStopped: true, canStop: false }), false);

    // Assert
    expect(confirm).toMatchObject({ title: "Archiver cette session ?", confirmLabel: "Archiver quand même" });
  });
});

describe("bulkArchiveConfirmOf (sessions-live FR-79)", () => {
  const notFlagged = () => false;

  it("archives at once when no session of the selection would ask on its own", () => {
    // Arrange
    const sessions = [buildSession({ id: "a", state: "job-done" }), buildSession({ id: "b", origin: "cli", canStop: true, state: "turn-ended" })];

    // Act / Assert
    expect(bulkArchiveConfirmOf(sessions, notFlagged)).toBeNull();
  });

  it("asks the single session's own confirmation for a selection of one", () => {
    // Arrange
    const session = buildSession({ state: "working" });

    // Act / Assert
    expect(bulkArchiveConfirmOf([session], notFlagged)).toEqual(archiveConfirmOf(session, false));
  });

  it("sums what each session's confirmation would say, naming the states once each", () => {
    // Arrange
    const sessions = [
      buildSession({ id: "a", state: "working" }),
      buildSession({ id: "b", state: "working", note: "À relire" }),
      buildSession({ id: "c", state: "awaiting-answer" }),
      buildSession({ id: "d", state: "job-done" }),
    ];

    // Act
    const confirm = bulkArchiveConfirmOf(sessions, (s) => s.id === "d");

    // Assert
    expect(confirm).toEqual({
      title: "Archiver ces 4 sessions ?",
      confirmLabel: "Archiver quand même",
      message: "1 est épinglée. 3 ne sont pas terminées (« En cours », « Attend ta réponse »). 1 porte une note. Elles quitteront la liste ; tu pourras les désarchiver.",
    });
  });

  it("counts the bug monitor as pinned with no stored pin, alone or in a selection", () => {
    // Arrange
    const monitor = buildSession({ id: "m", state: "turn-ended", isBugMonitor: true });
    const other = buildSession({ id: "o", state: "working" });
    const pinned = (s: Session) => isPinned(s, new Set());

    // Act
    const alone = bulkArchiveConfirmOf([monitor], pinned);
    const both = bulkArchiveConfirmOf([monitor, other], pinned);

    // Assert
    expect(alone?.message).toContain("Elle est épinglée.");
    expect(both?.message).toContain("1 est épinglée.");
  });

  it("says « Arrêter et archiver » and counts every CLI session to stop, a finished one included", () => {
    // Arrange
    const sessions = [buildSession({ id: "a", origin: "cli", canStop: true, state: "working" }), buildSession({ id: "b", origin: "cli", canStop: true, state: "job-done" })];

    // Act
    const confirm = bulkArchiveConfirmOf(sessions, notFlagged);

    // Assert
    expect(confirm).toEqual({
      title: "Arrêter et archiver ces 2 sessions ?",
      confirmLabel: "Arrêter et archiver",
      message: "2 seront d’abord arrêtées dans Claude Code. 1 n’est pas terminée (« En cours »). Elles quitteront la liste ; tu pourras les désarchiver.",
    });
  });
});

describe("blockers", () => {
  it.each([
    ["not-done", "idle"],
    ["pending-commit", "warn"],
    ["question", "warn"],
    ["dirty-files", "idle"],
    ["background-tasks", "pulse"],
    ["subagents", "pulse"],
  ] as const)("gives %s a label, a hint and the %s tone", (blocker, tone) => {
    expect(blockerLabel(blocker)).toBeTruthy();
    expect(blockerHint(blocker)).toBeTruthy();
    expect(blockerTone(blocker)).toBe(tone);
  });

  it("drops the unfinished work and uncommitted files a pending commit implies, keeping the export's order", () => {
    const s = buildSession({ blockers: ["not-done", "pending-commit", "dirty-files", "subagents"] });
    expect(shownBlockers(s)).toEqual(["pending-commit", "subagents"]);
    expect(closeText(s)).toBe("Pas encore — Commit en attente · Sous-agents actifs");
  });

  it("keeps every blocker when no commit is pending", () => {
    expect(shownBlockers(buildSession({ blockers: ["not-done", "dirty-files"] }))).toEqual(["not-done", "dirty-files"]);
  });
});

describe("sessions outside selo", () => {
  const outside = (overrides: Partial<Session> = {}) => buildSession({ isOutsideSelo: true, ...overrides });

  it("names their type of work « hors selo », neutral, and keeps the others' labels", () => {
    expect(workLabel(outside())).toBe("hors selo");
    expect(workLabel(buildSession({ flow: "free" }))).toBe("libre");
    expect(workLabel(buildSession({ flow: "blueprint", skill: "build" }))).toBe("blueprint › build");
  });

  it("says whether they can be closed is unknown, whatever their blockers", () => {
    expect(closeText(outside())).toBe("Inconnu hors selo");
    expect(closeText(buildSession({ blockers: [] }))).toBe("Oui, rien ne bloque");
  });

  it("reads their unknown effort as « — »", () => {
    expect(modelText(outside({ model: "claude-opus-5-5" }))).toBe("claude-opus-5-5 · — tokens · effort —");
    expect(modelText(buildSession({ model: "claude-opus-5-5" }))).toBe("claude-opus-5-5 · — tokens");
  });

  it("puts the session's total tokens, the four kinds summed, next to the model", () => {
    const tokens = { input: 1000, cacheRead: 1_200_000, cacheWrite: 30_000, output: 4567 };
    const s = buildSession({ model: "claude-opus-5-5", effort: "high", usage: { calls: 3, tokens, byModel: [] } });
    expect(modelText(s)).toBe("claude-opus-5-5 · 1,2 M tokens · effort high");
  });

  it("shows a question whose text is unknown as an answer awaited in the session", () => {
    expect(awaitedOf(outside({ state: "awaiting-answer" }))?.text).toBe("Claude attend ta réponse dans la session");
  });
});

describe("changedText", () => {
  const project = (changedCount: number | null) => ({ id: "p", name: "p", branch: null, changedCount });

  it("counts the uncommitted files, or says there is nothing to commit", () => {
    expect(changedText(project(2))).toBe("2 fichiers non commités");
    expect(changedText(project(0))).toBe("rien à commiter");
  });

  it("hides an unknown count", () => {
    expect(changedText(project(null))).toBeNull();
  });
});

describe("pluginsText", () => {
  it("names each installed plugin with its version", () => {
    expect(
      pluginsText([
        { name: "selo-flow", versions: ["2.2.0"] },
        { name: "selo-feed", versions: ["2.2.1"] },
      ]),
    ).toBe("selo-flow 2.2.0 · selo-feed 2.2.1");
  });

  it("lists every version of a plugin installed at several", () => {
    expect(pluginsText([{ name: "selo-flow", versions: ["2.2.0", "2.1.0"] }])).toBe("selo-flow 2.2.0 / 2.1.0");
  });

  it("gives nothing when no plugin is known", () => {
    expect(pluginsText([])).toBeNull();
  });
});

describe("pluginMarkOf", () => {
  const developed = [
    { name: "selo-flow", developed: "3.23.0" },
    { name: "selo-feed", developed: "3.13.0" },
  ];

  it("marks a session using a plugin behind, every such plugin in the marketplace's order", () => {
    const mark = pluginMarkOf(buildSession({ plugins: { "selo-feed": "3.11.1", "selo-flow": "3.21.1" } }), developed);
    expect(mark).toEqual({
      kind: "behind",
      plugins: [
        { name: "selo-flow", version: "3.21.1", developed: "3.23.0", state: "behind" },
        { name: "selo-feed", version: "3.11.1", developed: "3.13.0", state: "behind" },
      ],
    });
  });

  it("marks a lower patch as behind", () => {
    expect(pluginMarkOf(buildSession({ plugins: { "selo-flow": "3.23.0", "selo-feed": "3.12.9" } }), developed)?.kind).toBe("behind");
  });

  it("leaves a session up to date or newer unmarked", () => {
    expect(pluginMarkOf(buildSession({ plugins: { "selo-flow": "3.23.0", "selo-feed": "3.13.0" } }), developed)).toBeNull();
    expect(pluginMarkOf(buildSession({ plugins: { "selo-flow": "3.24.0", "selo-feed": "3.13.0" } }), developed)).toBeNull();
  });

  it("marks an open selo session that recorded no version as unknown", () => {
    expect(pluginMarkOf(buildSession({ plugins: null }), developed)).toEqual({ kind: "unknown" });
    expect(pluginMarkOf(buildSession({ plugins: { "selo-flow": "dev", "selo-feed": "x" } }), developed)).toEqual({ kind: "unknown" });
  });

  it("leaves a session with one known plugin up to date and another unknown unmarked", () => {
    expect(pluginMarkOf(buildSession({ plugins: { "selo-feed": "3.13.0" } }), developed)).toBeNull();
  });

  it("marks a closed session behind, never a closed one unknown", () => {
    expect(pluginMarkOf(buildSession({ isClosed: true, plugins: { "selo-feed": "3.11.1" } }), developed)?.kind).toBe("behind");
    expect(pluginMarkOf(buildSession({ isClosed: true, plugins: null }), developed)).toBeNull();
  });

  it("never marks an archived session, one outside selo or a launch", () => {
    expect(pluginMarkOf(buildSession({ isArchived: true, plugins: { "selo-feed": "3.11.1" } }), developed)).toBeNull();
    expect(pluginMarkOf(buildSession({ isOutsideSelo: true }), developed)).toBeNull();
    expect(pluginMarkOf(buildSession({ flow: "launch" }), developed)).toBeNull();
  });

  it("marks nothing while no developed version is known", () => {
    expect(pluginMarkOf(buildSession({ plugins: { "selo-feed": "1.0.0" } }), [{ name: "selo-feed", developed: null }])).toBeNull();
    expect(pluginMarkOf(buildSession({ plugins: null }), [])).toBeNull();
  });

  it("keys the marks by session", () => {
    const marks = pluginMarksOf([buildSession({ id: "a", plugins: { "selo-feed": "3.11.1" } }), buildSession({ id: "b", plugins: { "selo-flow": "3.23.0", "selo-feed": "3.13.0" } })], developed);
    expect([...marks.keys()]).toEqual(["a"]);
  });
});

describe("pluginMarkText", () => {
  it("names the first plugin behind, each one with its developed version on hover", () => {
    const text = pluginMarkText({
      kind: "behind",
      plugins: [
        { name: "selo-flow", version: "3.21.1", developed: "3.23.0", state: "behind" },
        { name: "selo-feed", version: "3.11.1", developed: "3.13.0", state: "behind" },
      ],
    });
    expect(text.label).toBe("selo-flow 3.21.1");
    expect(text.hint).toBe("selo-flow 3.21.1 · en retard\nDéveloppée : 3.23.0.\nselo-feed 3.11.1 · en retard\nDéveloppée : 3.13.0. Relance la session pour charger la nouvelle version.");
  });

  it("says « version inconnue »", () => {
    expect(pluginMarkText({ kind: "unknown" }).label).toBe("version inconnue");
  });
});

describe("pluginLinesOf", () => {
  it("gives each plugin's version and state, unknown when the session recorded none", () => {
    expect(pluginLinesOf(buildSession({ plugins: { "selo-feed": "3.13.0" } }), [{ name: "selo-flow", developed: "3.23.0" }, { name: "selo-feed", developed: "3.13.0" }])).toEqual([
      { name: "selo-flow", version: null, developed: "3.23.0", state: "unknown" },
      { name: "selo-feed", version: "3.13.0", developed: "3.13.0", state: "upToDate" },
    ]);
  });
});

describe("workLabel", () => {
  it.each([
    ["pilot", "fastlane", "pilot › fastlane"],
    ["fastlane", "fastlane", "fastlane"],
    ["fastlane", null, "fastlane"],
    ["free", "review", "libre › review"],
    ["free", null, "libre"],
  ] as const)("reads flow %s and skill %s as « %s »", (flow, skill, label) => {
    expect(workLabel(buildSession({ flow, skill }))).toBe(label);
  });

  // `session` BR-22, BR-64: the API says whether the fastlane is still in its loop.
  it.each([
    [true, "fastlane › itération"],
    [false, "fastlane"],
  ] as const)("reads an iterate fastlane whose loop goes on: %s, as « %s »", (isIterating, label) => {
    expect(workLabel(buildSession({ flow: "fastlane", skill: "fastlane", mode: "iterate", substep: "code", isIterating }))).toBe(label);
  });

  it("reads an autonomous pilot as « pilot autonome », its skill after it", () => {
    expect(workLabel(buildSession({ flow: "pilot", skill: "build", mode: "autonomous" }))).toBe("pilot autonome › build");
    expect(workLabel(buildSession({ flow: "pilot", skill: "pilot", mode: "autonomous" }))).toBe("pilot autonome");
  });

  it("reads a fastlane with no mode as itself", () => {
    expect(workLabel(buildSession({ flow: "fastlane", skill: "fastlane", mode: null, substep: "code" }))).toBe("fastlane");
  });

  it("reads an orchestrator as « orchestrateur » whatever its flow, « hors selo » still first (`session` BR-22, BR-39)", () => {
    expect(workLabel(buildSession({ flow: "free", isOrchestrator: true }))).toBe("orchestrateur");
    expect(workLabel(buildSession({ flow: "launch", isOrchestrator: true }))).toBe("orchestrateur");
    expect(workLabel(buildSession({ flow: "free", skill: "review", isOrchestrator: true }))).toBe("orchestrateur › review");
    expect(workLabel(buildSession({ isOutsideSelo: true, isOrchestrator: true }))).toBe("hors selo");
  });

  it("reads the bug monitor's free run as « agent » (`session` BR-22, `bug-monitor` BR-01)", () => {
    expect(workLabel(buildSession({ flow: "free", isBugMonitor: true }))).toBe("agent");
    expect(workLabel(buildSession({ flow: "free", skill: "review", isBugMonitor: true }))).toBe("agent › review");
  });

  it("reads a project's dev agent as « agent » whatever its flow (`session` BR-22, `dev-agent` BR-01)", () => {
    expect(workLabel(buildSession({ flow: "free", isOrchestrator: true, isDevAgent: true }))).toBe("agent");
    expect(workLabel(buildSession({ flow: "launch", isOrchestrator: true, isDevAgent: true }))).toBe("agent");
    expect(workLabel(buildSession({ flow: "free", skill: "review", isOrchestrator: true, isDevAgent: true }))).toBe("agent › review");
  });
});

describe("laneColor", () => {
  it("takes the lane's token, none outside selo or for an unknown flow", () => {
    expect(laneColor(buildSession({ flow: "free" }))).toBe("var(--lane-free)");
    expect(laneColor(buildSession({ flow: "blueprint" }))).toBe("var(--lane-blueprint)");
    expect(laneColor(buildSession({ flow: "pilot" }))).toBe("var(--lane-pilot)");
    expect(laneColor(buildSession({ flow: "pilot", skill: "build", mode: "autonomous" }))).toBe("var(--lane-pilot)");
    expect(laneColor(buildSession({ flow: "autopilot" }))).toBeUndefined();
    expect(laneColor(buildSession({ flow: "other" }))).toBeUndefined();
    expect(laneColor(buildSession({ isOutsideSelo: true }))).toBeUndefined();
  });

  it("takes the pilot lane's token for an orchestrator, as the launch picker's tag (FR-29)", () => {
    expect(laneColor(buildSession({ flow: "free", isOrchestrator: true }))).toBe("var(--lane-pilot)");
    expect(laneColor(buildSession({ flow: "launch", isOrchestrator: true }))).toBe("var(--lane-pilot)");
  });

  it("takes the free lane's token for a project's dev agent, as the bug monitor's « agent » (FR-29)", () => {
    expect(laneColor(buildSession({ flow: "free", isOrchestrator: true, isDevAgent: true }))).toBe("var(--lane-free)");
  });

  it("takes the flow's token for a mockup and a fastlane's iterate loop", () => {
    expect(laneColor(buildSession({ flow: "free", skill: "mockup" }))).toBe("var(--lane-mockup)");
    expect(laneColor(buildSession({ flow: "fastlane", mode: "iterate", substep: "code", isIterating: true }))).toBe("var(--lane-iterate)");
    expect(laneColor(buildSession({ flow: "fastlane", mode: "iterate", substep: "review" }))).toBe("var(--lane-fastlane)");
  });
});

describe("nextCommands (sessions-live FR-48)", () => {
  const step = (summary: string, command: string) => ({ summary, command });

  it("lists the resume prompt first, then each next step with its summary", () => {
    const s = buildSession({ nextAction: "/selo-flow:build b.md", nextSteps: [step("Relire", "/selo-flow:review b.md"), step("Tester", "/selo-flow:try")] });
    expect(nextCommands(s)).toEqual([
      { summary: null, command: "/selo-flow:build b.md" },
      { summary: "Relire", command: "/selo-flow:review b.md" },
      { summary: "Tester", command: "/selo-flow:try" },
    ]);
  });

  it("shows a command once, with the summary a next step gives it", () => {
    const s = buildSession({ nextAction: "/selo-flow:build b.md", nextSteps: [step("Construire", "/selo-flow:build b.md"), step("Relire", "/selo-flow:review"), step("Encore", "/selo-flow:review")] });
    expect(nextCommands(s)).toEqual([
      { summary: "Construire", command: "/selo-flow:build b.md" },
      { summary: "Relire", command: "/selo-flow:review" },
    ]);
  });

  it("shows a next step on the resume prompt's blueprint once, in its place, as the next step", () => {
    const blueprint = ".planning/blueprints/2026-10-27-plugin-rename.md";
    const s = buildSession({
      nextAction: `/selo-flow:build ${blueprint}`,
      nextSteps: [step("Relire", "/selo-flow:review"), step("Construire", `/selo-flow:pilot ${blueprint}`)],
    });
    expect(nextCommands(s)).toEqual([
      { summary: "Construire", command: `/selo-flow:pilot ${blueprint}` },
      { summary: "Relire", command: "/selo-flow:review" },
    ]);
  });

  it("keeps two commands apart when only their skill matches", () => {
    const s = buildSession({ nextAction: "/selo-flow:build .planning/blueprints/a.md", nextSteps: [step("Autre", "/selo-flow:pilot .planning/blueprints/b.md")] });
    expect(nextCommands(s)).toEqual([
      { summary: null, command: "/selo-flow:build .planning/blueprints/a.md" },
      { summary: "Autre", command: "/selo-flow:pilot .planning/blueprints/b.md" },
    ]);
  });

  it("lets only the first next step on the blueprint take the place, its options aside, the resume prompt's copies dropped", () => {
    const build = "/selo-flow:build .planning/blueprints/a.md";
    const pilot = "/selo-flow:pilot .planning/blueprints/a.md --autonomous";
    const s = buildSession({
      nextAction: build,
      nextSteps: [step("Construire", build), step("Piloter", pilot), step("Encore", build), step("Ici", "/selo-flow:pilot .planning/blueprints/a.md")],
    });
    expect(nextCommands(s)).toEqual([
      { summary: "Piloter", command: pilot },
      { summary: "Ici", command: "/selo-flow:pilot .planning/blueprints/a.md" },
    ]);
  });

  it("replaces nothing when the resume prompt runs on no blueprint", () => {
    const s = buildSession({ nextAction: "/selo-flow:review", nextSteps: [step("Construire", "/selo-flow:build .planning/blueprints/a.md")] });
    expect(nextCommands(s)).toEqual([
      { summary: null, command: "/selo-flow:review" },
      { summary: "Construire", command: "/selo-flow:build .planning/blueprints/a.md" },
    ]);
  });

  it("gives the same « Action suivante » as the detail's first step", () => {
    const s = buildSession({ nextAction: "/selo-flow:build .planning/blueprints/a.md", nextSteps: [step("Piloter", "/selo-flow:pilot .planning/blueprints/a.md")] });
    expect(nextCommand(s)).toBe("/selo-flow:pilot .planning/blueprints/a.md");
    expect(nextCommand(buildSession({ isArchived: true, nextAction: "/selo-flow:review" }))).toBeNull();
  });

  it("gives nothing without a next action, nor for an archived session", () => {
    expect(nextCommands(buildSession())).toEqual([]);
    expect(nextCommands(buildSession({ isArchived: true, nextAction: "/selo-flow:review", nextSteps: [step("Relire", "/selo-flow:review")] }))).toEqual([]);
  });
});

describe("launched sessions not yet seen by the export (sessions-live FR-77)", () => {
  const launch = (overrides: Partial<Session> = {}) => buildSession({ flow: "launch", state: "starting", origin: "cli", canStop: true, isInBackground: true, ...overrides });

  it("reads « lancement » as type of work, in no lane colour", () => {
    // Act / Assert
    expect(workLabel(launch())).toBe("lancement");
    expect(laneColor(launch())).toBeUndefined();
  });

  it("pulses blue « Démarrage… » and shows amber « Bloquée au démarrage » (FR-10)", () => {
    // Act / Assert
    expect(toneOf(launch())).toBe("pulse");
    expect(toneOf(launch({ state: "start-blocked" }))).toBe("warn");
  });

  it("awaits nothing while it starts, then says what to do once blocked", () => {
    // Act
    const awaited = awaitedOf(launch({ state: "start-blocked" }));

    // Assert
    expect(awaitedOf(launch())).toBeNull();
    expect(calmText(launch())).toBe("Rien : Claude Code démarre la session.");
    expect(awaited).toMatchObject({ kind: "start", label: "Démarrage bloqué", text: "Réponds au PC ou arrête-la", isCode: false });
    expect(rowContext(launch({ state: "start-blocked" }))).toMatchObject({ kind: "awaited" });
  });

  it("reads « — » for its effort and an unknown closing, since only the export gives them (FR-30)", () => {
    // Act / Assert
    expect(modelText(launch())).toBe(modelText(buildSession({ isOutsideSelo: true })));
    expect(closeText(launch())).toBe("Inconnu avant le démarrage");
  });

  it("stops without confirmation, whatever its state", () => {
    // Act / Assert
    expect(stopConfirmOf(launch())).toBeNull();
    expect(stopConfirmOf(launch({ state: "start-blocked" }))).toBeNull();
  });
});

describe("a landing session (`session` BR-22, sessions-live FR-29)", () => {
  it("reads « merge » in cyan, « lancement » included", () => {
    expect(workLabel(buildSession({ isLanding: true, flow: "launch" }))).toBe("merge");
    expect(laneColor(buildSession({ isLanding: true, flow: "free" }))).toBe("var(--lane-landing)");
  });
});

describe("an agent's states (`dev-agent` BR-09, `bug-monitor` BR-13)", () => {
  it("labels a stopped agent « En pause », with nothing awaited, and an open one whose turn ended « En attente »", () => {
    // Arrange
    const paused = buildSession({ isDevAgent: true, state: "stopped", isStopped: true });
    const waiting = buildSession({ isBugMonitor: true, state: "turn-ended" });

    // Act / Assert
    expect(stateLabel(paused)).toBe("En pause");
    expect(awaitedOf(paused)).toBeNull();
    expect(rowContext(paused).kind).not.toBe("awaited");
    expect(stateLabel(waiting)).toBe("En attente");
    expect(stateLabel(buildSession({ state: "turn-ended" }))).toBe("Tour terminé");
    expect(stateLabel(buildSession({ state: "stopped", isStopped: true }))).toBe("Arrêtée");
  });
});

describe("mergeArchiveToastOf (sessions-live FR-144, workbench FR-51)", () => {
  it("counts the sessions archived", () => {
    expect(mergeArchiveToastOf({ done: ["a", "b"], failed: [] })).toEqual({ title: "2 sessions archivées", hint: "Elles quittent la liste ; tu les retrouves dans « Archivées », en bas de la page.", isFailed: false });
    expect(mergeArchiveToastOf({ done: ["a"], failed: [] })).toEqual({ title: "1 session archivée", hint: "Elle quitte la liste ; tu la retrouves dans « Archivées », en bas de la page.", isFailed: false });
  });

  it("counts the failures, the first one's reason as hint", () => {
    const toast = mergeArchiveToastOf({ done: ["a"], failed: [{ id: "b", error: new ActionFailure(null, "Disque plein") }, { id: "c", error: new Error("x") }] });
    expect(toast).toEqual({ title: "Archivées : 1 · en échec : 2", hint: "Disque plein", isFailed: true });
  });
});

// sessions-live FR-178: a sub-session's end, shown on its parent's card.
describe("endingText", () => {
  const done = buildSession({ state: "job-done", recap: "Tag ajouté\nDétails", commits: [{ sha: "a1b2c3d4e5f6", subject: "feat(home): tag" }], landingEntry: null });

  it("says « en file de test » while its work waits for its test (`project` BR-56)", () => {
    expect(endingText({ ...done, landingEntry: { worktree: "tags", status: "ready", isHeld: false, sha: "a1b2c3d", review: null, isReviewUnreadable: false, isInGuidedReview: false, isAwaitingTest: true, untestedMigrations: [] } })).toBe("en file de test · a1b2c3d4 · Tag ajouté · feat(home): tag");
  });

  it("gives the recap's first line and the last commit, then « en file de merge » once registered", () => {
    expect(endingText(done)).toBe("a1b2c3d4 · Tag ajouté · feat(home): tag");
    expect(endingText({ ...done, landingEntry: { worktree: "tags", status: "ready", isHeld: false, sha: "a1b2c3d", review: null, isReviewUnreadable: false, isInGuidedReview: false, isAwaitingTest: false, untestedMigrations: [] } })).toBe("en file de merge · a1b2c3d4 · Tag ajouté · feat(home): tag");
  });

  it("gives nothing with no recap, or in another state", () => {
    expect(endingText({ ...done, recap: null })).toBeNull();
    expect(endingText({ ...done, state: "turn-ended" })).toBeNull();
  });
});
