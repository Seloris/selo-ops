import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { LaunchError } from "../../src/features/launches/launches.launcher.js";
import { questionSheetSchema, sheetPreviewSchema, sheetSourceSchema, type QuestionSheetDto } from "../../src/features/question-sheets/question-sheets.schema.js";
import type { ExportRun, SessionFile } from "../../src/features/sessions/sessions.export.js";
import { createSessionLinkRepository, createSessionOrchestratorRepository, createSessionParentRepository } from "../../src/features/sessions/sessions.repository.js";
import { queuedRepliesResponseSchema, sessionsListSchema } from "../../src/features/sessions/sessions.schema.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildPointInput, buildRun, buildRunningStatusFile, buildSessionFile } from "../factories.js";
import { createTestContext } from "../setup.js";

// `question-sheet` BR-01 to BR-09, BR-14, BR-15: a session asked for its sheet, the person's answers sent back to it (a fake
// launcher here, never `claude`).

const JOB_ID = "8a34d51d";
const T0 = Date.parse("2026-01-01T00:00:00.000Z");
const iso = (seconds: number) => new Date(T0 + seconds * 1000).toISOString();
const D1 = { number: "D1", title: "Horaires de retrait", context: "La boutique ouvre à 6 h 30.", proposal: "Retrait de 7 h à 19 h." };
const D2 = { number: "D2", title: "Emballage", context: "Trois gâteaux s’abîment.", proposal: "Une boîte rigide." };
const Q1 = { number: "Q1", title: "Quel format de code ?", context: "La caisse écrit PAIN7.", proposal: null };

describe("question sheets", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  // The session's transcript, and the time (s) of its last line.
  let lines: unknown[];
  let second: number;

  beforeAll(async () => {
    ctx = await createTestContext({ replyStopPoll: { intervalMs: 5, attempts: 5 } });
  });

  beforeEach(async () => {
    await ctx.reset();
    lines = [];
    second = 0;
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
  });

  const at = () => iso((second += 10));
  const says = (role: "user" | "assistant", text: string) => {
    const timestamp = at();
    lines.push({ type: role, timestamp, message: { id: `msg_${timestamp}`, role, content: role === "user" ? text : [{ type: "text", text }] } });
  };
  const block = (id: string, points: unknown) => `Voici la fiche.\n\n\`\`\`question-sheet\n${JSON.stringify({ sheetId: id, points })}\n\`\`\`\n\nBonne lecture.`;
  // The session as the export and its transcript have it now, its run updated after the last line.
  const write = (file: SessionFile, run: Partial<ExportRun> = {}, extra: Partial<SessionFile> = {}): SessionFile => {
    const transcriptPath = ctx.seed.transcript("bakery", file.sessionId, lines);
    const updatedAt = at();
    ctx.clock.set(updatedAt);
    const current = { ...file.current!, updatedAt, ...run };
    const next = { ...file, ...extra, writtenAt: updatedAt, transcriptPath, current, runs: [current, ...(extra.runs ?? [])] };
    ctx.seed.session(next);
    return next;
  };
  // An idle session, its first turn ended.
  const idle = (): SessionFile => {
    says("user", "Refonte des commandes en ligne");
    says("assistant", "C’est fait.");
    return write(buildSessionFile({ root: ctx.code.folder("bakery"), current: buildRun({ phase: "turn-ended", request: "Refonte des commandes en ligne" }) }));
  };
  const working = async (): Promise<SessionFile> => {
    says("user", "Refonte des commandes en ligne");
    const file = write(buildSessionFile({ root: ctx.code.folder("bakery"), current: buildRun({ phase: "working" }) }));
    await createSessionLinkRepository(ctx.db).saveMany([{ sessionId: file.sessionId, origin: "cli", jobId: JOB_ID, bridgeSessionId: null, desktopSessionId: null }]);
    ctx.seed.running(buildRunningStatusFile({ sessionId: file.sessionId, kind: "bg", jobId: JOB_ID, status: "busy" }));
    return file;
  };
  const path = (id: string, rest = "") => `/v1/sessions/${id}/question-sheet${rest}`;
  const post = (id: string, rest: string, body: object = {}) => request(ctx.app).post(path(id, rest)).send(body);
  const put = (id: string, number: string, body: object) => request(ctx.app).put(path(id, `/points/${number}`)).send(body);
  const get = async (id: string): Promise<QuestionSheetDto> => questionSheetSchema.parse((await request(ctx.app).get(path(id)).expect(200)).body);
  const listOf = async () => sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body);
  const queueOf = async (id: string) => queuedRepliesResponseSchema.parse((await request(ctx.app).get(`/v1/sessions/${id}/queue`).expect(200)).body).items;
  const codeOf = (res: request.Response) => (res.body as ProblemDetails).code;
  const point = (sheet: QuestionSheetDto, number: string) => sheet.points.find((p) => p.number === number);
  const tick = () => ctx.watch().tick();
  const lastPrompt = () => ctx.resumes.at(-1)!.prompt;

  // Asked, its prompt taken, the session replies `reply` and its turn ends.
  const asked = async (file: SessionFile, replyOf: (id: string) => string, run: Partial<ExportRun> = {}, extra: Partial<SessionFile> = {}): Promise<SessionFile> => {
    const { id } = questionSheetSchema.parse((await post(file.sessionId, "/ask").expect(202)).body);
    says("user", lastPrompt());
    says("assistant", replyOf(id));
    const next = write(file, { id: `${file.current!.id}+`, phase: "turn-ended", ...run }, extra);
    await tick();
    return next;
  };
  const prepared = async (points: object[] = [D1, D2, Q1]): Promise<SessionFile> => asked(idle(), (id) => block(id, points));
  // A turn the person opened, not one asking for the sheet.
  const turn = async (file: SessionFile, reply: string): Promise<SessionFile> => {
    says("user", "Et la suite ?");
    says("assistant", reply);
    const next = write(file, { id: `${file.current!.id}+`, phase: "turn-ended" });
    await tick();
    return next;
  };

  describe("asking", () => {
    it("resumes an idle session with the instructions whole, and waits for its sheet", async () => {
      // Arrange
      const file = idle();

      // Act
      const res = await post(file.sessionId, "/ask");

      // Assert
      expect(res.status).toBe(202);
      const sheet = questionSheetSchema.parse(res.body);
      expect(sheet).toMatchObject({ state: "requested", request: { queueItemId: null }, points: [] });
      expect(ctx.resumes).toHaveLength(1);
      expect(lastPrompt().startsWith("Selo Ops : fiche de questions à préparer")).toBe(true);
      expect(lastPrompt()).toContain(sheet.id);
      expect((await listOf()).questionSheets).toEqual([{ sessionId: file.sessionId, state: "requested", pointCount: 0, treatedCount: 0, discussionCount: 0, isDiscussionWorking: false }]);
    });

    it("refuses a second request while one is under way", async () => {
      const file = idle();
      await post(file.sessionId, "/ask").expect(202);
      expect(codeOf(await post(file.sessionId, "/ask"))).toBe("sheet_request_pending");
    });

    it("queues it while the session works, and leaves nothing once cancelled", async () => {
      // Arrange
      const file = await working();

      // Act
      const sheet = questionSheetSchema.parse((await post(file.sessionId, "/ask").expect(202)).body);
      const items = await queueOf(file.sessionId);
      await request(ctx.app).delete(`/v1/sessions/${file.sessionId}/queue/${sheet.request!.queueItemId!}`).expect(204);

      // Assert
      expect(items).toMatchObject([{ id: sheet.request!.queueItemId, sheet: "request" }]);
      expect(ctx.resumes).toEqual([]);
      await request(ctx.app).get(path(file.sessionId)).expect(404);
    });

    it("reads the sheet of a request joined to the person's queued message", async () => {
      // Arrange
      const file = await working();
      await request(ctx.app).post(`/v1/sessions/${file.sessionId}/queue`).send({ prompt: "Ajoute aussi un test" }).expect(201);
      const { id } = questionSheetSchema.parse((await post(file.sessionId, "/ask").expect(202)).body);
      says("assistant", "Tour fini.");
      ctx.clearStatus();
      const ended = write(file, { phase: "turn-ended" });
      await tick();
      await vi.waitFor(async () => expect(await queueOf(file.sessionId)).toEqual([]));
      expect(await get(file.sessionId)).toMatchObject({ state: "requested", request: { queueItemId: null } });

      // Act
      says("user", lastPrompt());
      says("assistant", block(id, [D1]));
      write(ended, { id: "next", phase: "turn-ended" });
      await tick();

      // Assert
      expect(lastPrompt().startsWith("Ajoute aussi un test\n\nSelo Ops : fiche")).toBe(true);
      expect(await get(file.sessionId)).toMatchObject({ state: "open", request: null, pointCount: 1 });
    });

    it("refuses as a reply is refused, leaving no sheet", async () => {
      // Arrange
      const file = idle();
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: false } }).expect(200);

      // Act
      const res = await post(file.sessionId, "/ask");

      // Assert
      expect(codeOf(res)).toBe("cli_launch_off");
      await request(ctx.app).get(path(file.sessionId)).expect(404);
    });

    it("gathers an orchestrator's sub-sessions not archived, each point naming its own", async () => {
      // Arrange
      const file = idle();
      const child = buildSessionFile({ current: buildRun({ phase: "turn-ended", request: "Catalogue des produits" }) });
      ctx.seed.session(child);
      await createSessionOrchestratorRepository(ctx.db).save({ sessionId: file.sessionId, request: "Boulangerie", launchedAt: ctx.clock.now() });
      await createSessionParentRepository(ctx.db).save({ sessionId: child.sessionId, parentId: file.sessionId, how: "named", linkedAt: ctx.clock.now() });

      // Act
      const { id } = questionSheetSchema.parse((await post(file.sessionId, "/ask", { isWithSubSessions: true }).expect(202)).body);
      says("user", lastPrompt());
      says("assistant", block(id, [{ ...D1, sessionId: child.sessionId }]));
      write(file, { id: "next", phase: "turn-ended" });
      await tick();

      // Assert
      expect(lastPrompt()).toContain(`${child.sessionId} « Catalogue des produits »`);
      expect(point(await get(file.sessionId), "D1")?.source).toEqual({ sessionId: child.sessionId, name: "Catalogue des produits" });
    });

    it("names a point's source by its session's title as read now (`session` BR-75)", async () => {
      // Arrange
      const file = idle();
      const child = buildSessionFile({ current: buildRun({ phase: "turn-ended", request: "Catalogue des produits" }) });
      ctx.seed.session(child);
      await createSessionOrchestratorRepository(ctx.db).save({ sessionId: file.sessionId, request: "Boulangerie", launchedAt: ctx.clock.now() });
      await createSessionParentRepository(ctx.db).save({ sessionId: child.sessionId, parentId: file.sessionId, how: "named", linkedAt: ctx.clock.now() });
      const { id } = questionSheetSchema.parse((await post(file.sessionId, "/ask", { isWithSubSessions: true }).expect(202)).body);
      says("user", lastPrompt());
      says("assistant", block(id, [{ ...D1, sessionId: child.sessionId }]));
      write(file, { id: "next", phase: "turn-ended" });
      await tick();

      // Act
      await request(ctx.app).put(`/v1/sessions/${child.sessionId}/name`).send({ text: "Codes produits" }).expect(204);

      // Assert
      expect(point(await get(file.sessionId), "D1")?.source).toEqual({ sessionId: child.sessionId, name: "Codes produits" });
    });

    it("refuses to gather the sub-sessions of a session that is no orchestrator", async () => {
      expect(codeOf(await post(idle().sessionId, "/ask", { isWithSubSessions: true }))).toBe("sheet_no_sub_sessions");
    });

    it("never renames the session", async () => {
      // Arrange
      const file = await prepared();
      const renamed = write(file, { id: "asked", request: "Selo Ops : fiche de questions à préparer\n\nSheet…" }, { runs: [buildRun({ phase: "turn-ended", request: "Refonte des commandes en ligne" })] });

      // Assert
      expect((await listOf()).sessions.find((s) => s.id === file.sessionId)?.request).toBe("Refonte des commandes en ligne");
      write(renamed, { id: "answered", request: "Réponses partielles. Restent ouverts : Q1. Avance" }, { runs: [buildRun({ phase: "turn-ended", request: "Refonte des commandes en ligne" })] });
      expect((await listOf()).sessions.find((s) => s.id === file.sessionId)?.request).toBe("Refonte des commandes en ligne");
    });
  });

  describe("reading the session's reply", () => {
    it("keeps a whole shape and lists its counts", async () => {
      // Act
      const file = await prepared();

      // Assert
      expect(await get(file.sessionId)).toMatchObject({ state: "open", request: null, unreadable: null, pointCount: 3, treatedCount: 0, decisionCount: 2 });
      expect((await listOf()).questionSheets).toEqual([{ sessionId: file.sessionId, state: "open", pointCount: 3, treatedCount: 0, discussionCount: 0, isDiscussionWorking: false }]);
    });

    it("reads it while its subagents still work", async () => {
      // Act
      const file = await asked(idle(), (id) => block(id, [D1]), {}, { runs: [buildRun({ agentId: "agent-1", phase: "working", since: "2026-01-02T00:00:00.000Z" })] });

      // Assert
      expect((await listOf()).sessions.find((s) => s.id === file.sessionId)?.state).toBe("working");
      expect((await get(file.sessionId)).state).toBe("open");
    });

    it("waits for the turn's end", async () => {
      // Act
      const file = await asked(idle(), (id) => block(id, [D1]), { phase: "working" });

      // Assert
      expect((await get(file.sessionId)).state).toBe("requested");
    });

    it("says why a first reply is unreadable, its raw text kept, and can be asked again", async () => {
      // Arrange
      const file = await asked(idle(), (id) => block(id, [{ ...Q1, number: "Q2", context: "" }]));

      // Assert
      const sheet = await get(file.sessionId);
      expect(sheet).toMatchObject({ state: "unreadable", request: null, unreadable: { reason: "Q2 : le contexte manque." }, points: [] });
      expect(sheet.unreadable?.raw).toContain('"number":"Q2"');

      // Act
      await asked(file, (id) => block(id, [D1]));

      // Assert
      expect(await get(file.sessionId)).toMatchObject({ state: "open", unreadable: null, pointCount: 1 });
    });

    it("says why a turn that holds no sheet, or ended in error, gave none", async () => {
      // Act
      const file = await asked(idle(), () => "Je n’ai rien à ajouter.");
      const first = await get(file.sessionId);
      await asked(file, () => "Je commence.", { phase: "stopped", error: "API overloaded" });

      // Assert
      expect(first.unreadable).toMatchObject({ reason: "La réponse ne contient pas de fiche.", raw: "Je n’ai rien à ajouter." });
      expect((await get(file.sessionId)).unreadable?.reason).toBe("Le tour s’est terminé en erreur : API overloaded");
    });

    it("gives up a request whose prompt never reached the session", async () => {
      // Arrange
      const file = idle();
      await post(file.sessionId, "/ask").expect(202);
      ctx.clock.set(new Date(ctx.clock.now().getTime() + 121_000).toISOString());

      // Act
      await tick();

      // Assert
      expect(await get(file.sessionId)).toMatchObject({ state: "unreadable", request: null, unreadable: { reason: "La demande n’est pas arrivée à la session." } });
    });

    it("leaves the sheet there untouched by an unreadable update", async () => {
      // Arrange
      const file = await prepared();
      await put(file.sessionId, "D1", { isAgreed: true }).expect(200);

      // Act
      await asked(file, () => "```question-sheet\n{\n```");

      // Assert
      expect(await get(file.sessionId)).toMatchObject({ state: "open", pointCount: 3, treatedCount: 1, unreadable: { reason: "Le bloc de la fiche n’est pas un JSON valide." } });
    });

    it("takes an update nobody asked for while open, and ignores one once closed, reopened included", async () => {
      // Arrange
      let file = await prepared();
      const { id } = await get(file.sessionId);

      // Act
      file = await turn(file, block(id, [D1, D2, Q1, { ...Q1, number: "Q2" }]));
      const open = await get(file.sessionId);
      await post(file.sessionId, "/close", { isSending: false }).expect(200);
      await turn(file, block(id, [D1]));
      const closed = await get(file.sessionId);
      await post(file.sessionId, "/reopen").expect(200);
      await tick();

      // Assert
      expect(point(open, "Q2")?.isNew).toBe(true);
      expect(closed).toMatchObject({ state: "closed", pointCount: 4 });
      expect(await get(file.sessionId)).toMatchObject({ state: "open", pointCount: 4 });
    });

    it("never takes an older block again, nor another sheet's", async () => {
      // Arrange
      const file = await prepared();
      const before = await get(file.sessionId);

      // Act
      const next = await turn(file, "Rien de neuf.");
      await turn(next, block("another-sheet", [D1]));

      // Assert
      expect(await get(file.sessionId)).toEqual(before);
    });
  });

  describe("an update", () => {
    it("changes, adds, drops and brings back points without losing an answer", async () => {
      // Arrange
      const file = await prepared([D1, D2, Q1, { ...Q1, number: "Q2" }]);
      await put(file.sessionId, "D1", { isAgreed: true }).expect(200);
      await put(file.sessionId, "Q1", { text: "Garder PAIN7." }).expect(200);

      // Act
      const next = await asked(file, (id) => block(id, [{ ...D1, proposal: "Retrait de 8 h à 19 h." }, D2, { ...D2, number: "D3" }]));
      const updated = await get(file.sessionId);
      await asked(next, (id) => block(id, [D1, D2, Q1]));
      const back = await get(file.sessionId);

      // Assert
      expect(point(updated, "D1")).toMatchObject({ status: "open", isAgreed: false, previous: { proposal: D1.proposal, status: "validated" } });
      expect(point(updated, "D3")).toMatchObject({ isNew: true });
      expect(point(updated, "Q1")).toMatchObject({ isWithdrawn: true, text: "Garder PAIN7." });
      expect(point(updated, "Q2")).toBeUndefined();
      expect(updated.pointCount).toBe(3);
      expect(point(back, "Q1")).toMatchObject({ isWithdrawn: false, status: "answered" });
    });

    it("is malformed when a removed number comes back", async () => {
      // Arrange
      const file = await prepared();

      // Act
      const next = await asked(file, (id) => block(id, [D1]));
      await asked(next, (id) => block(id, [D1, D2]));

      // Assert
      expect(await get(file.sessionId)).toMatchObject({ pointCount: 1, unreadable: { reason: "D2 : ce numéro a déjà servi à un point retiré." } });
    });

    it("gives the session its own text alone to copy", async () => {
      // Arrange
      const file = await prepared([D1]);
      await put(file.sessionId, "D1", { text: "Réponse privée" }).expect(200);

      // Act
      const res = await request(ctx.app).get(path(file.sessionId, "/source")).expect(200);

      // Assert
      expect(sheetSourceSchema.parse(res.body).points).toEqual([{ ...D1, sessionId: null }]);
      expect(res.text).not.toContain("Réponse privée");
    });
  });

  describe("the person's answers", () => {
    it("saves a text as typed and « D'accord » apart, the status following", async () => {
      // Arrange
      const file = await prepared();

      // Act
      await put(file.sessionId, "D1", { text: "Sauf le lundi. " }).expect(200);
      const answered = await get(file.sessionId);
      await put(file.sessionId, "D1", { isAgreed: true }).expect(200);
      const validated = await get(file.sessionId);
      await put(file.sessionId, "D1", { isAgreed: false }).expect(200);
      await put(file.sessionId, "D1", { text: "" }).expect(200);

      // Assert
      expect(point(answered, "D1")).toMatchObject({ status: "answered", text: "Sauf le lundi. " });
      expect(point(validated, "D1")).toMatchObject({ status: "validated", text: "Sauf le lundi. " });
      expect(validated).toMatchObject({ treatedCount: 1, validatedDecisionCount: 1 });
      expect(point(await get(file.sessionId), "D1")?.status).toBe("open");
    });

    it("refuses « D'accord » without a recommendation, a text over 2000 characters and an unknown point", async () => {
      const file = await prepared();
      expect(codeOf(await put(file.sessionId, "Q1", { isAgreed: true }))).toBe("sheet_no_proposal");
      expect((await put(file.sessionId, "Q1", { text: "x".repeat(2001) })).status).toBe(400);
      expect((await put(file.sessionId, "Q9", { text: "Oui" })).status).toBe(404);
    });

    it("treats again a point the session changed once the person gives the same text", async () => {
      // Arrange
      const file = await prepared();
      await put(file.sessionId, "D1", { text: "Sauf le lundi." }).expect(200);
      await asked(file, (id) => block(id, [{ ...D1, context: "Nouveau contexte." }, D2, Q1]));
      const changed = await get(file.sessionId);

      // Act
      await put(file.sessionId, "D1", { text: "Sauf le lundi." }).expect(200);

      // Assert
      expect(point(changed, "D1")).toMatchObject({ status: "open", text: "Sauf le lundi." });
      expect(point(await get(file.sessionId), "D1")?.status).toBe("answered");
    });
  });

  // The session took the last prompt and its turn ended, so that the next reply goes.
  const replied = (file: SessionFile) => {
    says("user", lastPrompt());
    says("assistant", "Compris.");
    return write(file, { id: `${file.current!.id}+`, phase: "turn-ended" });
  };

  describe("sending", () => {
    it("sends the treated points as one reply, exactly as previewed, and marks them", async () => {
      // Arrange
      const file = await prepared();
      await put(file.sessionId, "D1", { isAgreed: true }).expect(200);
      const preview = sheetPreviewSchema.parse((await post(file.sessionId, "/preview").expect(200)).body);

      // Act
      const sheet = questionSheetSchema.parse((await post(file.sessionId, "/send").expect(200)).body);

      // Assert
      expect(preview).toMatchObject({ numbers: ["D1"], openNumbers: ["D2", "Q1"] });
      expect(lastPrompt()).toBe(preview.message);
      expect(lastPrompt().startsWith("Réponses partielles. Restent ouverts : D2, Q1.")).toBe(true);
      expect(point(sheet, "D1")?.send).toEqual({ state: "sent", at: ctx.clock.now().toISOString() });
      expect(sheet.lastSend).toMatchObject({ count: 1, openCount: 2 });
    });

    it("sends next only what is new or changed, and any pick of treated points", async () => {
      // Arrange
      let file = await prepared();
      await put(file.sessionId, "D1", { isAgreed: true }).expect(200);
      await put(file.sessionId, "D2", { isAgreed: true }).expect(200);
      await post(file.sessionId, "/send", { numbers: ["D1"] }).expect(200);
      file = replied(file);

      // Act
      const next = sheetPreviewSchema.parse((await post(file.sessionId, "/preview").expect(200)).body);
      await put(file.sessionId, "D1", { text: "Sauf le lundi." }).expect(200);
      await put(file.sessionId, "Q1", { text: "PAIN7" }).expect(200);
      const all = sheetPreviewSchema.parse((await post(file.sessionId, "/preview").expect(200)).body);

      // Assert
      expect(next.numbers).toEqual(["D2"]);
      expect(point(await get(file.sessionId), "D1")?.send?.state).toBe("changed");
      expect(all.numbers).toEqual(["D1", "D2", "Q1"]);
      expect(all.message.startsWith("Toutes les réponses.\n")).toBe(true);
    });

    it("refuses nothing treated, an untreated pick and a message over 20 000 characters", async () => {
      // Arrange
      const points = Array.from({ length: 11 }, (_, i) => ({ ...Q1, number: `Q${String(i + 1)}` }));
      const file = await prepared(points);

      // Act
      const nothing = await post(file.sessionId, "/send");
      const untreated = await post(file.sessionId, "/send", { numbers: ["Q1"] });
      for (const p of points) await put(file.sessionId, p.number, { text: "x".repeat(2000) }).expect(200);
      const tooLong = await post(file.sessionId, "/send");

      // Assert
      expect([nothing, untreated, tooLong].map(codeOf)).toEqual(["sheet_nothing_to_send", "sheet_point_not_treated", "sheet_message_too_long"]);
      expect(ctx.resumes).toHaveLength(1);
    });

    // The sheet's session at work in the background again.
    const busyAgain = async (file: SessionFile) => {
      await createSessionLinkRepository(ctx.db).saveMany([{ sessionId: file.sessionId, origin: "cli", jobId: JOB_ID, bridgeSessionId: null, desktopSessionId: null }]);
      ctx.seed.running(buildRunningStatusFile({ sessionId: file.sessionId, kind: "bg", jobId: JOB_ID, status: "busy" }));
      return write(file, { id: "busy", phase: "working" });
    };

    it("queues while the session works, « envoyé » once it went", async () => {
      // Arrange
      const file = await busyAgain(await prepared());
      await put(file.sessionId, "D1", { isAgreed: true }).expect(200);

      // Act
      const queued = questionSheetSchema.parse((await post(file.sessionId, "/send").expect(200)).body);
      ctx.clearStatus();
      write(file, { phase: "turn-ended" });
      await tick();
      await vi.waitFor(async () => expect(await queueOf(file.sessionId)).toEqual([]));

      // Assert
      expect(point(queued, "D1")?.send).toEqual({ state: "queued", at: null });
      expect(queued.lastSend).toBeNull();
      const sent = await get(file.sessionId);
      expect(point(sent, "D1")?.send?.state).toBe("sent");
      expect(sent.lastSend).toMatchObject({ count: 1, openCount: 2 });
    });

    it("stays « en attente » when the queue's send fails, the request and the answers alike", async () => {
      // Arrange
      const file = await busyAgain(await prepared());
      await put(file.sessionId, "D1", { isAgreed: true }).expect(200);
      await post(file.sessionId, "/send").expect(200);
      await post(file.sessionId, "/ask").expect(202);
      const resumed = ctx.resumes.length;
      ctx.answerResume(() => Promise.reject(new LaunchError("launch-failed", "Not logged in")));

      // Act
      ctx.clearStatus();
      write(file, { phase: "turn-ended" });
      await tick();
      await vi.waitFor(() => expect(ctx.resumes.length).toBeGreaterThan(resumed));
      await tick();

      // Assert
      const sheet = await get(file.sessionId);
      expect(point(sheet, "D1")?.send).toEqual({ state: "queued", at: null });
      expect(sheet.lastSend).toBeNull();
      expect(sheet.request?.queueItemId).not.toBeNull();
      expect(await queueOf(file.sessionId)).toHaveLength(2);
    });

    // `session` BR-59: the messages that would take the reply beyond 20 000 characters wait for the next turn's end.
    it("leaves in the queue what would take the reply beyond 20 000 characters", async () => {
      // Arrange
      const points = Array.from({ length: 9 }, (_, i) => ({ ...Q1, number: `Q${String(i + 1)}` }));
      const file = await busyAgain(await prepared(points));
      for (const p of points) await put(file.sessionId, p.number, { text: "x".repeat(2000) }).expect(200);
      await post(file.sessionId, "/send").expect(200);
      const message = (await queueOf(file.sessionId))[0]!.prompt;
      await request(ctx.app).post(`/v1/sessions/${file.sessionId}/queue`).send({ prompt: "y".repeat(2000) }).expect(201);

      // Act
      ctx.clearStatus();
      const ended = write(file, { phase: "turn-ended" });
      await tick();
      await vi.waitFor(async () => expect(await queueOf(file.sessionId)).toHaveLength(1));
      const first = lastPrompt();
      replied(ended);
      await tick();
      await vi.waitFor(async () => expect(await queueOf(file.sessionId)).toEqual([]));

      // Assert
      expect(first).toBe(message);
      expect(lastPrompt()).toBe("y".repeat(2000));
    });

    it("gives the earlier mark back when the message is cancelled, or dropped with an archive", async () => {
      // Arrange
      const file = await busyAgain(await prepared());
      await put(file.sessionId, "D1", { isAgreed: true }).expect(200);
      await post(file.sessionId, "/send").expect(200);
      const [item] = await queueOf(file.sessionId);

      // Act
      await request(ctx.app).delete(`/v1/sessions/${file.sessionId}/queue/${item!.id}`).expect(204);
      const cancelled = await get(file.sessionId);
      await post(file.sessionId, "/send").expect(200);
      await request(ctx.app).put(`/v1/sessions/${file.sessionId}/archive`).expect(204);
      await tick();
      await tick();

      // Assert
      expect(point(cancelled, "D1")?.send).toBeNull();
      expect(point(await get(file.sessionId), "D1")?.send).toBeNull();
    });

    it("marks nothing when the reply is refused", async () => {
      // Arrange
      const file = await prepared();
      await put(file.sessionId, "D1", { isAgreed: true }).expect(200);
      ctx.answerResume(() => Promise.reject(new LaunchError("launch-failed", "Not logged in")));

      // Act
      const res = await post(file.sessionId, "/send");

      // Assert
      expect(codeOf(res)).toBe("reply_failed");
      expect(point(await get(file.sessionId), "D1")?.send).toBeNull();
    });
  });

  describe("closing", () => {
    it("sends what is treated first, its message saying the sheet is closed, then is read-only", async () => {
      // Arrange
      const file = await prepared();
      await put(file.sessionId, "D1", { isAgreed: true }).expect(200);

      // Act
      const sheet = questionSheetSchema.parse((await post(file.sessionId, "/close", { isSending: true }).expect(200)).body);

      // Assert
      expect(lastPrompt().startsWith("Fiche close. Sans réponse : D2, Q1. ")).toBe(true);
      expect(sheet).toMatchObject({ state: "closed", closedAt: ctx.clock.now().toISOString() });
      expect(point(sheet, "D1")?.send?.state).toBe("sent");
      expect(codeOf(await put(file.sessionId, "Q1", { text: "Oui" }))).toBe("sheet_closed");
      expect(codeOf(await post(file.sessionId, "/send"))).toBe("sheet_closed");
    });

    it("leaves the sheet open when its send is refused", async () => {
      // Arrange
      const file = await prepared();
      await put(file.sessionId, "D1", { isAgreed: true }).expect(200);
      ctx.answerResume(() => Promise.reject(new LaunchError("launch-failed", "Not logged in")));

      // Act
      const res = await post(file.sessionId, "/close", { isSending: true });

      // Assert
      expect(codeOf(res)).toBe("reply_failed");
      expect((await get(file.sessionId)).state).toBe("open");
    });

    it("sends nothing when everything went already, or without sending", async () => {
      // Arrange
      let file = await prepared([D1]);
      await put(file.sessionId, "D1", { isAgreed: true }).expect(200);
      await post(file.sessionId, "/send").expect(200);
      file = replied(file);
      const sent = ctx.resumes.length;

      // Act
      await post(file.sessionId, "/close", { isSending: true }).expect(200);
      await post(file.sessionId, "/reopen").expect(200);
      await put(file.sessionId, "D1", { isAgreed: false }).expect(200);
      await post(file.sessionId, "/close", { isSending: false }).expect(200);

      // Assert
      expect(ctx.resumes).toHaveLength(sent);
    });

    it("opens again once the update asked for arrives, never before", async () => {
      // Arrange
      const file = await prepared();
      await post(file.sessionId, "/close", { isSending: false }).expect(200);

      // Act
      const { id } = questionSheetSchema.parse((await post(file.sessionId, "/ask").expect(202)).body);
      const waiting = await get(file.sessionId);
      says("user", lastPrompt());
      says("assistant", block(id, [D1]));
      write(file, { id: "next", phase: "turn-ended" });
      await tick();

      // Assert
      expect(waiting).toMatchObject({ state: "closed", request: { queueItemId: null } });
      expect(await get(file.sessionId)).toMatchObject({ state: "open", closedAt: null, pointCount: 1 });
    });

    it("gives up the request under way, whose update then changes nothing", async () => {
      // Arrange
      const file = await prepared();
      const { id } = questionSheetSchema.parse((await post(file.sessionId, "/ask").expect(202)).body);

      // Act
      await post(file.sessionId, "/close", { isSending: false }).expect(200);
      says("user", lastPrompt());
      says("assistant", block(id, [D1]));
      write(file, { id: "next", phase: "turn-ended" });
      await tick();

      // Assert
      expect(await get(file.sessionId)).toMatchObject({ state: "closed", request: null, pointCount: 3 });
    });
  });

  it("is read, edited and closed while its session is archived, never asked, sent nor sent and closed", async () => {
    // Arrange
    const file = await prepared();
    await request(ctx.app).put(`/v1/sessions/${file.sessionId}/archive`).expect(204);

    // Act
    await put(file.sessionId, "D1", { isAgreed: true }).expect(200);
    const refused = [await post(file.sessionId, "/ask"), await post(file.sessionId, "/send"), await post(file.sessionId, "/close", { isSending: true })];

    // Assert
    expect(refused.map(codeOf)).toEqual(["session_archived", "session_archived", "session_archived"]);
    await post(file.sessionId, "/close", { isSending: false }).expect(200);
    await post(file.sessionId, "/reopen").expect(200);
    expect(point(await get(file.sessionId), "D1")?.status).toBe("validated");
  });

  it("keeps a first point's texts as the session wrote them", async () => {
    // Arrange
    const { title, context, proposal } = buildPointInput();

    // Act
    const file = await prepared([{ number: "D1", title, context: `${context} <b>gras</b>`, proposal }]);

    // Assert
    expect(point(await get(file.sessionId), "D1")?.context).toBe(`${context} <b>gras</b>`);
  });
});
