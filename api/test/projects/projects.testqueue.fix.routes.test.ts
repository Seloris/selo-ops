import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { projectTestBranches } from "../../src/features/projects/projects.table.js";
import { landingsResponseSchema, projectsResponseSchema, takenViewSchema } from "../../src/features/projects/projects.schema.js";
import type * as Journal from "../../src/features/projects/projects.journal.js";
import { createLandedReader } from "../../src/features/projects/projects.landed.js";
import { createLandingReader } from "../../src/features/projects/projects.landings.js";
import { createGitDiffReader } from "../../src/features/sessions/sessions.git.js";
import type { ExportRun } from "../../src/features/sessions/sessions.export.js";
import { createSessionLinkRepository } from "../../src/features/sessions/sessions.repository.js";
import { sessionsListSchema } from "../../src/features/sessions/sessions.schema.js";
import { ticketsResponseSchema } from "../../src/features/tickets/tickets.schema.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildProjectFile, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { createTestContext } from "../setup.js";

// `project` BR-61 to BR-64, `ticket` BR-32, `session` BR-113: « Signaler un problème », « Abandonner », what the test holds
// back in the main checkout, and what landed read from the base branch, through the plugin's own `landing.mjs` on a real repository in a temporary folder.

// What happens once git said what landed and before the read that asked goes on: nothing by default.
const whileLinksRead = vi.hoisted(() => ({ current: (): void => undefined }));
vi.mock("../../src/features/projects/projects.journal.js", async (original) => {
  const actual = await original<typeof Journal>();
  return {
    ...actual,
    createJournalService: (...args: Parameters<typeof actual.createJournalService>) => {
      const journal = actual.createJournalService(...args);
      return {
        ...journal,
        changelogLinks: async (projectId: string) => {
          const links = await journal.changelogLinks(projectId);
          whileLinksRead.current();
          return links;
        },
      };
    },
  };
});

const slash = (path: string) => path.replace(/\\/g, "/");
const PLUGIN = resolve(import.meta.dirname, "../../../plugins/selo-flow");
const problemOf = (res: { body: unknown }) => res.body as ProblemDetails;
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

describe("a problem found during a test, or its branch abandoned", { timeout: 90_000 }, () => {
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
  const work = async (name: string, files: Record<string, string> = { [`${name}.txt`]: "1\n" }, { isKnown = true }: { isKnown?: boolean } = {}) => {
    git(root, "worktree", "add", "-q", "-b", `wt-${name}`, pathOf(name), "main");
    for (const [file, text] of Object.entries(files)) write(`.claude/worktrees/${name}/${file}`, text);
    git(pathOf(name), "add", ".");
    git(pathOf(name), "commit", "-q", "-m", `feat(home): ${name}`);
    landing("add", pathOf(name), "--base", "main");
    registered += 1;
    const file = join(root, `.git/selo/landings/${name}.json`);
    writeFileSync(file, JSON.stringify({ ...(JSON.parse(readFileSync(file, "utf8")) as object), readyAt: new Date(Date.parse("2026-11-23T08:00:00.000Z") + registered * 1000).toISOString()}));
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
  const post = (name: string, action: "test" | "validate" | "problem" | "abandon", body: object = {}) => request(ctx.app).post(`/v1/projects/${id}/landings/${name}/${action}`).send(body);
  const take = async (name: string) => takenViewSchema.parse((await post(name, "test").expect(200)).body);
  const validated = async (name: string) => takenViewSchema.parse((await post(name, "validate").expect(200)).body);
  const head = () => git(root, "branch", "--show-current");
  const tick = () => ctx.testQueue.tick();
  const report = async (name: string, text = "Les décimales sont perdues") => takenViewSchema.parse((await post(name, "problem", { text }).expect(200)).body);
  // The fix as its session leaves it: committed, registered by the plugin, its turn over.
  const fixes = async (sessionId: string, file: string, text: string) => {
    write(file, text);
    git(root, "add", file);
    git(root, "commit", "-q", "-m", `fix(home): ${file}`);
    landing("add", root, "--base", "main");
    await session(sessionId, root, "job-done", git(root, "rev-parse", "--short", "HEAD"));
    await tick();
  };
  const at = "2026-11-23T07:00:00.000Z";
  // A ticket whose session developed the branch.
  const ticket = (name: string, more: object = {}) =>
    write(".planning/tickets.json", JSON.stringify({ next: 5, tickets: [{ id: 4, type: "dev", status: "in_progress", isStatusManual: false, title: "Tags", fields: { description: "Filtrer par tag" }, estimate: null, intake: "manual", rawText: null, suggestedType: null, source: null, createdAt: at, handedAt: at, sessionId: `s-${name}`, landed: null, researchSessionId: null, history: [{ at, kind: "launched", from: "accepted", to: "framing" }, { at, kind: "session", from: null, to: `s-${name}` }], ...more }] }));
  const ticketNow = async () => ticketsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/tickets`).expect(200)).body).tickets[0]!;
  const launch = (body: object) => request(ctx.app).post(`/v1/projects/${id}/sessions`).send({ folder: root, title: "x", isAutoMode: true, ...body });
  const reply = async (sessionId: string) => {
    const { runId } = sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body).sessions.find((s) => s.id === sessionId)!;
    return request(ctx.app).post(`/v1/sessions/${sessionId}/reply`).send({ prompt: "Continue", runId });
  };

  describe("« Signaler un problème »", () => {
    it("starts its fix in the checkout, the branch « À retester » once it is done, a new pass counted", async () => {
      // Arrange
      await work("tags");
      await take("tags");

      // Act
      const taken = await report("tags");

      // Assert
      expect(taken).toMatchObject({ state: "correcting", passes: 1, sessionId: "l-1", agent: "working", problem: "Les décimales sont perdues", fix: null });
      expect(ctx.launches).toEqual([expect.objectContaining({ cwd: root, isAutoMode: true, command: "/selo-flow:pilot Les décimales sont perdues --fastlane --questions unforeseen" })]);
      expect(problemOf(await post("tags", "validate").expect(409)).code).toBe("checkout_session_working");

      await tick();
      expect((await underTest())?.state).toBe("correcting");
      await fixes("l-1", "tags.txt", "2\n");
      expect(await underTest()).toMatchObject({ state: "retest", passes: 2, sessionId: "l-1", agent: "stopped", failure: null });
      expect(git(root, "rev-list", "--count", "main..HEAD")).toBe("1");
      expect(git(root, "log", "-1", "--format=%s")).toBe("feat(home): tags");
      expect((await entryOf("tags"))?.test?.isAwaiting).toBe(true);

      // Found again, then right.
      expect(await report("tags", "Encore")).toMatchObject({ state: "correcting", passes: 2, sessionId: "l-2", problem: "Encore" });
      await fixes("l-2", "tags.txt", "3\n");
      expect((await underTest())?.passes).toBe(3);
      expect(await validated("tags")).toMatchObject({ state: "merging", problem: null });
      expect(git(root, "show", "wt-tags:tags.txt")).toBe("3");
    });

    it("gives the recap of the fix once it is done", async () => {
      // Arrange
      await work("tags");
      await take("tags");
      await report("tags");
      const current = buildRun({ phase: "job-done", recap: { text: "Les tolérances gardent leurs décimales", commits: [] } });
      ctx.seed.session(buildSessionFile({ sessionId: "l-1", root, repo: `${root}/.git`, current, runs: [current] }));
      // Done, not read as stopped, until the branch is registered again.
      expect(await underTest()).toMatchObject({ state: "correcting", agent: "working" });

      // Act
      await tick();

      // Assert
      expect(await underTest()).toMatchObject({ state: "retest", problem: "Les décimales sont perdues", fix: "Les tolérances gardent leurs décimales" });
    });

    it("lists it on the branch's ticket, which stays in « Review » with its own session, and makes no ticket of its own", async () => {
      // Arrange
      await work("tags");
      ticket("tags");
      await take("tags");

      // Act
      await report("tags");

      // Assert
      const { status, sessionId, history } = await ticketNow();
      expect({ status, sessionId }).toEqual({ status: "review", sessionId: "s-tags" });
      expect(history.at(-1)).toMatchObject({ kind: "session", from: null, to: "l-1", reason: "test" });
      expect((JSON.parse(readFileSync(join(root, ".planning/tickets.json"), "utf8")) as { tickets: unknown[] }).tickets).toHaveLength(1);
      await fixes("l-1", "tags.txt", "2\n");
      expect((await ticketNow()).status).toBe("review");
    });

    it("keeps the work's session through an update and a fix, its ticket « Mergé » once landed", async () => {
      // Arrange
      await work("tags");
      landing("add", pathOf("tags"), "--base", "main", "--changelog", "Ajouté — Le filtre par tag.");
      ticket("tags");
      onBase("app.txt", "moved\n");
      onBase(".planning/changelog.md", "# Changelog\n");
      await take("tags");
      expect((await entryOf("tags"))?.sessionId).toBe("s-tags");
      await report("tags");
      await fixes("l-1", "tags.txt", "2\n");
      expect((await entryOf("tags"))?.sessionId).toBe("s-tags");
      await validated("tags");

      const before = (await ticketNow()).history.length;

      // Act: landed while a read of the tickets is under way, git having said what landed before it did.
      whileLinksRead.current = () => {
        whileLinksRead.current = () => undefined;
        onBase(".planning/changelog.md", "# Changelog\n\n## 1.0 — 2026-11-23\n- Ajouté — Le filtre par tag.\n");
        landing("land", "tags", "--yes");
      };
      expect(await ticketNow()).toMatchObject({ status: "review", stall: null, landingWorktree: "tags" });
      expect(await ticketNow()).toMatchObject({ status: "done", stall: null });
      expect((await ticketNow()).history.slice(before).map((h) => h.kind)).toEqual(["landed"]);

      // Assert: at once, before the next tick.
      expect(await underTest()).toBeNull();
      await session("l-2", root, "job-done");
      await tick();
      expect(await ticketNow()).toMatchObject({ status: "done", stall: null, sessionId: "s-tags" });
      const { sessions } = sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body);
      expect(sessions.find((s) => s.id === "s-tags")?.landedBy).toBe("l-2");
    });

    it("takes a correction sent from the ticket's card as a problem found", async () => {
      // Arrange
      await work("tags");
      ticket("tags");
      await take("tags");
      await ticketNow();

      // Act
      const moved = await request(ctx.app).post(`/v1/projects/${id}/tickets/4/move`).send({ status: "building", action: "correct", text: "Le filtre se vide" }).expect(200);

      // Assert
      expect((moved.body as { status: string }).status).toBe("review");
      expect(ctx.resumes).toEqual([]);
      expect(await underTest()).toMatchObject({ state: "correcting", problem: "Le filtre se vide" });
    });

    it("leaves a fix that stopped to the person, who validates, sends another or abandons", async () => {
      // Arrange
      await work("tags");
      await take("tags");
      await report("tags");
      await session("l-1", root, "stopped");

      // Act
      await tick();

      // Assert
      expect(await underTest()).toMatchObject({ state: "correcting", agent: "stopped", passes: 1 });
      expect(await report("tags", "Autrement")).toMatchObject({ state: "correcting", sessionId: "l-2" });
      await session("l-2", root, "stopped");
      expect((await validated("tags")).state).toBe("merging");
    });

    it("is read before « Validé » when its fix asks a review", async () => {
      // Arrange
      await work("tags");
      await take("tags");
      await report("tags");
      await fixes("l-1", "tags.txt", "2\n");
      const file = join(root, ".git/selo/landings/tags.json");
      writeFileSync(file, JSON.stringify({ ...(JSON.parse(readFileSync(file, "utf8")) as object), review: { kind: "functional", reason: null, points: [] } }));

      // Act, Assert
      expect((await entryOf("tags"))?.isHeld).toBe(true);
      expect(problemOf(await post("tags", "validate").expect(409)).code).toBe("landing_held");
      expect((await underTest())?.state).toBe("retest");
    });

    it("changes nothing when it cannot start, nor without a test, a text or a free checkout", async () => {
      // Arrange
      await work("tags");
      await work("export");
      expect(problemOf(await post("tags", "problem", { text: "x" }).expect(409)).code).toBe("branch_not_under_test");
      await take("tags");
      const before = await underTest();

      // Act, Assert
      expect(problemOf(await post("export", "problem", { text: "x" }).expect(409)).code).toBe("branch_not_under_test");
      await post("tags", "problem", { text: "  " }).expect(400);
      await post("tags", "problem", { text: "x".repeat(2001) }).expect(400);
      await setCli(false);
      expect(problemOf(await post("tags", "problem", { text: "x" }).expect(409)).code).toBe("cli_launch_off");
      await setCli(true);
      ctx.answerLaunch(() => Promise.reject(new Error("boom")));
      expect(problemOf(await post("tags", "problem", { text: "x" }).expect(502)).code).toBe("launch_failed");
      await session("s-free", root, "working");
      expect(problemOf(await post("tags", "problem", { text: "x" }).expect(409)).code).toBe("checkout_session_working");
      expect(await underTest()).toEqual(before);
    });
  });

  describe("« Abandonner »", () => {
    it("puts the checkout back on the base, the branch kept with its worktree, its ticket stalled in « Construction »", async () => {
      // Arrange
      await work("tags");
      ticket("tags");
      await ticketNow();
      await take("tags");

      // Act
      await post("tags", "abandon").expect(204);

      // Assert
      expect(head()).toBe("main");
      expect(git(pathOf("tags"), "branch", "--show-current")).toBe("wt-tags");
      expect(await landings()).toMatchObject({ entries: [], testQueue: { checkoutBranch: "main", underTest: null, abandoned: [] } });
      expect(await ctx.db.select().from(projectTestBranches)).toEqual([]);
      const abandoned = await ticketNow();
      expect(abandoned).toMatchObject({ status: "building", stall: "test_abandoned", sessionId: "s-tags" });
      expect(abandoned.history.at(-1)).toMatchObject({ kind: "status", from: "review", to: "building", reason: "abandoned", worktree: "tags" });
    });

    it("never reads as waiting for its test while it leaves", async () => {
      // Arrange
      await work("tags");
      await take("tags");

      // Act
      let isDone = false;
      const abandon = post("tags", "abandon").expect(204).then(() => void (isDone = true));
      const reads: string[] = [];
      while (!isDone) {
        const { entries, testQueue } = await landings();
        reads.push(entries.some((e) => e.test?.isAwaiting === true && e.test.underTest === null) ? `waiting, ${String(testQueue?.checkoutBranch)}` : "ok");
      }
      await abandon;

      // Assert
      expect(reads.length).toBeGreaterThan(3);
      expect(new Set(reads)).toEqual(new Set(["ok"]));
    });

    it("stays under test when its worktree cannot be made again, a second « Abandonner » finishing", async () => {
      // Arrange
      await work("tags", { "drizzle/0002_tags.sql": "select 1;\n" });
      ticket("tags");
      await take("tags");
      const folder = join(root, ".claude/worktrees");
      rmSync(folder, { recursive: true });
      writeFileSync(folder, "");

      // Act
      const problem = problemOf(await post("tags", "abandon").expect(409));

      // Assert
      expect(problem.code).toBe("worktree_not_restored");
      expect(head()).toBe("wt-tags");
      expect((await landings()).testQueue).toMatchObject({ underTest: { branch: "wt-tags", state: "testing", passes: 1 }, abandoned: [] });
      expect((await ticketNow()).status).toBe("review");

      rmSync(folder);
      await post("tags", "abandon").expect(204);
      expect(head()).toBe("main");
      expect((await landings()).testQueue).toMatchObject({ underTest: null, abandoned: [{ worktree: "tags" }] });
      expect(await ticketNow()).toMatchObject({ status: "building", stall: "test_abandoned" });
    });

    it("goes on in the same branch once its ticket is launched again", async () => {
      // Arrange
      await work("tags");
      ticket("tags", { launchMode: "orchestrator" });
      await take("tags");
      await post("tags", "abandon").expect(204);
      const { gaps } = ticketsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/tickets`).expect(200)).body);

      // Act
      await request(ctx.app).post(`/v1/projects/${id}/tickets/4/move`).send({ status: "building", action: "relaunch" }).expect(200);

      // Assert
      expect(gaps).toEqual([expect.objectContaining({ kind: "stalled", stall: "test_abandoned", fixes: ["relaunch", "deliver"] })]);
      expect(ctx.resumes.at(-1)?.prompt).toContain("--worktree tags in place of --worktree");
      expect((await ticketNow()).stall).toBeNull();
    });

    it("keeps a reminder of the migrations it tested, until « C'est fait »", async () => {
      // Arrange
      await work("tags", { "drizzle/0002_tags.sql": "select 1;\n" });
      await take("tags");

      // Act
      await post("tags", "abandon").expect(204);

      // Assert
      expect((await landings()).testQueue?.abandoned).toEqual([{ branch: "wt-tags", worktree: "tags", migrations: ["0002_tags"], abandonedAt: "2026-11-23T10:00:00.000Z" }]);
      await request(ctx.app).post(`/v1/projects/${id}/test-queue/migrations-done`).send({ branch: "wt-tags" }).expect(204);
      expect((await landings()).testQueue?.abandoned).toEqual([]);
    });

    it("undoes an update under way, whose migrations never ran", async () => {
      // Arrange
      await work("tags", { "app.txt": "tags\n", "drizzle/0002_tags.sql": "select 1;\n" });
      onBase("app.txt", "base\n");
      const sha = git(root, "rev-parse", "wt-tags");
      await take("tags");
      expect(problemOf(await post("tags", "problem", { text: "x" }).expect(409)).code).toBe("test_not_ready");
      expect(problemOf(await post("tags", "abandon").expect(409)).code).toBe("checkout_session_working");
      await session("l-1", root, "stopped");

      // Act
      await post("tags", "abandon").expect(204);

      // Assert
      expect(head()).toBe("main");
      expect(git(root, "status", "--porcelain")).toBe("");
      expect(git(root, "rev-parse", "wt-tags")).toBe(sha);
      expect((await landings()).testQueue).toMatchObject({ underTest: null, abandoned: [] });
    });

    it("names each change not committed, the branch still under test", async () => {
      // Arrange
      await work("tags");
      await take("tags");
      write("draft.txt", "x\n");

      // Act
      const problem = problemOf(await post("tags", "abandon").expect(409));

      // Assert
      expect(problem).toMatchObject({ code: "checkout_dirty", files: [{ file: "draft.txt", change: "new" }] });
      expect(head()).toBe("wt-tags");
      expect(await underTest()).toMatchObject({ state: "testing", since: "2026-11-23T10:00:00.000Z" });
    });

    it("takes a branch whose merge failed out too, never one merging", async () => {
      // Arrange
      await work("tags");
      await take("tags");
      ctx.answerLaunch(() => Promise.reject(new Error("boom")));
      await validated("tags");
      await work("export");

      // Act
      await post("tags", "abandon").expect(204);

      // Assert
      expect(await underTest()).toBeNull();
      ctx.answerLaunch(() => Promise.resolve({ id: "bg-l9", sessionId: "l-9" }));
      await take("export");
      await validated("export");
      expect(problemOf(await post("export", "abandon").expect(409)).code).toBe("merge_started");
    });
  });

  describe("what the test holds back", () => {
    const refusal = { code: "checkout_under_test", detail: "wt-tags" };

    it("starts nothing in the checkout without a worktree of its own, a bare question included", async () => {
      // Arrange
      await work("tags");
      await take("tags");

      // Act, Assert
      expect(problemOf(await launch({ command: "/selo-flow:pilot Ajoute un tag" }).expect(409))).toMatchObject(refusal);
      expect(problemOf(await launch({ command: "Où est le filtre ?" }).expect(409))).toMatchObject(refusal);
      expect(ctx.launches).toEqual([]);
      await launch({ command: "/selo-flow:pilot Ajoute un tag --worktree --questions none" }).expect(201);
      await launch({ command: "Prépare la version", isOrchestrator: true }).expect(201);
      await request(ctx.app).post(`/v1/projects/${id}/dev-agent`).expect((r) => expect(r.status).toBeLessThan(300));
      expect(problemOf(await request(ctx.app).post(`/v1/projects/${id}/dev-agent/work`).send({ request: "Exporte", launch: { checkout: true } }).expect(409))).toMatchObject(refusal);
    });

    it("sends no reply there, but to the test's own session and the agents that edit no code", async () => {
      // Arrange
      await work("tags");
      await session("s-free", root, "job-done");
      await take("tags");

      // Act, Assert
      const refused = await reply("s-free");
      expect([refused.status, problemOf(refused)]).toMatchObject([409, refusal]);
      expect(ctx.resumes).toEqual([]);
      await request(ctx.app).post("/v1/sessions/s-free/recreate").send({}).expect(409);
      await report("tags");
      await fixes("l-1", "tags.txt", "2\n");
      expect((await reply("l-1")).status).toBeLessThan(300);
      await request(ctx.app).post(`/v1/projects/${id}/dev-agent`).expect((r) => expect(r.status).toBeLessThan(300));
      await session("l-2", root, "job-done");
      expect((await reply("l-2")).status).toBeLessThan(300);
    });

    it("lets them go again once the test is over", async () => {
      // Arrange
      await work("tags");
      await take("tags");
      await post("tags", "abandon").expect(204);

      // Act, Assert
      await launch({ command: "Où est le filtre ?" }).expect(201);
    });

    it("refuses to change the base branch", async () => {
      // Arrange
      write("selo.yaml", "name: ledger\nbase_branch: main\ncomponents:\n  - name: api\n    path: api\n");
      git(root, "add", "selo.yaml");
      git(root, "commit", "-q", "-m", "chore: selo");
      await work("tags");
      await take("tags");

      // Act
      const res = await request(ctx.app).put(`/v1/projects/${id}/base-branch`).send({ branch: "main" }).expect(409);

      // Assert
      expect(problemOf(res).code).toBe("branch_under_test");
    });
  });

  it.each([
    ["in its folder", (path: string) => ({ folder: path, command: "Corrige le filtre" })],
    ["from the checkout, named", () => ({ command: "/selo-flow:pilot Corrige le filtre --worktree tags --questions none" })],
  ])("makes a freed worktree again for a session launched %s, kept while it starts", async (_name, body) => {
    // Arrange
    await work("tags");
    await tick();
    expect(existsSync(pathOf("tags"))).toBe(false);

    // Act
    await launch(body(pathOf("tags"))).expect(201);

    // Assert
    expect(git(pathOf("tags"), "branch", "--show-current")).toBe("wt-tags");
    await tick();
    expect(existsSync(pathOf("tags"))).toBe(true);
  });

  describe("what landed", () => {
    const changelog = async () => ((await request(ctx.app).get(`/v1/projects/${id}/file`).query({ path: ".planning/changelog.md" }).expect(200)).body as { text: string }).text;
    const linked = async () => ((await request(ctx.app).get(`/v1/projects/${id}/changelog/links`).expect(200)).body as { links: { entry: string }[] }).links.map((l) => l.entry);

    it("is read from the base branch during a test, a branch's own entry never read as merged", async () => {
      // Arrange
      const [landed, tested] = ["Ajouté — Les étiquettes.", "Ajouté — Le filtre par tag."];
      onBase(".planning/changelog.md", `# Changelog\n\n## 1.0 — 2026-11-20\n- ${landed}\n`);
      await work("tags", { ".planning/changelog.md": `# Changelog\n\n## 1.1 — 2026-11-23\n- ${tested}\n\n## 1.0 — 2026-11-20\n- ${landed}\n` });
      ticket("tags");

      // Act
      await take("tags");

      // Assert
      expect(readFileSync(join(root, ".planning/changelog.md"), "utf8")).toContain(tested);
      expect(await changelog()).not.toContain(tested);
      expect(await linked()).toEqual([landed]);
      expect(((await request(ctx.app).get("/v1/deliveries").expect(200)).body as { projects: { entries: { entry: string }[] }[] }).projects[0]?.entries.map((e) => e.entry)).toEqual([landed]);
      expect(await ticketNow()).toMatchObject({ status: "review", landed: null });

      // Merged, it reads as landed.
      await validated("tags");
      landing("land", "tags", "--yes");
      expect(await changelog()).toContain(tested);
      expect(await linked()).toEqual([tested, landed]);
    });

    it("is read again from a shared companion each time its base branch moves", async () => {
      // Arrange
      const top = join(root, ".selo");
      const commit = (text: string) => {
        write(".selo/ledger/.planning/changelog.md", text);
        git(top, "add", ".");
        git(top, "commit", "-q", "-m", "docs: changelog");
      };
      write(".selo/ledger/selo.yaml", "name: ledger\n");
      git(top, "init", "-q", "-b", "ledger/main");
      for (const [key, value] of [["user.email", "test@example.com"], ["user.name", "Test"], ["commit.gpgsign", "false"], ["core.autocrlf", "false"]] as const) git(top, "config", key, value);
      commit("one\n");
      write(".git/selo/landings/tags.json", JSON.stringify({ worktree: "tags", path: pathOf("tags"), branch: "wt-tags", baseBranch: "main", sha: "abcdef1", subject: "x", readyAt: at, status: "ready" }));
      git(root, "switch", "-q", "-c", "wt-tags");
      const landed = createLandedReader({ landings: createLandingReader(), git: createGitDiffReader() });
      expect(await landed.changelog(root)).toBe("one\n");

      // Act
      commit("two\n");

      // Assert
      expect(await landed.changelog(root)).toBe("two\n");
    });

    it("keeps a project nested in the checkout as a project of its own", async () => {
      // Arrange
      write("tools/app.txt", "x\n");
      ctx.seed.project(buildProjectFile({ root: `${root}/tools`, repo: `${root}/.git`, branch: "main", baseBranch: "main" }));
      await work("tags", { "tags.txt": "1\n" });
      git(root, "add", "tools");
      git(root, "commit", "-q", "-m", "chore: tools");

      // Act
      await take("tags");

      // Assert
      const { projects } = projectsResponseSchema.parse((await request(ctx.app).get("/v1/projects").expect(200)).body);
      expect(projects.map((p) => [p.root, p.branch])).toEqual(expect.arrayContaining([[root, "wt-tags"], [`${root}/tools`, "main"]]));
      expect(projects.flatMap((p) => p.worktrees)).toEqual([]);
    });
  });
});
