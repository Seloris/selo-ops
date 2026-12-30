import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { sql } from "drizzle-orm";
import { createFrameProxies, type FrameProxies } from "../src/features/apps/apps.proxy.js";
import { createApp } from "../src/app.js";
import type { PushReach } from "../src/features/projects/projects.push.js";
import { migrateDatabase, openDatabase, type Database } from "../src/db/client.js";
import type { Transcriber } from "../src/features/dictation/dictation.transcriber.js";
import type { FolderOpener } from "../src/features/bugs/bugs.opener.js";
import type { ApiRestarter } from "../src/features/builds/builds.restarter.js";
import type { BackgroundJob, LaunchInput, ResumeInput, SessionLauncher } from "../src/features/launches/launches.launcher.js";
import type { Pusher } from "../src/features/push/push.pusher.js";
import type { QuestionRunner, RunInput, RunResult } from "../src/features/questions/questions.runner.js";
import type { ClaudeStatusFile } from "../src/features/sessions/sessions.links.js";
import type { SessionStopper } from "../src/features/sessions/sessions.stopper.js";
import type { PendingFile, ProjectFileInput, SessionFile } from "../src/features/sessions/sessions.export.js";
import type { RunningStatusFile } from "../src/features/sessions/sessions.outside.js";
import type { GitIdentity, PrerequisiteTools } from "../src/features/prerequisites/prerequisites.tools.js";
import type { ClaudeRun } from "../src/shared/claude.js";
import type { ClaudeTerminal } from "../src/features/trust/trust.terminal.js";
import type { UsageReader } from "../src/features/usage/usage.reader.js";
import type { UsageQuotas } from "../src/features/usage/usage.schema.js";
import type { Clock } from "../src/shared/clock.js";
import type { RunManifest, ServerRunner } from "../src/features/servers/servers.runner.js";
import type { ListeningProcess, SeenTarget, ServerSystem } from "../src/features/servers/servers.system.js";
import { rootKeyOf } from "./factories.js";

const EPOCH = "2026-01-01T00:00:00.000Z";

export interface TestClock extends Clock {
  set(iso: string): void;
}

export function createTestClock(): TestClock {
  let current = new Date(EPOCH);
  return {
    now: () => current,
    set: (iso) => {
      current = new Date(iso);
    },
  };
}

// The ops export the API reads: a temporary folder per test file, emptied by reset().
function createOpsDir() {
  const dir = mkdtempSync(join(tmpdir(), "selo-ops-test-"));
  const write = (sub: string, name: string, content: string) => {
    mkdirSync(join(dir, sub), { recursive: true });
    writeFileSync(join(dir, sub, name), content);
  };
  const seed = {
    session: (file: SessionFile) => write("sessions", `${file.sessionId}.json`, JSON.stringify(file)),
    project: (file: ProjectFileInput) => write("projects", `${rootKeyOf(file.root)}.json`, JSON.stringify(file)),
    // `session` BR-30: a wait the selo-feed hook writes; BR-32: the phone mode Selo Ops writes, here as raw text.
    pending: (file: PendingFile) => write("pending", `${file.stamp}.json`, JSON.stringify(file)),
    // The hook's own removal of its wait: answered, released or past its deadline.
    unpending: (stamp: string) => rmSync(join(dir, "pending", `${stamp}.json`), { force: true }),
    remote: (content: string) => write(".", "remote.json", content),
    answer: (stamp: string, content: string) => write("answers", `${stamp}.json`, content),
    raw: (sub: "sessions" | "projects" | "pending", name: string, content: string) => write(sub, name, content),
  };
  // What Selo Ops wrote into the export's folder: an answer (null when none), the names in `answers/`, `remote.json` (null when none).
  const written = {
    answer: (stamp: string): unknown => (existsSync(join(dir, "answers", `${stamp}.json`)) ? JSON.parse(readFileSync(join(dir, "answers", `${stamp}.json`), "utf8")) : null),
    answerNames: () => (existsSync(join(dir, "answers")) ? readdirSync(join(dir, "answers")) : []),
    remote: (): unknown => (existsSync(join(dir, "remote.json")) ? JSON.parse(readFileSync(join(dir, "remote.json"), "utf8")) : null),
    names: () => readdirSync(dir),
  };
  const clear = () => {
    for (const name of readdirSync(dir)) rmSync(join(dir, name), { recursive: true, force: true });
  };
  return { dir, seed, written, clear };
}

// Claude Code's status files of running processes: another temporary folder, emptied by reset().
function createStatusDir() {
  const dir = mkdtempSync(join(tmpdir(), "selo-ops-status-"));
  const raw = (name: string, content: string) => writeFileSync(join(dir, name), content);
  const clear = () => {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    mkdirSync(dir);
  };
  return {
    dir,
    raw,
    status: (file: ClaudeStatusFile) => raw(`${file.sessionId}.json`, JSON.stringify(file)),
    running: (file: RunningStatusFile) => raw(`${file.pid}-${file.sessionId}.json`, JSON.stringify(file)),
    clear,
  };
}

// Claude Code's transcripts, one folder per session folder, and the folders the sessions run in: other temporary folders.
function createClaudeProjectsDir() {
  const dir = mkdtempSync(join(tmpdir(), "selo-ops-projects-"));
  const transcript = (folderName: string, sessionId: string, lines: unknown[], modifiedAt?: string) => {
    mkdirSync(join(dir, folderName), { recursive: true });
    const path = join(dir, folderName, `${sessionId}.jsonl`);
    writeFileSync(path, lines.map((l) => (typeof l === "string" ? l : JSON.stringify(l))).join("\n") + "\n");
    if (modifiedAt) utimesSync(path, new Date(modifiedAt), new Date(modifiedAt));
    return path;
  };
  const clear = () => {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    mkdirSync(dir);
  };
  return { dir, transcript, clear };
}

// Folders a session outside selo runs in: a repository (a `.git` folder), a worktree (a `.git` file), or no repository.
function createCodeDir() {
  const dir = mkdtempSync(join(tmpdir(), "selo-ops-code-"));
  const folder = (name: string) => {
    const path = join(dir, name);
    mkdirSync(path, { recursive: true });
    return path;
  };
  const repo = (name: string, branch = "main") => {
    const path = folder(name);
    mkdirSync(join(path, ".git"), { recursive: true });
    writeFileSync(join(path, ".git", "HEAD"), `ref: refs/heads/${branch}\n`);
    return path;
  };
  const worktree = (repoPath: string, name: string, branch: string) => {
    const path = folder(name);
    const gitDir = join(repoPath, ".git", "worktrees", name);
    mkdirSync(gitDir, { recursive: true });
    writeFileSync(join(gitDir, "HEAD"), `ref: refs/heads/${branch}\n`);
    writeFileSync(join(gitDir, "commondir"), "../..\n");
    writeFileSync(join(gitDir, "gitdir"), `${path}/.git\n`);
    writeFileSync(join(path, ".git"), `gitdir: ${gitDir}\n`);
    return path;
  };
  const clear = () => {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    mkdirSync(dir);
  };
  return { dir, folder, repo, worktree, clear };
}

// A repository made once per test file by `make`, then copied into each test's folder: a copy costs a fraction of the
// git processes that made it.
export function createRepoTemplate(make: (dir: string) => void): (dir: string) => void {
  let template: string | null = null;
  return (dir) => {
    if (template === null) {
      template = mkdtempSync(join(tmpdir(), "selo-ops-template-"));
      make(template);
    }
    cpSync(template, dir, { recursive: true });
  };
}

// An empty repository on `main`, its identity its own: the person's global git config never reaches the tests.
export const initRepository = createRepoTemplate((dir) => {
  const git = (...args: string[]) => execFileSync("git", args, { cwd: dir });
  git("init", "-q", "-b", "main");
  for (const [key, value] of [["user.email", "test@example.com"], ["user.name", "Test"], ["commit.gpgsign", "false"], ["core.autocrlf", "false"]] as const) git("config", key, value);
});

// Claude Code's list of installed plugins: a file in another temporary folder, removed by reset().
function createPluginsFile() {
  const file = join(mkdtempSync(join(tmpdir(), "selo-ops-plugins-")), "installed_plugins.json");
  return { file, write: (content: string) => writeFileSync(file, content), clear: () => rmSync(file, { force: true }) };
}

// Claude Code's user settings file: a file in another temporary folder, never the person's, removed by reset().
function createSettingsFile() {
  const file = join(mkdtempSync(join(tmpdir(), "selo-ops-settings-")), "settings.json");
  return {
    file,
    write: (content: string) => writeFileSync(file, content),
    read: () => (existsSync(file) ? readFileSync(file, "utf8") : null),
    clear: () => rmSync(file, { force: true }),
  };
}

// `project` BR-67, BR-68: never `claude` nor the machine's git configuration. Claude Code found and git's identity set by default,
// each plugin command recorded and ending well without installing anything unless the test says so; `install` writes a selo
// plugin installed and enabled for the person into the temporary files.
function createFakePrerequisites({ pluginsFile, settings }: { pluginsFile: string; settings: ReturnType<typeof createSettingsFile> }) {
  const marketplacesFile = join(dirname(pluginsFile), "known_marketplaces.json");
  const allSet: GitIdentity = { isFound: true, hasName: true, hasEmail: true };
  const commands: string[][] = [];
  const identityFolders: (string | null)[] = [];
  let isClaudeFound = true;
  let identity: (folder: string | null) => Partial<GitIdentity> = () => allSet;
  const endedWell = (): Promise<ClaudeRun> => Promise.resolve({ exitCode: 0, stdout: "", stderr: "" });
  let outcome: (args: string[]) => Promise<ClaudeRun> = endedWell;
  const tools: PrerequisiteTools = {
    hasClaude: () => Promise.resolve(isClaudeFound),
    // eslint-disable-next-line @typescript-eslint/require-await -- what the test's answer throws is a rejection
    gitIdentity: async (folder) => {
      identityFolders.push(folder);
      return { ...allSet, ...identity(folder) };
    },
    runPluginCommand: (args) => {
      commands.push(args);
      return outcome(args);
    },
  };
  return {
    tools,
    api: {
      commands,
      identityFolders,
      answerClaude: (isFound: boolean) => {
        isClaudeFound = isFound;
      },
      // A function: by folder, or throwing.
      answerGit: (next: Partial<GitIdentity> | ((folder: string | null) => Partial<GitIdentity>)) => {
        identity = typeof next === "function" ? next : () => next;
      },
      answerCommand: (next: (args: string[]) => Promise<ClaudeRun>) => {
        outcome = next;
      },
      marketplaces: (content: string | object) => writeFileSync(marketplacesFile, typeof content === "string" ? content : JSON.stringify(content)),
      install: (name: string, installPath = "C:/plugins/none") => {
        const installs = existsSync(pluginsFile) ? (JSON.parse(readFileSync(pluginsFile, "utf8")) as { plugins: Record<string, unknown> }) : { plugins: {} };
        writeFileSync(pluginsFile, JSON.stringify({ version: 2, plugins: { ...installs.plugins, [`${name}@selo`]: [{ scope: "user", installPath, version: "3.29.0" }] } }));
        const current = JSON.parse(settings.read() ?? "{}") as { enabledPlugins?: Record<string, unknown> };
        settings.write(JSON.stringify({ ...current, enabledPlugins: { ...current.enabledPlugins, [`${name}@selo`]: true } }));
      },
    },
    clear: () => {
      rmSync(marketplacesFile, { force: true });
      commands.length = 0;
      identityFolders.length = 0;
      isClaudeFound = true;
      identity = () => allSet;
      outcome = endedWell;
    },
  };
}

// `project` BR-65: Claude Code's own configuration, always a temporary one, absent until a test writes it (a launch then
// goes), and a terminal that opens nothing: each folder asked is recorded, and fails with what the test set.
function createTrustFiles() {
  const dir = mkdtempSync(join(tmpdir(), "selo-ops-trust-"));
  const file = join(dir, ".claude.json");
  const opened: string[] = [];
  let openError: Error | null = null;
  const terminal: ClaudeTerminal = {
    open: (folder) => {
      if (openError !== null) return Promise.reject(openError);
      opened.push(folder);
      return Promise.resolve();
    },
    commandOf: (folder) => `claude in ${folder}`,
  };
  return {
    file,
    terminal,
    api: {
      file,
      opened,
      answerOpen: (error: Error | null) => {
        openError = error;
      },
      write: (content: string | object) => writeFileSync(file, typeof content === "string" ? content : JSON.stringify(content, null, 2)),
      read: (): unknown => JSON.parse(readFileSync(file, "utf8")),
      // The names beside the configuration too: a lock or a temporary file left there.
      names: () => readdirSync(dir),
    },
    clear: () => {
      for (const name of readdirSync(dir)) rmSync(join(dir, name), { recursive: true, force: true });
      opened.length = 0;
      openError = null;
    },
  };
}

// `app` FR-22, FR-27: the rebuild script's state file, the installers' folder and the app's changelog, in another
// temporary folder, removed by reset().
function createBuildStateFile() {
  const dir = mkdtempSync(join(tmpdir(), "selo-ops-rebuild-"));
  const file = join(dir, "rebuild-state.json");
  const distDir = join(dir, "dist");
  const changelogFile = join(dir, "changelog.md");
  return {
    file,
    distDir,
    changelogFile,
    write: (content: string) => writeFileSync(file, content),
    installer: (name: string) => {
      mkdirSync(distDir, { recursive: true });
      writeFileSync(join(distDir, name), "");
    },
    changelog: (content: string) => writeFileSync(changelogFile, content),
    clear: () => {
      rmSync(file, { force: true });
      rmSync(distDir, { recursive: true, force: true });
      rmSync(changelogFile, { force: true });
    },
  };
}

// `app` FR-29: never the desktop app's program: each restart asked is counted, and fails with what the test set.
function createFakeRestarter() {
  let restarts = 0;
  let error: Error | null = null;
  const restarter: ApiRestarter = () => {
    if (error !== null) return Promise.reject(error);
    restarts += 1;
    return Promise.resolve();
  };
  return {
    restarter,
    restarts: () => restarts,
    answer: (next: Error | null) => {
      error = next;
    },
    clear: () => {
      restarts = 0;
      error = null;
    },
  };
}

// `bug-monitor` BR-06: the bug list's folder, absent until a test writes an entry, removed by reset().
// Never the real file explorer: each folder opened is recorded, and fails with what the test set.
function createBugsDir() {
  const dir = join(mkdtempSync(join(tmpdir(), "selo-ops-bugs-")), "bugs");
  const opened: string[] = [];
  let openError: Error | null = null;
  const folderOpener: FolderOpener = (folder) => {
    if (openError !== null) return Promise.reject(openError);
    opened.push(folder);
    return Promise.resolve();
  };
  return {
    dir,
    folderOpener,
    opened,
    answerOpen: (error: Error | null) => {
      openError = error;
    },
    write: (name: string, content: string | object) => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, name), typeof content === "string" ? content : JSON.stringify(content, null, 2));
    },
    read: (name: string): unknown => JSON.parse(readFileSync(join(dir, name), "utf8")),
    names: () => (existsSync(dir) ? readdirSync(dir) : []),
    clear: () => {
      rmSync(dir, { recursive: true, force: true });
      opened.length = 0;
      openError = null;
    },
  };
}

export interface FakeRun {
  input: RunInput;
  resolve(result: RunResult): void;
  reject(error: unknown): void;
}

// Never the real `claude`: each run waits until the test settles it; an abort rejects it, as the real runner does.
function createFakeRunner() {
  const runs: FakeRun[] = [];
  const pending = new Set<FakeRun>();
  const runner: QuestionRunner = {
    run: (input) =>
      new Promise<RunResult>((resolve, reject) => {
        const run: FakeRun = {
          input,
          resolve: (result) => {
            pending.delete(run);
            resolve(result);
          },
          reject: (error) => {
            pending.delete(run);
            reject(error);
          },
        };
        runs.push(run);
        pending.add(run);
        input.signal.addEventListener("abort", () => run.reject(new Error("aborted")));
      }),
  };
  // A run left working by a test ends before the next one, so that it never counts against the limit.
  const clear = async () => {
    for (const run of [...pending]) run.reject(new Error("test ended"));
    runs.length = 0;
    await new Promise((resolve) => setTimeout(resolve, 50));
  };
  return { runner, runs, clear };
}

// Never the real `claude`: each launch and each resume is recorded and answers what the test set, a success by default
// (a resume continuing the session under its own id).
// The API's address the orchestrator's instructions give (`session` BR-39).
export const API_URL = "http://127.0.0.1:3000";
// `bug-monitor` BR-01: Selo Ops' own checkout is `code.repo(BUG_MONITOR_ROOT)`, seeded by the test that needs it
// (`seloOpsRoot` puts it elsewhere in the code folder).
export const BUG_MONITOR_ROOT = "selo-ops";

export const LAUNCHED_SESSION_ID = "0f3c7b1e-6d2a-4c58-9a1b-2e4f6d8c0a13";
const launchedByDefault = () => Promise.resolve<BackgroundJob>({ id: "bg-1234", sessionId: LAUNCHED_SESSION_ID });
const resumedByDefault = (input: ResumeInput) => Promise.resolve<BackgroundJob>({ id: "bg-5678", sessionId: input.sessionId });

function createFakeLauncher() {
  const launches: LaunchInput[] = [];
  const resumes: ResumeInput[] = [];
  let outcome = launchedByDefault;
  let resumeOutcome = resumedByDefault;
  // `bug-monitor` BR-10: a job's current session, unknown by default.
  let jobSession: (jobId: string) => string | null = () => null;
  const launcher: SessionLauncher = {
    launch: (input) => {
      launches.push(input);
      return outcome();
    },
    resume: (input) => {
      resumes.push(input);
      return resumeOutcome(input);
    },
    currentSessionOf: (jobId) => Promise.resolve(jobSession(jobId)),
  };
  const answer = (next: () => Promise<BackgroundJob>) => {
    outcome = next;
  };
  const answerResume = (next: (input: ResumeInput) => Promise<BackgroundJob>) => {
    resumeOutcome = next;
  };
  const answerJobSession = (next: (jobId: string) => string | null) => {
    jobSession = next;
  };
  const clear = () => {
    launches.length = 0;
    resumes.length = 0;
    outcome = launchedByDefault;
    resumeOutcome = resumedByDefault;
    jobSession = () => null;
  };
  return { launcher, launches, answer, resumes, answerResume, answerJobSession, clear };
}

// Never the real `claude stop`: each stop is recorded and answers what the test set, a success by default.
function createFakeStopper() {
  const stops: string[] = [];
  let outcome: () => Promise<void> = () => Promise.resolve();
  const stopper: SessionStopper = {
    stop: (jobId) => {
      stops.push(jobId);
      return outcome();
    },
  };
  const answer = (next: () => Promise<void>) => {
    outcome = next;
  };
  const clear = () => {
    stops.length = 0;
    outcome = () => Promise.resolve();
  };
  return { stopper, stops, answer, clear };
}

export interface FakePush {
  endpoint: string;
  publicKey: string;
  payload: { title: string; body: string; tag: string; url: string };
}

// Never a real push service: each push is recorded and answers what the test set, a success by default (null), else the
// push service's status code.
function createFakePusher() {
  const pushes: FakePush[] = [];
  let outcome: (endpoint: string) => number | null = () => null;
  const pusher: Pusher = {
    send: (device, payload, keys) => {
      pushes.push({ endpoint: device.endpoint, publicKey: keys.publicKey, payload: JSON.parse(payload) as FakePush["payload"] });
      const statusCode = outcome(device.endpoint);
      return statusCode === null ? Promise.resolve() : Promise.reject(Object.assign(new Error(`push service answered ${statusCode}`), { statusCode }));
    },
  };
  const answer = (next: (endpoint: string) => number | null) => {
    outcome = next;
  };
  const clear = () => {
    pushes.length = 0;
    outcome = () => null;
  };
  return { pusher, pushes, answer, clear };
}

export const FAKE_TRANSCRIPTION = "Texte dicté par le faux transcripteur.";

// Never whisper.cpp: each transcription is recorded (the program, the model, the audio's size) and answers a fixed text.
function createFakeTranscriber() {
  const transcriptions: { program: string; model: string; size: number }[] = [];
  const transcriber: Transcriber = {
    transcribe: ({ audio, program, model }) => {
      transcriptions.push({ program, model, size: audio.length });
      return Promise.resolve(FAKE_TRANSCRIPTION);
    },
  };
  const clear = () => {
    transcriptions.length = 0;
  };
  return { transcriber, transcriptions, clear };
}

// Never Claude's usage endpoint: each read is counted and answers what the test set, unavailable by default.
function createFakeUsageReader() {
  const unavailable = (): Promise<UsageQuotas> => Promise.resolve({ fiveHour: null, sevenDay: null });
  let outcome = unavailable;
  let reads = 0;
  const reader: UsageReader = {
    read: () => {
      reads += 1;
      return outcome();
    },
  };
  const answer = (next: () => Promise<UsageQuotas>) => {
    outcome = next;
  };
  const clear = () => {
    reads = 0;
    outcome = unavailable;
  };
  return { reader, reads: () => reads, answer, clear };
}

// Never the selo plugin nor the machine (`server` BR-02, BR-05): each project's manifest set by the test, each start, stop
// and kill recorded and answering what the test set (a success by default), the ports answering and their processes set by the test.
function createFakeServers() {
  const key = (root: string) => root.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  const manifests = new Map<string, RunManifest>();
  const starts: { root: string; names: string[]; isDemo?: true }[] = [];
  const stops: { root: string; names: string[] }[] = [];
  const kills: number[] = [];
  // The ports each look for their processes was asked about.
  const lookups: number[][] = [];
  const answering = new Set<number>();
  let processes: ListeningProcess[] = [];
  let startOutcome: (root: string, names: string[]) => Promise<void> = () => Promise.resolve();
  let stopOutcome: (root: string, names: string[]) => Promise<void> = () => Promise.resolve();
  let seenRunning: (target: SeenTarget) => boolean = () => false;
  const runner: ServerRunner = {
    manifest: (root) => {
      const m = manifests.get(key(root));
      return m === undefined ? Promise.reject(new Error(`No selo.yaml found from ${root} upwards`)) : Promise.resolve(m);
    },
    start: (root, names, isDemo = false) => {
      starts.push({ root, names, ...(isDemo ? { isDemo } : {}) });
      return startOutcome(root, names);
    },
    stop: (root, names) => {
      stops.push({ root, names });
      return stopOutcome(root, names);
    },
  };
  const system: ServerSystem = {
    answers: (port) => Promise.resolve(answering.has(port)),
    listeners: (ports) => {
      lookups.push(ports);
      return Promise.resolve(processes.filter((p) => ports.includes(p.port)));
    },
    killTree: (pid) => {
      kills.push(pid);
      for (const p of processes.filter((x) => x.pid === pid)) answering.delete(p.port);
      processes = processes.filter((x) => x.pid !== pid);
      return Promise.resolve();
    },
    isRunning: (target) => Promise.resolve(seenRunning(target)),
  };
  const clear = () => {
    manifests.clear();
    starts.length = 0;
    stops.length = 0;
    kills.length = 0;
    lookups.length = 0;
    answering.clear();
    processes = [];
    startOutcome = () => Promise.resolve();
    stopOutcome = () => Promise.resolve();
    seenRunning = () => false;
  };
  return {
    runner,
    system,
    clear,
    api: {
      manifest: (root: string, m: RunManifest) => manifests.set(key(root), m),
      starts,
      stops,
      kills,
      lookups,
      answer: (port: number) => answering.add(port),
      // Every process gone, no port answering.
      silence: () => {
        answering.clear();
        processes = [];
      },
      listen: (p: ListeningProcess) => {
        processes.push(p);
        answering.add(p.port);
      },
      free: (port: number) => {
        answering.delete(port);
        processes = processes.filter((p) => p.port !== port);
      },
      answerStart: (next: (root: string, names: string[]) => Promise<void>) => {
        startOutcome = next;
      },
      answerStop: (next: (root: string, names: string[]) => Promise<void>) => {
        stopOutcome = next;
      },
      answerSeen: (next: (target: SeenTarget) => boolean) => {
        seenRunning = next;
      },
    },
  };
}

// As the server's timer starts it: in a turn of its own, after what the test just wrote.
const inOwnTurn = (watch: { tick(): Promise<void> }) => ({
  async tick(): Promise<void> {
    await new Promise((resolve) => setImmediate(resolve));
    await watch.tick();
  },
});

export async function createTestContext({ sharedReadsMs, processKeptMs, replyStopPoll, guidedListTimeoutMs, webDir, withoutRestarter = false, seloOpsRoot = BUG_MONITOR_ROOT, allowedHosts, appFrameProxies = createFrameProxies({ recheckMs: 0 }), apiUrl = API_URL, pushReach = { reach: "local-only" } }: { sharedReadsMs?: number; processKeptMs?: number; replyStopPoll?: { intervalMs: number; attempts: number; settleMs?: number }; guidedListTimeoutMs?: number; webDir?: string; withoutRestarter?: boolean; seloOpsRoot?: string; allowedHosts?: string[]; appFrameProxies?: FrameProxies; apiUrl?: string; pushReach?: PushReach } = {}) {
  const db: Database = openDatabase();
  await migrateDatabase(db);
  const clock = createTestClock();
  const ops = createOpsDir();
  const statuses = createStatusDir();
  const transcripts = createClaudeProjectsDir();
  const code = createCodeDir();
  const plugins = createPluginsFile();
  const settings = createSettingsFile();
  const trust = createTrustFiles();
  const buildState = createBuildStateFile();
  const bugs = createBugsDir();
  // `session` BR-55: the attachments folder, emptied by reset().
  const attachmentsDir = mkdtempSync(join(tmpdir(), "selo-ops-attachments-"));
  // `project` BR-74: the home folder, never the person's; its long form, as an answer gives it.
  const homeDir = realpathSync.native(mkdtempSync(join(tmpdir(), "selo-ops-home-")));
  const restarter = createFakeRestarter();
  const estimates = createFakeRunner();
  const launcher = createFakeLauncher();
  const stopper = createFakeStopper();
  const pusher = createFakePusher();
  const transcriber = createFakeTranscriber();
  const usage = createFakeUsageReader();
  const servers = createFakeServers();
  const prerequisites = createFakePrerequisites({ pluginsFile: plugins.file, settings });
  // A stopped process ends with its status file unless a test says otherwise: the test runner's own pid never ends.
  let processAlive: (pid: number) => boolean = () => false;
  const create = () => createApp({
    db,
    clock,
    opsDir: ops.dir,
    claudeSessionsDir: statuses.dir,
    claudeProjectsDir: transcripts.dir,
    claudePluginsFile: plugins.file,
    claudeSettingsFile: settings.file,
    claudeConfigFile: trust.file,
    todoEstimator: estimates.runner,
    sessionLauncher: launcher.launcher,
    sessionStopper: stopper.stopper,
    pusher: pusher.pusher,
    transcriber: transcriber.transcriber,
    usageReader: usage.reader,
    homeDir,
    folderOpener: bugs.folderOpener,
    claudeTerminal: trust.terminal,
    ...(sharedReadsMs === undefined ? {} : { sharedReadsMs }),
    ...(processKeptMs === undefined ? {} : { processKeptMs }),
    ...(replyStopPoll === undefined ? {} : { replyStopPoll }),
    ...(guidedListTimeoutMs === undefined ? {} : { guidedListTimeoutMs }),
    // `session` BR-80: the handover's turn read at once.
    handoverPollMs: 5,
    // `apps` FR-07: an app that never answers is given up quickly; a loopback app answers well within it.
    appFrameTimeoutMs: 500,
    appFrameProxies,
    // `session` BR-42: no debounce, so that a tick sends at once; `eventSender`'s own tests cover it.
    eventDebounce: { quietMs: 0, maxWaitMs: 0 },
    // `dev-agent` BR-06: a reset gives up quickly what never goes.
    settlePoll: { intervalMs: 5, sends: 60, shown: 5 },
    ...(webDir === undefined ? {} : { webDir }),
    ...(allowedHosts === undefined ? {} : { allowedHosts }),
    isProcessAlive: (pid) => processAlive(pid),
    // `project` BR-10: the factories' roots name no real folder; the reader's own tests cover the skip.
    isFolderGone: () => false,
    rebuildStateFile: buildState.file,
    distDir: buildState.distDir,
    appChangelogFile: buildState.changelogFile,
    ...(withoutRestarter ? {} : { apiRestarter: restarter.restarter }),
    apiUrl,
    bugMonitor: { root: join(code.dir, seloOpsRoot), bugsDir: bugs.dir },
    attachmentsDir,
    serverRunner: servers.runner,
    serverSystem: servers.system,
    prerequisiteTools: prerequisites.tools,
    pushReach,
  });
  const app = create();
  const seed = {
    ...ops.seed,
    status: statuses.status,
    rawStatus: statuses.raw,
    running: statuses.running,
    transcript: transcripts.transcript,
    plugins: plugins.write,
    buildState: buildState.write,
    installer: buildState.installer,
    appChangelog: buildState.changelog,
  };
  const reset = async () => {
    await estimates.clear();
    launcher.clear();
    stopper.clear();
    pusher.clear();
    transcriber.clear();
    usage.clear();
    restarter.clear();
    servers.clear();
    prerequisites.clear();
    processAlive = () => false;
    const tables = await db.execute<{ table_name: string }>(sql`
      select table_name from information_schema.tables
      where table_schema = 'public' and table_name <> '__drizzle_migrations'
    `);
    // One statement for all: ten times faster than one each, at every test.
    await db.execute(sql.raw(`truncate table ${tables.rows.map(({ table_name }) => `"${table_name}"`).join(", ")} cascade`));
    ops.clear();
    statuses.clear();
    transcripts.clear();
    code.clear();
    plugins.clear();
    settings.clear();
    trust.clear();
    buildState.clear();
    bugs.clear();
    rmSync(attachmentsDir, { recursive: true, force: true });
    clock.set(EPOCH);
  };
  return { app, db, clock, seed, written: ops.written, code, settings, trust: trust.api, bugs, attachmentsDir, homeDir, todoRuns: estimates.runs, launches: launcher.launches, answerLaunch: launcher.answer, resumes: launcher.resumes, answerResume: launcher.answerResume, answerJobSession: launcher.answerJobSession, stops: stopper.stops, answerStop: stopper.answer, pushes: pusher.pushes, answerPush: pusher.answer, transcriptions: transcriber.transcriptions, usageReads: usage.reads, answerUsage: usage.answer, restarts: restarter.restarts, answerRestart: restarter.answer, watch: () => inOwnTurn(app.pushWatch()), restartedWatch: () => inOwnTurn(create().pushWatch()), servers: servers.api, prerequisites: prerequisites.api, serverKeeper: app.serverKeeper, lifeReminders: app.lifeReminders, vaultSync: app.vaultSync, testQueue: inOwnTurn(app.testQueue), instanceQueue: inOwnTurn(app.instanceQueue), restartedInstanceQueue: () => inOwnTurn(create().instanceQueue), reset, clearStatus: statuses.clear, answerAlive: (next: (pid: number) => boolean) => { processAlive = next; } };
}
