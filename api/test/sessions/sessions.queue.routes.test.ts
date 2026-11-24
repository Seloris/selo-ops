import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { LaunchError } from "../../src/features/launches/launches.launcher.js";
import { createSessionLinkRepository } from "../../src/features/sessions/sessions.repository.js";
import { sessionStops } from "../../src/features/sessions/sessions.table.js";
import { queuedRepliesResponseSchema, queuedReplySchema } from "../../src/features/sessions/sessions.schema.js";
import type { ExportRun, SessionFile } from "../../src/features/sessions/sessions.export.js";
import { attachmentSchema } from "../../src/features/attachments/attachments.schema.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildRun, buildRunningStatusFile, buildSessionFile } from "../factories.js";
import { createTestContext } from "../setup.js";

// `session` BR-59: a message typed while a CLI session works waits in Selo Ops, then goes as its reply once its turn ends
// (a fake launcher here, never `claude`).

const JOB_ID = "8a34d51d";

describe("/v1/sessions/:id/queue", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext({ replyStopPoll: { intervalMs: 10, attempts: 5 } });
  });

  beforeEach(async () => {
    await ctx.reset();
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
  });

  // A CLI session at work in the background: its link kept and its process live.
  const seedWorking = async (): Promise<SessionFile> => {
    const file = buildSessionFile({ current: buildRun({ phase: "working" }) });
    ctx.seed.session(file);
    await createSessionLinkRepository(ctx.db).saveMany([{ sessionId: file.sessionId, origin: "cli", jobId: JOB_ID, bridgeSessionId: null, desktopSessionId: null }]);
    ctx.seed.running(buildRunningStatusFile({ sessionId: file.sessionId, kind: "bg", jobId: JOB_ID, status: "busy" }));
    return file;
  };
  // Its turn ended and its process gone, so that the reply resumes it at once.
  const endTurn = (file: SessionFile, phase: ExportRun["phase"] = "turn-ended") => {
    ctx.clearStatus();
    const current = { ...file.current!, phase };
    ctx.seed.session({ ...file, current, runs: [current] });
  };
  const queue = (id: string, body: object) => request(ctx.app).post(`/v1/sessions/${id}/queue`).send(body);
  const listOf = async (id: string) => queuedRepliesResponseSchema.parse((await request(ctx.app).get(`/v1/sessions/${id}/queue`).expect(200)).body).items;
  const codeOf = (res: request.Response) => (res.body as ProblemDetails).code;
  const upload = async () => attachmentSchema.parse((await request(ctx.app).post("/v1/attachments").set("Content-Type", "application/octet-stream").set("X-File-Name", "shot.png").send(Buffer.from("89504e470d0a1a0a0000", "hex")).expect(201)).body);

  it("queues a message for a session at work and lists it", async () => {
    // Arrange
    const file = await seedWorking();

    // Act
    const res = await queue(file.sessionId, { prompt: "  Ajoute aussi un test  " });

    // Assert
    expect(res.status).toBe(201);
    const item = queuedReplySchema.parse(res.body);
    expect(item).toMatchObject({ prompt: "Ajoute aussi un test", attachments: [] });
    expect(await listOf(file.sessionId)).toEqual([item]);
  });

  it("refuses a session that takes a reply now", async () => {
    // Arrange
    const file = await seedWorking();
    endTurn(file);

    // Act
    const res = await queue(file.sessionId, { prompt: "Et ensuite ?" });

    // Assert
    expect(res.status).toBe(409);
    expect(codeOf(res)).toBe("not_queueable");
  });

  it("refuses a session at work outside the background (a terminal)", async () => {
    // Arrange
    const file = buildSessionFile({ current: buildRun({ phase: "working" }) });
    ctx.seed.session(file);

    // Act
    const res = await queue(file.sessionId, { prompt: "Et ensuite ?" });

    // Assert
    expect(codeOf(res)).toBe("not_queueable");
  });

  it("refuses a sixth message", async () => {
    // Arrange
    const file = await seedWorking();
    for (const n of [1, 2, 3, 4, 5]) await queue(file.sessionId, { prompt: `Message ${String(n)}` }).expect(201);

    // Act
    const res = await queue(file.sessionId, { prompt: "Message 6" });

    // Assert
    expect(res.status).toBe(409);
    expect(codeOf(res)).toBe("queue_full");
  });

  it("refuses a file beyond the 5 a reply takes, counted across the queued messages", async () => {
    // Arrange
    const file = await seedWorking();
    const shots = await Promise.all([1, 2, 3, 4, 5, 6].map(() => upload()));
    await queue(file.sessionId, { prompt: "Les quatre premières", attachments: shots.slice(0, 4).map((s) => s.id) }).expect(201);

    // Act
    const res = await queue(file.sessionId, { prompt: "Et deux de plus", attachments: shots.slice(4).map((s) => s.id) });

    // Assert
    expect(codeOf(res)).toBe("queue_full");
  });

  it("tries a failed send again a minute later, never on the next tick", async () => {
    // Arrange
    const file = await seedWorking();
    await queue(file.sessionId, { prompt: "Ajoute aussi un test" }).expect(201);
    endTurn(file);
    ctx.answerResume(() => Promise.reject(new LaunchError("launch-failed", "Not logged in")));
    const watch = ctx.watch();
    await watch.tick();
    await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
    ctx.answerResume((input) => Promise.resolve({ id: "bg-5678", sessionId: input.sessionId }));

    // Act
    await watch.tick();
    const early = ctx.resumes.length;
    ctx.clock.set(new Date(ctx.clock.now().getTime() + 60_000));
    await watch.tick();

    // Assert
    expect(early).toBe(1);
    await vi.waitFor(async () => expect(await listOf(file.sessionId)).toEqual([]));
    expect(ctx.resumes).toHaveLength(2);
  });

  it("refuses to cancel a message on its way", async () => {
    // Arrange
    const file = await seedWorking();
    const item = queuedReplySchema.parse((await queue(file.sessionId, { prompt: "Ajoute aussi un test" })).body);
    endTurn(file);
    let land = () => undefined as void;
    ctx.answerResume((input) => new Promise((resolve) => (land = () => resolve({ id: "bg-5678", sessionId: input.sessionId }))));
    await ctx.watch().tick();
    await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));

    // Act
    const res = await request(ctx.app).delete(`/v1/sessions/${file.sessionId}/queue/${item.id}`);
    land();

    // Assert
    expect(res.status).toBe(409);
    expect(codeOf(res)).toBe("queue_sending");
  });

  it("drops them once the session's folder is gone", async () => {
    // Arrange
    const file = await seedWorking();
    await queue(file.sessionId, { prompt: "Ajoute aussi un test" }).expect(201);
    ctx.clearStatus();
    const current = { ...file.current!, phase: "stopped" as const };
    ctx.seed.session({ ...file, status: "ended", root: `${ctx.code.dir}/gone-worktree`, current, runs: [current] });

    // Act
    await ctx.watch().tick();

    // Assert
    expect(await listOf(file.sessionId)).toEqual([]);
    expect(ctx.resumes).toEqual([]);
  });

  it("sends nothing while the session works", async () => {
    // Arrange
    const file = await seedWorking();
    await queue(file.sessionId, { prompt: "Ajoute aussi un test" }).expect(201);

    // Act
    await ctx.watch().tick();

    // Assert
    expect(ctx.resumes).toEqual([]);
    expect(await listOf(file.sessionId)).toHaveLength(1);
  });

  it("sends every queued message, in order, as one reply once the turn ends, its files included", async () => {
    // Arrange
    const file = await seedWorking();
    const shot = await upload();
    await queue(file.sessionId, { prompt: "Ajoute aussi un test" }).expect(201);
    await queue(file.sessionId, { prompt: "Et la capture", attachments: [shot.id] }).expect(201);
    endTurn(file);

    // Act
    await ctx.watch().tick();

    // Assert
    await vi.waitFor(async () => expect(await listOf(file.sessionId)).toEqual([]));
    expect(ctx.resumes).toHaveLength(1);
    expect(ctx.resumes[0]).toMatchObject({ sessionId: file.sessionId, prompt: `Ajoute aussi un test\n\nEt la capture\n\n[attached: ${shot.path}]` });
  });

  it("sends them to a turn ended on a question in its text", async () => {
    // Arrange
    const file = await seedWorking();
    await queue(file.sessionId, { prompt: "Oui, vas-y" }).expect(201);
    endTurn(file, "awaiting-answer");

    // Act
    await ctx.watch().tick();

    // Assert
    await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
  });

  it("keeps them while the person's stop holds the run", async () => {
    // Arrange
    const file = await seedWorking();
    await queue(file.sessionId, { prompt: "Ajoute aussi un test" }).expect(201);
    endTurn(file, "stopped");
    await ctx.db.insert(sessionStops).values({ sessionId: file.sessionId, runId: file.current!.id, stoppedAt: ctx.clock.now(), isBeforeReply: false });

    // Act
    await ctx.watch().tick();

    // Assert
    expect(ctx.resumes).toEqual([]);
    expect(await listOf(file.sessionId)).toHaveLength(1);
  });

  it("drops them once the session is archived", async () => {
    // Arrange
    const file = await seedWorking();
    await queue(file.sessionId, { prompt: "Ajoute aussi un test" }).expect(201);
    await request(ctx.app).put(`/v1/sessions/${file.sessionId}/archive`).expect(204);

    // Act
    await ctx.watch().tick();

    // Assert
    expect(await listOf(file.sessionId)).toEqual([]);
    expect(ctx.resumes).toEqual([]);
  });

  it("cancels a queued message, and answers 404 for one gone", async () => {
    // Arrange
    const file = await seedWorking();
    const kept = queuedReplySchema.parse((await queue(file.sessionId, { prompt: "Garde-moi" })).body);
    const dropped = queuedReplySchema.parse((await queue(file.sessionId, { prompt: "Annule-moi" })).body);

    // Act
    await request(ctx.app).delete(`/v1/sessions/${file.sessionId}/queue/${dropped.id}`).expect(204);
    const again = await request(ctx.app).delete(`/v1/sessions/${file.sessionId}/queue/${dropped.id}`);

    // Assert
    expect(again.status).toBe(404);
    expect(await listOf(file.sessionId)).toEqual([kept]);
  });
});
