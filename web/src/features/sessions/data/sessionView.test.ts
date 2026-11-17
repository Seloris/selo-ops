import { describe, expect, it } from "vitest";
import {
  isLaunch,
  archivedSessions,
  closedSessions,
  countsOf,
  groupSessions,
  isFinished,
  matches,
  worktreeOf,
  openCountByProject,
  sortSessions,
  nestSessions,
  unfoldedSessions,
  withoutOlderWorkerRuns,
  pastWorkerRuns,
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
    projectId: "p-ledger",
    branch: "main",
    folder: "~/code/ledger-api",
    flow: "free",
    skill: null,
    trail: [],
    isTrailCut: false,
    mode: null,
    request: "Fix the build",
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
    isWorkerRun: false,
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
    subagents: [],
    usage: null,
    runUsage: null,
    runs: [],
    isRunListCut: false,
    touchedFiles: [],
    desktopLink: null,
    origin: null,
    remoteControlLink: null,
    isStopped: false,
    canStop: false,
    hasScreen: false,
    runId: "run-1",
    canReply: false,
    isOutsideSelo: false,
    writtenBy: null,
    createdAt: ago(60),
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

describe("matches", () => {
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

describe("sub-sessions (sessions-live FR-91)", () => {
  const all = { projectIds: null, search: "" };
  const depths = (nested: { sessions: Session[]; nodes: Map<string, { depth: number }> }) => nested.sessions.map((s) => [s.id, nested.nodes.get(s.id)?.depth]);

  it("puts each child right under its parent, deeper by one per level, its archived children last", () => {
    // Arrange
    const sessions = [
      buildSession({ id: "parent", state: "turn-ended" }),
      buildSession({ id: "done", parentId: "parent", isArchived: true, archivedAt: ago(1), state: "job-done" }),
      buildSession({ id: "child", parentId: "parent", state: "working" }),
      buildSession({ id: "grandchild", parentId: "child", state: "working" }),
      buildSession({ id: "other", state: "working", updatedAt: ago(90) }),
    ];

    // Act
    const [block] = groupSessions(sessions, "none", all, byId);

    // Assert
    expect(depths(block!)).toEqual([["parent", 0], ["child", 1], ["grandchild", 2], ["done", 1], ["other", 0]]);
    expect(block!.nodes.get("parent")?.childCount).toBe(2);
    expect(block!.count).toBe(4);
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
    const none = groupSessions(sessions, "none", all, byId);
    const byStatus = groupSessions(sessions, "status", all, byId);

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
    const searchable = [buildSession({ id: "p", request: "Orchestrer" }), buildSession({ id: "c", parentId: "p", request: "Fix the build" })];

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
    const shownIds = new Set(groupSessions(sessions, "none", all, byId).flatMap((b) => ids(b.sessions)));

    // Act
    const archived = archivedSessions(sessions, all, byId, shownIds);

    // Assert
    expect(ids(archived)).toEqual(["archived"]);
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

// sessions-live FR-93, FR-94: the worker's runs (`worker` BR-10) as one session, the newest run, the others in its centre.
describe("worker runs", () => {
  const filters = { projectIds: null, search: "" };
  const projects = new Map<string, Project>();
  const run = (id: string, minutesAgo: number, overrides: Partial<Session> = {}) =>
    buildSession({ id, isWorkerRun: true, name: "Worker Vérificateur", createdAt: ago(minutesAgo), updatedAt: ago(minutesAgo), ...overrides });

  it.each([
    ["open", {}],
    ["closed", { isClosed: true, state: "job-done" as const }],
    ["archived", { isArchived: true, archivedAt: ago(1), state: "turn-ended" as const }],
  ])("lists only the newest run, %s, the other sessions kept", (_, newest) => {
    // Arrange
    const sessions = [run("w1", 300, { isArchived: true, archivedAt: ago(200) }), run("w3", 10, newest), run("w2", 100, { isArchived: true, archivedAt: ago(5) }), buildSession({ id: "other" })];

    // Act
    const listed = withoutOlderWorkerRuns(sessions);

    // Assert
    expect(ids(listed)).toEqual(["w3", "other"]);
  });

  it("leaves the older runs out of « Archivées », the counts and the search", () => {
    // Arrange
    const sessions = withoutOlderWorkerRuns([run("w1", 300, { isArchived: true, archivedAt: ago(200) }), run("w2", 100, { state: "turn-ended" }), run("w0", 400, { isClosed: true })]);

    // Act
    const archived = archivedSessions(sessions, filters, projects);
    const counts = countsOf(sessions);
    const found = sessions.filter((s) => matches(s, { ...filters, search: "vérificateur" }, projects));

    // Assert
    expect(ids(archived)).toEqual([]);
    expect(counts.open).toBe(1);
    expect(ids(found)).toEqual(["w2"]);
  });

  it("gives a run's centre every other run, newest first", () => {
    // Arrange
    const sessions = [run("w1", 300), run("w3", 10), run("w2", 100), buildSession({ id: "other" })];

    // Act
    const past = pastWorkerRuns(sessions, sessions[0]!);

    // Assert
    expect(ids(past)).toEqual(["w3", "w2"]);
  });

  it("gives no history to a single run, nor to a session that is not a run", () => {
    // Arrange
    const sessions = [run("w1", 300), buildSession({ id: "other" })];

    // Act
    const single = pastWorkerRuns(sessions, sessions[0]!);
    const other = pastWorkerRuns(sessions, sessions[1]!);

    // Assert
    expect([single, other]).toEqual([[], []]);
  });
});
