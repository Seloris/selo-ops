import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import { createDesktopRestarter } from "../../src/features/builds/builds.restarter.js";

// `app` FR-29: the desktop app's program started detached with its restart command; a fake spawn here, never the real exe.
function fakeSpawn(event: "spawn" | "error") {
  const calls: { command: string; args: string[]; options: object; isUnref: boolean }[] = [];
  const spawn = (command: string, args: string[], options: { detached: boolean; stdio: "ignore"; windowsHide: boolean }) => {
    const call = { command, args, options, isUnref: false };
    calls.push(call);
    const child = Object.assign(new EventEmitter(), { unref: () => (call.isUnref = true) });
    setImmediate(() => child.emit(event, ...(event === "error" ? [new Error("spawn ENOENT")] : [])));
    return child;
  };
  return { spawn, calls };
}

describe("createDesktopRestarter", () => {
  it("starts the desktop app's program with --restart, detached and hidden", async () => {
    // Arrange
    const fake = fakeSpawn("spawn");

    // Act
    await createDesktopRestarter({ exe: "C:\\Program Files\\Selo Ops\\selo-ops.exe", spawn: fake.spawn })();

    // Assert
    expect(fake.calls).toEqual([
      { command: "C:\\Program Files\\Selo Ops\\selo-ops.exe", args: ["--restart"], options: { detached: true, stdio: "ignore", windowsHide: true }, isUnref: true },
    ]);
  });

  it("rejects when the program cannot be started", async () => {
    // Arrange
    const fake = fakeSpawn("error");

    // Act, Assert
    await expect(createDesktopRestarter({ exe: "selo-ops.exe", spawn: fake.spawn })()).rejects.toThrow("spawn ENOENT");
  });
});
