import { randomUUID } from "node:crypto";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { argLengthOf, FIRST_PROMPT_MAX } from "../../src/features/launches/launches.prompt.js";
import { LaunchError } from "../../src/features/launches/launches.launcher.js";
import { sheetThreadSchema } from "../../src/features/question-sheets/question-sheets.discussions.schema.js";
import { mergeUpdate } from "../../src/features/question-sheets/question-sheets.points.js";
import { createQuestionSheetRepository } from "../../src/features/question-sheets/question-sheets.repository.js";
import { questionSheetSchema, type QuestionSheetDto } from "../../src/features/question-sheets/question-sheets.schema.js";
import { notifications } from "../../src/features/push/push.table.js";
import type { ExportRun, SessionFile } from "../../src/features/sessions/sessions.export.js";
import { createSessionLinkRepository, createSessionOrchestratorRepository } from "../../src/features/sessions/sessions.repository.js";
import { sessionArchives, sessionParents } from "../../src/features/sessions/sessions.table.js";
import { queuedRepliesResponseSchema, sessionsListSchema } from "../../src/features/sessions/sessions.schema.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildPointInput, buildProjectFile, buildRun, buildRunningStatusFile, buildSessionFile } from "../factories.js";
import { createTestContext, LAUNCHED_SESSION_ID } from "../setup.js";

// `question-sheet` BR-10 to BR-13: the discussions of a sheet, each a session Selo Ops launches and lists nowhere (a fake
// launcher here, never `claude`).

const JOB_ID = "8a34d51d";
const T0 = Date.parse("2026-01-01T00:00:00.000Z");
const iso = (seconds: number) => new Date(T0 + seconds * 1000).toISOString();

describe("question sheet discussions", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let second: number;
  let sheetFile: SessionFile;
  let sheetId: string;
  // Each discussion session's transcript.
  let transcripts: Map<string, unknown[]>;

  beforeAll(async () => {
    ctx = await createTestContext({ replyStopPoll: { intervalMs: 5, attempts: 5 } });
  });

  beforeEach(async () => {
    await ctx.reset();
    second = 0;
    transcripts = new Map();
    ctx.clock.set(iso(0));
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
    const root = ctx.code.folder("bakery");
    ctx.seed.project(buildProjectFile({ root }));
    sheetFile = buildSessionFile({ root, current: buildRun({ phase: "turn-ended", request: "Refonte des commandes en ligne" }) });
    sheetId = sheetFile.sessionId;
    ctx.seed.session(sheetFile);
    await seedSheet([buildPointInput({ number: "D1" }), buildPointInput({ number: "D2", title: "Emballage" }), buildPointInput({ number: "Q1", title: "Quel format de code ?", proposal: null })]);
  });

  const sheets = () => createQuestionSheetRepository(ctx.db);
  const seedSheet = async (points: ReturnType<typeof buildPointInput>[]) => {
    const at = ctx.clock.now();
    await sheets().insert({ sessionId: sheetId, id: "sheet-1", createdAt: at, preparedAt: at, closedAt: null, isWithSubSessions: false, request: null, unreadable: null, readOffset: 0, lastSend: null });
    await sheets().change(sheetId, () => mergeUpdate(sheetId, [], points, at.toISOString()));
  };
  const at = () => iso((second += 10));
  const path = (rest = "") => `/v1/sessions/${sheetId}/question-sheet${rest}`;
  const post = (rest: string, body: object = {}) => request(ctx.app).post(path(rest)).send(body);
  const send = (body: object) => post("/discussions/messages", { text: "Pourquoi ?", discussion: "main", ...body });
  const answer = (number: string, body: object) => request(ctx.app).put(path(`/points/${number}`)).send(body).expect(200);
  const get = async (): Promise<QuestionSheetDto> => questionSheetSchema.parse((await request(ctx.app).get(path()).expect(200)).body);
  const listOf = async () => sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body);
  const queueOf = async (id: string) => queuedRepliesResponseSchema.parse((await request(ctx.app).get(`/v1/sessions/${id}/queue`).expect(200)).body).items;
  const codeOf = (res: request.Response) => (res.body as ProblemDetails).code;
  const statusOf = (sheet: QuestionSheetDto, number: string) => sheet.points.find((p) => p.number === number)?.status;
  const tick = () => ctx.watch().tick();
  const threadOf = async (id: string) => sheetThreadSchema.parse((await request(ctx.app).get(path(`/discussions/${id}/conversation`)).expect(200)).body);

  // A turn of the discussion's session: the prompt Selo Ops sent it, then Claude's reply.
  const turn = (sessionId: string, prompt: string, reply: string | null, run: Partial<ExportRun> = {}) => {
    const lines = transcripts.get(sessionId) ?? [];
    transcripts.set(sessionId, lines);
    const say = (role: "user" | "assistant", text: string) => {
      const timestamp = at();
      lines.push({ type: role, timestamp, message: { id: `msg_${timestamp}`, role, content: role === "user" ? text : [{ type: "text", text }] } });
    };
    say("user", prompt);
    if (reply !== null) say("assistant", reply);
    const updatedAt = at();
    ctx.clock.set(updatedAt);
    const current = buildRun({ id: `run-${updatedAt}`, phase: reply === null ? "working" : "turn-ended", request: prompt.slice(0, 200), updatedAt, ...run });
    const file = buildSessionFile({ sessionId, root: sheetFile.root, writtenAt: updatedAt, transcriptPath: ctx.seed.transcript("bakery", sessionId, lines), current, runs: [current] });
    ctx.seed.session(file);
    return file;
  };
  const conclusion = (id: string, conclusions: { number: string; text: string }[]) => `D’accord.\n\n\`\`\`question-sheet-conclusion\n${JSON.stringify({ discussionId: id, conclusions })}\n\`\`\``;
  // A discussion whose first turn ended on `replyOf`.
  const discussed = async (body: object, replyOf: (id: string) => string = () => "Parce que le pain sort à 7 h.", sessionId = LAUNCHED_SESSION_ID): Promise<string> => {
    ctx.answerLaunch(() => Promise.resolve({ id: "bg-1234", sessionId }));
    const sheet = questionSheetSchema.parse((await send(body).expect(202)).body);
    const { id } = sheet.discussions.at(-1)!;
    turn(sessionId, ctx.launches.at(-1)!.command, replyOf(id));
    await tick();
    return id;
  };
  // Its session at work in the background.
  const atWork = async (sessionId = LAUNCHED_SESSION_ID) => {
    turn(sessionId, "Selo Ops : suite", null);
    await createSessionLinkRepository(ctx.db).saveMany([{ sessionId, origin: "cli", jobId: JOB_ID, bridgeSessionId: null, desktopSessionId: null }]);
    ctx.seed.running(buildRunningStatusFile({ sessionId, kind: "bg", jobId: JOB_ID, status: "busy" }));
  };
  // An idle one, its process still there.
  const inBackground = async (sessionId = LAUNCHED_SESSION_ID) => {
    await createSessionLinkRepository(ctx.db).saveMany([{ sessionId, origin: "cli", jobId: JOB_ID, bridgeSessionId: null, desktopSessionId: null }]);
    ctx.seed.running(buildRunningStatusFile({ sessionId, kind: "bg", jobId: JOB_ID, status: "idle" }));
  };

  describe("a message", () => {
    it("starts a read-only session in the sheet's folder, told the points and the person's texts", async () => {
      // Arrange
      await answer("D2", { text: "Une boîte en carton." });

      // Act
      const sheet = questionSheetSchema.parse((await send({ numbers: ["D1"], text: "Pourquoi 7 h ?" }).expect(202)).body);

      // Assert
      expect(ctx.launches).toHaveLength(1);
      const { cwd, command, isAutoMode, disallowedTools } = ctx.launches[0]!;
      expect({ cwd, isAutoMode, disallowedTools }).toEqual({ cwd: sheetFile.root, isAutoMode: true, disallowedTools: ["Edit", "Write", "NotebookEdit"] });
      expect(command).toContain("about D1:\nPourquoi 7 h ?");
      expect(command).toContain("Une boîte en carton.");
      expect(sheet.discussions).toMatchObject([{ isMain: true, sessionId: LAUNCHED_SESSION_ID, state: "answering", numbers: ["D1"], pendingMessages: [{ text: "Pourquoi 7 h ?", isQueued: false }] }]);
      expect([statusOf(sheet, "D1"), statusOf(sheet, "D2")]).toEqual(["discussed", "answered"]);
      expect(await ctx.db.select().from(sessionParents)).toEqual([]);
    });

    it("keeps the first prompt within the launch's limit, the other points read through Selo Ops", async () => {
      // Arrange
      await sheets().change(sheetId, () => mergeUpdate(sheetId, [], Array.from({ length: 30 }, (_, i) => buildPointInput({ number: `D${String(i + 1)}`, context: `"${"é".repeat(3000)}"` })), iso(0)));

      // Act
      await send({ numbers: ["D30"] }).expect(202);

      // Assert
      const { command } = ctx.launches[0]!;
      expect(argLengthOf(command)).toBeLessThanOrEqual(FIRST_PROMPT_MAX);
      expect(command).toContain('{"number":"D30"');
      expect(command).toMatch(/The others \(.*D29\): GET .*\/question-sheet with curl\.$/);
    });

    it("keeps nothing of a start that failed or named no session", async () => {
      ctx.answerLaunch(() => Promise.reject(new LaunchError("launch-failed", "no")));
      expect(codeOf(await send({ numbers: ["D1"] }))).toBe("launch_failed");
      ctx.answerLaunch(() => Promise.resolve({ id: null, sessionId: null }));
      expect(codeOf(await send({ numbers: ["D1"] }))).toBe("agent_unnamed");
      expect(await get()).toMatchObject({ discussions: [], treatedCount: 0 });
    });

    it("goes on as a reply, told only what changed since", async () => {
      // Arrange
      const id = await discussed({ numbers: ["D1"] });
      await answer("D2", { text: "Une boîte en carton." });

      // Act
      const sheet = questionSheetSchema.parse((await send({ text: "Et le dimanche ?" }).expect(202)).body);

      // Assert
      const { sessionId, prompt } = ctx.resumes[0]!;
      expect(sessionId).toBe(LAUNCHED_SESSION_ID);
      expect(prompt).toContain("Et le dimanche ?");
      expect(prompt).toContain('{"number":"D2"');
      expect(prompt).not.toContain('{"number":"D1"');
      expect(ctx.launches).toHaveLength(1);
      expect(sheet.discussions).toMatchObject([{ id, state: "answering" }]);
    });

    it("leaves the discussion and its points as they were when the reply is refused", async () => {
      // Arrange
      await discussed({ numbers: ["D1"] });
      ctx.answerResume(() => Promise.reject(new LaunchError("launch-failed", "no")));

      // Act
      const res = await send({ numbers: ["D2"] });

      // Assert
      expect(codeOf(res)).toBe("reply_failed");
      const sheet = await get();
      expect([statusOf(sheet, "D2"), sheet.discussions[0]?.pendingMessages]).toEqual(["open", []]);
    });

    it("goes on in the copy Claude Code started, still listed nowhere", async () => {
      // Arrange
      await discussed({ numbers: ["D1"] });
      const copy = randomUUID();
      ctx.answerResume(() => Promise.resolve({ id: "bg-9", sessionId: copy }));

      // Act
      const sheet = questionSheetSchema.parse((await send({}).expect(202)).body);
      turn(copy, ctx.resumes[0]!.prompt, "Oui.");

      // Assert
      expect(sheet.discussions[0]?.sessionId).toBe(copy);
      expect((await listOf()).sessions.map((s) => s.id)).toEqual([sheetId]);
    });

    it("waits while the discussion works, then goes at its turn's end", async () => {
      // Arrange
      await discussed({ numbers: ["D1"] });
      await atWork();

      // Act
      const sheet = questionSheetSchema.parse((await send({ numbers: ["D2"], text: "Et l’emballage ?" }).expect(202)).body);
      const [item] = await queueOf(LAUNCHED_SESSION_ID);
      ctx.clearStatus();
      turn(LAUNCHED_SESSION_ID, "Selo Ops : suite", "Fini.");
      await tick();

      // Assert
      expect(sheet.discussions).toMatchObject([{ state: "answering", pendingMessages: [{ id: item?.id, isQueued: true }] }]);
      expect(item).toMatchObject({ sheet: "discussion" });
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
      await vi.waitFor(async () => expect((await get()).discussions[0]?.pendingMessages).toMatchObject([{ isQueued: false }]));
      expect(statusOf(await get(), "D2")).toBe("discussed");
    });

    it("gives its points back when it is cancelled, and tells them again next", async () => {
      // Arrange
      await discussed({ numbers: ["D1"] });
      await atWork();
      await send({ numbers: ["D1", "D2"] }).expect(202);
      const [item] = await queueOf(LAUNCHED_SESSION_ID);

      // Act
      await request(ctx.app).delete(`/v1/sessions/${LAUNCHED_SESSION_ID}/queue/${item!.id}`).expect(204);

      // Assert
      const sheet = await get();
      expect([statusOf(sheet, "D1"), statusOf(sheet, "D2")]).toEqual(["discussed", "open"]);
      expect(sheet.discussions[0]).toMatchObject({ numbers: ["D1"], pendingMessages: [] });
    });

    it("opens points apart, out of « Fiche », each in one discussion at most", async () => {
      // Arrange
      const main = await discussed({ numbers: ["D1"] }, (id) => conclusion(id, [{ number: "D1", text: "Dès 7 h." }]));
      const other = randomUUID();

      // Act
      const apart = await discussed({ discussion: "new", numbers: ["D1"] }, undefined, other);

      // Assert
      const sheet = await get();
      expect(sheet.points[0]?.discussionId).toBe(apart);
      expect(sheet.discussions).toMatchObject([{ id: main, isMain: true, conclusions: [{ state: "dropped" }] }, { id: apart, isMain: false, sessionId: other, numbers: ["D1"] }]);
      expect(codeOf(await send({ numbers: ["D1"] }))).toBe("sheet_point_elsewhere");
      expect(codeOf(await send({ discussion: "new", numbers: ["D1", "D2"] }))).toBe("sheet_point_elsewhere");
    });

    it("is refused blank, too long, on an unknown point or discussion, apart without a point, closed or archived", async () => {
      await send({ text: " " }).expect(400);
      await send({ text: "a".repeat(2001) }).expect(400);
      await send({ discussion: "new" }).expect(400);
      await send({ numbers: ["D9"] }).expect(404);
      await send({ discussion: randomUUID() }).expect(404);
      await request(ctx.app).put(`/v1/sessions/${sheetId}/archive`).expect(204);
      expect(codeOf(await send({}))).toBe("session_archived");
      await post("/close", { isSending: false }).expect(200);
      expect(codeOf(await send({}))).toBe("sheet_closed");
      expect(ctx.launches).toEqual([]);
    });
  });

  describe("a point in discussion", () => {
    it("is no longer treated, its text kept without moving it, until « D'accord »", async () => {
      // Arrange
      await answer("D1", { isAgreed: true });
      const id = await discussed({ numbers: ["D1"] }, (d) => conclusion(d, [{ number: "D1", text: "Dès 7 h." }]));
      const before = await get();

      // Act
      await answer("D1", { text: "Plutôt 8 h." });
      const typed = await get();
      await answer("D1", { isAgreed: true });

      // Assert
      expect([before.treatedCount, statusOf(before, "D1")]).toEqual([0, "discussed"]);
      expect([statusOf(typed, "D1"), typed.points[0]?.text]).toEqual(["discussed", "Plutôt 8 h."]);
      const agreed = await get();
      expect([statusOf(agreed, "D1"), agreed.treatedCount]).toEqual(["validated", 1]);
      expect(agreed.discussions).toMatchObject([{ id, state: "your-turn", conclusions: [{ state: "dropped" }] }]);
    });

    it("is left out of a send, its text taken by « Envoyer et clore » once the message went", async () => {
      // Arrange
      await discussed({ numbers: ["D1"] });
      await answer("D1", { text: "Plutôt 8 h." });
      expect(codeOf(await post("/send"))).toBe("sheet_nothing_to_send");
      ctx.answerResume(() => Promise.reject(new LaunchError("launch-failed", "no")));

      // Act
      const refused = await post("/close", { isSending: true });
      const before = await get();
      ctx.answerResume((input) => Promise.resolve({ id: "bg-5", sessionId: input.sessionId }));
      const closed = questionSheetSchema.parse((await post("/close", { isSending: true }).expect(200)).body);

      // Assert
      expect(codeOf(refused)).toBe("reply_failed");
      expect(before).toMatchObject({ state: "open", discussions: [{ state: "your-turn" }] });
      expect(ctx.resumes.at(-1)!.prompt).toContain("D1 · Horaires de retrait : réponse\n  Plutôt 8 h.");
      expect(closed).toMatchObject({ state: "closed", lastSend: { count: 1, openCount: 2 }, discussions: [{ state: "ended" }] });
      expect(statusOf(closed, "D1")).toBe("answered");
    });
  });

  describe("a conclusion", () => {
    const settle = (id: string, conclusionId: string, action: string) => post(`/discussions/${id}/conclusions/${conclusionId}`, { action });
    const proposed = async (numbers = ["D1"], texts = [{ number: "D1", text: "Dès 7 h." }]) => {
      const id = await discussed({ numbers }, (d) => conclusion(d, texts));
      const sheet = await get();
      return { id, sheet, conclusionId: sheet.discussions[0]!.conclusions[0]!.id };
    };

    it("accepted becomes the point's answer, once", async () => {
      // Arrange
      const { id, sheet, conclusionId } = await proposed();

      // Act
      const accepted = questionSheetSchema.parse((await settle(id, conclusionId, "accept").expect(200)).body);

      // Assert
      expect(sheet.discussions).toMatchObject([{ state: "to-validate", conclusions: [{ number: "D1", text: "Dès 7 h.", state: "waiting" }] }]);
      expect(accepted.points[0]).toMatchObject({ status: "answered", text: "Dès 7 h.", isAgreed: false, discussionId: null });
      expect(accepted.discussions).toMatchObject([{ state: "your-turn", conclusions: [{ state: "accepted" }] }]);
      expect(codeOf(await settle(id, conclusionId, "accept"))).toBe("conclusion_settled");
    });

    it("never replaces the person's text without « Remplacer ma réponse »", async () => {
      // Arrange
      const { id, conclusionId } = await proposed();
      await answer("D1", { text: "Plutôt 8 h." });

      // Act
      const refused = await settle(id, conclusionId, "accept");
      const kept = await get();
      const replaced = questionSheetSchema.parse((await settle(id, conclusionId, "replace").expect(200)).body);

      // Assert
      expect(codeOf(refused)).toBe("sheet_text_present");
      expect(kept.points[0]).toMatchObject({ text: "Plutôt 8 h.", status: "discussed" });
      expect(kept.discussions[0]?.conclusions[0]?.state).toBe("waiting");
      expect(replaced.points[0]).toMatchObject({ text: "Dès 7 h.", status: "answered" });
    });

    it("refused leaves the person's text or validation as the answer, else the point in discussion", async () => {
      // Arrange
      const { id, sheet } = await proposed(["D1", "D2"], [{ number: "D1", text: "Dès 7 h." }, { number: "D2", text: "Un carton." }]);
      await answer("D2", { text: "Une boîte rigide." });

      // Act
      for (const c of sheet.discussions[0]!.conclusions) await settle(id, c.id, "refuse").expect(200);

      // Assert
      const after = await get();
      expect([statusOf(after, "D1"), statusOf(after, "D2")]).toEqual(["discussed", "answered"]);
      expect(after.points[1]?.text).toBe("Une boîte rigide.");
      expect(after.discussions[0]?.conclusions.map((c) => c.state)).toEqual(["refused", "refused"]);
    });

    it("refused on a point validated before, leaves it « Validé »", async () => {
      // Arrange
      await answer("D1", { isAgreed: true });
      const { id, conclusionId } = await proposed();

      // Act
      const refused = questionSheetSchema.parse((await settle(id, conclusionId, "refuse").expect(200)).body);

      // Assert
      expect(refused.points[0]).toMatchObject({ status: "validated", isAgreed: true, discussionId: null });
    });

    it("replaces the point's earlier one, and a malformed one is text, said unreadable, read once", async () => {
      // Arrange
      const { id } = await proposed();
      await send({}).expect(202);
      turn(LAUNCHED_SESSION_ID, ctx.resumes.at(-1)!.prompt, conclusion(id, [{ number: "D1", text: "Dès 8 h." }]));
      await tick();
      await tick();
      const second = await get();

      // Act
      await send({}).expect(202);
      turn(LAUNCHED_SESSION_ID, ctx.resumes.at(-1)!.prompt, conclusion(id, [{ number: "D9", text: "Rien." }]));
      await tick();

      // Assert
      expect(second.discussions[0]?.conclusions.map((c) => [c.text, c.state])).toEqual([["Dès 7 h.", "replaced"], ["Dès 8 h.", "waiting"]]);
      expect((await get()).discussions[0]?.conclusions).toHaveLength(2);
      const thread = await threadOf(id);
      expect(thread.messages.at(-1)).toMatchObject({ unreadable: "D9 : ce point n’est pas dans cette discussion." });
      expect(JSON.stringify(thread.messages.at(-1)?.parts)).toContain("question-sheet-conclusion");
    });

    it("stays within its discussion: apart, its own points; « Fiche », any not open apart", async () => {
      // Arrange
      const apart = await discussed({ discussion: "new", numbers: ["D1"] }, (id) => conclusion(id, [{ number: "D2", text: "Un carton." }]));

      // Act
      const main = await discussed({}, (id) => conclusion(id, [{ number: "Q1", text: "PAIN7." }]), randomUUID());

      // Assert
      const { discussions } = await get();
      expect(discussions.find((d) => d.id === apart)?.conclusions).toEqual([]);
      expect(discussions.find((d) => d.id === main)?.conclusions).toMatchObject([{ number: "Q1", state: "waiting" }]);
      await send({}).expect(202);
      turn(discussions.find((d) => d.id === main)!.sessionId, ctx.resumes.at(-1)!.prompt, conclusion(main, [{ number: "D1", text: "Dès 7 h." }]));
      await tick();
      expect((await get()).discussions.find((d) => d.id === main)?.conclusions).toHaveLength(1);
    });

    it("shows in no thread text, the person's own words with their points instead of Selo Ops' frame", async () => {
      // Act
      const id = await discussed({ numbers: ["D1"], text: "Pourquoi 7 h ?" }, (d) => conclusion(d, [{ number: "D1", text: "Dès 7 h." }]));

      // Assert
      const { messages } = await threadOf(id);
      expect(messages).toMatchObject([
        { role: "person", parts: [{ kind: "text", text: "Pourquoi 7 h ?" }], numbers: ["D1"], unreadable: null },
        { role: "claude", parts: [{ kind: "text", text: "D’accord." }], numbers: [], unreadable: null },
      ]);
      expect((await get()).discussions[0]).toMatchObject({ pendingMessages: [], conclusions: [{ offset: messages[1]?.offset }] });
    });
  });

  describe("an end", () => {
    it("by the person, of one opened apart: its session stopped, each point taking what it has", async () => {
      // Arrange
      const id = await discussed({ discussion: "new", numbers: ["D1", "D2"] }, (d) => conclusion(d, [{ number: "D2", text: "Un carton." }]));
      await answer("D1", { text: "Plutôt 8 h." });
      await inBackground();

      // Act
      const sheet = questionSheetSchema.parse((await post(`/discussions/${id}/close`).expect(200)).body);

      // Assert
      expect(ctx.stops).toEqual([JOB_ID]);
      expect([statusOf(sheet, "D1"), statusOf(sheet, "D2")]).toEqual(["answered", "open"]);
      expect(sheet.discussions).toMatchObject([{ state: "ended", conclusions: [{ state: "dropped" }] }]);
      expect(codeOf(await post(`/discussions/${id}/close`))).toBe("discussion_ended");
      expect(codeOf(await send({ discussion: id }))).toBe("discussion_ended");
      expect(codeOf(await post(`/discussions/${id}/conclusions/${sheet.discussions[0]!.conclusions[0]!.id}`, { action: "accept" }))).toBe("discussion_ended");
      await send({ numbers: ["D1"] }).expect(202);
    });

    it("never by the person for « Fiche »", async () => {
      const id = await discussed({});
      expect(codeOf(await post(`/discussions/${id}/close`))).toBe("discussion_is_main");
    });

    it("with the sheet: its queued message gone; « Fiche » resumes by a message once the sheet is open again", async () => {
      // Arrange
      const id = await discussed({ numbers: ["D1"] });
      await atWork();
      await send({ numbers: ["D2"] }).expect(202);

      // Act
      const closed = questionSheetSchema.parse((await post("/close", { isSending: false }).expect(200)).body);

      // Assert
      expect(ctx.stops).toEqual([JOB_ID]);
      expect(await queueOf(LAUNCHED_SESSION_ID)).toEqual([]);
      expect(closed.discussions).toMatchObject([{ state: "ended", pendingMessages: [] }]);
      expect([statusOf(closed, "D1"), statusOf(closed, "D2")]).toEqual(["open", "open"]);
      expect((await threadOf(id)).messages.length).toBeGreaterThan(0);

      // Act
      ctx.clearStatus();
      turn(LAUNCHED_SESSION_ID, "Selo Ops : suite", "Interrompu.");
      await post("/reopen").expect(200);
      const reopened = await send({ numbers: ["D1"] }).expect(202);

      // Assert
      expect(ctx.resumes.at(-1)!.sessionId).toBe(LAUNCHED_SESSION_ID);
      expect(questionSheetSchema.parse(reopened.body).discussions).toMatchObject([{ id, endedAt: null }]);
    });

    it("with its session's archive, on the next tick", async () => {
      // Arrange
      await discussed({ numbers: ["D1"] });
      await inBackground();
      await request(ctx.app).put(`/v1/sessions/${sheetId}/archive`).expect(204);

      // Act
      await tick();

      // Assert
      expect(ctx.stops).toEqual([JOB_ID]);
      expect((await get()).discussions).toMatchObject([{ state: "ended" }]);
    });

    it("stops again, later, a session whose stop failed", async () => {
      // Arrange
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      const id = await discussed({ discussion: "new", numbers: ["D1"] });
      await inBackground();
      ctx.answerStop(() => Promise.reject(new Error("daemon down")));
      await post(`/discussions/${id}/close`).expect(200);
      ctx.answerStop(() => Promise.resolve());

      // Act
      await tick();
      const tooSoon = ctx.stops.length;
      ctx.clock.set(new Date(ctx.clock.now().getTime() + 61_000).toISOString());
      await tick();

      // Assert
      expect([tooSoon, ctx.stops.length]).toEqual([1, 2]);
      vi.restoreAllMocks();
    });
  });

  // `question-sheet` BR-13, case by case.
  describe("its session", () => {
    it("has no row while it starts, runs outside the export, works, ended or is archived", async () => {
      // Arrange
      const ids = async () => (await listOf()).sessions.map((s) => s.id);
      let whileStarting: string[] = [];
      ctx.answerLaunch(async () => {
        // The hooks may export it before Claude Code's launch returns.
        turn(LAUNCHED_SESSION_ID, ctx.launches.at(-1)!.command, null);
        whileStarting = await ids();
        ctx.seed.session({ ...buildSessionFile({ sessionId: LAUNCHED_SESSION_ID }), current: null, runs: [] });
        return { id: JOB_ID, sessionId: LAUNCHED_SESSION_ID };
      });

      // Act
      await send({ numbers: ["D1"] }).expect(202);

      // Assert
      expect(whileStarting).toEqual([sheetId]);
      expect(await ids()).toEqual([sheetId]);
      ctx.seed.running(buildRunningStatusFile({ sessionId: LAUNCHED_SESSION_ID, kind: "bg", jobId: JOB_ID, status: "busy" }));
      expect(await ids()).toEqual([sheetId]);
      turn(LAUNCHED_SESSION_ID, ctx.launches[0]!.command, null);
      expect(await ids()).toEqual([sheetId]);
      turn(LAUNCHED_SESSION_ID, ctx.launches[0]!.command, "Fini.");
      expect(await ids()).toEqual([sheetId]);
      await request(ctx.app).put(`/v1/sessions/${LAUNCHED_SESSION_ID}/archive`).expect(204);
      expect(await ids()).toEqual([sheetId]);
      await request(ctx.app).get(`/v1/sessions/${LAUNCHED_SESSION_ID}`).expect(200);
    });

    it("has no row outside the export either", async () => {
      // Arrange
      await send({ numbers: ["D1"] }).expect(202);
      const status = buildRunningStatusFile({ sessionId: LAUNCHED_SESSION_ID, kind: "bg", jobId: JOB_ID, status: "busy" });

      // Act
      ctx.seed.running(status);

      // Assert
      const { body } = await request(ctx.app).get(`/v1/sessions/${LAUNCHED_SESSION_ID}`).expect(200);
      expect(body).toMatchObject({ isOutsideSelo: true });
      expect((await listOf()).sessions.map((s) => s.id)).toEqual([sheetId]);
    });

    it("counts in none of the list's counts but the sheet's own", async () => {
      // Arrange
      await discussed({ numbers: ["D1"] });
      await atWork();
      const working = (await listOf()).questionSheets;
      await request(ctx.app).put(`/v1/sessions/${LAUNCHED_SESSION_ID}/archive`).expect(204);
      ctx.clock.set("2026-12-01T00:00:00.000Z");

      // Assert
      expect(working).toMatchObject([{ sessionId: sheetId, discussionCount: 1, isDiscussionWorking: true }]);
      expect((await listOf()).olderArchived).toEqual([]);
      expect((await request(ctx.app).get("/v1/sessions/archived").expect(200)).body).toEqual({ sessions: [] });
    });

    it("sends its sheet's orchestrator no event", async () => {
      // Arrange
      await createSessionOrchestratorRepository(ctx.db).save({ sessionId: sheetId, request: "Boulangerie", launchedAt: ctx.clock.now() });
      await send({ numbers: ["D1"] }).expect(202);
      const { command } = ctx.launches[0]!;
      turn(LAUNCHED_SESSION_ID, command, null);
      const watch = ctx.watch();
      await watch.tick();

      // Act
      turn(LAUNCHED_SESSION_ID, command, "Fini.", { phase: "job-done" });
      await watch.tick();
      ctx.clock.set(new Date(ctx.clock.now().getTime() + 300_000).toISOString());
      await watch.tick();

      // Assert
      expect(ctx.resumes).toEqual([]);
    });

    it("raises no notification, nor is « à traiter »", async () => {
      // Arrange
      await request(ctx.app).post("/v1/push/devices").send({ endpoint: "https://push.example.com/send/phone", expirationTime: null, keys: { p256dh: "key", auth: "auth" } }).expect(204);
      await request(ctx.app).put("/v1/notify").send({ states: ["awaiting-answer", "turn-ended", "job-done"], flagged: [LAUNCHED_SESSION_ID], notify: [LAUNCHED_SESSION_ID] }).expect(200);
      await send({ numbers: ["D1"] }).expect(202);
      const { command } = ctx.launches[0]!;
      turn(LAUNCHED_SESSION_ID, command, null);
      const watch = ctx.watch();
      await watch.tick();

      // Act
      turn(LAUNCHED_SESSION_ID, command, "Laquelle ?", { phase: "awaiting-answer", question: "Laquelle ?" });
      await watch.tick();
      const asking = await get();
      turn(LAUNCHED_SESSION_ID, command, "Fini.", { phase: "job-done" });
      await watch.tick();

      // Assert
      expect(asking.discussions[0]?.state).toBe("your-turn");
      expect(ctx.pushes).toEqual([]);
      expect(await ctx.db.select().from(notifications)).toEqual([]);
      expect((await listOf()).sessions.filter((s) => s.attention !== null)).toEqual([]);
    });

    it("never keeps its sheet's session « En cours »", async () => {
      // Arrange
      await discussed({ numbers: ["D1"] });

      // Act
      await atWork();

      // Assert
      expect((await get()).discussions[0]?.state).toBe("answering");
      expect((await listOf()).sessions).toMatchObject([{ id: sheetId, state: "turn-ended", canReply: true }]);
    });

    it("is not archived on « Job done », nor is its sheet's session", async () => {
      // Arrange
      await send({ numbers: ["D1"] }).expect(202);
      const { command } = ctx.launches[0]!;
      turn(LAUNCHED_SESSION_ID, command, null);
      const watch = ctx.watch();
      await watch.tick();

      // Act
      const { current } = turn(LAUNCHED_SESSION_ID, command, "Fini.", { phase: "job-done" });
      await request(ctx.app).put(`/v1/sessions/${LAUNCHED_SESSION_ID}/consulted`).send({ runId: current!.id }).expect(204);
      await watch.tick();
      await watch.tick();

      // Assert
      expect(await ctx.db.select().from(sessionArchives)).toEqual([]);
      expect(ctx.stops).toEqual([]);
    });
  });

  it("keeps a discussed point the session drops, its discussion going on", async () => {
    // Arrange
    await discussed({ numbers: ["D1"] });
    const sheet = { sheetId: "sheet-1", points: [{ number: "D2", title: "Emballage", context: "La boulangerie ouvre à 6 h 30.", proposal: "Retrait de 7 h à 19 h." }] };
    const lines = [
      { type: "user", timestamp: at(), message: { id: "m1", role: "user", content: "Et la suite ?" } },
      { type: "assistant", timestamp: at(), message: { id: "m2", role: "assistant", content: [{ type: "text", text: `\`\`\`question-sheet\n${JSON.stringify(sheet)}\n\`\`\`` }] } },
    ];
    const updatedAt = at();
    ctx.clock.set(updatedAt);
    const current = { ...sheetFile.current!, updatedAt };
    ctx.seed.session({ ...sheetFile, writtenAt: updatedAt, transcriptPath: ctx.seed.transcript("bakery", sheetId, lines), current, runs: [current] });

    // Act
    await tick();

    // Assert
    const after = await get();
    expect(after.points.map((p) => [p.number, p.isWithdrawn, p.status])).toEqual([["D2", false, "open"], ["D1", true, "discussed"]]);
    expect(after.pointCount).toBe(1);
  });

  // Last: the context keeps the quotas it read.
  it("asks « lancer quand même ? » near the quota's threshold, nothing moved, and starts on it", async () => {
    // Arrange
    ctx.clock.set("2026-01-02T00:00:00.000Z");
    ctx.answerUsage(() => Promise.resolve({ fiveHour: { utilization: 95, resetsAt: "2026-01-02T01:00:00.000Z" }, sevenDay: null }));

    // Act
    const held = await send({ numbers: ["D1"] });
    const before = await get();
    const forced = await send({ numbers: ["D1"], isQuotaOverride: true });

    // Assert
    expect(codeOf(held)).toBe("quota_near");
    expect([before.discussions, statusOf(before, "D1")]).toEqual([[], "open"]);
    expect(forced.status).toBe(202);
  });
});
