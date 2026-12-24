import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import request from "supertest";
import { beforeAll, beforeEach, expect, vi } from "vitest";
import type { ExportGuidedReview, ExportRun, SessionFile } from "../../src/features/sessions/sessions.export.js";
import { GUIDED_PLUGIN_MIN } from "../../src/features/sessions/sessions.launched.js";
import { createSessionLandingRepository, createSessionLinkRepository } from "../../src/features/sessions/sessions.repository.js";
import { guidedReviewFileSchema, sessionsListSchema, type SessionRow } from "../../src/features/sessions/sessions.schema.js";
import { sessionFileReadings, sessionLaunchedReviews } from "../../src/features/sessions/sessions.table.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildProjectFile, buildRun, buildSessionFile } from "../factories.js";
import { createRepoTemplate, createTestContext, initRepository } from "../setup.js";

// `session` BR-109, BR-110: a guided review launched on a finished session, its files read from real repositories and what
// changed in each told by a fake runner, never `claude`.

const slash = (path: string) => path.replace(/\\/g, "/");
const SELO_FEED = fileURLToPath(new URL("../../../plugins/selo-feed", import.meta.url));
export const ID = "4f5a6b7c-8d9e-4f0a-8b1c-2d3e4f5a6b7c";
export const LANDING = "5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d";
const MANIFEST = ["selo: 3.26.0", "name: todo", "base_branch: main", "language:", "  chat: fr", "  repo: en", "components:", "  - name: web", "    path: web", "    needs: [api]", "  - name: api", "    path: api", "    handoff: api/openapi.json", ""].join("\n");
const block = (kind: string, layers: string) => `# c\n\n\`\`\`component\nkind: ${kind}\nstack: react-express\nlayers: [${layers}]\n\`\`\`\n`;
export const SINCE = "2026-01-01T00:00:00.000Z";
export const at = (minutes: number) => new Date(Date.parse(SINCE) + minutes * 60_000).toISOString();

// `minutes`: when the repository's last commit was made.
export function gitIn(cwd: string, minutes = 0) {
  const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_COMMITTER_DATE: at(minutes) } }).trim();
  const write = (files: Record<string, string | null>) => {
    for (const [file, content] of Object.entries(files)) {
      if (content === null) {
        rmSync(join(cwd, file));
        continue;
      }
      mkdirSync(dirname(join(cwd, file)), { recursive: true });
      writeFileSync(join(cwd, file), content);
    }
  };
  // A commit of the files given (null removes one), one minute after the one before, as the export records it.
  const commit = (subject: string, files: Record<string, string | null>, when = minutes + 1) => {
    minutes = when;
    write(files);
    git("add", "-A", "--", ...Object.keys(files));
    git("commit", "-q", "-m", subject);
    return { sha: git("rev-parse", "HEAD"), subject };
  };
  return { git, write, commit };
}

export let ctx: Awaited<ReturnType<typeof createTestContext>>;
export let root: string;
export let base: ReturnType<typeof gitIn>;

export const plugins = (flow: string) =>
  ctx.seed.plugins(JSON.stringify({ plugins: { "selo-feed@selo": [{ scope: "user", installPath: SELO_FEED, version: "3.15.0" }], "selo-flow@selo": [{ scope: "user", installPath: "x", version: flow }] } }));

export const worktree = (name: string) => {
  const path = `${root}/.claude/worktrees/${name}`;
  base.git("worktree", "add", "-q", "-b", `worktree-${name}`, path);
  return { path, ...gitIn(path) };
};
export const session = async (folder: string, commits: { sha: string; subject: string }[], { run = {}, file = {} }: { run?: Partial<ExportRun>; file?: Partial<SessionFile> } = {}) => {
  const current = buildRun({ id: "run-work", phase: "job-done", flow: "fastlane", skill: "fastlane", request: "/selo-flow:fastlane add a due date", since: SINCE, commits, recap: { text: "Échéance ajoutée" }, ...run });
  ctx.seed.session(buildSessionFile({ sessionId: ID, root: folder, repo: `${root}/.git`, current, ...file }));
  await createSessionLinkRepository(ctx.db).saveMany([{ sessionId: ID, origin: "cli", jobId: "bg-4f5a", bridgeSessionId: null, desktopSessionId: null }]);
};
export const landed = async (name: string, sha: string, subject: string) => {
  ctx.seed.session(buildSessionFile({ sessionId: LANDING, root, status: "ended", writtenAt: at(90), current: buildRun({ id: "run-landing", phase: "job-done", since: at(9), commits: [] }) }));
  await createSessionLandingRepository(ctx.db).save({ sessionId: LANDING, worktree: name, worktreePath: `${root}/.claude/worktrees/${name}`, sha, landedSessionId: ID, developingSessionId: ID, changelog: null, subject, linkedAt: new Date(at(9)) });
};
export const entry = (name: string, sha: string, status: "ready" | "landing") => {
  mkdirSync(join(root, ".git", "selo", "landings"), { recursive: true });
  writeFileSync(join(root, ".git", "selo", "landings", `${name}.json`), JSON.stringify({ worktree: name, path: `${root}/.claude/worktrees/${name}`, branch: `worktree-${name}`, baseBranch: "main", sha, subject: "feat(todo): due date", readyAt: at(8), status }));
};

export const one = async (id = ID): Promise<SessionRow> => sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body).sessions.find((s) => s.id === id)!;
export const url = `/v1/sessions/${ID}/launched-review`;
export const launch = (runId = "run-work") => request(ctx.app).put(url).send({ runId });
export const refusal = (res: request.Response) => [res.status, (res.body as ProblemDetails).code, (res.body as ProblemDetails).detail];
export const row = async () => (await ctx.db.select().from(sessionLaunchedReviews))[0];
export const asked = async (count = 1) => {
  await vi.waitFor(() => expect(ctx.todoRuns).toHaveLength(count), { timeout: 10_000 });
  return ctx.todoRuns[count - 1]!;
};
export const answer = (files: { path: string; line?: string; layer?: string | null; isGenerated?: boolean }[]) => ({
  answer: "", model: "claude-sonnet", durationMs: 1, tokens: null,
  structuredOutput: { files: files.map((f) => ({ line: `Ce que fait ${f.path}`, layer: null, isGenerated: false, ...f })) },
});
export const settled = async (state: "ready" | "failed") => {
  await vi.waitFor(async () => expect((await row())?.state).toBe(state), { timeout: 10_000 });
  return (await row())!;
};
export const listed = async () => (await settled("ready")).list?.files.map((f) => [f.path, f.kind]);

// A worktree's work committed, not merged.
export const openWork = async (options: Parameters<typeof session>[2] = {}) => {
  const w = worktree("due-date");
  const done = w.commit("feat(todo): due date", { "api/src/todo.ts": "one\ntwo\n", "api/test/todo.test.ts": "it()\n", ".planning/pages/home.md": "spec\n" });
  await session(w.path, [done], options);
  return { ...w, done };
};

// Once the review is ready: its files read, validated and commented.
export const CODE = "api/src/todo.ts";
export const TEST = "api/test/todo.test.ts";
export const sha = (text: string) => createHash("sha256").update(text).digest("hex");
export const guided = (what: string) => `/v1/sessions/${ID}/guided-review/${what}`;
export const read = async (path: string) => guidedReviewFileSchema.parse((await request(ctx.app).get(guided("file")).query({ path }).expect(200)).body);
export const validate = async (path: string, content?: string) => {
  const { hash } = await read(path);
  return request(ctx.app).post(guided("validate")).send({ runId: (await one()).runId, file: { path, hash, ...(content === undefined ? {} : { content }) } });
};
export const comment = async (path: string, text: string, content?: string) => {
  const { hash } = await read(path);
  return request(ctx.app).put(guided("comment")).send({ runId: (await one()).runId, text, file: { path, hash, ...(content === undefined ? {} : { content }) } });
};
export const act = async (what: "comments/send" | "finish" | "finish-alone") => request(ctx.app).post(guided(what)).send({ runId: (await one()).runId });
export const readings = () => ctx.db.select().from(sessionFileReadings);
export const states = async () => (await one()).guidedReview?.files.map((f) => [f.path, f.state, f.isEdited]);
export const prepared = async () => {
  await launch().expect(202);
  (await asked(ctx.todoRuns.length + 1)).resolve(answer([]));
  await settled("ready");
};
// Merged by a landing of Selo Ops, its worktree gone; the base branch moved on since.
export const mergedWork = async () => {
  const w = worktree("due-date");
  const files = { [CODE]: "one\ntwo\n", [TEST]: "it()\n", "api/src/old.ts": null, "api/src/logo.ts": "a\0b" };
  const done = w.commit("feat(todo): due date", files);
  base.commit(done.subject, files, 10);
  base.git("worktree", "remove", "--force", w.path);
  await session(w.path, [done]);
  await landed("due-date", done.sha, done.subject);
  ctx.clock.set("2026-01-01T04:00:00.000Z");
  await prepared();
  base.commit("fix(other): after the launch", { [CODE]: "someone else's\n" }, 300);
};

// The corrections sent, and the run they open.
export const GUIDED = (name: string, message: string, options = "") => `/selo-flow:fastlane guided ${root}/.git/selo/guided-reviews/${name}.json: Guided review: ${message}${options} --questions none`;
export const listFile = (name: string) => JSON.parse(readFileSync(join(root, ".git", "selo", "guided-reviews", `${name}.json`), "utf8")) as ExportGuidedReview["list"];
export const ok = (res: request.Response) => expect(res.status).toBe(204);
export const later = (minutes: number) => new Date(ctx.clock.now().getTime() + minutes * 60_000).toISOString();
// The run the corrections open in a session, as the export keeps its request: without its command, cut at 200 characters.
export const correcting = (prompt: string, run: Partial<ExportRun> = {}) => buildRun({ id: "run-guided", phase: "working", flow: "fastlane", skill: "fastlane", since: later(1), updatedAt: later(1), request: prompt.replace("/selo-flow:fastlane ", "").slice(0, 200), ...run });
export const resumed = async (w: { path: string; done: { sha: string; subject: string } }, run: Partial<ExportRun> = {}) => {
  const work = buildRun({ id: "run-work", phase: "job-done", flow: "fastlane", skill: "fastlane", request: "/selo-flow:fastlane add a due date", since: SINCE, commits: [w.done] });
  const current = correcting(ctx.resumes[0]!.prompt, run);
  ctx.seed.session(buildSessionFile({ sessionId: ID, root: w.path, repo: `${root}/.git`, runs: [current, work], current }));
  ctx.clock.set(later(5));
};
export const REVIEW = () => `${root}/.claude/worktrees/due-date-review`;

const STARTED = -60;
const seedRepo = createRepoTemplate((dir) => {
  const start = gitIn(dir);
  initRepository(dir);
  start.commit("chore: start", { "selo.yaml": MANIFEST, "api/CLAUDE.md": block("api", "db, routes"), "web/CLAUDE.md": block("front", "pages"), "api/src/todo.ts": "one\n", "api/src/old.ts": "old\n" }, STARTED);
});

// One finished work's project, renewed before each test: the names above then read the current one.
export function useLaunchedReview() {
  beforeAll(async () => {
    ctx = await createTestContext({ guidedListTimeoutMs: 400 });
  });

  beforeEach(async () => {
    await ctx.reset();
    plugins(GUIDED_PLUGIN_MIN);
    root = slash(realpathSync.native(ctx.code.folder("todo-app")));
    seedRepo(root);
    base = gitIn(root, STARTED);
    ctx.seed.project(buildProjectFile({ root, branch: "main", baseBranch: "main" }));
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
  });
}
