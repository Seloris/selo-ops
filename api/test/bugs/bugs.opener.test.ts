import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import { createSystemFolderOpener } from "../../src/features/bugs/bugs.opener.js";

// `bugs` FR-08: the system's file explorer, started detached on the folder alone; a fake spawn here, never a real window.
function fakeSpawn(event: "spawn" | "error") {
  const calls: { command: string; args: string[]; options: object; isUnref: boolean }[] = [];
  const spawn = (command: string, args: string[], options: { detached: boolean; stdio: "ignore" }) => {
    const call = { command, args, options, isUnref: false };
    calls.push(call);
    const child = Object.assign(new EventEmitter(), { unref: () => (call.isUnref = true) });
    setImmediate(() => child.emit(event, ...(event === "error" ? [new Error("spawn ENOENT")] : [])));
    return child;
  };
  return { spawn, calls };
}

describe("createSystemFolderOpener", () => {
  it("starts explorer.exe on Windows, detached, on the folder alone", async () => {
    // Arrange
    const fake = fakeSpawn("spawn");

    // Act
    await createSystemFolderOpener({ spawn: fake.spawn, platform: "win32" })("C:\\a b\\bugs");

    // Assert
    expect(fake.calls).toEqual([{ command: "explorer.exe", args: ["C:\\a b\\bugs"], options: { detached: true, stdio: "ignore" }, isUnref: true }]);
  });

  it("starts open on macOS and xdg-open elsewhere", async () => {
    // Arrange
    const mac = fakeSpawn("spawn");
    const linux = fakeSpawn("spawn");

    // Act
    await createSystemFolderOpener({ spawn: mac.spawn, platform: "darwin" })("/bugs");
    await createSystemFolderOpener({ spawn: linux.spawn, platform: "linux" })("/bugs");

    // Assert
    expect(mac.calls[0]!.command).toBe("open");
    expect(linux.calls[0]!.command).toBe("xdg-open");
  });

  it("rejects when the explorer cannot be started", async () => {
    // Arrange
    const fake = fakeSpawn("error");

    // Act, Assert
    await expect(createSystemFolderOpener({ spawn: fake.spawn, platform: "win32" })("C:\\bugs")).rejects.toThrow("spawn ENOENT");
  });
});
