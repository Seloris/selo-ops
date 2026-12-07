import { describe, expect, it } from "vitest";
import { foreignOf, launcherOf, logRows, openSessionOf, projectFilterOf, sinceText, stateText, summaryOf, toneOf, type ProjectService, type Server, type ServersProject } from "./servers.ts";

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
  checkouts: [{ root: `C:/dev/${name}`, branch: "main", isBase: true, worktree: null, slot: 0, holdsPorts: false, heldBy: null, desktopPorts: [], servers, error: null }],
  services,
  seenServices: [],
});

const session = (isOpen: boolean, isLinkable = isOpen) => ({ kind: "session" as const, sessionId: "s1", sessionTitle: "Page Serveurs", isSessionOpen: isOpen, isSessionLinkable: isLinkable });
const foreign = { pid: 31072, program: "Portail.Api.exe", folder: "C:/dev/portail/src" };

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
