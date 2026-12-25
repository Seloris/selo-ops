import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { tmpdir, uptime } from "node:os";
import { dirname, join, resolve } from "node:path";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, expect, vi } from "vitest";
import type { ExportRun, SessionFile } from "../../src/features/sessions/sessions.export.js";
import { createSessionLinkRepository } from "../../src/features/sessions/sessions.repository.js";
import { instanceQueueSchema, sessionsListSchema } from "../../src/features/sessions/sessions.schema.js";
import type { UsageQuotas } from "../../src/features/usage/usage.schema.js";
import { buildProjectFile, buildRun, buildSessionFile } from "../factories.js";
import { BUG_MONITOR_ROOT, createTestContext, initRepository } from "../setup.js";

// `session` BR-118, `server` BR-12 to BR-16: the plugin's own `instance.mjs` on a temporary repository whose record each test
// writes, a fake launcher; never a real app, only this fixture's own small servers and processes. `useInstanceQueue()` renews
// it before each test; the names below then read the current one.

const PLUGIN = resolve(import.meta.dirname, "../../../plugins/selo-flow");
export const NOW = "2026-01-01T10:00:00.000Z";
export const CLAIMED = "2026-01-01T09:50:00.000Z";
export const ENDED = "2026-01-01T09:55:00.000Z";
export const A = "a1c7e5d2-3b48-4f60-9d1e-7c2b5a8f0e31";
export const B = "b2d8f6e3-4c59-4a71-8e2f-8d3c6b9a1f42";
export const C = "c3e9a7f4-5d6a-4b82-9f3a-9e4d7cab2053";
export const full = { utilization: 100, resetsAt: "2027-01-01T12:00:00.000Z" };
export const low = { utilization: 5, resetsAt: full.resetsAt };
const slash = (path: string) => path.replace(/\\/g, "/");

interface Place {
  kind: string;
  sessionId?: string;
  branch?: string;
  root: string;
  since: string;
}
interface Stored {
  turn: { sessionId: string; root: string; since: string; given: string } | null;
  tested: { branch: string } | null;
  loan: { servers: { name: string; mode: string }[]; returningSince?: string; [k: string]: unknown } | null;
  places: Place[];
}

export let ctx: Awaited<ReturnType<typeof createTestContext>>;
export let root: string;
export let port: number;
let home: string;
let foreign: Server | null = null;
let children: ChildProcess[] = [];

// The quotas are read again once 5 minutes passed, whatever the test before left: read ahead of the clock, then kept.
let reads = 0;
export const usageIs = async (quotas: UsageQuotas) => {
  reads += 1;
  ctx.clock.set(new Date(Date.parse(NOW) + reads * 3_600_000).toISOString());
  ctx.answerUsage(() => Promise.resolve(quotas));
  await request(ctx.app).get("/v1/usage").expect(200);
  ctx.clock.set(NOW);
};
const listen = (onPort = 0) =>
  new Promise<Server>((done) => {
    const server = createServer();
    server.listen(onPort, "127.0.0.1", () => done(server));
  });
export const write = (path: string, text: string) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};

export const worktree = (id: string) => `${root}/.claude/worktrees/${id.slice(0, 2)}`;
// A CLI session in its worktree, its process ended with its turn as `claude --bg` does.
export const session = async (id: string, phase: ExportRun["phase"] = "turn-ended", run: Partial<ExportRun> = {}, extra: Partial<SessionFile> = {}): Promise<SessionFile> => {
  mkdirSync(worktree(id), { recursive: true });
  const current = buildRun({ phase, updatedAt: ENDED, ...run });
  const file = buildSessionFile({ sessionId: id, root: worktree(id), repo: `${root}/.git`, current, runs: [current], writtenAt: current.updatedAt, ...extra });
  ctx.seed.session(file);
  await createSessionLinkRepository(ctx.db).saveMany([{ sessionId: id, origin: "cli", jobId: "8a34d51d", bridgeSessionId: null, desktopSessionId: null }]);
  return file;
};
export const place = (sessionId: string): Place => ({ kind: "session", sessionId, root: worktree(sessionId), since: CLAIMED });
export const turn = (sessionId: string, given = "claim", since = CLAIMED) => ({ sessionId, root: worktree(sessionId), since, given });
export const seedRecord = (values: Partial<Stored>) => write(".git/selo/instance.json", JSON.stringify({ v: 1, turn: null, tested: null, loan: null, places: [], ...values }));
export const record = () => JSON.parse(readFileSync(join(root, ".git/selo/instance.json"), "utf8")) as Stored;
export const placed = () => record().places.map((p) => p.sessionId ?? p.branch);
// The branch taken by « Tester » in the main checkout.
export const testBranch = (branch: string) => {
  write(".git/HEAD", `ref: refs/heads/${branch}\n`);
  write(`.git/selo/landings/${branch}.json`, JSON.stringify({ worktree: branch, path: `${root}/.claude/worktrees/${branch}`, branch, baseBranch: "main", sha: "0123abc", subject: "feat(home): report", readyAt: CLAIMED, status: "ready" }));
};
export const app = (appRoot: string, components: object[] = []) =>
  write(".git/selo/slots/0.json", JSON.stringify({ v: 2, slot: 0, root: appRoot, pid: process.pid, boot: Date.now() - uptime() * 1000, startedAt: CLAIMED, stoppedAt: null, components }));
export const read = async (id: string) => sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body).sessions.find((s) => s.id === id)!;
export const tick = () => ctx.instanceQueue.tick();
export const resumedFor = (id: string, times = 1) => vi.waitFor(() => expect(ctx.resumes.filter((r) => r.sessionId === id)).toHaveLength(times));
// The resume went and is recorded: its session is no longer being replied to.
export const settled = () => new Promise((done) => setTimeout(done, 100));
export const canResume = async (query: string) => instanceQueueSchema.parse((await request(ctx.app).get(`/v1/instance-queue${query}`).expect(200)).body).canResume;
// A program outside selo on the project's port, this process's own.
export const occupy = async () => {
  foreign = await listen(port);
};
const kept = (child: ChildProcess) => {
  children.push(child);
  return child;
};
// A process to stop, and one that listens on the project's port.
export const sleeper = () => kept(spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" }));
export const listener = async () => {
  const child = kept(spawn(process.execPath, ["-e", `require("node:net").createServer().listen(${String(port)}, "127.0.0.1", () => console.log("up"))`], { stdio: ["ignore", "pipe", "ignore"] }));
  await new Promise((done) => child.stdout!.once("data", done));
  return child;
};
export const ended = (child: ChildProcess) => (child.exitCode !== null || child.signalCode !== null ? Promise.resolve() : new Promise<void>((done) => child.once("exit", () => done())));

export function useInstanceQueue() {
  beforeAll(async () => {
    ctx = await createTestContext({ replyStopPoll: { intervalMs: 10, attempts: 5 } });
    home = mkdtempSync(join(tmpdir(), "selo-ops-claude-home-"));
    mkdirSync(join(home, "sessions"));
    vi.stubEnv("SELO_CLAUDE_HOME", home);
  });
  afterAll(() => {
    vi.unstubAllEnvs();
    rmSync(home, { recursive: true, force: true });
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    if (foreign !== null) await new Promise((done) => foreign!.close(done));
    foreign = null;
    for (const child of children) child.kill();
    children = [];
  });

  beforeEach(async () => {
    await ctx.reset();
    await usageIs({ fiveHour: low, sevenDay: low });
    // Selo Ops' own base checkout: it gives the turns.
    ctx.code.repo(BUG_MONITOR_ROOT);
    root = slash(realpathSync.native(ctx.code.folder("harbor")));
    initRepository(root);
    const free = await listen();
    port = (free.address() as { port: number }).port;
    await new Promise((done) => free.close(done));
    write("selo.yaml", `name: harbor\nfixed_ports: true\ncomponents:\n  - {name: srv, path: srv, port: ${String(port)}}\n`);
    write("srv/CLAUDE.md", "```component\nkind: api\ncommands:\n  build: b\n  serve: node server.mjs\n```\n");
    ctx.seed.project(buildProjectFile({ root }));
    ctx.seed.plugins(JSON.stringify({ plugins: { "selo-flow@selo": [{ installPath: PLUGIN, version: "3.30.0", scope: "user" }] } }));
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
  });
}
