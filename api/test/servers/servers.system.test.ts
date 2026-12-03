import { spawn, type ChildProcess } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";
import { createSystem } from "../../src/features/servers/servers.system.js";

// The machine's own lookup, on a server of this test only: a `node -e` listening on a port the system picks.
const SERVER = "require('node:net').createServer().listen(0, '127.0.0.1', function () { console.log(this.address().port); }); // selo-ops-system-test";

let child: ChildProcess | null = null;
afterEach(() => {
  if (child?.exitCode === null) child.kill();
  child = null;
});

const startServer = () =>
  new Promise<{ pid: number; port: number }>((done, fail) => {
    child = spawn(process.execPath, ["-e", SERVER], { stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
    child.stdout?.once("data", (data: Buffer) => done({ pid: child?.pid ?? 0, port: Number(String(data).trim()) }));
    child.once("error", fail);
  });

describe.runIf(process.platform === "win32")("createSystem on Windows", { timeout: 60_000 }, () => {
  it("finds the process listening on a port, tells it answers, and stops it", async () => {
    // Arrange
    const system = createSystem();
    const { pid, port } = await startServer();

    // Act
    const listeners = await system.listeners([port]);
    const answers = await system.answers(port);
    const isNodeRunning = await system.isRunning({ processName: "node" });
    await system.killTree(pid);
    await new Promise((done) => setTimeout(done, 500));
    const answersAfter = await system.answers(port);

    // Assert
    expect(listeners).toEqual([expect.objectContaining({ port, pid, name: "node.exe" })]);
    expect(listeners[0]?.commandLine).toContain("selo-ops-system-test");
    expect(answers).toBe(true);
    expect(isNodeRunning).toBe(true);
    expect(answersAfter).toBe(false);
  });
});
