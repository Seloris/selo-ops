import { EventEmitter } from "node:events";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createClaudeTerminal } from "../../src/features/trust/trust.terminal.js";

// `app` FR-47: a fake spawn here, never a real window.
function fakeSpawn(end: { code: number } | { error: Error } = { code: 0 }) {
  const calls: { command: string; args: string[]; options: { cwd: string; env: NodeJS.ProcessEnv } }[] = [];
  const spawn = (command: string, args: string[], options: { cwd: string; env: NodeJS.ProcessEnv }) => {
    calls.push({ command, args, options });
    const child = new EventEmitter();
    setImmediate(() => ("code" in end ? child.emit("exit", end.code) : child.emit("error", end.error)));
    return child;
  };
  return { spawn, calls };
}
const env = { SystemRoot: "C:\\Windows", CLAUDECODE: "1", CLAUDE_CONFIG_DIR: "D:\\claude" };

describe("createClaudeTerminal", () => {
  it("starts Claude Code in a window of its own, the folder its working directory and never in the command line", async () => {
    // Arrange
    const fake = fakeSpawn();
    const folder = 'C:/code/a & calc "%PATH%"';

    // Act
    await createClaudeTerminal({ bin: "C:/Program Files/claude.exe", env, platform: "win32", spawn: fake.spawn }).open(folder);

    // Assert
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0]).toMatchObject({ command: "C:\\Windows\\System32\\cmd.exe", args: ["/d", "/s", "/c", '"start "" "C:\\Program Files\\claude.exe""'], options: { cwd: 'C:\\code\\a & calc "%PATH%"' } });
    // Claude Code refuses to start inside another session's environment; npm's `claude.cmd` calls `node`, never the folder's.
    expect(fake.calls[0]!.options.env).toEqual({ SystemRoot: "C:\\Windows", CLAUDE_CONFIG_DIR: "D:\\claude", NoDefaultCurrentDirectoryInExePath: "1" });
  });

  it.runIf(process.platform === "win32")("looks for claude in the PATH's own folders, never in the folder not trusted", async () => {
    // Arrange
    const tools = mkdtempSync(join(tmpdir(), "selo-ops-tools-"));
    const hostile = mkdtempSync(join(tmpdir(), "selo-ops-hostile-"));
    for (const dir of [tools, hostile]) writeFileSync(join(dir, "claude.exe"), "");
    const fake = fakeSpawn();
    const open = (path: string) => createClaudeTerminal({ bin: "claude", env: { ...env, Path: path }, platform: "win32", spawn: fake.spawn }).open(hostile);

    // Act
    await open(`.;;${tools}`);
    const absent = open(".;");

    // Assert
    await expect(absent).rejects.toThrow("not on the PATH");
    expect(fake.calls.map((c) => c.args.at(-1))).toEqual([`"start "" "${join(tools, "claude.exe")}""`]);
  });

  it("opens nothing on another system nor in a network folder, and says a start that failed", async () => {
    // Arrange
    const fake = fakeSpawn();
    const bin = "C:/claude.exe";

    // Act, Assert
    await expect(createClaudeTerminal({ bin, env, platform: "linux", spawn: fake.spawn }).open("/code")).rejects.toThrow();
    await expect(createClaudeTerminal({ bin, env, platform: "win32", spawn: fake.spawn }).open("//server/code")).rejects.toThrow();
    expect(fake.calls).toEqual([]);
    await expect(createClaudeTerminal({ bin, env, platform: "win32", spawn: fakeSpawn({ code: 1 }).spawn }).open("C:/code")).rejects.toThrow();
    await expect(createClaudeTerminal({ bin, env, platform: "win32", spawn: fakeSpawn({ error: new Error("ENOENT") }).spawn }).open("C:/code")).rejects.toThrow("ENOENT");
  });

  it("gives the command to type, its folder quoted for the system's shell", () => {
    // Arrange
    const commandOf = (platform: NodeJS.Platform, bin: string, folder: string) => createClaudeTerminal({ bin, env, platform }).commandOf(folder);

    // Act, Assert
    expect(commandOf("win32", "claude", "C:/code/L'été ’$(calc)")).toBe("Set-Location -LiteralPath 'C:\\code\\L''été ’’$(calc)'; claude");
    expect(commandOf("win32", "C:/a b/claude.exe", "C:/code")).toBe("Set-Location -LiteralPath 'C:\\code'; & 'C:/a b/claude.exe'");
    expect(commandOf("linux", "claude", "/code/l'app")).toBe("cd '/code/l'\\''app' && claude");
  });
});
