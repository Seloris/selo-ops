import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { LaunchError, type BackgroundJob } from "../../src/features/launches/launches.launcher.js";
import type { ExportRun, PendingFile, SessionFile } from "../../src/features/sessions/sessions.export.js";
import { AGENT_RESUME_TITLE, apiUrlLineOf, EVENTS_TITLE } from "../../src/features/sessions/sessions.orchestrators.js";
import { sessionsListSchema, type SessionRow as Session } from "../../src/features/sessions/sessions.schema.js";
import { sessionArchives, sessionOrchestrators, sessionParents, sessionStops } from "../../src/features/sessions/sessions.table.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import { sessionSteps } from "../../src/features/tickets/tickets.table.js";
import { buildPendingFile, buildProjectFile, buildRun, buildRunningStatusFile, buildSessionFile, rootKeyOf } from "../factories.js";
import { API_URL, createTestContext, LAUNCHED_SESSION_ID } from "../setup.js";

// `session` BR-41, BR-42: an orchestrator recorded at its launch, its children's states queued on the watch's tick and
// sent to it as one reply once it can be resumed (a fake launcher here, never `claude`).

const ORCHESTRATOR_ID = LAUNCHED_SESSION_ID;
const CHILD_ID = "5e1b9d70-2c4a-4f83-8d6e-a9f0c3b7e214";
const OTHER_ID = "8e1d4c27-0b3a-4f65-a9d2-c7e0b5f81a46";
const GRANDCHILD_ID = "aa27189d-4b1c-4e7a-9f3d-2c6e8b0d5a17";
const slash = (path: string) => path.replace(/\\/g, "/");

describe("orchestrator events", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let root: string;

  beforeAll(async () => {
    ctx = await createTestContext({ replyStopPoll: { intervalMs: 10, attempts: 5 } });
  });

  beforeEach(async () => {
    await ctx.reset();
    root = slash(ctx.code.repo("ledger-api"));
    ctx.seed.project(buildProjectFile({ root }));
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
  });

  const launch = (extra: object = {}) =>
    request(ctx.app)
      .post(`/v1/projects/${rootKeyOf(root)}/sessions`)
      .send({ folder: root, command: "/selo-flow:pilot Ajoute un tag --autonomous", title: "Ajoute un tag", isAutoMode: true, ...extra });
  const launchOrchestrator = () => launch({ command: "Prépare la version 2.4", title: "Prépare la version 2.4", isOrchestrator: true });
  const launchAs = async (sessionId: string, extra: object) => {
    ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: `bg-${sessionId.slice(0, 4)}`, sessionId }));
    await launch(extra).expect(201);
  };
  const file = (sessionId: string, phase: ExportRun["phase"], run: Partial<ExportRun> = {}, extra: Partial<SessionFile> = {}) => {
    const seeded = buildSessionFile({ sessionId, root, current: buildRun({ phase, request: "Ajoute un tag", ...run }), ...extra });
    ctx.seed.session(seeded);
    return seeded;
  };
  const move = (seeded: SessionFile, phase: ExportRun["phase"], run: Partial<ExportRun> = {}) => {
    const current = { ...seeded.current!, phase, ...run };
    const next = { ...seeded, current, runs: [current] };
    ctx.seed.session(next);
    return next;
  };
  const list = async (): Promise<Session[]> => sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body).sessions;
  const queued = async () => {
    const [row] = await ctx.db.select().from(appSettings).where(eq(appSettings.key, "orchestratorEvents"));
    return (row?.value ?? {}) as Record<string, { sessionId: string; state: string }[]>;
  };
  // A child in a worktree (`session` BR-40: one on the base checkout is never archived on its consultation).
  const inWorktree = () => ({ root: `${root}/.claude/worktrees/tag`, repo: `${root}/.git` });
  // An orchestrator in `phase` with one child working, both launched by Selo Ops, the watch past its baseline.
  const start = async (phase: ExportRun["phase"] = "working", childExtra: Partial<SessionFile> = {}) => {
    await launchOrchestrator().expect(201);
    await launchAs(CHILD_ID, { parentSessionId: ORCHESTRATOR_ID });
    const orchestrator = file(ORCHESTRATOR_ID, phase);
    const child = file(CHILD_ID, "working", {}, childExtra);
    const watch = ctx.watch();
    await watch.tick();
    return { orchestrator, child, watch };
  };
  const resumed = () => vi.waitFor(() => expect(ctx.resumes.length).toBeGreaterThan(0));
  const drained = () => vi.waitFor(async () => expect(await queued()).toEqual({}));

  describe("POST /v1/projects/:id/sessions", () => {
    it("records an orchestrator launched with a session id", async () => {
      // Act
      await launchOrchestrator().expect(201);

      // Assert
      expect(await ctx.db.select().from(sessionOrchestrators)).toEqual([{ sessionId: ORCHESTRATOR_ID, request: "Prépare la version 2.4", launchedAt: ctx.clock.now() }]);
    });

    it("keeps an orchestrator's launch request as its request whatever its latest run's prompt", async () => {
      // Arrange
      await launchOrchestrator().expect(201);
      file(ORCHESTRATOR_ID, "turn-ended", { request: "oui" });

      // Act
      const orchestrator = (await list()).find((s) => s.id === ORCHESTRATOR_ID);

      // Assert
      expect(orchestrator).toMatchObject({ request: "Prépare la version 2.4", isRequestCut: false, isRequestImage: false });
    });

    it("gives an orchestrator recorded with no launch request its latest main run's prompt", async () => {
      // Arrange
      await ctx.db.insert(sessionOrchestrators).values({ sessionId: ORCHESTRATOR_ID, request: null, launchedAt: ctx.clock.now() });
      file(ORCHESTRATOR_ID, "turn-ended", { request: "oui" });

      // Act
      const orchestrator = (await list()).find((s) => s.id === ORCHESTRATOR_ID);

      // Assert
      expect(orchestrator).toMatchObject({ request: "oui", isOrchestrator: true });
    });

    it("records neither a plain launch nor an orchestrator whose session id the launch did not return", async () => {
      // Act
      await launch().expect(201);
      ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-1234", sessionId: null }));
      await launchOrchestrator().expect(201);

      // Assert
      expect(await ctx.db.select().from(sessionOrchestrators)).toEqual([]);
    });

    it("tells an orchestrator what Selo Ops' prompt of its events is and what to do with it", async () => {
      // Act
      await launchOrchestrator().expect(201);

      // Assert
      const command = ctx.launches[0]!.command;
      expect(command).toContain(`« ${EVENTS_TITLE} »`);
      expect(command).toContain("answers no child");
      expect(command).toContain("relay nothing the person did not say");
    });
  });

  describe("the watch", () => {
    it.each<[string, ExportRun["phase"], string | null]>([
      ["« Job done »", "job-done", null],
      ["« Attend ta réponse »", "awaiting-answer", null],
      ["« Commit à valider »", "awaiting-commit", null],
      ["« Arrêtée » on an error, not by Selo Ops", "stopped", "API Error: overloaded"],
      ["« Tour terminé »", "turn-ended", null],
    ])("sends a child entering %s to its orchestrator once, as one reply on the run it read", async (_, phase, error) => {
      // Arrange
      const { child, watch } = await start("turn-ended");

      // Act
      move(child, phase, { question: "Quel nom ?", recap: { text: "Où j'en suis" }, error, next: [{ text: "Corriger les findings", prompt: "/selo-flow:pilot fix findings" }] });
      await watch.tick();
      await resumed();
      await drained();
      await watch.tick();

      // Assert
      expect(ctx.resumes).toHaveLength(1);
      const [sent] = ctx.resumes;
      expect(sent!.sessionId).toBe(ORCHESTRATOR_ID);
      expect(sent!.prompt.startsWith(`${EVENTS_TITLE}\n`)).toBe(true);
      // `session` BR-69, ticket #189.
      expect(sent!.prompt.endsWith("\n\nAnswer the person in French.")).toBe(true);
      expect(sent!.prompt).toContain(apiUrlLineOf(API_URL));
      expect(sent!.prompt).toContain(`1. Child ${CHILD_ID} · state ${phase}\n   Request: Ajoute un tag\n   Question: ${phase === "awaiting-answer" ? "Quel nom ?" : "(none)"}\n   Recap: Où j'en suis`);
    });

    it("sends a child entering « Attend ta permission »", async () => {
      // Arrange
      const { watch } = await start("turn-ended");

      // Act
      ctx.seed.pending(buildPendingFile({ kind: "permission", sessionId: CHILD_ID, questions: undefined, toolName: "Bash", summary: "npm test", description: "Run the tests" }));
      await watch.tick();
      await resumed();

      // Assert
      expect(ctx.resumes[0]!.prompt).toContain(`1. Child ${CHILD_ID} · state awaiting-permission`);
    });

    it("keeps the events of an orchestrator at work, then sends them all at once, oldest first, once it can be resumed", async () => {
      // Arrange
      const { orchestrator, child, watch } = await start("working");

      // Act
      const asked = move(child, "awaiting-answer", { question: "Quel nom ?" });
      await watch.tick();
      move(asked, "turn-ended", { question: null, recap: { text: "Tag ajouté" } });
      await watch.tick();
      const keptWhileWorking = ctx.resumes.length;
      move(orchestrator, "turn-ended");
      await watch.tick();
      await resumed();
      await drained();

      // Assert
      expect(keptWhileWorking).toBe(0);
      expect(ctx.resumes).toHaveLength(1);
      const prompt = ctx.resumes[0]!.prompt;
      expect(prompt).toContain(`1. Child ${CHILD_ID} · state awaiting-answer`);
      expect(prompt).toContain(`2. Child ${CHILD_ID} · state turn-ended`);
    });

    it("keeps the events of an orchestrator whose turn ended on a question in its text until the person's reply ends it", async () => {
      // Arrange
      const { orchestrator, child, watch } = await start("awaiting-answer");

      // Act
      move(child, "job-done", { next: [{ text: "Corriger les findings", prompt: "/selo-flow:pilot fix findings" }] });
      await watch.tick();
      await watch.tick();
      const keptWhileAsking = ctx.resumes.length;
      move(orchestrator, "turn-ended", { id: "answered-run" });
      await watch.tick();
      await resumed();

      // Assert
      expect(keptWhileAsking).toBe(0);
      expect(ctx.resumes).toHaveLength(1);
      expect(ctx.resumes[0]!.prompt).toContain(`1. Child ${CHILD_ID} · state job-done`);
    });

    it("queues nothing for the baseline, a child back at work, a child Selo Ops stopped, or another session's child", async () => {
      // Arrange
      await launchOrchestrator().expect(201);
      await launchAs(CHILD_ID, { parentSessionId: ORCHESTRATOR_ID });
      await launchAs(OTHER_ID, { parentSessionId: "7d2c9e41-3a5b-4f80-9c16-b0e4a8d2f357" });
      file(ORCHESTRATOR_ID, "working");
      const child = file(CHILD_ID, "awaiting-answer", { question: "Quel nom ?" });
      const other = file(OTHER_ID, "working");
      const watch = ctx.watch();
      await watch.tick();

      // Act
      move(child, "working", { id: "run-again", question: null });
      await watch.tick();
      const afterWorking = await queued();
      await request(ctx.app).post(`/v1/sessions/${CHILD_ID}/stop`).expect(204);
      await watch.tick();
      move(other, "job-done");
      await watch.tick();

      // Assert
      expect(afterWorking).toEqual({});
      expect((await list()).find((s) => s.id === CHILD_ID)).toMatchObject({ state: "stopped", isStopped: true });
      expect(await queued()).toEqual({});
    });

    it("queues nothing for a child entering « Arrêtée » with no error, which asks nothing of the orchestrator", async () => {
      // Arrange
      const { child, watch } = await start("turn-ended");

      // Act
      move(child, "stopped", { error: null });
      await watch.tick();

      // Assert
      expect(await queued()).toEqual({});
      expect(ctx.resumes).toHaveLength(0);
    });

    it("queues nothing for the bug monitor, a child of the dev agent, so that its turns and the dev agent's « Job done » never loop", async () => {
      // Arrange
      const { child, watch } = await start();
      await ctx.db.insert(appSettings).values({ key: "bugMonitorState", value: { sessionId: CHILD_ID, events: [] } });

      // Act
      move(child, "turn-ended");
      await watch.tick();
      move(child, "job-done");
      await watch.tick();

      // Assert
      expect(await queued()).toEqual({});
    });

    it.each<[string, ExportRun["phase"]]>([
      ["« Tour terminé »", "turn-ended"],
      ["« Job done »", "job-done"],
    ])("queues nothing for, and never archives, the free session embedded in it entering %s", async (_, phase) => {
      // Arrange
      await launchOrchestrator().expect(201);
      await ctx.db.insert(sessionParents).values({ sessionId: CHILD_ID, parentId: ORCHESTRATOR_ID, how: "embedded", linkedAt: ctx.clock.now() });
      file(ORCHESTRATOR_ID, "working");
      const child = file(CHILD_ID, "working");
      const watch = ctx.watch();
      await watch.tick();

      // Act
      move(child, phase);
      await watch.tick();

      // Assert
      expect(await queued()).toEqual({});
      expect(await ctx.db.select().from(sessionArchives)).toEqual([]);
      expect(ctx.stops).toEqual([]);
    });

    // `session` BR-117: a child is archived only once its work reads « Mergé » (BR-91).
    const merges = (...ids: string[]) => ctx.db.insert(sessionSteps).values(ids.map((sessionId) => ({ sessionId, step: "merged", returns: 0, runId: null, since: ctx.clock.now() })));

    it("queues a child's « Job done » and archives it only once the person consulted it (`session` BR-40)", async () => {
      // Arrange
      await merges(CHILD_ID);
      const { child, watch } = await start("working", inWorktree());

      // Act
      move(child, "job-done", { next: [{ text: "Corriger les findings", prompt: "/selo-flow:pilot fix findings" }] });
      await watch.tick();
      const before = await ctx.db.select().from(sessionArchives);
      await request(ctx.app).put(`/v1/sessions/${CHILD_ID}/consulted`).send({ runId: child.current!.id }).expect(204);
      await watch.tick();

      // Assert
      expect(await queued()).toEqual({ [ORCHESTRATOR_ID]: [expect.objectContaining({ sessionId: CHILD_ID, state: "job-done" })] });
      expect(before).toEqual([]);
      expect(await ctx.db.select().from(sessionArchives)).toEqual([{ sessionId: CHILD_ID, runId: child.current!.id, archivedAt: ctx.clock.now(), archivedWith: null }]);
    });

    it("never archives an orchestrator its parent named on its consulted « Job done », and sends it its child's event (`session` BR-40)", async () => {
      // Arrange: a parent orchestrator, an orchestrator it named (OTHER_ID), and that one's child working.
      await merges(CHILD_ID);
      await launchOrchestrator().expect(201);
      await launchAs(OTHER_ID, { command: "Prépare la version 2.5", title: "Prépare la version 2.5", isOrchestrator: true, parentSessionId: ORCHESTRATOR_ID });
      await launchAs(CHILD_ID, { parentSessionId: OTHER_ID });
      file(ORCHESTRATOR_ID, "working");
      const orchestrator = file(OTHER_ID, "job-done");
      const child = file(CHILD_ID, "working", {}, inWorktree());
      const watch = ctx.watch();
      await watch.tick();
      await request(ctx.app).put(`/v1/sessions/${OTHER_ID}/consulted`).send({ runId: orchestrator.current!.id }).expect(204);

      // Act
      const done = move(child, "job-done", { next: [{ text: "Corriger les findings", prompt: "/selo-flow:pilot fix findings" }] });
      await watch.tick();
      await vi.waitFor(() => expect(ctx.resumes.some((r) => r.sessionId === OTHER_ID)).toBe(true));
      const whileChildOpen = await ctx.db.select().from(sessionArchives);
      // Its child consulted and archived: nothing holds the orchestrator but being one.
      await request(ctx.app).put(`/v1/sessions/${CHILD_ID}/consulted`).send({ runId: done.current!.id }).expect(204);
      await watch.tick();
      await watch.tick();

      // Assert
      expect(whileChildOpen).toEqual([]);
      expect((await ctx.db.select().from(sessionArchives)).map((a) => a.sessionId)).toEqual([CHILD_ID]);
      expect(ctx.resumes.find((r) => r.sessionId === OTHER_ID)!.prompt).toContain(`1. Child ${CHILD_ID} · state job-done`);
    });

    it("archives a child done and consulted only once its own children are archived (`session` BR-40)", async () => {
      // Arrange: a child of the orchestrator (OTHER_ID) that launched a child of its own.
      await merges(CHILD_ID, OTHER_ID);
      await launchOrchestrator().expect(201);
      await launchAs(OTHER_ID, { parentSessionId: ORCHESTRATOR_ID });
      await launchAs(CHILD_ID, { parentSessionId: OTHER_ID });
      file(ORCHESTRATOR_ID, "working");
      const middle = file(OTHER_ID, "job-done", {}, inWorktree());
      const child = file(CHILD_ID, "working", {}, { root: `${root}/.claude/worktrees/inner`, repo: `${root}/.git` });
      const watch = ctx.watch();
      await watch.tick();
      await request(ctx.app).put(`/v1/sessions/${OTHER_ID}/consulted`).send({ runId: middle.current!.id }).expect(204);

      // Act
      const done = move(child, "job-done");
      await watch.tick();
      const whileChildOpen = await ctx.db.select().from(sessionArchives);
      await request(ctx.app).put(`/v1/sessions/${CHILD_ID}/consulted`).send({ runId: done.current!.id }).expect(204);
      await watch.tick();
      await watch.tick();

      // Assert
      expect(whileChildOpen).toEqual([]);
      expect((await ctx.db.select().from(sessionArchives)).map((a) => a.sessionId).sort()).toEqual([CHILD_ID, OTHER_ID].sort());
    });

    it("sends the events kept across a restart, from the new watch's first tick", async () => {
      // Arrange
      const { orchestrator, child, watch } = await start("working");
      move(child, "awaiting-answer");
      await watch.tick();

      // Act
      move(orchestrator, "turn-ended");
      await ctx.watch().tick();
      await resumed();

      // Assert
      expect(ctx.resumes[0]!.prompt).toContain(`1. Child ${CHILD_ID} · state awaiting-answer`);
    });

    it("keeps the events of a failed resume and tries again a minute later, never on every tick", async () => {
      // Arrange
      const { child, watch } = await start("turn-ended");
      ctx.answerResume(() => Promise.reject(new Error("claude exploded")));
      const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);

      // Act
      move(child, "awaiting-answer");
      await watch.tick();
      await resumed();
      await vi.waitFor(() => expect(logged).toHaveBeenCalled());
      await watch.tick();
      const beforeTheMinute = ctx.resumes.length;
      ctx.clock.set("2026-01-01T00:01:00.000Z");
      ctx.answerResume((input) => Promise.resolve<BackgroundJob>({ id: "bg-5678", sessionId: input.sessionId }));
      await watch.tick();
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(2));
      await drained();

      // Assert
      expect(beforeTheMinute).toBe(1);
      logged.mockRestore();
    });

    it("keeps an event queued while a resume is under way once that resume returns", async () => {
      // Arrange
      const { child, watch } = await start("turn-ended");
      let land: (job: BackgroundJob) => void = () => undefined;
      ctx.answerResume(() => new Promise<BackgroundJob>((resolve) => (land = resolve)));

      // Act
      const asked = move(child, "awaiting-answer");
      await watch.tick();
      await resumed();
      move(asked, "turn-ended", { recap: { text: "Tag ajouté" } });
      await watch.tick();
      land({ id: "bg-5678", sessionId: ORCHESTRATOR_ID });

      // Assert
      await vi.waitFor(async () => expect(await queued()).toEqual({ [ORCHESTRATOR_ID]: [expect.objectContaining({ state: "turn-ended" })] }));
      expect(ctx.resumes).toHaveLength(1);
    });

    it("keeps the events while « Lancer les sessions en CLI » is off", async () => {
      // Arrange
      const { child, watch } = await start("turn-ended");
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: false } }).expect(200);

      // Act
      move(child, "awaiting-answer");
      await watch.tick();

      // Assert
      expect(ctx.resumes).toEqual([]);
      expect((await queued())[ORCHESTRATOR_ID]).toHaveLength(1);
    });

    it("keeps the events of an orchestrator missing from one read, and drops them once it is missing from two in a row", async () => {
      // Arrange
      const { child, watch } = await start("working");
      move(child, "awaiting-answer");
      await watch.tick();

      // Act
      ctx.seed.raw("sessions", `${ORCHESTRATOR_ID}.json`, "{ not json");
      await watch.tick();
      const afterOneRead = await queued();
      await watch.tick();

      // Assert
      expect(afterOneRead[ORCHESTRATOR_ID]).toHaveLength(1);
      expect(await queued()).toEqual({});
    });

    it("keeps the events of an orchestrator Selo Ops stopped, and sends them once a new run of the person's ends", async () => {
      // Arrange
      const { orchestrator, child, watch } = await start("working");
      await request(ctx.app).post(`/v1/sessions/${ORCHESTRATOR_ID}/stop`).expect(204);

      // Act
      move(child, "awaiting-answer");
      await watch.tick();
      await watch.tick();
      const stopped = (await list()).find((s) => s.id === ORCHESTRATOR_ID);
      const keptWhileStopped = ctx.resumes.length;
      const queuedWhileStopped = await queued();
      move(orchestrator, "turn-ended", { id: "run-person" });
      await watch.tick();
      await resumed();
      await drained();

      // Assert
      expect(stopped).toMatchObject({ state: "stopped", isStopped: true });
      expect(keptWhileStopped).toBe(0);
      expect(queuedWhileStopped[ORCHESTRATOR_ID]).toHaveLength(1);
      expect(ctx.resumes).toHaveLength(1);
      expect(ctx.resumes[0]!.prompt).toContain(`1. Child ${CHILD_ID} · state awaiting-answer`);
    });

    it("keeps the events of an orchestrator whose turn the person cut (`session` BR-102)", async () => {
      // Arrange
      const { child, watch } = await start("working");
      ctx.seed.running(buildRunningStatusFile({ sessionId: ORCHESTRATOR_ID, kind: "bg", jobId: "8a34d51d", status: "busy" }));
      ctx.answerStop(() => Promise.resolve(ctx.clearStatus()));
      await request(ctx.app).post(`/v1/sessions/${ORCHESTRATOR_ID}/turn/stop`).expect(204);

      // Act
      move(child, "awaiting-answer");
      await watch.tick();
      await watch.tick();

      // Assert
      expect((await list()).find((s) => s.id === ORCHESTRATOR_ID)).toMatchObject({ isStopped: false, canReply: true });
      expect(ctx.resumes).toEqual([]);
      expect((await queued())[ORCHESTRATOR_ID]).toHaveLength(1);
    });

    it("tries again a minute later a send whose resume failed after the reply's own stop", async () => {
      // Arrange
      const { child, watch } = await start("turn-ended");
      ctx.seed.running(buildRunningStatusFile({ sessionId: ORCHESTRATOR_ID, kind: "bg", jobId: "bg-1234", status: "idle" }));
      ctx.answerStop(() => {
        ctx.clearStatus();
        return Promise.resolve();
      });
      ctx.answerResume(() => Promise.reject(new Error("claude exploded")));
      const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);

      // Act
      move(child, "awaiting-answer");
      await watch.tick();
      await vi.waitFor(() => expect(logged).toHaveBeenCalled());
      const stopped = (await list()).find((s) => s.id === ORCHESTRATOR_ID);
      ctx.clock.set("2026-01-01T00:01:00.000Z");
      ctx.answerResume((input) => Promise.resolve<BackgroundJob>({ id: "bg-5678", sessionId: input.sessionId }));
      await watch.tick();
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(2));
      await drained();

      // Assert
      expect(ctx.stops).toEqual(["bg-1234"]);
      expect(stopped).toMatchObject({ state: "stopped", isStopped: true });
      logged.mockRestore();
    });

    it("keeps resumable an orchestrator its reply's own stop closed, whose resume failed, and tries again a minute later", async () => {
      // Arrange: Claude Code's stop ends the session, an artifact's monitor still running at that stop.
      const { orchestrator, child, watch } = await start("turn-ended");
      ctx.seed.running(buildRunningStatusFile({ sessionId: ORCHESTRATOR_ID, kind: "bg", jobId: "bg-1234", status: "idle" }));
      ctx.answerStop(() => {
        ctx.clearStatus();
        ctx.seed.session({ ...orchestrator, status: "ended", close: { ok: true, blockers: [] }, backgroundTasks: [{ id: "sutwzw5wj", type: "monitor", status: "running", description: "live updates for artifact" }] });
        return Promise.resolve();
      });
      ctx.answerResume(() => Promise.reject(new Error("claude exploded")));
      const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);

      // Act
      move(child, "awaiting-answer");
      await watch.tick();
      await vi.waitFor(() => expect(logged).toHaveBeenCalledWith(`orchestrator ${ORCHESTRATOR_ID} not sent its events:`, "reply_failed claude exploded"));
      await watch.tick();
      const closed = (await list()).find((s) => s.id === ORCHESTRATOR_ID);
      const queuedWhileClosed = await queued();
      ctx.clock.set("2026-01-01T00:01:00.000Z");
      ctx.answerResume((input) => Promise.resolve<BackgroundJob>({ id: "bg-5678", sessionId: input.sessionId }));
      await watch.tick();
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(2));
      await drained();

      // Assert
      expect(closed).toMatchObject({ isClosed: true, state: "stopped", isStopped: true, canReply: true });
      expect(queuedWhileClosed[ORCHESTRATOR_ID]).toHaveLength(1);
      expect(ctx.stops).toEqual(["bg-1234"]);
      expect(ctx.resumes[1]!.prompt).toContain(`1. Child ${CHILD_ID} · state awaiting-answer`);
      expect(logged).toHaveBeenCalledTimes(1);
      logged.mockRestore();
    });

    it("sends its events from a restarted watch to an orchestrator a reply that died with Selo Ops left stopped and closed", async () => {
      // Arrange: the reply's own stop recorded, Selo Ops gone before its resume.
      const { orchestrator, child, watch } = await start("working");
      move(child, "awaiting-answer");
      await watch.tick();
      const closed = { ...orchestrator, status: "ended" as const, close: { ok: true, blockers: [] }, current: { ...orchestrator.current!, phase: "turn-ended" as const } };
      ctx.seed.session(closed);
      await ctx.db.insert(sessionStops).values({ sessionId: ORCHESTRATOR_ID, runId: closed.current.id, stoppedAt: new Date(ctx.clock.now().getTime() - 60_000), isBeforeReply: true });

      // Act
      const restarted = ctx.watch();
      await restarted.tick();
      await resumed();
      await drained();
      await restarted.tick();

      // Assert
      expect(ctx.resumes).toHaveLength(1);
    });

    it("drops the events of an orchestrator archived", async () => {
      // Arrange
      const { child, watch } = await start("working");
      move(child, "awaiting-answer");
      await watch.tick();

      // Act
      await request(ctx.app).put(`/v1/sessions/${ORCHESTRATOR_ID}/archive`).expect(204);
      await watch.tick();

      // Assert
      expect(await queued()).toEqual({});
    });

    // #174: its `claude --bg` process ended while a child works, the export's close ok or refused.
    it.each<[string, SessionFile["close"]]>([
      ["refused", { ok: false, blockers: ["not-done"] }],
      ["ok", { ok: true, blockers: [] }],
    ])("keeps the events of an orchestrator ended with its close %s and sends them through its resume", async (_, close) => {
      // Arrange
      const { orchestrator, child, watch } = await start("working");
      ctx.seed.session({ ...orchestrator, status: "ended", close, current: { ...orchestrator.current!, phase: "turn-ended" } });

      // Act
      move(child, "awaiting-answer");
      await watch.tick();
      const queuedWhileEnded = await queued();
      await resumed();
      await drained();

      // Assert
      expect(queuedWhileEnded[ORCHESTRATOR_ID]).toHaveLength(1);
      expect(ctx.resumes[0]!.prompt).toContain(`1. Child ${CHILD_ID} · state awaiting-answer`);
    });

    // `session` BR-41: an event that asks nothing of the orchestrator never wakes it.
    it("queues nothing for a turn ended with no question nor recap, nor a « Job done » with no question, next step nor chained work", async () => {
      // Arrange
      const { child, watch } = await start("turn-ended");

      // Act
      const ended = move(child, "turn-ended", { question: null, recap: null });
      await watch.tick();
      move(ended, "job-done", { question: null, recap: { text: "Tag ajouté" }, next: [] });
      await watch.tick();

      // Assert
      expect(await queued()).toEqual({});
      expect(ctx.resumes).toHaveLength(0);
    });

    it("queues an end once per run, a state left and entered again in the same run giving no second event", async () => {
      // Arrange
      const { child, watch } = await start("working");
      const next = [{ text: "Corriger", prompt: "/selo-flow:pilot fix" }];

      // Act
      const done = move(child, "job-done", { next });
      await watch.tick();
      const back = move(done, "working");
      await watch.tick();
      const again = move(back, "job-done", { next });
      await watch.tick();
      const sameRun = await queued();
      const resumedRun = move(again, "working", { id: "run-2" });
      await watch.tick();
      move(resumedRun, "job-done", { next });
      await watch.tick();

      // Assert
      expect(sameRun[ORCHESTRATOR_ID]).toHaveLength(1);
      expect((await queued())[ORCHESTRATOR_ID]).toHaveLength(2);
    });

    it("gives each event the child's commits and next step, so that the orchestrator reads no conversation", async () => {
      // Arrange
      const { child, watch } = await start("turn-ended");

      // Act
      move(child, "job-done", { commits: [{ sha: "a1b2c3d4e5f6", subject: "feat(home): tag" }], next: [{ text: "Corriger", prompt: "/selo-flow:pilot fix findings" }] });
      await watch.tick();
      await resumed();

      // Assert
      const prompt = ctx.resumes[0]!.prompt;
      expect(prompt).toContain("never read the child's conversation for it");
      expect(prompt).toContain("   Commits: a1b2c3d4 feat(home): tag");
      expect(prompt).toContain("   Next step: /selo-flow:pilot fix findings");
    });
  });

  // `session` BR-71: a work chained after a child, held by Selo Ops and sent with that child's end.
  // `session` BR-116: a run the usage limit stopped, whose session waits for the reset.
  const cutByLimit = (): Partial<ExportRun> => ({ error: "rate_limit", updatedAt: ctx.clock.now().toISOString() });

  describe("a child waiting for the quota's reset (`session` BR-116)", () => {
    it("gives its orchestrator no event before the person gives up its resume", async () => {
      // Arrange
      const { child, watch } = await start("working");
      move(child, "stopped", cutByLimit());
      await watch.tick();
      const during = await queued();

      // Act
      await request(ctx.app).delete(`/v1/sessions/${CHILD_ID}/quota-wait`).expect(204);
      await watch.tick();

      // Assert
      expect(during).toEqual({});
      expect((await queued())[ORCHESTRATOR_ID]).toEqual([expect.objectContaining({ sessionId: CHILD_ID, state: "stopped" })]);
    });

    it("keeps the work chained after it", async () => {
      // Arrange
      const { child, watch } = await start("working");
      await request(ctx.app).post(`/v1/sessions/${ORCHESTRATOR_ID}/chained`).send({ afterSessionId: CHILD_ID, work: "Ajoute le filtre" }).expect(202);

      // Act
      move(child, "stopped", cutByLimit());
      await watch.tick();

      // Assert
      const [row] = await ctx.db.select().from(appSettings).where(eq(appSettings.key, "orchestratorChains"));
      expect(row?.value).toEqual({ [ORCHESTRATOR_ID]: [expect.objectContaining({ afterSessionId: CHILD_ID })] });
      expect(await queued()).toEqual({});
    });

    it("keeps the events of an orchestrator waiting itself until it is resumed", async () => {
      // Arrange
      const { orchestrator, child, watch } = await start("working");
      move(orchestrator, "stopped", cutByLimit());

      // Act
      move(child, "awaiting-answer");
      await watch.tick();
      await watch.tick();

      // Assert
      expect((await queued())[ORCHESTRATOR_ID]).toHaveLength(1);
      expect(ctx.resumes).toEqual([]);
    });
  });

  describe("POST /v1/sessions/:id/chained", () => {
    const chain = (body: object, id = ORCHESTRATOR_ID) => request(ctx.app).post(`/v1/sessions/${id}/chained`).send(body);
    const chains = async () => {
      const [row] = await ctx.db.select().from(appSettings).where(eq(appSettings.key, "orchestratorChains"));
      return (row?.value ?? {}) as Record<string, { afterSessionId: string; work: string }[]>;
    };

    it("sends the chained work with the child's « Job done », which wakes the orchestrator for it alone, then forgets it", async () => {
      // Arrange
      const { child, watch } = await start("turn-ended");
      await chain({ afterSessionId: CHILD_ID, work: "Ajoute le filtre par tag" }).expect(202);

      // Act
      move(child, "job-done", { recap: { text: "Tag ajouté" }, next: [] });
      await watch.tick();
      await resumed();
      await drained();

      // Assert
      expect(ctx.resumes[0]!.prompt).toContain(`1. Child ${CHILD_ID} · state job-done`);
      expect(ctx.resumes[0]!.prompt).toContain("   Chained after this child, launch it now as your first rule says: Ajoute le filtre par tag");
      expect(await chains()).toEqual({});
    });

    it("gives the chained work back with the child's failure, sent once for that run", async () => {
      // Arrange
      const { child, watch } = await start("working");
      await chain({ afterSessionId: CHILD_ID, work: "Ajoute le filtre" }).expect(202);

      // Act
      const failed = move(child, "stopped", { error: "API Error: overloaded" });
      await watch.tick();
      const back = move(failed, "working", { error: null });
      await watch.tick();
      move(back, "stopped", { error: "API Error: overloaded" });
      await watch.tick();

      // Assert
      const events = (await queued())[ORCHESTRATOR_ID] ?? [];
      expect(events).toEqual([expect.objectContaining({ sessionId: CHILD_ID, state: "stopped", chained: ["Ajoute le filtre"] })]);
      expect(await chains()).toEqual({});
    });

    it("gives the work back at once when the child already ended, its end gone by", async () => {
      // Arrange
      const { child, watch } = await start("working");
      move(child, "job-done", { recap: { text: "Tag ajouté" }, next: [] });
      await watch.tick();

      // Act
      await chain({ afterSessionId: CHILD_ID, work: "Ajoute le filtre" }).expect(202);

      // Assert
      expect((await queued())[ORCHESTRATOR_ID]).toEqual([expect.objectContaining({ sessionId: CHILD_ID, state: "job-done", chained: ["Ajoute le filtre"] })]);
      expect(await chains()).toEqual({});
    });

    it("gives the work back once the child is stopped by Selo Ops or the person, no end following", async () => {
      // Arrange
      const { watch } = await start("working");
      await chain({ afterSessionId: CHILD_ID, work: "Ajoute le filtre" }).expect(202);

      // Act
      await request(ctx.app).post(`/v1/sessions/${CHILD_ID}/stop`).expect(204);
      await watch.tick();

      // Assert
      expect((await queued())[ORCHESTRATOR_ID]).toEqual([expect.objectContaining({ sessionId: CHILD_ID, state: "stopped", chained: ["Ajoute le filtre"] })]);
      expect(await chains()).toEqual({});
    });

    it("refuses a session that is no orchestrator, and a session that is not its child", async () => {
      // Arrange
      await start("turn-ended");
      await launchAs(OTHER_ID, {});
      file(OTHER_ID, "working");

      // Act
      const notOrchestrator = await chain({ afterSessionId: CHILD_ID, work: "Suite" }, CHILD_ID);
      const notChild = await chain({ afterSessionId: OTHER_ID, work: "Suite" });
      const blank = await chain({ afterSessionId: CHILD_ID, work: "  " });

      // Assert
      expect(notOrchestrator.status).toBe(409);
      expect(notOrchestrator.body.code).toBe("not_an_orchestrator");
      expect(notChild.status).toBe(409);
      expect(notChild.body.code).toBe("not_a_child");
      expect(blank.status).toBe(400);
      expect(await chains()).toEqual({});
    });
  });

  // `session` BR-78, ticket #233: one queue per spec sheet, held by an open work until it is registered in « File de merge ».
  describe("a launch's touches", () => {
    const WORKTREE = "tag-filter";
    const worktree = () => `${root}/.claude/worktrees/${WORKTREE}`;
    const chains = async () => {
      const [row] = await ctx.db.select().from(appSettings).where(eq(appSettings.key, "orchestratorChains"));
      return (row?.value ?? {}) as Record<string, { afterSessionId: string; work: string; touches?: string[] }[]>;
    };
    // The landing entry selo wrote for the child's worktree (`project` BR-07), with git's own record of that worktree.
    const entry = (status = "ready", sha = "a1b2c3d") => {
      mkdirSync(join(root, ".git", "worktrees", WORKTREE), { recursive: true });
      writeFileSync(join(root, ".git", "worktrees", WORKTREE, "gitdir"), `${worktree()}/.git\n`);
      mkdirSync(join(root, ".git", "selo", "landings"), { recursive: true });
      writeFileSync(join(root, ".git", "selo", "landings", `${WORKTREE}.json`), JSON.stringify({ worktree: WORKTREE, path: worktree(), branch: WORKTREE, baseBranch: "main", sha, subject: "feat(home): tag filter", body: "", files: ["src/a.ts"], changelog: null, blueprint: null, readyAt: "2026-01-01T10:00:00.000Z", status, reason: status === "failed" ? "conflict" : null }));
    };
    // The next session started is OTHER_ID.
    const answerNext = () => ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-8e1d", sessionId: OTHER_ID }));
    // The orchestrator with one child working in its worktree, launched touching `home` and `todo`.
    const holding = async () => {
      await launchOrchestrator().expect(201);
      await launchAs(CHILD_ID, { parentSessionId: ORCHESTRATOR_ID, touches: ["home", "todo"] });
      file(ORCHESTRATOR_ID, "turn-ended");
      const child = file(CHILD_ID, "working", {}, { root: worktree(), repo: `${root}/.git` });
      const watch = ctx.watch();
      await watch.tick();
      return { child, watch };
    };
    const second = (extra: object = {}) => launch({ parentSessionId: ORCHESTRATOR_ID, command: "/selo-flow:pilot Trie les tags --worktree --questions none", title: "Trie les tags", touches: ["todo"], ...extra });

    it("queues a launch whose sheet an open child holds, behind that child, starting nothing", async () => {
      // Arrange
      await holding();

      // Act
      const res = await second({ effort: "high" }).expect(202);

      // Assert
      expect(res.body).toMatchObject({ id: null, sessionId: null, queuedAfter: CHILD_ID });
      expect(ctx.launches).toHaveLength(2);
      const [held] = (await chains())[ORCHESTRATOR_ID] ?? [];
      expect(held).toMatchObject({ afterSessionId: CHILD_ID, touches: ["todo"] });
      expect(JSON.parse(held!.work.replace(/^launch_child /, ""))).toEqual({ projectId: rootKeyOf(root), folder: root, command: "/selo-flow:pilot Trie les tags --worktree --questions none", title: "Trie les tags", isAutoMode: true, effort: "high", touches: ["todo"] });
    });

    it.each([
      ["disjoint sheets", { touches: ["stats"] }],
      ["no sheet declared", { touches: undefined }],
      ["a follow-up in the holder's own worktree", { command: `/selo-flow:pilot Suite des tags --worktree ${WORKTREE} --questions none` }],
    ])("starts a launch at once with %s", async (_, extra) => {
      // Arrange
      await holding();

      // Act
      await second(extra).expect(201);

      // Assert
      expect(ctx.launches).toHaveLength(3);
      expect(await chains()).toEqual({});
    });

    it("refuses sheet_held a launch held with no orchestrator to take it back, starting nothing", async () => {
      // Arrange
      await holding();

      // Act
      const res = await second({ parentSessionId: undefined }).expect(409);

      // Assert
      expect(res.body.code).toBe("sheet_held");
      expect(res.body.detail).toContain(CHILD_ID);
      expect(ctx.launches).toHaveLength(2);
    });

    it("keeps its sheets while it waits for the quota's reset (`session` BR-116)", async () => {
      // Arrange
      const { child, watch } = await holding();
      move(child, "stopped", cutByLimit());
      await watch.tick();

      // Act
      const res = await second().expect(202);

      // Assert
      expect(res.body.queuedAfter).toBe(CHILD_ID);
      expect(ctx.launches).toHaveLength(2);
    });

    it("starts the held launch itself once its holder ended with nothing to land, its arguments whole, telling the orchestrator nothing", async () => {
      // Arrange
      const { child, watch } = await holding();
      await second({ effort: "high", name: "Tri" }).expect(202);
      answerNext();

      // Act
      move(child, "job-done", { recap: { text: "Tag ajouté" }, next: [] });
      await watch.tick();
      await vi.waitFor(async () => expect(await chains()).toEqual({}));

      // Assert
      expect(ctx.launches).toHaveLength(3);
      expect(ctx.launches[2]).toMatchObject({ cwd: root, command: "/selo-flow:pilot Trie les tags --worktree --questions none", effort: "high" });
      expect(await ctx.db.select().from(sessionParents).where(eq(sessionParents.sessionId, OTHER_ID))).toEqual([expect.objectContaining({ parentId: ORCHESTRATOR_ID, how: "named" })]);
      expect(await queued()).toEqual({});
    });

    it.each(["ready", "failed"])("starts the held launch as soon as its holder's work is registered in « File de merge » (%s), holding none for it", async (status) => {
      // Arrange
      const { child, watch } = await holding();
      await second().expect(202);
      answerNext();
      entry(status);
      move(child, "turn-ended", { recap: { text: "Tag ajouté" } });

      // Act
      await watch.tick();
      await vi.waitFor(async () => expect(await chains()).toEqual({}));

      // Assert
      expect(ctx.launches).toHaveLength(3);
    });

    it("holds its sheets again while a correction runs after « Prêt », until it is registered again (`session` BR-92)", async () => {
      // Arrange
      const { child, watch } = await holding();
      entry();
      const done = move(child, "job-done", { recap: { text: "Tag ajouté" }, next: [] });
      await watch.tick();
      const correcting = move(done, "working", { id: "run-correction" });

      // Act
      const held = await second();
      await watch.tick();
      const whileCorrected = await chains();
      answerNext();
      entry("ready", "b2c3d4e");
      move(correcting, "turn-ended", { id: "run-correction", recap: { text: "Corrigé" } });
      await watch.tick();
      await vi.waitFor(async () => expect(await chains()).toEqual({}));

      // Assert
      expect(held.status).toBe(202);
      expect(whileCorrected[ORCHESTRATOR_ID]).toHaveLength(1);
      expect(ctx.launches).toHaveLength(3);
    });

    it("starts the oldest of two launches held on one sheet, the other then held behind it with no event", async () => {
      // Arrange
      const { child, watch } = await holding();
      await second().expect(202);
      ctx.clock.set(new Date(ctx.clock.now().getTime() + 1_000).toISOString());
      await second({ command: "/selo-flow:pilot Colorie les tags --worktree --questions none", title: "Colorie les tags" }).expect(202);
      answerNext();

      // Act
      move(child, "job-done", { recap: { text: "Tag ajouté" }, next: [] });
      await watch.tick();
      await vi.waitFor(async () => expect((await chains())[ORCHESTRATOR_ID]).toEqual([expect.objectContaining({ afterSessionId: OTHER_ID })]));

      // Assert
      expect(ctx.launches.slice(2).map((l) => l.command)).toEqual(["/selo-flow:pilot Trie les tags --worktree --questions none"]);
      expect((await chains())[ORCHESTRATOR_ID]![0]!.work).toContain("Colorie les tags");
      expect(await queued()).toEqual({});
    });

    it("gives a held launch whose start is refused back once, with the reason, and starts it no more", async () => {
      // Arrange
      const { child, watch } = await holding();
      await second().expect(202);
      ctx.answerLaunch(() => Promise.reject(new LaunchError("launch-failed", "disk full")));

      // Act
      move(child, "job-done", { recap: { text: "Tag ajouté" }, next: [] });
      await watch.tick();
      await vi.waitFor(async () => expect(await chains()).toEqual({}));
      const events = (await queued())[ORCHESTRATOR_ID] ?? [];
      await watch.tick();

      // Assert
      expect(events).toEqual([expect.objectContaining({ sessionId: CHILD_ID, state: "job-done", chained: [expect.stringContaining('launch_child {"projectId"')], refusal: expect.stringContaining("disk full") })]);
      expect(ctx.launches).toHaveLength(3);
    });

    it("gives a held launch whose start Selo Ops was stopped in the middle of back after its restart, never starting it twice", async () => {
      // Arrange
      const { child, watch } = await holding();
      await second().expect(202);
      let cut = () => undefined as void;
      ctx.answerLaunch(() => new Promise((_, reject) => (cut = () => reject(new LaunchError("launch-failed")))));
      move(child, "job-done", { recap: { text: "Tag ajouté" }, next: [] });
      await watch.tick();
      await vi.waitFor(() => expect(ctx.launches).toHaveLength(3));
      answerNext();

      // Act
      const restarted = ctx.restartedWatch();
      await restarted.tick();
      await vi.waitFor(async () => expect(await chains()).toEqual({}));
      const events = (await queued())[ORCHESTRATOR_ID] ?? [];
      await restarted.tick();
      cut();

      // Assert
      expect(events).toEqual([expect.objectContaining({ sessionId: CHILD_ID, chained: [expect.stringContaining("Trie les tags")], refusal: expect.stringContaining("interrupted"), isMaybeStarted: true })]);
      expect(ctx.launches).toHaveLength(3);
    });

    it("gives a held launch whose start timed out back as one that may have started", async () => {
      // Arrange
      const { child, watch } = await holding();
      await second().expect(202);
      ctx.answerLaunch(() => Promise.reject(new LaunchError("timeout")));

      // Act
      move(child, "job-done", { recap: { text: "Tag ajouté" }, next: [] });
      await watch.tick();
      await vi.waitFor(async () => expect(await chains()).toEqual({}));

      // Assert
      expect((await queued())[ORCHESTRATOR_ID]).toEqual([expect.objectContaining({ refusal: expect.stringContaining("launch_timeout"), isMaybeStarted: true })]);
    });

    it("starts the held launch once its holder's correction ended its turn, its work landed meanwhile", async () => {
      // Arrange
      const { child, watch } = await holding();
      entry();
      const done = move(child, "job-done", { recap: { text: "Tag ajouté" }, next: [] });
      await watch.tick();
      const later = move(done, "working", { id: "run-later" });
      await second().expect(202);
      await watch.tick();
      const whileWorking = await chains();
      answerNext();

      // Act
      rmSync(join(root, ".git", "selo", "landings", `${WORKTREE}.json`));
      move(later, "turn-ended", { id: "run-later", recap: { text: "Répondu" } });
      await watch.tick();
      await vi.waitFor(async () => expect(await chains()).toEqual({}));

      // Assert
      expect(whileWorking[ORCHESTRATOR_ID]).toHaveLength(1);
      expect(ctx.launches).toHaveLength(3);
    });

    it.each<[string, () => Promise<unknown>, () => Promise<unknown>]>([
      [
        "« Lancer les sessions en CLI » is off",
        () => request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: false } }).expect(200),
        () => request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200),
      ],
      [
        "its dev agent is switched off",
        () => ctx.db.insert(appSettings).values([{ key: "devAgents", value: { [rootKeyOf(root)]: { sessionId: ORCHESTRATOR_ID, predecessors: [] } } }, { key: "disabledAgents", value: { [rootKeyOf(root)]: ["devAgent"] } }]),
        () => ctx.db.delete(appSettings).where(eq(appSettings.key, "disabledAgents")),
      ],
      [
        "its orchestrator is « En pause »",
        async () => ctx.db.insert(sessionStops).values({ sessionId: ORCHESTRATOR_ID, runId: (await list()).find((s) => s.id === ORCHESTRATOR_ID)!.runId, stoppedAt: ctx.clock.now(), isBeforeReply: false, reason: null }),
        () => ctx.db.delete(sessionStops),
      ],
    ])("keeps the launch held while %s, never given back, and starts it after", async (_, forbid, allow) => {
      // Arrange
      const { child, watch } = await holding();
      await second().expect(202);
      answerNext();
      await forbid();
      move(child, "job-done", { recap: { text: "Tag ajouté" }, next: [] });

      // Act
      await watch.tick();
      await watch.tick();
      const [kept, launches, events] = [await chains(), ctx.launches.length, await queued()];
      await allow();
      await watch.tick();
      await vi.waitFor(async () => expect(await chains()).toEqual({}));

      // Assert
      expect(kept[ORCHESTRATOR_ID]).toHaveLength(1);
      expect(launches).toBe(2);
      expect(events).toEqual({});
      expect(ctx.launches).toHaveLength(3);
    });

    it("forgets a launch held for an orchestrator archived, starting nothing", async () => {
      // Arrange
      const { child, watch } = await holding();
      await second().expect(202);
      await ctx.db.insert(sessionArchives).values({ sessionId: ORCHESTRATOR_ID, runId: (await list()).find((s) => s.id === ORCHESTRATOR_ID)!.runId, archivedAt: ctx.clock.now() });

      // Act
      move(child, "job-done", { recap: { text: "Tag ajouté" }, next: [] });
      await watch.tick();

      // Assert
      expect(await chains()).toEqual({});
      expect(ctx.launches).toHaveLength(2);
    });

    it("replaces the launch held for a ticket by its second one", async () => {
      // Arrange
      await holding();
      await second({ ticketId: 7 }).expect(202);

      // Act
      await second({ ticketId: 7, title: "Trie mieux les tags" }).expect(202);
      await second({ ticketId: 8 }).expect(202);

      // Assert
      const works = (await chains())[ORCHESTRATOR_ID]!.map((c) => c.work);
      expect(works).toHaveLength(2);
      expect(works[0]).toContain("Trie mieux les tags");
      expect(works[1]).toContain('"ticketId":8');
    });

    describe("a part of a sheet", () => {
      beforeEach(() => {
        mkdirSync(join(root, ".planning", "pages"), { recursive: true });
        writeFileSync(join(root, ".planning", "pages", "home.md"), "# Home\n\nRoute: `/`\n\n## List head\n\n- **FR-01** — The count.\n\n## Détail\n\n- **FR-02** — The tag.\n");
      });
      const holdingPart = async (touch: string) => {
        await launchOrchestrator().expect(201);
        await launchAs(CHILD_ID, { parentSessionId: ORCHESTRATOR_ID, touches: [touch] });
        file(CHILD_ID, "working");
      };

      it("starts a launch on another zone at once, and holds one on an FR of the zone held", async () => {
        // Arrange
        await holdingPart("home#detail");

        // Act
        const sameZone = await second({ touches: ["home#FR-02"] });
        const otherZone = await second({ touches: ["home#list-head"] });

        // Assert
        expect([sameZone.status, otherZone.status]).toEqual([202, 201]);
      });

      it.each(["home#nowhere", "home#FR-99", "stats#detail"])("refuses sheet_part_unknown %s, which the sheet has not, starting nothing", async (touch) => {
        // Arrange
        await launchOrchestrator().expect(201);

        // Act
        const res = await second({ touches: [touch] });

        // Assert
        expect([res.status, res.body.code]).toEqual([400, "sheet_part_unknown"]);
        expect(ctx.launches).toHaveLength(1);
      });
    });

    it("starts one of two launches sent at once on the same sheet and holds the other behind it", async () => {
      // Arrange
      await launchOrchestrator().expect(201);
      file(ORCHESTRATOR_ID, "turn-ended");
      let n = 0;
      const ids = [CHILD_ID, OTHER_ID];
      ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: `bg-${String(n)}`, sessionId: ids[n++] ?? null }));
      const launching = () => launch({ parentSessionId: ORCHESTRATOR_ID, touches: ["home"] }).then((r) => r);

      // Act
      const [first, other] = await Promise.all([launching(), launching()]);

      // Assert
      expect([first.status, other.status].sort()).toEqual([201, 202]);
      expect(ctx.launches).toHaveLength(2);
    });

    it("never lets an orchestrator hold the sheets its own launch declares", async () => {
      // Arrange
      await launch({ command: "Prépare la version 2.4", title: "Prépare la version 2.4", isOrchestrator: true, touches: ["todo"] }).expect(201);
      file(ORCHESTRATOR_ID, "working");

      // Act / Assert
      await launchAs(CHILD_ID, { parentSessionId: ORCHESTRATOR_ID, touches: ["todo"] });
    });

    it("starts the held launch once its holder is archived with nothing to land", async () => {
      // Arrange
      const { watch } = await holding();
      await second().expect(202);
      answerNext();

      // Act
      await request(ctx.app).put(`/v1/sessions/${CHILD_ID}/archive`).expect(204);
      await watch.tick();
      await vi.waitFor(async () => expect(await chains()).toEqual({}));

      // Assert
      expect(ctx.launches).toHaveLength(3);
      expect(await queued()).toEqual({});
    });
  });

  // `session` BR-48: the question an orchestrator relays from its events goes once the person answered the child itself.
  describe("a child's question relayed by its orchestrator", () => {
    // The child asked, its event sent; the orchestrator's events turn ends relaying the question (or `request` given).
    const relayed = async (request = `${EVENTS_TITLE}\n\nSelo Ops' events`) => {
      const { orchestrator, child, watch } = await start("turn-ended");
      const asked = move(child, "awaiting-answer", { question: "Quel nom ?" });
      await watch.tick();
      await resumed();
      await drained();
      await vi.waitFor(async () => {
        const [row] = await ctx.db.select().from(appSettings).where(eq(appSettings.key, "orchestratorRelays"));
        expect(row?.value).toEqual({ [ORCHESTRATOR_ID]: [CHILD_ID] });
      });
      move(orchestrator, "awaiting-answer", { id: "events-run", request, question: "L'enfant demande : quel nom ?" });
      return asked;
    };

    it("clears the orchestrator's question once the child is answered, « En cours » while the child works, and resumable", async () => {
      // Arrange
      const asked = await relayed();

      // Act
      move(asked, "working", { id: "child-again", question: null });
      const orchestrator = (await list()).find((s) => s.id === ORCHESTRATOR_ID);

      // Assert
      expect(orchestrator).toMatchObject({ state: "working", question: null, canReply: true });
    });

    it("ends the turn of an orchestrator « Attend ta réponse » by its process alone once the child is answered and closed", async () => {
      // Arrange: the hook missed the relayed question, the run stays working and Claude Code says it waits (BR-17).
      const asked = await relayed();
      file(ORCHESTRATOR_ID, "working", { id: "events-run", request: `${EVENTS_TITLE}\n\nSelo Ops' events`, question: null });
      ctx.seed.running(buildRunningStatusFile({ sessionId: ORCHESTRATOR_ID, cwd: root, kind: "bg", jobId: "bg-1234", status: "waiting", waitingFor: "input needed" }));
      const before = (await list()).find((s) => s.id === ORCHESTRATOR_ID);

      // Act
      ctx.seed.session({ ...move(asked, "job-done", { id: "child-again", question: null }), status: "ended", close: { ok: true, blockers: [] } });
      const orchestrator = (await list()).find((s) => s.id === ORCHESTRATOR_ID);

      // Assert
      expect(before).toMatchObject({ state: "awaiting-answer" });
      expect(orchestrator).toMatchObject({ state: "turn-ended", question: null });
    });

    it("keeps the orchestrator's question while the child still waits, the orchestrator taking the person's reply", async () => {
      // Arrange
      await relayed();

      // Act
      const orchestrator = (await list()).find((s) => s.id === ORCHESTRATOR_ID);

      // Assert: its turn ended on a question in its text (`session` BR-28).
      expect(orchestrator).toMatchObject({ state: "awaiting-answer", question: "L'enfant demande : quel nom ?", canReply: true });
    });

    it("clears the orchestrator's question once the waiting child is archived", async () => {
      // Arrange
      await relayed();

      // Act
      await request(ctx.app).put(`/v1/sessions/${CHILD_ID}/archive`).expect(204);
      const orchestrator = (await list()).find((s) => s.id === ORCHESTRATOR_ID);

      // Assert
      expect(orchestrator).toMatchObject({ state: "turn-ended", question: null, canReply: true });
    });

    it("keeps a question the orchestrator asks in a turn resuming it as an agent switched on again", async () => {
      // Arrange
      const asked = await relayed(AGENT_RESUME_TITLE);

      // Act
      move(asked, "working", { id: "child-again", question: null });
      const orchestrator = (await list()).find((s) => s.id === ORCHESTRATOR_ID);

      // Assert
      expect(orchestrator).toMatchObject({ state: "awaiting-answer", question: "L'enfant demande : quel nom ?" });
    });

    it("clears the orchestrator's question relaying a grandchild's once the grandchild is answered, its child's event « Tour terminé »", async () => {
      // Arrange: the grandchild asks, its parent ends its turn relaying it, that event goes to the orchestrator.
      const { orchestrator, child, watch } = await start("turn-ended");
      await launchAs(GRANDCHILD_ID, { parentSessionId: CHILD_ID });
      const grandchild = file(GRANDCHILD_ID, "awaiting-answer", { question: "Quel nom ?" });
      move(child, "turn-ended", { recap: { text: "Le petit-enfant demande : quel nom ?" } });
      await watch.tick();
      await resumed();
      await drained();
      await vi.waitFor(async () => {
        const [row] = await ctx.db.select().from(appSettings).where(eq(appSettings.key, "orchestratorRelays"));
        expect(row?.value).toEqual({ [ORCHESTRATOR_ID]: [GRANDCHILD_ID] });
      });
      move(orchestrator, "awaiting-answer", { id: "events-run", request: `${EVENTS_TITLE}\n\nSelo Ops' events`, question: "Le petit-enfant demande : quel nom ?" });

      // Act
      move(grandchild, "working", { id: "grandchild-again", question: null });
      const shown = (await list()).find((s) => s.id === ORCHESTRATOR_ID);

      // Assert
      expect(shown).toMatchObject({ state: "turn-ended", question: null });
    });

    it("keeps a question the orchestrator asks in a turn of the person's", async () => {
      // Arrange
      const asked = await relayed("Et la suite ?");

      // Act
      move(asked, "working", { id: "child-again", question: null });
      const orchestrator = (await list()).find((s) => s.id === ORCHESTRATOR_ID);

      // Assert
      expect(orchestrator).toMatchObject({ state: "awaiting-answer", question: "L'enfant demande : quel nom ?" });
    });

    // The orchestrator relays the child's question through its own question tool: its hook holds a wait (BR-31).
    describe("through its own question tool", () => {
      const RELAY_QUESTION = "L'enfant demande : quel nom ?";
      const relayQuestion = { question: RELAY_QUESTION, header: "Nom", options: [{ label: "Atlas", description: null }, { label: "Orion", description: null }], multiSelect: false };
      const toolWait = (extra: Partial<PendingFile> = {}) => {
        const wait = buildPendingFile({ sessionId: ORCHESTRATOR_ID, questions: [relayQuestion], ...extra });
        ctx.seed.pending(wait);
        return wait;
      };
      // The orchestrator's wait, seen by a read of Selo Ops while the child still waits.
      const relayedByTool = async (request?: string, extra: Partial<PendingFile> = {}) => {
        const asked = await relayed(request);
        const wait = toolWait(extra);
        await list();
        return { asked, wait };
      };
      const answered = (asked: SessionFile) => move(asked, "working", { id: "child-again", question: null });

      it("answers the orchestrator's relayed wait once the person answered the child in Claude Code, « En cours » while the child works", async () => {
        // Arrange
        const { asked, wait } = await relayedByTool();
        const before = (await list()).find((s) => s.id === ORCHESTRATOR_ID);

        // Act
        answered(asked);
        const orchestrator = (await list()).find((s) => s.id === ORCHESTRATOR_ID);

        // Assert
        expect(before).toMatchObject({ state: "awaiting-answer", waits: [expect.objectContaining({ stamp: wait.stamp, isWaiting: true })] });
        expect(ctx.written.answer(wait.stamp)).toEqual({ stamp: wait.stamp, answers: { [RELAY_QUESTION]: expect.stringContaining("answered in the child") } });
        expect(orchestrator).toMatchObject({ state: "working", waits: [], question: null, canReply: true });
      });

      it("tells the orchestrator the answer the person gave the child through Selo Ops", async () => {
        // Arrange
        const { asked, wait } = await relayedByTool();
        const childWait = buildPendingFile({ sessionId: CHILD_ID, questions: [{ question: "Quel nom ?", header: "Nom", options: [{ label: "Atlas", description: null }], multiSelect: false }] });
        ctx.seed.pending(childWait);

        // Act
        await request(ctx.app).post(`/v1/sessions/${CHILD_ID}/waits/${childWait.stamp}/answer`).send({ answers: { "Quel nom ?": "Atlas" } }).expect(204);
        answered(asked);
        await list();

        // Assert
        expect(ctx.written.answer(wait.stamp)).toEqual({ stamp: wait.stamp, answers: { [RELAY_QUESTION]: expect.stringContaining("« Quel nom ? » → « Atlas »") } });
      });

      it("gives every question of the wait, a multi-select one included, the free text", async () => {
        // Arrange
        const second = { question: "Quelles étiquettes ?", header: "Tags", options: [{ label: "a", description: null }, { label: "b", description: null }], multiSelect: true };
        const { asked, wait } = await relayedByTool(undefined, { questions: [relayQuestion, second] });

        // Act
        answered(asked);
        await list();

        // Assert
        const text = expect.stringContaining("answered in the child");
        expect(ctx.written.answer(wait.stamp)).toEqual({ stamp: wait.stamp, answers: { [RELAY_QUESTION]: text, "Quelles étiquettes ?": text } });
      });

      it("answers the wait once, never over an answer written since", async () => {
        // Arrange
        const { asked, wait } = await relayedByTool();
        answered(asked);
        await list();
        const since = JSON.stringify({ stamp: wait.stamp, answers: { [RELAY_QUESTION]: "Orion" } });

        // Act
        ctx.seed.answer(wait.stamp, since);
        await list();

        // Assert
        expect(ctx.written.answer(wait.stamp)).toEqual(JSON.parse(since));
      });

      it("leaves the person's own answer to the orchestrator, relayed to the child, as it is", async () => {
        // Arrange
        const { asked, wait } = await relayedByTool();
        const person = JSON.stringify({ stamp: wait.stamp, answers: { [RELAY_QUESTION]: "Orion" } });

        // Act
        ctx.seed.answer(wait.stamp, person);
        answered(asked);
        await list();

        // Assert
        expect(ctx.written.answer(wait.stamp)).toEqual(JSON.parse(person));
      });

      it("leaves a wait the orchestrator asks after its children were answered", async () => {
        // Arrange
        const asked = await relayed();
        answered(asked);
        await list();

        // Act
        const wait = toolWait();
        const orchestrator = (await list()).find((s) => s.id === ORCHESTRATOR_ID);

        // Assert
        expect(ctx.written.answer(wait.stamp)).toBeNull();
        expect(orchestrator).toMatchObject({ state: "awaiting-answer" });
      });

      it("leaves the orchestrator's wait while the child still waits", async () => {
        // Arrange
        const { wait } = await relayedByTool();

        // Act
        const orchestrator = (await list()).find((s) => s.id === ORCHESTRATOR_ID);

        // Assert
        expect(ctx.written.answer(wait.stamp)).toBeNull();
        expect(orchestrator).toMatchObject({ state: "awaiting-answer" });
      });

      it("leaves the orchestrator's wait while a second child it relayed still waits", async () => {
        // Arrange: two children ask, one events prompt relays both.
        const { orchestrator, child, watch } = await start("turn-ended");
        await launchAs(OTHER_ID, { parentSessionId: ORCHESTRATOR_ID });
        const other = file(OTHER_ID, "working");
        await watch.tick();
        const asked = move(child, "awaiting-answer", { question: "Quel nom ?" });
        move(other, "awaiting-answer", { question: "Quelle couleur ?" });
        await watch.tick();
        await resumed();
        await drained();
        await vi.waitFor(async () => {
          const [row] = await ctx.db.select().from(appSettings).where(eq(appSettings.key, "orchestratorRelays"));
          expect((row?.value as Record<string, string[]> | undefined)?.[ORCHESTRATOR_ID]?.sort()).toEqual([CHILD_ID, OTHER_ID].sort());
        });
        move(orchestrator, "awaiting-answer", { id: "events-run", request: `${EVENTS_TITLE}\n\nSelo Ops' events`, question: null });
        const wait = toolWait();
        await list();

        // Act
        answered(asked);
        const shown = (await list()).find((s) => s.id === ORCHESTRATOR_ID);

        // Assert
        expect(ctx.written.answer(wait.stamp)).toBeNull();
        expect(shown).toMatchObject({ state: "awaiting-answer" });
      });

      it("answers the orchestrator's wait relaying a grandchild's once the grandchild is answered", async () => {
        // Arrange
        const { orchestrator, child, watch } = await start("turn-ended");
        await launchAs(GRANDCHILD_ID, { parentSessionId: CHILD_ID });
        const grandchild = file(GRANDCHILD_ID, "awaiting-answer", { question: "Quel nom ?" });
        move(child, "turn-ended", { recap: { text: "Le petit-enfant demande : quel nom ?" } });
        await watch.tick();
        await resumed();
        await drained();
        await vi.waitFor(async () => {
          const [row] = await ctx.db.select().from(appSettings).where(eq(appSettings.key, "orchestratorRelays"));
          expect(row?.value).toEqual({ [ORCHESTRATOR_ID]: [GRANDCHILD_ID] });
        });
        move(orchestrator, "awaiting-answer", { id: "events-run", request: `${EVENTS_TITLE}\n\nSelo Ops' events`, question: null });
        const wait = toolWait();
        await list();

        // Act
        move(grandchild, "working", { id: "grandchild-again", question: null });
        await list();

        // Assert
        expect(ctx.written.answer(wait.stamp)).toEqual({ stamp: wait.stamp, answers: { [RELAY_QUESTION]: expect.stringContaining("answered in the child") } });
      });

      it("leaves a wait the orchestrator holds in a turn of the person's, its children answered", async () => {
        // Arrange
        const { asked, wait } = await relayedByTool("Et la suite ?");

        // Act
        answered(asked);
        const orchestrator = (await list()).find((s) => s.id === ORCHESTRATOR_ID);

        // Assert
        expect(ctx.written.answer(wait.stamp)).toBeNull();
        expect(orchestrator).toMatchObject({ state: "awaiting-answer" });
      });

      it("leaves a wait one of the orchestrator's subagents holds", async () => {
        // Arrange
        const { asked, wait } = await relayedByTool(undefined, { agentId: "agent-1" });

        // Act
        answered(asked);
        await list();

        // Assert
        expect(ctx.written.answer(wait.stamp)).toBeNull();
      });

      it("leaves a permission wait of the orchestrator", async () => {
        // Arrange
        const { asked, wait } = await relayedByTool(undefined, { kind: "permission", questions: undefined, toolName: "Bash", summary: "npm test" });

        // Act
        answered(asked);
        await list();

        // Assert
        expect(ctx.written.answer(wait.stamp)).toBeNull();
      });
    });
  });
});
