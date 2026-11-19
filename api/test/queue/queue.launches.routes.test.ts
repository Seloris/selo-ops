import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { LaunchError, type BackgroundJob } from "../../src/features/launches/launches.launcher.js";
import { queuedSessionSchema } from "../../src/features/launches/launches.schema.js";
import { queueTasks } from "../../src/features/queue/queue.table.js";
import type { ExportRun } from "../../src/features/sessions/sessions.export.js";
import { sessionsListSchema } from "../../src/features/sessions/sessions.schema.js";
import { sessionNextLaunches, sessionParents } from "../../src/features/sessions/sessions.table.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import { buildBug, buildProjectFile, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { BUG_MONITOR_ROOT, createTestContext } from "../setup.js";

// `task-queue` BR-04, `session` BR-51: a dev agent's own child goes through its project's task queue, never another
// launch, a landing nor an orchestrator (a fake launcher here, never `claude`).

const slash = (path: string) => path.replace(/\\/g, "/");
const IDS = ["1a2b3c4d-0000-4000-8000-000000000001", "1a2b3c4d-0000-4000-8000-000000000002", "1a2b3c4d-0000-4000-8000-000000000003", "1a2b3c4d-0000-4000-8000-000000000004"];
// The project's recorded dev agent, the parent each launch names unless a test says otherwise.
const PARENT_ID = "9f8e7d6c-5b4a-4321-8fed-cba987654321";
const OTHER_ID = "2d3e4f5a-6b7c-4d8e-9f0a-1b2c3d4e5f60";

describe("launches through the task queue", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let root: string;
  let projectId: string;
  let next: number;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
    root = slash(ctx.code.repo(BUG_MONITOR_ROOT));
    projectId = rootKeyOf(root);
    ctx.seed.project(buildProjectFile({ root, manifest: { name: "selo-ops" } }));
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
    await ctx.db.insert(appSettings).values({ key: "devAgents", value: { [projectId]: { sessionId: PARENT_ID, predecessors: [] } } });
    // Each launch its own session, so that each holds its own place.
    next = 0;
    ctx.answerLaunch(() => {
      const sessionId = IDS[next++] ?? null;
      return Promise.resolve<BackgroundJob>({ id: `bg-${String(next)}`, sessionId });
    });
  });

  const body = (overrides: object = {}) => ({ folder: root, command: "/selo-flow:pilot Ajoute un tag", title: "Ajoute un tag", isAutoMode: false, parentSessionId: PARENT_ID, ...overrides });
  const launch = (overrides: object = {}) => request(ctx.app).post(`/v1/projects/${projectId}/sessions`).send(body(overrides));
  const queue = async () => (await request(ctx.app).get(`/v1/projects/${projectId}/queue`).expect(200)).body as { tasks: { id: string; title: string; request: string; state: string; reason: string | null; origin: string; launcher: string; launcherName: string | null; position: number | null; sessionId: string | null }[]; places: number };
  const parallelism = (value: number) => request(ctx.app).put(`/v1/projects/${projectId}/queue/parallelism`).send({ parallelism: value }).expect(204);
  const sessions = async () => sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body);
  const session = (sessionId: string, phase: ExportRun["phase"]) => ctx.seed.session(buildSessionFile({ sessionId, root, repo: `${root}/.git`, current: buildRun({ phase }) }));

  describe("POST /v1/projects/:id/sessions", () => {
    it("starts at once while a place is free, recorded as a task holding its place", async () => {
      // Act
      const res = await launch({ name: "Tag" });
      const { tasks, places } = await queue();

      // Assert
      expect(res.status).toBe(201);
      expect(res.body.sessionId).toBe(IDS[0]);
      expect(tasks).toHaveLength(1);
      expect(tasks[0]).toMatchObject({ title: "Tag", request: "/selo-flow:pilot Ajoute un tag", origin: "launch", state: "running", launcher: "orchestrator", position: null, sessionId: IDS[0] });
      expect(places).toBe(1);
    });

    it("waits « En file » once the places are full, answered 202 with its place, and starts nothing", async () => {
      // Arrange
      await launch().expect(201);
      await launch().expect(201);

      // Act
      const third = await launch({ title: "Troisième" });
      const fourth = await launch({ title: "Quatrième" });
      const { tasks } = await queue();

      // Assert
      expect(third.status).toBe(202);
      expect(queuedSessionSchema.parse(third.body).position).toBe(1);
      expect(fourth.body.position).toBe(2);
      expect(ctx.launches).toHaveLength(2);
      expect(tasks.filter((t) => t.state === "queued").map((t) => [t.title, t.position])).toEqual([
        ["Troisième", 1],
        ["Quatrième", 2],
      ]);
    });

    it("never passes a task waiting before it, even with a place free", async () => {
      // Arrange
      await parallelism(0);
      await ctx.db.insert(queueTasks).values({ id: "5d0c8a3e-2f1b-4c7d-9e6a-0b4f3c2d1e02", projectId, position: 1, title: "Une tâche", request: "Une tâche", origin: "typed", createdAt: new Date("2026-01-01T00:00:00.000Z") });
      await parallelism(2);

      // Act
      const res = await launch();

      // Assert
      expect(res.status).toBe(202);
      expect(res.body.position).toBe(2);
      expect(ctx.launches).toHaveLength(0);
    });

    it("waits while the queue is « En pause »", async () => {
      // Arrange
      await parallelism(0);

      // Act
      const res = await launch();

      // Assert
      expect(res.status).toBe(202);
      expect(ctx.launches).toHaveLength(0);
    });

    it("never queues nor counts a launch with no parent or another parent, a landing, an orchestrator or Selo Ops' own launches", async () => {
      // Arrange: the other parent, another project's dev agent.
      await parallelism(0);
      await ctx.db.update(appSettings).set({ value: { [projectId]: { sessionId: PARENT_ID, predecessors: [] }, "c--code-other": { sessionId: OTHER_ID, predecessors: [] } } }).where(eq(appSettings.key, "devAgents"));
      const worktree = `${root}/.claude/worktrees/tag-filter`;
      mkdirSync(join(root, ".git", "worktrees", "tag-filter"), { recursive: true });
      writeFileSync(join(root, ".git", "worktrees", "tag-filter", "gitdir"), `${worktree}/.git\n`);
      mkdirSync(join(root, ".git", "selo", "landings"), { recursive: true });
      writeFileSync(join(root, ".git", "selo", "landings", "tag-filter.json"), JSON.stringify({ worktree: "tag-filter", path: worktree, branch: "tag-filter", baseBranch: "main", sha: "a1b2c3d", subject: "feat: x", body: "", files: [], changelog: null, blueprint: null, readyAt: "2026-01-01T10:00:00.000Z", status: "ready", reason: null }));

      // Act
      const orchestrator = await launch({ isOrchestrator: true });
      const landing = await launch({ landing: "tag-filter" });
      const free = await launch({ parentSessionId: undefined, isFromPerson: true });
      const other = await launch({ parentSessionId: OTHER_ID });
      const { tasks, places } = await queue();

      // Assert
      expect(orchestrator.status).toBe(201);
      expect(landing.status).toBe(201);
      expect([free.status, other.status]).toEqual([201, 201]);
      expect(ctx.launches).toHaveLength(4);
      expect(tasks).toEqual([]);
      expect(places).toBe(0);
    });

    it("checks the launch at its add: CLI off, a folder of no checkout, a bug not open; nothing recorded", async () => {
      // Arrange
      await parallelism(0);
      const fixed = buildBug({ status: "fixed" });
      ctx.bugs.write(`${fixed.id}.json`, fixed);

      // Act
      const folder = await launch({ folder: "C:/elsewhere" });
      const bug = await launch({ bugId: fixed.id });
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: false } }).expect(200);
      const off = await launch();

      // Assert
      expect(folder.status).toBe(400);
      expect(bug.body.code).toBe("bug_not_open");
      expect(off.body.code).toBe("cli_launch_off");
      expect(await ctx.db.select().from(queueTasks)).toEqual([]);
    });

    it("refuses a second fix of a bug whose fix waits « En file » with 409 already_queued", async () => {
      // Arrange
      const bug = buildBug();
      ctx.bugs.write(`${bug.id}.json`, bug);
      await parallelism(0);
      await launch({ bugId: bug.id }).expect(202);

      // Act
      const again = await launch({ bugId: bug.id });

      // Assert
      expect(again.status).toBe(409);
      expect(again.body.code).toBe("already_queued");
    });

    it("leaves no task when a start at once fails, keeping its error", async () => {
      // Arrange
      ctx.answerLaunch(() => Promise.reject(new LaunchError("launch-failed", "boom")));

      // Act
      const res = await launch();

      // Assert
      expect(res.status).toBe(502);
      expect(await ctx.db.select().from(queueTasks)).toEqual([]);
    });

    it("never lets two launches take the last place together", async () => {
      // Arrange
      await parallelism(1);

      // Act
      const [a, b] = await Promise.all([launch({ title: "A" }), launch({ title: "B" })]);

      // Assert
      expect([a.status, b.status].sort()).toEqual([201, 202]);
      expect(ctx.launches).toHaveLength(1);
    });

    it("records « Déjà lancée » of an « Action suivante » at its add", async () => {
      // Arrange
      await parallelism(0);

      // Act
      await launch({ source: { sessionId: PARENT_ID, runId: "r1" }, isFromPerson: true }).expect(202);
      const rows = await ctx.db.select().from(sessionNextLaunches);

      // Assert
      expect(rows.map((r) => [r.sessionId, r.command, r.place])).toEqual([[PARENT_ID, "/selo-flow:pilot Ajoute un tag", "new"]]);
    });
  });

  describe("its start once a place frees", () => {
    it("starts with its stored folder, command, auto mode, model, name, parent and bug", async () => {
      // Arrange
      const bug = buildBug();
      ctx.bugs.write(`${bug.id}.json`, bug);
      await parallelism(0);
      await launch({ command: "Libre", title: "Libre", isAutoMode: true, model: null, name: "Nom", bugId: bug.id }).expect(202);
      await parallelism(1);

      // Act
      await ctx.watch().tick();
      const [link] = await ctx.db.select().from(sessionParents).where(eq(sessionParents.sessionId, IDS[0]!));

      // Assert
      expect(ctx.launches).toEqual([{ cwd: root, name: "selo-ops · Libre", command: "Libre", isAutoMode: true, model: null }]);
      expect(link?.parentId).toBe(PARENT_ID);
      expect((ctx.bugs.read(`${bug.id}.json`) as { status: string }).status).toBe("launched");
      expect((await queue()).tasks[0]).toMatchObject({ state: "running", sessionId: IDS[0] });
    });

    it("frees the place of a session « Tour terminé », a reply taking it again", async () => {
      // Arrange
      await parallelism(1);
      await launch({ command: "Libre", title: "Libre" }).expect(201);

      // Act
      session(IDS[0]!, "turn-ended");
      const ended = await queue();
      session(IDS[0]!, "working");
      const working = await queue();

      // Assert
      expect(ended.tasks[0]).toMatchObject({ state: "to-check", reason: "turn-ended" });
      expect(ended.places).toBe(0);
      expect(working.places).toBe(1);
    });

    it("starts a task of before its launch settings as typed: the checkout, the pilot command, auto mode, launcher the person", async () => {
      // Arrange
      await ctx.db.insert(queueTasks).values({ id: "5d0c8a3e-2f1b-4c7d-9e6a-0b4f3c2d1e00", projectId, position: 1, title: "Ancienne", request: "Ancienne tâche", origin: "typed", createdAt: new Date("2026-01-01T00:00:00.000Z") });

      // Act
      const before = (await queue()).tasks[0];
      await ctx.watch().tick();

      // Assert
      expect(before).toMatchObject({ launcher: "person", position: 1 });
      expect(ctx.launches).toEqual([{ cwd: root, name: "selo-ops · Ancienne", command: "/selo-flow:pilot Ancienne tâche --worktree --questions none", isAutoMode: true, model: "opus" }]);
    });
  });

  describe("its launcher and its row « En file »", () => {
    it("names the dev agent, lists its child « En file » under it in the sessions, the person's sous-session too", async () => {
      // Arrange
      const devAgentId = PARENT_ID;
      session(devAgentId, "turn-ended");
      await parallelism(0);
      await launch({ title: "Enfant", name: "Enfant" }).expect(202);
      await launch({ title: "Toi", isFromPerson: true }).expect(202);

      // Act
      const { tasks } = await queue();
      const { queued } = await sessions();

      // Assert
      expect(tasks.map((t) => [t.title, t.launcher])).toEqual([
        ["Enfant", "dev-agent"],
        ["Toi", "person"],
      ]);
      expect(queued.map((q) => ({ name: q.name, parentId: q.parentId, position: q.position, launcher: q.launcher, targetId: q.targetId, folder: q.folder }))).toEqual([
        { name: "Enfant", parentId: devAgentId, position: 1, launcher: "dev-agent", targetId: projectId, folder: root },
        { name: "Toi", parentId: devAgentId, position: 2, launcher: "person", targetId: projectId, folder: root },
      ]);
    });

    it("leaves the sessions' rows « En file » once started", async () => {
      // Arrange
      await parallelism(0);
      await launch().expect(202);
      await parallelism(1);

      // Act
      await ctx.watch().tick();

      // Assert
      expect((await sessions()).queued).toEqual([]);
    });
  });
});

