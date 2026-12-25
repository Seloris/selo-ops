import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, vi } from "vitest";
import { projectTestBranches, type ProjectTestBranch } from "../../src/features/projects/projects.table.js";
import { landingsResponseSchema, takenViewSchema } from "../../src/features/projects/projects.schema.js";
import type { ExportRun } from "../../src/features/sessions/sessions.export.js";
import { createSessionLinkRepository } from "../../src/features/sessions/sessions.repository.js";
import { sessionsListSchema } from "../../src/features/sessions/sessions.schema.js";
import { refusedFoldersSchema } from "../../src/features/trust/trust.schema.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildProjectFile, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { ticketsResponseSchema } from "../../src/features/tickets/tickets.schema.js";
import { createRepoTemplate, createTestContext, initRepository } from "../setup.js";

const slash = (path: string) => path.replace(/\\/g, "/");
export const PLUGIN = resolve(import.meta.dirname, "../../../plugins/selo-flow");
export const problemOf = (res: { body: unknown }) => res.body as ProblemDetails;
export const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

// The test queue's tests share one project: a real repository in a temporary folder, its landings registered by the
// plugin's own `landing.mjs`. `useTestQueue()` renews it before each test; the names below then read the current one.

export let ctx: Awaited<ReturnType<typeof createTestContext>>;
export let root: string;
export let id: string;
let home: string;
let launched: number;

export const write = (path: string, text: string) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};
export const setProject = (env: Record<string, string>) => write(".claude/settings.local.json", JSON.stringify({ env }));
export const setCli = (cliLaunch: boolean) => request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch } }).expect(200);
export const landing = (...args: string[]) => execFileSync(process.execPath, [join(PLUGIN, "scripts/landing.mjs"), ...args], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

export const pathOf = (name: string) => `${root}/.claude/worktrees/${name}`;
export const session = async (sessionId: string, folder: string, phase: ExportRun["phase"], sha?: string) => {
  const current = buildRun({ phase, ...(sha === undefined ? {} : { commits: [{ sha, subject: "feat(home): work" }] }) });
  ctx.seed.session(buildSessionFile({ sessionId, root: folder, repo: `${root}/.git`, writtenAt: "2026-11-23T09:59:00.000Z", current, runs: [current] }));
  await createSessionLinkRepository(ctx.db).saveMany([{ sessionId, origin: "cli", jobId: `bg-${sessionId}`, bridgeSessionId: null, desktopSessionId: null }]);
};
// A finished branch, registered by the plugin, one second after the last.
let registered = 0;
export const work = async (name: string, files: Record<string, string> = { [`${name}.txt`]: "1\n" }, { isKnown = true, review }: { isKnown?: boolean; review?: object } = {}) => {
  git(root, "worktree", "add", "-q", "-b", `wt-${name}`, pathOf(name), "main");
  for (const [file, text] of Object.entries(files)) write(`.claude/worktrees/${name}/${file}`, text);
  git(pathOf(name), "add", ".");
  git(pathOf(name), "commit", "-q", "-m", `feat(home): ${name}`);
  landing("add", pathOf(name), "--base", "main");
  registered += 1;
  const file = join(root, `.git/selo/landings/${name}.json`);
  writeFileSync(file, JSON.stringify({ ...(JSON.parse(readFileSync(file, "utf8")) as object), readyAt: new Date(Date.parse("2026-11-23T08:00:00.000Z") + registered * 1000).toISOString(), ...(review === undefined ? {} : { review }) }));
  if (isKnown) await session(`s-${name}`, pathOf(name), "job-done", git(pathOf(name), "rev-parse", "--short", "HEAD"));
};
export const onBase = (file: string, text: string) => {
  write(file, text);
  git(root, "add", file);
  git(root, "commit", "-q", "-m", `fix: ${file}`);
};
export const landings = async () => landingsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/landings`).expect(200)).body);
export const underTest = async () => (await landings()).testQueue?.underTest ?? null;
export const entryOf = async (name: string) => (await landings()).entries.find((e) => e.worktree === name);
export const post = (name: string, action: "test" | "validate" | "merge-untested" | "launch" | "problem" | "abandon", body: object = {}) => request(ctx.app).post(`/v1/projects/${id}/landings/${name}/${action}`).send(body);
export const take = async (name: string) => takenViewSchema.parse((await post(name, "test").expect(200)).body);
export const validated = async (name: string) => takenViewSchema.parse((await post(name, "validate").expect(200)).body);
export const choose = (name: string, isTested: boolean) => request(ctx.app).put(`/v1/projects/${id}/landings/${name}/test-choice`).send({ isTested }).expect(200);
// `app` FR-48: the header's notice of a launch refused for trust, and its « Masquer ».
export const notices = async () => refusedFoldersSchema.parse((await request(ctx.app).get("/v1/refused-folders").expect(200)).body).folders;
export const hideNotice = (refused: ProblemDetails) => request(ctx.app).post(`/v1/refused-folders/${refused.untrusted?.id ?? ""}/hide`).set("Origin", "http://127.0.0.1:5173").expect(204);
export const head = () => git(root, "branch", "--show-current");
export const tick = () => ctx.testQueue.tick();
export const later = async () => {
  ctx.clock.set(new Date(ctx.clock.now().getTime() + 31_000).toISOString());
  await tick();
};
export const row = (branch: string, values: Partial<ProjectTestBranch>) => ctx.db.insert(projectTestBranches).values({ projectId: id, branch, since: ctx.clock.now(), ...values });
// The landing session's own command, then its end.
export const lands = async (name: string, sessionId = `l-${String(launched)}`) => {
  landing("land", name, "--yes");
  await session(sessionId, root, "job-done");
};

export const report = async (name: string, text = "Les décimales sont perdues") => takenViewSchema.parse((await post(name, "problem", { text }).expect(200)).body);
// The fix as its session leaves it: committed, registered by the plugin, its turn over.
export const fixes = async (sessionId: string, file: string, text: string) => {
  write(file, text);
  git(root, "add", file);
  git(root, "commit", "-q", "-m", `fix(home): ${file}`);
  landing("add", root, "--base", "main");
  await session(sessionId, root, "job-done", git(root, "rev-parse", "--short", "HEAD"));
  await tick();
};
export const at = "2026-11-23T07:00:00.000Z";
// A ticket whose session developed the branch.
export const ticket = (name: string, more: object = {}) =>
  write(".planning/tickets.json", JSON.stringify({ next: 5, tickets: [{ id: 4, type: "dev", status: "in_progress", isStatusManual: false, title: "Tags", fields: { description: "Filtrer par tag" }, estimate: null, intake: "manual", rawText: null, suggestedType: null, source: null, createdAt: at, handedAt: at, sessionId: `s-${name}`, landed: null, researchSessionId: null, history: [{ at, kind: "launched", from: "accepted", to: "framing" }, { at, kind: "session", from: null, to: `s-${name}` }], ...more }] }));
export const ticketNow = async () => ticketsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/tickets`).expect(200)).body).tickets[0]!;
export const launch = (body: object) => request(ctx.app).post(`/v1/projects/${id}/sessions`).send({ folder: root, title: "x", isAutoMode: true, ...body });
export const reply = async (sessionId: string) => {
  const { runId } = sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body).sessions.find((s) => s.id === sessionId)!;
  return request(ctx.app).post(`/v1/sessions/${sessionId}/reply`).send({ prompt: "Continue", runId });
};

const put = (dir: string, path: string, text: string) => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
};
const seedRepo = createRepoTemplate((dir) => {
  initRepository(dir);
  put(dir, ".gitignore", ".claude/\n");
  put(dir, "app.txt", "start\n");
  git(dir, "add", ".gitignore", "app.txt");
  git(dir, "commit", "-q", "-m", "chore: start");
});

export function useTestQueue({ apiUrl }: { apiUrl?: string } = {}) {
  beforeAll(async () => {
    ctx = await createTestContext({ replyStopPoll: { intervalMs: 10, attempts: 5 }, ...(apiUrl === undefined ? {} : { apiUrl }) });
    // Where the plugin reads the live sessions: never the person's.
    home = mkdtempSync(join(tmpdir(), "selo-ops-claude-home-"));
    mkdirSync(join(home, "sessions"));
    vi.stubEnv("SELO_CLAUDE_HOME", home);
  });

  afterAll(() => {
    vi.unstubAllEnvs();
    rmSync(home, { recursive: true, force: true });
  });

  beforeEach(async () => {
    await ctx.reset();
    root = slash(realpathSync.native(ctx.code.folder("ledger-git")));
    id = rootKeyOf(root);
    ctx.seed.project(buildProjectFile({ root, baseBranch: "main" }));
    ctx.clock.set("2026-11-23T10:00:00.000Z");
    ctx.seed.plugins(JSON.stringify({ plugins: { "selo-flow@selo": [{ installPath: PLUGIN, version: "3.28.0", scope: "user" }] } }));
    await setCli(true);
    setProject({ SELO_TEST_QUEUE: "on" });
    launched = 0;
    ctx.answerLaunch(() => {
      launched += 1;
      return Promise.resolve({ id: `bg-l${String(launched)}`, sessionId: `l-${String(launched)}` });
    });
    seedRepo(root);
  });
}
