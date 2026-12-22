import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { projectTestBranches, type TEST_STATES } from "../../src/features/projects/projects.table.js";
import { landingsResponseSchema } from "../../src/features/projects/projects.schema.js";
import type { ExportReview, ExportRun } from "../../src/features/sessions/sessions.export.js";
import { createSessionLinkRepository } from "../../src/features/sessions/sessions.repository.js";
import { sessionsListSchema } from "../../src/features/sessions/sessions.schema.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildProjectFile, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { createTestContext } from "../setup.js";

// `project` BR-56, BR-57, BR-63: the branches waiting for their test, held from every merge, and their worktrees freed.

const slash = (path: string) => path.replace(/\\/g, "/");
const PLUGIN = resolve(import.meta.dirname, "../../../plugins/selo-flow");
const codeOf = (res: { body: unknown }) => (res.body as ProblemDetails).code;

describe("test queue", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let root: string;
  let id: string;
  let home: string;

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
  const begin = async (folder: string) => {
    root = folder;
    id = rootKeyOf(root);
    ctx.seed.project(buildProjectFile({ root, baseBranch: "main" }));
    ctx.clock.set("2026-11-23T10:00:00.000Z");
    ctx.seed.plugins(JSON.stringify({ plugins: { "selo-flow@selo": [{ installPath: PLUGIN, version: "3.28.0", scope: "user" }] } }));
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
    setProject({ SELO_TEST_QUEUE: "on" });
  };
  const pathOf = (name: string) => `${root}/.claude/worktrees/${name}`;
  const session = async (name: string, sha: string, { phase = "job-done", review }: { phase?: ExportRun["phase"]; review?: ExportReview } = {}) => {
    const current = buildRun({ phase, commits: [{ sha, subject: `feat(home): ${name}` }], ...(review === undefined ? {} : { review }) });
    ctx.seed.session(buildSessionFile({ sessionId: `s-${name}`, root: pathOf(name), repo: `${root}/.git`, writtenAt: "2026-11-23T09:59:00.000Z", current, runs: [current] }));
    await createSessionLinkRepository(ctx.db).saveMany([{ sessionId: `s-${name}`, origin: "cli", jobId: `bg-${name}`, bridgeSessionId: null, desktopSessionId: null }]);
  };
  const landings = async () => landingsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/landings`).expect(200)).body);
  const entryOf = async (name: string) => (await landings()).entries.find((e) => e.worktree === name)!;
  const land = (name: string) => request(ctx.app).post(`/v1/projects/${id}/landings/${name}/launch`);
  const choose = (name: string, isTested: boolean) => request(ctx.app).put(`/v1/sessions/s-${name}/test-choice`).send({ isTested }).expect(200);
  const rowOf = async (name: string) => sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body).sessions.find((s) => s.id === `s-${name}`)!;
  const take = (branch: string, state: (typeof TEST_STATES)[number]) => ctx.db.insert(projectTestBranches).values({ projectId: id, branch, state, since: ctx.clock.now() });

  describe("the branches waiting", () => {
    beforeEach(async () => {
      await ctx.reset();
      await begin(slash(ctx.code.repo("ledger-api")));
    });
    const entry = async (name: string, rec: Record<string, unknown> = {}) => {
      const sha = Buffer.from(name).toString("hex").slice(0, 8);
      write(`.git/worktrees/${name}/gitdir`, `${pathOf(name)}/.git\n`);
      write(`.git/selo/landings/${name}.json`, JSON.stringify({ worktree: name, path: pathOf(name), branch: `wt-${name}`, baseBranch: "main", sha, subject: `feat(home): ${name}`, files: [], changelog: null, readyAt: "2026-11-23T09:00:00.000Z", status: "ready", ...rec }));
      await session(name, sha, rec.review === undefined ? {} : { review: { kind: "functional", reason: "2 choix" } });
    };

    it("waits oldest first, a branch whose work skips its test in « File de merge »", async () => {
      // Arrange
      await entry("tags", { readyAt: "2026-11-23T09:30:00.000Z" });
      await entry("export", { readyAt: "2026-11-23T09:10:00.000Z" });
      await entry("search", { readyAt: "2026-11-23T09:00:00.000Z" });
      await choose("search", false);

      // Act
      const view = await landings();

      // Assert
      expect(view.testQueue).toEqual({ checkoutBranch: "main", underTest: null, abandoned: [] });
      expect(Object.fromEntries(view.entries.map((e) => [e.worktree, e.test]))).toEqual({
        export: { isTested: true, isAwaiting: true, isMergeAsked: false, rank: 1, underTest: null, freeBlock: null },
        tags: { isTested: true, isAwaiting: true, isMergeAsked: false, rank: 2, underTest: null, freeBlock: null },
        search: { isTested: false, isAwaiting: false, isMergeAsked: false, rank: null, underTest: null, freeBlock: null },
      });
      expect((await rowOf("tags")).landingEntry?.isAwaitingTest).toBe(true);
      expect((await rowOf("search")).landingEntry?.isAwaitingTest).toBe(false);
    });

    it("answers as before while the project's queue is off, the waiting ones landed once it is switched off", async () => {
      // Arrange
      await entry("tags");
      setProject({});

      // Act
      const view = await landings();

      // Assert
      expect(view.testQueue).toBeNull();
      expect(view.entries[0]?.test).toBeNull();
      expect((await rowOf("tags")).landingEntry?.isAwaitingTest).toBe(false);
      await land("tags").expect(201);
    });

    it("keeps a freed branch from reading « Orphelin », on or off, one nobody freed still orphan", async () => {
      // Arrange
      await entry("tags", { freedAt: "2026-11-23T09:40:00.000Z" });
      await entry("export");
      rmSync(join(root, ".git/worktrees"), { recursive: true });

      // Act, Assert
      expect(await entryOf("tags")).toMatchObject({ isOrphan: false, freedAt: "2026-11-23T09:40:00.000Z" });
      expect((await entryOf("export")).isOrphan).toBe(true);
      setProject({});
      expect((await entryOf("tags")).isOrphan).toBe(false);
    });

    it("refuses « Lancer le merge » and « Tout merger » for a branch waiting, nothing launched", async () => {
      // Arrange
      await entry("tags");
      await entry("export");
      await choose("export", false);

      // Act, Assert
      expect(codeOf(await land("tags").expect(409))).toBe("landing_awaiting_test");
      expect(codeOf(await request(ctx.app).post(`/v1/projects/${id}/landings/train`).send({ worktrees: ["tags", "export"] }).expect(409))).toBe("landing_awaiting_test");
      expect(ctx.launches).toEqual([]);
      await land("export").expect(201);
    });

    it("holds an interrupted landing's entry too, which waits again", async () => {
      // Arrange
      await entry("tags", { status: "landing" });

      // Act, Assert
      expect((await entryOf("tags")).test).toMatchObject({ isAwaiting: true, rank: 1 });
      expect(codeOf(await land("tags").expect(409))).toBe("landing_awaiting_test");
    });

    it("validates a review alone, its merge left to its test", async () => {
      // Arrange
      await entry("tags", { review: { kind: "functional", reason: "2 choix", points: [] } });
      const { runId } = await rowOf("tags");

      // Act
      const res = await request(ctx.app).post("/v1/sessions/s-tags/review/validate").send({ runId }).expect(200);

      // Assert
      expect(res.body).toEqual({ landing: "none", refusal: null });
      expect(await entryOf("tags")).toMatchObject({ isHeld: false, test: { isAwaiting: true } });
      expect(ctx.launches).toEqual([]);
    });

    it("lands as before when the settings file of a project whose queue was never on cannot be read", async () => {
      // Arrange
      await entry("tags");
      setProject({});
      await landings();
      write(".claude/settings.local.json", "{ not json");

      // Act, Assert
      await land("tags").expect(201);
    });

    it("lands nothing once the settings file of a project whose queue was on cannot be read", async () => {
      // Arrange
      await entry("tags");
      await landings();
      write(".claude/settings.local.json", "{ not json");

      // Act, Assert
      expect(codeOf(await land("tags").expect(409))).toBe("test_queue_unreadable");
      expect(ctx.launches).toEqual([]);
    });

    it("lands no other branch while one is under test, and the one validated alone while it merges", async () => {
      // Arrange
      await entry("tags");
      await entry("export");
      await choose("export", false);
      await take("wt-tags", "testing");
      write(".git/HEAD", "ref: refs/heads/wt-tags\n");

      // Act, Assert
      const view = await landings();
      expect(view.testQueue).toMatchObject({ checkoutBranch: "wt-tags", underTest: { branch: "wt-tags", state: "testing", since: "2026-11-23T10:00:00.000Z" } });
      expect(view.entries.find((e) => e.worktree === "tags")?.test).toMatchObject({ isAwaiting: true, rank: null, underTest: { state: "testing" } });
      expect(codeOf(await land("tags").expect(409))).toBe("landing_awaiting_test");
      expect(codeOf(await land("export").expect(409))).toBe("branch_under_test");
      expect(codeOf(await request(ctx.app).delete(`/v1/projects/${id}/landings/tags`).expect(409))).toBe("branch_under_test");

      await ctx.db.update(projectTestBranches).set({ state: "merging" });
      write(".git/HEAD", "ref: refs/heads/main\n");
      expect((await entryOf("tags")).test).toMatchObject({ isAwaiting: false, underTest: { state: "merging" } });
      expect(codeOf(await land("export").expect(409))).toBe("branch_under_test");
      await land("tags").expect(201);
    });

    describe("under « Seul quand rien n'attend »", () => {
      beforeEach(() => setProject({ SELO_TEST_QUEUE: "on", SELO_MERGE: "auto" }));

      it("lands the oldest branch that skips its test, never one waiting", async () => {
        // Arrange
        await entry("tags", { readyAt: "2026-11-23T08:00:00.000Z" });
        await entry("export");
        await choose("export", false);

        // Act
        await ctx.app.autoLanding().tick();

        // Assert
        expect(ctx.launches.map((l) => l.command)).toEqual([expect.stringContaining("export")]);
      });

      it("leaves one that skips its test with a migration to the person's click, without blocking the next", async () => {
        // Arrange
        await entry("tags", { readyAt: "2026-11-23T08:00:00.000Z", files: ["api/Migrations/20261123_AddTags.cs", "api/Migrations/20261123_AddTags.Designer.cs", "api/Migrations/AppDbModelSnapshot.cs"] });
        await entry("export");
        await choose("tags", false);
        await choose("export", false);

        // Act
        await ctx.app.autoLanding().tick();

        // Assert
        expect((await entryOf("tags")).migrations).toEqual(["20261123_AddTags"]);
        expect(ctx.launches.map((l) => l.command)).toEqual([expect.stringContaining("export")]);
      });

      it("lands nothing by itself while a branch is under test", async () => {
        // Arrange
        await entry("tags");
        await entry("export");
        await choose("export", false);
        await take("wt-tags", "testing");
        write(".git/HEAD", "ref: refs/heads/wt-tags\n");

        // Act
        await ctx.app.autoLanding().tick();

        // Assert
        expect(ctx.launches).toEqual([]);
      });
    });

    it("follows the ticket's session when another one of the worktree committed the branch", async () => {
      // Arrange
      await entry("tags");
      const current = buildRun({ phase: "job-done" });
      ctx.seed.session(buildSessionFile({ sessionId: "s-first", root: pathOf("tags"), repo: `${root}/.git`, current, runs: [current] }));
      const at = "2026-11-23T08:00:00.000Z";
      write(".planning/tickets.json", JSON.stringify({ next: 2, tickets: [{ id: 1, type: "dev", status: "in_progress", isStatusManual: false, title: "Tags", fields: {}, estimate: null, intake: "manual", rawText: null, suggestedType: null, source: null, createdAt: at, handedAt: at, sessionId: "s-first", landed: null, researchSessionId: null, isTested: false, history: [{ at, kind: "session", from: null, to: "s-first" }] }] }));

      // Act, Assert
      expect((await entryOf("tags")).test?.isTested).toBe(false);
      await choose("tags", true);
      expect((await entryOf("tags")).test?.isTested).toBe(true);
      expect((JSON.parse(readFileSync(join(root, ".planning/tickets.json"), "utf8")) as { tickets: { isTested: boolean }[] }).tickets[0]?.isTested).toBe(true);
    });
  });

  // The plugin's own `landing.mjs` on a real repository, in a temporary folder.
  describe("the worktrees freed", () => {
    const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
    beforeEach(async () => {
      await ctx.reset();
      await begin(slash(realpathSync.native(ctx.code.folder("ledger-git"))));
      git(root, "init", "-q", "-b", "main");
      for (const [key, value] of [["user.email", "test@example.com"], ["user.name", "Test"], ["commit.gpgsign", "false"], ["core.autocrlf", "false"]] as const) git(root, "config", key, value);
      write(".gitignore", ".claude/\n");
      write("drizzle/0001_start.sql", "select 1;\n");
      git(root, "add", ".gitignore", "drizzle");
      git(root, "commit", "-q", "-m", "chore: start");
    });
    // A finished branch, registered by the plugin.
    const work = async (name: string, files: Record<string, string> = { [`${name}.txt`]: "1\n" }, opts: Parameters<typeof session>[2] = {}) => {
      git(root, "worktree", "add", "-q", "-b", `wt-${name}`, pathOf(name), "main");
      for (const [file, text] of Object.entries(files)) write(`.claude/worktrees/${name}/${file}`, text);
      git(pathOf(name), "add", ".");
      git(pathOf(name), "commit", "-q", "-m", `feat(home): ${name}`);
      execFileSync(process.execPath, [join(PLUGIN, "scripts/landing.mjs"), "add", pathOf(name), "--base", "main"], { cwd: root });
      await session(name, git(pathOf(name), "rev-parse", "--short", "HEAD"), opts);
    };

    it("frees a finished branch's worktree, its branch kept, then makes it again for a reply to its session", async () => {
      // Arrange
      await work("tags");

      // Act
      await ctx.testQueue.tick();

      // Assert
      expect(existsSync(pathOf("tags"))).toBe(false);
      expect(git(root, "branch", "--list", "wt-tags")).toContain("wt-tags");
      expect(await entryOf("tags")).toMatchObject({ isOrphan: false, freedAt: expect.any(String) as string, test: { isAwaiting: true, rank: 1, freeBlock: null } });
      const row = await rowOf("tags");
      expect(row.canReply).toBe(true);

      // Act
      await request(ctx.app).post("/v1/sessions/s-tags/reply").send({ prompt: "Ajoute un test", runId: row.runId }).expect((r) => expect(r.status).toBeLessThan(300));

      // Assert
      expect(git(pathOf("tags"), "branch", "--show-current")).toBe("wt-tags");
      expect((await entryOf("tags")).freedAt).toBeNull();
      expect(ctx.resumes).toHaveLength(1);
    }, 60_000);

    it("keeps the worktree with its reason while a session works there or a change is not committed, freed later", async () => {
      // Arrange
      await work("tags", undefined, { phase: "working" });

      // Act, Assert
      await ctx.testQueue.tick();
      expect((await entryOf("tags")).test?.freeBlock).toEqual({ code: "session_working", message: null, files: [] });

      await session("tags", (await entryOf("tags")).sha);
      write(".claude/worktrees/tags/draft.txt", "x\n");
      await ctx.testQueue.tick();
      expect((await entryOf("tags")).test?.freeBlock).toMatchObject({ code: "uncommitted", files: [{ file: "draft.txt", change: "new" }] });
      expect(existsSync(pathOf("tags"))).toBe(true);

      rmSync(join(pathOf("tags"), "draft.txt"));
      ctx.clock.set("2026-11-23T10:00:31.000Z");
      await ctx.testQueue.tick();
      expect(existsSync(pathOf("tags"))).toBe(false);
      expect((await entryOf("tags")).test?.freeBlock).toBeNull();
    }, 60_000);

    it("leaves the worktree of a branch held by its review, skipping its test, or of a project whose queue is off", async () => {
      // Arrange
      await work("held");
      const file = join(root, ".git/selo/landings/held.json");
      writeFileSync(file, JSON.stringify({ ...(JSON.parse(readFileSync(file, "utf8")) as object), review: { kind: "functional", reason: null, points: [] } }));
      await work("skips");
      await choose("skips", false);
      await ctx.testQueue.tick();
      await work("late");
      setProject({});

      // Act
      await ctx.testQueue.tick();

      // Assert
      expect(["held", "skips", "late"].map((name) => existsSync(pathOf(name)))).toEqual([true, true, true]);
    }, 60_000);

    it("says a plugin too old to free it, the worktree kept", async () => {
      // Arrange
      await work("tags");
      ctx.seed.plugins(JSON.stringify({ plugins: { "selo-flow@selo": [{ installPath: PLUGIN, version: "3.27.0", scope: "user" }] } }));

      // Act
      await ctx.testQueue.tick();

      // Assert
      expect((await entryOf("tags")).test?.freeBlock?.code).toBe("plugin_too_old");
      expect(existsSync(pathOf("tags"))).toBe(true);
    }, 60_000);

    it("makes a freed worktree again before its entry is removed, and still removes the entry of a branch gone", async () => {
      // Arrange
      await work("tags");
      await work("export");
      await ctx.testQueue.tick();
      git(root, "branch", "-D", "wt-export");

      // Act
      await request(ctx.app).delete(`/v1/projects/${id}/landings/tags`).expect(204);
      await request(ctx.app).delete(`/v1/projects/${id}/landings/export`).expect(204);

      // Assert
      expect(existsSync(pathOf("tags"))).toBe(true);
      expect((await landings()).entries).toEqual([]);
    }, 60_000);

    it("names the migrations a branch adds, never one it only changes", async () => {
      // Arrange
      await work("tags", { "drizzle/0001_start.sql": "select 2;\n", "drizzle/0002_tags.sql": "select 3;\n", "drizzle/meta/_journal.json": "{}\n" });

      // Act, Assert
      expect((await entryOf("tags")).migrations).toEqual(["0002_tags"]);
      // What « Valider et merger » asks about first: only once it skips its test.
      expect((await rowOf("tags")).landingEntry).toMatchObject({ isAwaitingTest: true, untestedMigrations: [] });
      await choose("tags", false);
      expect((await rowOf("tags")).landingEntry).toMatchObject({ isAwaitingTest: false, untestedMigrations: ["0002_tags"] });
    }, 60_000);
  });
});
