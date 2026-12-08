import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { LaunchError } from "../../src/features/launches/launches.launcher.js";
import { createSessionLinkRepository } from "../../src/features/sessions/sessions.repository.js";
import { sessionNextLaunches } from "../../src/features/sessions/sessions.table.js";
import { sessionsListSchema, type SessionRow as Session } from "../../src/features/sessions/sessions.schema.js";
import { buildProjectFile, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { createTestContext } from "../setup.js";

// sessions-live FR-89: an « Action suivante » launched from a session's current run, in a new session or as its reply, is
// kept by Selo Ops and listed with that run until the next one.

const COMMAND = "/selo-flow:review";
const slash = (path: string) => path.replace(/\\/g, "/");

describe("« Action suivante » launched", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
    const res = await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } });
    expect(res.status).toBe(200);
  });

  // An idle CLI session of the export, in a project's checkout, whose current run proposes the command.
  const seedSession = async () => {
    const root = slash(ctx.code.repo("ledger-api"));
    ctx.seed.project(buildProjectFile({ root }));
    const run = buildRun({ phase: "job-done", next: [{ text: "Relire", prompt: COMMAND }] });
    const file = buildSessionFile({ root, current: run });
    ctx.seed.session(file);
    await createSessionLinkRepository(ctx.db).saveMany([{ sessionId: file.sessionId, origin: "cli", jobId: "8a34d51d", bridgeSessionId: null, desktopSessionId: null }]);
    return { file, run, projectId: rootKeyOf(root) };
  };
  const listed = async (id: string): Promise<Session | undefined> => {
    const res = await request(ctx.app).get("/v1/sessions");
    expect(res.status).toBe(200);
    return sessionsListSchema.parse(res.body).sessions.find((s) => s.id === id);
  };
  const launch = (projectId: string, folder: string, extra: object = {}) =>
    request(ctx.app).post(`/v1/projects/${projectId}/sessions`).send({ folder, command: COMMAND, title: "Relire", isAutoMode: false, ...extra });
  const reply = (id: string, body: object) => request(ctx.app).post(`/v1/sessions/${id}/reply`).send(body);

  it("records a launch with its source and lists the command on the source's run, in a new session, with its time", async () => {
    // Arrange
    const { file, run, projectId } = await seedSession();

    // Act
    const res = await launch(projectId, file.root, { source: { sessionId: file.sessionId, runId: run.id } });

    // Assert
    expect(res.status).toBe(201);
    expect((await listed(file.sessionId))?.nextLaunches).toEqual([{ command: COMMAND, place: "new", launchedAt: ctx.clock.now().toISOString() }]);
  });

  it("records nothing for a launch without a source", async () => {
    // Arrange
    const { file, projectId } = await seedSession();

    // Act
    const res = await launch(projectId, file.root);

    // Assert
    expect(res.status).toBe(201);
    expect(await ctx.db.select().from(sessionNextLaunches)).toEqual([]);
    expect((await listed(file.sessionId))?.nextLaunches).toEqual([]);
  });

  it("records nothing when the launch fails", async () => {
    // Arrange
    const { file, run, projectId } = await seedSession();
    ctx.answerLaunch(() => Promise.reject(new LaunchError("launch-failed", "Not logged in")));

    // Act
    const res = await launch(projectId, file.root, { source: { sessionId: file.sessionId, runId: run.id } });

    // Assert
    expect(res.status).toBe(502);
    expect(await ctx.db.select().from(sessionNextLaunches)).toEqual([]);
  });

  it("keeps one row per command and run, a second launch refreshing its place and time", async () => {
    // Arrange
    const { file, run, projectId } = await seedSession();
    await launch(projectId, file.root, { source: { sessionId: file.sessionId, runId: run.id } }).expect(201);
    ctx.clock.set(new Date(ctx.clock.now().getTime() + 60_000).toISOString());

    // Act
    const res = await launch(projectId, file.root, { source: { sessionId: file.sessionId, runId: run.id } });

    // Assert
    expect(res.status).toBe(201);
    expect(await ctx.db.select().from(sessionNextLaunches)).toEqual([
      { sessionId: file.sessionId, runId: run.id, command: COMMAND, place: "new", launchedAt: ctx.clock.now() },
    ]);
  });

  it("returns 400 for a source without its run", async () => {
    // Arrange
    const { file, projectId } = await seedSession();

    // Act
    const res = await launch(projectId, file.root, { source: { sessionId: file.sessionId } });

    // Assert
    expect(res.status).toBe(400);
    expect(ctx.launches).toEqual([]);
  });

  it("records a reply marked as the « Action suivante » on the run it answered, in this session", async () => {
    // Arrange
    const { file, run } = await seedSession();

    // Act
    const res = await reply(file.sessionId, { prompt: COMMAND, runId: run.id, isNextAction: true });

    // Assert
    expect(res.status).toBe(204);
    expect((await listed(file.sessionId))?.nextLaunches).toEqual([{ command: COMMAND, place: "here", launchedAt: ctx.clock.now().toISOString() }]);
  });

  // `settings` BR-15: « Forcer pilot en fastlane » on, the « Action suivante » sent here is forced; a free reply is not.
  it("sends an « Action suivante » pilot command on the fastlane while « Forcer pilot en fastlane » is on", async () => {
    // Arrange
    const { file, run } = await seedSession();
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { forceFastlane: true } }).expect(200);

    // Act
    const res = await reply(file.sessionId, { prompt: "/selo-flow:pilot Ajoute un tag --blueprint", runId: run.id, isNextAction: true });

    // Assert
    expect(res.status).toBe(204);
    expect(ctx.resumes.map((r) => r.prompt)).toEqual(["/selo-flow:pilot Ajoute un tag --fastlane"]);
  });

  it("sends a free reply as typed while « Forcer pilot en fastlane » is on", async () => {
    // Arrange
    const { file, run } = await seedSession();
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { forceFastlane: true } }).expect(200);

    // Act
    const res = await reply(file.sessionId, { prompt: "/selo-flow:pilot Ajoute un tag --blueprint", runId: run.id });

    // Assert
    expect(res.status).toBe(204);
    expect(ctx.resumes.map((r) => r.prompt)).toEqual(["/selo-flow:pilot Ajoute un tag --blueprint"]);
  });

  it("offers no other reply on a run whose « Action suivante » was sent as its reply, even once the API forgot the reply", async () => {
    // Arrange: a fresh API knows the reply only from its record.
    const { file, run } = await seedSession();
    await ctx.db.insert(sessionNextLaunches).values({ sessionId: file.sessionId, runId: run.id, command: COMMAND, place: "here", launchedAt: ctx.clock.now() });

    // Act
    const session = await listed(file.sessionId);

    // Assert
    expect(session?.canReply).toBe(false);
  });

  it("records nothing for a free reply, even one typing the command", async () => {
    // Arrange
    const { file, run } = await seedSession();

    // Act
    const res = await reply(file.sessionId, { prompt: COMMAND, runId: run.id });

    // Assert
    expect(res.status).toBe(204);
    expect(await ctx.db.select().from(sessionNextLaunches)).toEqual([]);
  });

  it("records nothing when the reply fails", async () => {
    // Arrange
    const { file, run } = await seedSession();
    ctx.answerResume(() => Promise.reject(new LaunchError("launch-failed", "Not logged in")));

    // Act
    const res = await reply(file.sessionId, { prompt: COMMAND, runId: run.id, isNextAction: true });

    // Assert
    expect(res.status).toBe(502);
    expect(await ctx.db.select().from(sessionNextLaunches)).toEqual([]);
  });

  it("drops the command from the list once the session's next run starts", async () => {
    // Arrange
    const { file, run, projectId } = await seedSession();
    await launch(projectId, file.root, { source: { sessionId: file.sessionId, runId: run.id } }).expect(201);

    // Act
    ctx.seed.session({ ...file, runs: [run], current: buildRun({ phase: "job-done", next: [{ text: "Relire", prompt: COMMAND }] }) });

    // Assert
    expect((await listed(file.sessionId))?.nextLaunches).toEqual([]);
  });
});
