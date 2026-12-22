import { randomUUID } from "node:crypto";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { LaunchError } from "../../src/features/launches/launches.launcher.js";
import { createSessionLinkRepository } from "../../src/features/sessions/sessions.repository.js";
import { StopError } from "../../src/features/sessions/sessions.stopper.js";
import { sessionStops } from "../../src/features/sessions/sessions.table.js";
import { queuedRepliesResponseSchema, queuedReplySchema, sessionsListSchema } from "../../src/features/sessions/sessions.schema.js";
import type { ExportRun, SessionFile } from "../../src/features/sessions/sessions.export.js";
import { attachmentSchema } from "../../src/features/attachments/attachments.schema.js";
import { createAppSettingsRepository } from "../../src/features/settings/settings.repository.js";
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
    ctx.clock.set(new Date(ctx.clock.now().getTime() + 60_000).toISOString());
    await watch.tick();

    // Assert
    expect(early).toBe(1);
    await vi.waitFor(async () => expect(await listOf(file.sessionId)).toEqual([]));
    expect(ctx.resumes).toHaveLength(2);
  });

  it("never sends on a run the session left during the tick", async () => {
    // Arrange: the clock, read once the tick holds its list, writes the new run.
    const file = await seedWorking();
    await queue(file.sessionId, { prompt: "Ajoute aussi un test" }).expect(201);
    endTurn(file);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const now = ctx.clock.now();
    const clock = vi.spyOn(ctx.clock, "now").mockImplementation(() => {
      const next = buildRun({ id: "run-after-reply", phase: "working" });
      ctx.seed.session({ ...file, current: next, runs: [file.current!, next] });
      return now;
    });

    // Act
    await ctx.watch().tick();
    await vi.waitFor(() => expect(error).toHaveBeenCalled()).finally(() => clock.mockRestore());

    // Assert
    expect(error.mock.calls).toEqual([[expect.stringContaining("not sent its queued messages"), expect.stringContaining("run_changed")]]);
    error.mockRestore();
    expect(ctx.resumes).toEqual([]);
    expect(await listOf(file.sessionId)).toHaveLength(1);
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

  // sessions-live FR-151: « Envoyer maintenant » interrupts the turn and sends the queue at once.
  // Claude Code's stop ends the job with its status file.
  const sendNow = (id: string) => {
    ctx.answerStop(() => {
      ctx.clearStatus();
      return Promise.resolve();
    });
    return request(ctx.app).post(`/v1/sessions/${id}/queue/send`);
  };

  it("sends every queued message now, in order with its files, once the session's job is stopped", async () => {
    // Arrange
    const file = await seedWorking();
    const shot = await upload();
    await queue(file.sessionId, { prompt: "Ajoute aussi un test" }).expect(201);
    await queue(file.sessionId, { prompt: "Et la capture", attachments: [shot.id] }).expect(201);

    // Act
    const res = await sendNow(file.sessionId);

    // Assert
    expect(res.status).toBe(204);
    expect(ctx.stops).toHaveLength(1);
    expect(ctx.resumes).toHaveLength(1);
    expect(ctx.resumes[0]).toMatchObject({ sessionId: file.sessionId, prompt: `Ajoute aussi un test\n\nEt la capture\n\n[attached: ${shot.path}]` });
    expect(await listOf(file.sessionId)).toEqual([]);
  });

  it("sends them once only when the turn's end already sends them", async () => {
    // Arrange
    const file = await seedWorking();
    await queue(file.sessionId, { prompt: "Ajoute aussi un test" }).expect(201);
    endTurn(file);
    let land = () => undefined as void;
    ctx.answerResume((input) => new Promise((resolve) => (land = () => resolve({ id: "bg-5678", sessionId: input.sessionId }))));
    await ctx.watch().tick();
    await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));

    // Act
    const res = await sendNow(file.sessionId);
    land();

    // Assert
    expect(codeOf(res)).toBe("queue_sending");
    await vi.waitFor(async () => expect(await listOf(file.sessionId)).toEqual([]));
    expect(ctx.resumes).toHaveLength(1);
  });

  it("leaves nothing for the turn's end once sent now", async () => {
    // Arrange
    const file = await seedWorking();
    await queue(file.sessionId, { prompt: "Ajoute aussi un test" }).expect(201);
    let land = () => undefined as void;
    ctx.answerResume((input) => new Promise((resolve) => (land = () => resolve({ id: "bg-5678", sessionId: input.sessionId }))));
    const sent = sendNow(file.sessionId).then((res) => res);
    await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));

    // Act
    endTurn(file);
    await ctx.watch().tick();
    land();

    // Assert
    expect((await sent).status).toBe(204);
    expect(ctx.resumes).toHaveLength(1);
    expect(await listOf(file.sessionId)).toEqual([]);
  });

  it("sends them without a stop when the turn already ended", async () => {
    // Arrange
    const file = await seedWorking();
    await queue(file.sessionId, { prompt: "Ajoute aussi un test" }).expect(201);
    endTurn(file);

    // Act
    await sendNow(file.sessionId).expect(204);

    // Assert
    expect(ctx.stops).toEqual([]);
    expect(ctx.resumes).toHaveLength(1);
  });

  it("keeps them and says why when the resume fails", async () => {
    // Arrange
    const file = await seedWorking();
    await queue(file.sessionId, { prompt: "Ajoute aussi un test" }).expect(201);
    ctx.answerResume(() => Promise.reject(new LaunchError("launch-failed", "Not logged in")));

    // Act
    const res = await sendNow(file.sessionId);

    // Assert
    expect(res.status).toBe(502);
    expect(codeOf(res)).toBe("reply_failed");
    expect(await listOf(file.sessionId)).toHaveLength(1);
  });

  it("refuses a session at work outside the background", async () => {
    // Arrange
    const file = await seedWorking();
    await queue(file.sessionId, { prompt: "Ajoute aussi un test" }).expect(201);
    ctx.clearStatus();

    // Act
    const res = await sendNow(file.sessionId);

    // Assert
    expect(codeOf(res)).toBe("not_queueable");
    expect(ctx.resumes).toEqual([]);
  });

  it("refuses a second send to a run just replied to while it works", async () => {
    // Arrange
    const file = await seedWorking();
    await queue(file.sessionId, { prompt: "Premier" }).expect(201);
    await sendNow(file.sessionId).expect(204);
    // The resumed job at work in the same run.
    ctx.seed.running(buildRunningStatusFile({ sessionId: file.sessionId, kind: "bg", jobId: JOB_ID, status: "busy" }));
    await queue(file.sessionId, { prompt: "Second" }).expect(201);

    // Act
    const res = await sendNow(file.sessionId);

    // Assert
    expect(codeOf(res)).toBe("reply_in_progress");
    expect(ctx.resumes).toHaveLength(1);
  });

  it("answers 404 when nothing is queued", async () => {
    // Arrange
    const file = await seedWorking();

    // Act
    const res = await sendNow(file.sessionId);

    // Assert
    expect(res.status).toBe(404);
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

  // sessions-live FR-151: the message being typed, sent now in one click, after those already queued.
  const sendTyped = (id: string, body: object) => sendNow(id).send(body);

  it("sends the message typed now, with its files, after the queued ones, in one reply", async () => {
    // Arrange
    const file = await seedWorking();
    const shot = await upload();
    await queue(file.sessionId, { prompt: "Ajoute aussi un test" }).expect(201);

    // Act
    const res = await sendTyped(file.sessionId, { prompt: "  Et la capture  ", attachments: [shot.id] });

    // Assert
    expect(res.status).toBe(204);
    expect(ctx.stops).toHaveLength(1);
    expect(ctx.resumes).toHaveLength(1);
    expect(ctx.resumes[0]).toMatchObject({ sessionId: file.sessionId, prompt: `Ajoute aussi un test\n\nEt la capture\n\n[attached: ${shot.path}]` });
    expect(await listOf(file.sessionId)).toEqual([]);
  });

  it("sends the message typed now with nothing queued, a turn already ended included", async () => {
    // Arrange
    const file = await seedWorking();
    endTurn(file);

    // Act
    await sendTyped(file.sessionId, { prompt: "Et ensuite ?" }).expect(204);

    // Assert
    expect(ctx.stops).toEqual([]);
    expect(ctx.resumes.map((r) => r.prompt)).toEqual(["Et ensuite ?"]);
  });

  it("never queues the message typed when its send fails, the others kept", async () => {
    // Arrange
    const file = await seedWorking();
    await queue(file.sessionId, { prompt: "Déjà en attente" }).expect(201);
    ctx.answerResume(() => Promise.reject(new LaunchError("launch-failed", "Not logged in")));

    // Act
    const res = await sendTyped(file.sessionId, { prompt: "Tout de suite" });

    // Assert
    expect(codeOf(res)).toBe("reply_failed");
    expect((await listOf(file.sessionId)).map((i) => i.prompt)).toEqual(["Déjà en attente"]);
  });

  it("refuses a message typed whose files go beyond the 5 a reply takes, and stops nothing", async () => {
    // Arrange
    const file = await seedWorking();
    const shots = await Promise.all([1, 2, 3, 4, 5, 6].map(() => upload()));
    await queue(file.sessionId, { prompt: "Les quatre premières", attachments: shots.slice(0, 4).map((s) => s.id) }).expect(201);

    // Act
    const refused = await sendTyped(file.sessionId, { prompt: "Et deux de plus", attachments: shots.slice(4).map((s) => s.id) });
    const after = await sendTyped(file.sessionId, { prompt: "Sans fichier" });

    // Assert
    expect(codeOf(refused)).toBe("queue_full");
    expect(after.status).toBe(204);
    expect(ctx.stops).toHaveLength(1);
  });

  it("queues what the one reply cannot hold of the message typed", async () => {
    // Arrange
    const file = await seedWorking();
    // A question sheet's own message, longer than one the person types.
    const long = { id: randomUUID(), prompt: "a".repeat(19_000), attachments: [], queuedAt: ctx.clock.now().toISOString(), sheet: "answers" };
    await createAppSettingsRepository(ctx.db).write("queuedReplies", { [file.sessionId]: [long] });

    // Act
    await sendTyped(file.sessionId, { prompt: "b".repeat(2_000) }).expect(204);

    // Assert
    expect(ctx.resumes.map((r) => r.prompt)).toEqual([long.prompt]);
    expect((await listOf(file.sessionId)).map((i) => i.prompt)).toEqual(["b".repeat(2_000)]);
  });

  it("refuses a message typed with a file Selo Ops does not hold, even when the one reply cannot hold it, and keeps the queue", async () => {
    // Arrange
    const file = await seedWorking();
    const long = { id: randomUUID(), prompt: "a".repeat(19_000), attachments: [], queuedAt: ctx.clock.now().toISOString(), sheet: "answers" };
    await createAppSettingsRepository(ctx.db).write("queuedReplies", { [file.sessionId]: [long] });

    // Act
    const res = await sendTyped(file.sessionId, { prompt: "b".repeat(2_000), attachments: [randomUUID()] });

    // Assert
    expect(res.status).toBe(400);
    expect(codeOf(res)).toBe("attachment_unknown");
    expect(ctx.stops).toEqual([]);
    expect((await listOf(file.sessionId)).map((i) => i.id)).toEqual([long.id]);
  });

  it("refuses a blank message typed", async () => {
    // Arrange
    const file = await seedWorking();

    // Act
    const res = await sendTyped(file.sessionId, { prompt: "  " });

    // Assert
    expect(res.status).toBe(400);
    expect(ctx.stops).toEqual([]);
  });

  // sessions-live FR-236, `session` BR-102: « Interrompre le tour ».
  describe("POST /v1/sessions/:id/turn/stop", () => {
    const only = async () => sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body).sessions[0]!;
    // Claude Code's stop ends the job, its status file gone.
    const cut = (id: string) => {
      ctx.answerStop(() => {
        ctx.clearStatus();
        return Promise.resolve();
      });
      return request(ctx.app).post(`/v1/sessions/${id}/turn/stop`);
    };
    // The export once the stopped process ran its end hook.
    const seedEnded = (file: SessionFile) => {
      const current = { ...file.current!, phase: "stopped" as const, trail: [...file.current!.trail, { at: ctx.clock.now().toISOString(), skill: null, step: null, substep: null, phase: "stopped" as const }] };
      ctx.seed.session({ ...file, status: "ended", close: { ok: true, blockers: [] }, root: ctx.code.folder("cut"), current, runs: [current] });
    };
    const idle = { state: "turn-ended", isStopped: false, isClosed: false, canReply: true, replyBlock: null, canStop: false, isInBackground: false };

    it("cuts the turn: the session waits for the next message, never « Arrêtée », before and after the export says so", async () => {
      // Arrange
      const file = await seedWorking();

      // Act
      await cut(file.sessionId).expect(204);
      const before = await only();
      seedEnded(file);
      const after = await only();

      // Assert
      expect(ctx.stops).toEqual([JOB_ID]);
      expect(before).toMatchObject(idle);
      expect(after).toMatchObject(idle);
      const detail = (await request(ctx.app).get(`/v1/sessions/${file.sessionId}`).expect(200)).body as { trail: { phase: string }[] };
      expect(detail.trail.at(-1)?.phase).toBe("turn-ended");
      expect(detail.trail.map((t) => t.phase)).not.toContain("stopped");
    });

    it("keeps the end of a turn that ended by itself just before the cut", async () => {
      // Arrange
      const file = await seedWorking();
      await cut(file.sessionId).expect(204);

      // Act
      endTurn(file, "job-done");

      // Assert
      expect((await only()).state).toBe("job-done");
    });

    it("reads a cut turn ended though a subagent of it still shows at work", async () => {
      // Arrange
      const file = await seedWorking();
      const current = { ...file.current!, phase: "turn-ended" as const };
      ctx.seed.session({ ...file, current, runs: [buildRun({ agentId: "agent-1", phase: "working", since: current.since }), current] });

      // Act
      const before = await only();
      await cut(file.sessionId).expect(204);

      // Assert
      expect(before.state).toBe("working");
      expect(await only()).toMatchObject(idle);
    });

    it("keeps the queued messages until the person sends them", async () => {
      // Arrange
      const file = await seedWorking();
      await queue(file.sessionId, { prompt: "Ajoute aussi un test" }).expect(201);
      await cut(file.sessionId).expect(204);
      seedEnded(file);

      // Act
      await ctx.watch().tick();
      await ctx.restartedWatch().tick();
      const kept = await listOf(file.sessionId);
      const sentAlone = ctx.resumes.length;
      await request(ctx.app).post(`/v1/sessions/${file.sessionId}/queue/send`).expect(204);

      // Assert
      expect(kept).toHaveLength(1);
      expect(sentAlone).toBe(0);
      expect(ctx.resumes.map((r) => r.prompt)).toEqual(["Ajoute aussi un test"]);
    });

    it("takes the next message, which lifts the cut even when the export goes on with the same run", async () => {
      // Arrange
      const file = await seedWorking();
      await cut(file.sessionId).expect(204);

      // Act
      await request(ctx.app).post(`/v1/sessions/${file.sessionId}/reply`).send({ prompt: "Plutôt comme ça", runId: file.current!.id }).expect(204);
      ctx.seed.running(buildRunningStatusFile({ sessionId: file.sessionId, kind: "bg", jobId: JOB_ID, status: "busy" }));

      // Assert
      expect(ctx.resumes.map((r) => r.prompt)).toEqual(["Plutôt comme ça"]);
      expect(ctx.stops).toHaveLength(1);
      expect(await ctx.db.select().from(sessionStops)).toEqual([]);
      expect((await only()).state).toBe("working");
    });

    it("refuses a turn already ended, a second cut, and a session at work outside the background", async () => {
      // Arrange
      const file = await seedWorking();
      await cut(file.sessionId).expect(204);

      // Act
      const again = await cut(file.sessionId);
      await ctx.reset();
      const terminal = buildSessionFile({ current: buildRun({ phase: "working" }) });
      ctx.seed.session(terminal);
      const outside = await cut(terminal.sessionId);

      // Assert
      expect(again.status).toBe(409);
      expect(codeOf(again)).toBe("no_turn");
      expect(codeOf(outside)).toBe("no_turn");
      expect(ctx.stops).toEqual([]);
    });

    it("refuses a session outside selo, which would leave the list, and one unknown", async () => {
      // Arrange
      const status = buildRunningStatusFile({ cwd: ctx.code.folder("scratch"), kind: "bg", jobId: JOB_ID, status: "busy" });
      ctx.seed.running(status);

      // Act
      const res = await cut(status.sessionId);
      const unknown = await cut("00000000-0000-4000-8000-000000000000");

      // Assert
      expect(codeOf(res)).toBe("no_turn");
      expect(unknown.status).toBe(404);
      expect(ctx.stops).toEqual([]);
    });

    it("returns only once the stopped process itself ended, so that the next message never starts a copy", async () => {
      // Arrange: the status file goes first, the process a moment later.
      const file = await seedWorking();
      let isAlive = true;
      ctx.answerAlive(() => isAlive);
      const order: string[] = [];
      setTimeout(() => {
        isAlive = false;
        order.push("gone");
      }, 25);

      // Act
      const res = await cut(file.sessionId).then((r) => (order.push("cut"), r));

      // Assert
      expect(res.status).toBe(204);
      expect(order).toEqual(["gone", "cut"]);
    });

    it("says so when the process outlives the stop", async () => {
      // Arrange
      const file = await seedWorking();
      ctx.answerAlive(() => true);

      // Act
      const res = await cut(file.sessionId);

      // Assert
      expect(res.status).toBe(504);
      expect(codeOf(res)).toBe("stop_not_landed");
    });

    it("sends nothing queued while the cut is under way, the export already ended", async () => {
      // Arrange
      const file = await seedWorking();
      await queue(file.sessionId, { prompt: "Ajoute aussi un test" }).expect(201);
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      let land = () => undefined as void;
      ctx.answerStop(() => new Promise((resolve) => (land = () => resolve())));
      const sent = request(ctx.app).post(`/v1/sessions/${file.sessionId}/turn/stop`).then((res) => res);
      await vi.waitFor(() => expect(ctx.stops).toHaveLength(1));
      ctx.clearStatus();
      seedEnded(file);

      // Act
      await ctx.watch().tick();
      await vi.waitFor(() => expect(error).toHaveBeenCalled()).finally(() => land());
      const res = await sent;
      await ctx.watch().tick();

      // Assert
      expect(error.mock.calls[0]?.[1]).toContain("already_stopped");
      error.mockRestore();
      expect(res.status).toBe(204);
      expect(ctx.resumes).toEqual([]);
      expect(await listOf(file.sessionId)).toHaveLength(1);
      expect(await only()).toMatchObject(idle);
    });

    it("refuses while a reply to the session is under way", async () => {
      // Arrange
      const file = await seedWorking();
      let land = () => undefined as void;
      ctx.answerResume((input) => new Promise((resolve) => (land = () => resolve({ id: "bg-5678", sessionId: input.sessionId }))));
      const sent = sendTyped(file.sessionId, { prompt: "Tout de suite" }).then((res) => res);
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));

      // Act
      const res = await request(ctx.app).post(`/v1/sessions/${file.sessionId}/turn/stop`);
      land();

      // Assert
      expect(codeOf(res)).toBe("reply_in_progress");
      expect((await sent).status).toBe(204);
      expect(ctx.stops).toHaveLength(1);
    });

    it("leaves the turn at work when Claude Code's stop fails", async () => {
      // Arrange
      const file = await seedWorking();
      ctx.answerStop(() => Promise.reject(new StopError("stop-failed", "No job")));

      // Act
      const res = await request(ctx.app).post(`/v1/sessions/${file.sessionId}/turn/stop`);

      // Assert
      expect(res.status).toBe(502);
      expect(codeOf(res)).toBe("stop_failed");
      expect(await only()).toMatchObject({ state: "working", isInBackground: true });
    });
  });
});
