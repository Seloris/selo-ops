import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { describe, expect, it } from "vitest";
import type { Spawn } from "../../src/shared/claude.js";
import { createClaudeStopper, StopError } from "../../src/features/sessions/sessions.stopper.js";

// `session` BR-26: how a background session is stopped, read on a fake child process: never the real `claude`.

function fakeChild() {
  const emitter = new EventEmitter();
  Object.assign(emitter, { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill: () => true });
  const child = emitter as unknown as ChildProcessWithoutNullStreams;
  return { child, out: child.stdout as PassThrough, err: child.stderr as PassThrough };
}

function stopperWith(spawnImpl: Spawn, timeoutMs?: number) {
  const calls: Parameters<Spawn>[] = [];
  const spawn: Spawn = (...args) => {
    calls.push(args);
    return spawnImpl(...args);
  };
  const env = { CLAUDECODE: "1", PATH: "x" };
  return { stopper: createClaudeStopper({ bin: "claude", spawn, env, ...(timeoutMs === undefined ? {} : { timeoutMs }) }), calls };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe("createClaudeStopper", () => {
  it("runs claude stop with the job id, no shell, outside the session's environment", async () => {
    // Arrange
    const fake = fakeChild();
    const { stopper, calls } = stopperWith(() => fake.child);

    // Act
    const stopped = stopper.stop("8a34d51d");
    fake.out.write("Stopped 8a34d51d\n");
    await flush();
    fake.child.emit("exit", 0);

    // Assert
    await expect(stopped).resolves.toBeUndefined();
    const [command, args, options] = calls[0] ?? [];
    expect(command).toBe("claude");
    expect(args).toEqual(["stop", "8a34d51d"]);
    expect(options).toMatchObject({ shell: false });
    expect(options?.env).not.toHaveProperty("CLAUDECODE");
  });

  it("fails with missing-binary when claude is not found", async () => {
    // Arrange
    const fake = fakeChild();
    const { stopper } = stopperWith(() => fake.child);

    // Act
    const stopped = stopper.stop("8a34d51d");
    fake.child.emit("error", Object.assign(new Error("spawn claude ENOENT"), { code: "ENOENT" }));

    // Assert
    await expect(stopped).rejects.toBeInstanceOf(StopError);
    await expect(stopped).rejects.toMatchObject({ code: "missing-binary" });
  });

  it("fails with stop-failed and claude's words when it exits non-zero", async () => {
    // Arrange
    const fake = fakeChild();
    const { stopper } = stopperWith(() => fake.child);

    // Act
    const stopped = stopper.stop("8a34d51d");
    fake.err.write("No background session 8a34d51d\n");
    await flush();
    fake.child.emit("exit", 1);

    // Assert
    await expect(stopped).rejects.toMatchObject({ code: "stop-failed", detail: "No background session 8a34d51d" });
  });

  it("fails with timeout when claude does not return in time", async () => {
    // Arrange
    const fake = fakeChild();
    const { stopper } = stopperWith(() => fake.child, 20);

    // Act
    const stopped = stopper.stop("8a34d51d");

    // Assert
    await expect(stopped).rejects.toMatchObject({ code: "timeout" });
  });
});
