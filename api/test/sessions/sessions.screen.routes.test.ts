import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createSessionLinkRepository } from "../../src/features/sessions/sessions.repository.js";
import { ScreenError } from "../../src/features/sessions/sessions.screen.js";
import { sessionScreenSchema, sessionsListSchema, type SessionRow as Session } from "../../src/features/sessions/sessions.schema.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildRun, buildRunningStatusFile, buildSessionFile, transcriptFolderOf } from "../factories.js";
import { createTestContext } from "../setup.js";

// `session` BR-34, sessions-live FR-76: a CLI session's screen, read through Claude Code's log of its background job (a
// fake screen reader here, never `claude logs`), only while its background process runs.

const ESC = "\x1b";
const JOB_ID = "8a34d51d";
const DESKTOP_ID = "local_62342b42-d46b-4dbb-84d3-5d68c3e1f7e9";

describe("a session's screen", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  const only = async (): Promise<Session> => {
    const res = await request(ctx.app).get("/v1/sessions");
    expect(res.status).toBe(200);
    const { sessions } = sessionsListSchema.parse(res.body);
    expect(sessions).toHaveLength(1);
    return sessions[0]!;
  };
  // An open CLI session of the export, its job id kept.
  const seedCli = async (overrides: Parameters<typeof buildSessionFile>[0] = {}) => {
    const file = buildSessionFile(overrides);
    ctx.seed.session(file);
    await createSessionLinkRepository(ctx.db).saveMany([{ sessionId: file.sessionId, origin: "cli", jobId: JOB_ID, bridgeSessionId: null, desktopSessionId: null }]);
    return file;
  };
  // Its background process runs: a live status file names the session.
  const seedRunning = (sessionId: string, overrides: Parameters<typeof buildRunningStatusFile>[0] = {}) =>
    ctx.seed.running(buildRunningStatusFile({ sessionId, kind: "bg", jobId: JOB_ID, ...overrides }));
  const screen = (id: string) => request(ctx.app).get(`/v1/sessions/${id}/screen`);
  const codeOf = (res: request.Response) => (res.body as ProblemDetails).code;

  describe("GET /v1/sessions", () => {
    it("gives a screen to an open CLI session whose background process runs", async () => {
      // Arrange
      const file = await seedCli();
      seedRunning(file.sessionId);

      // Act / Assert
      expect(await only()).toMatchObject({ canStop: true, hasScreen: true });
      expect(ctx.screens).toEqual([]);
    });

    it("gives none to a CLI session whose process is gone, to a stopped one, and to a closed one", async () => {
      // Arrange
      const file = await seedCli();

      // Act / Assert
      expect(await only()).toMatchObject({ canStop: true, hasScreen: false });
      seedRunning(file.sessionId);
      await request(ctx.app).post(`/v1/sessions/${file.sessionId}/stop`).expect(204);
      expect(await only()).toMatchObject({ isStopped: true, hasScreen: false });
      ctx.seed.session({ ...file, status: "ended", close: { ok: true, blockers: [] }, current: buildRun({ phase: "job-done" }) });
      expect(await only()).toMatchObject({ isClosed: true, hasScreen: false });
    });

    it("gives a screen to a background session outside selo", async () => {
      // Arrange
      const cwd = ctx.code.folder("scratch");
      const status = buildRunningStatusFile({ cwd, kind: "bg", jobId: JOB_ID });
      ctx.seed.running(status);
      ctx.seed.transcript(transcriptFolderOf(cwd), status.sessionId, [{ type: "user", uuid: "u-1", message: { role: "user", content: "Fix the build" } }]);

      // Act / Assert
      expect(await only()).toMatchObject({ isOutsideSelo: true, hasScreen: true });
    });
  });

  describe("GET /v1/sessions/:id/screen", () => {
    it("reads Claude Code's log of the session's job and gives its text laid out, colours left out", async () => {
      // Arrange
      const file = await seedCli();
      seedRunning(file.sessionId);
      ctx.answerScreen(() => Promise.resolve(`${ESC}[1;1H${ESC}[1mClaude${ESC}[22m${ESC}[3Ccode${ESC}[2;3H${ESC}[32m>${ESC}[39m ready\r\n`));

      // Act
      const res = await screen(file.sessionId);

      // Assert
      expect(res.status).toBe(200);
      expect(sessionScreenSchema.parse(res.body)).toEqual({ text: "Claude   code\n  > ready" });
      expect(ctx.screens).toEqual([JOB_ID]);
    });

    it("takes the job id of the live status file over the one kept", async () => {
      // Arrange
      const file = await seedCli();
      seedRunning(file.sessionId, { jobId: "bg-9999" });

      // Act
      const res = await screen(file.sessionId);

      // Assert
      expect(res.status).toBe(200);
      expect(ctx.screens).toEqual(["bg-9999"]);
    });

    it("reads the screen of a session whose live status file names no job id, from the one kept", async () => {
      // Arrange
      const file = await seedCli();
      seedRunning(file.sessionId, { jobId: null });

      // Act
      const res = await screen(file.sessionId);

      // Assert
      expect(res.status).toBe(200);
      expect(ctx.screens).toEqual([JOB_ID]);
    });

    it("gives an empty text for an empty screen", async () => {
      // Arrange
      const file = await seedCli();
      seedRunning(file.sessionId);

      // Act
      const res = await screen(file.sessionId);

      // Assert
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ text: "" });
    });

    it("returns 409 no_screen for a desktop-app session", async () => {
      // Arrange
      const file = buildSessionFile();
      ctx.seed.session(file);
      ctx.seed.running(buildRunningStatusFile({ sessionId: file.sessionId, hostSessionId: DESKTOP_ID, entrypoint: "claude-desktop" }));

      // Act
      const res = await screen(file.sessionId);

      // Assert
      expect(res.status).toBe(409);
      expect(codeOf(res)).toBe("no_screen");
      expect(ctx.screens).toEqual([]);
    });

    it("returns 409 no_screen for a terminal session", async () => {
      // Arrange
      const file = buildSessionFile();
      ctx.seed.session(file);
      ctx.seed.running(buildRunningStatusFile({ sessionId: file.sessionId }));

      // Act
      const res = await screen(file.sessionId);

      // Assert
      expect(res.status).toBe(409);
      expect(codeOf(res)).toBe("no_screen");
    });

    it("returns 409 no_screen for a CLI session whose background process is gone", async () => {
      // Arrange
      const file = await seedCli();

      // Act
      const res = await screen(file.sessionId);

      // Assert
      expect(res.status).toBe(409);
      expect(codeOf(res)).toBe("no_screen");
      expect(ctx.screens).toEqual([]);
    });

    it("returns 409 no_screen for a stopped CLI session", async () => {
      // Arrange
      const file = await seedCli();
      seedRunning(file.sessionId);
      await request(ctx.app).post(`/v1/sessions/${file.sessionId}/stop`).expect(204);

      // Act
      const res = await screen(file.sessionId);

      // Assert
      expect(res.status).toBe(409);
      expect(codeOf(res)).toBe("no_screen");
    });

    it("returns 409 no_screen for a closed CLI session", async () => {
      // Arrange
      const file = await seedCli({ status: "ended", current: buildRun({ phase: "job-done" }) });
      seedRunning(file.sessionId);

      // Act
      const res = await screen(file.sessionId);

      // Assert
      expect(res.status).toBe(409);
      expect(codeOf(res)).toBe("no_screen");
    });

    it("returns 404 for an unknown session", async () => {
      // Act
      const res = await screen("00000000-0000-4000-8000-00000000dead");

      // Assert
      expect(res.status).toBe(404);
    });

    it("returns 502 screen_failed when the log fails, exits non-zero or passes 5 s", async () => {
      // Arrange
      const file = await seedCli();
      seedRunning(file.sessionId);
      ctx.answerScreen(() => Promise.reject(new ScreenError("timeout")));

      // Act
      const res = await screen(file.sessionId);

      // Assert
      expect(res.status).toBe(502);
      expect(res.body as ProblemDetails).toMatchObject({ code: "screen_failed", detail: "timeout" });
    });
  });
});
