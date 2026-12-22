import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExportGuidedReview, ExportRun, SessionFile } from "../../src/features/sessions/sessions.export.js";
import { GUIDED_PLUGIN_MIN } from "../../src/features/sessions/sessions.launched.js";
import { createSessionArchiveRepository, createSessionLandingRepository, createSessionLinkRepository } from "../../src/features/sessions/sessions.repository.js";
import { cleanupPreviewSchema } from "../../src/features/projects/projects.schema.js";
import { guidedReviewFileSchema, sessionsListSchema, type SessionRow } from "../../src/features/sessions/sessions.schema.js";
import { sessionFileReadings, sessionLaunchedReviews, sessionNames, sessionOrchestrators, sessionParents } from "../../src/features/sessions/sessions.table.js";
import { LaunchError } from "../../src/features/launches/launches.launcher.js";
import { RunError } from "../../src/features/questions/questions.runner.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildProjectFile, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { createTestContext, LAUNCHED_SESSION_ID } from "../setup.js";

// `session` BR-109, BR-110: a guided review launched on a finished session, its files read from real repositories and what
// changed in each told by a fake runner, never `claude`.

const slash = (path: string) => path.replace(/\\/g, "/");
const SELO_FEED = fileURLToPath(new URL("../../../plugins/selo-feed", import.meta.url));
const ID = "4f5a6b7c-8d9e-4f0a-8b1c-2d3e4f5a6b7c";
const LANDING = "5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d";
const MANIFEST = ["selo: 3.26.0", "name: todo", "base_branch: main", "language:", "  chat: fr", "  repo: en", "components:", "  - name: web", "    path: web", "    needs: [api]", "  - name: api", "    path: api", "    handoff: api/openapi.json", ""].join("\n");
const block = (kind: string, layers: string) => `# c\n\n\`\`\`component\nkind: ${kind}\nstack: react-express\nlayers: [${layers}]\n\`\`\`\n`;
const SINCE = "2026-01-01T00:00:00.000Z";
const at = (minutes: number) => new Date(Date.parse(SINCE) + minutes * 60_000).toISOString();

function gitIn(cwd: string) {
  let minutes = 0;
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

describe("a guided review launched on a finished session", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let root: string;
  let base: ReturnType<typeof gitIn>;

  beforeAll(async () => {
    ctx = await createTestContext({ guidedListTimeoutMs: 400 });
  });

  const plugins = (flow: string) =>
    ctx.seed.plugins(JSON.stringify({ plugins: { "selo-feed@selo": [{ scope: "user", installPath: SELO_FEED, version: "3.15.0" }], "selo-flow@selo": [{ scope: "user", installPath: "x", version: flow }] } }));

  beforeEach(async () => {
    await ctx.reset();
    plugins(GUIDED_PLUGIN_MIN);
    root = slash(realpathSync.native(ctx.code.folder("todo-app")));
    base = gitIn(root);
    base.git("init", "-q", "-b", "main");
    for (const [key, value] of [["user.email", "test@example.com"], ["user.name", "Test"], ["commit.gpgsign", "false"], ["core.autocrlf", "false"]] as [string, string][]) base.git("config", key, value);
    base.commit("chore: start", { "selo.yaml": MANIFEST, "api/CLAUDE.md": block("api", "db, routes"), "web/CLAUDE.md": block("front", "pages"), "api/src/todo.ts": "one\n", "api/src/old.ts": "old\n" }, -60);
    ctx.seed.project(buildProjectFile({ root, branch: "main", baseBranch: "main" }));
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
  });

  const worktree = (name: string) => {
    const path = `${root}/.claude/worktrees/${name}`;
    base.git("worktree", "add", "-q", "-b", `worktree-${name}`, path);
    return { path, ...gitIn(path) };
  };
  const session = async (folder: string, commits: { sha: string; subject: string }[], { run = {}, file = {} }: { run?: Partial<ExportRun>; file?: Partial<SessionFile> } = {}) => {
    const current = buildRun({ id: "run-work", phase: "job-done", flow: "fastlane", skill: "fastlane", request: "/selo-flow:fastlane add a due date", since: SINCE, commits, recap: { text: "Échéance ajoutée" }, ...run });
    ctx.seed.session(buildSessionFile({ sessionId: ID, root: folder, repo: `${root}/.git`, current, ...file }));
    await createSessionLinkRepository(ctx.db).saveMany([{ sessionId: ID, origin: "cli", jobId: "bg-4f5a", bridgeSessionId: null, desktopSessionId: null }]);
  };
  const landed = async (name: string, sha: string, subject: string) => {
    ctx.seed.session(buildSessionFile({ sessionId: LANDING, root, status: "ended", writtenAt: at(90), current: buildRun({ id: "run-landing", phase: "job-done", since: at(9), commits: [] }) }));
    await createSessionLandingRepository(ctx.db).save({ sessionId: LANDING, worktree: name, worktreePath: `${root}/.claude/worktrees/${name}`, sha, landedSessionId: ID, developingSessionId: ID, changelog: null, subject, linkedAt: new Date(at(9)) });
  };
  const entry = (name: string, sha: string, status: "ready" | "landing") => {
    mkdirSync(join(root, ".git", "selo", "landings"), { recursive: true });
    writeFileSync(join(root, ".git", "selo", "landings", `${name}.json`), JSON.stringify({ worktree: name, path: `${root}/.claude/worktrees/${name}`, branch: `worktree-${name}`, baseBranch: "main", sha, subject: "feat(todo): due date", readyAt: at(8), status }));
  };

  const one = async (id = ID): Promise<SessionRow> => sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body).sessions.find((s) => s.id === id)!;
  const url = `/v1/sessions/${ID}/launched-review`;
  const launch = (runId = "run-work") => request(ctx.app).put(url).send({ runId });
  const refusal = (res: request.Response) => [res.status, (res.body as ProblemDetails).code, (res.body as ProblemDetails).detail];
  const row = async () => (await ctx.db.select().from(sessionLaunchedReviews))[0];
  const asked = async (count = 1) => {
    await vi.waitFor(() => expect(ctx.todoRuns).toHaveLength(count), { timeout: 10_000 });
    return ctx.todoRuns[count - 1]!;
  };
  const answer = (files: { path: string; line?: string; layer?: string | null; isGenerated?: boolean }[]) => ({
    answer: "", model: "claude-sonnet", durationMs: 1, tokens: null,
    structuredOutput: { files: files.map((f) => ({ line: `Ce que fait ${f.path}`, layer: null, isGenerated: false, ...f })) },
  });
  const settled = async (state: "ready" | "failed") => {
    await vi.waitFor(async () => expect((await row())?.state).toBe(state), { timeout: 10_000 });
    return (await row())!;
  };
  const listed = async () => (await settled("ready")).list?.files.map((f) => [f.path, f.kind]);

  // A worktree's work committed, not merged.
  const openWork = async (options: Parameters<typeof session>[2] = {}) => {
    const w = worktree("due-date");
    const done = w.commit("feat(todo): due date", { "api/src/todo.ts": "one\ntwo\n", "api/test/todo.test.ts": "it()\n", ".planning/pages/home.md": "spec\n" });
    await session(w.path, [done], options);
    return { ...w, done };
  };

  describe("the offer", () => {
    it("is made on a finished work not merged, launched with --guided-review or not, archived, stopped after its end or closed", async () => {
      // Arrange
      const { path, done } = await openWork();
      const offers: unknown[] = [(await one()).guidedLaunch];

      // Act
      await session(path, [done], { run: { phase: "turn-ended", request: "/selo-flow:fastlane x --guided-review" } });
      offers.push((await one()).guidedLaunch);
      await session(path, [done], { file: { status: "ended" } });
      offers.push((await one()).guidedLaunch);
      await session(path, [done]);
      await request(ctx.app).put(`/v1/sessions/${ID}/archive`).expect(204);
      const archived = await one();

      // Assert
      expect(offers).toEqual([{ block: null }, { block: null }, { block: null }]);
      expect(archived).toMatchObject({ isArchived: true, guidedLaunch: { block: null }, launchedReview: null });
    });

    it.each<[string, Partial<ExportRun>]>([
      ["at work", { phase: "working" }],
      ["asking a question", { phase: "awaiting-answer", question: "Which one?" }],
      ["waiting for its commit's yes", { phase: "awaiting-commit", pendingCommit: { subject: "feat: x" } }],
      ["interrupted before its end", { phase: "stopped" }],
      ["waiting for its plan's validation", { review: { kind: "plan", reason: null } }],
      ["on a guided review of its own", { phase: "turn-ended", guidedReview: { step: "open", file: "x.json", at: SINCE, list: { lane: "build", base: null, checks: null, files: [] } } }],
    ])("is never made on a session %s", async (_what, run) => {
      // Arrange
      await openWork({ run });

      // Act / Assert
      expect((await one()).guidedLaunch).toBeNull();
      expect(refusal(await launch())).toEqual([409, "guided_not_offered", "The session takes no guided review"]);
      expect(ctx.todoRuns).toHaveLength(0);
    });

    it("is never made without a commit, nor on specs, instructions, changelog and version alone", async () => {
      // Arrange
      const w = worktree("docs");
      await session(w.path, [], { file: { touchedFiles: ["api/src/todo.ts"] } });
      const uncommitted = await one();
      const docs = w.commit("docs: words", { ".planning/pages/home.md": "a\n", "CLAUDE.md": "b\n", "README.md": "c\n", VERSION: "1.2\n", "CHANGELOG.md": "d\n" });
      await session(w.path, [docs]);

      // Act / Assert
      expect(uncommitted.guidedLaunch).toBeNull();
      expect((await one()).guidedLaunch).toBeNull();
    });

    it("is made on Markdown inside a plugin", async () => {
      // Arrange
      const w = worktree("plugin");
      const done = w.commit("feat(flow): rule", { "plugins/flow/.claude-plugin/plugin.json": "{}\n", "plugins/flow/skills/run/SKILL.md": "a\n" });
      await session(w.path, [done]);

      // Act / Assert
      expect((await one()).guidedLaunch).toEqual({ block: null });
    });

    it("is never made on a landing session, but is on an orchestrator that committed", async () => {
      // Arrange
      const w = await openWork();
      await landed("due-date", w.done.sha, w.done.subject);
      ctx.seed.session(buildSessionFile({ sessionId: LANDING, root, current: buildRun({ phase: "job-done", since: at(9), commits: [w.done] }), touchedFiles: ["api/src/todo.ts"] }));
      await ctx.db.insert(sessionOrchestrators).values({ sessionId: ID, request: "x", launchedAt: new Date(SINCE) });

      // Act / Assert
      expect((await one(LANDING)).guidedLaunch).toBeNull();
      expect((await one()).guidedLaunch).toEqual({ block: null });
    });

    it("says why the corrections could not be sent, and refuses the launch with it", async () => {
      // Arrange
      const w = await openWork();
      const blocks: unknown[] = [];
      const blocked = async () => {
        blocks.push((await one()).guidedLaunch?.block);
        expect(refusal(await launch())).toEqual([409, "guided_launch_blocked", blocks.at(-1)]);
      };

      // Act
      plugins("3.9.0");
      await blocked();
      plugins("3.100.0");
      entry("due-date", w.done.sha, "landing");
      await blocked();
      rmSync(join(root, ".git", "selo", "landings", "due-date.json"));
      base.git("worktree", "remove", "--force", w.path);
      await blocked();
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: false } }).expect(200);
      await blocked();

      // Assert
      expect(blocks).toEqual(["plugin_old", "landing", "worktree_gone", "cli_off"]);
      expect(await row()).toBeUndefined();
    });

    it("is made on a work landed whose worktree is gone, by Selo Ops or by hand, even stopped before its end", async () => {
      // Arrange
      const w = await openWork({ run: { phase: "stopped" } });
      base.git("worktree", "remove", "--force", w.path);
      const lost = (await one()).guidedLaunch;
      base.commit(w.done.subject, { "api/src/todo.ts": "one\ntwo\n" }, 10);
      ctx.clock.set("2026-01-01T03:00:00.000Z");

      // Act
      const byHand = (await one()).guidedLaunch;
      await landed("due-date", w.done.sha, w.done.subject);
      const byLanding = (await one()).guidedLaunch;

      // Assert
      expect([lost, byHand, byLanding]).toEqual([null, { block: null }, { block: null }]);
    });

    it("answers 404 for an unknown session and 409 for another run", async () => {
      // Arrange
      await openWork();

      // Act / Assert
      expect((await request(ctx.app).put("/v1/sessions/nobody/launched-review").send({ runId: "x" })).status).toBe(404);
      expect((await launch("run-before")).body).toMatchObject({ status: 409, code: "run_changed" });
      expect((await request(ctx.app).put(url).send({})).status).toBe(400);
    });
  });

  describe("the list", () => {
    it("rebuilds a work not merged from its worktree as it is on disk, in the order of the components", async () => {
      // Arrange
      const w = worktree("due-date");
      const done = w.commit("feat(todo): due date", { "web/src/App.tsx": "app\n", "api/test/todo.test.ts": "it()\n", "api/src/todo.ts": "one\ntwo\n", "api/src/old.ts": null, "api/openapi.json": "{}\n", "api/src/client.gen.ts": "gen\n" });
      base.commit("feat(other): elsewhere", { "api/src/other.ts": "other\n" }, 5);
      w.write({ "api/src/todo.ts": "one\ntwo\nthree\n", "api/src/new.ts": "new\n", "api/src/stray.ts": "not the session's\n" });
      await session(w.path, [done], { file: { touchedFiles: ["api/src/new.ts"] } });

      // Act
      await launch().expect(202);
      const run = await asked();
      const preparing = await one();
      run.resolve(answer([{ path: "api/src/client.gen.ts", isGenerated: true }, { path: "api/src/todo.ts", layer: "db", line: "Ajoute l’échéance." }, { path: "api/src/old.ts" }, { path: "web/src/App.tsx" }, { path: "ghost.ts" }]));
      const ready = await settled("ready");

      // Assert
      expect(preparing).toMatchObject({ guidedLaunch: null, launchedReview: { state: "preparing", fileCount: 6, isMerged: false, failure: null } });
      expect(run.input).toMatchObject({ model: "sonnet" });
      expect(run.input.prompt).toContain("+three");
      expect(run.input.prompt).toContain("+new");
      expect(run.input.prompt).toContain("Recap: Échéance ajoutée");
      expect(ready.commitRead).toBeNull();
      expect(ready.list?.base).toBe(base.git("rev-parse", "HEAD^"));
      expect(ready.list?.files.map((f) => [f.path, f.component, f.test, f.kind, f.line])).toEqual([
        ["api/src/todo.ts", "api", false, "changed", "Ajoute l’échéance."],
        ["api/src/new.ts", "api", false, "new", ""],
        ["api/src/old.ts", "api", false, "deleted", "Ce que fait api/src/old.ts"],
        ["api/test/todo.test.ts", "api", true, "new", ""],
        ["web/src/App.tsx", "web", false, "new", "Ce que fait web/src/App.tsx"],
      ]);
      expect((await one()).launchedReview).toMatchObject({ state: "ready", fileCount: 5 });
    });

    it("reads a work landed by a train as the base branch is today, later changes included, a file removed since left out", async () => {
      // Arrange
      const w = worktree("due-date");
      const done = w.commit("feat(todo): due date", { "api/src/todo.ts": "one\ntwo\n", "api/src/gone.ts": "gone\n", "api/src/old.ts": null });
      const before = base.commit("feat(other): the train's first", { "api/src/other.ts": "other\n" }, 10);
      base.commit(done.subject, { "api/src/todo.ts": "one\ntwo\n", "api/src/gone.ts": "gone\n", "api/src/old.ts": null }, 11);
      const tip = base.commit("fix(other): later", { "api/src/todo.ts": "one\ntwo\nlater\n", "api/src/gone.ts": null, "api/src/unrelated.ts": "x\n" }, 200);
      base.git("worktree", "remove", "--force", w.path);
      await session(w.path, [done]);
      await landed("due-date", done.sha, done.subject);
      ctx.clock.set("2026-01-01T04:00:00.000Z");

      // Act
      await launch().expect(202);
      const run = await asked();
      const preparing = await one();
      run.resolve(answer([]));

      // Assert
      expect(preparing.launchedReview?.isMerged).toBe(true);
      expect(run.input.prompt).toContain("+later");
      expect(await listed()).toEqual([["api/src/old.ts", "deleted"], ["api/src/todo.ts", "changed"]]);
      expect(await row()).toMatchObject({ commitRead: tip.sha, list: { base: before.sha } });
    });

    it("reads a work committed directly on the base branch from its own commits' files alone", async () => {
      // Arrange
      const first = base.commit("feat(todo): due date", { "api/src/todo.ts": "one\ntwo\n" }, 1);
      base.commit("feat(other): another session's", { "api/src/other.ts": "other\n" }, 2);
      const second = base.commit("fix(todo): due date", { "web/src/App.tsx": "app\n" }, 3);
      await session(root, [first, second]);

      // Act
      await launch().expect(202);
      (await asked()).resolve(answer([]));

      // Assert
      expect(await listed()).toEqual([["api/src/todo.ts", "changed"], ["web/src/App.tsx", "new"]]);
      expect(await row()).toMatchObject({ commitRead: second.sha, list: { base: base.git("rev-parse", `${first.sha}^`) } });
    });

    it("gives the paths from the checkout's root whatever subfolder the session was opened in", async () => {
      // Arrange
      const w = worktree("sub");
      const done = w.commit("feat(todo): due date", { "api/src/todo.ts": "one\ntwo\n" });
      w.write({ "api/src/new.ts": "new\n" });
      await session(`${w.path}/api`, [done], { file: { touchedFiles: ["src/new.ts"] } });

      // Act
      await launch().expect(202);
      (await asked()).resolve(answer([]));

      // Assert
      expect(await listed()).toEqual([["api/src/new.ts", "new"], ["api/src/todo.ts", "changed"]]);
    });
  });

  describe("under way", () => {
    it("sends one request for two clicks, together or one after the other", async () => {
      // Arrange
      await openWork();

      // Act
      const both = await Promise.all([launch(), launch()]);
      const run = await asked();
      await launch().expect(202);
      run.resolve(answer([]));
      await settled("ready");
      await launch().expect(202);

      // Assert
      expect(both.map((r) => r.status)).toEqual([202, 202]);
      expect(ctx.todoRuns).toHaveLength(1);
      expect((await row())?.state).toBe("ready");
      expect(ctx.resumes).toEqual([]);
    });

    it("takes the session out of the archive, and puts its archive back once cancelled, its request stopped", async () => {
      // Arrange
      await openWork();
      await createSessionArchiveRepository(ctx.db).save({ sessionId: ID, runId: "run-work", archivedAt: new Date(at(30)), archivedWith: null });
      ctx.clock.set("2026-01-01T01:00:00.000Z");

      // Act
      await launch().expect(202);
      const run = await asked();
      const during = await one();
      await request(ctx.app).delete(url).expect(204);
      const after = await one();

      // Assert
      expect(during).toMatchObject({ isArchived: false, launchedReview: { state: "preparing" } });
      expect(run.input.signal.aborted).toBe(true);
      expect(after).toMatchObject({ isArchived: true, archivedAt: at(30), launchedReview: null, guidedLaunch: { block: null } });
      expect(await row()).toBeUndefined();
      expect((await request(ctx.app).delete(url)).status).toBe(404);
    });

    it("ends with the person's own archive", async () => {
      // Arrange
      await openWork();
      await launch().expect(202);
      const run = await asked();

      // Act
      await request(ctx.app).put(`/v1/sessions/${ID}/archive`).expect(204);

      // Assert
      expect(run.input.signal.aborted).toBe(true);
      expect(await row()).toBeUndefined();
      expect((await one()).isArchived).toBe(true);
    });

    it("keeps why it failed: too long, refused by Claude, an answer it cannot read, then is tried again", async () => {
      // Arrange
      await openWork();
      const failures: unknown[] = [];
      const failed = async () => {
        const { failure, detail } = await settled("failed");
        failures.push([failure, detail]);
      };

      // Act
      await launch().expect(202);
      await asked();
      await failed();
      const shown = await one();
      await launch().expect(202);
      (await asked(2)).reject(new RunError("run-failed", "Credit balance is too low"));
      await failed();
      await launch().expect(202);
      (await asked(3)).resolve({ answer: "", model: "x", durationMs: 1, tokens: null });
      await failed();
      await launch().expect(202);
      (await asked(4)).resolve(answer([]));
      const ready = await settled("ready");

      // Assert
      expect(failures).toEqual([["timeout", null], ["run_failed", "Credit balance is too low"], ["run_failed", null]]);
      expect(shown).toMatchObject({ guidedLaunch: { block: null }, launchedReview: { state: "failed", failure: "timeout" } });
      expect(ready).toMatchObject({ failure: null, detail: null });
    });

    it("fails with nothing left to read once the generated files are out, and « Fermer » drops it", async () => {
      // Arrange
      const w = worktree("gen");
      const done = w.commit("chore: client", { "web/src/client.gen.ts": "gen\n" });
      await session(w.path, [done]);

      // Act
      await launch().expect(202);
      (await asked()).resolve(answer([{ path: "web/src/client.gen.ts", isGenerated: true }]));
      const { failure } = await settled("failed");
      await request(ctx.app).delete(url).expect(204);

      // Assert
      expect(failure).toBe("nothing_to_read");
      expect((await one()).launchedReview).toBeNull();
    });

    it("starts a request cut by a restart of Selo Ops again, once", async () => {
      // Arrange
      await openWork();
      await launch().expect(202);
      await asked();
      const watch = ctx.restartedWatch();

      // Act
      await watch.tick();
      const again = await asked(2);
      await watch.tick();
      again.resolve(answer([]));

      // Assert
      expect(await listed()).toEqual([["api/src/todo.ts", "changed"], ["api/test/todo.test.ts", "new"]]);
      expect(ctx.todoRuns).toHaveLength(2);
    });
  });

  describe("once ready", () => {
    const CODE = "api/src/todo.ts";
    const TEST = "api/test/todo.test.ts";
    const sha = (text: string) => createHash("sha256").update(text).digest("hex");
    const guided = (what: string) => `/v1/sessions/${ID}/guided-review/${what}`;
    const read = async (path: string) => guidedReviewFileSchema.parse((await request(ctx.app).get(guided("file")).query({ path }).expect(200)).body);
    const validate = async (path: string, content?: string) => {
      const { hash } = await read(path);
      return request(ctx.app).post(guided("validate")).send({ runId: (await one()).runId, file: { path, hash, ...(content === undefined ? {} : { content }) } });
    };
    const comment = async (path: string, text: string, content?: string) => {
      const { hash } = await read(path);
      return request(ctx.app).put(guided("comment")).send({ runId: (await one()).runId, text, file: { path, hash, ...(content === undefined ? {} : { content }) } });
    };
    const act = async (what: "comments/send" | "finish" | "finish-alone") => request(ctx.app).post(guided(what)).send({ runId: (await one()).runId });
    const readings = () => ctx.db.select().from(sessionFileReadings);
    const states = async () => (await one()).guidedReview?.files.map((f) => [f.path, f.state, f.isEdited]);
    const prepared = async () => {
      await launch().expect(202);
      (await asked(ctx.todoRuns.length + 1)).resolve(answer([]));
      await settled("ready");
    };
    // Merged by a landing of Selo Ops, its worktree gone; the base branch moved on since.
    const mergedWork = async () => {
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

    it("waits on the person, « à traiter », its files from the worktree as it is on disk, nothing sent", async () => {
      // Arrange
      const w = await openWork();
      await prepared();

      // Act
      const s = await one();
      w.write({ [CODE]: "one\ntwo\nthree\n" });
      const file = await read(CODE);

      // Assert
      expect(s.state).toBe("job-done");
      expect(s.guidedReview).toMatchObject({ isWaiting: true, isLaunched: true, isResuming: false, base: base.git("rev-parse", "HEAD") });
      expect(s.guidedReview?.files.map((f) => [f.path, f.state])).toEqual([[CODE, "to-read"], [TEST, "to-read"]]);
      expect(s.attention).toEqual({ kind: "guided-review", isRead: false });
      expect(s.guidedLaunch).toBeNull();
      expect(file).toMatchObject({ content: "one\ntwo\nthree\n", base: "one\n", hash: sha("one\ntwo\nthree\n") });
      expect(ctx.resumes).toEqual([]);
    });

    it("reads and writes from the checkout's root for a session opened in a subfolder", async () => {
      // Arrange
      const w = worktree("sub");
      const done = w.commit("feat(todo): due date", { [CODE]: "one\ntwo\n" });
      await session(`${w.path}/api`, [done]);
      await prepared();

      // Act
      const file = await read(CODE);
      const res = await validate(CODE, "one\nmine\n");

      // Assert
      expect(file).toMatchObject({ content: "one\ntwo\n", base: "one\n" });
      expect(res.status).toBe(204);
      expect(readFileSync(join(w.path, CODE), "utf8")).toBe("one\nmine\n");
      expect(await states()).toEqual([[CODE, "validated", true]]);
    });

    it("goes on over a run the person started meanwhile: nothing taken while it works, what changed to read again", async () => {
      // Arrange
      const w = await openWork();
      await prepared();
      await validate(CODE).then((r) => expect(r.status).toBe(204));
      await validate(TEST).then((r) => expect(r.status).toBe(204));
      const { hash } = await read(CODE);

      // Act
      await session(w.path, [w.done], { run: { id: "run-next", phase: "working" } });
      const working = (await one()).guidedReview?.isWaiting;
      const refused = await request(ctx.app).post(guided("finish")).send({ runId: "run-next" });
      w.write({ [CODE]: "one\nTWO\n" });
      await session(w.path, [w.done], { run: { id: "run-next", phase: "turn-ended" } });
      const older = await request(ctx.app).post(guided("validate")).send({ runId: "run-work", file: { path: CODE, hash } });

      // Assert
      expect(working).toBe(false);
      expect(refusal(refused).slice(0, 2)).toEqual([409, "guided_not_waiting"]);
      expect(refusal(older).slice(0, 2)).toEqual([409, "run_changed"]);
      expect((await one()).guidedReview?.isWaiting).toBe(true);
      expect(await states()).toEqual([[CODE, "changed", false], [TEST, "validated", false]]);
    });

    it("keeps its readings beside an earlier review's done mark, and gives way to one the session came to since", async () => {
      // Arrange
      const list = { lane: "fastlane", base: null, checks: null, files: [{ path: TEST, from: null, component: "api", test: true, kind: "new" as const, line: "x", answer: null }] };
      const w = await openWork({ run: { guidedReview: { step: "done", file: "x.json", at: SINCE, list } } });
      await prepared();
      await validate(CODE).then((r) => expect(r.status).toBe(204));

      // Act
      const kept = await states();
      const later = new Date(ctx.clock.now().getTime() + 60_000).toISOString();
      await session(w.path, [w.done], { run: { id: "run-next", phase: "turn-ended", guidedReview: { step: "open", file: "x.json", at: later, list } } });
      const own = (await one()).guidedReview;

      // Assert
      expect(kept).toEqual([[CODE, "validated", false], [TEST, "to-read", false]]);
      expect(own).toMatchObject({ isLaunched: false, at: later });
      expect(own?.files.map((f) => f.path)).toEqual([TEST]);
    });

    it("reads a merged work at the commit of the launch, the edits kept, nothing written nor made", async () => {
      // Arrange
      await mergedWork();
      const worktrees = base.git("worktree", "list");

      // Act
      const file = await read(CODE);
      const [deleted, binary] = [await read("api/src/old.ts"), await read("api/src/logo.ts")];
      const res = await validate(CODE, "one\nmine\n");
      const edited = await read(CODE);
      const again = await request(ctx.app).post(guided("validate")).send({ runId: "run-work", file: { path: CODE, hash: file.hash, content: "one\nmine\n" } });
      const stale = await request(ctx.app).post(guided("validate")).send({ runId: "run-work", file: { path: CODE, hash: file.hash, content: "other\n" } });
      const commented = await comment(TEST, "Couvre le cas vide", "it.each()\n");
      const binaryRead = await validate("api/src/logo.ts");

      // Assert
      expect(file).toMatchObject({ content: "one\ntwo\n", base: "one\n", seen: null });
      expect(deleted).toMatchObject({ content: null, unreadable: "deleted", base: "old\n" });
      expect(binary).toMatchObject({ content: null, unreadable: "binary" });
      expect([res.status, again.status, commented.status, binaryRead.status]).toEqual([204, 204, 204, 204]);
      expect(refusal(stale).slice(0, 2)).toEqual([409, "guided_file_changed"]);
      expect(edited).toMatchObject({ content: "one\nmine\n", hash: sha("one\nmine\n"), base: "one\n", seen: null });
      expect((await one()).guidedReview?.files.map((f) => [f.path, f.state, f.isEdited, f.comment?.hasEdits ?? null])).toEqual([
        ["api/src/logo.ts", "validated", false, null],
        ["api/src/old.ts", "to-read", false, null],
        [CODE, "validated", true, null],
        [TEST, "commented", false, true],
      ]);
      expect(readFileSync(join(root, CODE), "utf8")).toBe("someone else's\n");
      expect(base.git("worktree", "list")).toBe(worktrees);
      expect(ctx.launches).toEqual([]);
    });

    it("ends with nothing sent once every file is validated, the session archived as before", async () => {
      // Arrange
      await openWork();
      await createSessionArchiveRepository(ctx.db).save({ sessionId: ID, runId: "run-work", archivedAt: new Date(at(30)), archivedWith: null });
      await prepared();
      await validate(CODE).then((r) => expect(r.status).toBe(204));

      // Act
      const early = await act("finish");
      await validate(TEST).then((r) => expect(r.status).toBe(204));
      const finished = await act("finish");
      const after = await one();

      // Assert
      expect(refusal(early).slice(0, 2)).toEqual([409, "guided_unfinished"]);
      expect(finished.status).toBe(204);
      expect(after).toMatchObject({ isArchived: true, archivedAt: at(30), guidedReview: null, launchedReview: null, guidedLaunch: { block: null } });
      expect([await row(), await readings()]).toEqual([undefined, []]);
      expect([ctx.resumes, ctx.launches]).toEqual([[], []]);
    });

    it("ends without the person, the comments not sent dropped, a merged work's too", async () => {
      // Arrange
      await mergedWork();
      await comment(CODE, "Plus court").then((r) => expect(r.status).toBe(204));

      // Act
      const res = await act("finish-alone");

      // Assert
      expect(res.status).toBe(204);
      expect([await row(), await readings()]).toEqual([undefined, []]);
      expect([ctx.resumes, ctx.launches]).toEqual([[], []]);
    });

    it("is never dropped over edits already written in the work's files", async () => {
      // Arrange
      await openWork();
      await prepared();
      await validate(CODE, "mine\n").then((r) => expect(r.status).toBe(204));

      // Act
      const res = await request(ctx.app).delete(url);

      // Assert
      expect(refusal(res).slice(0, 2)).toEqual([409, "guided_edited"]);
      expect((await row())?.state).toBe("ready");
      expect(await states()).toEqual([[CODE, "validated", true], [TEST, "to-read", false]]);
    });

    it("fails once its work is merged by hand, then is rebuilt as merged, the comments kept", async () => {
      // Arrange
      const w = await openWork();
      await prepared();
      await validate(TEST).then((r) => expect(r.status).toBe(204));
      await comment(CODE, "Plus court", "one\n").then((r) => expect(r.status).toBe(204));
      base.commit(w.done.subject, { [CODE]: "one\ntwo\n", [TEST]: "it()\n" }, 10);
      base.git("worktree", "remove", "--force", w.path);
      ctx.clock.set(at(200));

      // Act
      await ctx.watch().tick();
      const failed = await one();
      await prepared();
      const rebuilt = await one();

      // Assert
      expect(failed).toMatchObject({ guidedReview: null, launchedReview: { state: "failed", failure: "merged", isMerged: true } });
      expect(rebuilt.launchedReview).toMatchObject({ state: "ready", isMerged: true });
      expect(rebuilt.guidedReview?.files.map((f) => [f.path, f.state, f.comment])).toEqual([[CODE, "commented", { text: "Plus court", state: "kept", hasEdits: false }], [TEST, "to-read", null]]);
    });

    it("fails once its worktree went without a merge", async () => {
      // Arrange
      const w = await openWork();
      await prepared();
      base.git("worktree", "remove", "--force", w.path);

      // Act
      await ctx.watch().tick();

      // Assert
      expect((await one()).launchedReview).toMatchObject({ state: "failed", failure: "worktree_gone" });
    });

    // `session` BR-111.
    describe("the corrections", () => {
      const GUIDED = (name: string, message: string, options = "") => `/selo-flow:fastlane guided ${root}/.git/selo/guided-reviews/${name}.json: Guided review: ${message}${options} --questions none`;
      const listFile = (name: string) => JSON.parse(readFileSync(join(root, ".git", "selo", "guided-reviews", `${name}.json`), "utf8")) as ExportGuidedReview["list"];
      const ok = (res: request.Response) => expect(res.status).toBe(204);
      const later = (minutes: number) => new Date(ctx.clock.now().getTime() + minutes * 60_000).toISOString();
      // The run the corrections open in a session, as the export keeps its request: without its command, cut at 200 characters.
      const correcting = (prompt: string, run: Partial<ExportRun> = {}) => buildRun({ id: "run-guided", phase: "working", flow: "fastlane", skill: "fastlane", since: later(1), updatedAt: later(1), request: prompt.replace("/selo-flow:fastlane ", "").slice(0, 200), ...run });
      const resumed = async (w: { path: string; done: { sha: string; subject: string } }, run: Partial<ExportRun> = {}) => {
        const work = buildRun({ id: "run-work", phase: "job-done", flow: "fastlane", skill: "fastlane", request: "/selo-flow:fastlane add a due date", since: SINCE, commits: [w.done] });
        const current = correcting(ctx.resumes[0]!.prompt, run);
        ctx.seed.session(buildSessionFile({ sessionId: ID, root: w.path, repo: `${root}/.git`, runs: [current, work], current }));
        ctx.clock.set(later(5));
      };
      const REVIEW = () => `${root}/.claude/worktrees/due-date-review`;

      it("reach the reviewed session on its branch, its first word naming the list, its request and title unchanged", async () => {
        // Arrange
        const w = await openWork();
        await prepared();
        await comment(CODE, "Plus court", "one\n").then(ok);
        const before = await one();
        ctx.clock.set(later(1));

        // Act
        ok(await act("comments/send"));
        await resumed(w);
        const during = await one();

        // Assert
        expect(ctx.launches).toEqual([]);
        expect(ctx.resumes).toHaveLength(1);
        expect(ctx.resumes[0]).toMatchObject({ sessionId: ID, cwd: w.path });
        expect(ctx.resumes[0]!.prompt.startsWith(`/selo-flow:fastlane guided ${root}/.git/selo/guided-reviews/due-date-review.json: Guided review: comments on 1 file.\n\n${CODE}: « Plus court »`)).toBe(true);
        expect(ctx.resumes[0]!.prompt).toContain("```diff");
        expect(ctx.resumes[0]!.prompt.endsWith("marked open. --questions none")).toBe(true);
        expect(ctx.resumes[0]!.prompt).not.toContain("--worktree");
        expect(listFile("due-date-review")).toEqual((await row())!.list);
        expect(during).toMatchObject({ request: before.request, launchedReview: { state: "sent", followUpId: null }, guidedReview: { isLaunched: true, isWaiting: false, isResuming: true } });
        expect(during.title.toLowerCase()).toBe(before.title.toLowerCase());
        expect(refusal(await request(ctx.app).delete(url)).slice(0, 2)).toEqual([409, "guided_sent"]);
      });

      it("give way to the session's own list, its later rounds plain replies, until it is « Terminé » again", async () => {
        // Arrange
        const w = await openWork();
        await createSessionArchiveRepository(ctx.db).save({ sessionId: ID, runId: "run-work", archivedAt: new Date(at(30)), archivedWith: null });
        await prepared();
        await validate(TEST).then(ok);
        await comment(CODE, "Plus court").then(ok);
        ok(await act("comments/send"));
        const list = listFile("due-date-review");

        // Act
        const mark = (step: "open" | "done") => ({ guidedReview: { step, file: "x.json", at: later(3), list: { ...list, files: list.files.map((f) => ({ ...f, answer: f.path === CODE ? "Fait" : null })) } } });
        await resumed(w, { phase: "turn-ended", ...mark("open") });
        const back = await one();
        const file = await read(CODE);
        await validate(CODE).then(ok);
        ok(await act("finish"));
        await ctx.watch().tick();
        const held = await row();
        await resumed(w, { phase: "job-done", ...mark("done") });
        await ctx.watch().tick();
        const after = await one();

        // Assert
        expect(back.guidedReview).toMatchObject({ isLaunched: false, isWaiting: true });
        expect(back.guidedReview?.files.map((f) => [f.path, f.state, f.answer, f.comment?.state ?? null])).toEqual([[CODE, "to-read", "Fait", "answered"], [TEST, "validated", null, null]]);
        expect(file.content).toBe("one\ntwo\n");
        expect(ctx.resumes[1]!.prompt).toMatch(/^Guided review: finished, every file is validated\./);
        expect(held?.state).toBe("sent");
        expect([await row(), await readings()]).toEqual([undefined, []]);
        expect(after).toMatchObject({ isArchived: true, launchedReview: null, guidedReview: null });
      });

      it("wait again on the person when the session comes back with no list, its next word the first one's shape", async () => {
        // Arrange
        const w = await openWork();
        await prepared();
        await validate(CODE, "mine\n").then(ok);
        ok(await act("finish-alone"));
        await resumed(w, { phase: "turn-ended" });

        // Act
        const back = (await one()).guidedReview;
        const res = await act("finish-alone");

        // Assert
        expect(back).toMatchObject({ isLaunched: true, isWaiting: true });
        ok(res);
        expect(ctx.resumes.map((r) => r.prompt)).toEqual(Array(2).fill(GUIDED("due-date-review", `finish without me. The files left are not read, the comments not sent are dropped. The person edited these files, already on disk: ${CODE}. Keep their edits as they are, never rewritten. Mark done, test again what the review changed, then go on to the commit as the lane does.`)));
      });

      it("keep the review open, nothing marked sent, when the reply fails", async () => {
        // Arrange
        await openWork();
        await prepared();
        await comment(CODE, "Plus court").then(ok);
        ctx.answerResume(() => Promise.reject(new Error("boom")));

        // Act
        const res = await act("comments/send");

        // Assert
        expect(res.status).toBe(502);
        expect((await row())?.state).toBe("ready");
        expect((await readings())[0]?.commentSentAt).toBeNull();
      });

      it("are none for an edit put back: the review ends or is dropped, nothing sent nor made", async () => {
        // Arrange
        await openWork();
        await prepared();
        await validate(CODE, "mine\n").then(ok);
        await validate(CODE, "one\ntwo\n").then(ok);
        ok(await request(ctx.app).delete(url));
        const dropped = await row();
        await prepared();
        await validate(TEST).then(ok);
        await validate(CODE, "mine\n").then(ok);
        await validate(CODE, "one\ntwo\n").then(ok);

        // Act
        ok(await act("finish"));

        // Assert
        expect([dropped, await row(), await readings()]).toEqual([undefined, undefined, []]);
        expect([ctx.resumes, ctx.launches]).toEqual([[], []]);
      });

      it("of a merged work go to a new session under it, in a worktree at the commit read, the edits written, the readings carried", async () => {
        // Arrange
        await mergedWork();
        const { commitRead } = (await row())!;
        await validate(CODE, "one\nmine\n").then(ok);
        await validate("api/src/logo.ts").then(ok);
        await validate("api/src/old.ts").then(ok);
        await comment(TEST, "Couvre le cas vide").then(ok);
        const title = (await one()).title;

        // Act
        ok(await act("comments/send"));
        const reviewed = await one();

        // Assert
        const review = gitIn(REVIEW());
        expect(ctx.resumes).toEqual([]);
        expect(ctx.launches).toHaveLength(1);
        expect(ctx.launches[0]!.cwd).toBe(root);
        expect(ctx.launches[0]!.command).toContain(`/selo-flow:fastlane guided ${root}/.git/selo/guided-reviews/due-date-review.json: Guided review: comments on 1 file.\n\n${TEST}: « Couvre le cas vide »`);
        expect(ctx.launches[0]!.command.endsWith(" --worktree due-date-review --questions none")).toBe(true);
        expect(review.git("rev-parse", "HEAD")).toBe(commitRead);
        expect(review.git("status", "--porcelain")).toBe(`M ${CODE}`);
        expect(readFileSync(join(REVIEW(), CODE), "utf8")).toBe("one\nmine\n");
        expect(readFileSync(join(root, CODE), "utf8")).toBe("someone else's\n");
        expect(listFile("due-date-review")).toMatchObject({ base: (await row())!.list?.base });
        expect((await ctx.db.select().from(sessionParents)).map((p) => [p.sessionId, p.parentId])).toEqual([[LAUNCHED_SESSION_ID, ID]]);
        expect((await ctx.db.select().from(sessionNames)).map((n) => n.name)).toEqual([`Relecture : ${title}`]);
        expect((await readings()).map((r) => [r.sessionId, r.path, r.isValidated, r.isEdited, r.commentSentAt !== null, r.hash === createHash("sha256").update(r.path === "api/src/old.ts" ? "guided-review:deleted" : readFileSync(join(REVIEW(), r.path))).digest("hex")]).sort()).toEqual([
          [LAUNCHED_SESSION_ID, "api/src/logo.ts", true, false, false, true],
          [LAUNCHED_SESSION_ID, "api/src/old.ts", true, false, false, true],
          [LAUNCHED_SESSION_ID, CODE, true, true, false, true],
          [LAUNCHED_SESSION_ID, TEST, false, false, true, true],
        ]);
        expect(reviewed).toMatchObject({ guidedReview: null, launchedReview: { state: "sent", isMerged: true, followUpId: LAUNCHED_SESSION_ID } });
      });

      it("of a merged work go on in the new session, never named after its prompt, the files validated staying so", async () => {
        // Arrange
        await mergedWork();
        for (const path of [CODE, "api/src/logo.ts", "api/src/old.ts"]) await validate(path).then(ok);
        await comment(TEST, "Couvre le cas vide").then(ok);
        ok(await act("comments/send"));
        const list = listFile("due-date-review");

        // Act
        const current = correcting(ctx.launches[0]!.command, { phase: "turn-ended", guidedReview: { step: "open", file: "x.json", at: later(3), list } });
        ctx.seed.session(buildSessionFile({ sessionId: LAUNCHED_SESSION_ID, root: REVIEW(), repo: `${root}/.git`, current }));
        ctx.clock.set(later(5));
        const next = await one(LAUNCHED_SESSION_ID);

        // Assert
        expect(next.parentId).toBe(ID);
        expect(next.title).toMatch(/^(#\d+ )?Relecture : add a due date/);
        expect(next.guidedReview).toMatchObject({ isLaunched: false, isWaiting: true });
        expect(next.guidedReview?.files.map((f) => [f.path, f.state])).toEqual([["api/src/logo.ts", "validated"], ["api/src/old.ts", "validated"], [CODE, "validated"], [TEST, "to-read"]]);
        expect((await one()).guidedReview).toBeNull();
      });

      it("of a merged work are sent whatever the quota says, its session archived again as before, and can be reviewed again", async () => {
        // Arrange
        await mergedWork();
        await ctx.db.update(sessionLaunchedReviews).set({ archivedAt: new Date(at(30)) });
        await validate(CODE, "one\nmine\n").then(ok);
        ctx.answerUsage(() => Promise.resolve({ fiveHour: { utilization: 99, resetsAt: later(60) }, sevenDay: null }));

        // Act
        ok(await act("finish-alone"));
        const sent = await one();
        ctx.seed.session(buildSessionFile({ sessionId: LAUNCHED_SESSION_ID, root: REVIEW(), repo: `${root}/.git`, status: "ended", current: correcting(ctx.launches[0]!.command, { phase: "job-done" }) }));
        ctx.clock.set(later(5));
        const done = await one();
        await launch().expect(202);
        const again = await row();
        await request(ctx.app).delete(url).expect(204);

        // Assert
        expect(ctx.launches).toHaveLength(1);
        expect(sent).toMatchObject({ isArchived: true, archivedAt: at(30), launchedReview: { state: "sent" } });
        expect(done.guidedLaunch).toEqual({ block: null });
        expect(again).toMatchObject({ sentAt: null, followUpId: null, worktree: null });
      });

      it("make no worktree for a merged work's edit put back, nor with the CLI mode off", async () => {
        // Arrange
        await mergedWork();
        await validate(CODE, "mine\n").then(ok);
        await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: false } }).expect(200);

        // Act
        const off = await act("finish-alone");
        await validate(CODE, "one\ntwo\n").then(ok);
        const res = await act("finish-alone");

        // Assert
        expect(refusal(off).slice(0, 2)).toEqual([409, "cli_launch_off"]);
        ok(res);
        expect(existsSync(REVIEW())).toBe(false);
        expect(await row()).toBeUndefined();
        expect(ctx.launches).toEqual([]);
      });

      it("of a merged work keep the review and its worktree through a failed launch, tried again there, or in another once it is gone", async () => {
        // Arrange
        await mergedWork();
        await validate(CODE, "first\n").then(ok);
        ctx.answerLaunch(() => Promise.reject(new Error("boom")));

        // Act
        const failed = await act("finish-alone");
        const open = await row();
        await validate(CODE, "second\n").then(ok);
        const again = await act("finish-alone");
        const reused = readFileSync(join(REVIEW(), CODE), "utf8");
        base.git("worktree", "remove", "--force", REVIEW());
        ctx.answerLaunch(() => Promise.resolve({ id: "bg-1234", sessionId: LAUNCHED_SESSION_ID }));
        ok(await act("finish-alone"));

        // Assert
        expect([failed.status, again.status]).toEqual([502, 502]);
        expect(open).toMatchObject({ state: "ready", worktree: REVIEW(), sentAt: null });
        expect(reused).toBe("second\n");
        expect(ctx.launches.map((l) => / --worktree (\S+)/.exec(l.command)?.[1])).toEqual(["due-date-review", "due-date-review", "due-date-review-2"]);
        expect(readFileSync(join(`${REVIEW()}-2`, CODE), "utf8")).toBe("second\n");
      });

      it("of a merged work leave a clean worktree when the review is dropped after a failed launch", async () => {
        // Arrange
        await mergedWork();
        await validate(CODE, "mine\n").then(ok);
        ctx.answerLaunch(() => Promise.reject(new Error("boom")));
        expect((await act("finish-alone")).status).toBe(502);

        // Act
        ok(await request(ctx.app).delete(url));

        // Assert
        expect(gitIn(REVIEW()).git("status", "--porcelain")).toBe("");
        expect(await row()).toBeUndefined();
      });

      it("of a merged work hold their worktree from « Nettoyer » until the new session is in it", async () => {
        // Arrange
        await mergedWork();
        await comment(CODE, "Plus court").then(ok);
        const skip = async () => cleanupPreviewSchema.parse((await request(ctx.app).get(`/v1/projects/${rootKeyOf(root)}/worktrees/cleanup`).expect(200)).body).worktrees.map((x) => [x.worktree, x.skip]);

        // Act
        ok(await act("comments/send"));
        const before = await skip();
        ctx.seed.session(buildSessionFile({ sessionId: LAUNCHED_SESSION_ID, root: REVIEW(), repo: `${root}/.git`, current: correcting(ctx.launches[0]!.command) }));
        await new Promise((resolve) => setImmediate(resolve));
        const entered = await skip();

        // Assert
        expect(before).toEqual([["due-date-review", "guided_review"]]);
        expect(entered).toEqual([["due-date-review", "live_session"]]);
      });

      it("of a detached project's merged work start in its base checkout, its selo files left to selo", async () => {
        // Arrange
        mkdirSync(join(root, ".selo"), { recursive: true });
        renameSync(join(root, "selo.yaml"), join(root, ".selo", "selo.yaml"));
        base.git("commit", "-q", "-am", "chore: detached");
        writeFileSync(join(root, ".git", "info", "exclude"), ".selo/\n");
        await mergedWork();
        await validate(CODE, "mine\n").then(ok);

        // Act
        ok(await act("finish-alone"));

        // Assert
        expect(ctx.launches[0]!.cwd).toBe(root);
        expect(ctx.launches[0]!.command).toContain(" --worktree due-date-review --questions none");
        expect(existsSync(join(REVIEW(), ".selo"))).toBe(false);
        expect(gitIn(REVIEW()).git("status", "--porcelain")).toBe(`M ${CODE}`);
      });

      // A send Claude Code gives no answer to in time, or cut by a restart: whether it went is read from the sessions.
      describe("whose outcome is not known", () => {
        const timeout = () => Promise.reject(new LaunchError("timeout", null));
        const cancel = () => request(ctx.app).delete(url);
        const follow = (current: Partial<ExportRun> = {}) =>
          ctx.seed.session(buildSessionFile({ sessionId: LAUNCHED_SESSION_ID, root: REVIEW(), repo: `${root}/.git`, current: correcting(ctx.launches[0]!.command, current) }));
        const tick = async (minutes: number) => {
          ctx.clock.set(later(minutes));
          await ctx.watch().tick();
        };

        it("of a merged work are the new session's once it shows, never sent twice nor taken back", async () => {
          // Arrange
          await mergedWork();
          await validate(CODE, "mine\n").then(ok);
          await validate("api/src/logo.ts").then(ok);
          await comment(TEST, "Couvre le cas vide").then(ok);
          ctx.answerLaunch(timeout);
          const { title } = await one();

          // Act
          const sent = await act("comments/send");
          const waiting = (await one()).guidedReview?.isWaiting;
          const refused = [await act("comments/send"), await validate(CODE, "other\n"), await cancel(), await request(ctx.app).put(`/v1/sessions/${ID}/archive`)];
          writeFileSync(join(REVIEW(), CODE), "the session's\n");
          follow();
          await tick(2);

          // Assert
          expect(refusal(sent).slice(0, 2)).toEqual([504, "launch_timeout"]);
          expect(waiting).toBe(false);
          expect(refused.map((r) => refusal(r).slice(0, 2))).toEqual([[409, "guided_not_waiting"], [409, "guided_not_waiting"], [409, "guided_sending"], [409, "guided_sending"]]);
          expect(ctx.launches).toHaveLength(1);
          expect(await row()).toMatchObject({ state: "sent", followUpId: LAUNCHED_SESSION_ID, attempt: null });
          expect(readFileSync(join(REVIEW(), CODE), "utf8")).toBe("the session's\n");
          expect((await readings()).map((r) => [r.sessionId, r.path, r.isValidated, r.commentSentAt !== null, r.content]).sort()).toEqual([
            [LAUNCHED_SESSION_ID, "api/src/logo.ts", true, false, null],
            [LAUNCHED_SESSION_ID, CODE, true, false, "mine\n"],
            [LAUNCHED_SESSION_ID, TEST, false, true, "it()\n"],
          ]);
          expect(await one(LAUNCHED_SESSION_ID)).toMatchObject({ parentId: ID, name: `Relecture : ${title}` });
        });

        it("of a merged work can go again once no session came, in the same worktree, or be dropped, that worktree left clean", async () => {
          // Arrange
          await mergedWork();
          await validate(CODE, "mine\n").then(ok);
          ctx.answerLaunch(timeout);
          await act("finish-alone");
          await tick(1);
          const early = (await row())?.attempt?.isPending;
          await tick(3);

          // Act
          const back = (await one()).guidedReview?.isWaiting;
          const again = await act("finish-alone");
          await tick(4);
          ok(await cancel());

          // Assert
          expect([early, back]).toEqual([true, true]);
          expect(again.status).toBe(504);
          expect(ctx.launches.map((l) => / --worktree (\S+)/.exec(l.command)?.[1])).toEqual(["due-date-review", "due-date-review"]);
          expect(gitIn(REVIEW()).git("status", "--porcelain")).toBe("");
          expect(await row()).toBeUndefined();
        });

        it.each<[string, () => void]>([
          ["whose files changed", () => writeFileSync(join(REVIEW(), CODE), "someone's\n")],
          ["with a file of its own", () => writeFileSync(join(REVIEW(), "new.ts"), "new\n")],
          ["whose branch moved", () => void gitIn(REVIEW()).commit("feat: other", { [CODE]: "mine\n" }, 400)],
        ])("of a merged work leave alone a worktree %s", async (_what, touch) => {
          // Arrange
          await mergedWork();
          await validate(CODE, "mine\n").then(ok);
          ctx.answerLaunch(() => Promise.reject(new Error("boom")));
          await act("finish-alone");
          touch();
          const left = readFileSync(join(REVIEW(), CODE), "utf8");

          // Act
          await act("finish-alone");
          ok(await cancel());

          // Assert
          expect(ctx.launches.map((l) => / --worktree (\S+)/.exec(l.command)?.[1])).toEqual(["due-date-review", "due-date-review-2"]);
          expect(readFileSync(join(REVIEW(), CODE), "utf8")).toBe(left);
          expect(gitIn(`${REVIEW()}-2`).git("status", "--porcelain")).toBe("");
        });

        it("to the reviewed session are its once their run shows, after a restart too, the hold kept until it is « Terminé »", async () => {
          // Arrange
          const w = await openWork();
          await prepared();
          await comment(CODE, "Plus court").then(ok);
          ctx.answerResume(timeout);

          // Act
          const sent = await act("comments/send");
          await resumed(w, { phase: "turn-ended" });
          await ctx.restartedWatch().tick();
          const taken = await row();
          await resumed(w, { phase: "job-done" });
          await ctx.watch().tick();

          // Assert
          expect(refusal(sent).slice(0, 2)).toEqual([504, "reply_timeout"]);
          expect(taken).toMatchObject({ state: "sent", attempt: null });
          expect(ctx.resumes).toHaveLength(1);
          expect(await row()).toBeUndefined();
        });

        it("to the reviewed session wait again on the person once no run came, the comments still to send", async () => {
          // Arrange
          await openWork();
          await prepared();
          await comment(CODE, "Plus court").then(ok);
          ctx.answerResume(timeout);
          await act("comments/send");

          // Act
          await tick(4);

          // Assert
          expect((await one()).guidedReview?.isWaiting).toBe(true);
          expect((await readings())[0]?.commentSentAt).toBeNull();
          ok(await cancel());
        });
      });

      it("refuse the archive while they are on their way, a restart meanwhile taking them up", async () => {
        // Arrange
        const w = await openWork();
        await prepared();
        await comment(CODE, "Plus court").then(ok);
        let answered: (job: { id: string; sessionId: string }) => void = () => undefined;
        ctx.answerResume(() => new Promise((resolve) => (answered = resolve)));
        const sending = act("comments/send").then((r) => r);
        await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1), { timeout: 10_000 });

        // Act
        const archived = await request(ctx.app).put(`/v1/sessions/${ID}/archive`);
        await resumed(w);
        await ctx.restartedWatch().tick();
        const taken = await row();
        answered({ id: "bg-1234", sessionId: ID });

        // Assert
        expect(refusal(archived).slice(0, 2)).toEqual([409, "guided_sending"]);
        expect(taken).toMatchObject({ state: "sent", attempt: null });
        ok(await sending);
        expect((await one()).isArchived).toBe(false);
      });

      it("of a merged work show as changed a validated file the new session rewrote as it started", async () => {
        // Arrange
        await mergedWork();
        await validate(CODE).then(ok);
        await comment(TEST, "Couvre le cas vide").then(ok);
        ctx.answerLaunch(() => {
          writeFileSync(join(REVIEW(), CODE), "rewritten\n");
          return Promise.resolve({ id: "bg-1234", sessionId: LAUNCHED_SESSION_ID });
        });

        // Act
        ok(await act("comments/send"));
        ctx.seed.session(buildSessionFile({ sessionId: LAUNCHED_SESSION_ID, root: REVIEW(), repo: `${root}/.git`, current: correcting(ctx.launches[0]!.command, { phase: "turn-ended", guidedReview: { step: "open", file: "x.json", at: later(3), list: listFile("due-date-review") } }) }));
        ctx.clock.set(later(5));

        // Assert
        expect((await one(LAUNCHED_SESSION_ID)).guidedReview?.files.find((f) => f.path === CODE)?.state).toBe("changed");
        expect((await readings()).find((r) => r.path === CODE)?.content).toBe("one\ntwo\n");
      });

      it("carry an edit validated just before them", async () => {
        // Arrange
        await mergedWork();
        await comment(TEST, "Couvre le cas vide").then(ok);
        const { hash } = await read(CODE);

        // Act
        const [validated, sent] = await Promise.all([
          request(ctx.app).post(guided("validate")).send({ runId: "run-work", file: { path: CODE, hash, content: "mine\n" } }),
          request(ctx.app).post(guided("comments/send")).send({ runId: "run-work" }),
        ]);

        // Assert
        ok(sent);
        expect(readFileSync(join(REVIEW(), CODE), "utf8") === "mine\n").toBe(validated.status === 204);
      });

      it("of a merged work leave nothing of a worktree git could not make", async () => {
        // Arrange
        await mergedWork();
        await validate(CODE, "mine\n").then(ok);
        const hook = join(root, ".git", "hooks", "post-checkout");
        mkdirSync(dirname(hook), { recursive: true });
        writeFileSync(hook, "#!/bin/sh\nexit 1\n", { mode: 0o755 });

        // Act
        const failed = await act("finish-alone");
        const left = [base.git("branch", "--list", "worktree-due-date-review"), existsSync(REVIEW()), (await row())?.worktree];
        rmSync(hook);
        ok(await act("finish-alone"));

        // Assert
        expect(refusal(failed).slice(0, 2)).toEqual([502, "git_failed"]);
        expect(left).toEqual(["", false, null]);
        expect(ctx.launches[0]!.command).toContain(" --worktree due-date-review ");
      });

      it("of a merged work give the ticket of their session a request the person can read", async () => {
        // Arrange
        await mergedWork();
        await comment(CODE, "Plus court", "one\n").then(ok);

        // Act
        ok(await act("comments/send"));

        // Assert
        const { tickets } = (await request(ctx.app).get(`/v1/projects/${rootKeyOf(root)}/tickets`).expect(200)).body as { tickets: { sessionId: string | null; fields: { description?: string } }[] };
        expect(tickets.find((x) => x.sessionId === LAUNCHED_SESSION_ID)?.fields.description).toBe(`Corrections de la relecture guidée de « ${(await one()).title} ».`);
      });
    });

    it("refuses an archive that would leave the person's edits uncommitted in the work's files, until they are put back", async () => {
      // Arrange
      await openWork();
      await prepared();
      await validate(CODE, "mine\n").then((r) => expect(r.status).toBe(204));
      const archive = () => request(ctx.app).put(`/v1/sessions/${ID}/archive`);

      // Act
      const refused = await archive();
      const kept = [(await one()).isArchived, (await row())?.state];
      await validate(CODE, "one\ntwo\n");
      await archive().expect(204);

      // Assert
      expect(refusal(refused).slice(0, 2)).toEqual([409, "guided_edited"]);
      expect(kept).toEqual([false, "ready"]);
      expect(await row()).toBeUndefined();
    });
  });

  // `project` BR-55.
  describe("the merge hold", () => {
    const project = () => `/v1/projects/${rootKeyOf(root)}`;
    const merge = () => request(ctx.app).post(`${project()}/landings/due-date/launch`).send({});
    const landing = async () => ((await request(ctx.app).get(`${project()}/landings`).expect(200)).body as { entries: { worktree: string; isHeld: boolean; isInGuidedReview: boolean }[] }).entries.map((e) => [e.worktree, e.isHeld, e.isInGuidedReview]);
    const registered = async (options?: Parameters<typeof openWork>[0]) => {
      const w = await openWork(options);
      ctx.seed.project(buildProjectFile({ root: w.path, repo: `${root}/.git`, branch: "worktree-due-date", baseBranch: "main" }));
      entry("due-date", w.done.sha, "ready");
      return w;
    };

    it("lands the entry by nobody from the click: « Merger », a train, Selo Ops' own landing; freed once the review ends", async () => {
      // Arrange
      await registered();
      await request(ctx.app).put(`${project()}/settings`).send({ SELO_MERGE: "auto" }).expect(200);
      const other = worktree("other");
      const done = other.commit("feat(other): x", { "api/src/other.ts": "x\n" });
      entry("other", done.sha, "ready");
      const before = await landing();

      // Act
      await launch().expect(202);
      const alone = await merge();
      const train = await request(ctx.app).post(`${project()}/landings/train`).send({ worktrees: ["due-date", "other"] });
      const held = [await landing(), (await one()).landingEntry];
      rmSync(join(root, ".git", "selo", "landings", "other.json"));
      await ctx.app.autoLanding().tick();
      const launchedWhileHeld = [...ctx.launches];
      await request(ctx.app).delete(url).expect(204);
      await ctx.app.autoLanding().tick();

      // Assert
      expect(before).toEqual([["due-date", false, false], ["other", false, false]]);
      expect([alone, train].map((r) => refusal(r).slice(0, 2))).toEqual([[409, "landing_guided_review"], [409, "landing_guided_review"]]);
      expect(held).toEqual([[["due-date", false, true], ["other", false, false]], expect.objectContaining({ status: "ready", isHeld: false, isInGuidedReview: true })]);
      expect(launchedWhileHeld).toEqual([]);
      expect(ctx.launches).toHaveLength(1);
    });

    it("refuses « Valider et merger », its own review left waiting, until the guided one ends, by an archive too", async () => {
      // Arrange
      await registered({ run: { review: { kind: "code", reason: "migration" } } });
      const validateReview = () => request(ctx.app).post(`/v1/sessions/${ID}/review/validate`).send({ runId: "run-work" });
      await launch().expect(202);

      // Act
      const during = await validateReview();
      const waiting = (await one()).review?.isValidated;
      await request(ctx.app).delete(url).expect(204);
      await launch().expect(202);
      const heldAgain = await landing();
      await request(ctx.app).put(`/v1/sessions/${ID}/archive`).expect(204);
      const freed = await landing();
      await request(ctx.app).delete(`/v1/sessions/${ID}/archive`).expect(204);
      const merged = await merge();

      // Assert
      expect(refusal(during).slice(0, 2)).toEqual([409, "landing_guided_review"]);
      expect(waiting).toBe(false);
      expect([heldAgain, freed]).toEqual([[["due-date", false, true]], [["due-date", false, false]]]);
      expect(merged.status).toBe(201);
    });

    it("refuses the review clicked while a landing of its worktree starts, the landing going on", async () => {
      // Arrange
      await registered();
      let started: (job: { id: string; sessionId: string }) => void = () => undefined;
      ctx.answerLaunch(() => new Promise((resolve) => (started = resolve)));
      const merging = merge().then((r) => r);
      await vi.waitFor(() => expect(ctx.launches).toHaveLength(1), { timeout: 10_000 });

      // Act
      const res = await launch();
      const held = await row();
      started({ id: "bg-1234", sessionId: LANDING });

      // Assert
      expect(refusal(res)).toEqual([409, "guided_launch_blocked", "landing"]);
      expect(held).toBeUndefined();
      expect((await merging).status).toBe(201);
      expect(ctx.todoRuns).toHaveLength(0);
    });

    it("leaves the worktree to « Nettoyer » only once the review ends", async () => {
      // Arrange
      const w = worktree("due-date");
      const done = w.commit("feat(todo): due date", { "api/src/todo.ts": "one\ntwo\n" });
      base.commit(done.subject, { "api/src/todo.ts": "one\ntwo\n" }, 10);
      await session(w.path, [done], { file: { status: "ended" } });
      const skip = async () => cleanupPreviewSchema.parse((await request(ctx.app).get(`${project()}/worktrees/cleanup`).expect(200)).body).worktrees.map((x) => [x.worktree, x.skip]);

      // Act
      await launch().expect(202);
      const held = await skip();
      await request(ctx.app).delete(url).expect(204);

      // Assert
      expect(held).toEqual([["due-date", "guided_review"]]);
      expect(await skip()).toEqual([["due-date", null]]);
    });
  });
});
