import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { LaunchError } from "../../src/features/launches/launches.launcher.js";
import { createSessionLinkRepository, createSessionParentRepository, createSessionStopRepository } from "../../src/features/sessions/sessions.repository.js";
import { createAppSettingsRepository } from "../../src/features/settings/settings.repository.js";
import { StopError } from "../../src/features/sessions/sessions.stopper.js";
import { sessionLinks, sessionStops } from "../../src/features/sessions/sessions.table.js";
import { sessionsListSchema, type SessionRow as Session } from "../../src/features/sessions/sessions.schema.js";
import type { ExportRun, SessionFile } from "../../src/features/sessions/sessions.export.js";
import { attachmentSchema } from "../../src/features/attachments/attachments.schema.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildPendingFile, buildRun, buildRunUsage, buildRunningStatusFile, buildTokens, buildSessionFile } from "../factories.js";
import { createTestContext } from "../setup.js";

// `session` BR-28, BR-29: a reply resumes an idle CLI session under its own id (a fake launcher and stopper here, never
// `claude`); its background process, when it still runs, is stopped first and must be gone before the resume.

const JOB_ID = "8a34d51d";
const NEW_JOB_ID = "bg-5678";
const BRIDGE_ID = "session_01XTz987cY1i7tcjHwQ7HizK";

describe("POST /v1/sessions/:id/reply", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    // The stop's end is polled 5 times every 10 ms here, instead of 200 times every 100 ms.
    ctx = await createTestContext({ replyStopPoll: { intervalMs: 10, attempts: 5 } });
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  const turnCliOn = async () => {
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
  };
  const only = async (): Promise<Session> => {
    const res = await request(ctx.app).get("/v1/sessions");
    expect(res.status).toBe(200);
    const { sessions } = sessionsListSchema.parse(res.body);
    expect(sessions).toHaveLength(1);
    return sessions[0]!;
  };
  // An open CLI session of the export whose process Claude Code already ended: its link kept, no status file.
  const seedIdle = async (phase: ExportRun["phase"] = "awaiting-commit", overrides: Parameters<typeof buildSessionFile>[0] = {}) => {
    const run = buildRun({ phase });
    const file = buildSessionFile({ current: run, ...overrides });
    ctx.seed.session(file);
    await createSessionLinkRepository(ctx.db).saveMany([{ sessionId: file.sessionId, origin: "cli", jobId: JOB_ID, bridgeSessionId: BRIDGE_ID, desktopSessionId: null }]);
    return { file, run };
  };
  // Its background process still runs: a live status file names the session.
  const seedRunning = (sessionId: string, overrides: Parameters<typeof buildRunningStatusFile>[0] = {}) =>
    ctx.seed.running(buildRunningStatusFile({ sessionId, kind: "bg", jobId: JOB_ID, bridgeSessionId: BRIDGE_ID, status: "idle", ...overrides }));
  const reply = (id: string, body: object) => request(ctx.app).post(`/v1/sessions/${id}/reply`).send(body);
  const codeOf = (res: request.Response) => (res.body as ProblemDetails).code;

  describe("GET /v1/sessions", () => {
    it.each([["awaiting-commit"], ["turn-ended"], ["job-done"], ["stopped"]] as const)("offers a reply to an open CLI session in state %s, with its run id", async (phase) => {
      // Arrange
      const { run } = await seedIdle(phase);

      // Act
      const session = await only();

      // Assert
      expect(session).toMatchObject({ canReply: true, runId: run.id });
    });

    it("offers none to a CLI session in state working", async () => {
      // Arrange
      await seedIdle("working");

      // Act / Assert
      expect((await only()).canReply).toBe(false);
    });

    it("offers a reply to a closed CLI session « Arrêtée » whose folder is there", async () => {
      // Arrange
      const { run } = await seedIdle("stopped", { status: "ended", root: ctx.code.folder("ledger-api") });

      // Act / Assert
      expect(await only()).toMatchObject({ state: "stopped", isClosed: true, canReply: true, runId: run.id });
    });

    it("offers none to a closed CLI session « Arrêtée » whose folder is gone", async () => {
      // Arrange
      await seedIdle("stopped", { status: "ended", root: `${ctx.code.dir}/gone-worktree` });

      // Act / Assert
      expect(await only()).toMatchObject({ state: "stopped", isClosed: true, canReply: false });
    });

    it("offers a reply to a CLI session whose turn ended on a question in its text, its process idle", async () => {
      // Arrange
      const { file, run } = await seedIdle("awaiting-answer");
      seedRunning(file.sessionId);

      // Act / Assert
      expect(await only()).toMatchObject({ state: "awaiting-answer", canReply: true, runId: run.id });
    });

    it("offers none while a question asked through the tool waits on its hook", async () => {
      // Arrange
      const { file } = await seedIdle("awaiting-answer");
      ctx.seed.pending(buildPendingFile({ sessionId: file.sessionId }));

      // Act / Assert
      expect(await only()).toMatchObject({ state: "awaiting-answer", canReply: false });
    });

    it.each([["awaiting-answer"], ["working"]] as const)("offers none to a run %s while Claude Code's question dialog waits", async (phase) => {
      // Arrange
      const { file } = await seedIdle(phase);
      seedRunning(file.sessionId, { status: "waiting", waitingFor: "input needed" });

      // Act / Assert
      expect(await only()).toMatchObject({ state: "awaiting-answer", canReply: false });
    });

    it("offers none to a session a live process holds outside the background (a terminal)", async () => {
      // Arrange
      const { file } = await seedIdle();
      seedRunning(file.sessionId, { kind: "interactive", jobId: null });

      // Act / Assert
      expect(await only()).toMatchObject({ origin: "cli", canReply: false });
    });

    it("offers a reply to a background session outside selo whose turn ended", async () => {
      // Arrange
      ctx.seed.running(buildRunningStatusFile({ kind: "bg", jobId: JOB_ID, status: "idle" }));

      // Act / Assert
      expect(await only()).toMatchObject({ isOutsideSelo: true, canReply: true });
    });
  });

  // `session` BR-54: why a session takes no reply, the first reason that holds.
  describe("replyBlock", () => {
    beforeEach(async () => {
      await turnCliOn();
    });

    // A session the export holds but no CLI started: the desktop app's (a link of origin `app`) or a terminal's (no link).
    const seedFree = async (phase: ExportRun["phase"], overrides: Parameters<typeof buildSessionFile>[0] = {}, origin: "app" | "terminal" = "terminal") => {
      const run = buildRun({ phase });
      const file = buildSessionFile({ current: run, ...overrides });
      ctx.seed.session(file);
      if (origin === "app") await createSessionLinkRepository(ctx.db).saveMany([{ sessionId: file.sessionId, origin: "app", jobId: null, bridgeSessionId: null, desktopSessionId: `local_${file.sessionId}` }]);
      return { file, run };
    };

    it("is held for an open terminal session its process still holds", async () => {
      // Arrange
      const { file } = await seedFree("turn-ended");
      seedRunning(file.sessionId, { kind: "interactive", jobId: null });

      // Act / Assert
      expect(await only()).toMatchObject({ canReply: false, replyBlock: "held" });
    });

    it("is null for a closed terminal session whose folder is there", async () => {
      // Arrange
      await seedFree("turn-ended", { status: "ended", root: ctx.code.folder("ledger-api") });

      // Act / Assert
      expect(await only()).toMatchObject({ isClosed: true, origin: null, canReply: true, replyBlock: null });
    });

    it("is gone for a closed terminal session whose folder is gone", async () => {
      // Arrange
      await seedFree("turn-ended", { status: "ended", root: `${ctx.code.dir}/gone-worktree` });

      // Act / Assert
      expect(await only()).toMatchObject({ canReply: false, replyBlock: "gone" });
    });

    it("is null for a closed desktop app session whose folder is there", async () => {
      // Arrange
      await seedFree("awaiting-commit", { status: "ended", root: ctx.code.folder("ledger-api") }, "app");

      // Act / Assert
      expect(await only()).toMatchObject({ origin: "app", canReply: true, replyBlock: null });
    });

    it("is held for a closed session opened again in a terminal", async () => {
      // Arrange
      const { file } = await seedFree("job-done", { status: "ended", root: ctx.code.folder("ledger-api") });
      seedRunning(file.sessionId, { kind: "interactive", jobId: null, startedAt: Date.parse(file.writtenAt) + 60_000 });

      // Act / Assert
      expect(await only()).toMatchObject({ canReply: false, replyBlock: "held" });
    });

    it("is null for a closed session whose terminal status file predates its close, its pid reused since", async () => {
      // Arrange: the file the closing process left, its pid alive again (another process's).
      const { file, run } = await seedFree("job-done", { status: "ended", root: ctx.code.folder("ledger-api") });
      seedRunning(file.sessionId, { kind: "interactive", jobId: null, startedAt: Date.parse(file.writtenAt) - 60_000 });

      // Act
      const listed = await only();
      const res = await reply(file.sessionId, { prompt: "Continue", runId: run.id });

      // Assert
      expect(listed).toMatchObject({ canReply: true, replyBlock: null });
      expect(res.status).toBe(204);
    });

    it("is held for a terminal session outside selo", async () => {
      // Arrange
      ctx.seed.running(buildRunningStatusFile({ kind: "interactive", status: "idle" }));

      // Act / Assert
      expect(await only()).toMatchObject({ isOutsideSelo: true, canReply: false, replyBlock: "held" });
    });

    it("reads working as working", async () => {
      // Arrange
      await seedFree("working");

      // Act / Assert
      expect(await only()).toMatchObject({ canReply: false, replyBlock: "working" });
    });

    it("reads awaiting-answer as waiting while its hook holds the question", async () => {
      // Arrange
      const { file } = await seedFree("awaiting-answer");
      ctx.seed.pending(buildPendingFile({ sessionId: file.sessionId }));

      // Act / Assert
      expect(await only()).toMatchObject({ canReply: false, replyBlock: "waiting" });
    });

    it("is null for awaiting-answer from a question in its turn's text", async () => {
      // Arrange
      await seedFree("awaiting-answer");

      // Act / Assert
      expect(await only()).toMatchObject({ state: "awaiting-answer", canReply: true, replyBlock: null });
    });

    it("is archived for an archived session, even with the CLI mode off", async () => {
      // Arrange
      const { file } = await seedFree("turn-ended");
      await request(ctx.app).put(`/v1/sessions/${file.sessionId}/archive`).expect(204);
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: false } }).expect(200);

      // Act / Assert
      expect(await only()).toMatchObject({ replyBlock: "archived" });
    });

    it("is cli_off while « Lancer les sessions en CLI » is off, canReply keeping the CLI mode aside", async () => {
      // Arrange
      await seedFree("turn-ended");
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: false } }).expect(200);

      // Act / Assert
      expect(await only()).toMatchObject({ canReply: true, replyBlock: "cli_off" });
    });

    it("is replied once a reply went to the current run", async () => {
      // Arrange
      const { file, run } = await seedFree("turn-ended");
      await reply(file.sessionId, { prompt: "Continue", runId: run.id }).expect(204);

      // Act / Assert
      expect(await only()).toMatchObject({ canReply: false, replyBlock: "replied" });
    });

    it("returns 409 held_elsewhere when a terminal opened the session since the list, and stops nothing", async () => {
      // Arrange
      const { file, run } = await seedFree("turn-ended");
      expect((await only()).replyBlock).toBeNull();
      seedRunning(file.sessionId, { kind: "interactive", jobId: null });

      // Act
      const res = await reply(file.sessionId, { prompt: "Continue", runId: run.id });

      // Assert
      expect(res.status).toBe(409);
      expect(codeOf(res)).toBe("held_elsewhere");
      expect(ctx.stops).toEqual([]);
      expect(ctx.resumes).toEqual([]);
    });

    it("resumes a terminal session in its transcript's folder when it is a subfolder of the export's root", async () => {
      // Arrange: the session started in `web/`, so Claude Code keeps its transcript under that folder's name.
      const root = ctx.code.folder("ledger-api");
      const sub = ctx.code.folder("ledger-api/web");
      const run = buildRun({ phase: "turn-ended" });
      const id = buildSessionFile().sessionId;
      const transcriptPath = ctx.seed.transcript(sub.replace(/[^A-Za-z0-9]/g, "-"), id, [{ type: "user", cwd: sub, message: { role: "user", content: "Hello" } }]);
      ctx.seed.session(buildSessionFile({ sessionId: id, current: run, root, status: "ended", transcriptPath }));

      // Act
      const res = await reply(id, { prompt: "Continue", runId: run.id });

      // Assert
      expect(res.status).toBe(204);
      expect(ctx.resumes).toEqual([{ cwd: sub, sessionId: id, prompt: "Continue" }]);
    });

    it("stops a background session outside selo, then resumes it in its folder", async () => {
      // Arrange
      const folder = ctx.code.folder("outside");
      const status = buildRunningStatusFile({ kind: "bg", jobId: JOB_ID, status: "idle", cwd: folder });
      ctx.seed.running(status);
      const { runId } = await only();
      ctx.answerStop(() => {
        ctx.clearStatus();
        return Promise.resolve();
      });

      // Act
      const res = await reply(status.sessionId, { prompt: "Continue", runId });

      // Assert
      expect(res.status).toBe(204);
      expect(ctx.stops).toEqual([JOB_ID]);
      expect(ctx.resumes).toEqual([{ cwd: expect.stringMatching(/outside$/), sessionId: status.sessionId, prompt: "Continue" }]);
    });
  });

  it("resumes an idle CLI session in its folder with the trimmed prompt, no stop when its process is gone, and links the new job", async () => {
    // Arrange
    await turnCliOn();
    const { file, run } = await seedIdle();

    // Act
    const res = await reply(file.sessionId, { prompt: "  Oui, commit \n", runId: run.id });

    // Assert
    expect(res.status).toBe(204);
    expect(ctx.stops).toEqual([]);
    expect(ctx.resumes).toEqual([{ cwd: file.root, sessionId: file.sessionId, prompt: "Oui, commit" }]);
    expect(await ctx.db.select().from(sessionLinks)).toEqual([{ sessionId: file.sessionId, origin: "cli", jobId: NEW_JOB_ID, bridgeSessionId: BRIDGE_ID, desktopSessionId: null }]);
  });

  describe("attachments", () => {
    const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
    const upload = async (name: string) => attachmentSchema.parse((await request(ctx.app).post("/v1/attachments").set("X-File-Name", name).send(PNG).expect(201)).body);

    it("appends each attached file's reference after the trimmed text", async () => {
      // Arrange
      await turnCliOn();
      const { file, run } = await seedIdle();
      const first = await upload("a.png");
      const second = await upload("b.png");

      // Act
      const res = await reply(file.sessionId, { prompt: " Regarde ", runId: run.id, attachments: [first.id, second.id] });

      // Assert
      expect(res.status).toBe(204);
      expect(ctx.resumes).toEqual([{ cwd: file.root, sessionId: file.sessionId, prompt: `Regarde\n\n[attached: ${first.path}] [attached: ${second.path}]` }]);
    });

    it("appends a file attached twice once", async () => {
      // Arrange
      await turnCliOn();
      const { file, run } = await seedIdle();
      const first = await upload("a.png");

      // Act
      const res = await reply(file.sessionId, { prompt: "Regarde", runId: run.id, attachments: [first.id, first.id] });

      // Assert
      expect(res.status).toBe(204);
      expect(ctx.resumes).toEqual([{ cwd: file.root, sessionId: file.sessionId, prompt: `Regarde\n\n[attached: ${first.path}]` }]);
    });

    it("returns 400 for a sixth file, and resumes nothing", async () => {
      // Arrange
      await turnCliOn();
      const { file, run } = await seedIdle();
      const ids = await Promise.all([1, 2, 3, 4, 5, 6].map(async (n) => (await upload(`${String(n)}.png`)).id));

      // Act
      const res = await reply(file.sessionId, { prompt: "Regarde", runId: run.id, attachments: ids });

      // Assert
      expect(res.status).toBe(400);
      expect(ctx.resumes).toEqual([]);
    });

    it("returns 400 attachment_unknown for a file Selo Ops does not hold, and stops nothing", async () => {
      // Arrange
      await turnCliOn();
      const { file, run } = await seedIdle();
      seedRunning(file.sessionId);

      // Act
      const res = await reply(file.sessionId, { prompt: "Regarde", runId: run.id, attachments: ["0f3c7b1e-6d2a-4c58-9a1b-2e4f6d8c0a13"] });

      // Assert
      expect(res.status).toBe(400);
      expect(codeOf(res)).toBe("attachment_unknown");
      expect(ctx.stops).toEqual([]);
      expect(ctx.resumes).toEqual([]);
    });
  });

  it("resumes a CLI session whose turn ended on a question in its text", async () => {
    // Arrange
    await turnCliOn();
    const { file, run } = await seedIdle("awaiting-answer");

    // Act
    const res = await reply(file.sessionId, { prompt: "Selo Ops seulement", runId: run.id });

    // Assert
    expect(res.status).toBe(204);
    expect(ctx.resumes).toEqual([{ cwd: file.root, sessionId: file.sessionId, prompt: "Selo Ops seulement" }]);
  });

  it("resumes a closed CLI session Selo Ops stopped, in its folder, with nothing left to stop, and offers no second reply", async () => {
    // Arrange: Selo Ops' « Arrêter » ended its process, so the export closed it.
    await turnCliOn();
    const { file, run } = await seedIdle("turn-ended", { status: "ended", root: ctx.code.folder("ledger-api") });
    await ctx.db.insert(sessionStops).values({ sessionId: file.sessionId, runId: run.id, stoppedAt: new Date(), isBeforeReply: false });
    expect(await only()).toMatchObject({ state: "stopped", isClosed: true, canReply: true });

    // Act
    const res = await reply(file.sessionId, { prompt: "Continue.", runId: run.id });

    // Assert
    expect(res.status).toBe(204);
    expect(ctx.stops).toEqual([]);
    expect(ctx.resumes).toEqual([{ cwd: file.root, sessionId: file.sessionId, prompt: "Continue." }]);
    expect(await ctx.db.select().from(sessionLinks)).toEqual([{ sessionId: file.sessionId, origin: "cli", jobId: NEW_JOB_ID, bridgeSessionId: BRIDGE_ID, desktopSessionId: null }]);
    expect((await only()).canReply).toBe(false);
  });

  it("returns 409 not_resumable for a closed session « Arrêtée » whose folder is gone, and resumes nothing", async () => {
    // Arrange
    await turnCliOn();
    const { file, run } = await seedIdle("stopped", { status: "ended", root: `${ctx.code.dir}/gone-worktree` });

    // Act
    const res = await reply(file.sessionId, { prompt: "Continue.", runId: run.id });

    // Assert
    expect(res.status).toBe(409);
    expect(codeOf(res)).toBe("not_resumable");
    expect(ctx.resumes).toEqual([]);
  });

  it("stops the background process first while it runs, and resumes only once it is gone", async () => {
    // Arrange
    await turnCliOn();
    const { file, run } = await seedIdle("turn-ended");
    seedRunning(file.sessionId);
    const order: string[] = [];
    ctx.answerStop(() => {
      order.push("stop");
      // The process ends a moment after Claude Code's stop returns.
      setTimeout(() => {
        ctx.clearStatus();
        order.push("gone");
      }, 15);
      return Promise.resolve();
    });
    ctx.answerResume((input) => {
      order.push("resume");
      return Promise.resolve({ id: NEW_JOB_ID, sessionId: input.sessionId });
    });

    // Act
    const res = await reply(file.sessionId, { prompt: "Continue", runId: run.id });

    // Assert
    expect(res.status).toBe(204);
    expect(ctx.stops).toEqual([JOB_ID]);
    expect(order).toEqual(["stop", "gone", "resume"]);
  });

  it("resumes only once the stopped process itself ended, its status file gone at once", async () => {
    // Arrange: Claude Code's stop removes the status file as it returns, its process ends a moment later.
    await turnCliOn();
    const { file, run } = await seedIdle("turn-ended");
    seedRunning(file.sessionId);
    let isAlive = true;
    const order: string[] = [];
    ctx.answerAlive((pid) => pid === process.pid && isAlive);
    ctx.answerStop(() => {
      order.push("stop");
      ctx.clearStatus();
      setTimeout(() => {
        isAlive = false;
        order.push("ended");
      }, 25);
      return Promise.resolve();
    });
    ctx.answerResume((input) => {
      order.push("resume");
      return Promise.resolve({ id: NEW_JOB_ID, sessionId: input.sessionId });
    });

    // Act
    const res = await reply(file.sessionId, { prompt: "Continue", runId: run.id });

    // Assert
    expect(res.status).toBe(204);
    expect(order).toEqual(["stop", "ended", "resume"]);
  });

  // `session` BR-70: what Claude Code and the selo-feed hooks write around a reply: the stop ends the process (its close ok
  // after a JOB DONE), the resume starts a new one (live), its prompt opens the new run.
  describe("the session and its sub-sessions while a reply stops and resumes it", () => {
    const CLOSED: Partial<SessionFile> = { status: "ended", close: { ok: true, blockers: [] } };
    const listed = async () => sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions")).body).sessions;
    const one = async (id: string) => (await listed()).find((s) => s.id === id);
    const answerStopped = (then: () => void) =>
      ctx.answerStop(() => {
        ctx.clearStatus();
        then();
        return Promise.resolve();
      });
    // A resume the test settles, and the moment it was asked.
    const heldResume = () => {
      let settle: { resolve: (job: { id: string; sessionId: string }) => void; reject: (error: Error) => void } | undefined;
      const asked = new Promise<void>((isAsked) => {
        ctx.answerResume(
          () =>
            new Promise((resolve, reject) => {
              settle = { resolve, reject };
              isAsked();
            }),
        );
      });
      return { asked, resolve: (id: string) => settle?.resolve({ id: NEW_JOB_ID, sessionId: id }), reject: (error: Error) => settle?.reject(error) };
    };

    it("keeps an orchestrator listed « En cours », its sub-sessions under it at every depth, until its new run shows", async () => {
      // Arrange
      await turnCliOn();
      const { file, run } = await seedIdle("job-done");
      const [child, grandchild] = [buildSessionFile(), buildSessionFile()];
      ctx.seed.session(child);
      ctx.seed.session(grandchild);
      const parents = createSessionParentRepository(ctx.db);
      await parents.save({ sessionId: child.sessionId, parentId: file.sessionId, how: "embedded", linkedAt: ctx.clock.now() });
      await parents.save({ sessionId: grandchild.sessionId, parentId: child.sessionId, how: "embedded", linkedAt: ctx.clock.now() });
      seedRunning(file.sessionId);
      answerStopped(() => ctx.seed.session({ ...file, ...CLOSED }));
      const resume = heldResume();
      const tree = async () => (await listed()).map((s) => ({ id: s.id, parentId: s.parentId, state: s.state, isClosed: s.isClosed })).sort((a, b) => a.id.localeCompare(b.id));
      const expected = [
        { id: file.sessionId, parentId: null, state: "working", isClosed: false },
        { id: child.sessionId, parentId: file.sessionId, state: "working", isClosed: false },
        { id: grandchild.sessionId, parentId: child.sessionId, state: "working", isClosed: false },
      ].sort((a, b) => a.id.localeCompare(b.id));

      // Act
      const sent = reply(file.sessionId, { prompt: "Continue", runId: run.id }).then((res) => res.status);
      await resume.asked;
      const whileResuming = await tree();
      resume.resolve(file.sessionId);
      const status = await sent;
      const onceResumed = await tree();
      ctx.seed.session({ ...file, status: "live" });
      const onceLive = await tree();
      const next = buildRun({ phase: "turn-ended" });
      ctx.seed.session({ ...file, current: next, runs: [next, run] });
      const onceRun = await one(file.sessionId);

      // Assert
      expect(status).toBe(204);
      expect(whileResuming).toEqual(expected);
      expect(onceResumed).toEqual(expected);
      expect(onceLive).toEqual(expected);
      expect(onceRun).toMatchObject({ runId: next.id, isClosed: false, state: "turn-ended", replyBlock: null });
    });

    it("gives the session back its real state, and the error, when the resume fails", async () => {
      // Arrange
      await turnCliOn();
      const { file, run } = await seedIdle("job-done", { ...CLOSED, root: ctx.code.folder("ledger-api") });
      const resume = heldResume();

      // Act
      const sent = reply(file.sessionId, { prompt: "Continue", runId: run.id }).then((res) => res);
      await resume.asked;
      const whileResuming = await one(file.sessionId);
      resume.reject(new LaunchError("launch-failed", "Not logged in"));
      const res = await sent;

      // Assert
      expect(whileResuming).toMatchObject({ state: "working", isClosed: false, canReply: false, replyBlock: "replied" });
      expect(res.body as ProblemDetails).toMatchObject({ code: "reply_failed", detail: "Not logged in" });
      expect(await one(file.sessionId)).toMatchObject({ state: "job-done", isClosed: true, canReply: true });
    });

    it("gives the real state back to one stopped, opened elsewhere, ended on an error or archived since its reply", async () => {
      // Arrange
      await turnCliOn();
      const { file, run } = await seedIdle("turn-ended");
      await reply(file.sessionId, { prompt: "Continue", runId: run.id }).expect(204);
      const at = ctx.clock.now().getTime();
      const stops = createSessionStopRepository(ctx.db);
      const stopAt = (ms: number) => stops.save({ sessionId: file.sessionId, runId: run.id, stoppedAt: new Date(ms), isBeforeReply: false, reason: null });

      // Act
      const replied = await one(file.sessionId);
      await stopAt(at + 1_000);
      const stopped = await one(file.sessionId);
      await stopAt(at - 1_000);
      const stoppedBefore = await one(file.sessionId);
      seedRunning(file.sessionId, { kind: "interactive", jobId: null });
      const held = await one(file.sessionId);
      ctx.clearStatus();
      const failed = { ...run, phase: "stopped" as const, error: "API error", updatedAt: new Date(at + 1_000).toISOString() };
      ctx.seed.session({ ...file, current: failed, runs: [failed] });
      const onError = await one(file.sessionId);
      ctx.seed.session(file);
      await request(ctx.app).put(`/v1/sessions/${file.sessionId}/archive`).expect(204);
      const archived = await one(file.sessionId);

      // Assert
      expect(replied).toMatchObject({ state: "working" });
      expect(stopped).toMatchObject({ state: "stopped", isStopped: true });
      expect(stoppedBefore).toMatchObject({ state: "working", isStopped: false });
      expect(held).toMatchObject({ state: "stopped", replyBlock: "held" });
      expect(onError).toMatchObject({ state: "stopped" });
      expect(archived).toMatchObject({ isArchived: true, state: "stopped" });
    });

    it("shows no commit to validate while it resumes, its reply's reason kept with the CLI mode off", async () => {
      // Arrange
      await turnCliOn();
      const run = buildRun({ phase: "awaiting-commit", pendingCommit: { subject: "fix(home): keep the filter", body: "" } });
      const { file } = await seedIdle("awaiting-commit", { current: run, close: { ok: false, blockers: ["pending-commit", "dirty-files"] } });
      await reply(file.sessionId, { prompt: "Oui, commit", runId: run.id }).expect(204);

      // Act
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: false } }).expect(200);
      const session = (await request(ctx.app).get(`/v1/sessions/${file.sessionId}`)).body as Session;

      // Assert
      expect(session).toMatchObject({ state: "working", replyBlock: "replied", pendingCommit: null, blockers: ["dirty-files"] });
    });

    it("keeps a session outside selo listed while its process is stopped and resumed", async () => {
      // Arrange
      await turnCliOn();
      const status = buildRunningStatusFile({ kind: "bg", jobId: JOB_ID, status: "idle", cwd: ctx.code.folder("outside") });
      ctx.seed.running(status);
      const before = await only();
      answerStopped(() => undefined);
      const resume = heldResume();

      // Act
      const sent = reply(status.sessionId, { prompt: "Continue", runId: before.runId }).then((res) => res.status);
      await resume.asked;
      const whileResuming = await listed();
      resume.reject(new LaunchError("launch-failed", "Not logged in"));
      await sent;

      // Assert
      expect(whileResuming).toMatchObject([{ id: status.sessionId, projectId: before.projectId, state: "working", isClosed: false, replyBlock: "replied" }]);
      expect(await listed()).toEqual([]);
    });
  });

  it("returns 504 stop_not_landed and resumes nothing when the process outlives the stop", async () => {
    // Arrange
    await turnCliOn();
    const { file, run } = await seedIdle();
    seedRunning(file.sessionId);

    // Act
    const res = await reply(file.sessionId, { prompt: "Oui, commit", runId: run.id });

    // Assert
    expect(res.status).toBe(504);
    expect(codeOf(res)).toBe("stop_not_landed");
    expect(ctx.stops).toEqual([JOB_ID]);
    expect(ctx.resumes).toEqual([]);
  });

  it("resumes only a while after the process ended, however often its end is checked", async () => {
    // Arrange
    const settled = await createTestContext({ replyStopPoll: { intervalMs: 5, attempts: 5, settleMs: 150 } });
    await request(settled.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
    const run = buildRun({ phase: "awaiting-commit" });
    const file = buildSessionFile({ current: run });
    settled.seed.session(file);
    await createSessionLinkRepository(settled.db).saveMany([{ sessionId: file.sessionId, origin: "cli", jobId: JOB_ID, bridgeSessionId: BRIDGE_ID, desktopSessionId: null }]);
    settled.seed.running(buildRunningStatusFile({ sessionId: file.sessionId, kind: "bg", jobId: JOB_ID, bridgeSessionId: BRIDGE_ID, status: "idle" }));
    let endedAt = 0;
    settled.answerStop(() => {
      settled.clearStatus();
      endedAt = performance.now();
      return Promise.resolve();
    });
    let resumedAt = 0;
    settled.answerResume((input) => {
      resumedAt = performance.now();
      return Promise.resolve({ id: NEW_JOB_ID, sessionId: input.sessionId });
    });

    // Act
    const res = await request(settled.app).post(`/v1/sessions/${file.sessionId}/reply`).send({ prompt: "Oui, commit", runId: run.id });

    // Assert
    expect(res.status).toBe(204);
    // A timer may fire a hair early.
    expect(resumedAt - endedAt).toBeGreaterThan(140);
  });

  it("returns 502 stop_failed and resumes nothing when Claude Code's stop fails", async () => {
    // Arrange
    await turnCliOn();
    const { file, run } = await seedIdle();
    seedRunning(file.sessionId);
    ctx.answerStop(() => Promise.reject(new StopError("stop-failed", "No background session 8a34d51d")));

    // Act
    const res = await reply(file.sessionId, { prompt: "Oui, commit", runId: run.id });

    // Assert
    expect(res.status).toBe(502);
    expect(res.body as ProblemDetails).toMatchObject({ code: "stop_failed", detail: "No background session 8a34d51d" });
    expect(ctx.resumes).toEqual([]);
  });

  it("keeps the stop when the resume fails after it, so the session reads « Arrêtée », ready for another reply", async () => {
    // Arrange
    await turnCliOn();
    const { file, run } = await seedIdle();
    seedRunning(file.sessionId);
    ctx.answerStop(() => {
      ctx.clearStatus();
      return Promise.resolve();
    });
    ctx.answerResume(() => Promise.reject(new LaunchError("launch-failed", "Not logged in")));

    // Act
    const res = await reply(file.sessionId, { prompt: "Oui, commit", runId: run.id });

    // Assert
    expect(res.status).toBe(502);
    expect(res.body as ProblemDetails).toMatchObject({ code: "reply_failed", detail: "Not logged in" });
    expect(await ctx.db.select().from(sessionStops)).toHaveLength(1);
    expect(await only()).toMatchObject({ state: "stopped", canReply: true, runId: run.id });
  });

  it("keeps resumable a session its reply's own stop closed, then resumes it on the next reply", async () => {
    // Arrange: Claude Code's stop ends the session, then the resume fails.
    await turnCliOn();
    const { file, run } = await seedIdle("awaiting-commit", { root: ctx.code.folder("ledger-api") });
    seedRunning(file.sessionId);
    ctx.answerStop(() => {
      ctx.clearStatus();
      ctx.seed.session({ ...file, status: "ended", close: { ok: true, blockers: [] } });
      return Promise.resolve();
    });
    ctx.answerResume(() => Promise.reject(new LaunchError("launch-failed", "Not logged in")));
    await reply(file.sessionId, { prompt: "Oui, commit", runId: run.id }).expect(502);
    const closed = await only();
    ctx.answerResume((input) => Promise.resolve({ id: "bg-5678", sessionId: input.sessionId }));

    // Act
    const res = await reply(file.sessionId, { prompt: "Oui, commit", runId: run.id });

    // Assert
    expect(closed).toMatchObject({ isClosed: true, state: "stopped", canReply: true });
    expect(res.status).toBe(204);
    expect(ctx.resumes).toHaveLength(2);
    expect(await ctx.db.select().from(sessionStops)).toEqual([]);
  });

  it("drops its own stop and takes no more reply to the run when Claude Code started a copy, so a closed session is never resumed into copies again", async () => {
    // Arrange: the session's folder is there, so only the copy keeps it from another reply.
    await turnCliOn();
    const { file, run } = await seedIdle("awaiting-commit", { root: ctx.code.folder("ledger-api") });
    seedRunning(file.sessionId);
    ctx.answerStop(() => {
      ctx.clearStatus();
      ctx.seed.session({ ...file, status: "ended", close: { ok: true, blockers: [] } });
      return Promise.resolve();
    });
    ctx.answerResume(() => Promise.resolve({ id: "copy0001", sessionId: "9e8d7c6b-1a2b-4c3d-8e9f-0a1b2c3d4e5f" }));

    // Act
    const res = await reply(file.sessionId, { prompt: "Continue", runId: run.id });

    // Assert
    expect(codeOf(res)).toBe("reply_copy");
    expect(await ctx.db.select().from(sessionStops)).toEqual([]);
    expect(await only()).toMatchObject({ isClosed: true, canReply: false, replyBlock: "replied" });
    expect(codeOf(await reply(file.sessionId, { prompt: "Continue", runId: run.id }))).toBe("reply_in_progress");
    ctx.clock.set(new Date(ctx.clock.now().getTime() + 10 * 60_000).toISOString());
    expect(await only()).toMatchObject({ replyBlock: "replied" });
    expect(ctx.resumes).toHaveLength(1);
  });

  // The fake resume leaves the export on the run it answered: a job that ended at once, the prompt never shown.
  it("lifts a reply whose run shows neither its prompt nor a new run after 2 minutes, and takes another one", async () => {
    // Arrange
    await turnCliOn();
    const { file, run } = await seedIdle("stopped");
    await reply(file.sessionId, { prompt: "Continue", runId: run.id }).expect(204);
    ctx.clock.set(new Date(ctx.clock.now().getTime() + 2 * 60_000 - 1).toISOString());
    const before = await only();
    ctx.clock.set(new Date(ctx.clock.now().getTime() + 1).toISOString());

    // Act
    const res = await reply(file.sessionId, { prompt: "Continue", runId: run.id });

    // Assert
    expect(before).toMatchObject({ canReply: false, replyBlock: "replied" });
    expect(res.status).toBe(204);
    expect(ctx.resumes).toHaveLength(2);
  });

  // The guard lives in Selo Ops' data: an API started again (its memory empty) reads the one an earlier API wrote.
  it("records the reply's run in Selo Ops' data, so that a restart keeps it", async () => {
    // Arrange
    await turnCliOn();
    const { file, run } = await seedIdle("stopped");

    // Act
    await reply(file.sessionId, { prompt: "Continue", runId: run.id }).expect(204);

    // Assert
    expect(await createAppSettingsRepository(ctx.db).read("repliedRuns")).toEqual({ [file.sessionId]: { runId: run.id, at: ctx.clock.now().getTime(), isCopy: false } });
  });

  it("drops the lapsed guards of other sessions at its write, a copy's kept", async () => {
    // Arrange
    await turnCliOn();
    const { file, run } = await seedIdle("stopped");
    const old = ctx.clock.now().getTime() - 2 * 60_000;
    await createAppSettingsRepository(ctx.db).write("repliedRuns", { lapsed: { runId: "run-a", at: old, isCopy: false }, copy: { runId: "run-b", at: old, isCopy: true } });

    // Act
    await reply(file.sessionId, { prompt: "Continue", runId: run.id }).expect(204);

    // Assert
    expect(Object.keys((await createAppSettingsRepository(ctx.db).read("repliedRuns")) as object).sort()).toEqual([file.sessionId, "copy"].sort());
  });

  it.each([
    [2 * 60_000 - 1, "replied", "reply_in_progress"],
    [2 * 60_000, null, null],
  ] as const)("reads a guard an earlier API wrote %s ms ago as %s", async (age, replyBlock, refusal) => {
    // Arrange: no reply went through this API; the guard comes from the database alone.
    await turnCliOn();
    const { file, run } = await seedIdle("stopped");
    await createAppSettingsRepository(ctx.db).write("repliedRuns", { [file.sessionId]: { runId: run.id, at: ctx.clock.now().getTime() - age, isCopy: false } });

    // Act
    const session = await only();
    const res = await reply(file.sessionId, { prompt: "Continue", runId: run.id });

    // Assert
    expect(session.replyBlock).toBe(replyBlock);
    expect(refusal === null ? res.status : codeOf(res)).toBe(refusal ?? 204);
  });

  it("drops its own stop once the resume went, so a run the export goes on with reads its own phase, never « Arrêtée »", async () => {
    // Arrange
    await turnCliOn();
    const { file, run } = await seedIdle("awaiting-commit");
    seedRunning(file.sessionId);
    ctx.answerStop(() => {
      ctx.clearStatus();
      return Promise.resolve();
    });

    // Act: the export goes on with the same run, which ends in « Job done ».
    const res = await reply(file.sessionId, { prompt: "Oui, commit", runId: run.id });
    ctx.seed.session({ ...file, current: { ...run, phase: "job-done", updatedAt: new Date(ctx.clock.now().getTime() + 1_000).toISOString() } });

    // Assert
    expect(res.status).toBe(204);
    expect(await ctx.db.select().from(sessionStops)).toEqual([]);
    expect(await only()).toMatchObject({ state: "job-done", runId: run.id });
  });

  it("drops a failed reply's stop once a later reply's resume went, with no process left to stop", async () => {
    // Arrange: a first reply stopped the process, then its resume failed.
    await turnCliOn();
    const { file, run } = await seedIdle("turn-ended");
    seedRunning(file.sessionId);
    ctx.answerStop(() => {
      ctx.clearStatus();
      return Promise.resolve();
    });
    ctx.answerResume(() => Promise.reject(new LaunchError("launch-failed", "Not logged in")));
    expect((await reply(file.sessionId, { prompt: "Oui, commit", runId: run.id })).status).toBe(502);
    ctx.answerResume((input) => Promise.resolve({ id: NEW_JOB_ID, sessionId: input.sessionId }));

    // Act
    const res = await reply(file.sessionId, { prompt: "Oui, commit", runId: run.id });
    ctx.seed.session({ ...file, current: { ...run, phase: "job-done", updatedAt: new Date(ctx.clock.now().getTime() + 1_000).toISOString() } });

    // Assert
    expect(res.status).toBe(204);
    expect(ctx.stops).toEqual([JOB_ID]);
    expect(await ctx.db.select().from(sessionStops)).toEqual([]);
    expect(await only()).toMatchObject({ state: "job-done", runId: run.id });
  });

  it("returns 502 reply_copy and links nothing when Claude Code started a copy under another id", async () => {
    // Arrange
    await turnCliOn();
    const { file, run } = await seedIdle();
    ctx.answerResume(() => Promise.resolve({ id: "copy0001", sessionId: "9e8d7c6b-1a2b-4c3d-8e9f-0a1b2c3d4e5f" }));

    // Act
    const res = await reply(file.sessionId, { prompt: "Continue", runId: run.id });

    // Assert
    expect(res.status).toBe(502);
    expect(codeOf(res)).toBe("reply_copy");
    expect(await ctx.db.select().from(sessionLinks)).toEqual([{ sessionId: file.sessionId, origin: "cli", jobId: JOB_ID, bridgeSessionId: BRIDGE_ID, desktopSessionId: null }]);
  });

  it("returns 504 stop_timeout and resumes nothing when Claude Code's stop does not return in time", async () => {
    // Arrange
    await turnCliOn();
    const { file, run } = await seedIdle();
    seedRunning(file.sessionId);
    ctx.answerStop(() => Promise.reject(new StopError("timeout", null)));

    // Act
    const res = await reply(file.sessionId, { prompt: "Oui, commit", runId: run.id });

    // Assert
    expect(res.status).toBe(504);
    expect(codeOf(res)).toBe("stop_timeout");
    expect(ctx.resumes).toEqual([]);
  });

  it("returns 409 no_job_id and stops nothing when the running process names no job and none is kept", async () => {
    // Arrange
    await turnCliOn();
    const run = buildRun({ phase: "turn-ended" });
    const file = buildSessionFile({ current: run });
    ctx.seed.session(file);
    seedRunning(file.sessionId, { jobId: null });

    // Act
    const res = await reply(file.sessionId, { prompt: "Continue", runId: run.id });

    // Assert
    expect(res.status).toBe(409);
    expect(codeOf(res)).toBe("no_job_id");
    expect(ctx.stops).toEqual([]);
    expect(ctx.resumes).toEqual([]);
  });

  it("takes one reply per run: the next one, before the new run shows, is refused and stops nothing, and the list offers none", async () => {
    // Arrange
    await turnCliOn();
    const { file, run } = await seedIdle();
    await reply(file.sessionId, { prompt: "Oui, commit", runId: run.id }).expect(204);
    // The resumed process runs, the export still on the run answered.
    seedRunning(file.sessionId, { status: "busy", jobId: NEW_JOB_ID });

    // Act
    const res = await reply(file.sessionId, { prompt: "Continue", runId: run.id });

    // Assert
    expect(res.status).toBe(409);
    expect(codeOf(res)).toBe("reply_in_progress");
    expect(ctx.stops).toEqual([]);
    expect(ctx.resumes).toHaveLength(1);
    expect((await only()).canReply).toBe(false);
    const next = buildRun({ phase: "turn-ended" });
    ctx.seed.session({ ...file, current: next, runs: [next, run] });
    ctx.clearStatus();
    expect(await only()).toMatchObject({ canReply: true, runId: next.id });
  });

  it("takes a reply again once the reply's prompt shows in the same run, as an answer to a turn ended on a question", async () => {
    // Arrange: the answer goes on in the run it answered, which ends in « Job done » with the answer's prompt.
    await turnCliOn();
    const { file, run } = await seedIdle("awaiting-answer");
    await reply(file.sessionId, { prompt: "Tous les tickets", runId: run.id }).expect(204);
    const answered = { ...run, phase: "job-done" as const, usage: buildRunUsage({ prompts: [{ at: "2026-01-01T00:01:00.000Z", calls: 1, tokens: buildTokens() }] }) };
    ctx.seed.session({ ...file, current: answered, runs: [answered] });

    // Act
    const session = await only();

    // Assert
    expect(session).toMatchObject({ state: "job-done", runId: run.id, canReply: true, replyBlock: null });
    await reply(file.sessionId, { prompt: "Continue", runId: run.id }).expect(204);
    expect(ctx.resumes.at(-1)).toMatchObject({ sessionId: file.sessionId, prompt: "Continue" });
  });

  it("returns 502 claude_not_found when Claude Code is missing", async () => {
    // Arrange
    await turnCliOn();
    const { file, run } = await seedIdle();
    ctx.answerResume(() => Promise.reject(new LaunchError("missing-binary", "spawn claude ENOENT")));

    // Act
    const res = await reply(file.sessionId, { prompt: "Continue", runId: run.id });

    // Assert
    expect(res.status).toBe(502);
    expect(codeOf(res)).toBe("claude_not_found");
  });

  describe("refusals", () => {
    it("returns 409 cli_launch_off while « Lancer les sessions en CLI » is off", async () => {
      // Arrange
      const { file, run } = await seedIdle();

      // Act
      const res = await reply(file.sessionId, { prompt: "Continue", runId: run.id });

      // Assert
      expect(res.status).toBe(409);
      expect(codeOf(res)).toBe("cli_launch_off");
      expect(ctx.resumes).toEqual([]);
    });

    it("returns 409 run_changed when the session's current run is not the one the page showed", async () => {
      // Arrange
      await turnCliOn();
      const { file } = await seedIdle();

      // Act
      const res = await reply(file.sessionId, { prompt: "Oui, commit", runId: "run-older" });

      // Assert
      expect(res.status).toBe(409);
      expect(codeOf(res)).toBe("run_changed");
      expect(ctx.resumes).toEqual([]);
    });

    it.each([
      ["a working session", "working", {}],
      ["a session whose question waits on its hook", "awaiting-answer", {}],
      ["a closed session", "job-done", { status: "ended" }],
    ] as const)("returns 409 not_resumable for %s", async (_name, phase, overrides) => {
      // Arrange
      await turnCliOn();
      const { file, run } = await seedIdle(phase, overrides);
      if (phase === "awaiting-answer") ctx.seed.pending(buildPendingFile({ sessionId: file.sessionId }));

      // Act
      const res = await reply(file.sessionId, { prompt: "Continue", runId: run.id });

      // Assert
      expect(res.status).toBe(409);
      expect(codeOf(res)).toBe("not_resumable");
      expect(ctx.resumes).toEqual([]);
    });

    it("returns 409 not_resumable for an archived session", async () => {
      // Arrange
      await turnCliOn();
      const { file, run } = await seedIdle();
      await request(ctx.app).put(`/v1/sessions/${file.sessionId}/archive`).expect(204);

      // Act
      const res = await reply(file.sessionId, { prompt: "Continue", runId: run.id });

      // Assert
      expect(res.status).toBe(409);
      expect(codeOf(res)).toBe("not_resumable");
    });

    it("returns 409 held_elsewhere for a session a live process holds outside the background, and stops nothing", async () => {
      // Arrange
      await turnCliOn();
      const { file, run } = await seedIdle();
      seedRunning(file.sessionId, { kind: "interactive", jobId: null });

      // Act
      const res = await reply(file.sessionId, { prompt: "Continue", runId: run.id });

      // Assert
      expect(res.status).toBe(409);
      expect(codeOf(res)).toBe("held_elsewhere");
      expect(ctx.stops).toEqual([]);
    });

    it("returns 409 reply_in_progress for a second reply while the first one runs, so Claude Code resumes once", async () => {
      // Arrange
      await turnCliOn();
      const { file, run } = await seedIdle();
      ctx.answerResume((input) => new Promise((resolve) => setTimeout(() => resolve({ id: NEW_JOB_ID, sessionId: input.sessionId }), 100)));

      // Act
      const [first, second] = await Promise.all([reply(file.sessionId, { prompt: "Continue", runId: run.id }), reply(file.sessionId, { prompt: "Continue", runId: run.id })]);

      // Assert
      expect([first.status, second.status].sort()).toEqual([204, 409]);
      expect([codeOf(first), codeOf(second)]).toContain("reply_in_progress");
      expect(ctx.resumes).toHaveLength(1);
    });

    it.each([
      ["blank", "   "],
      ["2001 characters long", "a".repeat(2001)],
      ["starting with « - »", "--dangerously-skip-permissions"],
      ["starting with « - » after its spaces", "  -p hello"],
    ])("returns 400 for a prompt %s", async (_name, prompt) => {
      // Arrange
      await turnCliOn();
      const { file, run } = await seedIdle();

      // Act
      const res = await reply(file.sessionId, { prompt, runId: run.id });

      // Assert
      expect(res.status).toBe(400);
      expect(ctx.resumes).toEqual([]);
    });

    it("accepts a prompt of 2000 characters", async () => {
      // Arrange
      await turnCliOn();
      const { file, run } = await seedIdle();

      // Act
      const res = await reply(file.sessionId, { prompt: "a".repeat(2000), runId: run.id });

      // Assert
      expect(res.status).toBe(204);
    });

    it("returns 404 for an unknown session", async () => {
      // Arrange
      await turnCliOn();

      // Act
      const res = await reply("unknown", { prompt: "Continue", runId: "run-1" });

      // Assert
      expect(res.status).toBe(404);
    });
  });
});
