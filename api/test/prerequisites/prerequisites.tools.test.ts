import { execFileSync } from "node:child_process";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPrerequisiteTools } from "../../src/features/prerequisites/prerequisites.tools.js";
import type { Spawn } from "../../src/shared/claude.js";

// `project` BR-67: the real reader of git's identity, on a temporary configuration and home; Claude Code's program is a fake
// child process, never the real one.

const neverSpawned: Spawn = () => {
  throw new Error("claude must not run here");
};

function machine(globalConfig: string) {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), "selo-ops-identity-")));
  const file = join(home, "gitconfig");
  writeFileSync(file, globalConfig);
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: home, USERPROFILE: home, GIT_CONFIG_GLOBAL: file, GIT_CONFIG_NOSYSTEM: "1", GIT_CEILING_DIRECTORIES: tmpdir() };
  for (const key of ["GIT_AUTHOR_NAME", "GIT_AUTHOR_EMAIL", "GIT_COMMITTER_NAME", "GIT_COMMITTER_EMAIL", "EMAIL", "GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE"]) delete env[key];
  const folder = (name: string) => {
    const path = join(home, name);
    mkdirSync(path);
    return path;
  };
  return {
    home,
    folder,
    repo: (name: string, config: Record<string, string> = {}) => {
      const path = folder(name);
      execFileSync("git", ["init", "-q"], { cwd: path, env });
      for (const [key, value] of Object.entries(config)) execFileSync("git", ["config", key, value], { cwd: path, env });
      return path;
    },
    tools: (gitBin?: string) => createPrerequisiteTools({ bin: "claude", spawn: neverSpawned, env, home, ...(gitBin === undefined ? {} : { gitBin }) }),
  };
}

const SET = { isFound: true, hasName: true, hasEmail: true };

describe("gitIdentity", () => {
  it.each([
    ["both", "[user]\n\tname = Ada\n\temail = ada@example.com\n", SET],
    ["no email", "[user]\n\tname = Ada\n", { ...SET, hasEmail: false }],
    ["no name", "[user]\n\temail = ada@example.com\n", { ...SET, hasName: false }],
    ["an empty name", "[user]\n\tname =\n\temail = ada@example.com\n", { ...SET, hasName: false }],
    ["an author alone, no committer", "[author]\n\tname = Ada\n\temail = ada@example.com\n", { isFound: true, hasName: false, hasEmail: false }],
    ["an author and a committer, no user", "[author]\n\tname = Ada\n\temail = ada@example.com\n[committer]\n\tname = Ada\n\temail = ada@example.com\n", SET],
    ["neither", "", { isFound: true, hasName: false, hasEmail: false }],
  ])("reads %s from the person's configuration, in their home as in a folder", async (_, config, expected) => {
    // Arrange
    const { tools, folder } = machine(config);

    // Act
    const read = [await tools().gitIdentity(null), await tools().gitIdentity(folder("plain"))];

    // Assert
    expect(read).toEqual([expected, expected]);
  });

  it("reads a repository's own identity in it alone", async () => {
    // Arrange
    const { tools, repo } = machine("");
    const own = repo("own", { "user.name": "Ada", "user.email": "ada@example.com" });

    // Act, Assert
    expect(await tools().gitIdentity(own)).toEqual(SET);
    expect(await tools().gitIdentity(null)).toEqual({ isFound: true, hasName: false, hasEmail: false });
  });

  it("counts a conditional identity as set for a folder not a repository yet, and as git resolves it in a repository", async () => {
    // Arrange
    const { tools, home, folder, repo } = machine("");
    writeFileSync(join(home, "work.gitconfig"), "[user]\n\tname = Ada\n\temail = ada@example.com\n");
    const inside = repo("work");
    const outside = repo("other");
    writeFileSync(join(home, "gitconfig"), `[includeIf "gitdir/i:${inside.replace(/\\/g, "/")}/"]\n\tpath = work.gitconfig\n`);

    // Act
    const read = await Promise.all([tools().gitIdentity(null), tools().gitIdentity(folder("plain")), tools().gitIdentity(inside), tools().gitIdentity(outside)]);

    // Assert
    expect(read).toEqual([SET, SET, SET, { isFound: true, hasName: false, hasEmail: false }]);
  });

  it("tells git not found", async () => {
    // Arrange
    const { tools, home } = machine("");

    // Act, Assert
    expect(await tools(join(home, "no-git")).gitIdentity(null)).toEqual({ isFound: false, hasName: false, hasEmail: false });
  });

  it("fails on a name git refuses though it is set, never read as missing", async () => {
    // Arrange
    const { tools } = machine('[user]\n\tname = "<>"\n\temail = ada@example.com\n');

    // Act, Assert
    await expect(tools().gitIdentity(null)).rejects.toMatchObject({ code: "git_failed" });
  });

  it("fails on a configuration git cannot read, never read as an identity missing", async () => {
    // Arrange
    const { tools } = machine("[user\n");

    // Act, Assert
    await expect(tools().gitIdentity(null)).rejects.toMatchObject({ code: "git_failed" });
  });
});

describe("Claude Code's program", () => {
  afterEach(() => void vi.useRealTimers());

  const withChild = (settle: (child: ChildProcessWithoutNullStreams) => void, installTimeoutMs = 5_000) => {
    const calls: Parameters<Spawn>[] = [];
    const spawn: Spawn = (...args) => {
      calls.push(args);
      const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill: () => true }) as unknown as ChildProcessWithoutNullStreams;
      setImmediate(() => settle(child));
      return child;
    };
    return { calls, tools: createPrerequisiteTools({ bin: "C:/bin/claude.exe", spawn, env: { CLAUDECODE: "1" }, installTimeoutMs }) };
  };
  const exit = (code: number) => (child: ChildProcessWithoutNullStreams) => void child.emit("exit", code);
  const fail = (code: string) => (child: ChildProcessWithoutNullStreams) => void child.emit("error", Object.assign(new Error(code), { code }));

  it.each<[string, (child: ChildProcessWithoutNullStreams) => void, boolean]>([
    ["found when it answers", exit(0), true],
    ["found when it answers badly", exit(1), true],
    ["not found when absent", fail("ENOENT"), false],
    ["not found when it cannot be started", fail("EPERM"), false],
  ])("is %s", async (_, settle, expected) => {
    // Arrange
    const { calls, tools } = withChild(settle);

    // Act, Assert
    expect(await tools.hasClaude()).toBe(expected);
    expect(calls.map(([bin, args]) => [bin, args])).toEqual([["C:/bin/claude.exe", ["--version"]]]);
  });

  it("is found when it does not answer in time", async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { tools } = withChild(() => {});

    // Act
    const found = tools.hasClaude();
    await vi.advanceTimersByTimeAsync(10_000);

    // Assert
    expect(await found).toBe(true);
  });

  it("runs a plugin command with no shell, from the temporary folder, outside any session's environment", async () => {
    // Arrange
    const { calls, tools } = withChild(exit(0));

    // Act
    const run = await tools.runPluginCommand(["install", "selo-flow@selo", "--scope", "user"]);

    // Assert
    expect(run.exitCode).toBe(0);
    expect(calls[0]?.[1]).toEqual(["plugin", "install", "selo-flow@selo", "--scope", "user"]);
    expect(calls[0]?.[2]).toMatchObject({ cwd: tmpdir(), shell: false });
    expect(calls[0]?.[2].env).toEqual({});
  });

  it("gives up on a plugin command that does not return", async () => {
    // Arrange
    const { tools } = withChild(() => {}, 20);

    // Act, Assert
    await expect(tools.runPluginCommand(["install", "selo-flow@selo"])).rejects.toMatchObject({ code: "timeout" });
  });
});
