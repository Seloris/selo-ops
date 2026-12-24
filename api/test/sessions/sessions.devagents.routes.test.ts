import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { eq, inArray, sql } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { BackgroundJob } from "../../src/features/launches/launches.launcher.js";
import { DEV_AGENT_REQUEST, landingCommandOf } from "../../src/features/launches/launches.prompt.js";
import type { ExportRun, SessionFile } from "../../src/features/sessions/sessions.export.js";
import { API_URL_TITLE, EVENTS_TITLE } from "../../src/features/sessions/sessions.orchestrators.js";
import { sessionsListSchema, type SessionRow as Session } from "../../src/features/sessions/sessions.schema.js";
import { sessionArchives, sessionLandings, sessionNames, sessionNotes, sessionNextLaunches, sessionOrchestrators, sessionParents, sessionStops } from "../../src/features/sessions/sessions.table.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import { buildBug, buildProjectFile, buildRun, buildRunningStatusFile, buildSessionFile, rootKeyOf } from "../factories.js";
import { API_URL, BUG_MONITOR_ROOT, createTestContext, LAUNCHED_SESSION_ID } from "../setup.js";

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
  // Its turn ended with something to say, which wakes the dev agent (`session` BR-41).
  const report = (seeded: SessionFile) => move({ ...seeded, current: { ...seeded.current!, recap: { text: "Tag ajouté" } } }, "turn-ended");
  const list = async (): Promise<Session[]> => sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body).sessions;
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
      expect(launched!.command).toContain("[--mockup] [--fastlane|--blueprint] [--single-commit] [--no-browser] --worktree --questions none");
      expect(launched!.command).toContain("landing question");
      expect(launched!.command).not.toContain("Handed over from your predecessor");
      expect(launched!.command).toMatch(/Nothing is asked yet: read nothing, call no tool, answer in one line that you are ready\.$/);
      expect(launched!.command).toContain("Land only on the person's explicit request");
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
      expect([first!.body, second!.body, third.body]).toEqual([{ sessionId: DEV_ID }, { sessionId: DEV_ID }, { sessionId: DEV_ID }]);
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
    it("flags the dev agent, an orchestrator named « dev », resumable while its process ended", async () => {
      // Arrange
      await start("turn-ended", { status: "ended" });

      // Act
      const sessions = await list();

      // Assert
      expect(sessions.find((s) => s.id === DEV_ID)).toMatchObject({ isDevAgent: true, isOrchestrator: true, name: DEV_NAME, canReply: true });
      expect(sessions.find((s) => s.id === CHILD_ID)).toMatchObject({ isDevAgent: false, parentId: DEV_ID });
    });

    // `dev-agent` BR-13: its `claude --bg` process ends between turns; a resume runs live, then ends again.
    it("keeps the dev agent open with its run's state while the export says its process ended, closed only once archived", async () => {
      // Arrange
      const ended: Partial<SessionFile> = { status: "ended", close: { ok: true, blockers: [] } };
      const { dev, child } = await start("turn-ended", ended);
      move(child, "job-done");
      const idle = (await list()).find((s) => s.id === DEV_ID);
      const resumed = move(dev, "working", { status: "live" });
      const resuming = (await list()).find((s) => s.id === DEV_ID);
      move(resumed, "turn-ended", ended);

      // Act
      const endedAgain = (await list()).find((s) => s.id === DEV_ID);
      await request(ctx.app).put(`/v1/sessions/${DEV_ID}/archive`).expect(204);
      const archived = (await list()).find((s) => s.id === DEV_ID);

      // Assert
      expect(idle).toMatchObject({ isClosed: false, isArchived: false, state: "turn-ended", canStop: false, canReply: true });
      expect(resuming).toMatchObject({ isClosed: false, state: "working" });
      expect(endedAgain).toMatchObject({ isClosed: false, state: "turn-ended" });
      expect(archived).toMatchObject({ isClosed: true, isArchived: true });
    });

    // The export turns a working run into « stopped » when its process ends mid-turn: the agent's own interruption.
    it("keeps the dev agent open and « Arrêtée » when its process ended mid-turn", async () => {
      // Arrange
      const { child } = await start("stopped", { status: "ended", close: { ok: false, blockers: ["not-done"] } });
      move(child, "job-done");

      // Act
      const sessions = await list();

      // Assert
      expect(sessions.find((s) => s.id === DEV_ID)).toMatchObject({ isClosed: false, state: "stopped", isStopped: false });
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
      report(child);

      // Act
      await watch.tick();

      // Assert
      await vi.waitFor(() => expect(ctx.resumes.map((r) => r.sessionId)).toEqual([NEXT_DEV_ID]));
      expect(ctx.resumes[0]!.prompt).toContain(CHILD_ID);
      expect((await request(ctx.app).get("/v1/notify").expect(200)).body).toMatchObject({ notify: [NEXT_DEV_ID] });
    });

    it.each([[null], ["à relire"]])("gives the successor the predecessor's note, %j here (`session` BR-21)", async (text) => {
      // Arrange
      const { watch } = await start("working");
      if (text !== null) await ctx.db.insert(sessionNotes).values({ sessionId: DEV_ID, text, updatedAt: ctx.clock.now() });
      clear();

      // Act
      await watch.tick();

      // Assert
      expect((await ctx.db.select().from(sessionNotes)).map((n) => [n.sessionId, n.text])).toEqual(text === null ? [] : [[SUCCESSOR_ID, text]]);
    });

    it("records the successor as the dev agent, an orchestrator with its name, children, events not sent yet and API address given", async () => {
      // Arrange
      const { watch, child, dev } = await start("working");
      report(child);
      await watch.tick();
      clear();
      move(dev, "turn-ended", { status: "ended" });

      // Act
      await watch.tick();

      // Assert
      expect(await recorded()).toEqual({ [projectId]: { sessionId: SUCCESSOR_ID, predecessors: [DEV_ID] } });
      // `session` BR-60: the address its predecessor was given, so that no wake of its own follows.
      expect((await ctx.db.select().from(appSettings).where(eq(appSettings.key, "devAgentApiUrls")))[0]?.value).toEqual({ [SUCCESSOR_ID]: API_URL });
      expect(await ctx.db.select().from(sessionNames)).toEqual([{ sessionId: SUCCESSOR_ID, name: DEV_NAME, updatedAt: ctx.clock.now() }]);
      expect((await ctx.db.select().from(sessionParents)).map((p) => [p.sessionId, p.parentId])).toEqual([[CHILD_ID, SUCCESSOR_ID]]);
      expect((await ctx.db.select().from(sessionOrchestrators)).map((o) => o.sessionId)).toContain(SUCCESSOR_ID);
      await vi.waitFor(() => expect(ctx.resumes.map((r) => r.sessionId)).toEqual([SUCCESSOR_ID]));
      expect(ctx.resumes[0]!.prompt.startsWith(EVENTS_TITLE)).toBe(true);
      expect(ctx.resumes[0]!.prompt).toContain(CHILD_ID);
    });

    // `session` BR-28: the successor's job ended at once, no run ever shown.
    it("takes a reply again 2 minutes after one to the successor before its first run that never showed", async () => {
      // Arrange
      const successor = "6d2f8a14-9c3e-4b75-a1d0-e8f4b2c79a36";
      const { watch, dev } = await start("working");
      clear(successor);
      move(dev, "turn-ended", { status: "ended" });
      await watch.tick();
      const send = () => request(ctx.app).post(`/v1/sessions/${successor}/reply`).send({ prompt: "Continue", runId: "no-run-yet" });
      await send().expect(204);
      const second = await send();
      ctx.clock.set(new Date(ctx.clock.now().getTime() + 2 * 60_000).toISOString());

      // Act
      const res = await send();

      // Assert
      expect((second.body as { code: string }).code).toBe("reply_in_progress");
      expect(res.status).toBe(204);
    });
  });

  describe("its events", () => {
    it("keeps them while it is closed and sends them closed, the prompt ending with the restatement of its rules", async () => {
      // Arrange
      const { watch, child } = await start("working");
      ctx.seed.session(buildSessionFile({ sessionId: DEV_ID, root, current: buildRun({ phase: "turn-ended", request: DEV_AGENT_REQUEST }), status: "ended" }));
      report(child);

      // Act
      await watch.tick();

      // Assert
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
      const [resumed] = ctx.resumes;
      expect(resumed!.sessionId).toBe(DEV_ID);
      expect(resumed!.prompt.startsWith(EVENTS_TITLE)).toBe(true);
      expect(resumed!.prompt).toContain(CHILD_ID);
      expect(resumed!.prompt).toMatch(/Reminder: you are this project's dev agent[\s\S]*landing question[\s\S]*never do project work yourself[^\n]*\n\nAnswer the person in French\.$/);
      await vi.waitFor(async () => expect(await queued()).toEqual({}));
    });

    // `session` BR-41: Selo Ops shows the person what waits on them; repeating it woke the dev agent for nothing.
    it.each(["awaiting-answer", "awaiting-commit"] as const)("keeps a child's %s without waking the dev agent, sent with the next event that wakes it", async (phase) => {
      // Arrange
      const { watch, child } = await start("turn-ended");
      await launchChild(DEV_ID, ORCHESTRATOR_ID);
      const other = file(ORCHESTRATOR_ID, "working");
      await watch.tick();
      move(child, phase);

      // Act
      await watch.tick();
      await watch.tick();
      const kept = await queued();
      const wakes = ctx.resumes.length;
      report(other);
      await watch.tick();

      // Assert
      expect(wakes).toBe(0);
      expect(kept[DEV_ID]).toEqual([expect.objectContaining({ sessionId: CHILD_ID, state: phase })]);
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
      expect(ctx.resumes[0]!.prompt).toContain(`1. Child ${CHILD_ID} · state ${phase}`);
      expect(ctx.resumes[0]!.prompt).toContain(`2. Child ${ORCHESTRATOR_ID} · state turn-ended`);
      await vi.waitFor(async () => expect(await queued()).toEqual({}));
    });

    it("forgets a child's wait once that child moved on, the dev agent never told of it", async () => {
      // Arrange
      const { watch, child } = await start("turn-ended");
      const waiting = move(child, "awaiting-answer");
      await watch.tick();
      const kept = await queued();
      move(waiting, "working");

      // Act
      await watch.tick();

      // Assert
      expect(kept[DEV_ID]).toHaveLength(1);
      expect(await queued()).toEqual({});
      expect(ctx.resumes).toEqual([]);
    });

    it("survives a queue stored before the landing events, its events sent", async () => {
      // Arrange
      const { watch } = await start("turn-ended");
      await ctx.db.insert(appSettings).values({ key: "orchestratorEvents", value: { [DEV_ID]: [{ sessionId: CHILD_ID, state: "turn-ended", request: "Ajoute un tag", question: null, recap: "Tag ajouté" }] } });

      // Act
      await watch.tick();

      // Assert
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
      expect(ctx.resumes[0]!.prompt).toContain(CHILD_ID);
    });

    // `session` BR-60: Selo Ops moved port since the agent's launch (the Kookiz dev agent kept calling port 3000).
    describe("Selo Ops' API address", () => {
      const urls = async () => {
        const [row] = await ctx.db.select().from(appSettings).where(eq(appSettings.key, "devAgentApiUrls"));
        return (row?.value ?? {}) as Record<string, string>;
      };
      // The dev agent alone, no child at work holding it « En cours » (`session` BR-44), the watch past its baseline.
      const alone = async (phase: ExportRun["phase"], extra: Partial<SessionFile> = {}) => {
        await open().expect(200);
        file(DEV_ID, phase, extra);
        const watch = ctx.watch();
        await watch.tick();
        return watch;
      };

      it("records the address its launch gave, and wakes no dev agent given the current one", async () => {
        // Arrange
        const watch = await alone("turn-ended");

        // Act
        await watch.tick();
        await watch.tick();

        // Assert
        expect(await urls()).toEqual({ [DEV_ID]: API_URL });
        expect(ctx.resumes).toEqual([]);
      });

      it("wakes once, closed too, a dev agent with no event pending given another address or none, with the current one, then records it", async () => {
        // Arrange
        const watch = await alone("working");
        await ctx.db.update(appSettings).set({ value: { [DEV_ID]: "http://127.0.0.1:3999" } }).where(eq(appSettings.key, "devAgentApiUrls"));
        ctx.seed.session(buildSessionFile({ sessionId: DEV_ID, root, current: buildRun({ phase: "turn-ended", request: DEV_AGENT_REQUEST }), status: "ended" }));

        // Act
        await watch.tick();
        await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
        await vi.waitFor(async () => expect(await urls()).toEqual({ [DEV_ID]: API_URL }));
        await watch.tick();

        // Assert
        expect(ctx.resumes).toHaveLength(1);
        expect(ctx.resumes[0]!.sessionId).toBe(DEV_ID);
        expect(ctx.resumes[0]!.prompt.startsWith(`${API_URL_TITLE}\n\n`)).toBe(true);
        expect(ctx.resumes[0]!.prompt).toContain(`Selo Ops' API is now at ${API_URL}`);
      });

      it("sends the address with the events pending, never a wake of its own, and records it", async () => {
        // Arrange
        const { watch, child } = await start("turn-ended");
        await ctx.db.delete(appSettings).where(eq(appSettings.key, "devAgentApiUrls"));
        report(child);

        // Act
        await watch.tick();
        await vi.waitFor(async () => expect(await urls()).toEqual({ [DEV_ID]: API_URL }));
        await watch.tick();

        // Assert
        expect(ctx.resumes).toHaveLength(1);
        expect(ctx.resumes[0]!.prompt.startsWith(EVENTS_TITLE)).toBe(true);
        expect(ctx.resumes[0]!.prompt).toContain(`Selo Ops' API is now at ${API_URL}`);
      });

      it("gives the address to a dev agent whose only event kept is a child's wait, which wakes it not", async () => {
        // Arrange
        const { watch, child } = await start("turn-ended");
        await ctx.db.delete(appSettings).where(eq(appSettings.key, "devAgentApiUrls"));
        move(child, "awaiting-answer");

        // Act
        await watch.tick();

        // Assert
        await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
        expect(ctx.resumes[0]!.prompt.startsWith(`${API_URL_TITLE}\n\n`)).toBe(true);
        expect((await queued())[DEV_ID]).toHaveLength(1);
      });

      it("sends nothing to a dev agent switched off, and tries a failed wake again a minute later", async () => {
        // Arrange
        const watch = await alone("turn-ended");
        await ctx.db.delete(appSettings).where(eq(appSettings.key, "devAgentApiUrls"));
        // Its switch alone, so that no stop of the person's holds its run (`session` BR-42).
        await ctx.db.insert(appSettings).values({ key: "disabledAgents", value: { [projectId]: ["devAgent"] } });
        await watch.tick();
        expect(ctx.resumes).toEqual([]);
        await ctx.db.delete(appSettings).where(eq(appSettings.key, "disabledAgents"));
        ctx.answerResume(() => Promise.reject(new Error("resume failed")));
        const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);

        // Act
        await watch.tick();
        await vi.waitFor(() => expect(logged).toHaveBeenCalled());
        await watch.tick();
        const beforeRetry = ctx.resumes.length;
        ctx.answerResume((input) => Promise.resolve<BackgroundJob>({ id: "bg-5678", sessionId: input.sessionId }));
        ctx.clock.set("2026-01-01T00:01:00.000Z");
        await watch.tick();

        // Assert
        expect(beforeRetry).toBe(1);
        await vi.waitFor(() => expect(ctx.resumes).toHaveLength(2));
        await vi.waitFor(async () => expect(await urls()).toEqual({ [DEV_ID]: API_URL }));
      });
    });

    it("keeps a plain orchestrator's events while it is closed, as a dev agent's, and sends them through its resume", async () => {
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
      await vi.waitFor(() => expect(ctx.resumes.map((r) => r.sessionId)).toEqual([ORCHESTRATOR_ID]));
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
      expect(typed.body).toEqual({ devAgentId: DEV_ID });
      expect(idea.status).toBe(202);
      expect(await queued()).toEqual({ [DEV_ID]: [{ work: { request: "Filtre: Ajoute un filtre", bugId: null } }, { work: { request: "Une idée", bugId: null } }] });
      expect(ctx.launches).toEqual([]);
    });

    it("keeps the launch choices the person made with the work (`dev-agent` BR-12), refusing an unknown lane with 400", async () => {
      // Arrange
      await recordDevAgent();

      // Act
      const chosen = await handOff({ request: "Exporte", launch: { lane: "fastlane", mockup: true, model: null, singleCommit: true, noBrowser: true, checkout: true, grill: true } });
      const bad = await handOff({ request: "Exporte", launch: { lane: "orchestrate" } });

      // Assert
      expect(chosen.status).toBe(202);
      expect(bad.status).toBe(400);
      expect(await queued()).toEqual({ [DEV_ID]: [{ work: { request: "Exporte", bugId: null, launch: { lane: "fastlane", mockup: true, model: null, singleCommit: true, noBrowser: true, checkout: true, grill: true } } }] });
    });

    // `sessions-live` FR-183, FR-89: an « Action suivante » handed from its session's run, in that session's folder.
    it("keeps the folder with the work and records the source's « Action suivante » as launched in a new session", async () => {
      // Arrange
      await recordDevAgent();
      const source = { sessionId: CHILD_ID, runId: "run-1" };

      // Act
      const handed = await handOff({ request: "/selo-flow:review", source, folder: "C:/repo/.claude/worktrees/w" });
      const bad = await handOff({ request: "x", source: { sessionId: CHILD_ID } });

      // Assert
      expect(handed.status).toBe(202);
      expect(bad.status).toBe(400);
      expect(await queued()).toEqual({ [DEV_ID]: [{ work: { request: "/selo-flow:review", bugId: null, folder: "C:/repo/.claude/worktrees/w" } }] });
      expect(await ctx.db.select().from(sessionNextLaunches)).toEqual([{ ...source, command: "/selo-flow:review", place: "new", launchedAt: ctx.clock.now() }]);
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
      expect((await queued())[DEV_ID]).toEqual([{ work: { request: "Corrige", bugId: open.id } }]);
      expect(notOpen.body.code).toBe("bug_not_open");
      expect(elsewhere.status).toBe(422);
    });

    describe("handed on from another project's dev agent (`dev-agent` BR-14)", () => {
      it("starts the target's dev agent when it has none, the work queued with its origin project", async () => {
        // Arrange
        const seloOpsId = seloOps();

        // Act
        const handed = await handOff({ request: "Corrige le hook", ticketId: 7, originProjectId: seloOpsId });

        // Assert
        expect(handed.status).toBe(202);
        expect(handed.body).toEqual({ devAgentId: DEV_ID });
        expect(ctx.launches).toHaveLength(1);
        expect(ctx.launches[0]).toMatchObject({ cwd: root });
        expect(await recorded()).toEqual({ [projectId]: { sessionId: DEV_ID, predecessors: [] } });
        expect(await queued()).toEqual({ [DEV_ID]: [{ work: { request: "Corrige le hook", bugId: null, ticketId: 7, originProjectId: seloOpsId } }] });
      });

      it("refuses a target whose dev agent is switched off (409 agent_disabled), its own project (422), and an unknown origin (404)", async () => {
        // Arrange
        const seloOpsId = seloOps();
        await ctx.db.insert(appSettings).values({ key: "disabledAgents", value: { [projectId]: ["devAgent"] } });

        // Act
        const off = await handOff({ request: "x", originProjectId: seloOpsId });
        const self = await handOff({ request: "x", originProjectId: seloOpsId }, seloOpsId);
        const unknown = await handOff({ request: "x", originProjectId: "nope" });

        // Assert
        expect([off.status, off.body.code]).toEqual([409, "agent_disabled"]);
        expect([self.status, self.body.code]).toEqual([422, "handoff_same_project"]);
        expect(unknown.status).toBe(404);
        expect(ctx.launches).toEqual([]);
      });

      it("takes a bug's fix in the project its defect lies in, refused in Selo Ops' own, and its launch there marks it « lancé »", async () => {
        // Arrange
        const seloOpsId = seloOps();
        const bug = buildBug({ fixProjectId: projectId });
        ctx.bugs.write(`${bug.id}.json`, bug);

        // Act
        const inSeloOps = await handOff({ request: "Corrige", origin: { kind: "bug", key: bug.id } }, seloOpsId);
        const handed = await handOff({ request: "Corrige", origin: { kind: "bug", key: bug.id }, originProjectId: seloOpsId });
        ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-5e1b", sessionId: CHILD_ID }));
        const launched = await request(ctx.app).post(`/v1/projects/${projectId}/sessions`).send({ folder: root, command: "/selo-flow:pilot Corrige", title: "Corrige", isAutoMode: true, parentSessionId: DEV_ID, bugId: bug.id });

        // Assert
        expect([inSeloOps.status, inSeloOps.body.code]).toEqual([422, "bug_fix_elsewhere"]);
        expect(handed.status).toBe(202);
        expect((await queued())[DEV_ID]).toEqual([{ work: { request: "Corrige", bugId: bug.id, originProjectId: seloOpsId } }]);
        expect(launched.status).toBe(201);
        expect((ctx.bugs.read(`${bug.id}.json`) as { status: string }).status).toBe("launched");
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

  // `dev-agent` BR-15: a dev agent past 300k of context and idle for 30 minutes hands over to a successor, as its reset does.
  const transcriptOf = (tokens: number, exchange: unknown[] = []) =>
    ctx.seed.transcript("C--code-ledger-api", DEV_ID, [...exchange, { type: "assistant", message: { model: "claude-sonnet-4-5", role: "assistant", content: [], usage: { input_tokens: 1, cache_read_input_tokens: tokens - 1, cache_creation_input_tokens: 0, output_tokens: 10 } } }]);
  const said = (text: string) => ({ type: "user", message: { role: "user", content: text } });
  const answered = (id: string, text: string) => ({ type: "assistant", message: { id, model: "claude-sonnet-4-5", role: "assistant", content: [{ type: "text", text }] } });
  const archived = async () => (await ctx.db.select().from(sessionArchives)).map((a) => a.sessionId);
  const heldReplies = async () => (await ctx.db.select().from(appSettings).where(eq(appSettings.key, "queuedReplies")))[0]?.value;
  const arrange = async (tokens: number, phase: ExportRun["phase"] = "turn-ended", { exchange = [] as unknown[], idleMinutes = 31 } = {}) => {
    await open().expect(200);
    await launchChild(DEV_ID);
    file(DEV_ID, phase, { transcriptPath: transcriptOf(tokens, exchange) });
    ctx.clock.set(new Date(ctx.clock.now().getTime() + idleMinutes * 60_000).toISOString());
    file(CHILD_ID, "working", { writtenAt: ctx.clock.now().toISOString() });
    ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-3a7c", sessionId: NEXT_DEV_ID }));
    return ctx.watch();
  };

  describe("its rotation", () => {
    it("starts its successor, archives it, and hands the successor its open children", async () => {
      // Arrange
      const watch = await arrange(310_000);

      // Act
      await watch.tick();

      // Assert
      await vi.waitFor(async () => expect((await recorded())[projectId]?.sessionId).toBe(NEXT_DEV_ID));
      await vi.waitFor(async () => expect((await ctx.db.select().from(sessionArchives)).map((a) => a.sessionId)).toContain(DEV_ID));
      const first = ctx.launches.at(-1)!.command;
      expect(first).toContain(`7. Handed over from your predecessor ${DEV_ID}: `);
      expect(first).toContain(`   Open child ${CHILD_ID} · state working · Ajoute un tag`);
      expect(first).toMatch(/Nothing is asked yet: read nothing, call no tool, answer in one line that you took over\.$/);
      expect(await queued()).toEqual({});
      expect(await ctx.db.select({ parentId: sessionParents.parentId }).from(sessionParents).where(eq(sessionParents.sessionId, CHILD_ID))).toEqual([{ parentId: NEXT_DEV_ID }]);
    });

    it("rotates over a child's wait kept, which goes to its successor", async () => {
      // Arrange
      const watch = await arrange(310_000);
      const child = file(CHILD_ID, "awaiting-answer");
      const wait = { sessionId: CHILD_ID, state: "awaiting-answer", request: "Ajoute un tag", question: null, recap: null, runId: (await list()).find((s) => s.id === child.sessionId)!.runId };
      await ctx.db.insert(appSettings).values({ key: "orchestratorEvents", value: { [DEV_ID]: [wait] } });

      // Act
      await watch.tick();

      // Assert
      await vi.waitFor(async () => expect(await queued()).toEqual({ [NEXT_DEV_ID]: [wait] }));
      expect((await recorded())[projectId]?.sessionId).toBe(NEXT_DEV_ID);
      expect(ctx.resumes).toEqual([]);
    });

    it("hands nothing over from a predecessor with no open child nor chained work", async () => {
      // Arrange
      const watch = await arrange(310_000);
      await request(ctx.app).put(`/v1/sessions/${CHILD_ID}/archive`).expect(204);

      // Act
      await watch.tick();

      // Assert
      await vi.waitFor(async () => expect((await recorded())[projectId]?.sessionId).toBe(NEXT_DEV_ID));
      expect(ctx.launches.at(-1)!.command).not.toContain("Handed over from your predecessor");
    });

    it("leaves an idle dev agent past 300k with queued messages as it is on that tick, so that they go to it first", async () => {
      // Arrange
      const watch = await arrange(310_000);
      await ctx.db.insert(appSettings).values({ key: "queuedReplies", value: { [DEV_ID]: [{ id: "0b9d6f2e-3c1a-4e57-8a0f-6d2b9c4e1a73", prompt: "Et le filtre ?", attachments: [], queuedAt: ctx.clock.now().toISOString() }] } });

      // Act
      await watch.tick();

      // Assert
      expect((await recorded())[projectId]?.sessionId).toBe(DEV_ID);
      expect(await ctx.db.select().from(sessionArchives)).toEqual([]);
    });

    it("leaves a dev agent past 300k whose turn the person cut as it is (`session` BR-102)", async () => {
      // Arrange
      const watch = await arrange(310_000);
      const { runId } = (await list()).find((s) => s.id === DEV_ID)!;
      await ctx.db.insert(sessionStops).values({ sessionId: DEV_ID, runId, stoppedAt: ctx.clock.now(), isBeforeReply: false, reason: "turn" });
      const launched = ctx.launches.length;

      // Act
      await watch.tick();
      await watch.tick();
      await new Promise((resolve) => setTimeout(resolve, 50));

      // Assert
      expect(ctx.launches).toHaveLength(launched);
      expect((await recorded())[projectId]?.sessionId).toBe(DEV_ID);
    });

    it("hands the successor the works its predecessor chained, held by Selo Ops for it", async () => {
      // Arrange
      const watch = await arrange(310_000);
      await ctx.db.insert(appSettings).values({ key: "orchestratorChains", value: { [DEV_ID]: [{ afterSessionId: CHILD_ID, work: "Ajoute le filtre" }] } });

      // Act
      await watch.tick();

      // Assert
      await vi.waitFor(async () => {
        const [chains] = await ctx.db.select().from(appSettings).where(eq(appSettings.key, "orchestratorChains"));
        expect(chains?.value).toEqual({ [NEXT_DEV_ID]: [{ afterSessionId: CHILD_ID, work: "Ajoute le filtre" }] });
      });
      expect(ctx.launches.at(-1)!.command).toContain(`   Chained after ${CHILD_ID} (Selo Ops sends it with that child's end): Ajoute le filtre`);
      expect(await queued()).toEqual({});
    });

    it("holds a reply the person sends the old one while its successor starts, and gives it to the successor", async () => {
      // Arrange
      const watch = await arrange(310_000);
      let started: (job: BackgroundJob) => void = () => undefined;
      ctx.answerLaunch(() => new Promise<BackgroundJob>((resolve) => (started = resolve)));
      const runId = (await list()).find((s) => s.id === DEV_ID)!.runId;

      // Act
      await watch.tick();
      await vi.waitFor(() => expect(ctx.launches).toHaveLength(3));
      await request(ctx.app).post(`/v1/sessions/${DEV_ID}/reply`).send({ prompt: "Et le filtre ?", runId }).expect(204);
      started({ id: "bg-3a7c", sessionId: NEXT_DEV_ID });
      await vi.waitFor(async () => expect((await ctx.db.select().from(sessionArchives)).map((a) => a.sessionId)).toContain(DEV_ID));
      await watch.tick();

      // Assert
      expect(ctx.resumes).toEqual([]);
      const [held] = await ctx.db.select().from(appSettings).where(eq(appSettings.key, "queuedReplies"));
      expect(held?.value).toEqual({ [NEXT_DEV_ID]: [expect.objectContaining({ prompt: "Et le filtre ?" })] });
    });

    it.each<[string, ExportRun["phase"]]>([
      ["waiting on the person", "awaiting-answer"],
      ["at work", "working"],
    ])("leaves a dev agent past 300k %s as it is", async (_, phase) => {
      // Arrange
      const watch = await arrange(310_000, phase);

      // Act
      await watch.tick();

      // Assert
      expect((await recorded())[projectId]?.sessionId).toBe(DEV_ID);
      expect(ctx.launches).toHaveLength(2);
    });

    it("leaves a dev agent past 300k as it is while an event is on its way to it", async () => {
      // Arrange
      const watch = await arrange(310_000);
      let sent: () => void = () => undefined;
      ctx.answerResume(() => new Promise<BackgroundJob>((resolve) => (sent = () => resolve({ id: "bg-9d2e", sessionId: DEV_ID }))));
      await ctx.db.insert(appSettings).values({ key: "orchestratorEvents", value: { [DEV_ID]: [{ work: { request: "Ajoute le filtre", bugId: null } }] } });

      // Act
      await watch.tick();
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
      await watch.tick();
      sent();

      // Assert
      expect((await recorded())[projectId]?.sessionId).toBe(DEV_ID);
      expect(ctx.launches).toHaveLength(2);
    });

    it("leaves a dev agent past 300k switched off as it is", async () => {
      // Arrange
      const watch = await arrange(310_000);
      await request(ctx.app).put(`/v1/projects/${projectId}/agents/devAgent`).send({ isEnabled: false }).expect(204);

      // Act
      await watch.tick();

      // Assert
      expect((await recorded())[projectId]?.sessionId).toBe(DEV_ID);
      expect(ctx.launches).toHaveLength(2);
    });

    it("tries a failed rotation again a minute later, never on every tick", async () => {
      // Arrange
      const watch = await arrange(310_000);
      ctx.answerLaunch(() => Promise.reject(new Error("claude not found")));

      // Act
      await watch.tick();
      await vi.waitFor(() => expect(ctx.launches).toHaveLength(3));
      await new Promise((resolve) => setTimeout(resolve, 20));
      await watch.tick();
      const beforeMinute = ctx.launches.length;
      ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-3a7c", sessionId: NEXT_DEV_ID }));
      ctx.clock.set(new Date(ctx.clock.now().getTime() + 61_000).toISOString());
      await watch.tick();

      // Assert
      expect(beforeMinute).toBe(3);
      await vi.waitFor(async () => expect((await recorded())[projectId]?.sessionId).toBe(NEXT_DEV_ID));
    });

    it("leaves a dev agent under 300k of context as it is", async () => {
      // Arrange
      const watch = await arrange(290_000);

      // Act
      await watch.tick();

      // Assert
      expect((await recorded())[projectId]?.sessionId).toBe(DEV_ID);
      expect(ctx.launches).toHaveLength(2);
    });
  });

  // `dev-agent` BR-15: no request of the person is lost between a dev agent and its successor.
  describe("the person's request across its replacement", () => {
    it("leaves a dev agent past 300k whose turn just ended as it is, the person still answering it", async () => {
      // Arrange
      const watch = await arrange(310_000, "turn-ended", { idleMinutes: 29 });

      // Act
      await watch.tick();
      await new Promise((resolve) => setTimeout(resolve, 50));

      // Assert
      expect((await recorded())[projectId]?.sessionId).toBe(DEV_ID);
      expect(ctx.launches).toHaveLength(2);
    });

    it("gives the successor the end of the person's exchange, a promise made to them included", async () => {
      // Arrange
      const watch = await arrange(310_000, "turn-ended", { exchange: [said("Agent dev\n\nOrchestrator instructions"), said("Lance l'agent d'aria et transmets tout"), answered("m1", "Je lis."), answered("m2", "Le setup tourne : je transmets dès qu'il est fini.")] });

      // Act
      await watch.tick();

      // Assert
      await vi.waitFor(async () => expect(await archived()).toContain(DEV_ID));
      const first = ctx.launches.at(-1)!.command;
      expect(first).toContain("Person: \"Lance l'agent d'aria et transmets tout\"");
      expect(first).toContain("Predecessor: \"Le setup tourne : je transmets dès qu'il est fini.\"");
      expect(first).not.toContain("Je lis.");
      expect(first).not.toContain('Person: "Agent dev');
      expect(first).toContain("your predecessor promised to do later");
    });

    it("gives the successor of the person's reset the request its turn was cut on", async () => {
      // Arrange
      await arrange(90_000, "working", { exchange: [said("Ajoute le filtre")] });

      // Act
      await request(ctx.app).post(`/v1/projects/${projectId}/agents/devAgent/reset`).expect(204);

      // Assert
      expect(ctx.launches.at(-1)!.command).toContain('Person: "Ajoute le filtre"');
    });

    it("holds for the successor a reply sent while the person's reset starts it", async () => {
      // Arrange
      await arrange(90_000);
      let started: (job: BackgroundJob) => void = () => undefined;
      ctx.answerLaunch(() => new Promise<BackgroundJob>((resolve) => (started = resolve)));
      const runId = (await list()).find((s) => s.id === DEV_ID)!.runId;

      // Act
      const reset = request(ctx.app).post(`/v1/projects/${projectId}/agents/devAgent/reset`).then((r) => r.status);
      await vi.waitFor(() => expect(ctx.launches).toHaveLength(3));
      await request(ctx.app).post(`/v1/sessions/${DEV_ID}/reply`).send({ prompt: "Et le filtre ?", runId }).expect(204);
      await request(ctx.app).post(`/v1/sessions/${DEV_ID}/queue/send`).send({ prompt: "Et le tri ?" }).expect(204);
      started({ id: "bg-3a7c", sessionId: NEXT_DEV_ID });

      // Assert
      expect(await reset).toBe(204);
      expect(ctx.resumes).toEqual([]);
      expect(await heldReplies()).toEqual({ [NEXT_DEV_ID]: [expect.objectContaining({ prompt: "Et le filtre ?" }), expect.objectContaining({ prompt: "Et le tri ?" })] });
    });

    it("gives the successor a reply sent to the old one once replaced, from a page not refreshed yet", async () => {
      // Arrange
      const watch = await arrange(310_000);
      const runId = (await list()).find((s) => s.id === DEV_ID)!.runId;
      await watch.tick();
      await vi.waitFor(async () => expect(await archived()).toContain(DEV_ID));

      // Act
      await request(ctx.app).post(`/v1/sessions/${DEV_ID}/reply`).send({ prompt: "Crée le ticket", runId }).expect(204);
      await watch.tick();

      // Assert
      expect(ctx.resumes).toEqual([]);
      expect(await heldReplies()).toEqual({ [NEXT_DEV_ID]: [expect.objectContaining({ prompt: "Crée le ticket" })] });
    });

    it("sends the old one the reply when the person took it out of the archive", async () => {
      // Arrange
      const watch = await arrange(310_000);
      const runId = (await list()).find((s) => s.id === DEV_ID)!.runId;
      await watch.tick();
      await vi.waitFor(async () => expect(await archived()).toContain(DEV_ID));
      await request(ctx.app).delete(`/v1/sessions/${DEV_ID}/archive`).expect(204);

      // Act
      await request(ctx.app).post(`/v1/sessions/${DEV_ID}/reply`).send({ prompt: "Crée le ticket", runId }).expect(204);

      // Assert
      expect(ctx.resumes.map((r) => r.prompt)).toEqual(["Crée le ticket"]);
    });

    // Its person's reset (`dev-agent` BR-06), its successor started or not.
    const resetNow = () => request(ctx.app).post(`/v1/projects/${projectId}/agents/devAgent/reset`).then((r) => r);
    const runOf = async (id = DEV_ID) => (await list()).find((s) => s.id === id)!.runId;
    const replyTo = (id: string, prompt: string, runId: string) => request(ctx.app).post(`/v1/sessions/${id}/reply`).send({ prompt, runId }).then((r) => r);
    const queueFor = (id: string, prompt: string) => request(ctx.app).post(`/v1/sessions/${id}/queue`).send({ prompt }).then((r) => r);
    const sendNowTo = (id: string, prompt: string) => request(ctx.app).post(`/v1/sessions/${id}/queue/send`).send({ prompt }).then((r) => r);
    const pendingStart = () => {
      let started: () => void = () => undefined;
      ctx.answerLaunch(() => new Promise<BackgroundJob>((resolve) => (started = () => resolve({ id: "bg-3a7c", sessionId: NEXT_DEV_ID }))));
      return () => started();
    };

    it("gives the successor a question still waiting for the person's answer, marked so", async () => {
      // Arrange
      const question = { type: "assistant", message: { id: "m1", model: "claude-sonnet-4-5", role: "assistant", content: [{ type: "tool_use", id: "toolu_1", name: "AskUserQuestion", input: { questions: [{ question: "Quel nom pour le tag ?", options: [] }] } }] } };
      await arrange(90_000, "awaiting-answer", { exchange: [said("Ajoute un tag"), question] });

      // Act
      expect((await resetNow()).status).toBe(204);

      // Assert
      expect(ctx.launches.at(-1)!.command).toContain("Predecessor asked, waits for the person's answer: \"Quel nom pour le tag ?\"");
    });

    it("moves the replies held to the successor when the old one could not be archived", async () => {
      // Arrange
      await arrange(90_000, "working");
      ctx.seed.running(buildRunningStatusFile({ sessionId: DEV_ID, kind: "bg", jobId: DEV_JOB, status: "busy" }));
      ctx.answerStop(() => Promise.reject(new Error("claude stop failed")));
      const start = pendingStart();
      const runId = await runOf();

      // Act
      const reset = resetNow();
      await vi.waitFor(() => expect(ctx.launches).toHaveLength(3));
      expect((await replyTo(DEV_ID, "Et le filtre ?", runId)).status).toBe(204);
      start();

      // Assert
      expect((await reset).status).toBeGreaterThanOrEqual(500);
      expect(await archived()).toEqual([]);
      expect(await heldReplies()).toEqual({ [NEXT_DEV_ID]: [expect.objectContaining({ prompt: "Et le filtre ?" })] });
    });

    it("waits, on the person's reset, for a reply on its way, and hands it to the successor", async () => {
      // Arrange
      await arrange(90_000);
      let resumed: () => void = () => undefined;
      ctx.answerResume(() => new Promise<BackgroundJob>((resolve) => (resumed = () => resolve({ id: "bg-9d2e", sessionId: DEV_ID }))));
      const reply = replyTo(DEV_ID, "Crée le ticket", await runOf());
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));

      // Act
      const reset = resetNow();
      await new Promise((resolve) => setTimeout(resolve, 50));
      const launchedBefore = ctx.launches.length;
      file(DEV_ID, "working", { transcriptPath: transcriptOf(90_000, [said("Crée le ticket")]) });
      resumed();

      // Assert
      expect((await reply).status).toBe(204);
      expect((await reset).status).toBe(204);
      expect(launchedBefore).toBe(2);
      expect(ctx.launches.at(-1)!.command).toContain('Person: "Crée le ticket"');
    });

    it("waits, on the person's reset, for a handed work on its way, never given to the successor as an event too", async () => {
      // Arrange
      const watch = await arrange(90_000);
      let resumed: () => void = () => undefined;
      ctx.answerResume(() => new Promise<BackgroundJob>((resolve) => (resumed = () => resolve({ id: "bg-9d2e", sessionId: DEV_ID }))));
      await ctx.db.insert(appSettings).values({ key: "orchestratorEvents", value: { [DEV_ID]: [{ work: { request: "Ajoute le filtre", bugId: null } }] } });
      await watch.tick();
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));

      // Act
      const reset = resetNow();
      await new Promise((resolve) => setTimeout(resolve, 50));
      const launchedBefore = ctx.launches.length;
      resumed();

      // Assert
      expect((await reset).status).toBe(204);
      expect(launchedBefore).toBe(2);
      expect(await queued()).toEqual({});
    });

    it("refuses the person's reset while a reply never ends, the dev agent kept", async () => {
      // Arrange
      await arrange(90_000);
      let resumed: () => void = () => undefined;
      ctx.answerResume(() => new Promise<BackgroundJob>((resolve) => (resumed = () => resolve({ id: "bg-9d2e", sessionId: DEV_ID }))));
      const reply = replyTo(DEV_ID, "Crée le ticket", await runOf());
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));

      // Act
      const reset = await resetNow();
      resumed();

      // Assert
      expect(reset.status).toBe(409);
      expect(reset.body).toMatchObject({ code: "reply_in_progress" });
      expect((await reply).status).toBe(204);
      expect((await recorded())[projectId]?.sessionId).toBe(DEV_ID);
      expect(await archived()).toEqual([]);
    });

    it("holds for the successor a message queued while the person's reset starts it, and one queued or sent now to the old one once replaced", async () => {
      // Arrange
      await arrange(90_000);
      const start = pendingStart();

      // Act
      const reset = resetNow();
      await vi.waitFor(() => expect(ctx.launches).toHaveLength(3));
      const during = await queueFor(DEV_ID, "Un");
      start();
      expect((await reset).status).toBe(204);
      const after = await queueFor(DEV_ID, "Deux");
      const now = await sendNowTo(DEV_ID, "Trois");

      // Assert
      expect([during.status, after.status, now.status]).toEqual([201, 201, 204]);
      expect(ctx.resumes).toEqual([]);
      expect(await heldReplies()).toEqual({ [NEXT_DEV_ID]: ["Un", "Deux", "Trois"].map((prompt) => expect.objectContaining({ prompt })) });
    });

    it("leaves its messages to the old one taken out of the archive and at work", async () => {
      // Arrange
      const watch = await arrange(90_000);
      expect((await resetNow()).status).toBe(204);
      await request(ctx.app).delete(`/v1/sessions/${DEV_ID}/archive`).expect(204);
      file(DEV_ID, "working");
      ctx.seed.running(buildRunningStatusFile({ sessionId: DEV_ID, kind: "bg", jobId: DEV_JOB, status: "busy" }));

      // Act
      expect((await queueFor(DEV_ID, "Et le tri ?")).status).toBe(201);
      await watch.tick();

      // Assert
      expect(await heldReplies()).toEqual({ [DEV_ID]: [expect.objectContaining({ prompt: "Et le tri ?" })] });
    });

    it("refuses a message to the old one once its successor is archived, rather than drop it", async () => {
      // Arrange
      await arrange(90_000);
      const runId = await runOf();
      expect((await resetNow()).status).toBe(204);
      file(NEXT_DEV_ID, "turn-ended");
      await request(ctx.app).put(`/v1/sessions/${NEXT_DEV_ID}/archive`).expect(204);

      // Act
      const answers = [await replyTo(DEV_ID, "Un", runId), await queueFor(DEV_ID, "Deux"), await sendNowTo(DEV_ID, "Trois")];

      // Assert
      expect(answers.map((a) => [a.status, (a.body as { code: string }).code])).toEqual([[409, "not_resumable"], [409, "not_queueable"], [409, "not_queueable"]]);
      expect(await heldReplies()).toBeUndefined();
    });

    it("rotates under 300k in a compaction window the person set, before Claude Code compacts it (`session` BR-52)", async () => {
      // Arrange
      ctx.settings.write(JSON.stringify({ modelSettings: { "claude-opus-5-5": { autoCompactWindow: 200_000 } } }));
      const watch = await arrange(160_000);
      const { model, autoCompactWindow } = (await list()).find((s) => s.id === DEV_ID)!;

      // Act
      await watch.tick();

      // Assert
      expect([model, autoCompactWindow]).toEqual(["claude-opus-5-5", 200_000]);
      await vi.waitFor(async () => expect((await recorded())[projectId]?.sessionId).toBe(NEXT_DEV_ID));
    });

    it.each(["on its way", "just gone, its turn not shown yet"])("leaves a dev agent past 300k as it is while a reply of the person is %s", async (when) => {
      // Arrange
      const watch = await arrange(310_000);
      const runId = (await list()).find((s) => s.id === DEV_ID)!.runId;
      let resumed: () => void = () => undefined;
      if (when === "on its way") ctx.answerResume(() => new Promise<BackgroundJob>((resolve) => (resumed = () => resolve({ id: "bg-9d2e", sessionId: DEV_ID }))));

      // Act: the tick reads its list then the quota, and the reply leaves meanwhile.
      let answerQuota: () => void = () => undefined;
      ctx.answerUsage(() => new Promise((resolve) => (answerQuota = () => resolve({ fiveHour: null, sevenDay: null }))));
      const reads = ctx.usageReads();
      const ticking = watch.tick();
      await vi.waitFor(() => expect(ctx.usageReads()).toBeGreaterThan(reads));
      const reply = request(ctx.app).post(`/v1/sessions/${DEV_ID}/reply`).send({ prompt: "Crée le ticket", runId }).then((r) => r.status);
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
      if (when !== "on its way") await reply;
      answerQuota();
      await ticking;
      await new Promise((resolve) => setTimeout(resolve, 50));
      resumed();

      // Assert
      expect(await reply).toBe(204);
      expect((await recorded())[projectId]?.sessionId).toBe(DEV_ID);
      expect(ctx.launches).toHaveLength(2);
    });
  });

  describe("its landing events", () => {
    // A « Prêt » landing entry selo wrote for one of the project's worktrees (`project` BR-07).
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
    const landsQueued = async () => Object.values(await queued()).flat().filter((e) => "land" in e || "train" in e);
    const landings = async () => (await request(ctx.app).get(`/v1/projects/${projectId}/landings`).expect(200)).body.entries as { worktree: string; isLaunched: boolean }[];
    // The dev agent recorded and seen idle, the worktree listed.
    const arrange = async () => {
      await open().expect(200);
      file(DEV_ID, "turn-ended");
      seedWorktree();
    };

    // `dev-agent` BR-03, `workbench` FR-11, FR-35: a « Prêt » entry waits for the person's click, whatever the mode.
    it.each(["manual", "supervised", "auto"])("queues no event and starts nothing for a « Prêt » entry in mode %s", async (value) => {
      // Arrange
      await arrange();
      mode(value);
      entry();

      // Act
      await ctx.watch().tick();
      await ctx.watch().tick();

      // Assert
      expect(await landsQueued()).toEqual([]);
      expect(ctx.resumes).toEqual([]);
      expect(ctx.launches.filter((l) => l.name.includes("Land"))).toEqual([]);
      expect((await landings())[0]).toEqual(expect.not.objectContaining({ isRequested: expect.anything() }));
    });

    // `session` BR-41, `dev-agent` BR-17: a child's « Prêt » entry asks nothing of its dev agent, whatever « Merge » says
    // (Selo Ops lands it itself, `settings` BR-35).
    it.each(["ask", "auto"])("wakes no one on a child's « Job done » with its entry « Prêt », « Merge » %s", async (merge) => {
      // Arrange
      await open().expect(200);
      await launchChild(DEV_ID);
      file(DEV_ID, "turn-ended");
      seedWorktree();
      const inWorktree = { root: worktree(), repo: `${root}/.git` };
      file(CHILD_ID, "working", inWorktree);
      const watch = ctx.watch();
      await watch.tick();
      await request(ctx.app).put(`/v1/projects/${projectId}/settings`).send({ SELO_MERGE: merge }).expect(200);

      // Act
      entry();
      file(CHILD_ID, "job-done", inWorktree);
      await watch.tick();
      await watch.tick();

      // Assert
      expect(ctx.resumes).toEqual([]);
    });

    it("drops the land and train events of a queue stored before, never sent, its other events sent", async () => {
      // Arrange
      await arrange();
      const stale = { worktree: WORKTREE, sha: "a1b2c3d", branch: WORKTREE, subject: "feat(home): tag filter" };
      await ctx.db.insert(appSettings).values({
        key: "orchestratorEvents",
        value: {
          [DEV_ID]: [
            { land: { ...stale, how: "now" } },
            { train: { entries: [stale], how: "now" } },
            { handover: { from: DEV_ID, children: [], chained: [] } },
            { work: { request: "Corrige le tri des tags", bugId: null } },
            { sessionId: CHILD_ID, state: "turn-ended", request: "Ajoute un tag", question: null, recap: null },
          ],
        },
      });

      // Act
      await ctx.watch().tick();

      // Assert
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
      const { prompt } = ctx.resumes[0]!;
      expect(prompt).toContain("Corrige le tri des tags");
      expect(prompt).toContain(CHILD_ID);
      expect(prompt).not.toMatch(/Handed over|Landing entry|Release train of|Land: worktree/);
      await vi.waitFor(async () => expect(await queued()).toEqual({}));
    });

    it("forgets the stores of the land events once migrated", async () => {
      // Arrange
      const keys = ["devAgentLandsSent", "devAgentLandsRequested", "devAgentTrainHolds"];
      for (const key of keys) await ctx.db.insert(appSettings).values({ key, value: [] });
      const migrations = fileURLToPath(new URL("../../drizzle/", import.meta.url));
      const migration = readdirSync(migrations).find((f) => f.endsWith("_drop_dev_agent_lands.sql"));

      // Act
      await ctx.db.execute(sql.raw(readFileSync(join(migrations, migration ?? "missing.sql"), "utf8")));

      // Assert
      expect(await ctx.db.select().from(appSettings).where(inArray(appSettings.key, keys))).toEqual([]);
    });

    describe("the landing session", () => {
      const LANDING_ID = "6d2f8a14-3b7c-4e95-a0d1-c8e4b2f7a936";
      // `workbench` FR-11: the only way a single landing starts.
      const launchFromPage = () => request(ctx.app).post(`/v1/projects/${projectId}/landings/${WORKTREE}/launch`).expect(201);

      it("records the session it lands at the launch, looked up later while the export does not show it", async () => {
        // Arrange
        await arrange();
        entry();
        ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-6d2f", sessionId: LANDING_ID }));

        // Act
        await launchFromPage();
        file(LANDING_ID, "working");
        const before = await list();
        ctx.seed.session(buildSessionFile({ sessionId: FREE_ID, root: worktree(), repo: `${root}/.git`, current: buildRun({ phase: "job-done", commits: [{ sha: "a1b2c3d4e5", subject: "feat(home): tag filter" }] }) }));
        const after = await list();

        // Assert
        expect(before.find((s) => s.id === LANDING_ID)).toMatchObject({ isLanding: true, landingOf: null });
        expect(after.find((s) => s.id === LANDING_ID)).toMatchObject({ isLanding: true, landingOf: FREE_ID });
        expect(after.find((s) => s.id === FREE_ID)).toMatchObject({ landedBy: LANDING_ID, landingEntry: { worktree: WORKTREE, status: "ready" } });
      });

      // `session` BR-26: a landing's stop stored with no reason, by a build from before migration 0040, keeps the state of a session landed.
      it.each([
        ["a session landed, its work ended", true, "job-done", 0, { state: "job-done", isStopped: false }],
        ["a session landed, its turn ended", true, "turn-ended", 0, { state: "turn-ended", isStopped: false }],
        ["a session landed, stopped at work", true, "working", 0, { state: "stopped", isStopped: true }],
        ["a session landed, stopped before its landing started", true, "job-done", -60_000, { state: "stopped", isStopped: true }],
        ["a session never landed", false, "job-done", 0, { state: "stopped", isStopped: true }],
      ] as const)("reads a stop with no reason on %s", async (_label, isLanded, phase, stoppedFromLaunch, shown) => {
        // Arrange
        await arrange();
        entry();
        ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-6d2f", sessionId: LANDING_ID }));
        await launchFromPage();
        file(LANDING_ID, "working");
        const commits = isLanded ? [{ sha: "a1b2c3d4e5", subject: "feat(home): tag filter" }] : [];
        const developed = buildSessionFile({ sessionId: FREE_ID, root: worktree(), repo: `${root}/.git`, current: buildRun({ phase, commits }) });
        ctx.seed.session(developed);
        await ctx.db.insert(sessionStops).values({ sessionId: FREE_ID, runId: developed.current!.id, stoppedAt: new Date(ctx.clock.now().getTime() + stoppedFromLaunch), isBeforeReply: false, reason: null });

        // Act
        const sessions = await list();

        // Assert
        expect(sessions.find((s) => s.id === FREE_ID)).toMatchObject({ ...shown, landedBy: isLanded ? LANDING_ID : null });
      });

      // `session` BR-47: the session that developed the work, found at the launch; sessions-live FR-156: the landing a root of the list.
      const developing = (extra: Partial<SessionFile> = {}) =>
        ctx.seed.session(buildSessionFile({ sessionId: FREE_ID, root: worktree(), repo: `${root}/.git`, current: buildRun({ phase: "job-done" }), ...extra }));

      // `session` BR-40, sessions-live FR-156: the landing under the dev agent, it never holds nor follows the developing session's archive.
      it("archives a consulted developing session in « Job done » on its own, its landing done left listed under the dev agent", async () => {
        // Arrange
        await arrange();
        entry();
        await launchChild(DEV_ID, FREE_ID);
        // In a worktree of its own (`session` BR-40: one on the base checkout is never archived on its consultation).
        const dev = file(FREE_ID, "working", { root: `${root}/.claude/worktrees/tag-dev`, repo: `${root}/.git`, current: buildRun({ phase: "working", commits: [{ sha: "a1b2c3d4e5", subject: "feat(home): tag filter" }] }) });
        ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-6d2f", sessionId: LANDING_ID }));
        await launchFromPage();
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
        expect((await list()).find((s) => s.id === LANDING_ID)?.parentId).toBe(DEV_ID);
        expect(whileLanding.map((a) => a.sessionId)).toEqual([FREE_ID]);
        expect((await ctx.db.select().from(sessionArchives)).map((a) => [a.sessionId, a.archivedWith])).toEqual([[FREE_ID, null]]);
      });

      // `session` BR-38, sessions-live FR-156: a project's landing goes under its dev agent, which it sends its events to.
      it("lists a landing launched from the Dashboard Projet under the project's dev agent, its named child", async () => {
        // Arrange
        await arrange();
        entry();
        ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-6d2f", sessionId: LANDING_ID }));

        // Act
        await launchFromPage();
        file(LANDING_ID, "working");
        const sessions = await list();

        // Assert
        expect(await ctx.db.select({ parentId: sessionParents.parentId, how: sessionParents.how }).from(sessionParents).where(eq(sessionParents.sessionId, LANDING_ID))).toEqual([{ parentId: DEV_ID, how: "named" }]);
        expect(sessions.find((s) => s.id === LANDING_ID)).toMatchObject({ isLanding: true, parentId: DEV_ID });
      });

      it("keeps a landing whose recorded parent is no dev agent a root of the list", async () => {
        // Arrange
        await arrange();
        entry();
        ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-6d2f", sessionId: LANDING_ID }));
        await launchFromPage();
        await ctx.db.update(sessionParents).set({ parentId: FREE_ID }).where(eq(sessionParents.sessionId, LANDING_ID));
        file(LANDING_ID, "working");

        // Act
        const sessions = await list();

        // Assert
        expect(sessions.find((s) => s.id === LANDING_ID)?.parentId).toBeNull();
      });

      it("lists a landing launched from the Dashboard Projet as a root, the session that developed the work recorded, its events waking no one", async () => {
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
        expect(during.find((s) => s.id === LANDING_ID)?.parentId).toBeNull();
        expect((await ctx.db.select({ developingSessionId: sessionLandings.developingSessionId }).from(sessionLandings))).toEqual([{ developingSessionId: FREE_ID }]);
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
        await launchFromPage();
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

        it("refuses a second landing session for the same commit until a re-squash", async () => {
          // Arrange
          seedWorktree();
          entry();
          ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-6d2f", sessionId: LANDING_ID }));
          await launchLanding().expect(201);

          // Act
          const again = await launchLanding();
          entry({ sha: "e5f6a7b" });
          const resquashed = await landings();

          // Assert
          expect(again.status).toBe(409);
          expect(again.body.code).toBe("landing_launched");
          expect(ctx.launches).toHaveLength(1);
          expect(resquashed[0]).toMatchObject({ isLaunched: false });
        });

        it("starts again a « Échec » entry whose landing session ended without landing it, refused while that one runs", async () => {
          // Arrange
          seedWorktree();
          entry();
          ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-6d2f", sessionId: LANDING_ID }));
          await launchLanding().expect(201);
          file(LANDING_ID, "working");
          entry({ status: "failed", reason: "conflict" });

          // Act
          const during = (await landings())[0];
          const refused = await launchLanding();
          file(LANDING_ID, "job-done");
          const ended = (await landings())[0];
          ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-9b3e", sessionId: FREE_ID }));
          const again = await launchLanding();

          // Assert
          expect(during).toMatchObject({ status: "failed", isLaunched: true });
          expect(refused.status).toBe(409);
          expect(refused.body.code).toBe("landing_running");
          expect(ended).toMatchObject({ status: "failed", isLaunched: false });
          expect(again.status).toBe(201);
          expect(ctx.launches).toHaveLength(2);
          expect(ctx.launches[1]!.command).toBe(landingCommandOf(WORKTREE));
        });

        // `session` BR-115.
        it("starts a command that lands a work in the project's checkout, whatever folder it names, another one in its folder", async () => {
          // Arrange
          seedWorktree();
          const launchIn = (command: string) => request(ctx.app).post(`/v1/projects/${projectId}/sessions`).send({ folder: worktree(), command, title: "Merge", isAutoMode: true });

          // Act
          const landing = await launchIn(`/selo-flow:pilot land ${WORKTREE} --yes`).expect(201);
          await launchIn("/selo-flow:pilot landing page --questions none").expect(201);

          // Assert
          expect(landing.body).toMatchObject({ folder: root });
          expect(ctx.launches.map((l) => slash(l.cwd))).toEqual([root, worktree()]);
        });

        it.each([
          ["an entry held by its review", "landing_held", WORKTREE, (e: typeof entry) => e({ status: "failed", review: { kind: "code", reason: "migration", points: [] } })],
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

        // `session` BR-26: the worktree's own session no longer holds it when the landing removes it.
        it("stops the worktree's CLI sessions whose turn ended once the landing started, never one at work", async () => {
          // Arrange
          const WORKING_ID = "2e7c9b41-5a8d-4f36-b1e0-7d3a6c9f4e25";
          const IDLE_ID = "5c1a8e37-9b2d-4f60-a7e4-3d8b1f6c2a95";
          seedWorktree();
          entry();
          for (const [id, job] of [[FREE_ID, "bg-9b3e"], [WORKING_ID, "bg-2e7c"], [IDLE_ID, "bg-5c1a"]] as const) {
            ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: job, sessionId: id }));
            await request(ctx.app).post(`/v1/projects/${projectId}/sessions`).send({ folder: root, command: "/selo-flow:pilot Ajoute un tag --worktree", title: "Ajoute un tag", isAutoMode: true }).expect(201);
          }
          file(FREE_ID, "job-done", { root: worktree() });
          file(WORKING_ID, "working", { root: worktree() });
          file(IDLE_ID, "turn-ended", { root: worktree() });
          ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-6d2f", sessionId: LANDING_ID }));

          // Act
          await launchLanding().expect(201);

          // Assert
          await vi.waitFor(() => expect([...ctx.stops].sort()).toEqual(["bg-5c1a", "bg-9b3e"]));
          const sessions = await list();
          // A stop its landing made keeps the state the session had, never « Arrêtée depuis Selo Ops » (#172).
          expect(sessions.find((s) => s.id === FREE_ID)).toMatchObject({ state: "job-done", isStopped: false, canStop: false });
          expect(sessions.find((s) => s.id === IDLE_ID)).toMatchObject({ state: "turn-ended", isStopped: false, canStop: false });
          expect(sessions.find((s) => s.id === WORKING_ID)).toMatchObject({ state: "working" });
          expect((await ctx.db.select().from(sessionStops)).map((s) => s.reason)).toEqual(["landing", "landing"]);
        });

        it("stops nothing when the landing is refused", async () => {
          // Arrange
          seedWorktree();
          entry({ review: { kind: "code", reason: "migration", points: [] } });
          ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-9b3e", sessionId: FREE_ID }));
          await request(ctx.app).post(`/v1/projects/${projectId}/sessions`).send({ folder: root, command: "/selo-flow:pilot Ajoute un tag --worktree", title: "Ajoute un tag", isAutoMode: true }).expect(201);
          file(FREE_ID, "job-done", { root: worktree() });

          // Act
          await launchLanding().expect(409);

          // Assert
          expect(ctx.stops).toEqual([]);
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

        // `workbench` FR-58: the base branch never changes under a landing.
        it("refuses to change the base branch while a landing session of the project runs, the manifest untouched", async () => {
          // Arrange
          writeFileSync(join(root, "selo.yaml"), "name: ledger\nbase_branch: main\n");
          // A real repository and worktree holding the branch, so that only the running landing refuses it.
          const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
          git("init", "-q", "-b", "main");
          git("-c", "user.email=test@example.com", "-c", "user.name=Test", "commit", "-q", "--allow-empty", "-m", "start");
          git("worktree", "add", "-q", "-b", WORKTREE, worktree());
          seedWorktree();
          entry();
          ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-6d2f", sessionId: LANDING_ID }));
          await launchLanding().expect(201);

          // Act
          const refused = await request(ctx.app).put(`/v1/projects/${projectId}/base-branch`).send({ branch: WORKTREE });

          // Assert
          expect(refused.status).toBe(409);
          expect(refused.body.code).toBe("landing_running");
          expect(readFileSync(join(root, "selo.yaml"), "utf8")).toBe("name: ledger\nbase_branch: main\n");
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

      // `session` BR-24: only the Dashboard Projet starts a landing (`workbench` FR-11, FR-35), so that no agent can.
      it("refuses a landing named in a session's launch, a single one or a train", async () => {
        // Arrange
        seedWorktree();
        entry();
        const launch = (landing: unknown) => request(ctx.app).post(`/v1/projects/${projectId}/sessions`).send({ folder: root, command: "Land", title: "Land", isAutoMode: true, landing });

        // Act
        const single = await launch(WORKTREE);
        const train = await launch([WORKTREE, "nope"]);

        // Assert
        expect(single.status).toBe(400);
        expect(train.status).toBe(400);
        expect(ctx.launches).toEqual([]);
      });
    });

    // `session` BR-56, `workbench` FR-35: several « Prêt » entries landed by one session, one bump.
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
        // `session` BR-26: each worktree of the train freed of its session whose turn ended.
        it("stops the CLI sessions of every worktree of the train whose turn ended", async () => {
          // Arrange
          const OTHER_ID = "8f2d6a91-3c4b-4e57-b8a0-6e1d9c7f3b24";
          twoEntries();
          for (const [id, job, folder] of [[FREE_ID, "bg-9b3e", worktree()], [OTHER_ID, "bg-8f2d", pathOf(OTHER)]] as const) {
            ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: job, sessionId: id }));
            await request(ctx.app).post(`/v1/projects/${projectId}/sessions`).send({ folder: root, command: "/selo-flow:pilot Ajoute un tag --worktree", title: "Ajoute un tag", isAutoMode: true }).expect(201);
            file(id, "job-done", { root: folder });
          }
          ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-7e3a", sessionId: TRAIN_ID }));

          // Act
          await launchTrain([WORKTREE, OTHER]).expect(201);

          // Assert
          await vi.waitFor(() => expect([...ctx.stops].sort()).toEqual(["bg-8f2d", "bg-9b3e"]));
        });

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
          ["an « Échec » entry, which lands alone", "landing_not_ready", (e: typeof entry) => e({ worktree: OTHER, path: pathOf(OTHER), branch: OTHER, sha: "e5f6a7b", status: "failed" })],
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

        // `session` BR-56: a train naming no parent goes under the project's dev agent, which it sends its events to.
        it("records the project's dev agent as the train's named parent, its « Job done » asking nothing never queued for it (`session` BR-41)", async () => {
          // Arrange
          await arrange();
          twoEntries();
          ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-7e3a", sessionId: TRAIN_ID }));
          await launchTrain([WORKTREE, OTHER]).expect(201);
          const train = file(TRAIN_ID, "working");
          const watch = ctx.watch();
          await watch.tick();

          // Act
          const during = await list();
          move(train, "job-done");
          await watch.tick();

          // Assert
          expect(await ctx.db.select({ parentId: sessionParents.parentId, how: sessionParents.how }).from(sessionParents).where(eq(sessionParents.sessionId, TRAIN_ID))).toEqual([{ parentId: DEV_ID, how: "named" }]);
          // sessions-live FR-156: listed under the dev agent.
          expect(during.find((s) => s.id === TRAIN_ID)).toMatchObject({ isLanding: true, parentId: DEV_ID });
          expect((await queued())[DEV_ID]?.filter((e) => e.sessionId === TRAIN_ID) ?? []).toEqual([]);
        });

        it("records no parent for a train while the dev agent is switched off", async () => {
          // Arrange
          await arrange();
          twoEntries();
          await ctx.db.insert(appSettings).values({ key: "disabledAgents", value: { [projectId]: ["devAgent"] } });
          ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-7e3a", sessionId: TRAIN_ID }));

          // Act
          await launchTrain([WORKTREE, OTHER]).expect(201);

          // Assert
          expect(await ctx.db.select().from(sessionParents).where(eq(sessionParents.sessionId, TRAIN_ID))).toEqual([]);
        });
      });

      // `dev-agent` BR-03: parallel children's entries wait for « Tout merger », never sent as a train.
      it("queues no land nor train while two of the dev agent's children work, nor once they ended, in mode auto", async () => {
        // Arrange
        const CHILD_2 = "2f9c4b61-7a0e-4d38-95b2-e1c7a8d3f046";
        await arrange();
        mode("auto");
        seedWorktree(OTHER);
        seedWorktree(THIRD);
        await launchChild(DEV_ID, CHILD_ID);
        const first = file(CHILD_ID, "working", { root: pathOf(OTHER), repo: `${root}/.git` });
        await launchChild(DEV_ID, CHILD_2);
        const second = file(CHILD_2, "working", { root: pathOf(THIRD), repo: `${root}/.git` });
        entry();
        const watch = ctx.watch();
        await watch.tick();

        // Act
        entry({ worktree: OTHER, path: pathOf(OTHER), branch: OTHER, sha: "e5f6a7b" });
        entry({ worktree: THIRD, path: pathOf(THIRD), branch: THIRD, sha: "c9d0e1f" });
        move(first, "job-done");
        move(second, "job-done");
        await watch.tick();
        await watch.tick();

        // Assert
        expect(await landsQueued()).toEqual([]);
        expect(ctx.resumes.map((r) => r.prompt).filter((p) => /Land: worktree|Release train of/.test(p))).toEqual([]);
        expect(ctx.launches.filter((l) => l.name.includes("Land"))).toEqual([]);
      });
    });
  });

  // Last: the context keeps the quota it read held until its reset (`session` BR-68).
  describe("its rotation under the quota", () => {
    it("leaves a dev agent past 300k as it is while the quota holds Selo Ops' starts", async () => {
      // Arrange
      const watch = await arrange(310_000);
      const resetsAt = ctx.clock.now().getTime() + 600_000;
      ctx.answerUsage(() => Promise.resolve({ fiveHour: { utilization: 95, resetsAt: new Date(resetsAt).toISOString() }, sevenDay: null }));
      // The launches above read the quota below the threshold: kept 5 minutes (`USAGE_CACHE_MS`).
      ctx.clock.set(new Date(ctx.clock.now().getTime() + 301_000).toISOString());
      const reads = ctx.usageReads();

      // Act
      await watch.tick();

      // Assert
      expect(ctx.usageReads()).toBeGreaterThan(reads);
      expect((await recorded())[projectId]?.sessionId).toBe(DEV_ID);
      expect(ctx.launches).toHaveLength(2);
    });
  });
});
