import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { BackgroundJob } from "../../src/features/launches/launches.launcher.js";
import { DEV_AGENT_REQUEST, landingCommandOf } from "../../src/features/launches/launches.prompt.js";
import { queueParallelism, queueTasks } from "../../src/features/queue/queue.table.js";
import type { ExportRun, SessionFile } from "../../src/features/sessions/sessions.export.js";
import { EVENTS_TITLE } from "../../src/features/sessions/sessions.orchestrators.js";
import { sessionsResponseSchema, type Session } from "../../src/features/sessions/sessions.schema.js";
import { sessionNames, sessionOrchestrators, sessionParents } from "../../src/features/sessions/sessions.table.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import { buildProjectFile, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { createTestContext, LAUNCHED_SESSION_ID } from "../setup.js";

// `dev-agent` BR-01 to BR-05: one « dev » orchestrator per project, started on « Agent dev », kept for good, sent its
// children's events while closed too (a fake launcher here, never `claude`).

const DEV_ID = LAUNCHED_SESSION_ID;
// `dev-agent` BR-01: « {project}/dev », the project as the project list names it.
const DEV_NAME = "ledger-api/dev";
const DEV_JOB = "bg-1234";
const NEXT_DEV_ID = "3a7c1e90-5b2d-4f86-8e14-c9d0b2a6f357";
const SUCCESSOR_ID = "c4e2a817-9d3b-4f60-b5a1-7e8d0c2f9b34";
const CHILD_ID = "5e1b9d70-2c4a-4f83-8d6e-a9f0c3b7e214";
const ORCHESTRATOR_ID = "8e1d4c27-0b3a-4f65-a9d2-c7e0b5f81a46";
const slash = (path: string) => path.replace(/\\/g, "/");

describe("dev agent", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let root: string;
  let projectId: string;

  beforeAll(async () => {
    ctx = await createTestContext({ replyStopPoll: { intervalMs: 10, attempts: 5 } });
  });

  beforeEach(async () => {
    await ctx.reset();
    root = slash(ctx.code.repo("ledger-api"));
    projectId = rootKeyOf(root);
    ctx.seed.project(buildProjectFile({ root }));
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
  });

  const open = (id = projectId) => request(ctx.app).post(`/v1/projects/${id}/dev-agent`);
  const launchChild = async (parentSessionId: string, sessionId = CHILD_ID) => {
    ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: `bg-${sessionId.slice(0, 4)}`, sessionId }));
    await request(ctx.app)
      .post(`/v1/projects/${projectId}/sessions`)
      .send({ folder: root, command: "/selo-flow:pilot Ajoute un tag --fastlane --worktree --autonomous", title: "Ajoute un tag", isAutoMode: true, parentSessionId })
      .expect(201);
  };
  const file = (sessionId: string, phase: ExportRun["phase"], extra: Partial<SessionFile> = {}) => {
    const seeded = buildSessionFile({ sessionId, root, current: buildRun({ phase, request: "Ajoute un tag" }), ...extra });
    ctx.seed.session(seeded);
    return seeded;
  };
  const move = (seeded: SessionFile, phase: ExportRun["phase"], extra: Partial<SessionFile> = {}) => {
    const current = { ...seeded.current!, phase };
    const next = { ...seeded, current, runs: [current], ...extra };
    ctx.seed.session(next);
    return next;
  };
  const list = async (): Promise<Session[]> => sessionsResponseSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body).sessions;
  const recorded = async () => {
    const [row] = await ctx.db.select().from(appSettings).where(eq(appSettings.key, "devAgents"));
    return (row?.value ?? {}) as Record<string, { sessionId: string; predecessors: string[] }>;
  };
  const queued = async () => {
    const [row] = await ctx.db.select().from(appSettings).where(eq(appSettings.key, "orchestratorEvents"));
    return (row?.value ?? {}) as Record<string, { sessionId: string; state: string }[]>;
  };
  // The dev agent started and seen by the export in `phase`, one child working, the watch past its baseline.
  const start = async (phase: ExportRun["phase"] = "working", extra: Partial<SessionFile> = {}) => {
    await open().expect(200);
    await launchChild(DEV_ID);
    const dev = file(DEV_ID, phase, extra);
    const child = file(CHILD_ID, "working");
    const watch = ctx.watch();
    await watch.tick();
    return { dev, child, watch };
  };

  describe("POST /v1/projects/:id/dev-agent", () => {
    it("starts one dev agent in the project's checkout, an orchestrator named « ledger-api/dev » in auto mode, its rules in its first prompt", async () => {
      // Act
      const response = await open().expect(200);

      // Assert
      expect(response.body).toEqual({ sessionId: DEV_ID });
      expect(ctx.launches).toHaveLength(1);
      const [launched] = ctx.launches;
      expect(slash(launched!.cwd)).toBe(root);
      expect(launched!.isAutoMode).toBe(true);
      expect(launched!.command.startsWith(`${DEV_AGENT_REQUEST}\n\n`)).toBe(true);
      expect(launched!.command).toContain("[--fastlane|--blueprint] [--no-browser] --worktree --questions none");
      expect(launched!.command).toContain("landing question");
      expect(await recorded()).toEqual({ [projectId]: { sessionId: DEV_ID, predecessors: [] } });
      expect(await ctx.db.select().from(sessionOrchestrators)).toEqual([{ sessionId: DEV_ID, request: DEV_AGENT_REQUEST, launchedAt: ctx.clock.now() }]);
      expect(await ctx.db.select().from(sessionNames)).toEqual([{ sessionId: DEV_ID, name: DEV_NAME, updatedAt: ctx.clock.now() }]);
    });

    it("names it after the project's name as the project list gives it, not its folder", async () => {
      // Arrange
      ctx.seed.project(buildProjectFile({ root, manifest: { name: "kookiz" } }));

      // Act
      await open().expect(200);

      // Assert
      expect(await ctx.db.select().from(sessionNames)).toEqual([{ sessionId: DEV_ID, name: "kookiz/dev", updatedAt: ctx.clock.now() }]);
    });

    it("renames on a tick the recorded dev agent still named « dev », never a name the person gave", async () => {
      // Arrange
      await ctx.db.insert(appSettings).values({ key: "devAgents", value: { [projectId]: { sessionId: DEV_ID, predecessors: [] } } });
      await ctx.db.insert(sessionNames).values([
        { sessionId: DEV_ID, name: "dev", updatedAt: ctx.clock.now() },
        { sessionId: CHILD_ID, name: "dev", updatedAt: ctx.clock.now() },
      ]);
      file(DEV_ID, "working");

      // Act
      await ctx.watch().tick();

      // Assert
      const names = new Map((await ctx.db.select().from(sessionNames)).map((n) => [n.sessionId, n.name]));
      expect(names.get(DEV_ID)).toBe(DEV_NAME);
      expect(names.get(CHILD_ID)).toBe("dev");
    });

    it("opens the recorded dev agent on a second call, and starts one for two calls at once", async () => {
      // Arrange
      let land: (job: BackgroundJob) => void = () => undefined;
      ctx.answerLaunch(() => new Promise<BackgroundJob>((resolve) => (land = resolve)));

      // Act
      const both = Promise.all([open(), open()].map((r) => r.then((res) => res)));
      await vi.waitFor(() => expect(ctx.launches).toHaveLength(1));
      land({ id: DEV_JOB, sessionId: DEV_ID });
      const [first, second] = await both;
      const third = await open().expect(200);

      // Assert
      expect([first.body, second.body, third.body]).toEqual([{ sessionId: DEV_ID }, { sessionId: DEV_ID }, { sessionId: DEV_ID }]);
      expect(ctx.launches).toHaveLength(1);
    });

    it("refuses while « Lancer les sessions en CLI » is off", async () => {
      // Arrange
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: false } }).expect(200);

      // Act
      const response = await open().expect(409);

      // Assert
      expect(response.body).toMatchObject({ code: "cli_launch_off" });
      expect(ctx.launches).toEqual([]);
      expect(await recorded()).toEqual({});
    });

    it("answers 404 for a project the export does not hold", async () => {
      // Act
      await open("unknown").expect(404);

      // Assert
      expect(ctx.launches).toEqual([]);
    });

    it("records nothing when Claude Code does not name the session", async () => {
      // Arrange
      ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: DEV_JOB, sessionId: null }));

      // Act
      const response = await open().expect(502);

      // Assert
      expect(response.body).toMatchObject({ code: "dev_agent_unnamed" });
      expect(await recorded()).toEqual({});
    });

    it("records nothing when the launch names no job id, as the bug monitor does: the next « Agent dev » starts again", async () => {
      // Arrange
      ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: null, sessionId: DEV_ID }));

      // Act
      const response = await open().expect(502);

      // Assert
      expect(response.body).toMatchObject({ code: "dev_agent_unnamed" });
      expect(await recorded()).toEqual({});
    });
  });

  describe("its « Me notifier » switch", () => {
    it("keeps a dev agent's switch with no stored pin, and drops another unpinned session's", async () => {
      // Arrange
      await open().expect(200);

      // Act
      const res = await request(ctx.app).put("/v1/notify").send({ states: [], flagged: [], notify: [DEV_ID, CHILD_ID] }).expect(200);

      // Assert
      expect(res.body).toMatchObject({ flagged: [], notify: [DEV_ID] });
      expect((await request(ctx.app).get("/v1/notify").expect(200)).body).toMatchObject({ notify: [DEV_ID] });
    });
  });

  describe("in the list", () => {
    it("flags the dev agent, an orchestrator named « dev », resumable while closed", async () => {
      // Arrange
      await start("turn-ended", { status: "ended" });

      // Act
      const sessions = await list();

      // Assert
      expect(sessions.find((s) => s.id === DEV_ID)).toMatchObject({ isDevAgent: true, isOrchestrator: true, name: DEV_NAME, isClosed: true, canReply: true });
      expect(sessions.find((s) => s.id === CHILD_ID)).toMatchObject({ isDevAgent: false, parentId: DEV_ID });
    });
  });

  describe("forgotten", () => {
    it("once the person archived it: the next « Agent dev » starts a new one", async () => {
      // Arrange
      const { watch } = await start("turn-ended");
      await request(ctx.app).put(`/v1/sessions/${DEV_ID}/archive`).expect(204);
      ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-9999", sessionId: NEXT_DEV_ID }));

      // Act
      await watch.tick();
      const response = await open().expect(200);

      // Assert
      expect(response.body).toEqual({ sessionId: NEXT_DEV_ID });
      expect(ctx.launches.length).toBe(3);
    });

    it("once missing from the export two reads in a row, not after one", async () => {
      // Arrange
      const { watch } = await start("turn-ended");
      ctx.seed.raw("sessions", `${DEV_ID}.json`, "{ not json");

      // Act
      await watch.tick();
      const afterOneRead = await recorded();
      await watch.tick();

      // Assert
      expect(afterOneRead[projectId]?.sessionId).toBe(DEV_ID);
      expect(await recorded()).toEqual({});
    });
  });

  describe("after a /clear", () => {
    // `dev-agent` BR-05: Claude Code went on in the dev agent's job under a new session id, whose export holds no run yet.
    // `successor`: one per test, a reply's run being remembered by the app the file shares (`session` BR-28).
    const clear = (successor = SUCCESSOR_ID) => {
      ctx.answerJobSession((jobId) => (jobId === DEV_JOB ? successor : null));
      ctx.seed.session(buildSessionFile({ sessionId: successor, root, runs: [], current: null }));
    };

    it("queues a child's state entered on the tick of the /clear under the successor, and moves its « Me notifier » switch", async () => {
      // Arrange
      const { watch, child, dev } = await start("working");
      await request(ctx.app).put("/v1/notify").send({ states: [], flagged: [], notify: [DEV_ID] }).expect(200);
      clear(NEXT_DEV_ID);
      move(dev, "turn-ended", { status: "ended" });
      move(child, "awaiting-answer");

      // Act
      await watch.tick();

      // Assert
      await vi.waitFor(() => expect(ctx.resumes.map((r) => r.sessionId)).toEqual([NEXT_DEV_ID]));
      expect(ctx.resumes[0]!.prompt).toContain(CHILD_ID);
      expect((await request(ctx.app).get("/v1/notify").expect(200)).body).toMatchObject({ notify: [NEXT_DEV_ID] });
    });

    it("records the successor as the dev agent, an orchestrator with its name, children and events not sent yet", async () => {
      // Arrange
      const { watch, child, dev } = await start("working");
      move(child, "awaiting-answer");
      await watch.tick();
      clear();
      move(dev, "turn-ended", { status: "ended" });

      // Act
      await watch.tick();

      // Assert
      expect(await recorded()).toEqual({ [projectId]: { sessionId: SUCCESSOR_ID, predecessors: [DEV_ID] } });
      expect(await ctx.db.select().from(sessionNames)).toEqual([{ sessionId: SUCCESSOR_ID, name: DEV_NAME, updatedAt: ctx.clock.now() }]);
      expect((await ctx.db.select().from(sessionParents)).map((p) => [p.sessionId, p.parentId])).toEqual([[CHILD_ID, SUCCESSOR_ID]]);
      expect((await ctx.db.select().from(sessionOrchestrators)).map((o) => o.sessionId)).toContain(SUCCESSOR_ID);
      await vi.waitFor(() => expect(ctx.resumes.map((r) => r.sessionId)).toEqual([SUCCESSOR_ID]));
      expect(ctx.resumes[0]!.prompt.startsWith(EVENTS_TITLE)).toBe(true);
      expect(ctx.resumes[0]!.prompt).toContain(CHILD_ID);
    });

    it("moves its children waiting « En file » to the successor, never a task already started nor another's", async () => {
      // Arrange: no place, so that the tick starts none of them (`task-queue` BR-04); the child `start` launched holds one.
      const { watch, dev } = await start("working");
      await ctx.db.insert(queueParallelism).values({ projectId, parallelism: 0 });
      const task = (id: string, launcher: string, startedAt: Date | null = null) => ({
        id,
        projectId,
        position: Number(id),
        title: "Ajoute un tag",
        request: "Ajoute un tag",
        origin: "launch" as const,
        launch: { folder: root, command: "Ajoute un tag", title: "Ajoute un tag", isAutoMode: true, parentSessionId: launcher },
        launcher,
        startedAt,
        createdAt: ctx.clock.now(),
      });
      await ctx.db.insert(queueTasks).values([task("1", DEV_ID), task("2", DEV_ID, ctx.clock.now()), task("3", ORCHESTRATOR_ID)]);
      clear();
      move(dev, "turn-ended", { status: "ended" });

      // Act
      await watch.tick();

      // Assert
      const rows = (await ctx.db.select().from(queueTasks).orderBy(queueTasks.position)).filter((r) => r.origin === "launch" && r.id.length === 1);
      expect(rows.map((r) => [r.id, r.launcher, r.launch?.parentSessionId])).toEqual([
        ["1", SUCCESSOR_ID, SUCCESSOR_ID],
        ["2", DEV_ID, DEV_ID],
        ["3", ORCHESTRATOR_ID, ORCHESTRATOR_ID],
      ]);
    });
  });

  describe("its events", () => {
    it("keeps them while it is closed and sends them closed, the prompt ending with the restatement of its rules", async () => {
      // Arrange
      const { watch, child } = await start("working");
      ctx.seed.session(buildSessionFile({ sessionId: DEV_ID, root, current: buildRun({ phase: "turn-ended", request: DEV_AGENT_REQUEST }), status: "ended" }));
      move(child, "awaiting-answer");

      // Act
      await watch.tick();

      // Assert
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
      const [resumed] = ctx.resumes;
      expect(resumed!.sessionId).toBe(DEV_ID);
      expect(resumed!.prompt.startsWith(EVENTS_TITLE)).toBe(true);
      expect(resumed!.prompt).toContain(CHILD_ID);
      expect(resumed!.prompt).toMatch(/Reminder: you are this project's dev agent[\s\S]*landing question[\s\S]*never do project work yourself[^\n]*$/);
      await vi.waitFor(async () => expect(await queued()).toEqual({}));
    });

    it("survives a queue stored before the landing events, its events sent", async () => {
      // Arrange
      const { watch } = await start("turn-ended");
      await ctx.db.insert(appSettings).values({ key: "orchestratorEvents", value: { [DEV_ID]: [{ sessionId: CHILD_ID, state: "awaiting-answer", request: "Ajoute un tag", question: null, recap: null }] } });

      // Act
      await watch.tick();

      // Assert
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
      expect(ctx.resumes[0]!.prompt).toContain(CHILD_ID);
    });

    it("still drops a plain orchestrator's events once it is closed", async () => {
      // Arrange
      await open().expect(200);
      ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-8e1d", sessionId: ORCHESTRATOR_ID }));
      await request(ctx.app).post(`/v1/projects/${projectId}/sessions`).send({ folder: root, command: "Prépare la 2.4", title: "Prépare la 2.4", isAutoMode: true, isOrchestrator: true }).expect(201);
      await launchChild(ORCHESTRATOR_ID);
      file(ORCHESTRATOR_ID, "turn-ended", { status: "ended" });
      const child = file(CHILD_ID, "working");
      const watch = ctx.watch();
      await watch.tick();
      move(child, "awaiting-answer");

      // Act
      await watch.tick();

      // Assert
      expect(await queued()).toEqual({});
      expect(ctx.resumes).toEqual([]);
    });
  });

  describe("its landing events", () => {
    // `dev-agent` BR-07: a « Prêt » landing entry selo wrote for one of the project's worktrees (`project` BR-07).
    const FREE_ID = "9b3e5a10-4d7c-4e28-b6f1-2a8c0d9e7f53";
    const WORKTREE = "tag-filter";
    const worktree = () => `${root}/.claude/worktrees/${WORKTREE}`;
    // `project` BR-07: git's own record of a worktree, `{common dir}/worktrees/{id}/gitdir`.
    const gitRecord = (name = WORKTREE) => {
      mkdirSync(join(root, ".git", "worktrees", name), { recursive: true });
      writeFileSync(join(root, ".git", "worktrees", name, "gitdir"), `${root}/.claude/worktrees/${name}/.git\n`);
    };
    const seedWorktree = (name = WORKTREE) => {
      gitRecord(name);
      ctx.seed.project(buildProjectFile({ root: `${root}/.claude/worktrees/${name}`, repo: `${root}/.git`, branch: name, baseBranch: "main", aheadCount: 1 }));
    };
    const entry = (rec: Record<string, unknown> = {}) => {
      const e = { worktree: WORKTREE, path: worktree(), branch: WORKTREE, baseBranch: "main", sha: "a1b2c3d", subject: "feat(home): tag filter", body: "", files: ["src/a.ts"], changelog: null, blueprint: null, readyAt: "2026-01-01T10:00:00.000Z", status: "ready", reason: null, ...rec };
      mkdirSync(join(root, ".git", "selo", "landings"), { recursive: true });
      writeFileSync(join(root, ".git", "selo", "landings", `${String(e.worktree)}.json`), JSON.stringify(e));
    };
    const mode = (value: string) => {
      mkdirSync(join(root, ".claude"), { recursive: true });
      writeFileSync(join(root, ".claude", "settings.local.json"), JSON.stringify({ env: { SELO_MODE: value } }));
    };
    const landsQueued = async () => Object.values(await queued()).flat().filter((e) => "land" in e);
    const landings = async () => (await request(ctx.app).get(`/v1/projects/${projectId}/landings`).expect(200)).body.entries as { worktree: string; isRequested: boolean; lastSent: string | null }[];
    // The dev agent's next run, so that a later batch may go to it.
    const nextRun = () => ctx.seed.session(buildSessionFile({ sessionId: DEV_ID, root, current: buildRun({ id: "run-2", phase: "turn-ended", request: DEV_AGENT_REQUEST }) }));
    // The dev agent recorded and seen idle, the worktree listed.
    const arrange = async () => {
      await open().expect(200);
      file(DEV_ID, "turn-ended");
      seedWorktree();
    };

    it("asks the dev agent to land a « Prêt » entry already there when Selo Ops starts, asking the person first in mode manual", async () => {
      // Arrange
      await arrange();
      entry();

      // Act
      await ctx.watch().tick();

      // Assert
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
      const [resumed] = ctx.resumes;
      expect(resumed!.sessionId).toBe(DEV_ID);
      expect(resumed!.prompt.startsWith(EVENTS_TITLE)).toBe(true);
      expect(resumed!.prompt).toContain(`Land: worktree ${WORKTREE}, branch ${WORKTREE}, commit a1b2c3d: ask the person first`);
    });

    it("tells it to land at once in mode auto", async () => {
      // Arrange
      await arrange();
      mode("auto");
      entry();

      // Act
      await ctx.watch().tick();

      // Assert
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
      expect(ctx.resumes[0]!.prompt).toContain(`Land: worktree ${WORKTREE}, branch ${WORKTREE}, commit a1b2c3d: SELO_MODE auto: start its landing child now`);
    });

    it("sends it once per worktree and commit, across a new watch, and again for a new commit", async () => {
      // Arrange
      await arrange();
      entry();
      await ctx.watch().tick();
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
      await vi.waitFor(async () => expect(await queued()).toEqual({}));
      ctx.seed.session(buildSessionFile({ sessionId: DEV_ID, root, current: buildRun({ id: "run-2", phase: "turn-ended", request: DEV_AGENT_REQUEST }) }));

      // Act
      const next = ctx.watch();
      await next.tick();
      await next.tick();
      expect(ctx.resumes).toHaveLength(1);
      entry({ sha: "e5f6a7b" });
      await next.tick();

      // Assert
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(2));
      expect(ctx.resumes[1]!.prompt).toContain("commit e5f6a7b");
    });

    it("sends an entry of a worktree git records though the export does not list it", async () => {
      // Arrange
      await open().expect(200);
      file(DEV_ID, "turn-ended");
      gitRecord();
      entry();

      // Act
      await ctx.watch().tick();

      // Assert
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
      expect(ctx.resumes[0]!.prompt).toContain(`Land: worktree ${WORKTREE}, branch ${WORKTREE}, commit a1b2c3d: ask the person first`);
    });

    it("sends an entry sent `ask` its `now` once when the project switches to mode auto", async () => {
      // Arrange
      await arrange();
      entry();
      await ctx.watch().tick();
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
      await vi.waitFor(async () => expect(await queued()).toEqual({}));
      nextRun();
      mode("auto");

      // Act
      const watch = ctx.watch();
      await watch.tick();
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(2));
      await vi.waitFor(async () => expect(await queued()).toEqual({}));
      await watch.tick();

      // Assert
      expect(ctx.resumes[1]!.prompt).toContain(`commit a1b2c3d: SELO_MODE auto: start its landing child now`);
      expect(ctx.resumes).toHaveLength(2);
      expect((await landings())[0]).toMatchObject({ worktree: WORKTREE, lastSent: "now" });
    });

    it("sends nothing for an entry landing, failed or orphan, nor for an unreadable file", async () => {
      // Arrange
      await arrange();
      seedWorktree("other");
      entry({ status: "landing" });
      entry({ worktree: "other", path: `${root}/.claude/worktrees/other`, status: "failed", reason: "conflict" });
      entry({ worktree: "gone", path: `${root}/.claude/worktrees/gone` });
      writeFileSync(join(root, ".git", "selo", "landings", "broken.json"), "not json");

      // Act
      await ctx.watch().tick();

      // Assert
      expect(await landsQueued()).toEqual([]);
      expect(ctx.resumes).toEqual([]);
    });

    it("queues nothing and starts nothing when the project has no dev agent", async () => {
      // Arrange
      seedWorktree();
      entry();

      // Act
      await ctx.watch().tick();

      // Assert
      expect(await queued()).toEqual({});
      expect(ctx.launches).toEqual([]);
      expect(ctx.resumes).toEqual([]);
    });

    describe("POST /v1/projects/:id/landings/:worktree/land", () => {
      const land = (name = WORKTREE) => request(ctx.app).post(`/v1/projects/${projectId}/landings/${name}/land`);

      it("sends the person's yes to the dev agent as an event of its own, kept while it is switched off", async () => {
        // Arrange
        await arrange();
        entry();
        await request(ctx.app).put(`/v1/projects/${projectId}/agents/devAgent`).send({ isEnabled: false });

        // Act
        await land().expect(204);

        // Assert
        expect(await landsQueued()).toContainEqual({ land: { worktree: WORKTREE, sha: "a1b2c3d", branch: WORKTREE, subject: "feat(home): tag filter", how: "yes" } });
      });

      it("sends the yes once per commit, a second « Lander » doing nothing, the entry read as requested until its commit changes", async () => {
        // Arrange
        await arrange();
        entry();

        // Act
        await land().expect(204);
        await land().expect(204);
        const requested = await landings();
        entry({ sha: "e5f6a7b" });
        const resquashed = await landings();

        // Assert
        expect((await landsQueued()).filter((e) => JSON.stringify(e).includes(`"how":"yes"`))).toHaveLength(1);
        expect(requested[0]).toMatchObject({ worktree: WORKTREE, isRequested: true });
        expect(resquashed[0]).toMatchObject({ worktree: WORKTREE, isRequested: false });
      });

      it("keeps « Lander » in mode auto for an entry whose last event was `ask`", async () => {
        // Arrange
        await arrange();
        entry();
        await ctx.watch().tick();
        await vi.waitFor(async () => expect((await landings())[0]?.lastSent).toBe("ask"));
        mode("auto");

        // Act
        await land().expect(204);

        // Assert
        expect(await landsQueued()).toContainEqual({ land: { worktree: WORKTREE, sha: "a1b2c3d", branch: WORKTREE, subject: "feat(home): tag filter", how: "yes" } });
      });

      it("answers 404 for a worktree with no entry, 400 for no worktree name", async () => {
        // Arrange
        await arrange();

        // Act, Assert
        await land("nope").expect(404);
        await land("%2E%2E").expect(400);
      });

      it.each([
        ["an entry not « Prêt »", "landing_not_ready", WORKTREE, (e: typeof entry) => e({ status: "failed" })],
        ["an orphan entry", "landing_orphan", "gone", (e: typeof entry) => e({ worktree: "gone", path: `${root}/.claude/worktrees/gone` })],
        ["mode auto", "landing_mode_auto", WORKTREE, (e: typeof entry) => { e(); mode("auto"); }],
      ])("answers 409 for %s", async (_label, code, name, given) => {
        // Arrange
        await arrange();
        given(entry);

        // Act
        const res = await land(name);

        // Assert
        expect(res.status).toBe(409);
        expect(res.body.code).toBe(code);
      });

      it("answers 409 no_dev_agent while none is recorded", async () => {
        // Arrange
        seedWorktree();
        entry();

        // Act
        const res = await land();

        // Assert
        expect(res.status).toBe(409);
        expect(res.body.code).toBe("no_dev_agent");
      });
    });

    describe("the landing session", () => {
      const LANDING_ID = "6d2f8a14-3b7c-4e95-a0d1-c8e4b2f7a936";

      it("records the session it lands at the launch, looked up later while the export does not show it", async () => {
        // Arrange
        await arrange();
        entry();
        ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-6d2f", sessionId: LANDING_ID }));

        // Act
        await request(ctx.app)
          .post(`/v1/projects/${projectId}/sessions`)
          .send({ folder: root, command: "Land the worktree tag-filter", title: "Land tag-filter", isAutoMode: true, landing: WORKTREE, parentSessionId: DEV_ID })
          .expect(201);
        file(LANDING_ID, "working");
        const before = await list();
        ctx.seed.session(buildSessionFile({ sessionId: FREE_ID, root: worktree(), repo: `${root}/.git`, current: buildRun({ phase: "job-done", commits: [{ sha: "a1b2c3d4e5", subject: "feat(home): tag filter" }] }) }));
        const after = await list();

        // Assert
        expect(before.find((s) => s.id === LANDING_ID)).toMatchObject({ isLanding: true, landingOf: null });
        expect(after.find((s) => s.id === LANDING_ID)).toMatchObject({ isLanding: true, landingOf: FREE_ID });
        expect(after.find((s) => s.id === FREE_ID)).toMatchObject({ landedBy: LANDING_ID, landingEntry: { worktree: WORKTREE, status: "ready" } });
      });

      it("gives the landing and the session it lands the version the landing gives, planned until its changelog heading is written", async () => {
        // Arrange
        await arrange();
        entry({ changelog: "Added — Tag filter." });
        writeFileSync(join(root, "VERSION"), "0.9\n");
        ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-6d2f", sessionId: LANDING_ID }));
        await request(ctx.app)
          .post(`/v1/projects/${projectId}/sessions`)
          .send({ folder: root, command: "Land the worktree tag-filter", title: "Land tag-filter", isAutoMode: true, landing: WORKTREE, parentSessionId: DEV_ID })
          .expect(201);
        file(LANDING_ID, "working");
        ctx.seed.session(buildSessionFile({ sessionId: FREE_ID, root: worktree(), repo: `${root}/.git`, current: buildRun({ phase: "job-done", commits: [{ sha: "a1b2c3d4e5", subject: "feat(home): tag filter" }] }) }));

        // Act
        const planned = await list();
        mkdirSync(join(root, ".planning"), { recursive: true });
        writeFileSync(join(root, ".planning", "changelog.md"), "# Changelog\n\n## 1.0 — 2026-11-18\n\n- Added — Tag filter.\n\n## 0.9 — 2026-11-01\n\n- Fixed — Older.\n");
        const written = await list();

        // Assert
        for (const id of [LANDING_ID, FREE_ID]) {
          expect(planned.find((s) => s.id === id)?.landingVersion).toEqual({ version: "0.10", isPlanned: true });
          expect(written.find((s) => s.id === id)?.landingVersion).toEqual({ version: "1.0", isPlanned: false });
        }
      });

      it("gives a worktree's session its « Prêt » or « Échec » entry before any landing", async () => {
        // Arrange
        seedWorktree();
        ctx.seed.session(buildSessionFile({ sessionId: FREE_ID, root: worktree(), repo: `${root}/.git`, current: buildRun({ phase: "job-done" }) }));
        entry({ status: "failed", reason: "conflict" });

        // Act
        const sessions = await list();

        // Assert
        expect(sessions.find((s) => s.id === FREE_ID)).toMatchObject({ isLanding: false, landedBy: null, landingEntry: { worktree: WORKTREE, status: "failed" } });
      });

      describe("POST /v1/projects/:id/landings/:worktree/launch", () => {
        const launchLanding = (name = WORKTREE) => request(ctx.app).post(`/v1/projects/${projectId}/landings/${name}/launch`);

        it("starts the landing session in the project's checkout in auto mode, with no dev agent, recorded as the worktree's landing", async () => {
          // Arrange
          seedWorktree();
          entry();
          ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-6d2f", sessionId: LANDING_ID }));
          await request(ctx.app).patch("/v1/settings").send({ seloOps: { sessionModel: "haiku" } }).expect(200);
          await request(ctx.app).put(`/v1/projects/${projectId}/agents/devAgent`).send({ model: "sonnet" }).expect(204);

          // Act
          const res = await launchLanding().expect(201);
          file(LANDING_ID, "working");
          const sessions = await list();

          // Assert
          expect(res.body).toMatchObject({ sessionId: LANDING_ID, folder: root });
          expect(ctx.launches).toHaveLength(1);
          expect(slash(ctx.launches[0]!.cwd)).toBe(root);
          expect(ctx.launches[0]!.isAutoMode).toBe(true);
          expect(ctx.launches[0]!.command).toBe(landingCommandOf(WORKTREE));
          // `session` BR-50: a landing takes « Modèle des sessions », never the dev agent's own.
          expect(ctx.launches[0]!.model).toBe("haiku");
          expect(sessions.find((s) => s.id === LANDING_ID)).toMatchObject({ isLanding: true });
          expect((await landings())[0]).toMatchObject({ worktree: WORKTREE, isLaunched: true });
        });

        it("refuses a second landing session for the same commit, from the page or a dev agent, until a re-squash", async () => {
          // Arrange
          seedWorktree();
          entry();
          ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-6d2f", sessionId: LANDING_ID }));
          await launchLanding().expect(201);

          // Act
          const again = await launchLanding();
          const fromAgent = await request(ctx.app).post(`/v1/projects/${projectId}/sessions`).send({ folder: root, command: "Land", title: "Land", isAutoMode: true, landing: WORKTREE });
          entry({ sha: "e5f6a7b" });
          const resquashed = await landings();

          // Assert
          expect(again.status).toBe(409);
          expect(again.body.code).toBe("landing_launched");
          expect(fromAgent.status).toBe(409);
          expect(fromAgent.body.code).toBe("landing_launched");
          expect(ctx.launches).toHaveLength(1);
          expect(resquashed[0]).toMatchObject({ isLaunched: false });
        });

        it("sends the dev agent no land event for an entry whose landing session was launched", async () => {
          // Arrange
          await arrange();
          entry();
          ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-6d2f", sessionId: LANDING_ID }));
          await launchLanding().expect(201);

          // Act
          await ctx.watch().tick();

          // Assert
          expect(await landsQueued()).toEqual([]);
        });

        it.each([
          ["an entry not « Prêt »", "landing_not_ready", WORKTREE, (e: typeof entry) => e({ status: "landing" })],
          ["an orphan entry", "landing_orphan", "gone", (e: typeof entry) => e({ worktree: "gone", path: `${root}/.claude/worktrees/gone` })],
        ])("answers 409 for %s, starting nothing", async (_label, code, name, given) => {
          // Arrange
          seedWorktree();
          given(entry);

          // Act
          const res = await launchLanding(name);

          // Assert
          expect(res.status).toBe(409);
          expect(res.body.code).toBe(code);
          expect(ctx.launches).toEqual([]);
        });

        it("answers 409 cli_launch_off while the CLI launch is off, 404 for no entry", async () => {
          // Arrange
          seedWorktree();
          entry();
          await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: false } }).expect(200);

          // Act
          const off = await launchLanding();

          // Assert
          expect(off.status).toBe(409);
          expect(off.body.code).toBe("cli_launch_off");
          await launchLanding("nope").expect(404);
        });
      });

      it("refuses a launch naming a worktree with no entry", async () => {
        // Act
        const res = await request(ctx.app).post(`/v1/projects/${projectId}/sessions`).send({ folder: root, command: "Land", title: "Land", isAutoMode: true, landing: "nope" });

        // Assert
        expect(res.status).toBe(404);
        expect(ctx.launches).toEqual([]);
      });
    });
  });
});
