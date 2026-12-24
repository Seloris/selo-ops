import { describe, expect, it, vi } from "vitest";
import type { SessionLauncher } from "../../src/features/launches/launches.launcher.js";
import { createLaunchService } from "../../src/features/launches/launches.service.js";
import { pathKey } from "../../src/features/projects/projects.landings.js";
import { bugMonitorInstructionsOf } from "../../src/features/sessions/sessions.bugmonitor.js";
import { createTestClock } from "../setup.js";

const notUsed = () => Promise.reject(new Error("not used"));

// `session` BR-37, BR-38, BR-41: the name, the parent link and the orchestrator are recorded after the session started; a failed save never
// fails the launch.

describe("createLaunchService", () => {
  it("returns the launched session when its parent link cannot be saved", async () => {
    // Arrange
    const launcher: SessionLauncher = {
      launch: () => Promise.resolve({ id: "bg-1234", sessionId: "0f3c7b1e-6d2a-4c58-9a1b-2e4f6d8c0a13" }),
      resume: () => Promise.reject(new Error("not used")), currentSessionOf: () => Promise.resolve(null),
    };
    const ok = () => Promise.resolve();
    const service = createLaunchService({
      trust: { assertTrusted: () => undefined, refusedByClaude: () => null },
      projects: { launchTarget: () => ({ name: "ledger-api", root: "C:/code/ledger-api" }), baseOf: () => ({ root: "C:/code/ledger-api", baseBranch: "main" }), holdsCheckout: () => true, landingEntry: () => { throw new Error("not used"); }, projectIdsHolding: () => [], developingSession: () => null },
      sessions: { lastExchange: notUsed, list: notUsed, one: notUsed, firstPrompt: notUsed, archive: notUsed, reply: notUsed, conversation: notUsed },
      appSettings: { isCliLaunch: () => Promise.resolve(true), read: () => Promise.resolve(undefined), sessionModel: () => Promise.resolve("opus") },
      launcher,
      links: { saveMany: ok },
      launches: { save: ok },
      nextLaunches: { save: ok },
      parents: { save: () => Promise.reject(new Error("disk full")), list: () => Promise.resolve([]) },
      landings: { save: ok, list: () => Promise.resolve([]) },
      orchestrators: { save: ok, list: () => Promise.resolve([]) },
      bugs: { assertFixable: () => undefined, fixLaunched: ok },
      attachments: { referencesOf: () => [] },
      names: { save: ok },
      notes: { list: () => Promise.resolve([]), save: ok },
      apiUrl: "http://127.0.0.1:3000",
      usage: { assertBelow: () => Promise.resolve() },
      seloOpsProjectId: () => null, clock: createTestClock(),
    });
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);

    // Act
    const launched = await service.launch("C--code-ledger-api", {
      folder: "C:/code/ledger-api",
      command: "/selo-flow:pilot Ajoute un tag --autonomous",
      title: "Ajoute un tag",
      isAutoMode: true,
      parentSessionId: "7d2c9e41-3a5b-4f80-9c16-b0e4a8d2f357",
    });

    // Assert
    expect(launched).toEqual({ id: "bg-1234", sessionId: "0f3c7b1e-6d2a-4c58-9a1b-2e4f6d8c0a13", name: "ledger-api · Ajoute un tag", folder: "C:/code/ledger-api" });
    expect(logged).toHaveBeenCalledWith("parent link not recorded:", "disk full");
    logged.mockRestore();
  });

  it("returns the launched orchestrator when it cannot be recorded as one", async () => {
    // Arrange
    const ok = () => Promise.resolve();
    const service = createLaunchService({
      trust: { assertTrusted: () => undefined, refusedByClaude: () => null },
      projects: { launchTarget: () => ({ name: "ledger-api", root: "C:/code/ledger-api" }), baseOf: () => ({ root: "C:/code/ledger-api", baseBranch: "main" }), holdsCheckout: () => true, landingEntry: () => { throw new Error("not used"); }, projectIdsHolding: () => [], developingSession: () => null },
      sessions: { lastExchange: notUsed, list: notUsed, one: notUsed, firstPrompt: notUsed, archive: notUsed, reply: notUsed, conversation: notUsed },
      appSettings: { isCliLaunch: () => Promise.resolve(true), read: () => Promise.resolve(undefined), sessionModel: () => Promise.resolve("opus") },
      bugs: { assertFixable: () => undefined, fixLaunched: ok },
      launcher: { launch: () => Promise.resolve({ id: "bg-1234", sessionId: "0f3c7b1e-6d2a-4c58-9a1b-2e4f6d8c0a13" }), resume: () => Promise.reject(new Error("not used")), currentSessionOf: () => Promise.resolve(null) },
      links: { saveMany: ok },
      launches: { save: ok },
      nextLaunches: { save: ok },
      parents: { save: ok, list: () => Promise.resolve([]) },
      landings: { save: ok, list: () => Promise.resolve([]) },
      orchestrators: { save: () => Promise.reject(new Error("disk full")), list: () => Promise.resolve([]) },
      attachments: { referencesOf: () => [] },
      names: { save: ok },
      notes: { list: () => Promise.resolve([]), save: ok },
      apiUrl: "http://127.0.0.1:3000",
      usage: { assertBelow: () => Promise.resolve() },
      seloOpsProjectId: () => null, clock: createTestClock(),
    });
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);

    // Act
    const launched = await service.launch("C--code-ledger-api", { folder: "C:/code/ledger-api", command: "Prépare la version 2.4", title: "Prépare la version 2.4", isAutoMode: true, isOrchestrator: true });

    // Assert
    expect(launched.sessionId).toBe("0f3c7b1e-6d2a-4c58-9a1b-2e4f6d8c0a13");
    expect(logged).toHaveBeenCalledWith("orchestrator not recorded:", "disk full");
    logged.mockRestore();
  });
  it("returns the launched session when its name cannot be saved", async () => {
    // Arrange
    const ok = () => Promise.resolve();
    const service = createLaunchService({
      trust: { assertTrusted: () => undefined, refusedByClaude: () => null },
      projects: { launchTarget: () => ({ name: "ledger-api", root: "C:/code/ledger-api" }), baseOf: () => ({ root: "C:/code/ledger-api", baseBranch: "main" }), holdsCheckout: () => true, landingEntry: () => { throw new Error("not used"); }, projectIdsHolding: () => [], developingSession: () => null },
      sessions: { lastExchange: notUsed, list: notUsed, one: notUsed, firstPrompt: notUsed, archive: notUsed, reply: notUsed, conversation: notUsed },
      appSettings: { isCliLaunch: () => Promise.resolve(true), read: () => Promise.resolve(undefined), sessionModel: () => Promise.resolve("opus") },
      bugs: { assertFixable: () => undefined, fixLaunched: ok },
      launcher: { launch: () => Promise.resolve({ id: "bg-1234", sessionId: "0f3c7b1e-6d2a-4c58-9a1b-2e4f6d8c0a13" }), resume: () => Promise.reject(new Error("not used")), currentSessionOf: () => Promise.resolve(null) },
      links: { saveMany: ok },
      launches: { save: ok },
      nextLaunches: { save: ok },
      parents: { save: ok, list: () => Promise.resolve([]) },
      landings: { save: ok, list: () => Promise.resolve([]) },
      orchestrators: { save: ok, list: () => Promise.resolve([]) },
      names: { save: () => Promise.reject(new Error("disk full")) },
      notes: { list: () => Promise.resolve([]), save: ok },
      attachments: { referencesOf: () => [] },
      apiUrl: "http://127.0.0.1:3000",
      usage: { assertBelow: () => Promise.resolve() },
      seloOpsProjectId: () => null, clock: createTestClock(),
    });
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);

    // Act
    const launched = await service.launch("C--code-ledger-api", { folder: "C:/code/ledger-api", command: "Ajoute un tag", title: "Ajoute un tag", isAutoMode: false, name: "Tags" });

    // Assert
    expect(launched.sessionId).toBe("0f3c7b1e-6d2a-4c58-9a1b-2e4f6d8c0a13");
    expect(logged).toHaveBeenCalledWith("session name not recorded:", "disk full");
    logged.mockRestore();
  });

  // `project` BR-55: the hold read once the landing is marked starting, whatever the caller checked before.
  it("refuses a landing whose worktree entered a guided review since its caller's check, the mark set by then", async () => {
    // Arrange
    const ok = () => Promise.resolve();
    const entry = { worktree: "due-date", path: "C:/code/ledger-api/.claude/worktrees/due-date", sha: "a1b2c3d", status: "ready" } as ReturnType<Parameters<typeof createLaunchService>[0]["projects"]["landingEntry"]>;
    const launch = vi.fn(() => Promise.reject(new Error("not used")));
    const marks: boolean[] = [];
    const service = createLaunchService({
      trust: { assertTrusted: () => undefined, refusedByClaude: () => null },
      projects: { launchTarget: () => ({ name: "ledger-api", root: "C:/code/ledger-api" }), baseOf: () => ({ root: "C:/code/ledger-api", baseBranch: "main" }), holdsCheckout: () => true, landingEntry: () => entry, projectIdsHolding: () => [], developingSession: () => null },
      sessions: { lastExchange: notUsed, list: notUsed, one: notUsed, firstPrompt: notUsed, archive: notUsed, reply: notUsed, conversation: notUsed },
      appSettings: { isCliLaunch: () => Promise.resolve(true), read: () => Promise.resolve(undefined), sessionModel: () => Promise.resolve("opus") },
      launcher: { launch, resume: () => Promise.reject(new Error("not used")), currentSessionOf: () => Promise.resolve(null) },
      links: { saveMany: ok },
      launches: { save: ok },
      nextLaunches: { save: ok },
      parents: { save: ok, list: () => Promise.resolve([]) },
      landings: { save: ok, list: () => Promise.resolve([]) },
      orchestrators: { save: ok, list: () => Promise.resolve([]) },
      bugs: { assertFixable: () => undefined, fixLaunched: ok },
      attachments: { referencesOf: () => [] },
      names: { save: ok },
      notes: { list: () => Promise.resolve([]), save: ok },
      apiUrl: "http://127.0.0.1:3000",
      usage: { assertBelow: () => Promise.resolve() },
      guidedHolds: () => {
        marks.push(service.isLandingStarting("C--code-ledger-api", "due-date"));
        return Promise.resolve(new Set([pathKey(entry.path)]));
      },
      clock: createTestClock(),
    });

    // Act
    const landing = service.launch("C--code-ledger-api", { folder: "C:/code/ledger-api", command: "land", title: "Land", isAutoMode: true, landing: "due-date" });

    // Assert
    await expect(landing).rejects.toMatchObject({ code: "landing_guided_review" });
    expect(marks).toEqual([true]);
    expect(launch).not.toHaveBeenCalled();
    expect(service.isLandingStarting("C--code-ledger-api")).toBe(false);
  });

  // `dev-agent` BR-08: selo work for a project that has a dev agent goes under it, never a free session in its checkout.
  describe("a selo work launched with no parent", () => {
    const DEV = "77372ba5-031a-4491-ae76-b1a889c722a1";
    const recorded = { "C--WS-webapp-factory": { sessionId: DEV, predecessors: [] } };
    const work = "/selo-flow:pilot Remplace les réglages --blueprint --autonomous";

    const launchIn = async ({ state, command, extra = {}, flags = {} }: { state: unknown; command: string; extra?: object; flags?: { isDevAgent?: boolean } }) => {
      const ok = () => Promise.resolve();
      const parents = { save: vi.fn(ok), list: () => Promise.resolve([]) };
      const service = createLaunchService({
        trust: { assertTrusted: () => undefined, refusedByClaude: () => null },
        projects: { launchTarget: () => ({ name: "webapp-factory", root: "C:/WS/webapp-factory" }), baseOf: () => ({ root: "C:/WS/webapp-factory", baseBranch: "main" }), holdsCheckout: () => true, landingEntry: () => { throw new Error("not used"); }, projectIdsHolding: () => [], developingSession: () => null },
        sessions: { lastExchange: notUsed, list: notUsed, one: notUsed, firstPrompt: notUsed, archive: notUsed, reply: notUsed, conversation: notUsed },
        appSettings: { sessionModel: () => Promise.resolve("opus"), isCliLaunch: () => Promise.resolve(true), read: (key: string) => Promise.resolve(key === "devAgents" ? state : undefined) },
        launcher: { launch: () => Promise.resolve({ id: "bg-1", sessionId: "0f3c7b1e-6d2a-4c58-9a1b-2e4f6d8c0a13" }), resume: () => Promise.reject(new Error("not used")), currentSessionOf: () => Promise.resolve(null) },
        links: { saveMany: ok },
        launches: { save: ok },
        nextLaunches: { save: ok },
        parents,
        landings: { save: ok, list: () => Promise.resolve([]) },
        orchestrators: { save: ok, list: () => Promise.resolve([]) },
        bugs: { assertFixable: () => undefined, fixLaunched: ok },
        attachments: { referencesOf: () => [] },
        names: { save: ok },
        notes: { list: () => Promise.resolve([]), save: ok },
        apiUrl: "http://127.0.0.1:3000",
        usage: { assertBelow: () => Promise.resolve() },
        seloOpsProjectId: () => null, clock: createTestClock(),
      });
      await service.launch("C--WS-webapp-factory", { folder: "C:/WS/webapp-factory", command, title: "Travail", isAutoMode: true, ...extra }, flags);
      return parents.save;
    };

    it("is listed under the project's recorded dev agent", async () => {
      const save = await launchIn({ state: recorded, command: work });
      expect(save).toHaveBeenCalledWith(expect.objectContaining({ sessionId: "0f3c7b1e-6d2a-4c58-9a1b-2e4f6d8c0a13", parentId: DEV }));
    });

    it("is listed under it when a grill hands the request off to the work", async () => {
      const command = `/selo-flow:grill Trier la file — once settled, run with its answers: ${work}`;
      const save = await launchIn({ state: recorded, command });
      expect(save).toHaveBeenCalledWith(expect.objectContaining({ parentId: DEV }));
    });

    it("stays free with no dev agent recorded or no selo work, and keeps a named parent", async () => {
      expect(await launchIn({ state: undefined, command: work })).not.toHaveBeenCalled();
      expect(await launchIn({ state: recorded, command: "Explique ce module" })).not.toHaveBeenCalled();
      const named = await launchIn({ state: recorded, command: work, extra: { parentSessionId: "7d2c9e41-3a5b-4f80-9c16-b0e4a8d2f357" } });
      expect(named).toHaveBeenCalledWith(expect.objectContaining({ parentId: "7d2c9e41-3a5b-4f80-9c16-b0e4a8d2f357" }));
    });

    // The bug monitor's own prompt quotes a pilot launch call: it is no work, the monitor is no dev agent's child.
    it("stays free when the skill is only quoted in the command, as the bug monitor's instructions do", async () => {
      const command = bugMonitorInstructionsOf({ bugsDir: "C:/WS/selo-ops/.claude/local/bugs", apiUrl: "http://127.0.0.1:3000" });
      expect(command).toContain("/selo-flow:pilot");
      expect(await launchIn({ state: recorded, command })).not.toHaveBeenCalled();
    });

    it("never puts the dev agent's own launch under itself", async () => {
      expect(await launchIn({ state: recorded, command: "/selo-flow:pilot x", flags: { isDevAgent: true } })).not.toHaveBeenCalled();
    });
  });
});
