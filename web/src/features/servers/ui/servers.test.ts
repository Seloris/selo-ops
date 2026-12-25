import { describe, expect, it } from "vitest";
import { cellText, checkoutGroupsOf, columnsOf, foreignOf, isActiveCheckout, isNothingToRun, launcherOf, logRows, openSessionOf, parseOpenRows, startBlockOf, projectFilterOf, projectSummaryText, projectToneOf, sinceText, stateText, summaryOf, toneOf, type ProjectService, type Server, type ServerCheckout, type ServersProject } from "./servers.ts";

const server = (overrides: Partial<Server> = {}): Server => ({
  name: "api",
  url: "http://localhost:3000",
  port: 3000,
  state: "running",
  exitCode: null,
  lastLine: null,
  startedAt: null,
  exitedAt: null,
  startedBy: { kind: "selo-ops", sessionId: null, sessionTitle: null, isSessionOpen: false, isSessionLinkable: false },
  isKeepAlive: false,
  givenUp: null,
  hasLog: true,
  isDemo: false,
  foreign: null,
  reloads: true,
  isRestartOnChange: false,
  changes: null,
  missingServices: [],
  ...overrides,
});

const service = (overrides: Partial<ProjectService> = {}): ProjectService => ({
  name: "Mailpit",
  url: "http://localhost:8025",
  port: 8025,
  state: "stopped",
  exitCode: null,
  lastLine: null,
  startedAt: null,
  exitedAt: null,
  startedBy: null,
  isKeepAlive: false,
  givenUp: null,
  hasLog: false,
  isOutside: false,
  usedBy: ["api"],
  ...overrides,
});

const project = (name: string, servers: Server[], services: ProjectService[] = []): ServersProject => ({
  id: name,
  name,
  root: `C:/dev/${name}`,
  manifest: "ok",
  error: null,
  fixedPorts: false,
  isFixedPortsForced: false,
  instanceTurn: null,
  checkouts: [{ root: `C:/dev/${name}`, branch: "main", isBase: true, worktree: null, slot: 0, holdsPorts: false, heldBy: null, desktopPorts: [], servers, error: null }],
  services,
  seenServices: [],
});

const session = (isOpen: boolean, isLinkable = isOpen) => ({ kind: "session" as const, sessionId: "s1", sessionTitle: "Page Serveurs", isSessionOpen: isOpen, isSessionLinkable: isLinkable });
const foreign = { pid: 31072, program: "Portail.Api.exe", folder: "C:/dev/portail/src" };

describe("startBlockOf (servers FR-08)", () => {
  const free = { instanceTurn: null };
  const testing = { instanceTurn: { sessionId: "s1", sessionTitle: "Page des menus" } };

  it("blocks nothing while no checkout holds the ports", () => {
    expect(startBlockOf(free, { heldBy: null })).toBeNull();
  });

  it("says who holds them, its app running or stopped", () => {
    expect(startBlockOf(free, { heldBy: { branch: "claude/menus", components: ["api", "web"] } })).toContain("tenus par claude/menus (api, web)");
    const stopped = startBlockOf(free, { heldBy: { branch: "claude/menus", components: [] } });
    expect(stopped).toContain("L’instance est à claude/menus");
    expect(stopped).not.toContain("()");
  });

  it("gives the browser test under way first, in every checkout", () => {
    for (const heldBy of [null, { branch: "claude/menus", components: ["api"] }]) expect(startBlockOf(testing, { heldBy })).toBe("L’instance est à Page des menus pour son test navigateur.");
    expect(startBlockOf({ instanceTurn: { sessionId: "s1", sessionTitle: null } }, { heldBy: null })).toContain("une session");
  });
});

describe("summaryOf", () => {
  it("counts every state, launcher, keep alive and service, a zero left out", () => {
    // Arrange
    const projects = [
      project("a", [server({ isKeepAlive: true }), server({ name: "web", state: "starting", startedBy: session(true) }), server({ name: "x", state: "crashed", exitCode: 1 })], [service()]),
      project("b", [server({ foreign, startedBy: { kind: "terminal", sessionId: null, sessionTitle: null, isSessionOpen: false, isSessionLinkable: false } })]),
    ];

    // Act
    const summary = summaryOf(projects);

    // Assert
    expect(summary).toEqual([
      { kind: "running", count: 2 },
      { kind: "starting", count: 1 },
      { kind: "crashed", count: 1 },
      { kind: "terminal", count: 1 },
      { kind: "sessions", count: 1 },
      { kind: "keptAlive", count: 1 },
      { kind: "services", count: 1 },
    ]);
  });

  it("counts a « Garder lancé » given up as crashed while it does not run", () => {
    // Arrange
    const givenUp = { at: "2026-12-03T10:00:00Z", failures: 5, durationMs: 240_000, line: null };

    // Act
    const summary = summaryOf([project("a", [server({ state: "stopped", givenUp })])]);

    // Assert
    expect(summary).toEqual([{ kind: "crashed", count: 1 }]);
  });
});

describe("projectToneOf", () => {
  it("reads crashed first, then starting, then running, else stopped", () => {
    // Arrange
    const givenUp = { at: "2026-12-03T10:00:00Z", failures: 5, durationMs: 240_000, line: null };
    const cases: [ServersProject, string][] = [
      [project("a", [server(), server({ name: "web", state: "starting" }), server({ name: "x", state: "crashed" })]), "crash"],
      [project("a", [server({ state: "stopped", givenUp })]), "crash"],
      [project("a", [server(), server({ name: "web", state: "starting" })]), "start"],
      [project("a", [server({ state: "stopped" })], [service({ state: "running" })]), "run"],
      [project("a", [server({ state: "stopped", foreign })]), "stop"],
      [project("a", [server({ state: "running", foreign })]), "run"],
      [project("a", [server({ state: "stopped" })]), "stop"],
      [project("a", []), "stop"],
    ];

    // Act
    const tones = cases.map(([p]) => projectToneOf(p));

    // Assert
    expect(tones).toEqual(cases.map(([, tone]) => tone));
  });
});

describe("projectSummaryText", () => {
  it("joins the project's counts and its checkouts, « rien en marche » with nothing counted", () => {
    // Arrange
    const running = project("a", [server()]);
    const idle = project("b", [server({ state: "stopped" })]);

    // Act
    const texts = [projectSummaryText(running), projectSummaryText(idle)];

    // Assert
    expect(texts).toEqual(["1 en marche · 1 checkout", "rien en marche · 1 checkout"]);
  });
});

describe("projectFilterOf", () => {
  it("keys each project by its Sessions live id, else its own, in the order set there, its running servers counted", () => {
    // Arrange
    const projects = [project("a", [server(), server({ name: "web", state: "stopped" })]), project("b", []), project("c", [server()])];
    const sessionProjects = [
      { id: "p-a", name: "a" },
      { id: "p-c", name: "c" },
    ];

    // Act
    const items = projectFilterOf(projects, sessionProjects, ["p-c"], ["p-c", "b"]);

    // Assert
    expect(items.map((i) => [i.id, i.running, i.isShown])).toEqual([
      ["p-c", 1, false],
      ["b", 0, true],
      ["p-a", 1, true],
    ]);
  });
});

describe("foreignOf", () => {
  it("names each project's components « Lancé ailleurs » once", () => {
    // Act
    const list = foreignOf([project("a", [server()]), project("b", [server({ foreign }), server({ name: "back", foreign })])]);

    // Assert
    expect(list).toEqual([{ project: "b", components: ["api", "back"] }]);
  });
});

describe("stateText and toneOf", () => {
  it("reads a crash with its exit code, a foreign server as « Lancé ailleurs »", () => {
    expect(stateText(server({ state: "crashed", exitCode: 1 }))).toBe("Planté · code 1");
    expect(stateText(server({ state: "crashed" }))).toBe("Planté");
    expect(stateText(server({ state: "starting" }))).toBe("Démarrage…");
    expect(stateText(server({ foreign }))).toBe("Lancé ailleurs");
    expect(toneOf(server({ foreign }))).toBe("else");
    expect(toneOf(service())).toBe("stop");
  });
});

describe("sinceText", () => {
  const now = new Date(2026, 11, 3, 15, 0).getTime();

  it("reads « depuis » while it runs and « à {heure} » once ended", () => {
    expect(sinceText(server({ startedAt: new Date(now - 2 * 3600_000 - 14 * 60_000).toISOString() }), now)).toBe("depuis 2 h 14");
    expect(sinceText(server({ state: "crashed", exitedAt: new Date(2026, 11, 3, 14, 2).toISOString() }), now)).toBe("à 14:02");
    expect(sinceText(server({ state: "stopped", exitedAt: new Date(2026, 11, 1, 9, 5).toISOString() }), now)).toBe("1 déc. à 09:05");
    expect(sinceText(server({ foreign }), now)).toBe("");
  });
});

describe("logRows", () => {
  it("puts the events up to the last start before the lines, the later ones after", () => {
    // Arrange
    const at = (h: number, m: number) => new Date(2026, 11, 3, h, m, 0).toISOString();
    const log = {
      lines: ["listening", "Error: boom"],
      events: [
        { at: at(14, 2), kind: "crash" as const, exitCode: 1, startedBy: null },
        { at: at(13, 58), kind: "start" as const, exitCode: null, startedBy: { kind: "selo-ops" as const, sessionId: null, sessionTitle: null, isSessionOpen: false, isSessionLinkable: false } },
      ],
    };

    // Act
    const rows = logRows(log);

    // Assert
    expect(rows).toEqual([
      { kind: "event", text: "13:58:00 — Démarré par Selo Ops" },
      { kind: "line", text: "listening" },
      { kind: "line", text: "Error: boom" },
      { kind: "event", text: "14:02:00 — Planté, code de sortie 1" },
    ]);
  });
});

describe("launcherOf and openSessionOf", () => {
  it("names the launcher, a demo run « démo »", () => {
    expect(launcherOf(server())).toEqual({ kind: "selo-ops" });
    expect(launcherOf(server({ isDemo: true }))).toEqual({ kind: "demo" });
    expect(launcherOf(server({ startedBy: session(false) }))).toEqual({ kind: "session", sessionId: "s1", title: "Page Serveurs", isLinkable: false });
    // An ended session still in the export, not archived: its link stays.
    expect(launcherOf(server({ startedBy: session(false, true) }))).toEqual({ kind: "session", sessionId: "s1", title: "Page Serveurs", isLinkable: true });
    expect(launcherOf(service())).toBeNull();
  });

  it("asks before a stop only for a running server of an open session", () => {
    expect(openSessionOf([server(), server({ startedBy: session(true) })])?.sessionId).toBe("s1");
    expect(openSessionOf([server({ startedBy: session(false) })])).toBeNull();
    expect(openSessionOf([server({ state: "crashed", startedBy: session(true) })])).toBeNull();
  });
});

const GIVEN_UP = { at: "2026-12-03T10:00:00Z", failures: 5, durationMs: 240_000, line: null };

const checkout = (root: string, servers: Server[], isBase = false): ServerCheckout => ({
  root,
  branch: root,
  isBase,
  worktree: isBase ? null : root,
  slot: null,
  holdsPorts: false,
  heldBy: null,
  desktopPorts: [],
  servers,
  error: null,
});

describe("columnsOf", () => {
  it("lists each component once, the base's order first", () => {
    const p = { ...project("app", []), checkouts: [checkout("base", [server({ name: "web" }), server({ name: "api" })], true), checkout("wt", [server({ name: "api" }), server({ name: "worker" })])] };
    expect(columnsOf(p)).toEqual(["web", "api", "worker"]);
  });
});

describe("checkoutGroupsOf", () => {
  it("puts the base first even idle, then the active worktrees and those seen active since the page opened, then the idle ones", () => {
    const base = checkout("base", [server({ state: "stopped" })], true);
    const running = checkout("running", [server()]);
    const crashed = checkout("crashed", [server({ state: "crashed" })]);
    const stoppedSince = checkout("stopped-since", [server({ state: "stopped" })]);
    const idle = checkout("idle", [server({ state: "stopped" })]);
    const groups = checkoutGroupsOf([base, idle, running, stoppedSince, crashed], new Set(["stopped-since"]));
    expect(groups.base?.root).toBe("base");
    expect(groups.active.map((c) => c.root)).toEqual(["running", "stopped-since", "crashed"]);
    expect(groups.idle.map((c) => c.root)).toEqual(["idle"]);
  });

  it("takes a starting server or a « Garder lancé » given up as active", () => {
    expect(isActiveCheckout(checkout("a", [server({ state: "starting" })]))).toBe(true);
    expect(isActiveCheckout(checkout("b", [server({ state: "stopped", givenUp: GIVEN_UP })]))).toBe(true);
    expect(isActiveCheckout(checkout("c", [server({ state: "stopped" })]))).toBe(false);
  });
});

describe("isNothingToRun", () => {
  it("holds for a project without selo.yaml or without any server or service, never for an unreadable one", () => {
    expect(isNothingToRun({ ...project("a", []), manifest: "missing", checkouts: [] })).toBe(true);
    expect(isNothingToRun({ ...project("b", []), checkouts: [checkout("base", [], true), checkout("wt", [])] })).toBe(true);
    expect(isNothingToRun(project("c", [server()]))).toBe(false);
    expect(isNothingToRun(project("d", [], [service()]))).toBe(false);
    expect(isNothingToRun({ ...project("e", []), manifest: "error", checkouts: [] })).toBe(false);
  });
});

describe("cellText", () => {
  it("reads the launcher for a foreign or demo server, the age while it runs, nothing once stopped", () => {
    const now = Date.parse("2026-01-01T10:12:00.000Z");
    expect(cellText(server({ foreign }), now)).toBe("Terminal");
    expect(cellText(server({ isDemo: true }), now)).toBe("démo");
    expect(cellText(server({ startedAt: "2026-01-01T10:00:00.000Z" }), now)).toBe("12 min");
    expect(cellText(server({ state: "crashed" }), now)).toBe("planté");
    expect(cellText(server({ state: "stopped" }), now)).toBe("");
  });
});

describe("parseOpenRows", () => {
  it("keeps only the boolean choices of a stored object", () => {
    expect(parseOpenRows({ a: true, b: false, c: "x" })).toEqual({ a: true, b: false });
    expect(parseOpenRows(null)).toEqual({});
    expect(parseOpenRows(["a"])).toEqual({});
  });
});
