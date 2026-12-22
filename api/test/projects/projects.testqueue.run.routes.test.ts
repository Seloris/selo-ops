import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { projectTestBranches, type ProjectTestBranch } from "../../src/features/projects/projects.table.js";
import { landingsResponseSchema, takenViewSchema } from "../../src/features/projects/projects.schema.js";
import type { ExportRun } from "../../src/features/sessions/sessions.export.js";
import { createSessionLinkRepository } from "../../src/features/sessions/sessions.repository.js";
import { sessionsListSchema } from "../../src/features/sessions/sessions.schema.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildProjectFile, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { createTestContext } from "../setup.js";

// `project` BR-58 to BR-60: « Tester » and its update, « Validé » and its merge, then the branches that skip their test,
// through the plugin's own `landing.mjs` on a real repository in a temporary folder.

const slash = (path: string) => path.replace(/\\/g, "/");
const PLUGIN = resolve(import.meta.dirname, "../../../plugins/selo-flow");
const problemOf = (res: { body: unknown }) => res.body as ProblemDetails;
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

describe("a branch under test in the main checkout", { timeout: 90_000 }, () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let root: string;
  let id: string;
  let home: string;
  let launched: number;

  beforeAll(async () => {
    ctx = await createTestContext({ replyStopPoll: { intervalMs: 10, attempts: 5 } });
    // Where the plugin reads the live sessions: never the person's.
    home = mkdtempSync(join(tmpdir(), "selo-ops-claude-home-"));
    mkdirSync(join(home, "sessions"));
    vi.stubEnv("SELO_CLAUDE_HOME", home);
  });
  afterAll(() => {
    vi.unstubAllEnvs();
    rmSync(home, { recursive: true, force: true });
  });

  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  const setProject = (env: Record<string, string>) => write(".claude/settings.local.json", JSON.stringify({ env }));
  const setCli = (cliLaunch: boolean) => request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch } }).expect(200);
  const landing = (...args: string[]) => execFileSync(process.execPath, [join(PLUGIN, "scripts/landing.mjs"), ...args], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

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
    git(root, "init", "-q", "-b", "main");
    for (const [key, value] of [["user.email", "test@example.com"], ["user.name", "Test"], ["commit.gpgsign", "false"], ["core.autocrlf", "false"]] as const) git(root, "config", key, value);
    write(".gitignore", ".claude/\n");
    write("app.txt", "start\n");
    git(root, "add", ".gitignore", "app.txt");
    git(root, "commit", "-q", "-m", "chore: start");
  });

  const pathOf = (name: string) => `${root}/.claude/worktrees/${name}`;
  const session = async (sessionId: string, folder: string, phase: ExportRun["phase"], sha?: string) => {
    const current = buildRun({ phase, ...(sha === undefined ? {} : { commits: [{ sha, subject: "feat(home): work" }] }) });
    ctx.seed.session(buildSessionFile({ sessionId, root: folder, repo: `${root}/.git`, writtenAt: "2026-11-23T09:59:00.000Z", current, runs: [current] }));
    await createSessionLinkRepository(ctx.db).saveMany([{ sessionId, origin: "cli", jobId: `bg-${sessionId}`, bridgeSessionId: null, desktopSessionId: null }]);
  };
  // A finished branch, registered by the plugin, one second after the last.
  let registered = 0;
  const work = async (name: string, files: Record<string, string> = { [`${name}.txt`]: "1\n" }, { isKnown = true, review }: { isKnown?: boolean; review?: object } = {}) => {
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
  const onBase = (file: string, text: string) => {
    write(file, text);
    git(root, "add", file);
    git(root, "commit", "-q", "-m", `fix: ${file}`);
  };
  const landings = async () => landingsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/landings`).expect(200)).body);
  const underTest = async () => (await landings()).testQueue?.underTest ?? null;
  const entryOf = async (name: string) => (await landings()).entries.find((e) => e.worktree === name);
  const post = (name: string, action: "test" | "validate" | "merge-untested" | "launch", body: object = {}) => request(ctx.app).post(`/v1/projects/${id}/landings/${name}/${action}`).send(body);
  const take = async (name: string) => takenViewSchema.parse((await post(name, "test").expect(200)).body);
  const validated = async (name: string) => takenViewSchema.parse((await post(name, "validate").expect(200)).body);
  const choose = (name: string, isTested: boolean) => request(ctx.app).put(`/v1/projects/${id}/landings/${name}/test-choice`).send({ isTested }).expect(200);
  const head = () => git(root, "branch", "--show-current");
  const tick = () => ctx.testQueue.tick();
  const later = async () => {
    ctx.clock.set(new Date(ctx.clock.now().getTime() + 31_000).toISOString());
    await tick();
  };
  const row = (branch: string, values: Partial<ProjectTestBranch>) => ctx.db.insert(projectTestBranches).values({ projectId: id, branch, since: ctx.clock.now(), ...values });
  // The landing session's own command, then its end.
  const lands = async (name: string, sessionId = `l-${String(launched)}`) => {
    landing("land", name, "--yes");
    await session(sessionId, root, "job-done");
  };

  describe("« Tester »", () => {
    it("puts the checkout on the branch itself, updated with the base branch, its work still one commit", async () => {
      // Arrange
      await work("tags");
      onBase("app.txt", "moved\n");
      write(".planning/tickets.json", "{}\n");

      // Act
      const taken = await take("tags");

      // Assert
      expect(taken).toEqual({ branch: "wt-tags", state: "testing", since: "2026-11-23T10:00:00.000Z", passes: 1, conflicts: [], sessionId: null, agent: null, failure: null, problem: null, fix: null });
      expect(await underTest()).toEqual(taken);
      expect((await entryOf("tags"))?.sessionId).toBe("s-tags");
      expect(head()).toBe("wt-tags");
      expect(existsSync(pathOf("tags"))).toBe(false);
      expect(readFileSync(join(root, "app.txt"), "utf8")).toBe("moved\n");
      expect(git(root, "rev-list", "--count", "main..HEAD")).toBe("1");
      expect(git(root, "log", "-1", "--format=%s")).toBe("feat(home): tags");
      expect(existsSync(join(root, ".planning/tickets.json"))).toBe(true);
      expect(ctx.launches).toEqual([]);
    });

    it("names each change not committed, the checkout untouched", async () => {
      // Arrange
      await work("tags");
      write("app.txt", "edited\n");
      write("draft.txt", "x\n");

      // Act
      const problem = problemOf(await post("tags", "test").expect(409));

      // Assert
      expect(problem.code).toBe("checkout_dirty");
      expect(problem.files).toEqual([{ file: "app.txt", change: "modified" }, { file: "draft.txt", change: "new" }]);
      expect(head()).toBe("main");
      expect(existsSync(pathOf("tags"))).toBe(true);
      expect(await underTest()).toBeNull();
      expect((await entryOf("tags"))?.test?.isAwaiting).toBe(true);
    });

    it("names the changes of the branch's own worktree, which cannot be freed", async () => {
      // Arrange
      await work("tags");
      write(".claude/worktrees/tags/draft.txt", "x\n");

      // Act
      const problem = problemOf(await post("tags", "test").expect(409));

      // Assert
      expect(problem).toMatchObject({ code: "worktree_not_freed", files: [{ file: "draft.txt", change: "new" }] });
      expect(head()).toBe("main");
    });

    it.each([
      ["test_queue_off", () => { setProject({}); }],
      ["branch_not_waiting", async () => { await choose("tags", false); }],
      ["checkout_other_branch", () => { git(root, "switch", "-q", "-c", "spike"); }],
      ["checkout_session_working", () => session("s-free", root, "working")],
      ["session_working", () => session("s-tags", pathOf("tags"), "working")],
      ["branch_under_test", async () => { await work("export"); await take("export"); }],
      ["landing_running", async () => { await work("export"); await choose("export", false); await post("export", "launch").expect(201); }],
      ["plugin_too_old", () => { ctx.seed.plugins(JSON.stringify({ plugins: { "selo-flow@selo": [{ installPath: PLUGIN, version: "3.27.0", scope: "user" }] } })); }],
    ] as [string, () => unknown][])("refuses %s, nothing changed", async (code, arrange) => {
      // Arrange
      await work("tags");
      await arrange();
      const before = [head(), git(root, "rev-parse", "wt-tags")];

      // Act, Assert
      expect(problemOf(await post("tags", "test").expect(409)).code).toBe(code);
      expect([head(), git(root, "rev-parse", "wt-tags")]).toEqual(before);
      expect(existsSync(pathOf("tags"))).toBe(true);
    });

    it("refuses a branch held by its review, and an entry that does not exist", async () => {
      // Arrange
      await work("tags", undefined, { review: { kind: "functional", reason: null, points: [] } });

      // Act, Assert
      expect(problemOf(await post("tags", "test").expect(409)).code).toBe("landing_held");
      await post("nope", "test").expect(404);
    });

    it("sees a session launched in the checkout while its checks ran", async () => {
      // Arrange
      await work("tags");
      ctx.answerStop(() => session("s-free", root, "working"));

      // Act, Assert
      expect(problemOf(await post("tags", "test").expect(409)).code).toBe("checkout_session_working");
      expect(head()).toBe("main");
      expect(existsSync(pathOf("tags"))).toBe(true);
      expect(await underTest()).toBeNull();
      expect((await entryOf("tags"))?.test?.isAwaiting).toBe(true);
    });

    it("logs why the plugin failed, as the page says", async () => {
      // Arrange
      await work("tags");
      write(".git/MERGE_HEAD", `${git(root, "rev-parse", "main")}\n`);
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

      // Act
      const problem = problemOf(await post("tags", "test").expect(409));

      // Assert
      const logged = warn.mock.calls.map((c) => c.join(" "));
      warn.mockRestore();
      expect(problem.code).toBe("test_failed");
      expect(logged).toEqual([expect.stringContaining("mid-merge")]);
    });

    it("refuses the second of two clicks", async () => {
      // Arrange
      await work("tags");

      // Act
      const answers = await Promise.all([post("tags", "test"), post("tags", "test")]);

      // Assert
      expect(answers.map((r) => r.status).sort()).toEqual([200, 409]);
      expect(problemOf(answers.find((r) => r.status === 409)!).code).toBe("test_action_running");
      expect((await underTest())?.passes).toBe(1);
    });

    describe("with a conflict", () => {
      beforeEach(async () => {
        await work("tags", { "app.txt": "tags\n" });
        onBase("app.txt", "base\n");
      });

      it("starts a session in the checkout, and the test once the update is done", async () => {
        // Act
        const taken = await take("tags");

        // Assert
        expect(taken).toMatchObject({ state: "updating", passes: 0, conflicts: ["app.txt"], sessionId: "l-1", agent: "working" });
        expect(ctx.launches).toHaveLength(1);
        expect(ctx.launches[0]).toMatchObject({ cwd: root, isAutoMode: true });
        expect(ctx.launches[0]?.command).toContain("wt-tags");
        expect(ctx.launches[0]?.command).toContain("reference/rules-landing.md");

        // While it works, nothing else moves the checkout.
        await session("l-1", root, "working");
        write("app.txt", "both\n");
        git(root, "add", "app.txt");
        await later();
        expect((await underTest())?.state).toBe("updating");
        expect(problemOf(await post("tags", "test").expect(409)).code).toBe("checkout_session_working");

        // Its turn over.
        await session("l-1", root, "job-done");
        // Not read as stopped until the next tick runs the update again.
        expect(await underTest()).toMatchObject({ state: "updating", agent: "working", failure: null });
        await tick();
        expect(await underTest()).toMatchObject({ state: "testing", passes: 1, conflicts: [], sessionId: null, failure: null });
        expect(git(root, "rev-list", "--count", "main..HEAD")).toBe("1");
        expect(git(root, "status", "--porcelain")).toBe("");
      });

      it("keeps the update when its session stopped before the end", async () => {
        // Arrange
        await take("tags");
        await session("l-1", root, "stopped");
        expect(await underTest()).toMatchObject({ state: "updating", agent: "working" });

        // Act
        await tick();

        // Assert
        expect(await underTest()).toMatchObject({ state: "updating", conflicts: ["app.txt"], agent: "stopped" });
        expect(problemOf(await post("tags", "validate").expect(409)).code).toBe("test_not_ready");
      });

      it("says why no session started, « Tester » again starting it", async () => {
        // Arrange
        await setCli(false);

        // Act
        const taken = await take("tags");
        await setCli(true);
        const again = await take("tags");

        // Assert
        expect(taken).toMatchObject({ state: "updating", conflicts: ["app.txt"], sessionId: null, failure: { code: "cli_launch_off" } });
        expect(again).toMatchObject({ state: "updating", sessionId: "l-1", failure: null });
      });
    });
  });

  describe("« Validé »", () => {
    it.each([["Je le lance", {}], ["Seul quand rien n'attend", { SELO_MERGE: "auto" }]])("puts the checkout back and starts the merge under « %s », the branch gone once merged", async (_name, env) => {
      // Arrange
      setProject({ SELO_TEST_QUEUE: "on", ...env });
      await work("tags");
      await take("tags");

      // Act
      const taken = await validated("tags");

      // Assert
      expect(taken).toMatchObject({ state: "merging", sessionId: "l-1", failure: null });
      expect(head()).toBe("main");
      expect(ctx.launches.map((l) => l.command)).toEqual([expect.stringContaining("Land the worktree tags")]);
      expect(problemOf(await post("tags", "validate").expect(409)).code).toBe("merge_started");

      await tick();
      expect((await underTest())?.state).toBe("merging");
      await lands("tags");
      await tick();
      expect(await underTest()).toBeNull();
      expect(await ctx.db.select().from(projectTestBranches)).toEqual([]);
      expect(git(root, "log", "-1", "--format=%s")).toBe("feat(home): tags");
    });

    it("registers again a branch that moved since its entry, its work still one commit", async () => {
      // Arrange
      await work("tags");
      await take("tags");
      onBase("tags.txt", "fixed\n");

      // Act
      await validated("tags");

      // Assert
      expect(git(root, "rev-list", "--count", "main..wt-tags")).toBe("1");
      expect(git(root, "show", "wt-tags:tags.txt")).toBe("fixed");
      expect(git(root, "rev-parse", "wt-tags").startsWith((await entryOf("tags"))!.sha)).toBe(true);
    });

    it("names each change not committed, the branch still under test", async () => {
      // Arrange
      await work("tags");
      await take("tags");
      write("draft.txt", "x\n");

      // Act
      const problem = problemOf(await post("tags", "validate").expect(409));

      // Assert
      expect(problem).toMatchObject({ code: "checkout_dirty", files: [{ file: "draft.txt", change: "new" }] });
      expect(head()).toBe("wt-tags");
      expect(await underTest()).toMatchObject({ state: "testing", since: "2026-11-23T10:00:00.000Z" });
      expect(ctx.launches).toEqual([]);
    });

    it("moves nothing when no session can start, an agent works in the checkout, or the branch is not under test", async () => {
      // Arrange
      await work("tags");
      await work("export");
      await take("tags");

      // Act, Assert
      expect(problemOf(await post("export", "validate").expect(409)).code).toBe("branch_not_under_test");
      await setCli(false);
      expect(problemOf(await post("tags", "validate").expect(409)).code).toBe("cli_launch_off");
      await setCli(true);
      await session("s-free", root, "working");
      expect(problemOf(await post("tags", "validate").expect(409)).code).toBe("checkout_session_working");
      expect(head()).toBe("wt-tags");
      expect((await underTest())?.state).toBe("testing");
    });

    it("reads « Merge échoué » when the launch fails, started again by a second click", async () => {
      // Arrange
      await work("tags");
      await take("tags");
      ctx.answerLaunch(() => Promise.reject(new Error("boom")));

      // Act
      const failed = await validated("tags");
      ctx.answerLaunch(() => Promise.resolve({ id: "bg-l9", sessionId: "l-9" }));
      const again = await validated("tags");

      // Assert
      expect(failed).toMatchObject({ state: "merge-failed", failure: { code: "launch_failed", message: "boom" } });
      expect(again).toMatchObject({ state: "merging", sessionId: "l-9", failure: null });
      expect(head()).toBe("main");
    });

    it("keeps a branch whose merge ended without landing, no other test before it is merged or tested again", async () => {
      // Arrange
      await work("tags");
      await work("export");
      await take("tags");
      await validated("tags");
      landing("fail", "tags", "tests red");
      await session("l-1", root, "job-done");

      // Act
      await tick();

      // Assert
      expect(await underTest()).toMatchObject({ branch: "wt-tags", state: "merge-failed", failure: { code: "landing_failed", message: "tests red" } });
      expect(problemOf(await post("export", "test").expect(409)).code).toBe("branch_under_test");

      // « Relancer le merge », of the same commit.
      expect(await validated("tags")).toMatchObject({ state: "merging", sessionId: "l-2", failure: null });
      await session("l-2", root, "stopped");
      await tick();
      expect(await underTest()).toMatchObject({ state: "merge-failed", failure: { code: "landing_failed", message: "tests red" } });

      // « Remettre en test ».
      expect(await take("tags")).toMatchObject({ state: "testing", passes: 2, failure: null });
      expect(head()).toBe("wt-tags");
      expect((await entryOf("tags"))?.status).toBe("ready");
    });
  });

  describe("the branches that skip their test", () => {
    it("merges after the branch under test, before the next test is offered", async () => {
      // Arrange
      await work("tags");
      await work("export");
      await work("search");
      await take("tags");

      // Act
      const queued = await post("export", "merge-untested").expect(200);

      // Assert
      expect(queued.body).toEqual({ landing: "queued" });
      expect((await entryOf("export"))?.test).toMatchObject({ isTested: false, isAwaiting: false, isMergeAsked: true });
      await tick();
      expect(ctx.launches).toEqual([]);

      await validated("tags");
      await tick();
      expect(ctx.launches).toHaveLength(1);
      await lands("tags");
      expect(problemOf(await post("search", "test").expect(409))).toMatchObject({ code: "merge_pending", detail: "wt-export" });
      await tick();
      expect(ctx.launches.at(-1)?.command).toContain("Land the worktree export");
      expect((await entryOf("export"))?.test?.isMergeAsked).toBe(false);
      await lands("export");
      await tick();
      expect((await take("search")).state).toBe("testing");
    });

    it("merges at once while nothing holds the checkout, the choice kept on the branch when no session is known", async () => {
      // Arrange
      await work("tags", undefined, { isKnown: false });
      await work("export", undefined, { isKnown: false });
      await choose("export", false);
      expect((await entryOf("export"))?.test?.isTested).toBe(false);
      await choose("export", true);

      // Act
      const res = await post("tags", "merge-untested").expect(200);

      // Assert
      expect(res.body).toEqual({ landing: "started" });
      expect(ctx.launches.map((l) => l.command)).toEqual([expect.stringContaining("Land the worktree tags")]);
      expect((await entryOf("export"))?.test).toMatchObject({ isTested: true, isAwaiting: true });
    });

    it("moves nothing when the merge cannot start, and forgets a yes once the branch is to be tested", async () => {
      // Arrange
      await work("tags");
      await setCli(false);

      // Act, Assert
      expect(problemOf(await post("tags", "merge-untested").expect(409)).code).toBe("cli_launch_off");
      expect((await entryOf("tags"))?.test?.isTested).toBe(true);

      await setCli(true);
      await work("export");
      await take("export");
      await post("tags", "merge-untested").expect(200);
      await request(ctx.app).put("/v1/sessions/s-tags/test-choice").send({ isTested: true }).expect(200);
      await tick();
      await choose("tags", false);
      expect((await entryOf("tags"))?.test).toMatchObject({ isTested: false, isMergeAsked: false });
    });

    it("keeps the yes given by validating a review during a test", async () => {
      // Arrange
      await work("tags");
      await work("export", undefined, { review: { kind: "functional", reason: null, points: [] } });
      await choose("export", false);
      await take("tags");
      const list = sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body);
      const { runId } = list.sessions.find((s) => s.id === "s-export")!;

      // Act
      const res = await request(ctx.app).post("/v1/sessions/s-export/review/validate").send({ runId }).expect(200);

      // Assert
      expect(res.body).toEqual({ landing: "queued", refusal: null });
      expect(await entryOf("export")).toMatchObject({ isHeld: false, test: { isMergeAsked: true } });
    });

    it("lets them merge while another branch's merge failed, that one left to the person", async () => {
      // Arrange
      setProject({ SELO_TEST_QUEUE: "on", SELO_MERGE: "auto" });
      await work("tags");
      await work("export");
      await choose("export", false);
      await row("wt-tags", { state: "merge-failed" });

      // Act
      await ctx.app.autoLanding().tick();

      // Assert
      expect(ctx.launches.map((l) => l.command)).toEqual([expect.stringContaining("Land the worktree export")]);
    });
  });

  // `project` BR-55 beside BR-56 to BR-60: the review reads and corrects the branch in its own worktree.
  describe("a guided review launched on its work", () => {
    const guided = (name: string) => request(ctx.app).put(`/v1/sessions/s-${name}/launched-review`);
    const launchGuided = async (name: string) => guided(name).send({ runId: (await sessionOf(name)).runId });
    const sessionOf = async (name: string) => sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body).sessions.find((s) => s.id === `s-${name}`)!;
    const free = () => ctx.testQueue.tick();
    const known = async (name: string) => {
      const sha = git(pathOf(name), "rev-parse", "--short", "HEAD");
      const current = buildRun({ phase: "job-done", commits: [{ sha, subject: `feat(home): ${name}` }] });
      ctx.seed.session(buildSessionFile({ sessionId: `s-${name}`, root: pathOf(name), repo: `${root}/.git`, writtenAt: "2026-11-23T09:59:00.000Z", current, runs: [current], touchedFiles: [`${name}.ts`] }));
    };

    it("has its freed worktree made again, kept until the review ends, its branch neither tested nor merged meanwhile", async () => {
      // Arrange
      await work("tags", { "tags.ts": "1\n" });
      await known("tags");
      await free();
      expect(existsSync(pathOf("tags"))).toBe(false);
      expect((await sessionOf("tags")).guidedLaunch).toEqual({ block: null });

      // Act
      expect((await launchGuided("tags")).status).toBe(202);
      await free();

      // Assert
      expect(existsSync(pathOf("tags"))).toBe(true);
      expect(await entryOf("tags")).toMatchObject({ isInGuidedReview: true, test: { isAwaiting: true } });
      expect(problemOf(await post("tags", "test").expect(409)).code).toBe("landing_guided_review");
      expect(problemOf(await post("tags", "merge-untested").expect(409)).code).toBe("landing_guided_review");
      expect(head()).toBe("main");
      expect(ctx.launches).toEqual([]);

      // Act
      await request(ctx.app).delete("/v1/sessions/s-tags/launched-review").expect(204);
      ctx.clock.set("2026-11-23T10:02:00.000Z");
      await free();

      // Assert
      expect(existsSync(pathOf("tags"))).toBe(false);
      await take("tags");
    });

    it("is refused while its branch is under test, the checkout and its state untouched", async () => {
      // Arrange
      await work("tags", { "tags.ts": "1\n" });
      await known("tags");
      await take("tags");

      // Act, Assert
      expect((await sessionOf("tags")).guidedLaunch).toEqual({ block: "testing" });
      expect(problemOf((await launchGuided("tags")))).toMatchObject({ code: "guided_launch_blocked", detail: "testing" });
      expect(await underTest()).toMatchObject({ branch: "wt-tags", state: "testing" });
      expect((await entryOf("tags"))?.isInGuidedReview).toBe(false);
    });
  });

  // Only the database outlives Selo Ops: the first tick reads each state against the checkout.
  describe("after a restart", () => {
    it.each([
      ["updating", "main", null],
      ["updating", "wt-tags", "testing"],
      ["testing", "main", null],
      ["testing", "wt-tags", "testing"],
      ["merging", "wt-tags", "testing"],
      ["merging", "main", "merge-failed"],
      ["merge-failed", "main", "merge-failed"],
    ] as const)("reads %s with the checkout on %s as %s", async (state, branch, expected) => {
      // Arrange
      await work("tags");
      if (branch !== "main") landing("test", "tags");
      await row("wt-tags", { state });
      ctx.clock.set("2026-11-23T12:00:00.000Z");

      // Act
      await tick();

      // Assert
      expect((await underTest())?.state ?? null).toBe(expected);
      expect(head()).toBe(branch);
    });
  });
});
