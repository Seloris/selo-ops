import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { describe, expect, it } from "vitest";
import { createClaudeLauncher, launchArgsOf, LaunchError, remoteControlNameOf, resumeArgsOf } from "../../src/features/launches/launches.launcher.js";
import type { Spawn } from "../../src/shared/claude.js";

// `session` BR-24: how a session is started, read on a fake child process: never the real `claude`.

function fakeChild() {
  const emitter = new EventEmitter();
  Object.assign(emitter, { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill: () => true });
  const child = emitter as unknown as ChildProcessWithoutNullStreams;
  return { child, out: child.stdout as PassThrough, err: child.stderr as PassThrough };
}

// Claude Code's job folders, a temporary one: never the person's.
function jobsDirWith(jobs: Record<string, object> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "selo-jobs-"));
  for (const [jobId, state] of Object.entries(jobs)) {
    mkdirSync(join(dir, jobId));
    writeFileSync(join(dir, jobId, "state.json"), JSON.stringify(state));
  }
  return dir;
}

function launcherWith(spawnImpl: Spawn, timeoutMs?: number, jobsDir = jobsDirWith()) {
  const calls: Parameters<Spawn>[] = [];
  const spawn: Spawn = (...args) => {
    calls.push(args);
    return spawnImpl(...args);
  };
  const env = { CLAUDECODE: "1", PATH: "x" };
  return { launcher: createClaudeLauncher({ bin: "claude", jobsDir, spawn, env, apiUrl: API_URL, ...(timeoutMs === undefined ? {} : { timeoutMs }) }), calls };
}

const API_URL = "http://127.0.0.1:3900";
const SESSION_ID = "7aabf2db-6d2a-4c58-9a1b-2e4f6d8c0a13";
const input = { cwd: "C:/code/ledger-api", name: "ledger-api · Ajoute un tag", command: "/selo-flow:pilot Ajoute un tag", isAutoMode: false, model: null };
// What `claude --bg` prints on stdout, as measured on Claude Code 2.1.325: the job id, then hints.
const PRINTED = "backgrounded · 7aabf2db\n  claude agents             list sessions\n  claude attach 7aabf2db    open in this terminal\n  claude logs 7aabf2db      show recent output\n  claude stop 7aabf2db      stop this session\n";
// Claude Code keeps a background session in the folder it starts in, instead of a worktree of its own (`session` BR-24).
const NO_ISOLATION = '{"worktree":{"bgIsolation":"none"}}';
const flush = () => new Promise((resolve) => setImmediate(resolve));

describe("launchArgsOf", () => {
  it("starts in the background with Remote Control named, in the folder itself, the command last, no session id (Claude Code gives it)", () => {
    // Act
    const args = launchArgsOf(input);

    // Assert
    expect(args).toEqual(["--bg", "--remote-control", "ledger-api · Ajoute un tag", "--settings", NO_ISOLATION, "/selo-flow:pilot Ajoute un tag"]);
  });

  it("adds Claude Code's auto mode with « Mode auto »", () => {
    // Act
    const args = launchArgsOf({ ...input, isAutoMode: true });

    // Assert
    expect(args).toEqual(["--bg", "--remote-control", "ledger-api · Ajoute un tag", "--settings", NO_ISOLATION, "--permission-mode", "auto", "/selo-flow:pilot Ajoute un tag"]);
  });

  it("starts « Claude Code brut » in bypass mode, selo-flow off and the bypass warning skipped, « Mode auto » ignored", () => {
    // Act
    const args = launchArgsOf({ ...input, command: "Ajoute un tag", isAutoMode: true, isRaw: true });

    // Assert
    const raw = '{"worktree":{"bgIsolation":"none"},"enabledPlugins":{"selo-flow@selo":false},"skipDangerousModePermissionPrompt":true}';
    expect(args).toEqual(["--bg", "--remote-control", "ledger-api · Ajoute un tag", "--settings", raw, "--permission-mode", "bypassPermissions", "Ajoute un tag"]);
  });
});

describe("launchArgsOf with a model", () => {
  it("names the model before the command, and none for « Selon Claude Code »", () => {
    // Act
    const args = launchArgsOf({ ...input, model: "sonnet" });

    // Assert
    expect(args).toEqual(["--bg", "--remote-control", "ledger-api · Ajoute un tag", "--settings", NO_ISOLATION, "--model", "sonnet", "/selo-flow:pilot Ajoute un tag"]);
    expect(launchArgsOf(input)).not.toContain("--model");
  });
});

describe("launchArgsOf with an effort", () => {
  it("names the effort before the command, and none by default (`session` BR-50)", () => {
    // Act
    const args = launchArgsOf({ ...input, model: "sonnet", effort: "xhigh" });

    // Assert
    expect(args).toEqual(["--bg", "--remote-control", "ledger-api · Ajoute un tag", "--settings", NO_ISOLATION, "--model", "sonnet", "--effort", "xhigh", "/selo-flow:pilot Ajoute un tag"]);
    expect(launchArgsOf(input)).not.toContain("--effort");
  });
});

describe("launchArgsOf with disallowed tools", () => {
  it("refuses the tools in one argument, so that the variadic option never swallows the command, and names none by default", () => {
    // Act
    const args = launchArgsOf({ ...input, disallowedTools: ["Edit", "Write"] });

    // Assert
    expect(args).toEqual(["--bg", "--remote-control", "ledger-api · Ajoute un tag", "--settings", NO_ISOLATION, "--disallowedTools=Edit,Write", "/selo-flow:pilot Ajoute un tag"]);
    expect(launchArgsOf(input).some((arg) => arg.startsWith("--disallowedTools"))).toBe(false);
  });
});

describe("resumeArgsOf", () => {
  it("never names a model: a resume keeps the session's own (`session` BR-50)", () => {
    // Act / Assert
    expect(resumeArgsOf({ sessionId: SESSION_ID, prompt: "Continue" })).toEqual(["--bg", "--resume", SESSION_ID, "Continue"]);
  });
});

describe("remoteControlNameOf", () => {
  it("names the session after the project and the request", () => {
    // Act
    const name = remoteControlNameOf("ledger-api", "Ajoute un tag");

    // Assert
    expect(name).toBe("ledger-api · Ajoute un tag");
  });

  it("cuts the request to 40 characters, on one line", () => {
    // Act
    const name = remoteControlNameOf("ledger-api", "Ajoute une date d'échéance\n  optionnelle aux tâches, triée par défaut");

    // Assert
    const request = name.slice("ledger-api · ".length);
    expect(request.length).toBeLessThanOrEqual(40);
    expect(request.startsWith("Ajoute une date d'échéance optionnel")).toBe(true);
    expect(request.endsWith("…")).toBe(true);
    expect(request).not.toContain("\n");
  });
});

describe("createClaudeLauncher", () => {
  it("runs claude in the folder, no shell, outside the session's environment, and returns the printed job id with the job's session id", async () => {
    // Arrange
    const fake = fakeChild();
    const jobsDir = jobsDirWith({ "7aabf2db": { state: "working", sessionId: SESSION_ID, providerEnv: { SECRET: "x" } } });
    const { launcher, calls } = launcherWith(() => fake.child, undefined, jobsDir);

    // Act
    const launched = launcher.launch(input);
    fake.out.write(PRINTED);
    await flush();
    fake.child.emit("exit", 0);

    // Assert
    expect(await launched).toEqual({ id: "7aabf2db", sessionId: SESSION_ID });
    const [command, args, options] = calls[0] ?? [];
    expect(command).toBe("claude");
    expect(args).toEqual(launchArgsOf(input));
    expect(options).toMatchObject({ cwd: "C:/code/ledger-api", shell: false });
    expect(options?.env).not.toHaveProperty("CLAUDECODE");
    // `session` BR-76: the selo plugin's tools proxy reaches this API.
    expect(options?.env).toMatchObject({ SELO_OPS_URL: API_URL, PATH: "x" });
  });

  it("reads the id printed after the exit", async () => {
    // Arrange
    const fake = fakeChild();
    const { launcher } = launcherWith(() => fake.child);

    // Act
    const launched = launcher.launch(input);
    fake.child.emit("exit", 0);
    fake.out.end("backgrounded · bg-late\n");

    // Assert
    expect(await launched).toEqual({ id: "bg-late", sessionId: null });
  });

  it("returns no session id when the job's state file is missing or holds no session id", async () => {
    // Arrange
    const missing = fakeChild();
    const odd = fakeChild();
    const jobsDir = jobsDirWith({ odd00001: { state: "working", sessionId: "../not-a-session" } });

    // Act
    const first = launcherWith(() => missing.child, undefined, jobsDir).launcher.launch(input);
    missing.out.end("backgrounded · gone0001\n");
    missing.child.emit("exit", 0);
    const second = launcherWith(() => odd.child, undefined, jobsDir).launcher.launch(input);
    odd.out.end("backgrounded · odd00001\n");
    odd.child.emit("exit", 0);

    // Assert
    expect(await first).toEqual({ id: "gone0001", sessionId: null });
    expect(await second).toEqual({ id: "odd00001", sessionId: null });
  });

  it("never reads a job folder outside Claude Code's jobs", async () => {
    // Arrange
    const fake = fakeChild();
    const root = mkdtempSync(join(tmpdir(), "selo-claude-"));
    mkdirSync(join(root, "jobs"));
    mkdirSync(join(root, "escape"));
    writeFileSync(join(root, "escape", "state.json"), JSON.stringify({ sessionId: SESSION_ID }));
    const { launcher } = launcherWith(() => fake.child, undefined, join(root, "jobs"));

    // Act
    const launched = launcher.launch(input);
    fake.out.end("backgrounded · ../escape\n");
    fake.child.emit("exit", 0);

    // Assert
    expect(await launched).toEqual({ id: "../escape", sessionId: null });
  });

  it("returns no id when claude prints no backgrounded line", async () => {
    // Arrange
    const fake = fakeChild();
    const { launcher } = launcherWith(() => fake.child);

    // Act
    const launched = launcher.launch(input);
    fake.out.end("Started in the background.\n");
    fake.child.emit("exit", 0);

    // Assert
    expect(await launched).toEqual({ id: null, sessionId: null });
  });

  it("fails with missing-binary when claude is not found", async () => {
    // Arrange
    const fake = fakeChild();
    const { launcher } = launcherWith(() => fake.child);

    // Act
    const launched = launcher.launch(input);
    fake.child.emit("error", Object.assign(new Error("spawn claude ENOENT"), { code: "ENOENT" }));

    // Assert
    await expect(launched).rejects.toBeInstanceOf(LaunchError);
    await expect(launched).rejects.toMatchObject({ code: "missing-binary" });
  });

  it("fails with launch-failed and claude's error when it exits non-zero", async () => {
    // Arrange
    const fake = fakeChild();
    const { launcher } = launcherWith(() => fake.child);

    // Act
    const launched = launcher.launch(input);
    fake.err.write("Not logged in\n");
    await flush();
    fake.child.emit("exit", 1);

    // Assert
    await expect(launched).rejects.toMatchObject({ code: "launch-failed", detail: "Not logged in" });
  });

  it("fails with timeout when claude does not return in time", async () => {
    // Arrange
    const fake = fakeChild();
    const { launcher } = launcherWith(() => fake.child, 20);

    // Act
    const launched = launcher.launch(input);

    // Assert
    await expect(launched).rejects.toMatchObject({ code: "timeout" });
  });
});

// `session` BR-29: a reply resumes the session under its own id: `--bg --resume {id} {prompt}`, no other option.
describe("resume", () => {
  const reply = { cwd: "C:/code/ledger-api", sessionId: SESSION_ID, prompt: "Oui, commit" };

  it("resumes the session in its folder with exactly --bg --resume {id} {prompt}, the prompt one argument, no shell", async () => {
    // Arrange
    const fake = fakeChild();
    const jobsDir = jobsDirWith({ "4c1d9e02": { state: "working", sessionId: SESSION_ID } });
    const { launcher, calls } = launcherWith(() => fake.child, undefined, jobsDir);

    // Act
    const resumed = launcher.resume({ ...reply, prompt: "Continue; rm -rf / && echo \"$HOME\"" });
    fake.out.end("backgrounded · 4c1d9e02\n");
    fake.child.emit("exit", 0);

    // Assert
    expect(await resumed).toEqual({ id: "4c1d9e02", sessionId: SESSION_ID });
    const [command, args, options] = calls[0] ?? [];
    expect(command).toBe("claude");
    expect(args).toEqual(["--bg", "--resume", SESSION_ID, "Continue; rm -rf / && echo \"$HOME\""]);
    expect(options).toMatchObject({ cwd: "C:/code/ledger-api", shell: false });
    expect(options?.env).toMatchObject({ SELO_OPS_URL: API_URL });
  });

  it("returns the copy's session id when Claude Code started the job under another id", async () => {
    // Arrange
    const fake = fakeChild();
    const copyId = "9e8d7c6b-1a2b-4c3d-8e9f-0a1b2c3d4e5f";
    const jobsDir = jobsDirWith({ copy0001: { state: "working", sessionId: copyId } });
    const { launcher } = launcherWith(() => fake.child, undefined, jobsDir);

    // Act
    const resumed = launcher.resume(reply);
    fake.out.end("backgrounded · copy0001\n");
    fake.child.emit("exit", 0);

    // Assert
    expect(await resumed).toEqual({ id: "copy0001", sessionId: copyId });
  });

  it("fails with launch-failed and claude's error when it exits non-zero", async () => {
    // Arrange
    const fake = fakeChild();
    const { launcher } = launcherWith(() => fake.child);

    // Act
    const resumed = launcher.resume(reply);
    fake.err.write("No conversation found\n");
    await flush();
    fake.child.emit("exit", 1);

    // Assert
    await expect(resumed).rejects.toMatchObject({ code: "launch-failed", detail: "No conversation found" });
  });
});

// `bug-monitor` BR-10: after a `/clear`, the job goes on under the session it names as `resumeSessionId`.
describe("currentSessionOf", () => {
  const clearedId = "270e7e33-fa0a-41c7-9158-b763361eb090";
  const neverSpawn: Spawn = () => {
    throw new Error("no claude");
  };

  it("gives the job's current session, else the one it started with", async () => {
    // Arrange
    const jobsDir = jobsDirWith({ cleared01: { sessionId: SESSION_ID, resumeSessionId: clearedId }, plain001: { sessionId: SESSION_ID } });
    const { launcher } = launcherWith(neverSpawn, undefined, jobsDir);

    // Act
    const cleared = await launcher.currentSessionOf("cleared01");
    const plain = await launcher.currentSessionOf("plain001");

    // Assert
    expect(cleared).toBe(clearedId);
    expect(plain).toBe(SESSION_ID);
  });

  it("gives none for a missing job, a malformed id, or a job id outside Claude Code's jobs", async () => {
    // Arrange
    const jobsDir = jobsDirWith({ odd00001: { sessionId: SESSION_ID, resumeSessionId: "--dangerous" } });
    const { launcher } = launcherWith(neverSpawn, undefined, jobsDir);

    // Act
    const answers = await Promise.all(["missing1", "odd00001", "../escape"].map((jobId) => launcher.currentSessionOf(jobId)));

    // Assert
    expect(answers).toEqual([null, SESSION_ID, null]);
  });
});
