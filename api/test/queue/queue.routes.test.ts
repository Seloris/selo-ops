import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { LaunchError, type BackgroundJob } from "../../src/features/launches/launches.launcher.js";
import type { ExportRun } from "../../src/features/sessions/sessions.export.js";
import { sessionParents } from "../../src/features/sessions/sessions.table.js";
import { titleOf } from "../../src/features/queue/queue.service.js";
import { bugMonitorInstructionsOf } from "../../src/features/sessions/sessions.bugmonitor.js";
import { queueTasks } from "../../src/features/queue/queue.table.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import { buildBug, buildProjectFile, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { BUG_MONITOR_ROOT, createTestContext, LAUNCHED_SESSION_ID } from "../setup.js";

// `task-queue` BR-01 to BR-03, `workbench` FR-13 to FR-16, `bugs` FR-10: a project's queue, its states derived from the
// export, the landing entries and git's worktrees, dequeued on the watch's tick (a fake launcher here, never `claude`).

const slash = (path: string) => path.replace(/\\/g, "/");
const WORKTREE = "tag-filter";
const SECOND_ID = "7b2e4c19-8f3a-4d50-a6e1-c9d8b0f3a274";
const DEV_ID = "3c1d2e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";

describe("task queue", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let root: string;
  let projectId: string;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
    position = 0;
    root = slash(ctx.code.repo(BUG_MONITOR_ROOT));
    projectId = rootKeyOf(root);
    ctx.seed.project(buildProjectFile({ root, manifest: { name: "selo-ops" } }));
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
  });

  const base = (id = projectId) => `/v1/projects/${id}/queue`;
  const queue = async () => (await request(ctx.app).get(base()).expect(200)).body as { tasks: { id: string; title: string; state: string; reason: string | null; error: string | null; origin: string; sessionId: string | null }[]; places: number; parallelism: number; isCliLaunch: boolean; devAgentId: string | null };
  const add = (body: object) => request(ctx.app).post(`${base()}/tasks`).send(body);
  // A typed task, an idea's or a bug's as 0.23 added them (`task-queue` BR-03): their launch derived at their start.
  let position = 0;
  const added = async (request_: string, extra: { title?: string; origin?: { kind: "idea" | "bug"; key: string } } = {}) => {
    const [row] = await ctx.db
      .insert(queueTasks)
      .values({ id: randomUUID(), projectId, position: ++position, title: titleOf(extra.title, request_), request: request_, origin: extra.origin?.kind ?? "typed", originKey: extra.origin?.key ?? null, createdAt: ctx.clock.now() })
      .returning();
    return row!;
  };
  const parallelism = (value: number) => request(ctx.app).put(`${base()}/parallelism`).send({ parallelism: value });
  const tick = () => ctx.watch().tick();
  const worktree = (name = WORKTREE) => `${root}/.claude/worktrees/${name}`;
  // `project` BR-07: git's own record of a worktree, `{common dir}/worktrees/{id}/gitdir`.
  const gitRecord = (name = WORKTREE) => {
    mkdirSync(join(root, ".git", "worktrees", name), { recursive: true });
    writeFileSync(join(root, ".git", "worktrees", name, "gitdir"), `${worktree(name)}/.git\n`);
  };
  const entry = (name = WORKTREE, rec: Record<string, unknown> = {}) => {
    const e = { worktree: name, path: worktree(name), branch: name, baseBranch: "main", sha: "a1b2c3d", subject: "feat(home): tag filter", body: "", files: ["src/a.ts"], changelog: null, blueprint: null, readyAt: "2026-01-01T10:00:00.000Z", status: "ready", reason: null, ...rec };
    mkdirSync(join(root, ".git", "selo", "landings"), { recursive: true });
    writeFileSync(join(root, ".git", "selo", "landings", `${name}.json`), JSON.stringify(e));
  };
  const session = (sessionId: string, phase: ExportRun["phase"], folder = root) => ctx.seed.session(buildSessionFile({ sessionId, root: folder, repo: `${root}/.git`, current: buildRun({ phase }) }));
  const launchAs = (sessionId: string) => ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: `bg-${sessionId.slice(0, 4)}`, sessionId }));

  describe("GET /v1/projects/:id/queue", () => {
    it("gives an empty queue with 2 places while never set, and 404 for no such project", async () => {
      // Act
      const body = await queue();

      // Assert
      expect(body).toEqual({ tasks: [], places: 0, parallelism: 2, isCliLaunch: true, devAgentId: null });
      await request(ctx.app).get(base("nope")).expect(404);
    });
  });

  describe("POST /v1/projects/:id/queue/tasks", () => {
    const events = async () => ((await ctx.db.select().from(appSettings).where(eq(appSettings.key, "orchestratorEvents")))[0]?.value ?? {}) as Record<string, unknown[]>;
    const recordDevAgent = () => ctx.db.insert(appSettings).values({ key: "devAgents", value: { [projectId]: { sessionId: DEV_ID, predecessors: [] } } });

    it("hands a typed task or an idea to the project's dev agent as an event, 202, adding no task", async () => {
      // Arrange
      await recordDevAgent();

      // Act
      const typed = await add({ request: "Ajoute un filtre", title: "Filtre" });
      const idea = await add({ request: "Une idée", origin: { kind: "idea", key: "2026-01-01-abc" } });

      // Assert
      expect(typed.status).toBe(202);
      expect(typed.body).toEqual({ devAgentId: DEV_ID });
      expect(idea.status).toBe(202);
      expect(await events()).toEqual({ [DEV_ID]: [{ work: { request: "Filtre: Ajoute un filtre", bugId: null } }, { work: { request: "Une idée", bugId: null } }] });
      expect(await ctx.db.select().from(queueTasks)).toEqual([]);
      expect((await queue()).devAgentId).toBe(DEV_ID);
    });

    it("refuses a project with no dev agent with 409 no_dev_agent, an empty request with 400, no such project with 404", async () => {
      // Act
      const none = await add({ request: "Ajoute un filtre" });
      await recordDevAgent();
      const empty = await add({ request: "  " });
      const nowhere = await request(ctx.app).post(`${base("nope")}/tasks`).send({ request: "x" });

      // Assert
      expect(none.status).toBe(409);
      expect(none.body.code).toBe("no_dev_agent");
      expect(empty.status).toBe(400);
      expect(nowhere.status).toBe(404);
    });

    it("hands an open bug's fix with its id, once while it waits for the dev agent or in the queue; checks the project Selo Ops' own", async () => {
      // Arrange
      await recordDevAgent();
      const open = buildBug();
      const fixed = buildBug({ id: "20261117-090000-2", status: "fixed" });
      const queued = buildBug({ id: "20261117-090000-3" });
      for (const b of [open, fixed, queued]) ctx.bugs.write(`${b.id}.json`, b);
      const other = slash(ctx.code.repo("ledger-api"));
      ctx.seed.project(buildProjectFile({ root: other }));
      await ctx.db.insert(appSettings).values({ key: "devAgents", value: { [projectId]: { sessionId: DEV_ID, predecessors: [] }, [rootKeyOf(other)]: { sessionId: SECOND_ID, predecessors: [] } } }).onConflictDoUpdate({ target: appSettings.key, set: { value: { [projectId]: { sessionId: DEV_ID, predecessors: [] }, [rootKeyOf(other)]: { sessionId: SECOND_ID, predecessors: [] } } } });
      await ctx.db.insert(queueTasks).values({ id: "5d0c8a3e-2f1b-4c7d-9e6a-0b4f3c2d1e01", projectId, position: 1, title: "Fix", request: "Corrige", origin: "launch", launch: { folder: root, command: "Corrige", title: "Fix", isAutoMode: true, bugId: queued.id }, launcher: DEV_ID, createdAt: new Date("2026-01-01T00:00:00.000Z") });
      await parallelism(0).expect(204);

      // Act
      const ok = await add({ request: "Corrige", origin: { kind: "bug", key: open.id } });
      const twice = await add({ request: "Corrige", origin: { kind: "bug", key: open.id } });
      const inQueue = await add({ request: "Corrige", origin: { kind: "bug", key: queued.id } });
      const notOpen = await add({ request: "Corrige", origin: { kind: "bug", key: fixed.id } });
      const elsewhere = await request(ctx.app).post(`${base(rootKeyOf(other))}/tasks`).send({ request: "Corrige", origin: { kind: "bug", key: open.id } });

      // Assert
      expect(ok.status).toBe(202);
      expect((await events())[DEV_ID]).toEqual([{ work: { request: "Corrige", bugId: open.id } }]);
      expect(twice.body.code).toBe("already_queued");
      expect(inQueue.body.code).toBe("already_queued");
      expect(notOpen.body.code).toBe("bug_not_open");
      expect(elsewhere.status).toBe(422);
    });

    it("takes the body the bug monitor's instructions give, for a bug the person sent it (`bug-monitor` BR-07)", async () => {
      // Arrange: the monitor fills the body its first prompt gives; the send left the bug open.
      await recordDevAgent();
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { bugMonitor: true } }).expect(200);
      const bug = buildBug();
      ctx.bugs.write(`${bug.id}.json`, bug);
      await request(ctx.app).post(`/v1/bugs/${bug.id}/send`).expect(200);
      const prompt = bugMonitorInstructionsOf({ bugsDir: ctx.bugs.dir, apiUrl: "http://127.0.0.1:3000", root });
      const template = /body (\{"request".*?\}\}) \(with curl/.exec(prompt)![1]!;
      const body = template.replace("{fixPrompt}", "Corrige le tri.").replace("{sessionId}", "4f0d").replace("{bug id}", bug.id);

      // Act
      const res = await request(ctx.app).post(`${base()}/tasks`).send(JSON.parse(body) as object);

      // Assert
      expect(res.status).toBe(202);
      expect((await events())[DEV_ID]).toEqual([{ work: { request: expect.stringContaining("Corrige le tri. Read the session 4f0d") as unknown, bugId: bug.id } }]);
    });
  });

  describe("PUT /v1/projects/:id/queue/parallelism", () => {
    it("saves 0 to 5, refuses anything else", async () => {
      // Act
      await parallelism(0).expect(204);
      const paused = await queue();
      const tooMany = await parallelism(6);

      // Assert
      expect(paused.parallelism).toBe(0);
      expect(tooMany.status).toBe(400);
    });
  });

  describe("the dequeue on the watch's tick", () => {
    it("starts the first task « En file », one per tick, in the project's checkout with --worktree, in auto mode, named after its title", async () => {
      // Arrange
      await parallelism(0).expect(204);
      await added("Ajoute un filtre", { title: "Filtre" });
      await added("Ajoute un tri");
      await parallelism(2).expect(204);

      // Act
      await tick();
      const afterOne = await queue();

      // Assert
      expect(ctx.launches).toHaveLength(1);
      expect(slash(ctx.launches[0]!.cwd)).toBe(root);
      expect(ctx.launches[0]!.command).toBe("/selo-flow:pilot Ajoute un filtre --worktree --questions none");
      expect(ctx.launches[0]!.isAutoMode).toBe(true);
      expect(ctx.launches[0]!.name).toBe("selo-ops · Filtre");
      expect(afterOne.tasks.map((t) => [t.title, t.state])).toEqual([
        ["Filtre", "running"],
        ["Ajoute un tri", "queued"],
      ]);
      expect(afterOne.places).toBe(1);
    });

    it("always launches with --worktree, the selo options a request ends with dropped", async () => {
      // Arrange
      await added("Corrige le bouton --fastlane --worktree autre --questions all");

      // Act
      await tick();

      // Assert
      expect(ctx.launches[0]!.command).toBe("/selo-flow:pilot Corrige le bouton --worktree --questions none");
    });

    it("respects « Tâches en parallèle », starts none « En pause » nor while the CLI mode is off", async () => {
      // Arrange
      await parallelism(0).expect(204);
      await added("Un");
      await added("Deux");
      await parallelism(1).expect(204);

      // Act
      await tick();
      launchAs(SECOND_ID);
      await tick();
      const capped = ctx.launches.length;
      await parallelism(0).expect(204);
      await request(ctx.app).delete(`${base()}/tasks/${(await queue()).tasks[0]!.id}`).expect(204);
      await tick();
      const paused = ctx.launches.length;
      await parallelism(2).expect(204);
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: false } }).expect(200);
      await tick();
      const cliOff = await queue();

      // Assert
      expect(capped).toBe(1);
      expect(paused).toBe(1);
      expect(ctx.launches).toHaveLength(1);
      expect(cliOff.isCliLaunch).toBe(false);
      expect(cliOff.tasks.map((t) => t.state)).toEqual(["queued"]);
    });

    it("names a bug's task's bug, which turns « lancé »", async () => {
      // Arrange
      const bug = buildBug();
      ctx.bugs.write(`${bug.id}.json`, bug);
      await added("Corrige", { origin: { kind: "bug", key: bug.id } });

      // Act
      await tick();

      // Assert
      expect(ctx.launches).toHaveLength(1);
      expect((ctx.bugs.read(`${bug.id}.json`) as { status: string }).status).toBe("launched");
    });

    it("starts a bug's task put back in the queue again, its bug « lancé » no refusal", async () => {
      // Arrange
      const bug = buildBug();
      ctx.bugs.write(`${bug.id}.json`, bug);
      const task = await added("Corrige", { origin: { kind: "bug", key: bug.id } });
      await tick();
      ctx.clock.set("2026-01-01T02:00:00.000Z");
      await request(ctx.app).post(`${base()}/tasks/${task.id}/requeue`).expect(204);

      // Act
      await tick();
      const { tasks } = await queue();

      // Assert
      expect(ctx.launches).toHaveLength(2);
      expect(tasks[0]).toMatchObject({ state: "running", error: null });
    });

    it("lists a task with no bug under the project's dev agent", async () => {
      // Arrange
      await request(ctx.app).post(`/v1/projects/${projectId}/dev-agent`).expect(200);
      launchAs(SECOND_ID);
      await added("Ajoute un tri");

      // Act
      await tick();
      const [link] = await ctx.db.select().from(sessionParents).where(eq(sessionParents.sessionId, SECOND_ID));

      // Assert
      expect(link?.parentId).toBe(LAUNCHED_SESSION_ID);
    });

    it("puts a refused or failed start « À voir » with its reason, freeing its place", async () => {
      // Arrange
      ctx.answerLaunch(() => Promise.reject(new LaunchError("launch-failed", "boom")));
      await parallelism(0).expect(204);
      await added("Un");
      await parallelism(2).expect(204);

      // Act
      await tick();
      const { tasks, places } = await queue();

      // Assert
      expect(tasks[0]).toMatchObject({ state: "to-check", reason: "failed", error: "launch_failed" });
      expect(places).toBe(0);
    });

    it("never starts a task twice when its session id stays unknown, « À voir » after an hour", async () => {
      // Arrange
      ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: null, sessionId: null }));
      await added("Un");

      // Act
      await tick();
      await tick();
      const early = await queue();
      ctx.clock.set("2026-01-01T01:00:01.000Z");
      const late = await queue();

      // Assert
      expect(ctx.launches).toHaveLength(1);
      expect(early.tasks[0]).toMatchObject({ state: "running" });
      expect(late.tasks[0]).toMatchObject({ state: "to-check", reason: "unknown-session" });
    });
  });

  describe("each state of a started task", () => {
    const started = async () => {
      await added("Un");
      await tick();
    };

    it("reads « À merger » while its worktree has an entry, whatever its status, holding its place, even archived", async () => {
      // Arrange
      await started();
      gitRecord();
      session(LAUNCHED_SESSION_ID, "job-done", worktree());
      entry(WORKTREE, { status: "landing" });
      await request(ctx.app).put(`/v1/sessions/${LAUNCHED_SESSION_ID}/archive`).expect(204);

      // Act
      const { tasks, places } = await queue();

      // Assert
      expect(tasks[0]).toMatchObject({ state: "to-land", sessionId: LAUNCHED_SESSION_ID });
      expect(places).toBe(1);
    });

    it("reads « Mergée » once the entry is gone and git records its worktree no more, its place freed", async () => {
      // Arrange
      await started();
      session(LAUNCHED_SESSION_ID, "job-done", worktree());

      // Act
      const { tasks, places } = await queue();

      // Assert
      expect(tasks[0]).toMatchObject({ state: "landed" });
      expect(places).toBe(0);
    });

    it("reads « À voir » once its session is done, stopped, archived or gone with nothing to land", async () => {
      // Arrange
      await started();
      gitRecord();
      const states: (string | null)[] = [];

      // Act
      session(LAUNCHED_SESSION_ID, "job-done", worktree());
      states.push((await queue()).tasks[0]!.reason);
      session(LAUNCHED_SESSION_ID, "stopped", worktree());
      states.push((await queue()).tasks[0]!.reason);
      session(LAUNCHED_SESSION_ID, "working", worktree());
      states.push((await queue()).tasks[0]!.state);
      await request(ctx.app).put(`/v1/sessions/${LAUNCHED_SESSION_ID}/archive`).expect(204);
      states.push((await queue()).tasks[0]!.reason);

      // Assert
      expect(states).toEqual(["done", "stopped", "running", "archived"]);
    });

    it("reads « À voir » gone once the export no longer holds its session past its launch", async () => {
      // Arrange
      await started();
      ctx.clock.set("2026-01-01T02:00:00.000Z");

      // Act
      const { tasks } = await queue();

      // Assert
      expect(tasks[0]).toMatchObject({ state: "to-check", reason: "gone" });
    });
  });

  describe("move, requeue, remove", () => {
    it("moves a task « En file » one place, refuses a started one", async () => {
      // Arrange
      await parallelism(0).expect(204);
      await added("Un");
      const two = await added("Deux");
      const three = await added("Trois");

      // Act
      await request(ctx.app).post(`${base()}/tasks/${three.id}/move`).send({ direction: "up" }).expect(204);
      await request(ctx.app).post(`${base()}/tasks/${two.id}/move`).send({ direction: "down" }).expect(204);
      await parallelism(1).expect(204);
      await tick();
      const order = (await queue()).tasks.map((t) => [t.title, t.state]);
      const startedId = (await queue()).tasks[0]!.id;
      const moved = await request(ctx.app).post(`${base()}/tasks/${startedId}/move`).send({ direction: "down" });

      // Assert
      expect(order).toEqual([
        ["Un", "running"],
        ["Trois", "queued"],
        ["Deux", "queued"],
      ]);
      expect(moved.body.code).toBe("task_started");
    });

    it("puts a task « À voir » back at the end, its next start a new session; refuses one not « À voir »", async () => {
      // Arrange
      ctx.answerLaunch(() => Promise.reject(new LaunchError("launch-failed", "boom")));
      const one = await added("Un");
      await tick();
      await parallelism(0).expect(204);
      const two = await added("Deux");

      // Act
      const notToCheck = await request(ctx.app).post(`${base()}/tasks/${two.id}/requeue`);
      await request(ctx.app).post(`${base()}/tasks/${one.id}/requeue`).expect(204);
      const { tasks } = await queue();

      // Assert
      expect(notToCheck.body.code).toBe("task_not_to_check");
      expect(tasks.map((t) => [t.title, t.state, t.error, t.sessionId])).toEqual([
        ["Deux", "queued", null, null],
        ["Un", "queued", null, null],
      ]);
    });

    it("removes a task, 404 for another project's, and clears the « Mergée » ones", async () => {
      // Arrange
      const one = await added("Un");
      await tick();
      session(LAUNCHED_SESSION_ID, "job-done", worktree());
      await parallelism(0).expect(204);
      const two = await added("Deux");
      const other = slash(ctx.code.repo("ledger-api"));
      ctx.seed.project(buildProjectFile({ root: other }));

      // Act
      const elsewhere = await request(ctx.app).delete(`${base(rootKeyOf(other))}/tasks/${two.id}`);
      await request(ctx.app).delete(`${base()}/landed`).expect(204);
      const afterClear = (await queue()).tasks.map((t) => t.id);
      await request(ctx.app).delete(`${base()}/tasks/${two.id}`).expect(204);

      // Assert
      expect(elsewhere.status).toBe(404);
      expect(afterClear).toEqual([two.id]);
      expect(afterClear).not.toContain(one.id);
      expect((await queue()).tasks).toEqual([]);
    });
  });

  // `session` BR-49: one landing at a time per project, whoever launches it.
  describe("one landing per project", () => {
    const LANDING_ID = "6d2f8a14-3b7c-4e95-a0d1-c8e4b2f7a936";
    const launchLanding = (name: string) => request(ctx.app).post(`/v1/projects/${projectId}/landings/${name}/launch`);

    it("refuses a landing while another landing session of the project runs, and takes it once that one is done", async () => {
      // Arrange
      gitRecord("a");
      gitRecord("b");
      entry("a");
      entry("b", { sha: "e5f6a7b" });
      launchAs(LANDING_ID);
      await launchLanding("a").expect(201);

      // Act
      const refused = await launchLanding("b");
      const landings = (await request(ctx.app).get(`/v1/projects/${projectId}/landings`).expect(200)).body as { isLandingRunning: boolean };
      session(LANDING_ID, "job-done");
      launchAs(SECOND_ID);
      const taken = await launchLanding("b");

      // Assert
      expect(refused.status).toBe(409);
      expect(refused.body.code).toBe("landing_running");
      expect(landings.isLandingRunning).toBe(true);
      expect(taken.status).toBe(201);
    });
  });
});
