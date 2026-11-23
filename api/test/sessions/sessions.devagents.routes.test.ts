import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { eq, sql } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { BackgroundJob } from "../../src/features/launches/launches.launcher.js";
import { DEV_AGENT_REQUEST, landingCommandOf } from "../../src/features/launches/launches.prompt.js";
import { bugMonitorInstructionsOf } from "../../src/features/sessions/sessions.bugmonitor.js";
import type { ExportRun, SessionFile } from "../../src/features/sessions/sessions.export.js";
import { AGENT_RESUME_TITLE, EVENTS_TITLE } from "../../src/features/sessions/sessions.orchestrators.js";
import { sessionsResponseSchema, type Session } from "../../src/features/sessions/sessions.schema.js";
import { sessionArchives, sessionLandings, sessionNames, sessionOrchestrators, sessionParents } from "../../src/features/sessions/sessions.table.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import { buildBug, buildPendingFile, buildProjectFile, buildRun, buildRunningStatusFile, buildSessionFile, rootKeyOf } from "../factories.js";
import { BUG_MONITOR_ROOT, createTestContext, LAUNCHED_SESSION_ID } from "../setup.js";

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
      // `session` BR-47: its landing child shows under the session that developed the work, still its own child.
      expect(launched!.command).toContain("still your own child");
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

    it("offers a reply to its child in « Commit à valider » while the child's background process and the dev agent's events wait", async () => {
      // Arrange
      const { watch, child } = await start("working");
      move(child, "awaiting-commit");
      ctx.seed.running(buildRunningStatusFile({ sessionId: CHILD_ID, kind: "bg", jobId: "bg-5e1b", status: "idle" }));

      // Act
      await watch.tick();
      const sessions = await list();

      // Assert
      expect(sessions.find((s) => s.id === CHILD_ID)).toMatchObject({ state: "awaiting-commit", origin: "cli", canReply: true });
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

  // `dev-agent` BR-10, `workbench` FR-16, `bugs` FR-05: a work handed to the project's dev agent as an event.
  describe("POST /v1/projects/:id/dev-agent/work", () => {
    const handOff = (body: object, id = projectId) => request(ctx.app).post(`/v1/projects/${id}/dev-agent/work`).send(body);
    const recordDevAgent = (id = projectId) => ctx.db.insert(appSettings).values({ key: "devAgents", value: { [id]: { sessionId: DEV_ID, predecessors: [] } } });
    // `bug-monitor` BR-09: a bug's fix runs in Selo Ops' own project.
    const seloOps = () => {
      const seloRoot = slash(ctx.code.repo(BUG_MONITOR_ROOT));
      ctx.seed.project(buildProjectFile({ root: seloRoot, manifest: { name: "selo-ops" } }));
      return rootKeyOf(seloRoot);
    };

    it("hands an idea or any request to the project's dev agent as an event, 202, starting nothing", async () => {
      // Arrange
      await recordDevAgent();

      // Act
      const typed = await handOff({ request: "Ajoute un filtre", title: "Filtre" });
      const idea = await handOff({ request: "Une idée", origin: { kind: "idea", key: "2026-01-01-abc" } });

      // Assert
      expect(typed.status).toBe(202);
      expect(typed.body).toEqual({ devAgentId: DEV_ID, isHeld: false });
      expect(idea.status).toBe(202);
      expect(await queued()).toEqual({ [DEV_ID]: [{ work: { request: "Filtre: Ajoute un filtre", bugId: null } }, { work: { request: "Une idée", bugId: null, origin: { kind: "idea", key: "2026-01-01-abc", projectId } } }] });
      expect(ctx.launches).toEqual([]);
    });

    it("refuses a project with no dev agent with 409 no_dev_agent, an empty request with 400, no such project with 404", async () => {
      // Act
      const none = await handOff({ request: "Ajoute un filtre" });
      await recordDevAgent();
      const empty = await handOff({ request: "  " });
      const nowhere = await handOff({ request: "x" }, "nope");

      // Assert
      expect(none.status).toBe(409);
      expect(none.body.code).toBe("no_dev_agent");
      expect(empty.status).toBe(400);
      expect(nowhere.status).toBe(404);
    });

    it("hands an open bug's fix once while its event waits unsent, refuses one not open, and one handed in another project", async () => {
      // Arrange
      const seloOpsId = seloOps();
      await ctx.db.insert(appSettings).values({ key: "devAgents", value: { [seloOpsId]: { sessionId: DEV_ID, predecessors: [] }, [projectId]: { sessionId: NEXT_DEV_ID, predecessors: [] } } });
      const open = buildBug();
      const fixed = buildBug({ id: "20261117-090000-2", status: "fixed" });
      for (const b of [open, fixed]) ctx.bugs.write(`${b.id}.json`, b);

      // Act
      const [ok, twice] = await Promise.all([handOff({ request: "Corrige", origin: { kind: "bug", key: open.id } }, seloOpsId), handOff({ request: "Corrige", origin: { kind: "bug", key: open.id } }, seloOpsId)]);
      const notOpen = await handOff({ request: "Corrige", origin: { kind: "bug", key: fixed.id } }, seloOpsId);
      const elsewhere = await handOff({ request: "Corrige", origin: { kind: "bug", key: open.id } });

      // Assert
      expect([ok.status, twice.status].sort()).toEqual([202, 409]);
      expect([ok, twice].find((r) => r.status === 409)!.body.code).toBe("already_queued");
      expect((await queued())[DEV_ID]).toEqual([{ work: { request: "Corrige", bugId: open.id, origin: { kind: "bug", key: open.id, projectId: seloOpsId } } }]);
      expect(notOpen.body.code).toBe("bug_not_open");
      expect(elsewhere.status).toBe(422);
    });

    it("takes the body the bug monitor's instructions give, for a bug the person sent it (`bug-monitor` BR-07)", async () => {
      // Arrange: the monitor fills the body its first prompt gives; the send left the bug open.
      const seloOpsId = seloOps();
      await recordDevAgent(seloOpsId);
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { bugMonitor: true } }).expect(200);
      const bug = buildBug();
      ctx.bugs.write(`${bug.id}.json`, bug);
      await request(ctx.app).post(`/v1/bugs/${bug.id}/send`).expect(200);
      const prompt = bugMonitorInstructionsOf({ bugsDir: ctx.bugs.dir, apiUrl: "http://127.0.0.1:3000", root: slash(ctx.code.repo(BUG_MONITOR_ROOT)) });
      const [, url, template] = /POST http:\/\/127\.0\.0\.1:3000(\/v1\/projects\/\{project id\}\/dev-agent\/work), Content-Type: application\/json, body (\{"request".*?\}\}) \(with curl/.exec(prompt)!;
      const body = template!.replace("{fixPrompt}", "Corrige le tri.").replace("{sessionId}", "4f0d").replace("{bug id}", bug.id);

      // Act
      const res = await request(ctx.app).post(url!.replace("{project id}", seloOpsId)).send(JSON.parse(body) as object);

      // Assert
      expect(res.status).toBe(202);
      expect((await queued())[DEV_ID]).toEqual([{ work: { request: expect.stringContaining("Corrige le tri. Read the session 4f0d") as unknown, bugId: bug.id, origin: { kind: "bug", key: bug.id, projectId: seloOpsId } } }]);
    });

    it("refuses the same idea handed twice before the send with 409 already_queued, its title named once in the work", async () => {
      // Arrange
      await recordDevAgent();
      const body = { title: "Thème sombre", request: "Un thème sombre pour la nuit.", origin: { kind: "idea", key: "2026-01-01-abc" } };

      // Act
      const results = await Promise.all([handOff(body), handOff(body)]);

      // Assert
      expect(results.map((r) => r.status).sort()).toEqual([202, 409]);
      expect(results.find((r) => r.status === 409)!.body.code).toBe("already_queued");
      expect((await queued())[DEV_ID]).toEqual([{ work: { request: "Thème sombre: Un thème sombre pour la nuit.", bugId: null, origin: { kind: "idea", key: "2026-01-01-abc", projectId } } }]);
    });

    it("answers isHeld for a dev agent switched off or « En pause », never for one at rest", async () => {
      // Arrange
      await open().expect(200);
      file(DEV_ID, "turn-ended");

      // Act
      const atRest = await handOff({ request: "Une" }).expect(202);
      await request(ctx.app).post(`/v1/sessions/${DEV_ID}/stop`).expect(204);
      const paused = await handOff({ request: "Deux" }).expect(202);
      file(DEV_ID, "turn-ended", { current: buildRun({ id: "run-2", phase: "turn-ended", request: DEV_AGENT_REQUEST }) });
      await request(ctx.app).put(`/v1/projects/${projectId}/agents/devAgent`).send({ isEnabled: false });
      const off = await handOff({ request: "Trois" }).expect(202);

      // Assert
      expect([atRest.body.isHeld, paused.body.isHeld, off.body.isHeld]).toEqual([false, true, true]);
    });

    it("releases the work of a dev agent « En pause » archived before its send: the to-do item reads not launched, the bug handed again", async () => {
      // Arrange
      const seloOpsId = seloOps();
      const seloRoot = slash(ctx.code.repo(BUG_MONITOR_ROOT));
      await open(seloOpsId).expect(200);
      ctx.seed.session(buildSessionFile({ sessionId: DEV_ID, root: seloRoot, current: buildRun({ phase: "turn-ended", request: DEV_AGENT_REQUEST }) }));
      await request(ctx.app).post(`/v1/sessions/${DEV_ID}/stop`).expect(204);
      const bug = buildBug();
      ctx.bugs.write(`${bug.id}.json`, bug);
      const { body: item } = await request(ctx.app).post(`/v1/projects/${seloOpsId}/todos`).send({ title: "Filtre" }).expect(201);
      const launched = await request(ctx.app).post(`/v1/projects/${seloOpsId}/todos/${String(item.id)}/launch`).expect(200);
      await handOff({ request: "Corrige", origin: { kind: "bug", key: bug.id } }, seloOpsId).expect(202);
      const watch = ctx.watch();
      await watch.tick();

      // Act
      await request(ctx.app).put(`/v1/sessions/${DEV_ID}/archive`).expect(204);
      await watch.tick();
      await watch.tick();
      await ctx.db.insert(appSettings).values({ key: "devAgents", value: { [seloOpsId]: { sessionId: NEXT_DEV_ID, predecessors: [] } } }).onConflictDoUpdate({ target: appSettings.key, set: { value: { [seloOpsId]: { sessionId: NEXT_DEV_ID, predecessors: [] } } } });
      const items = (await request(ctx.app).get(`/v1/projects/${seloOpsId}/todos`).expect(200)).body.items as { id: string; launchedOn: string | null }[];
      const again = await request(ctx.app).post(`/v1/projects/${seloOpsId}/todos/${String(item.id)}/launch`);
      const fix = await handOff({ request: "Corrige", origin: { kind: "bug", key: bug.id } }, seloOpsId);

      // Assert
      expect(launched.body.isHeld).toBe(true);
      expect((await queued())[DEV_ID]).toBeUndefined();
      expect(items.find((i) => i.id === item.id)?.launchedOn).toBeNull();
      expect(again.status).toBe(200);
      expect(fix.status).toBe(202);
    });

    describe("a bug's fix sent", () => {
      const NEXT_RUN = buildRun({ id: "run-2", phase: "turn-ended", request: DEV_AGENT_REQUEST });
      // The fix handed to Selo Ops' own dev agent and sent to it.
      const sendFix = async () => {
        const seloOpsId = seloOps();
        await recordDevAgent(seloOpsId);
        const seloRoot = slash(ctx.code.repo(BUG_MONITOR_ROOT));
        ctx.seed.session(buildSessionFile({ sessionId: DEV_ID, root: seloRoot, current: buildRun({ phase: "turn-ended", request: DEV_AGENT_REQUEST }) }));
        const bug = buildBug();
        ctx.bugs.write(`${bug.id}.json`, bug);
        await handOff({ request: "Corrige", origin: { kind: "bug", key: bug.id } }, seloOpsId).expect(202);
        await ctx.watch().tick();
        await vi.waitFor(async () => expect(await queued()).toEqual({}));
        ctx.seed.session(buildSessionFile({ sessionId: DEV_ID, root: seloRoot, current: NEXT_RUN }));
        return { seloOpsId, seloRoot, bug, again: () => handOff({ request: "Corrige", origin: { kind: "bug", key: bug.id } }, seloOpsId) };
      };

      it("refuses a second hand-off with 409 until 30 minutes passed", async () => {
        // Arrange
        const { again } = await sendFix();

        // Act
        const soon = await again();
        ctx.clock.set(new Date(ctx.clock.now().getTime() + 31 * 60_000).toISOString());
        const later = await again();

        // Assert
        expect([soon.status, soon.body.code]).toEqual([409, "already_queued"]);
        expect(later.status).toBe(202);
      });

      it("lifts the guard once its fix session starts, the bug reopened handed again", async () => {
        // Arrange
        const { seloRoot, seloOpsId, bug, again } = await sendFix();
        ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-5e1b", sessionId: CHILD_ID }));

        // Act
        await request(ctx.app).post(`/v1/projects/${seloOpsId}/sessions`).send({ folder: seloRoot, command: "/selo-flow:pilot Corrige", title: "Corrige", isAutoMode: true, parentSessionId: DEV_ID, bugId: bug.id }).expect(201);
        await request(ctx.app).patch(`/v1/bugs/${bug.id}`).send({ status: "open" }).expect(200);
        const res = await again();

        // Assert
        expect(res.status).toBe(202);
      });
    });

    it("starts each child the dev agent launches at once, 201, whatever runs", async () => {
      // Arrange
      await open().expect(200);

      // Act
      await launchChild(DEV_ID, CHILD_ID);
      await launchChild(DEV_ID, SUCCESSOR_ID);
      await launchChild(DEV_ID, ORCHESTRATOR_ID);

      // Assert: the dev agent's own launch, then its three children.
      expect(ctx.launches).toHaveLength(4);
    });

    // The task queue retired: no route under `/queue`, no `queued` in the sessions list, both tables dropped by the migration.
    it("leaves no task queue: no route, no queued sessions, no tables", async () => {
      // Act
      const route = await request(ctx.app).get(`/v1/projects/${projectId}/queue`);
      const body = (await request(ctx.app).get("/v1/sessions").expect(200)).body as Record<string, unknown>;
      const tables = await ctx.db.execute(sql`SELECT table_name FROM information_schema.tables WHERE table_name IN ('queue_tasks', 'queue_parallelism')`);

      // Assert
      expect(route.status).toBe(404);
      expect(body).not.toHaveProperty("queued");
      expect(tables.rows).toHaveLength(0);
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

    // `workbench` FR-34: « Relancer l'agent dev » sends the land events again, one per entry waiting.
    describe("POST /v1/projects/:id/landings/relaunch", () => {
      const relaunch = () => request(ctx.app).post(`/v1/projects/${projectId}/landings/relaunch`);
      const OTHER = { worktree: "size-guide", branch: "size-guide", sha: "e5f6a7b" };
      const other = () => ({ ...OTHER, path: `${root}/.claude/worktrees/size-guide` });

      it("queues again the land event already sent for each entry waiting, once however often it is clicked, and the tick adds none", async () => {
        // Arrange
        await arrange();
        entry();
        await ctx.watch().tick();
        await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
        await vi.waitFor(async () => expect(await queued()).toEqual({}));

        // Act
        const res = await relaunch().expect(200);
        const again = await relaunch().expect(200);
        await ctx.watch().tick();

        // Assert
        expect(res.body).toEqual({ count: 1, isResumed: false, isHeldByQuestion: false });
        expect(again.body).toEqual({ count: 0, isResumed: false, isHeldByQuestion: false });
        expect(await landsQueued()).toEqual([{ land: { worktree: WORKTREE, sha: "a1b2c3d", branch: WORKTREE, subject: "feat(home): tag filter", how: "ask" } }]);
      });

      it("records an entry the tick never sent as sent, so that the next tick queues no second event", async () => {
        // Arrange
        await arrange();
        entry();

        // Act
        await relaunch().expect(200);
        await ctx.watch().tick();

        // Assert
        expect(await landsQueued()).toHaveLength(1);
        const [row] = await ctx.db.select().from(appSettings).where(eq(appSettings.key, "devAgentLandsSent"));
        expect(row?.value).toEqual([`${projectId}:${WORKTREE}@a1b2c3d:ask`]);
      });

      it("sends the person's yes again for an entry they said yes to with « Merger », never a question again", async () => {
        // Arrange
        await arrange();
        entry();
        await request(ctx.app).post(`/v1/projects/${projectId}/landings/${WORKTREE}/land`).expect(204);
        await vi.waitFor(async () => expect(await landsQueued()).toHaveLength(1));
        await ctx.db.delete(appSettings).where(eq(appSettings.key, "orchestratorEvents"));

        // Act
        await relaunch().expect(200);

        // Assert
        expect(await landsQueued()).toEqual([{ land: { worktree: WORKTREE, sha: "a1b2c3d", branch: WORKTREE, subject: "feat(home): tag filter", how: "yes" } }]);
      });

      it("tells it to land at once in mode auto, and never for an entry whose landing session was launched", async () => {
        // Arrange
        await arrange();
        mode("auto");
        seedWorktree(OTHER.worktree);
        entry();
        entry(other());
        ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-6d2f", sessionId: "6d2f8a14-3b7c-4e95-a0d1-c8e4b2f7a936" }));
        await request(ctx.app).post(`/v1/projects/${projectId}/landings/${OTHER.worktree}/launch`).expect(201);
        file("6d2f8a14-3b7c-4e95-a0d1-c8e4b2f7a936", "job-done");

        // Act
        const res = await relaunch().expect(200);

        // Assert
        expect(res.body.count).toBe(1);
        expect(await landsQueued()).toEqual([{ land: { worktree: WORKTREE, sha: "a1b2c3d", branch: WORKTREE, subject: "feat(home): tag filter", how: "now" } }]);
      });

      it("resumes a dev agent the person stopped, as « Reprendre » does, then sends it the land event", async () => {
        // Arrange
        await arrange();
        entry();
        await request(ctx.app).post(`/v1/sessions/${DEV_ID}/stop`).expect(204);

        // Act
        const res = await relaunch().expect(200);

        // Assert
        expect(res.body).toEqual({ count: 1, isResumed: true, isHeldByQuestion: false });
        expect(ctx.resumes).toHaveLength(1);
        expect(ctx.resumes[0]!.prompt.startsWith(AGENT_RESUME_TITLE)).toBe(true);
        expect(await landsQueued()).toHaveLength(1);
      });

      it("sends the land events to a dev agent whose turn ended on a question, which the tick alone keeps them behind", async () => {
        // Arrange
        await arrange();
        file(DEV_ID, "awaiting-answer", { current: buildRun({ phase: "awaiting-answer", request: DEV_AGENT_REQUEST, question: "Je supprime les worktrees mergés ?" }) });
        entry();
        const watch = ctx.watch();
        await watch.tick();
        expect(ctx.resumes).toEqual([]);

        // Act
        const res = await relaunch().expect(200);
        await watch.tick();

        // Assert
        expect(res.body).toEqual({ count: 1, isResumed: false, isHeldByQuestion: false });
        await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
        expect(ctx.resumes[0]!.prompt).toContain(`Land: worktree ${WORKTREE}, branch ${WORKTREE}, commit a1b2c3d: ask the person first`);
      });

      it("keeps the events behind a question a dev agent at work asks after the relaunch", async () => {
        // Arrange
        await open().expect(200);
        const dev = file(DEV_ID, "working");
        seedWorktree();
        entry();
        await relaunch().expect(200);
        move(dev, "awaiting-answer", { current: buildRun({ phase: "awaiting-answer", request: DEV_AGENT_REQUEST, question: "Je supprime les worktrees mergés ?" }) });

        // Act
        await ctx.watch().tick();

        // Assert
        expect(ctx.resumes).toEqual([]);
        expect(await landsQueued()).toHaveLength(1);
      });

      it("keeps the events behind a later question once the person replied to the one the relaunch passed", async () => {
        // Arrange
        await arrange();
        const dev = file(DEV_ID, "awaiting-answer", { current: buildRun({ phase: "awaiting-answer", request: DEV_AGENT_REQUEST, question: "Je supprime les worktrees mergés ?" }) });
        entry();
        await relaunch().expect(200);

        // Act: the person's reply starts a new run, which ends on another question.
        move(dev, "working", { current: buildRun({ id: "run-2", phase: "working", request: "oui" }) });
        await ctx.watch().tick();
        move(dev, "awaiting-answer", { current: buildRun({ id: "run-2", phase: "awaiting-answer", request: "oui", question: "Et la branche ?" }) });
        await ctx.watch().tick();

        // Assert
        expect(ctx.resumes).toEqual([]);
        expect(await landsQueued()).toHaveLength(1);
      });

      it("holds the events while the dev agent waits on its question tool: no resume, sent once the person answered", async () => {
        // Arrange
        await arrange();
        const wait = buildPendingFile({ sessionId: DEV_ID, cwd: root });
        ctx.seed.pending(wait);
        entry();
        expect((await list()).find((s) => s.id === DEV_ID)?.replyBlock).toBe("waiting");

        // Act
        const res = await relaunch().expect(200);
        await ctx.watch().tick();
        const before = ctx.resumes.length;
        ctx.seed.pending({ ...wait, waiting: false });
        nextRun();
        await ctx.watch().tick();

        // Assert
        expect(res.body).toEqual({ count: 1, isResumed: false, isHeldByQuestion: true });
        expect(before).toBe(0);
        await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
        expect(ctx.resumes[0]!.prompt).toContain(`Land: worktree ${WORKTREE}`);
      });

      it("adds no land for an entry a queued train holds, its relaunch saying they wait already", async () => {
        // Arrange
        await arrange();
        entry();
        await ctx.db.insert(appSettings).values({ key: "orchestratorEvents", value: { [DEV_ID]: [{ train: { entries: [{ worktree: WORKTREE, sha: "a1b2c3d", branch: WORKTREE, subject: "feat(home): tag filter" }, { ...OTHER, subject: "feat(size): guide" }], how: "ask" } }] } });

        // Act
        const res = await relaunch().expect(200);

        // Assert
        expect(res.body).toEqual({ count: 0, isResumed: false, isHeldByQuestion: false });
        expect(await landsQueued()).toEqual([]);
      });

      it.each([
        ["no entry waiting", "nothing_waiting", async () => arrange()],
        ["the dev agent switched off", "agent_disabled", async () => {
          await arrange();
          entry();
          await request(ctx.app).put(`/v1/projects/${projectId}/agents/devAgent`).send({ isEnabled: false });
        }],
        ["no dev agent recorded", "no_dev_agent", async () => {
          seedWorktree();
          entry();
        }],
        ["a landing session of the project running", "landing_running", async () => {
          await arrange();
          seedWorktree(OTHER.worktree);
          entry();
          entry(other());
          ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-6d2f", sessionId: "6d2f8a14-3b7c-4e95-a0d1-c8e4b2f7a936" }));
          await request(ctx.app).post(`/v1/projects/${projectId}/landings/${OTHER.worktree}/launch`).expect(201);
        }],
      ])("answers 409 for %s, queuing nothing", async (_label, code, given) => {
        // Arrange
        await given();

        // Act
        const res = await relaunch();

        // Assert
        expect(res.status).toBe(409);
        expect(res.body.code).toBe(code);
        expect(await landsQueued()).toEqual([]);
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

      // `session` BR-47: the session that developed the work, found at the launch, is the landing's parent on the list.
      const developing = (extra: Partial<SessionFile> = {}) =>
        ctx.seed.session(buildSessionFile({ sessionId: FREE_ID, root: worktree(), repo: `${root}/.git`, current: buildRun({ phase: "job-done" }), ...extra }));
      const launchAsDevAgent = () =>
        request(ctx.app)
          .post(`/v1/projects/${projectId}/sessions`)
          .send({ folder: root, command: "Land the worktree tag-filter", title: "Land tag-filter", isAutoMode: true, landing: WORKTREE, parentSessionId: DEV_ID })
          .expect(201);

      it("shows a landing the dev agent launched under the session that developed the work, its events still going to the dev agent", async () => {
        // Arrange
        await arrange();
        entry();
        developing();
        ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-6d2f", sessionId: LANDING_ID }));
        await launchAsDevAgent();
        const landing = file(LANDING_ID, "working");
        const watch = ctx.watch();
        await watch.tick();

        // Act
        const during = await list();
        move(landing, "job-done");
        await watch.tick();

        // Assert
        expect(during.find((s) => s.id === LANDING_ID)?.parentId).toBe(FREE_ID);
        expect(await ctx.db.select({ developingSessionId: sessionLandings.developingSessionId }).from(sessionLandings)).toEqual([{ developingSessionId: FREE_ID }]);
        expect(await ctx.db.select({ parentId: sessionParents.parentId }).from(sessionParents).where(eq(sessionParents.sessionId, LANDING_ID))).toEqual([{ parentId: DEV_ID }]);
        // `session` BR-44: the developing session keeps its own state while its landing works.
        expect(during.find((s) => s.id === FREE_ID)?.state).toBe("job-done");
        const events = await queued();
        expect(events[DEV_ID]?.filter((e) => e.sessionId === LANDING_ID)).toEqual([expect.objectContaining({ sessionId: LANDING_ID, state: "job-done" })]);
        expect(events[FREE_ID]).toBeUndefined();
      });

      it("leaves a landing the dev agent launched under the dev agent when no session developed the work", async () => {
        // Arrange
        await arrange();
        entry();
        ctx.seed.session(buildSessionFile({ sessionId: FREE_ID, root: `${root}/.claude/worktrees/other`, current: buildRun({ phase: "job-done", commits: [{ sha: "e5f6a7b", subject: "feat: other" }] }) }));
        ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-6d2f", sessionId: LANDING_ID }));

        // Act
        await launchAsDevAgent();
        file(LANDING_ID, "working");
        const sessions = await list();

        // Assert
        expect(sessions.find((s) => s.id === LANDING_ID)?.parentId).toBe(DEV_ID);
        expect(await ctx.db.select({ developingSessionId: sessionLandings.developingSessionId }).from(sessionLandings)).toEqual([{ developingSessionId: null }]);
      });

      // `session` BR-40: the developing session, a named child of the dev agent, stays listed while its landing runs.
      it("archives a consulted developing session in « Job done » only once the landing shown under it is done", async () => {
        // Arrange
        await arrange();
        entry();
        await launchChild(DEV_ID, FREE_ID);
        const dev = file(FREE_ID, "working", { current: buildRun({ phase: "working", commits: [{ sha: "a1b2c3d4e5", subject: "feat(home): tag filter" }] }) });
        ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-6d2f", sessionId: LANDING_ID }));
        await launchAsDevAgent();
        const landing = file(LANDING_ID, "working");
        const watch = ctx.watch();
        await watch.tick();

        // Act
        move(dev, "job-done");
        await watch.tick();
        await request(ctx.app).put(`/v1/sessions/${FREE_ID}/consulted`).send({ runId: dev.current!.id }).expect(204);
        await watch.tick();
        const whileLanding = await ctx.db.select().from(sessionArchives);
        move(landing, "job-done");
        await watch.tick();

        // Assert
        expect((await list()).find((s) => s.id === LANDING_ID)?.parentId).toBe(FREE_ID);
        expect(whileLanding).toEqual([]);
        // sessions-live FR-121: the landing done is archived with it.
        expect((await ctx.db.select().from(sessionArchives)).map((a) => [a.sessionId, a.archivedWith]).sort()).toEqual([[FREE_ID, null], [LANDING_ID, FREE_ID]].sort());
      });

      it("shows a landing launched from the Dashboard Projet under the session that developed the work, its events waking no one", async () => {
        // Arrange
        seedWorktree();
        entry();
        // Found by its commit, from another folder; an orchestrator, so that only the landing's launcher could be sent its events.
        developing({ root, current: buildRun({ phase: "job-done", commits: [{ sha: "a1b2c3d4e5", subject: "feat(home): tag filter" }] }) });
        await ctx.db.insert(sessionOrchestrators).values({ sessionId: FREE_ID, request: "Ajoute un tag", launchedAt: ctx.clock.now() });
        ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-6d2f", sessionId: LANDING_ID }));
        await request(ctx.app).post(`/v1/projects/${projectId}/landings/${WORKTREE}/launch`).expect(201);
        const landing = file(LANDING_ID, "working");
        const watch = ctx.watch();
        await watch.tick();

        // Act
        const during = await list();
        move(landing, "job-done");
        await watch.tick();

        // Assert
        expect(during.find((s) => s.id === LANDING_ID)?.parentId).toBe(FREE_ID);
        expect(await queued()).toEqual({});
      });

      it("leaves a landing launched from the Dashboard Projet with no parent when no session developed the work", async () => {
        // Arrange
        seedWorktree();
        entry();
        ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-6d2f", sessionId: LANDING_ID }));

        // Act
        await request(ctx.app).post(`/v1/projects/${projectId}/landings/${WORKTREE}/launch`).expect(201);
        file(LANDING_ID, "working");
        const sessions = await list();

        // Assert
        expect(sessions.find((s) => s.id === LANDING_ID)?.parentId).toBeNull();
        expect(await ctx.db.select({ developingSessionId: sessionLandings.developingSessionId }).from(sessionLandings)).toEqual([{ developingSessionId: null }]);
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

        // `session` BR-49: one landing at a time per project, whoever launches it.
        it("refuses a landing while another landing session of the project runs, and takes it once that one is done", async () => {
          // Arrange
          const other = { worktree: "size-guide", path: `${root}/.claude/worktrees/size-guide`, branch: "size-guide", sha: "e5f6a7b" };
          seedWorktree();
          seedWorktree(other.worktree);
          entry();
          entry(other);
          ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-6d2f", sessionId: LANDING_ID }));
          await launchLanding().expect(201);

          // Act
          const refused = await launchLanding(other.worktree);
          const running = (await request(ctx.app).get(`/v1/projects/${projectId}/landings`).expect(200)).body as { isLandingRunning: boolean; runningLanding: unknown };
          file(LANDING_ID, "job-done");
          ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-7a1c", sessionId: FREE_ID }));
          const taken = await launchLanding(other.worktree);

          // Assert
          expect(refused.status).toBe(409);
          expect(refused.body.code).toBe("landing_running");
          expect(running.isLandingRunning).toBe(true);
          expect(running.runningLanding).toEqual({ sessionId: LANDING_ID, worktree: WORKTREE, worktrees: [WORKTREE] });
          expect(taken.status).toBe(201);
        });

        // `session` BR-49: two launches racing, from the person and the dev agent, never both start.
        it("refuses a second landing launched while the first one is still starting, and frees the project once a start fails", async () => {
          // Arrange
          const other = { worktree: "size-guide", path: `${root}/.claude/worktrees/size-guide`, branch: "size-guide", sha: "e5f6a7b" };
          seedWorktree();
          seedWorktree(other.worktree);
          entry();
          entry(other);
          let fail: (error: Error) => void = () => undefined;
          ctx.answerLaunch(() => new Promise<BackgroundJob>((_resolve, reject) => { fail = reject; }));
          const first = launchLanding().then((res) => res);
          await vi.waitFor(() => expect(ctx.launches).toHaveLength(1));

          // Act
          const refused = await launchLanding(other.worktree);
          const starting = (await request(ctx.app).get(`/v1/projects/${projectId}/landings`).expect(200)).body as { isLandingRunning: boolean };
          fail(new Error("spawn failed"));
          const failed = await first;
          ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-7a1c", sessionId: FREE_ID }));
          const taken = await launchLanding(other.worktree);

          // Assert
          expect(refused.status).toBe(409);
          expect(refused.body.code).toBe("landing_running");
          expect(starting.isLandingRunning).toBe(true);
          expect(failed.status).toBe(502);
          expect(taken.status).toBe(201);
          expect(ctx.launches).toHaveLength(2);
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

    // `session` BR-56, `workbench` FR-35, `dev-agent` BR-11: several « Prêt » entries landed by one session, one bump.
    describe("a release train", () => {
      const TRAIN_ID = "7e3a1c58-2d9b-4f60-8b14-a5c2e0d9f731";
      const OTHER = "size-guide";
      const THIRD = "dark-mode";
      const pathOf = (name: string) => `${root}/.claude/worktrees/${name}`;
      // Two entries, `size-guide` the older one, so that the train lands it first.
      const twoEntries = () => {
        seedWorktree();
        seedWorktree(OTHER);
        entry();
        entry({ worktree: OTHER, path: pathOf(OTHER), branch: OTHER, sha: "e5f6a7b", subject: "feat(home): size guide", readyAt: "2026-01-01T09:00:00.000Z" });
      };
      const launchTrain = (worktrees: string[]) => request(ctx.app).post(`/v1/projects/${projectId}/landings/train`).send({ worktrees });
      const runningOf = async () => ((await request(ctx.app).get(`/v1/projects/${projectId}/landings`).expect(200)).body as { runningLanding: unknown }).runningLanding;

      describe("POST /v1/projects/:id/landings/train", () => {
        it("starts one landing session for the entries, oldest first, recorded as the landing of each, with no developing parent", async () => {
          // Arrange
          twoEntries();
          ctx.seed.session(buildSessionFile({ sessionId: FREE_ID, root: worktree(), repo: `${root}/.git`, current: buildRun({ phase: "job-done" }) }));
          ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-7e3a", sessionId: TRAIN_ID }));

          // Act
          const res = await launchTrain([WORKTREE, OTHER]).expect(201);
          file(TRAIN_ID, "working");
          const sessions = await list();

          // Assert
          expect(res.body).toMatchObject({ sessionId: TRAIN_ID, folder: root });
          expect(ctx.launches).toHaveLength(1);
          expect(ctx.launches[0]!.isAutoMode).toBe(true);
          expect(ctx.launches[0]!.command).toBe(landingCommandOf([OTHER, WORKTREE]));
          expect(ctx.launches[0]!.name).toContain(`Land ${OTHER} +1`);
          const rows = await ctx.db.select({ worktree: sessionLandings.worktree, sessionId: sessionLandings.sessionId, developingSessionId: sessionLandings.developingSessionId }).from(sessionLandings);
          expect(rows.sort((a, b) => a.worktree.localeCompare(b.worktree))).toEqual([
            { worktree: OTHER, sessionId: TRAIN_ID, developingSessionId: null },
            { worktree: WORKTREE, sessionId: TRAIN_ID, developingSessionId: null },
          ]);
          expect(sessions.find((s) => s.id === TRAIN_ID)).toMatchObject({ isLanding: true, parentId: null });
          expect((await landings()).map((e) => (e as unknown as { isLaunched: boolean }).isLaunched)).toEqual([true, true]);
          expect(await runningOf()).toEqual({ sessionId: TRAIN_ID, worktree: OTHER, worktrees: [OTHER, WORKTREE] });
        });

        it.each([
          ["an entry not « Prêt »", "landing_not_ready", (e: typeof entry) => e({ worktree: OTHER, path: pathOf(OTHER), branch: OTHER, sha: "e5f6a7b", status: "failed" })],
          ["an orphan entry", "landing_orphan", (e: typeof entry) => e({ worktree: OTHER, path: `${root}/.claude/worktrees/gone`, branch: OTHER, sha: "e5f6a7b" })],
        ])("refuses the whole train for %s, naming its worktree, starting nothing", async (_label, code, given) => {
          // Arrange
          seedWorktree();
          gitRecord(OTHER);
          entry();
          given(entry);

          // Act
          const res = await launchTrain([WORKTREE, OTHER]);

          // Assert
          expect(res.status).toBe(409);
          expect(res.body.code).toBe(code);
          expect(res.body.detail).toContain(OTHER);
          expect(ctx.launches).toEqual([]);
          expect(await ctx.db.select().from(sessionLandings)).toEqual([]);
        });

        it("refuses a train holding an entry whose landing was launched, naming it", async () => {
          // Arrange
          twoEntries();
          ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-6d2f", sessionId: FREE_ID }));
          await request(ctx.app).post(`/v1/projects/${projectId}/landings/${OTHER}/launch`).expect(201);

          // Act
          const res = await launchTrain([WORKTREE, OTHER]);

          // Assert
          expect(res.status).toBe(409);
          expect(res.body.code).toBe("landing_launched");
          expect(res.body.detail).toContain(OTHER);
          expect(ctx.launches).toHaveLength(1);
        });

        it("lands again an entry still « Prêt » once its train ended", async () => {
          // Arrange
          twoEntries();
          ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-7e3a", sessionId: TRAIN_ID }));
          await launchTrain([WORKTREE, OTHER]).expect(201);
          file(TRAIN_ID, "working");
          const during = await landings();

          // Act
          file(TRAIN_ID, "job-done");
          const after = await landings();
          ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-6d2f", sessionId: FREE_ID }));
          const again = await request(ctx.app).post(`/v1/projects/${projectId}/landings/${WORKTREE}/launch`);

          // Assert
          expect(during.every((e) => (e as unknown as { isLaunched: boolean }).isLaunched)).toBe(true);
          expect(after.some((e) => (e as unknown as { isLaunched: boolean }).isLaunched)).toBe(false);
          expect(again.status).toBe(201);
        });

        it("answers 400 for fewer than two worktrees, 404 for one with no entry", async () => {
          // Arrange
          twoEntries();

          // Act
          const one = await launchTrain([WORKTREE]);
          const unknown = await launchTrain([WORKTREE, "nope"]);

          // Assert
          expect(one.status).toBe(400);
          expect(unknown.status).toBe(404);
          expect(ctx.launches).toEqual([]);
        });
      });

      describe("the dev agent's held landings (dev-agent BR-11)", () => {
        const CHILD_2 = "2f9c4b61-7a0e-4d38-95b2-e1c7a8d3f046";
        const landPrompts = () => ctx.resumes.map((r) => r.prompt).filter((p) => /Land: worktree|Release train of/.test(p));
        // A child of the dev agent at work in its own worktree, no entry yet.
        const childIn = async (sessionId: string, name: string, phase: ExportRun["phase"] = "working") => {
          seedWorktree(name);
          await launchChild(DEV_ID, sessionId);
          return file(sessionId, phase, { root: pathOf(name), repo: `${root}/.git` });
        };

        it("holds the land events while two children work, then sends one train of the « Prêt » entries once none works", async () => {
          // Arrange
          await arrange();
          const first = await childIn(CHILD_ID, OTHER);
          const second = await childIn(CHILD_2, THIRD);
          entry();
          const watch = ctx.watch();

          // Act
          await watch.tick();
          const held = landPrompts();
          entry({ worktree: OTHER, path: pathOf(OTHER), branch: OTHER, sha: "e5f6a7b", readyAt: "2026-01-01T09:00:00.000Z" });
          move(first, "job-done", { root: pathOf(OTHER), repo: `${root}/.git` });
          await watch.tick();
          const oneLeft = landPrompts();
          move(second, "awaiting-answer", { root: pathOf(THIRD), repo: `${root}/.git` });
          await watch.tick();
          // The dev agent's next run, so that the batch holding the train goes to it.
          await vi.waitFor(() => expect(ctx.resumes.length).toBeGreaterThan(0));
          nextRun();
          await watch.tick();

          // Assert
          expect(held).toEqual([]);
          expect(oneLeft).toEqual([]);
          await vi.waitFor(() => expect(ctx.resumes.some((r) => r.prompt.includes("Release train of"))).toBe(true));
          const prompt = ctx.resumes.find((r) => r.prompt.includes("Release train of"))!.prompt;
          expect(prompt).toContain(`worktrees ${OTHER}, ${WORKTREE}`);
          expect(prompt).toContain("ask the person first");
          expect(landPrompts().filter((p) => p.includes("Land: worktree"))).toEqual([]);
        });

        it("lands two parallel children's own entries as one train, the first entry held while the other child works", async () => {
          // Arrange
          await arrange();
          const first = await childIn(CHILD_ID, OTHER);
          const second = await childIn(CHILD_2, THIRD);
          const watch = ctx.watch();
          await watch.tick();

          // Act: the first child registers its entry and ends, the other one works on.
          entry({ worktree: OTHER, path: pathOf(OTHER), branch: OTHER, sha: "e5f6a7b", readyAt: "2026-01-01T09:00:00.000Z" });
          move(first, "job-done", { root: pathOf(OTHER), repo: `${root}/.git` });
          await watch.tick();
          const held = landPrompts();
          entry({ worktree: THIRD, path: pathOf(THIRD), branch: THIRD, sha: "c3d4e5f", readyAt: "2026-01-01T11:00:00.000Z" });
          move(second, "job-done", { root: pathOf(THIRD), repo: `${root}/.git` });
          await watch.tick();
          await vi.waitFor(() => expect(ctx.resumes.length).toBeGreaterThan(0));
          nextRun();
          await watch.tick();

          // Assert
          expect(held).toEqual([]);
          await vi.waitFor(() => expect(ctx.resumes.some((r) => r.prompt.includes("Release train of"))).toBe(true));
          expect(ctx.resumes.find((r) => r.prompt.includes("Release train of"))!.prompt).toContain(`worktrees ${OTHER}, ${THIRD}`);
          expect(landPrompts().filter((p) => p.includes("Land: worktree"))).toEqual([]);
        });

        it("sends the train 60 minutes after the first held entry while the children still work, then nothing again", async () => {
          // Arrange
          await arrange();
          mode("auto");
          await childIn(CHILD_ID, OTHER);
          await childIn(CHILD_2, THIRD);
          entry();
          const watch = ctx.watch();
          await watch.tick();

          // Act
          ctx.clock.set(new Date(ctx.clock.now().getTime() + 59 * 60_000).toISOString());
          await watch.tick();
          const before = ctx.resumes.length;
          ctx.clock.set(new Date(ctx.clock.now().getTime() + 2 * 60_000).toISOString());
          await watch.tick();

          // Assert: a single entry goes as BR-07 says.
          expect(before).toBe(0);
          await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
          expect(ctx.resumes[0]!.prompt).toContain(`Land: worktree ${WORKTREE}, branch ${WORKTREE}, commit a1b2c3d: SELO_MODE auto`);
        });

        it("sends each entry as today while a single child works", async () => {
          // Arrange
          await arrange();
          await childIn(CHILD_ID, OTHER);
          entry();

          // Act
          await ctx.watch().tick();

          // Assert
          await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
          expect(ctx.resumes[0]!.prompt).toContain(`Land: worktree ${WORKTREE}, branch ${WORKTREE}, commit a1b2c3d: ask the person first`);
        });
      });
    });
  });
});
