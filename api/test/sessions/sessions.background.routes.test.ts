import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createSessionLinkRepository } from "../../src/features/sessions/sessions.repository.js";
import { sessionsListSchema, type SessionRow as Session } from "../../src/features/sessions/sessions.schema.js";
import { buildRun, buildRunningStatusFile, buildSessionFile, transcriptFolderOf } from "../factories.js";
import { createTestContext } from "../setup.js";

// `session` BR-34: a session runs in the background while it is an open CLI one whose background process runs.

const JOB_ID = "8a34d51d";
const DESKTOP_ID = "local_62342b42-d46b-4dbb-84d3-5d68c3e1f7e9";

describe("a session in the background", () => {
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

  describe("GET /v1/sessions", () => {
    it("says so of an open CLI session whose background process runs", async () => {
      // Arrange
      const file = await seedCli();
      seedRunning(file.sessionId);

      // Act / Assert
      expect(await only()).toMatchObject({ canStop: true, isInBackground: true });
    });

    it("does not of a CLI session whose process is gone, a stopped one, and a closed one", async () => {
      // Arrange
      const file = await seedCli();

      // Act / Assert
      expect(await only()).toMatchObject({ canStop: true, isInBackground: false });
      seedRunning(file.sessionId);
      await request(ctx.app).post(`/v1/sessions/${file.sessionId}/stop`).expect(204);
      expect(await only()).toMatchObject({ isStopped: true, isInBackground: false });
      ctx.seed.session({ ...file, status: "ended", close: { ok: true, blockers: [] }, current: buildRun({ phase: "job-done" }) });
      expect(await only()).toMatchObject({ isClosed: true, isInBackground: false });
    });

    it("does not of a closed session whose process still runs", async () => {
      // Arrange
      const file = await seedCli({ status: "ended", current: buildRun({ phase: "job-done" }) });
      seedRunning(file.sessionId);

      // Act / Assert
      expect(await only()).toMatchObject({ isClosed: true, isStopped: false, isInBackground: false });
    });

    it("says so of a session whose live status file has no job id, its kept one used", async () => {
      // Arrange
      const file = await seedCli();
      seedRunning(file.sessionId, { jobId: null });

      // Act / Assert
      expect(await only()).toMatchObject({ isInBackground: true });
    });

    it("says so of a background session outside selo", async () => {
      // Arrange
      const cwd = ctx.code.folder("scratch");
      const status = buildRunningStatusFile({ cwd, kind: "bg", jobId: JOB_ID });
      ctx.seed.running(status);
      ctx.seed.transcript(transcriptFolderOf(cwd), status.sessionId, [{ type: "user", uuid: "u-1", message: { role: "user", content: "Fix the build" } }]);

      // Act / Assert
      expect(await only()).toMatchObject({ isOutsideSelo: true, isInBackground: true });
    });

    it.each([
      ["the desktop app", { hostSessionId: DESKTOP_ID, entrypoint: "claude-desktop" }],
      ["a terminal", {}],
    ])("does not of a session %s runs", async (_name, status) => {
      // Arrange
      const file = buildSessionFile();
      ctx.seed.session(file);
      ctx.seed.running(buildRunningStatusFile({ sessionId: file.sessionId, ...status }));

      // Act / Assert
      expect(await only()).toMatchObject({ isInBackground: false });
    });
  });
});
