import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createSessionLinkRepository } from "../../src/features/sessions/sessions.repository.js";
import { StopError } from "../../src/features/sessions/sessions.stopper.js";
import { sessionArchives, sessionLinks, sessionStops } from "../../src/features/sessions/sessions.table.js";
import { sessionsListSchema, type SessionRow as Session } from "../../src/features/sessions/sessions.schema.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildRun, buildRunningStatusFile, buildSessionFile, buildStatusFile, transcriptFolderOf } from "../factories.js";
import { createTestContext } from "../setup.js";

// `session` BR-25, BR-26: a session's origin, its Remote Control link and the stop of a CLI session (a fake stopper
// here, never `claude stop`).

const DESKTOP_ID = "local_62342b42-d46b-4dbb-84d3-5d68c3e1f7e9";
const BRIDGE_ID = "session_01XTz987cY1i7tcjHwQ7HizK";
const JOB_ID = "8a34d51d";
const REMOTE_CONTROL_LINK = `claude://claude.ai/code/${BRIDGE_ID}`;

describe("CLI sessions", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  const list = async () => {
    const res = await request(ctx.app).get("/v1/sessions");
    expect(res.status).toBe(200);
    return sessionsListSchema.parse(res.body);
  };
  const only = async (): Promise<Session> => {
    const { sessions } = await list();
    expect(sessions).toHaveLength(1);
    return sessions[0]!;
  };
  // A background session of the export, its process running: its status file names its job and its Remote Control session.
  const seedCli = (overrides: Parameters<typeof buildSessionFile>[0] = {}, status: Parameters<typeof buildStatusFile>[0] = {}) => {
    const file = buildSessionFile(overrides);
    ctx.seed.session(file);
    ctx.seed.status(buildStatusFile({ sessionId: file.sessionId, kind: "bg", entrypoint: "cli", jobId: JOB_ID, bridgeSessionId: BRIDGE_ID, ...status }));
    return file;
  };
  const stop = (id: string) => request(ctx.app).post(`/v1/sessions/${id}/stop`);
  const archive = (id: string) => request(ctx.app).put(`/v1/sessions/${id}/archive`);

  describe("GET /v1/sessions", () => {
    it("reads a background session's origin, job id and Remote Control link from its status file, and keeps them once the file is gone", async () => {
      // Arrange
      const file = seedCli();

      // Act
      const seen = await only();
      ctx.clearStatus();
      const kept = await only();

      // Assert
      expect(seen).toMatchObject({ origin: "cli", remoteControlLink: REMOTE_CONTROL_LINK, desktopLink: null, isStopped: false, canStop: true });
      expect(kept).toMatchObject({ origin: "cli", remoteControlLink: REMOTE_CONTROL_LINK, desktopLink: null, canStop: true });
      expect(await ctx.db.select().from(sessionLinks)).toEqual([{ sessionId: file.sessionId, origin: "cli", jobId: JOB_ID, bridgeSessionId: BRIDGE_ID, desktopSessionId: null }]);
    });

    it("gives the App origin to a desktop-app session, its Remote Control link beside its desktop link", async () => {
      // Arrange
      const file = buildSessionFile();
      ctx.seed.session(file);
      ctx.seed.status(buildStatusFile({ sessionId: file.sessionId, hostSessionId: DESKTOP_ID, bridgeSessionId: BRIDGE_ID }));

      // Act
      const session = await only();

      // Assert
      expect(session).toMatchObject({ origin: "app", desktopLink: `claude://claude.ai/epitaxy/${DESKTOP_ID}`, remoteControlLink: REMOTE_CONTROL_LINK, canStop: false });
    });

    it("gives no origin to a terminal session, keeping its Remote Control link", async () => {
      // Arrange
      const file = buildSessionFile();
      ctx.seed.session(file);
      ctx.seed.status(buildStatusFile({ sessionId: file.sessionId, entrypoint: "cli", bridgeSessionId: BRIDGE_ID }));

      // Act
      const session = await only();
      ctx.clearStatus();
      const kept = await only();

      // Assert
      expect(session).toMatchObject({ origin: null, desktopLink: null, remoteControlLink: REMOTE_CONTROL_LINK });
      expect(kept.remoteControlLink).toBe(REMOTE_CONTROL_LINK);
    });

    it("gives no origin nor link to a session no status file ever named", async () => {
      // Arrange
      ctx.seed.session(buildSessionFile());

      // Act
      const session = await only();

      // Assert
      expect(session).toMatchObject({ origin: null, desktopLink: null, remoteControlLink: null, isStopped: false, canStop: false });
      expect(await ctx.db.select().from(sessionLinks)).toEqual([]);
    });

    it("completes a launched session's link from its status file once seen, keeping its origin", async () => {
      // Arrange
      const file = buildSessionFile();
      ctx.seed.session(file);
      await createSessionLinkRepository(ctx.db).saveMany([{ sessionId: file.sessionId, origin: "cli", jobId: "bg-1", bridgeSessionId: null, desktopSessionId: null }]);
      const before = await only();
      ctx.seed.status(buildStatusFile({ sessionId: file.sessionId, kind: "bg", entrypoint: "cli", jobId: JOB_ID, bridgeSessionId: BRIDGE_ID }));

      // Act
      const after = await only();

      // Assert
      expect(before).toMatchObject({ origin: "cli", remoteControlLink: null, canStop: true });
      expect(after).toMatchObject({ origin: "cli", remoteControlLink: REMOTE_CONTROL_LINK, canStop: true });
      expect(await ctx.db.select().from(sessionLinks)).toEqual([{ sessionId: file.sessionId, origin: "cli", jobId: JOB_ID, bridgeSessionId: BRIDGE_ID, desktopSessionId: null }]);
    });

    it("keeps neither a job id nor a Remote Control id that is no plain token", async () => {
      // Arrange
      const file = seedCli({}, { jobId: "8a34d51d; rm -rf /", bridgeSessionId: "session_01/../evil" });

      // Act
      const session = await only();

      // Assert
      expect(session).toMatchObject({ origin: "cli", remoteControlLink: null, canStop: false });
      expect(await ctx.db.select().from(sessionLinks)).toEqual([{ sessionId: file.sessionId, origin: "cli", jobId: null, bridgeSessionId: null, desktopSessionId: null }]);
    });

    it("computes a session outside selo's origin and Remote Control link from its status file, storing nothing", async () => {
      // Arrange
      const cwd = ctx.code.folder("scratch");
      const status = buildRunningStatusFile({ cwd, kind: "bg", jobId: JOB_ID, bridgeSessionId: BRIDGE_ID });
      ctx.seed.running(status);
      ctx.seed.transcript(transcriptFolderOf(cwd), status.sessionId, [{ type: "user", uuid: "u-1", message: { role: "user", content: "Fix the build" } }]);

      // Act
      const session = await only();

      // Assert
      expect(session).toMatchObject({ isOutsideSelo: true, origin: "cli", remoteControlLink: REMOTE_CONTROL_LINK, isStopped: false, canStop: true });
      expect(await ctx.db.select().from(sessionLinks)).toEqual([]);
    });
  });

  describe("POST /v1/sessions/:id/stop", () => {
    it.each([["working"], ["awaiting-answer"], ["job-done"]] as const)("stops a CLI session in state %s through Claude Code, and reads it stopped until a new run starts", async (phase) => {
      // Arrange
      ctx.clock.set("2026-03-01T08:00:00.000Z");
      const run = buildRun({ phase });
      const file = seedCli({ current: run });

      // Act
      const res = await stop(file.sessionId);

      // Assert
      expect(res.status).toBe(204);
      expect(ctx.stops).toEqual([JOB_ID]);
      expect(await ctx.db.select().from(sessionStops)).toEqual([{ sessionId: file.sessionId, runId: run.id, stoppedAt: new Date("2026-03-01T08:00:00.000Z"), isBeforeReply: false, reason: null }]);
      expect(await only()).toMatchObject({ state: "stopped", isStopped: true, canStop: false, error: null });
      const next = buildRun({ phase: "working" });
      ctx.seed.session({ ...file, writtenAt: "2026-03-01T08:00:00.000Z", current: next, runs: [next, run] });
      expect(await only()).toMatchObject({ state: "working", isStopped: false, canStop: true });
    });

    it("refuses a second stop while the first one runs, so Claude Code stops the job once", async () => {
      // Arrange
      const file = seedCli();
      ctx.answerStop(() => new Promise((resolve) => setTimeout(resolve, 100)));

      // Act
      const [first, second] = await Promise.all([stop(file.sessionId), stop(file.sessionId)]);

      // Assert
      expect([first.status, second.status].sort()).toEqual([204, 409]);
      expect(ctx.stops).toEqual([JOB_ID]);
      expect(await ctx.db.select().from(sessionStops)).toHaveLength(1);
    });

    it("stops a CLI session whose status file is gone, from the job id kept", async () => {
      // Arrange
      const file = seedCli();
      await list();
      ctx.clearStatus();

      // Act
      const res = await stop(file.sessionId);

      // Assert
      expect(res.status).toBe(204);
      expect(ctx.stops).toEqual([JOB_ID]);
    });

    it("stops a background session outside selo from its status file's job id", async () => {
      // Arrange
      const cwd = ctx.code.folder("scratch");
      const status = buildRunningStatusFile({ cwd, kind: "bg", jobId: JOB_ID, bridgeSessionId: BRIDGE_ID });
      ctx.seed.running(status);
      ctx.seed.transcript(transcriptFolderOf(cwd), status.sessionId, [{ type: "user", uuid: "u-1", message: { role: "user", content: "Fix the build" } }]);

      // Act
      const res = await stop(status.sessionId);

      // Assert
      expect(res.status).toBe(204);
      expect(ctx.stops).toEqual([JOB_ID]);
      expect(await only()).toMatchObject({ isOutsideSelo: true, state: "stopped", isStopped: true });
    });

    it("returns 409 not_cli_session and stops nothing for a desktop-app session", async () => {
      // Arrange
      const file = buildSessionFile();
      ctx.seed.session(file);
      ctx.seed.status(buildStatusFile({ sessionId: file.sessionId, hostSessionId: DESKTOP_ID, jobId: JOB_ID }));

      // Act
      const res = await stop(file.sessionId);

      // Assert
      expect(res.status).toBe(409);
      expect((res.body as ProblemDetails).code).toBe("not_cli_session");
      expect(ctx.stops).toEqual([]);
    });

    it("returns 409 not_cli_session for a session of unknown origin", async () => {
      // Arrange
      const file = buildSessionFile();
      ctx.seed.session(file);

      // Act
      const res = await stop(file.sessionId);

      // Assert
      expect(res.status).toBe(409);
      expect((res.body as ProblemDetails).code).toBe("not_cli_session");
    });

    it("returns 409 already_stopped and stops nothing a second time", async () => {
      // Arrange
      const file = seedCli();
      await stop(file.sessionId).expect(204);

      // Act
      const res = await stop(file.sessionId);

      // Assert
      expect(res.status).toBe(409);
      expect((res.body as ProblemDetails).code).toBe("already_stopped");
      expect(ctx.stops).toEqual([JOB_ID]);
    });

    it("returns 409 no_job_id for a CLI session whose job id is unknown", async () => {
      // Arrange
      const file = buildSessionFile();
      ctx.seed.session(file);
      await createSessionLinkRepository(ctx.db).saveMany([{ sessionId: file.sessionId, origin: "cli", jobId: null, bridgeSessionId: null, desktopSessionId: null }]);

      // Act
      const res = await stop(file.sessionId);

      // Assert
      expect(res.status).toBe(409);
      expect((res.body as ProblemDetails).code).toBe("no_job_id");
      expect(ctx.stops).toEqual([]);
    });

    it("returns 409 session_closed for a CLI session ended in Claude Code", async () => {
      // Arrange
      const file = seedCli({ status: "ended", current: buildRun({ phase: "job-done" }) });

      // Act
      const res = await stop(file.sessionId);

      // Assert
      expect(res.status).toBe(409);
      expect((res.body as ProblemDetails).code).toBe("session_closed");
      expect(ctx.stops).toEqual([]);
      expect(await only()).toMatchObject({ canStop: false });
    });

    it("returns 502 stop_failed with Claude Code's words, and reads the session as it was", async () => {
      // Arrange
      const file = seedCli({ current: buildRun({ phase: "working" }) });
      ctx.answerStop(() => Promise.reject(new StopError("stop-failed", "No background session 8a34d51d")));

      // Act
      const res = await stop(file.sessionId);

      // Assert
      expect(res.status).toBe(502);
      expect(res.body as ProblemDetails).toMatchObject({ code: "stop_failed", detail: "No background session 8a34d51d" });
      expect(await ctx.db.select().from(sessionStops)).toEqual([]);
      expect(await only()).toMatchObject({ state: "working", isStopped: false });
    });

    it("returns 502 claude_not_found when Claude Code is missing", async () => {
      // Arrange
      const file = seedCli();
      ctx.answerStop(() => Promise.reject(new StopError("missing-binary", "spawn claude ENOENT")));

      // Act
      const res = await stop(file.sessionId);

      // Assert
      expect(res.status).toBe(502);
      expect((res.body as ProblemDetails).code).toBe("claude_not_found");
    });

    it("returns 504 stop_timeout when Claude Code does not answer in time", async () => {
      // Arrange
      const file = seedCli();
      ctx.answerStop(() => Promise.reject(new StopError("timeout", null)));

      // Act
      const res = await stop(file.sessionId);

      // Assert
      expect(res.status).toBe(504);
      expect((res.body as ProblemDetails).code).toBe("stop_timeout");
    });

    it("returns 404 for a session neither in the export nor running", async () => {
      // Act
      const res = await stop("missing");

      // Assert
      expect(res.status).toBe(404);
      expect(ctx.stops).toEqual([]);
    });
  });

  describe("PUT /v1/sessions/:id/archive", () => {
    it("stops an open CLI session first, then archives it", async () => {
      // Arrange
      ctx.clock.set("2026-03-01T08:00:00.000Z");
      const run = buildRun({ phase: "working" });
      const file = seedCli({ current: run });

      // Act
      const res = await archive(file.sessionId);

      // Assert
      expect(res.status).toBe(204);
      expect(ctx.stops).toEqual([JOB_ID]);
      expect(await ctx.db.select().from(sessionStops)).toEqual([{ sessionId: file.sessionId, runId: run.id, stoppedAt: new Date("2026-03-01T08:00:00.000Z"), isBeforeReply: false, reason: null }]);
      expect(await ctx.db.select().from(sessionArchives)).toEqual([{ sessionId: file.sessionId, runId: run.id, archivedAt: new Date("2026-03-01T08:00:00.000Z"), archivedWith: null }]);
      expect(await only()).toMatchObject({ isArchived: true, isStopped: true, state: "stopped" });
    });

    it("archives nothing when the stop fails, and says why", async () => {
      // Arrange
      const file = seedCli({ current: buildRun({ phase: "working" }) });
      ctx.answerStop(() => Promise.reject(new StopError("stop-failed", "No background session 8a34d51d")));

      // Act
      const res = await archive(file.sessionId);

      // Assert
      expect(res.status).toBe(502);
      expect(res.body as ProblemDetails).toMatchObject({ code: "stop_failed", detail: "No background session 8a34d51d" });
      expect(await ctx.db.select().from(sessionArchives)).toEqual([]);
      expect(await ctx.db.select().from(sessionStops)).toEqual([]);
      expect(await only()).toMatchObject({ isArchived: false, isStopped: false });
    });

    it("stops nothing when archiving a desktop-app session", async () => {
      // Arrange
      const file = buildSessionFile({ current: buildRun({ phase: "working" }) });
      ctx.seed.session(file);
      ctx.seed.status(buildStatusFile({ sessionId: file.sessionId, hostSessionId: DESKTOP_ID, jobId: JOB_ID }));

      // Act
      const res = await archive(file.sessionId);

      // Assert
      expect(res.status).toBe(204);
      expect(ctx.stops).toEqual([]);
      expect(await only()).toMatchObject({ isArchived: true, isStopped: false });
    });

    it("stops nothing when archiving a CLI session already stopped, or one ended in Claude Code", async () => {
      // Arrange
      const stopped = seedCli({ sessionId: "stopped" });
      await stop("stopped").expect(204);
      seedCli({ sessionId: "closed", status: "ended", current: buildRun({ phase: "job-done" }) });

      // Act
      const first = await archive(stopped.sessionId);
      const second = await archive("closed");

      // Assert
      expect(first.status).toBe(204);
      expect(second.status).toBe(204);
      expect(ctx.stops).toEqual([JOB_ID]);
      expect((await ctx.db.select().from(sessionArchives)).map((a) => a.sessionId).sort()).toEqual(["closed", "stopped"]);
    });
  });
});
