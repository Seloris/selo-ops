import { eq } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { BackgroundJob } from "../../src/features/launches/launches.launcher.js";
import { DEV_AGENT_REQUEST } from "../../src/features/launches/launches.prompt.js";
import type { ExportRun, ProjectFileInput, SessionFile } from "../../src/features/sessions/sessions.export.js";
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

  describe("its landing event", () => {
    // `dev-agent` BR-07: a session of the project done with its commits on a worktree's branch not merged.
    const FREE_ID = "9b3e5a10-4d7c-4e28-b6f1-2a8c0d9e7f53";
    const BRANCH = "tag-filter";
    const worktree = () => `${root}/.claude/worktrees/${BRANCH}`;
    const seedWorktree = (extra: Partial<ProjectFileInput> = {}) =>
      ctx.seed.project(buildProjectFile({ root: worktree(), repo: `${root}/.git`, branch: BRANCH, baseBranch: "main", aheadCount: 2, ...extra }));
    const inWorktree = (sessionId: string, phase: ExportRun["phase"], run: Partial<ExportRun> = {}, extra: Partial<SessionFile> = {}) => {
      const seeded = buildSessionFile({ sessionId, root: worktree(), repo: `${root}/.git`, current: buildRun({ phase, request: "Ajoute un filtre", ...run }), ...extra });
      ctx.seed.session(seeded);
      return seeded;
    };
    const committed = { commits: [{ sha: "a1b2c3d", subject: "feat(home): tag filter" }] };
    // The dev agent seen idle, a session working in the worktree, the watch past its baseline.
    const arrange = async (sessionId = FREE_ID, run: Partial<ExportRun> = {}) => {
      await open().expect(200);
      file(DEV_ID, "turn-ended");
      seedWorktree();
      const seeded = inWorktree(sessionId, "working", run);
      const watch = ctx.watch();
      await watch.tick();
      return { seeded, watch };
    };
    const done = (seeded: SessionFile, run: Partial<ExportRun> = committed, extra: Partial<SessionFile> = {}) => {
      const current = { ...seeded.current!, phase: "job-done" as const, ...run };
      ctx.seed.session({ ...seeded, current, runs: [current], ...extra });
    };

    it("asks the dev agent to land the branch a free session finished, committed and not merged", async () => {
      // Arrange
      const { seeded, watch } = await arrange();
      done(seeded);

      // Act
      await watch.tick();

      // Assert
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
      const [resumed] = ctx.resumes;
      expect(resumed!.sessionId).toBe(DEV_ID);
      expect(resumed!.prompt.startsWith(EVENTS_TITLE)).toBe(true);
      expect(resumed!.prompt).toContain(FREE_ID);
      expect(resumed!.prompt).toContain(`Land: branch ${BRANCH}`);
    });

    it("puts the landing on its own child's event, one event only", async () => {
      // Arrange
      await open().expect(200);
      await launchChild(DEV_ID, FREE_ID);
      file(DEV_ID, "turn-ended");
      seedWorktree();
      const seeded = inWorktree(FREE_ID, "working");
      const watch = ctx.watch();
      await watch.tick();
      done(seeded);

      // Act
      await watch.tick();

      // Assert
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
      const prompt = ctx.resumes[0]!.prompt;
      expect(prompt.split(FREE_ID)).toHaveLength(2);
      expect(prompt).toContain(`Land: branch ${BRANCH}`);
    });

    it("sends it once for the same session, whatever its later runs", async () => {
      // Arrange
      const { seeded, watch } = await arrange();
      done(seeded);
      await watch.tick();
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
      ctx.seed.session({ ...seeded, current: { ...seeded.current!, id: "run-2", phase: "working" }, runs: [{ ...seeded.current!, id: "run-2", phase: "working" }] });
      await watch.tick();

      // Act
      done({ ...seeded, current: { ...seeded.current!, id: "run-2" } });
      await watch.tick();

      // Assert
      await vi.waitFor(async () => expect(await queued()).toEqual({}));
      expect(ctx.resumes).toHaveLength(1);
    });

    it("sends a plain orchestrator's child's event to it and its landing to the dev agent", async () => {
      // Arrange
      await open().expect(200);
      ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-8e1d", sessionId: ORCHESTRATOR_ID }));
      await request(ctx.app).post(`/v1/projects/${projectId}/sessions`).send({ folder: root, command: "Prépare la 2.4", title: "Prépare la 2.4", isAutoMode: true, isOrchestrator: true }).expect(201);
      await launchChild(ORCHESTRATOR_ID, FREE_ID);
      file(DEV_ID, "turn-ended");
      file(ORCHESTRATOR_ID, "turn-ended");
      seedWorktree();
      const seeded = inWorktree(FREE_ID, "working");
      const watch = ctx.watch();
      await watch.tick();
      done(seeded);

      // Act
      await watch.tick();

      // Assert
      await vi.waitFor(() => expect(ctx.resumes.map((r) => r.sessionId).sort()).toEqual([DEV_ID, ORCHESTRATOR_ID].sort()));
      expect(ctx.resumes.find((r) => r.sessionId === DEV_ID)!.prompt).toContain(`Land: branch ${BRANCH}`);
      expect(ctx.resumes.find((r) => r.sessionId === ORCHESTRATOR_ID)!.prompt).not.toContain("Land:");
    });

    it("remembers a session already sent across a new watch", async () => {
      // Arrange
      const { seeded, watch } = await arrange();
      done(seeded);
      await watch.tick();
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
      const working = { ...seeded.current!, id: "run-2", phase: "working" as const };
      ctx.seed.session({ ...seeded, current: working, runs: [working] });
      const next = ctx.watch();
      await next.tick();

      // Act
      done({ ...seeded, current: working });
      await next.tick();

      // Assert
      expect(await queued()).toEqual({});
      expect(ctx.resumes).toHaveLength(1);
    });

    it("sends nothing for a run with no commit, one that gives a next step, or a branch already landed", async () => {
      // Arrange
      const { seeded, watch } = await arrange();
      const other = "7c2d9e41-8a5b-4f37-9e06-b1d4c8a2f965";
      const third = inWorktree(other, "working");
      await watch.tick();
      done(seeded, { commits: [] });
      done(third, { ...committed, next: [{ text: "Construire le blueprint", prompt: "/selo-flow:build .planning/blueprints/x.md --worktree tag-filter" }] });

      // Act
      await watch.tick();
      seedWorktree({ aheadCount: 0 });
      const landed = "e4a1c7b2-6d3f-4a95-8c20-f7b9e1d3a648";
      const fourth = inWorktree(landed, "working");
      await watch.tick();
      done(fourth);
      await watch.tick();

      // Assert
      expect(await queued()).toEqual({});
      expect(ctx.resumes).toEqual([]);
    });

    it("sends nothing for a session in the project's checkout, nor an archived one", async () => {
      // Arrange
      await open().expect(200);
      file(DEV_ID, "turn-ended");
      seedWorktree();
      const inCheckout = file(FREE_ID, "working");
      const archivedId = "2f8b6d93-1c4e-4a70-b5d8-e3a9c0f7b142";
      const archived = inWorktree(archivedId, "working");
      const watch = ctx.watch();
      await watch.tick();
      await request(ctx.app).put(`/v1/sessions/${archivedId}/archive`).expect(204);

      // Act
      done(inCheckout);
      done(archived);
      await watch.tick();

      // Assert
      expect(await queued()).toEqual({});
      expect(ctx.resumes).toEqual([]);
    });

    it("launches nothing when the project has no dev agent", async () => {
      // Arrange
      seedWorktree();
      const seeded = inWorktree(FREE_ID, "working");
      const watch = ctx.watch();
      await watch.tick();
      done(seeded);

      // Act
      await watch.tick();

      // Assert
      expect(await queued()).toEqual({});
      expect(ctx.launches).toEqual([]);
      expect(ctx.resumes).toEqual([]);
    });
  });
});
