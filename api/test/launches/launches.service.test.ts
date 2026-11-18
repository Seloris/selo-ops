import { describe, expect, it, vi } from "vitest";
import type { SessionLauncher } from "../../src/features/launches/launches.launcher.js";
import { createLaunchService } from "../../src/features/launches/launches.service.js";
import { createTestClock } from "../setup.js";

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
      projects: { launchTarget: () => ({ name: "ledger-api", root: "C:/code/ledger-api" }), holdsCheckout: () => true, landingEntry: () => { throw new Error("not used"); } },
      sessions: { lastExchange: () => Promise.reject(new Error("not used")) },
      appSettings: { isCliLaunch: () => Promise.resolve(true) },
      launcher,
      links: { saveMany: ok },
      launches: { save: ok },
      nextLaunches: { save: ok },
      parents: { save: () => Promise.reject(new Error("disk full")) },
      landings: { save: ok },
      orchestrators: { save: ok },
      bugs: { assertFixable: () => undefined, fixLaunched: ok, fixParent: () => Promise.resolve(null) },
      names: { save: ok },
      apiUrl: "http://127.0.0.1:3000",
      clock: createTestClock(),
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
      projects: { launchTarget: () => ({ name: "ledger-api", root: "C:/code/ledger-api" }), holdsCheckout: () => true, landingEntry: () => { throw new Error("not used"); } },
      sessions: { lastExchange: () => Promise.reject(new Error("not used")) },
      appSettings: { isCliLaunch: () => Promise.resolve(true) },
      launcher: { launch: () => Promise.resolve({ id: "bg-1234", sessionId: "0f3c7b1e-6d2a-4c58-9a1b-2e4f6d8c0a13" }), resume: () => Promise.reject(new Error("not used")), currentSessionOf: () => Promise.resolve(null) },
      links: { saveMany: ok },
      launches: { save: ok },
      nextLaunches: { save: ok },
      parents: { save: ok },
      landings: { save: ok },
      orchestrators: { save: () => Promise.reject(new Error("disk full")) },
      bugs: { assertFixable: () => undefined, fixLaunched: ok, fixParent: () => Promise.resolve(null) },
      names: { save: ok },
      apiUrl: "http://127.0.0.1:3000",
      clock: createTestClock(),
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
      projects: { launchTarget: () => ({ name: "ledger-api", root: "C:/code/ledger-api" }), holdsCheckout: () => true, landingEntry: () => { throw new Error("not used"); } },
      sessions: { lastExchange: () => Promise.reject(new Error("not used")) },
      appSettings: { isCliLaunch: () => Promise.resolve(true) },
      launcher: { launch: () => Promise.resolve({ id: "bg-1234", sessionId: "0f3c7b1e-6d2a-4c58-9a1b-2e4f6d8c0a13" }), resume: () => Promise.reject(new Error("not used")), currentSessionOf: () => Promise.resolve(null) },
      links: { saveMany: ok },
      launches: { save: ok },
      nextLaunches: { save: ok },
      parents: { save: ok },
      landings: { save: ok },
      orchestrators: { save: ok },
      names: { save: () => Promise.reject(new Error("disk full")) },
      apiUrl: "http://127.0.0.1:3000",
      clock: createTestClock(),
    });
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);

    // Act
    const launched = await service.launch("C--code-ledger-api", { folder: "C:/code/ledger-api", command: "Ajoute un tag", title: "Ajoute un tag", isAutoMode: false, name: "Tags" });

    // Assert
    expect(launched.sessionId).toBe("0f3c7b1e-6d2a-4c58-9a1b-2e4f6d8c0a13");
    expect(logged).toHaveBeenCalledWith("session name not recorded:", "disk full");
    logged.mockRestore();
  });
});
