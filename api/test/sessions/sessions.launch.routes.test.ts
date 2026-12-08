import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sessionLaunches, sessionStops } from "../../src/features/sessions/sessions.table.js";
import { sessionScreenSchema, sessionsListSchema, type SessionRow as Session } from "../../src/features/sessions/sessions.schema.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildProjectFile, buildRunningStatusFile, buildSessionFile, rootKeyOf, transcriptFolderOf } from "../factories.js";
import { createTestContext, LAUNCHED_SESSION_ID } from "../setup.js";

// `session` BR-35, BR-36: a session Selo Ops launched is listed from its launch until the export sees it (a fake launcher
// here, never `claude`).

const slash = (path: string) => path.replace(/\\/g, "/");
const EPOCH_MS = Date.parse("2026-01-01T00:00:00.000Z");
const after = (seconds: number) => new Date(EPOCH_MS + seconds * 1000).toISOString();

describe("a launched session not yet seen by the export", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  const list = async (): Promise<Session[]> => {
    const res = await request(ctx.app).get("/v1/sessions");
    expect(res.status).toBe(200);
    return sessionsListSchema.parse(res.body).sessions;
  };
  const launchOne = async () => {
    const root = slash(ctx.code.repo("ledger-api"));
    ctx.seed.project(buildProjectFile({ root }));
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
    await request(ctx.app)
      .post(`/v1/projects/${rootKeyOf(root)}/sessions`)
      .send({ folder: root, command: "/selo-flow:pilot Ajoute un tag", title: "Ajoute un tag", isAutoMode: false })
      .expect(201);
    return root;
  };
  const codeOf = (res: request.Response) => (res.body as ProblemDetails).code;

  describe("POST /v1/projects/:id/sessions", () => {
    it("keeps the launch: its session id, job id, folder, request and time", async () => {
      // Act
      const root = await launchOne();

      // Assert
      expect(await ctx.db.select().from(sessionLaunches)).toEqual([
        { sessionId: LAUNCHED_SESSION_ID, jobId: "bg-1234", folder: root, request: "Ajoute un tag", launchedAt: new Date(EPOCH_MS) },
      ]);
    });

    it("keeps nothing when Claude Code's session id or job id is unknown", async () => {
      // Arrange
      ctx.answerLaunch(() => Promise.resolve({ id: "bg-1234", sessionId: null }));
      await launchOne();
      ctx.answerLaunch(() => Promise.resolve({ id: null, sessionId: LAUNCHED_SESSION_ID }));
      await launchOne();

      // Assert
      expect(await ctx.db.select().from(sessionLaunches)).toEqual([]);
      expect(await list()).toEqual([]);
    });
  });

  describe("GET /v1/sessions", () => {
    it("lists it « Démarrage… » from its launch, with its project, folder, request and origin, nothing the export gives", async () => {
      // Arrange
      const root = await launchOne();

      // Act
      const sessions = await list();

      // Assert
      expect(sessions).toHaveLength(1);
      expect(sessions[0]).toMatchObject({
        id: LAUNCHED_SESSION_ID,
        projectId: `${root}/.git`,
        folder: root,
        request: "Ajoute un tag",
        state: "starting",
        flow: "launch",
        origin: "cli",
        canStop: true,
        hasScreen: true,
        canArchive: false,
        canReply: false,
        isOutsideSelo: false,
        usage: null,
        desktopLink: null,
        createdAt: after(0),
        updatedAt: after(0),
      });
    });

    it("turns « Bloquée au démarrage » 30 s after its launch", async () => {
      // Arrange
      await launchOne();

      // Act / Assert
      ctx.clock.set(after(29));
      expect((await list())[0]).toMatchObject({ state: "starting" });
      ctx.clock.set(after(30));
      expect((await list())[0]).toMatchObject({ state: "start-blocked" });
    });

    it("leaves the list 1 h after its launch", async () => {
      // Arrange
      await launchOne();

      // Act
      ctx.clock.set(after(3600));

      // Assert
      expect(await list()).toEqual([]);
      expect(await ctx.db.select().from(sessionLaunches)).toEqual([]);
    });

    it("leaves the list once the export sees the session, which takes its place", async () => {
      // Arrange
      const root = await launchOne();

      // Act
      ctx.seed.session(buildSessionFile({ sessionId: LAUNCHED_SESSION_ID, root }));

      // Assert
      const sessions = await list();
      expect(sessions).toHaveLength(1);
      expect(sessions[0]).toMatchObject({ id: LAUNCHED_SESSION_ID, flow: "free", origin: "cli" });
      expect(await ctx.db.select().from(sessionLaunches)).toEqual([]);
    });

    it("leaves the list once a running process's status file names it, the session outside selo taking its place", async () => {
      // Arrange
      const root = await launchOne();
      const status = buildRunningStatusFile({ sessionId: LAUNCHED_SESSION_ID, cwd: root, kind: "bg", jobId: "bg-1234" });

      // Act
      ctx.seed.running(status);
      ctx.seed.transcript(transcriptFolderOf(root), LAUNCHED_SESSION_ID, [{ type: "user", uuid: "u-1", message: { role: "user", content: "Ajoute un tag" } }]);

      // Assert
      const sessions = await list();
      expect(sessions).toHaveLength(1);
      expect(sessions[0]).toMatchObject({ id: LAUNCHED_SESSION_ID, isOutsideSelo: true });
      expect(await ctx.db.select().from(sessionLaunches)).toEqual([]);
    });
  });

  describe("POST /v1/sessions/:id/stop", () => {
    it("stops it through Claude Code with its launch's job id, without confirmation, and it leaves the list", async () => {
      // Arrange
      await launchOne();
      ctx.clock.set(after(45));

      // Act
      const res = await request(ctx.app).post(`/v1/sessions/${LAUNCHED_SESSION_ID}/stop`);

      // Assert
      expect(res.status).toBe(204);
      expect(ctx.stops).toEqual(["bg-1234"]);
      expect(await list()).toEqual([]);
      expect(await ctx.db.select().from(sessionLaunches)).toEqual([]);
      expect(await ctx.db.select().from(sessionStops)).toEqual([{ sessionId: LAUNCHED_SESSION_ID, runId: `launch:${after(0)}`, stoppedAt: new Date(EPOCH_MS + 45_000), isBeforeReply: false, reason: null }]);
    });
  });

  describe("GET /v1/sessions/:id/screen", () => {
    it("reads its job's log with no status file naming its process", async () => {
      // Arrange
      await launchOne();
      ctx.answerScreen(() => Promise.resolve("Trust the MCP servers of this project?\r\n"));

      // Act
      const res = await request(ctx.app).get(`/v1/sessions/${LAUNCHED_SESSION_ID}/screen`);

      // Assert
      expect(res.status).toBe(200);
      expect(sessionScreenSchema.parse(res.body)).toEqual({ text: "Trust the MCP servers of this project?" });
      expect(ctx.screens).toEqual(["bg-1234"]);
    });

    it("returns 404 once it left the list", async () => {
      // Arrange
      await launchOne();
      ctx.clock.set(after(3600));

      // Act / Assert
      expect((await request(ctx.app).get(`/v1/sessions/${LAUNCHED_SESSION_ID}/screen`)).status).toBe(404);
    });
  });

  describe("refusals", () => {
    it("returns 409 launch_not_seen to an archive", async () => {
      // Arrange
      await launchOne();

      // Act
      const res = await request(ctx.app).put(`/v1/sessions/${LAUNCHED_SESSION_ID}/archive`);

      // Assert
      expect(res.status).toBe(409);
      expect(codeOf(res)).toBe("launch_not_seen");
      expect(ctx.stops).toEqual([]);
    });

    it("returns 409 not_resumable to a reply", async () => {
      // Arrange
      await launchOne();
      const [session] = await list();

      // Act
      const res = await request(ctx.app).post(`/v1/sessions/${LAUNCHED_SESSION_ID}/reply`).send({ prompt: "Continue", runId: session?.runId });

      // Assert
      expect(res.status).toBe(409);
      expect(codeOf(res)).toBe("not_resumable");
      expect(ctx.resumes).toEqual([]);
    });
  });
});
