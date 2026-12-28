import { describe, expect, it } from "vitest";
import {
  withoutQuotaWait,
  isGuidedStep,
  agentOf,
  fullOf,
  olderArchivedCount,
  withOlderArchived,
  type FullSession,
  agentsMissingFrom,
  type Agent,
  isLaunch,
  landingLineOf,
  mergeArchiveBatchesOf,
  mergedSessionsOf,
  landedVersionOf,
  treeGuides,
  treeCards,
  isAlwaysPinned,
  isPinned,
  archivedSessions,
  closedSessions,
  countsOf,
  stateOf,
  groupSessions,
  isFinished,
  isAttentionRead,
  isTodo,
  matches,
  worktreeOf,
  baseCheckoutBranchOf,
  openCountByProject,
  todoCountByProject,
  sortSessions,
  nestSessions,
  unfoldedSessions,
  withoutArchivedChildren,
  type Project,
  type Session,
} from "./sessionView.ts";

const NOW = Date.parse("2026-10-22T12:00:00.000Z");
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

let counter = 0;
function buildSession(overrides: Partial<Session> = {}): Session {
  counter += 1;
  return {
    id: `s${counter}`,
    review: null,
    guidedReview: null,
    guidedLaunch: null,
    launchedReview: null,
    projectId: "p-ledger",
    branch: "main",
    folder: "~/code/ledger-api",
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

const projects: Project[] = [
  { id: "p-ledger", name: "ledger-api", branch: "main", changedCount: 2 },
  { id: "p-harbor", name: "harbor-mobile", branch: "develop", changedCount: 0 },
];
const byId = new Map(projects.map((p) => [p.id, p]));
const ids = (list: Session[]) => list.map((s) => s.id);

describe("sortSessions", () => {
  it("puts the most urgent state first, then the most recently updated", () => {
    // Arrange
    const done = buildSession({ id: "done", state: "job-done", updatedAt: ago(1) });
    const askOld = buildSession({ id: "ask-old", state: "awaiting-answer", updatedAt: ago(50) });
    const askNew = buildSession({ id: "ask-new", state: "awaiting-answer", updatedAt: ago(2) });
    const permission = buildSession({ id: "permission", state: "awaiting-permission", updatedAt: ago(1) });
    const commit = buildSession({ id: "commit", state: "awaiting-commit" });
    const stopped = buildSession({ id: "stopped", state: "stopped" });
    const working = buildSession({ id: "working", state: "working" });
    const turn = buildSession({ id: "turn", state: "turn-ended" });

    // Act
    const sorted = sortSessions([done, turn, working, stopped, commit, permission, askOld, askNew]);

    // Assert
    expect(ids(sorted)).toEqual(["ask-new", "ask-old", "permission", "commit", "stopped", "working", "turn", "done"]);
  });
});

describe("a launched session not yet seen by the export (`session` BR-35)", () => {
  it("sorts « Bloquée au démarrage » after the commits and « Démarrage… » after the sessions at work", () => {
    // Arrange
    const commit = buildSession({ id: "commit", state: "awaiting-commit" });
    const blocked = buildSession({ id: "blocked", state: "start-blocked" });
    const stopped = buildSession({ id: "stopped", state: "stopped" });
    const working = buildSession({ id: "working", state: "working" });
    const starting = buildSession({ id: "starting", state: "starting" });
    const turn = buildSession({ id: "turn", state: "turn-ended" });

    // Act
    const sorted = sortSessions([turn, starting, working, stopped, blocked, commit]);

    // Assert
    expect(ids(sorted)).toEqual(["commit", "blocked", "stopped", "working", "starting", "turn"]);
  });

  it("counts « Bloquée au démarrage » among those to handle, never « Démarrage… » (`session` BR-04)", () => {
    // Act
    const counts = countsOf([buildSession({ state: "start-blocked" }), buildSession({ state: "starting" })]);

    // Assert
    expect(counts).toMatchObject({ open: 2, todo: 1 });
  });

  it("is told by its type of work « launch »", () => {
    // Act / Assert
    expect(isLaunch(buildSession({ flow: "launch", state: "starting" }))).toBe(true);
    expect(isLaunch(buildSession({ flow: "free" }))).toBe(false);
  });
});

describe("countsOf", () => {
  it("counts the open sessions, their projects and those to handle, closed and archived ones aside", () => {
    // Arrange
    const sessions = [
      buildSession({ state: "awaiting-answer" }),
      buildSession({ state: "stopped", projectId: "p-harbor" }),
      buildSession({ state: "awaiting-permission" }),
      buildSession({ state: "working" }),
      buildSession({ state: "stopped", isClosed: true, projectId: "p-other" }),
      buildSession({ state: "job-done", isArchived: true, projectId: "p-third" }),
    ];

    // Act
    const counts = countsOf(sessions);

    // Assert
    expect(counts).toEqual({ open: 4, projects: 2, todo: 3 });
  });
});

describe("openCountByProject", () => {
  it("counts each project's open sessions", () => {
    // Arrange
    const sessions = [buildSession(), buildSession(), buildSession({ projectId: "p-harbor", isClosed: true })];

    // Act
    const counts = openCountByProject(sessions);

    // Assert
    expect(Object.fromEntries(counts)).toEqual({ "p-ledger": 2 });
  });
});

describe("todoCountByProject", () => {
  it("counts each project's sessions « à traiter » (`session` BR-04), a project with none left out", () => {
    // Arrange
    const sessions = [
      buildSession({ state: "awaiting-answer" }),
      buildSession({ state: "stopped" }),
      buildSession({ state: "working" }),
      buildSession({ state: "awaiting-answer", isArchived: true }),
      buildSession({ state: "awaiting-commit", projectId: "p-harbor" }),
      buildSession({ state: "job-done", projectId: "p-quiet" }),
    ];

    // Act
    const counts = todoCountByProject(sessions);

    // Assert
    expect(Object.fromEntries(counts)).toEqual({ "p-ledger": 2, "p-harbor": 1 });
  });
});

describe("matches", () => {
  it("finds a session by the title it shows, a landing's « Merge {worktree} » (sessions-live FR-86, `session` BR-75)", () => {
    // Arrange
    const landing = buildSession({ isLanding: true, request: "Land the worktree stats on the base branch", title: "Merge stats" });

    // Act, Assert
    expect(matches(landing, { projectIds: null, search: "merge stats" }, byId)).toBe(true);
    expect(matches(landing, { projectIds: null, search: "merge" }, byId)).toBe(true);
  });

  it.each([
    ["the request", "promo"],
    ["the blueprint", "monthly-balance"],
    ["the branch", "claude/live"],
    ["the project's name", "LEDGER"],
  ])("finds a session by %s, ignoring case", (_what, search) => {
    // Arrange
    const session = buildSession({ request: "Keep the promo code", blueprint: ".planning/blueprints/2026-10-20-monthly-balance.md", branch: "claude/live" });

    // Act
    const found = matches(session, { projectIds: null, search }, byId);

    // Assert
    expect(found).toBe(true);
  });

  it("finds a named session by its name and by its request (sessions-live FR-86)", () => {
    // Arrange
    const session = buildSession({ request: "Keep the promo code", name: "Checkout fix" });

    // Act, Assert
    expect(matches(session, { projectIds: null, search: "checkout" }, byId)).toBe(true);
    expect(matches(session, { projectIds: null, search: "promo" }, byId)).toBe(true);
  });

  it("leaves out a session whose project is not checked", () => {
    // Arrange
    const session = buildSession({ projectId: "p-harbor" });

    // Act
    const found = matches(session, { projectIds: new Set(["p-ledger"]), search: "" }, byId);

    // Assert
    expect(found).toBe(false);
  });

  it("leaves out a session the search does not match", () => {
    // Act
    const found = matches(buildSession(), { projectIds: null, search: "nothing like it" }, byId);

    // Assert
    expect(found).toBe(false);
  });

  it("finds a worktree's session by the worktree's name (sessions-live FR-07)", () => {
    // Arrange
    const session = buildSession({ branch: "wip", folder: "C:\\WS\\ledger\\.claude\\worktrees\\Duration-Chart" });

    // Act
    const found = matches(session, { projectIds: null, search: "duration-chart" }, byId);

    // Assert
    expect(found).toBe(true);
  });
});

describe("worktreeOf", () => {
  it.each([
    ["a Windows folder", "C:\\WS\\ops\\.claude\\worktrees\\duration-chart", "duration-chart"],
    ["a POSIX folder", "/home/me/ops/.claude/worktrees/trail-next", "trail-next"],
    ["a folder inside the worktree", "C:/WS/ops/.claude/worktrees/x/web/src", "x"],
  ])("gives the worktree's name of %s (sessions-live FR-52)", (_what, folder, name) => {
    expect(worktreeOf(folder)).toBe(name);
  });

  it.each([
    ["the base folder", "C:/WS/ops"],
    ["a folder named worktrees elsewhere", "C:/WS/ops/worktrees/x"],
    ["the worktrees folder itself", "C:/WS/ops/.claude/worktrees"],
  ])("gives null for %s", (_what, folder) => {
    expect(worktreeOf(folder)).toBeNull();
  });
});

describe("groupSessions", () => {
  it("by project, puts first the project holding the most urgent session", () => {
    // Arrange
    const sessions = [
      buildSession({ id: "l1", projectId: "p-ledger", state: "working" }),
      buildSession({ id: "h1", projectId: "p-harbor", state: "awaiting-commit" }),
      buildSession({ id: "l2", projectId: "p-ledger", state: "awaiting-answer" }),
      buildSession({ id: "closed", projectId: "p-harbor", isClosed: true }),
    ];

    // Act
    const blocks = groupSessions(sessions, "project", { projectIds: null, search: "" }, byId);

    // Assert
    expect(blocks.map((b) => [b.key, ids(b.sessions), b.todoCount])).toEqual([
      ["p-ledger", ["l2", "l1"], 1],
      ["p-harbor", ["h1"], 1],
    ]);
  });

  it("by status, gives the non-empty blocks À traiter, En cours, Au repos and Job done in that order", () => {
    // Arrange
    const sessions = [
      buildSession({ id: "done", state: "job-done" }),
      buildSession({ id: "turn", state: "turn-ended" }),
      buildSession({ id: "stopped", state: "stopped" }),
      buildSession({ id: "permission", state: "awaiting-permission" }),
    ];

    // Act
    const blocks = groupSessions(sessions, "status", { projectIds: null, search: "" }, byId);

    // Assert
    expect(blocks.map((b) => [b.key, ids(b.sessions)])).toEqual([
      ["todo", ["permission", "stopped"]],
      ["rest", ["turn"]],
      ["done", ["done"]],
    ]);
  });

  it("with no grouping, gives one sorted block, or none when nothing matches", () => {
    // Arrange
    const sessions = [buildSession({ id: "w", state: "working" }), buildSession({ id: "a", state: "awaiting-answer" })];

    // Act
    const all = groupSessions(sessions, "none", { projectIds: null, search: "" }, byId);
    const none = groupSessions(sessions, "none", { projectIds: null, search: "zzz" }, byId);

    // Assert
    expect(all.map((b) => ids(b.sessions))).toEqual([["a", "w"]]);
    expect(none).toEqual([]);
  });
});

describe("pinned sessions (sessions-live FR-09, FR-42)", () => {
  const all = { projectIds: null, search: "" };

  it("with no grouping, puts a pinned tree first, the others after in their usual order", () => {
    // Arrange
    const sessions = [
      buildSession({ id: "a", state: "awaiting-answer" }),
      buildSession({ id: "w", state: "working" }),
      buildSession({ id: "d", state: "job-done" }),
    ];

    // Act
    const blocks = groupSessions(sessions, "none", all, byId, new Set(["d"]));

    // Assert
    expect(blocks.map((b) => ids(b.sessions))).toEqual([["d", "a", "w"]]);
  });

  it("grouped by state, puts a pinned session first within its state's group", () => {
    // Arrange
    const sessions = [
      buildSession({ id: "a", state: "awaiting-answer" }),
      buildSession({ id: "s", state: "stopped" }),
      buildSession({ id: "w", state: "working" }),
    ];

    // Act
    const blocks = groupSessions(sessions, "status", all, byId, new Set(["s"]));

    // Assert
    expect(blocks.map((b) => [b.key, ids(b.sessions)])).toEqual([
      ["todo", ["s", "a"]],
      ["run", ["w"]],
    ]);
  });

  it("by project, puts a pinned session first within its project, and its project first", () => {
    // Arrange
    const sessions = [
      buildSession({ id: "l1", projectId: "p-ledger", state: "awaiting-answer" }),
      buildSession({ id: "h1", projectId: "p-harbor", state: "awaiting-commit" }),
      buildSession({ id: "h2", projectId: "p-harbor", state: "job-done" }),
    ];

    // Act
    const blocks = groupSessions(sessions, "project", all, byId, new Set(["h2"]));

    // Assert
    expect(blocks.map((b) => [b.key, ids(b.sessions)])).toEqual([
      ["p-harbor", ["h2", "h1"]],
      ["p-ledger", ["l1"]],
    ]);
  });

  it("orders several pinned trees as usual: state, then the most recently updated", () => {
    // Arrange
    const sessions = [
      buildSession({ id: "a", state: "awaiting-answer" }),
      buildSession({ id: "old", state: "job-done", updatedAt: ago(30) }),
      buildSession({ id: "new", state: "job-done", updatedAt: ago(2) }),
    ];

    // Act
    const blocks = groupSessions(sessions, "none", all, byId, new Set(["old", "new"]));

    // Assert
    expect(blocks.map((b) => ids(b.sessions))).toEqual([["new", "old", "a"]]);
  });

  it("pulls a tree up when a child not archived is pinned, never for an archived pinned child", () => {
    // Arrange
    const sessions = [
      buildSession({ id: "a", state: "awaiting-answer" }),
      buildSession({ id: "root", state: "job-done" }),
      buildSession({ id: "kid", parentId: "root", state: "job-done" }),
      buildSession({ id: "root2", state: "job-done", updatedAt: ago(5) }),
      buildSession({ id: "gone", parentId: "root2", isArchived: true, archivedAt: ago(3), state: "job-done" }),
    ];

    // Act
    const pulled = groupSessions(sessions, "none", all, byId, new Set(["kid"]), new Set(["root2"]));
    const notPulled = groupSessions(sessions, "none", all, byId, new Set(["gone"]), new Set(["root2"]));

    // Assert
    expect(pulled.map((b) => ids(b.sessions))).toEqual([["root", "kid", "a", "root2", "gone"]]);
    expect(notPulled.map((b) => ids(b.sessions))).toEqual([["a", "root", "kid", "root2", "gone"]]);
  });

  it("puts a pinned closed session first among the closed ones", () => {
    // Arrange
    const sessions = [buildSession({ id: "c1", isClosed: true, state: "stopped" }), buildSession({ id: "c2", isClosed: true, state: "job-done" })];

    // Act
    const closed = closedSessions(sessions, all, byId, new Set(["c2"]));

    // Assert
    expect(ids(closed.sessions)).toEqual(["c2", "c1"]);
  });
});

describe("the bug monitor (sessions-live FR-09, FR-42)", () => {
  const all = { projectIds: null, search: "" };
  const sessions = () => [
    buildSession({ id: "a", projectId: "p-ledger", state: "awaiting-answer" }),
    buildSession({ id: "p", projectId: "p-ledger", state: "awaiting-commit" }),
    buildSession({ id: "m", projectId: "p-harbor", state: "turn-ended", isBugMonitor: true, updatedAt: ago(60) }),
    buildSession({ id: "fix", projectId: "p-ledger", parentId: "m", state: "working" }),
  ];

  it("counts as pinned with no stored pin", () => {
    // Act / Assert
    expect(isPinned(buildSession({ isBugMonitor: true }), new Set())).toBe(true);
    expect(isPinned(buildSession({ id: "x" }), new Set(["x"]))).toBe(true);
    expect(isPinned(buildSession({ id: "y" }), new Set(["x"]))).toBe(false);
  });

  it("with no grouping, puts the monitor's tree first, above another pinned one, its children under it", () => {
    // Act
    const blocks = groupSessions(sessions(), "none", all, byId, new Set(["p"]));

    // Assert
    expect(blocks.map((b) => ids(b.sessions))).toEqual([["m", "fix", "p", "a"]]);
  });

  it("grouped by state, puts the monitor first within its state's group, above another pinned one", () => {
    // Arrange
    const list = [...sessions(), buildSession({ id: "q", state: "working" })];

    // Act
    const blocks = groupSessions(list, "status", all, byId, new Set(["q"]));

    // Assert
    expect(blocks.map((b) => [b.key, ids(b.sessions)])).toEqual([
      ["todo", ["a", "p"]],
      ["run", ["m", "fix", "q"]],
    ]);
  });

  it("by project, puts the monitor's project first, and the monitor first in it", () => {
    // Arrange
    const list = [...sessions(), buildSession({ id: "h", projectId: "p-harbor", state: "awaiting-answer" })];

    // Act
    const blocks = groupSessions(list, "project", all, byId, new Set(["p", "h"]));

    // Assert
    expect(blocks.map((b) => [b.key, ids(b.sessions)])).toEqual([
      ["p-harbor", ["m", "fix", "h"]],
      ["p-ledger", ["p", "a"]],
    ]);
  });
});

describe("the dev agents (sessions-live FR-09, FR-42)", () => {
  const all = { projectIds: null, search: "" };
  const sessions = () => [
    buildSession({ id: "a", projectId: "p-ledger", state: "awaiting-answer" }),
    buildSession({ id: "p", projectId: "p-ledger", state: "awaiting-commit" }),
    buildSession({ id: "d", projectId: "p-ledger", state: "turn-ended", isDevAgent: true, isOrchestrator: true, updatedAt: ago(90) }),
    buildSession({ id: "child", projectId: "p-ledger", parentId: "d", state: "working" }),
    buildSession({ id: "m", projectId: "p-harbor", state: "turn-ended", isBugMonitor: true, updatedAt: ago(60) }),
  ];

  it("count as pinned with no stored pin, as the monitor", () => {
    // Act / Assert
    expect(isAlwaysPinned(buildSession({ isDevAgent: true }))).toBe(true);
    expect(isAlwaysPinned(buildSession({ isBugMonitor: true }))).toBe(true);
    expect(isAlwaysPinned(buildSession())).toBe(false);
    expect(isPinned(buildSession({ isDevAgent: true }), new Set())).toBe(true);
  });

  it("with no grouping, come right after the monitor's tree, before another pinned one, their children under them", () => {
    // Act
    const blocks = groupSessions(sessions(), "none", all, byId, new Set(["p"]));

    // Assert
    expect(blocks.map((b) => ids(b.sessions))).toEqual([["m", "d", "child", "p", "a"]]);
  });

  it("by project, come first in their project, before another pinned one", () => {
    // Act
    const blocks = groupSessions(sessions(), "project", all, byId, new Set(["p"]));

    // Assert
    expect(blocks.map((b) => [b.key, ids(b.sessions)])).toEqual([
      ["p-harbor", ["m"]],
      ["p-ledger", ["d", "child", "p", "a"]],
    ]);
  });
});

describe("closedSessions and archivedSessions", () => {
  it("lists the closed sessions not archived, and the archived ones newest archive first", () => {
    // Arrange
    const sessions = [
      buildSession({ id: "closed", isClosed: true, state: "stopped" }),
      buildSession({ id: "closed-archived", isClosed: true, isArchived: true, archivedAt: ago(30), state: "job-done" }),
      buildSession({ id: "archived", isArchived: true, archivedAt: ago(5), state: "job-done" }),
      buildSession({ id: "open" }),
    ];
    const filters = { projectIds: null, search: "" };

    // Act
    const closed = closedSessions(sessions, filters, byId);
    const archived = archivedSessions(sessions, filters, byId);

    // Assert
    expect(ids(closed.sessions)).toEqual(["closed"]);
    expect(ids(archived)).toEqual(["archived", "closed-archived"]);
  });
});

describe("sessions outside selo", () => {
  // `session` BR-12: a session outside selo is a session like any other in the counts, the groups and the filters.
  const outside = (overrides: Partial<Session> = {}) =>
    buildSession({ isOutsideSelo: true, blockers: [], effort: null, permissionMode: null, ...overrides });

  it("counts open sessions outside selo, and those waiting for an answer as to handle", () => {
    // Arrange
    const sessions = [buildSession(), outside({ state: "awaiting-answer", projectId: "p-notes" }), outside({ state: "turn-ended" })];

    // Act
    const counts = countsOf(sessions);

    // Assert
    expect(counts).toEqual({ open: 3, projects: 2, todo: 1 });
    expect(openCountByProject(sessions).get("p-notes")).toBe(1);
  });

  it("groups them with the selo sessions of their project, and in their state's block", () => {
    // Arrange
    const selo = buildSession({ state: "working" });
    const asking = outside({ state: "awaiting-answer" });
    const own = outside({ state: "turn-ended", projectId: "p-notes" });

    // Act
    const byProject = groupSessions([selo, asking, own], "project", { projectIds: null, search: "" }, byId);
    const byStatus = groupSessions([selo, asking, own], "status", { projectIds: null, search: "" }, byId);

    // Assert
    expect(byProject.map((b) => [b.key, ids(b.sessions)])).toEqual([
      ["p-ledger", [asking.id, selo.id]],
      ["p-notes", [own.id]],
    ]);
    expect(byStatus.map((b) => [b.key, ids(b.sessions)])).toEqual([
      ["todo", [asking.id]],
      ["run", [selo.id]],
      ["rest", [own.id]],
    ]);
  });

  it("filters them by project and search like any session", () => {
    // Arrange
    const session = outside({ request: "Ajouter une option --json", projectId: "p-notes" });

    // Act / Assert
    expect(matches(session, { projectIds: new Set(["p-notes"]), search: "json" }, byId)).toBe(true);
    expect(matches(session, { projectIds: new Set(["p-ledger"]), search: "" }, byId)).toBe(false);
    expect(matches(session, { projectIds: null, search: "promo" }, byId)).toBe(false);
  });
});

describe("isFinished", () => {
  it("holds for a done session or a turn end, not for one that waits or works", () => {
    // Arrange
    const states = ["job-done", "turn-ended", "working", "awaiting-answer", "awaiting-commit", "stopped"] as const;

    // Act
    const finished = states.map((state) => isFinished(buildSession({ state })));

    // Assert
    expect(finished).toEqual([true, true, false, false, false, false]);
  });
});

describe("a guided review waiting (`session` BR-97)", () => {
  const review = (isWaiting: boolean): Session["guidedReview"] => ({ isWaiting, isResuming: false, lane: "fastlane", base: null, checks: { tests: null, browser: null }, files: [], at: ago(1), isLaunched: false });
  const launched = (state: "preparing" | "ready" | "sent" | "failed"): Session["launchedReview"] => ({ state, failure: null, detail: null, fileCount: 2, isMerged: false, followUpId: null, at: ago(1) });
  const launchedList = (isWaiting: boolean): Session["guidedReview"] => ({ ...review(isWaiting)!, isLaunched: true });

  it("asks the person once the turn ended on it", () => {
    const s = buildSession({ state: "turn-ended", guidedReview: review(true), attention: { kind: "guided-review", isRead: false } });
    expect([stateOf(s), isTodo(s), isFinished(s)]).toEqual(["awaiting-guided-review", true, false]);
  });

  it("asks nothing while the session works, nor without a review waiting", () => {
    expect(stateOf(buildSession({ state: "working", guidedReview: review(false) }))).toBe("working");
    expect(stateOf(buildSession({ state: "awaiting-answer", guidedReview: review(true) }))).toBe("awaiting-answer");
    expect(stateOf(buildSession({ state: "turn-ended", guidedReview: review(false) }))).toBe("turn-ended");
    expect(stateOf(buildSession({ state: "turn-ended", guidedReview: null }))).toBe("turn-ended");
  });

  it("leaves « à traiter » once marked read, ranked right after a question", () => {
    const read = buildSession({ state: "turn-ended", guidedReview: review(true), attention: { kind: "guided-review", isRead: true } });
    expect(isTodo(read)).toBe(false);
    const sorted = sortSessions([
      buildSession({ id: "perm", state: "awaiting-permission" }),
      buildSession({ id: "guided", state: "turn-ended", guidedReview: review(true) }),
      buildSession({ id: "ask", state: "awaiting-answer" }),
    ]);
    expect(ids(sorted)).toEqual(["ask", "guided", "perm"]);
  });

  it("is « Code à relire » however the turn ended once a launched one is ready (BR-110), « à traiter » while the session is open", () => {
    for (const state of ["job-done", "turn-ended", "stopped"] as const) {
      const s = buildSession({ state, guidedReview: launchedList(true), launchedReview: launched("ready") });
      expect([stateOf(s), isTodo(s), isFinished(s)]).toEqual(["awaiting-guided-review", true, false]);
    }
    const closed = buildSession({ state: "job-done", isClosed: true, guidedReview: launchedList(true), launchedReview: launched("ready") });
    expect([stateOf(closed), isTodo(closed)]).toEqual(["awaiting-guided-review", false]);
  });

  it("keeps the session's own state while a launched one is prepared, failed, or not waiting", () => {
    for (const state of ["preparing", "failed"] as const) expect(stateOf(buildSession({ state: "job-done", launchedReview: launched(state) }))).toBe("job-done");
    expect(stateOf(buildSession({ state: "working", guidedReview: launchedList(false), launchedReview: launched("sent") }))).toBe("working");
  });

  it("is the work's step but for a launched one before its corrections are sent (sessions-live FR-224)", () => {
    expect(isGuidedStep(buildSession({ guidedReview: review(true) }))).toBe(true);
    expect(isGuidedStep(buildSession({ guidedReview: launchedList(true), launchedReview: launched("ready") }))).toBe(false);
    expect(isGuidedStep(buildSession({ guidedReview: launchedList(false), launchedReview: launched("sent") }))).toBe(true);
    expect(isGuidedStep(buildSession({ launchedReview: launched("preparing") }))).toBe(false);
  });
});

describe("what a session asks, marked read (`session` BR-61)", () => {
  const asks = (kind: "question" | "permission" | "commit", isRead: boolean) => ({ attention: { kind, isRead } });

  it("is no longer « à traiter » once marked read, whatever it asks, its state kept", () => {
    const cases = [
      buildSession({ state: "awaiting-answer", ...asks("question", true) }),
      buildSession({ state: "awaiting-permission", ...asks("permission", true) }),
      buildSession({ state: "awaiting-commit", ...asks("commit", true) }),
    ];
    expect(cases.map((s) => [stateOf(s), isAttentionRead(s), isTodo(s)])).toEqual([
      ["awaiting-answer", true, false],
      ["awaiting-permission", true, false],
      ["awaiting-commit", true, false],
    ]);
  });

  it("groups by status with the turns ended, its block counting it in no « à traiter »", () => {
    // Arrange
    const sessions = [buildSession({ id: "read", state: "awaiting-answer", ...asks("question", true) }), buildSession({ id: "commit", state: "awaiting-commit", ...asks("commit", false) })];

    // Act
    const blocks = groupSessions(sessions, "status", { projectIds: null, search: "" }, byId);

    // Assert
    expect(blocks.map((b) => [b.key, ids(b.sessions), b.todoCount])).toEqual([
      ["todo", ["commit"], 1],
      ["rest", ["read"], 0],
    ]);
  });

  it("stays « à traiter » while not marked read", () => {
    const session = buildSession({ state: "awaiting-permission", ...asks("permission", false) });
    expect([isAttentionRead(session), isTodo(session)]).toEqual([false, true]);
  });
});

describe("sub-sessions (sessions-live FR-91)", () => {
  const all = { projectIds: null, search: "" };
  const depths = (nested: { sessions: Session[]; nodes: Map<string, { depth: number }> }) => nested.sessions.map((s) => [s.id, nested.nodes.get(s.id)?.depth]);

  it("puts each child right under its parent, deeper by one per level, its archived children last once shown", () => {
    // Arrange
    const sessions = [
      buildSession({ id: "parent", state: "turn-ended" }),
      buildSession({ id: "done", parentId: "parent", isArchived: true, archivedAt: ago(1), state: "job-done" }),
      buildSession({ id: "child", parentId: "parent", state: "working" }),
      buildSession({ id: "grandchild", parentId: "child", state: "working" }),
      buildSession({ id: "other", state: "working", updatedAt: ago(90) }),
    ];

    // Act
    const [block] = groupSessions(sessions, "none", all, byId, new Set(), new Set(["parent"]));

    // Assert
    expect(depths(block!)).toEqual([["parent", 0], ["child", 1], ["grandchild", 2], ["done", 1], ["other", 0]]);
    expect(block!.nodes.get("parent")).toMatchObject({ childCount: 1, archivedCount: 1 });
    expect(block!.count).toBe(4);
  });

  it("hides a parent's archived children until it shows them, counting them on the parent", () => {
    // Arrange
    const sessions = [
      buildSession({ id: "agent", state: "turn-ended" }),
      buildSession({ id: "child", parentId: "agent", state: "working" }),
      buildSession({ id: "done1", parentId: "agent", isArchived: true, archivedAt: ago(1), state: "job-done" }),
      buildSession({ id: "done2", parentId: "agent", isArchived: true, archivedAt: ago(2), state: "job-done" }),
    ];

    // Act
    const [block] = groupSessions(sessions, "none", all, byId);
    const archived = archivedSessions(sessions, all, byId, new Set(ids(block!.sessions)));
    const closedParent = closedSessions([{ ...sessions[0]!, isClosed: true }, ...sessions.slice(2)], all, byId);

    // Assert
    expect(depths(block!)).toEqual([["agent", 0], ["child", 1]]);
    expect(block!.nodes.get("agent")).toMatchObject({ childCount: 1, archivedCount: 2 });
    expect(ids(archived)).toEqual(["done1", "done2"]);
    expect(depths(closedParent)).toEqual([["agent", 0]]);
    expect(closedParent.nodes.get("agent")?.archivedCount).toBe(2);
  });

  it("shows on its own a child not archived whose archived parent stays hidden", () => {
    // Arrange
    const sessions = [
      buildSession({ id: "agent", state: "turn-ended" }),
      buildSession({ id: "done", parentId: "agent", isArchived: true, archivedAt: ago(1), state: "job-done" }),
      buildSession({ id: "follow-up", parentId: "done", state: "awaiting-answer" }),
      buildSession({ id: "done-kid", parentId: "done", isArchived: true, archivedAt: ago(2), state: "job-done" }),
    ];

    // Act
    const [hidden] = groupSessions(sessions, "none", all, byId);
    const [shown] = groupSessions(sessions, "none", all, byId, new Set(), new Set(["agent"]));

    // Assert
    expect(depths(hidden!)).toEqual([["follow-up", 0], ["agent", 0]]);
    expect(depths(shown!)).toEqual([["agent", 0], ["done", 1], ["follow-up", 2], ["done-kid", 2]]);
    expect(shown!.nodes.get("done")?.archivedCount).toBe(0);
  });

  it("ranks and groups a parent by the most urgent state of itself and its children not archived", () => {
    // Arrange
    const sessions = [
      buildSession({ id: "busy", state: "working" }),
      buildSession({ id: "parent", state: "turn-ended" }),
      buildSession({ id: "asking", parentId: "parent", state: "awaiting-answer" }),
      buildSession({ id: "stopped", parentId: "parent", isArchived: true, archivedAt: ago(1), state: "stopped" }),
    ];

    // Act
    const none = groupSessions(sessions, "none", all, byId, new Set(), new Set(["parent"]));
    const byStatus = groupSessions(sessions, "status", all, byId, new Set(), new Set(["parent"]));

    // Assert
    expect(ids(none[0]!.sessions)).toEqual(["parent", "asking", "stopped", "busy"]);
    expect(byStatus.map((b) => [b.key, ids(b.sessions), b.todoCount])).toEqual([
      ["todo", ["parent", "asking", "stopped"], 1],
      ["run", ["busy"], 0],
    ]);
  });

  it("shows a child on its own when its parent does not show: closed, gone or filtered out", () => {
    // Arrange
    const sessions = [
      buildSession({ id: "closed-parent", isClosed: true }),
      buildSession({ id: "child", parentId: "closed-parent", state: "awaiting-answer" }),
      buildSession({ id: "orphan", parentId: "gone", state: "working" }),
    ];
    const searchable = [buildSession({ id: "p", request: "Orchestrer", title: "Orchestrer" }), buildSession({ id: "c", parentId: "p", request: "Fix the build" })];

    // Act
    const [block] = groupSessions(sessions, "none", all, byId);
    const [searched] = groupSessions(searchable, "none", { projectIds: null, search: "build" }, byId);

    // Assert
    expect(depths(block!)).toEqual([["child", 0], ["orphan", 0]]);
    expect(depths(searched!)).toEqual([["c", 0]]);
  });

  it("keeps a child in its parent's project block when its own project differs", () => {
    // Arrange
    const sessions = [buildSession({ id: "parent", projectId: "p-ledger" }), buildSession({ id: "child", projectId: "p-harbor", parentId: "parent" })];

    // Act
    const blocks = groupSessions(sessions, "project", all, byId);

    // Assert
    expect(blocks.map((b) => [b.key, ids(b.sessions)])).toEqual([["p-ledger", ["parent", "child"]]]);
  });

  it("leaves out of « Archivées » the archived children shown under their parent", () => {
    // Arrange
    const sessions = [
      buildSession({ id: "parent" }),
      buildSession({ id: "done", parentId: "parent", isArchived: true, archivedAt: ago(1), state: "job-done" }),
      buildSession({ id: "archived", isArchived: true, archivedAt: ago(2), state: "job-done" }),
    ];
    const shownIds = new Set(groupSessions(sessions, "none", all, byId, new Set(), new Set(["parent"])).flatMap((b) => ids(b.sessions)));

    // Act
    const archived = archivedSessions(sessions, all, byId, shownIds);

    // Assert
    expect(ids(archived)).toEqual(["archived"]);
  });

  it("leaves a card's archived children out, an archived root kept, so they stay in « Archivées »", () => {
    // Arrange
    const sessions = [
      buildSession({ id: "parent" }),
      buildSession({ id: "child", parentId: "parent" }),
      buildSession({ id: "done", parentId: "parent", isArchived: true, archivedAt: ago(1), state: "job-done" }),
    ];
    const [block] = groupSessions(sessions, "none", all, byId, new Set(), new Set(["parent"]));
    const root = buildSession({ id: "archived", isArchived: true, archivedAt: ago(2), state: "job-done" });

    // Act
    const card = withoutArchivedChildren(block!);
    const archivedCard = withoutArchivedChildren({ sessions: [root], nodes: new Map() });

    // Assert
    expect(ids(block!.sessions)).toEqual(["parent", "child", "done"]);
    expect(ids(card.sessions)).toEqual(["parent", "child"]);
    expect(card.nodes).toBe(block!.nodes);
    expect(ids(archivedCard.sessions)).toEqual(["archived"]);
  });

  it("survives a loop of parents, its first session made a root", () => {
    // Act
    const nested = nestSessions([buildSession({ id: "a", parentId: "b" }), buildSession({ id: "b", parentId: "a" })]);

    // Assert
    expect(depths(nested)).toEqual([["a", 0], ["b", 1]]);
  });

  it("hides the children of a folded parent, the next parent and its children staying", () => {
    // Arrange
    const nested = nestSessions([
      buildSession({ id: "p1", updatedAt: ago(1) }),
      buildSession({ id: "c1", parentId: "p1" }),
      buildSession({ id: "g1", parentId: "c1" }),
      buildSession({ id: "p2", updatedAt: ago(2) }),
      buildSession({ id: "c2", parentId: "p2" }),
    ]);

    // Act
    const shown = unfoldedSessions(nested, new Set(["p1"]));

    // Assert
    expect(ids(shown)).toEqual(["p1", "p2", "c2"]);
  });

});

describe("agents (sessions-live FR-103)", () => {
  const agent = (overrides: Partial<Agent> = {}): Agent => ({ projectId: "p-ledger", targetId: "t-ledger", kind: "devAgent", sessionId: null, isEnabled: true, model: "default", pendingProposals: 0, lastRecette: null, ...overrides });

  it("finds the agent a session is, none for another session", () => {
    // Arrange
    const dev = agent({ sessionId: "s-dev" });

    // Act / Assert
    expect(agentOf({ id: "s-dev" }, [dev])).toBe(dev);
    expect(agentOf({ id: "s-other" }, [dev])).toBeUndefined();
  });

  it("gives a project block the agents its rows lack, the bug monitor first, never those of another project", () => {
    // Arrange
    const shown = agent({ sessionId: "s-dev" });
    const monitor = agent({ kind: "bugMonitor", sessionId: "s-closed" });
    const never = agent({ projectId: "p-other" });
    const block = { key: "p-ledger", kind: "project" as const };
    const sessions = [buildSession({ id: "s-dev" }), buildSession({ id: "s-closed", isClosed: true })];

    // Act
    const missing = agentsMissingFrom(block, [shown, never, agent({ isEnabled: false }), monitor], sessions);

    // Assert
    expect(missing.map((a) => a.kind)).toEqual(["bugMonitor", "devAgent"]);
    expect(missing[1]!.isEnabled).toBe(false);
  });

  it("counts an archived row as missing, and gives no agent row outside « Par projet »", () => {
    // Arrange
    const dev = agent({ sessionId: "s-dev" });
    const sessions = [buildSession({ id: "s-dev", isArchived: true })];

    // Act / Assert
    expect(agentsMissingFrom({ key: "p-ledger", kind: "project" }, [dev], sessions)).toEqual([dev]);
    expect(agentsMissingFrom({ key: "all", kind: "all" }, [dev], [])).toEqual([]);
  });

  it("never gives « Recherche » nor « Recette » a row: they are categories (sessions-live FR-137)", () => {
    const destinations = [agent({ kind: "researcher" }), agent({ kind: "qaTester" })];
    expect(agentsMissingFrom({ key: "p-ledger", kind: "project" }, destinations, [])).toEqual([]);
  });

  it("keeps a closed research whose proposal waits among the open sessions, out of « Fermées » (sessions-live FR-06, FR-137)", () => {
    // Arrange
    const waiting = buildSession({ id: "r-wait", isResearch: true, isClosed: true, state: "job-done", pendingProposals: 1, attention: { kind: "proposals", isRead: false } });
    const settled = buildSession({ id: "r-done", isResearch: true, isClosed: true, state: "job-done" });
    const filters = { projectIds: null, search: "" };

    // Act
    const blocks = groupSessions([waiting, settled], "project", filters, new Map());
    const closed = closedSessions([waiting, settled], filters, new Map());

    // Assert
    expect(blocks.flatMap((b) => b.sessions.map((s) => s.id))).toEqual(["r-wait"]);
    expect(closed.sessions.map((s) => s.id)).toEqual(["r-done"]);
  });

  it("gives no row to an open agent session a filter hides, never shown as « Fermé »", () => {
    // Arrange
    const dev = agent({ sessionId: "s-dev" });

    // Act / Assert
    expect(agentsMissingFrom({ key: "p-ledger", kind: "project" }, [dev], [buildSession({ id: "s-dev" })])).toEqual([]);
  });
});

describe("landingLineOf (sessions-live FR-105)", () => {
  it("names the session a landing session lands", () => {
    const landed = buildSession();
    const landing = buildSession({ isLanding: true, landingOf: landed.id });
    expect(landingLineOf(landing, [landed, landing])).toEqual({ kind: "lands", session: landed });
    expect(landingLineOf({ ...landing, landingOf: "gone" }, [landing])).toBeNull();
  });

  it("reads « en cours » until the landing session is done, then « mergé », an « Échec » left winning", () => {
    const landed0 = buildSession();
    const landing = buildSession({ isLanding: true, state: "working", landingWorks: [{ worktree: "w", sessionId: landed0.id, step: "merged", commit: null, reason: null }] });
    const landed = buildSession({ id: landed0.id, landedBy: landing.id, landingEntry: { worktree: "w", status: "ready", isHeld: false, sha: "a1b2c3d", review: null, isReviewUnreadable: false, isInGuidedReview: false, isAwaitingTest: false, untestedMigrations: [] } });
    expect(landingLineOf(landed, [landed, landing])?.kind).toBe("landing");
    expect(landingLineOf(landed, [landed, { ...landing, state: "awaiting-answer" }])?.kind).toBe("landing");
    expect(landingLineOf(landed, [landed, { ...landing, state: "job-done" }])?.kind).toBe("landed");
    expect(landingLineOf({ ...landed, landingEntry: null }, [landed, { ...landing, isClosed: true, state: "stopped" }])?.kind).toBe("landed");
    expect(landingLineOf({ ...landed, landingEntry: { worktree: "w", status: "failed", isHeld: false, sha: "a1b2c3d", review: null, isReviewUnreadable: false, isInGuidedReview: false, isAwaitingTest: false, untestedMigrations: [] } }, [landed, { ...landing, state: "job-done" }])).toEqual({ kind: "entry", worktree: "w", status: "failed", isHeld: false, sha: "a1b2c3d", review: null, isReviewUnreadable: false, isInGuidedReview: false, isAwaitingTest: false, untestedMigrations: [] });
  });

  it("reads « Retiré de la file », never « Mergé », when the landing's work did not merge (`session` BR-63)", () => {
    const landing = buildSession({ isLanding: true, state: "job-done", landingWorks: [] });
    const landed = buildSession({ landedBy: landing.id, landingEntry: null });
    expect(landingLineOf(landed, [landed, landing])).toEqual({ kind: "removed", session: landing });
    const later = { ...landing, landingWorks: [{ worktree: "w", sessionId: landed.id, step: "later" as const, commit: null, reason: "Retiré de la file" }] };
    expect(landingLineOf(landed, [landed, later])?.kind).toBe("removed");
  });

  it("falls back on the worktree's landing entry", () => {
    const s = buildSession({ landingEntry: { worktree: "size-guide", status: "failed", isHeld: false, sha: "a1b2c3d", review: null, isReviewUnreadable: false, isInGuidedReview: false, isAwaitingTest: false, untestedMigrations: [] } });
    expect(landingLineOf(s, [s])).toEqual({ kind: "entry", worktree: "size-guide", status: "failed", isHeld: false, sha: "a1b2c3d", review: null, isReviewUnreadable: false, isInGuidedReview: false, isAwaitingTest: false, untestedMigrations: [] });
    expect(landingLineOf(buildSession(), [])).toBeNull();
  });
});

describe("landedVersionOf (sessions-live FR-110)", () => {
  it("gives a landing session's landed version, none while planned, none for another session", () => {
    expect(landedVersionOf(buildSession({ isLanding: true, landingVersion: { version: "0.3", isPlanned: false } }))).toBe("0.3");
    expect(landedVersionOf(buildSession({ isLanding: true, landingVersion: { version: "0.3", isPlanned: true } }))).toBeNull();
    expect(landedVersionOf(buildSession({ isLanding: true, landingVersion: null }))).toBeNull();
    expect(landedVersionOf(buildSession({ isLanding: false, landingVersion: { version: "0.3", isPlanned: false } }))).toBeNull();
  });
});

describe("treeCards (sessions-live FR-91)", () => {
  it("puts each top-level row and the rows under it in one card", () => {
    const depth: Record<string, number> = { root: 0, a: 1, a1: 2, b: 1, other: 0, orphan: 0 };
    const rows = ["root", "a", "a1", "b", "other", "orphan"].map((id) => ({ id }));
    expect(treeCards(rows, (id) => depth[id] ?? 0).map((card) => card.map((r) => r.id))).toEqual([["root", "a", "a1", "b"], ["other"], ["orphan"]]);
  });

  it("gives no card to an empty list", () => {
    expect(treeCards([], () => 0)).toEqual([]);
  });
});

describe("treeGuides (sessions-live FR-91)", () => {
  // root, a (child), a1 (grandchild), a1x (depth 3), a1y (depth 3), a2, b (last child), b1, other root.
  const rows = ["root", "a", "a1", "a1x", "a1y", "a2", "b", "b1", "other"].map((id) => ({ id }));
  const depth: Record<string, number> = { root: 0, a: 1, a1: 2, a1x: 3, a1y: 3, a2: 2, b: 1, b1: 2, other: 0 };
  const guides = treeGuides(rows, (id) => depth[id] ?? 0);

  it("marks each child's last sibling", () => {
    expect(["a", "a1", "a1x", "a1y", "a2", "b", "b1"].map((id) => guides.get(id)?.isLast)).toEqual([false, false, false, true, true, true, true]);
  });

  it("keeps an ancestor's line open while it has a sibling below, at depths 1 to 3", () => {
    expect(guides.get("a")?.openLevels).toEqual([]);
    expect(guides.get("a1")?.openLevels).toEqual([true]);
    expect(guides.get("a1x")?.openLevels).toEqual([true, true]);
    expect(guides.get("a2")?.openLevels).toEqual([true]);
    expect(guides.get("b1")?.openLevels).toEqual([false]);
  });

  it("tells a row whose child shows right under it", () => {
    expect(["root", "a", "a1", "a1x", "a2", "b", "other"].map((id) => guides.get(id)?.hasChildShown)).toEqual([true, true, true, false, false, true, false]);
  });

  it("caps the depth at 3, as the indent", () => {
    const deep = treeGuides([{ id: "r" }, { id: "c" }, { id: "g" }, { id: "gg" }, { id: "ggg" }], (id) => ({ r: 0, c: 1, g: 2, gg: 3, ggg: 4 })[id] ?? 0);
    expect(deep.get("ggg")).toEqual({ isLast: true, openLevels: [false, false], hasChildShown: false });
    expect(deep.get("gg")?.hasChildShown).toBe(true);
  });
});

describe("an agent's states (`dev-agent` BR-09, `bug-monitor` BR-13)", () => {
  // The dev agent of session 401a0837: switched off, so stopped by Selo Ops (`session` BR-26).
  const paused = () => buildSession({ id: "d", isDevAgent: true, isOrchestrator: true, state: "stopped", isStopped: true });

  it("reads « En pause » once Selo Ops stopped it, and is never « à traiter »", () => {
    // Act
    const counts = countsOf([paused(), buildSession({ id: "m", isBugMonitor: true, state: "stopped", isStopped: true })]);

    // Assert
    expect(stateOf(paused())).toBe("paused");
    expect(isTodo(paused())).toBe(false);
    expect(counts.todo).toBe(0);
  });

  it("reads « En attente » when its open session's turn ended, « Tour terminé » once closed", () => {
    // Act / Assert
    expect(stateOf(buildSession({ isDevAgent: true, state: "turn-ended" }))).toBe("waiting");
    expect(stateOf(buildSession({ isBugMonitor: true, state: "turn-ended" }))).toBe("waiting");
    expect(stateOf(buildSession({ isDevAgent: true, state: "turn-ended", isClosed: true }))).toBe("turn-ended");
  });

  it("stays « Arrêtée » and « à traiter » on an error of its own, as any session", () => {
    // Act
    const failed = buildSession({ isDevAgent: true, state: "stopped", isStopped: false });

    // Assert
    expect(stateOf(failed)).toBe("stopped");
    expect(isTodo(failed)).toBe(true);
  });

  it("leaves the other sessions' states as they are", () => {
    // Act / Assert
    expect(stateOf(buildSession({ state: "stopped", isStopped: true }))).toBe("stopped");
    expect(stateOf(buildSession({ state: "turn-ended" }))).toBe("turn-ended");
    expect(isTodo(buildSession({ state: "stopped", isStopped: true }))).toBe(true);
  });

  it("sorts « En attente » after « Tour terminé » and « En pause » last, grouped « Au repos »", () => {
    // Arrange
    const list = [
      paused(),
      buildSession({ id: "w", isDevAgent: true, state: "turn-ended", updatedAt: ago(0) }),
      buildSession({ id: "j", state: "job-done", updatedAt: ago(0) }),
      buildSession({ id: "t", state: "turn-ended", updatedAt: ago(5) }),
    ];

    // Act
    const sorted = sortSessions(list);
    const blocks = groupSessions(list, "status", { projectIds: null, search: "" }, byId);

    // Assert
    expect(ids(sorted)).toEqual(["t", "w", "j", "d"]);
    expect(blocks.map((b) => [b.key, b.todoCount])).toEqual([
      ["rest", 0],
      ["done", 0],
    ]);
    expect(ids(blocks[0]!.sessions).sort()).toEqual(["d", "t", "w"]);
  });
});

describe("research and recette sessions (`researcher` BR-05, sessions-live FR-09)", () => {
  const proposals = (isRead: boolean) => ({ attention: { kind: "proposals", isRead } as const });

  it("reads « À valider » for a research done whose proposal waits, « à traiter » even closed", () => {
    // Arrange
    const done = buildSession({ isResearch: true, state: "job-done", isClosed: true, pendingProposals: 1, ...proposals(false) });

    // Act / Assert
    expect(stateOf(done)).toBe("to-validate");
    expect(isTodo(done)).toBe(true);
    expect(countsOf([done]).todo).toBe(1);
  });

  it("leaves « À valider » and « à traiter » once its proposals are marked read (`session` BR-61), ranked with the turns ended", () => {
    // Arrange
    const read = buildSession({ id: "r-read", isResearch: true, state: "turn-ended", pendingProposals: 2, ...proposals(true) });
    const waiting = buildSession({ id: "r-wait", isResearch: true, state: "turn-ended", pendingProposals: 1, updatedAt: "2026-01-01T00:00:00.000Z", ...proposals(false) });

    // Act / Assert
    expect(stateOf(read)).toBe("turn-ended");
    expect(isTodo(read)).toBe(false);
    expect(countsOf([read, waiting]).todo).toBe(1);
    expect(sortSessions([read, waiting]).map((s) => s.id)).toEqual(["r-wait", "r-read"]);
  });

  it("leaves « à traiter » once read whatever state « À valider » replaced, « Arrêtée » and « Commit à valider » included", () => {
    // Arrange
    const cases = [
      buildSession({ isResearch: true, state: "stopped", isClosed: true, pendingProposals: 1, ...proposals(true) }),
      buildSession({ isResearch: true, state: "stopped", pendingProposals: 1, ...proposals(true) }),
      buildSession({ isResearch: true, state: "awaiting-commit", pendingProposals: 1, ...proposals(true) }),
      buildSession({ isResearch: true, state: "job-done", isClosed: true, pendingProposals: 1, ...proposals(true) }),
    ];

    // Act / Assert
    expect(cases.map((s) => [isAttentionRead(s), isTodo(s)])).toEqual([
      [true, false],
      [true, false],
      [true, false],
      [true, false],
    ]);
  });

  it("keeps a research's other states over « À valider », and never pins it", () => {
    expect(stateOf(buildSession({ isResearch: true, state: "working", pendingProposals: 1 }))).toBe("working");
    expect(stateOf(buildSession({ isResearch: true, state: "awaiting-answer", pendingProposals: 1, attention: { kind: "question", isRead: false } }))).toBe("awaiting-answer");
    expect(stateOf(buildSession({ isResearch: true, state: "turn-ended", pendingProposals: 1, ...proposals(false) }))).toBe("to-validate");
    expect(stateOf(buildSession({ isRecette: true, state: "stopped", isStopped: true }))).toBe("stopped");
    expect(isAlwaysPinned(buildSession({ isResearch: true }))).toBe(false);
  });

  it("puts the agents' trees first in FR-103's order, then the others", () => {
    // Arrange
    const sessions = [
      buildSession({ id: "q", state: "awaiting-answer" }),
      buildSession({ id: "m", isBugMonitor: true }),
      buildSession({ id: "d", isDevAgent: true, state: "turn-ended" }),
    ];

    // Act
    const [block] = groupSessions(sessions, "project", { projectIds: null, search: "" }, byId);

    // Assert
    expect(ids(block!.sessions)).toEqual(["m", "d", "q"]);
    expect(isAlwaysPinned(sessions[1]!)).toBe(true);
  });
});

describe("mergedSessionsOf (`session` BR-58)", () => {
  const notPinned = () => false;
  const ids = (list: Session[]) => list.map((s) => s.id);
  const agent = buildSession({ id: "agent", isDevAgent: true, isOrchestrator: true, state: "turn-ended" });
  const merged = (sessionId: string, worktree = sessionId) => ({ worktree, sessionId, step: "merged" as const, commit: null, reason: null });
  const train = buildSession({ id: "train", isLanding: true, parentId: "agent", state: "job-done", hasEnded: true, landingWorks: [merged("first"), merged("second")] });
  const first = buildSession({ id: "first", landedBy: "train", state: "job-done" });
  const second = buildSession({ id: "second", landedBy: "train", state: "turn-ended" });

  it("keeps a done landing and each work it landed, a train's included, never its dev agent", () => {
    const sessions = [agent, train, first, second];
    expect(ids(mergedSessionsOf(sessions, notPinned))).toEqual(["train", "first", "second"]);
    expect(ids(mergedSessionsOf(sessions, notPinned, train))).toEqual(["train", "first", "second"]);
  });

  it("drops archived, pinned, unfinished or « Arrêtée » sessions, each on its own", () => {
    const sessions = [train, { ...first, isArchived: true }, { ...second, state: "awaiting-answer" as const }, buildSession({ id: "stopped", landedBy: "train", state: "stopped" }), buildSession({ id: "run", landedBy: "train", state: "working" })];
    expect(ids(mergedSessionsOf(sessions, notPinned))).toEqual(["train"]);
    expect(ids(mergedSessionsOf([train, first], (s) => s.id === "train"))).toEqual(["first"]);
  });

  it("keeps a work whose launched review is prepared, ready or failed, which its archive would drop (BR-110)", () => {
    const under = (state: "preparing" | "ready" | "failed" | "sent") => ({ ...first, launchedReview: { state, failure: null, detail: null, fileCount: 1, isMerged: true, followUpId: null, at: ago(1) } });
    for (const state of ["preparing", "ready", "failed"] as const) expect(ids(mergedSessionsOf([train, under(state)], notPinned))).toEqual(["train"]);
    // Its corrections go on in another session: it is as it was before.
    expect(ids(mergedSessionsOf([train, under("sent")], notPinned))).toEqual(["train", "first"]);
  });

  it("keeps a landed session whose entry is still « Prêt » or « Échec », or whose landing has not ended", () => {
    expect(ids(mergedSessionsOf([train, { ...first, landingEntry: { worktree: "w", status: "ready", isHeld: false, sha: "a1b2c3d", review: null, isReviewUnreadable: false, isInGuidedReview: false, isAwaitingTest: false, untestedMigrations: [] } }], notPinned))).toEqual(["train"]);
    expect(ids(mergedSessionsOf([train, { ...first, landingEntry: { worktree: "w", status: "failed", isHeld: false, sha: "a1b2c3d", review: null, isReviewUnreadable: false, isInGuidedReview: false, isAwaitingTest: false, untestedMigrations: [] } }], notPinned))).toEqual(["train"]);
    expect(mergedSessionsOf([{ ...train, state: "working", hasEnded: false }, first], notPinned)).toEqual([]);
    expect(mergedSessionsOf([{ ...train, state: "stopped", hasEnded: false }, first], notPinned)).toEqual([]);
    expect(mergedSessionsOf([buildSession({ landedBy: "gone", state: "job-done" })], notPinned)).toEqual([]);
  });

  it("takes a merged work whose landing had ended before its archive stopped it, unarchived since or not", () => {
    const stopped = { ...train, state: "stopped" as const, isStopped: true };
    for (const isArchived of [true, false]) expect(ids(mergedSessionsOf([{ ...stopped, isArchived }, first], notPinned))).toEqual(["first"]);
  });

  it("keeps a work whose landing failed or was stopped midway, archived or not", () => {
    for (const isArchived of [true, false]) expect(mergedSessionsOf([{ ...train, state: "stopped", hasEnded: false, isArchived }, first], notPinned)).toEqual([]);
  });

  it("never takes a work only removed from the queue (BR-63), its worktree's merge read too", () => {
    const removed = { ...train, landingWorks: [merged("second"), { ...merged("first"), step: "later" as const, reason: "Retiré de la file" }] };
    expect(ids(mergedSessionsOf([removed, first, second], notPinned))).toEqual(["train", "second"]);
    const byWorktree = { ...train, landingWorks: [merged("relanded", "first-wt")] };
    expect(ids(mergedSessionsOf([byWorktree, { ...first, folder: "C:/WS/ops/.claude/worktrees/first-wt" }], notPinned))).toEqual(["train", "first"]);
  });

  it("scopes the detail's to its landing", () => {
    const other = buildSession({ id: "other", isLanding: true, state: "job-done", hasEnded: true, landingWorks: [merged("third")] });
    const sessions = [train, first, other, buildSession({ id: "third", landedBy: "other", state: "job-done" })];
    expect(ids(mergedSessionsOf(sessions, notPinned, other))).toEqual(["other", "third"]);
    expect(ids(mergedSessionsOf(sessions, notPinned))).toEqual(["train", "first", "other", "third"]);
  });

  it("archives the works before their landings", () => {
    expect(mergeArchiveBatchesOf([train, first, second])).toEqual([["first", "second"], ["train"]]);
  });
});

describe("baseCheckoutBranchOf (sessions-live FR-155)", () => {
  const plain = { folder: "C:/WS/ops", branch: "main", isOrchestrator: false, isBugMonitor: false, isDevAgent: false, isResearch: false, isRecette: false };

  it("gives the branch of a session in the project's checkout", () => {
    expect(baseCheckoutBranchOf(plain)).toBe("main");
    expect(baseCheckoutBranchOf({ ...plain, folder: "C:/WS/ops/web" })).toBe("main");
  });

  it("gives null for a worktree's session, one with no branch, an agent or an orchestrator", () => {
    expect(baseCheckoutBranchOf({ ...plain, folder: "C:/WS/ops/.claude/worktrees/x", branch: "x" })).toBeNull();
    expect(baseCheckoutBranchOf({ ...plain, folder: "C:/WS/notes", branch: null })).toBeNull();
    for (const kind of ["isOrchestrator", "isBugMonitor", "isDevAgent", "isResearch", "isRecette"] as const) expect(baseCheckoutBranchOf({ ...plain, [kind]: true })).toBeNull();
  });
});

// `session` BR-64, sessions-live FR-17: the older archived sessions, counted until read, then merged; a session whole for its detail.
describe("the list's older archived sessions and a session whole", () => {
  it("counts the older archived sessions of the projects the filter keeps", () => {
    const older = [{ projectId: "p-ledger", count: 4 }, { projectId: "p-harbor", count: 2 }];
    expect(olderArchivedCount(older, { projectIds: null, search: "" })).toBe(6);
    expect(olderArchivedCount(older, { projectIds: new Set(["p-harbor"]), search: "x" })).toBe(2);
  });

  it("adds the older archived sessions after the list's, none twice", () => {
    const listed = buildSession({ id: "a" });
    expect(withOlderArchived([listed], [buildSession({ id: "a", request: "stale" }), buildSession({ id: "b" })]).map((s) => [s.id, s.request])).toEqual([
      ["a", "Fix the build"],
      ["b", "Fix the build"],
    ]);
  });

  it("gives the listed row its own read's runs, trail and subagents, empty until it is read or for another session", () => {
    const row = buildSession({ id: "a", state: "job-done" });
    const trail = [{ at: "2026-10-24T09:00:00.000Z", skill: null, step: null, substep: null, phase: "working" as const }];
    const whole: FullSession = { ...buildSession({ id: "a", state: "working" }), runs: [], isRunListCut: true, runUsage: null, subagents: [], trail, isTrailCut: false, pendingWork: null };
    expect(fullOf(row, whole)).toMatchObject({ state: "job-done", isRunListCut: true, trail });
    expect(fullOf(row, undefined)).toMatchObject({ trail: [], runs: [], subagents: [], runUsage: null });
    expect(fullOf(row, { ...whole, id: "b" }).trail).toEqual([]);
  });
});

describe("withoutQuotaWait (sessions-live FR-254)", () => {
  it("shows the session « Arrêtée » as soon as its resume is cancelled, the others untouched", () => {
    // Arrange
    const waiting = buildSession({ id: "a", state: "working", error: "rate_limit", quotaWait: { resetsAt: null } });
    const other = buildSession({ id: "b", state: "working", quotaWait: { resetsAt: null } });

    // Act
    const sessions = withoutQuotaWait([waiting, other], "a");

    // Assert
    expect(sessions[0]).toEqual({ ...waiting, state: "stopped", quotaWait: null });
    expect(sessions[1]).toBe(other);
  });

  it("leaves a session that no longer waits as it was read", () => {
    const answered = buildSession({ id: "a", state: "working", quotaWait: null });

    expect(withoutQuotaWait([answered], "a")[0]).toBe(answered);
  });
});
