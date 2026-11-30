import { rmSync } from "node:fs";
import { eq } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { BackgroundJob } from "../../src/features/launches/launches.launcher.js";
import { questions } from "../../src/features/questions/questions.table.js";
import type { ExportRun } from "../../src/features/sessions/sessions.export.js";
import { sessionsResponseSchema } from "../../src/features/sessions/sessions.schema.js";
import { sessionArchives } from "../../src/features/sessions/sessions.table.js";
import { ticketSchema, ticketsResponseSchema } from "../../src/features/tickets/tickets.schema.js";
import { buildProjectFile, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { createTestContext } from "../setup.js";

// `ticket` BR-10: « Approfondir (recherche) » goes on in the ticket's earlier research while it takes a reply, else starts
// a research recorded as its successor (a fake launcher here, never `claude`).

const slash = (path: string) => path.replace(/\\/g, "/");
const FIRST = "7c3e9d25-1a4b-4e82-a6d1-9b2e3f4a5c60";
const NEXT = "8d4f0e36-2b5c-4f93-b7e2-0c3f4a5b6d71";
const COPY = "9e5a1f47-3c6d-4a04-88f3-1d4a5b6c7e82";
const answerBlock = (json: unknown) => `\`\`\`research-answer\n${JSON.stringify(json)}\n\`\`\``;

describe("POST /v1/projects/{id}/tickets/{n}/research", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let root: string;
  let id: string;

  beforeAll(async () => {
    ctx = await createTestContext({ replyStopPoll: { intervalMs: 5, attempts: 5 } });
  });

  beforeEach(async () => {
    await ctx.reset();
    root = slash(ctx.code.repo("ledger-api"));
    id = rootKeyOf(root);
    ctx.seed.project(buildProjectFile({ root }));
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
    const ids = [FIRST, NEXT];
    ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-3333", sessionId: ids.shift() ?? NEXT }));
  });

  const createIdea = async () => ticketSchema.parse((await request(ctx.app).post(`/v1/projects/${id}/tickets`).send({ type: "idea", title: "Mode détaché", fields: { text: "Selo hors du repo", scope: "app" } }).expect(201)).body);
  const deepen = () => request(ctx.app).post(`/v1/projects/${id}/tickets/1/research`);
  const sessions = async () => sessionsResponseSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body).sessions;
  // The earlier research in the export, its turn in `run`, its last message of Claude `text`; returns its transcript.
  // Run ids are unique per test: the API keeps the runs it replied to across `reset()`.
  const research = (run: Partial<ExportRun>, text: string, sessionId = FIRST) => {
    const transcriptPath = ctx.seed.transcript("research", sessionId, [
      { type: "user", timestamp: "2026-01-01T00:00:30.000Z", message: { role: "user", content: "question" } },
      { type: "assistant", timestamp: "2026-01-01T00:01:00.000Z", message: { id: `msg_${run.id ?? "x"}`, role: "assistant", content: [{ type: "text", text }] } },
    ]);
    ctx.seed.session(buildSessionFile({ sessionId, root, transcriptPath, current: buildRun({ phase: "turn-ended", ...run }) }));
    return transcriptPath;
  };
  const firstResearch = async (runId: string) => {
    await createIdea();
    await deepen().expect(200);
    const [first] = await ctx.db.select().from(questions);
    const transcript = research({ id: runId }, `Voici.\n\n${answerBlock({ questionId: first?.id, answer: "Première réponse.", proposals: [] })}`);
    // The first question answered, as the earlier research's own turn left it.
    await ctx.watch().tick();
    return transcript;
  };

  it("starts a research of its own on the idea's first « Approfondir », no successor of any", async () => {
    // Arrange
    await createIdea();

    // Act
    const res = await deepen().expect(200);

    // Assert
    expect(ctx.launches).toHaveLength(1);
    expect(ticketSchema.parse(res.body)).toMatchObject({ researchSessionId: FIRST, history: expect.arrayContaining([expect.objectContaining({ kind: "research", from: null, to: FIRST })]) as unknown });
    expect((await ctx.db.select().from(questions))[0]?.followsSessionId).toBeNull();
  });

  it("sends a second « Approfondir » to the earlier research as a reply, read as a question of its own from the turn it starts", async () => {
    // Arrange
    await firstResearch("run-a");
    ctx.clock.set(new Date(ctx.clock.now().getTime() + 60_000).toISOString());

    // Act
    const ticket = ticketSchema.parse((await deepen().expect(200)).body);

    // Assert
    expect(ctx.launches).toHaveLength(1);
    expect(ctx.resumes.map((r) => r.sessionId)).toEqual([FIRST]);
    expect(ctx.resumes[0]?.prompt).toContain("Approfondis cette idée (ticket #1) : Mode détaché");
    expect(ticket.researchSessionId).toBe(FIRST);
    expect(ticket.history.filter((h) => h.kind === "research").map((h) => [h.from, h.to])).toEqual([
      [null, FIRST],
      [FIRST, FIRST],
    ]);
    const deepening = (await ctx.db.select().from(questions)).find((q) => q.state === "running");
    expect(deepening).toMatchObject({ agentSessionId: FIRST, sentFromRunId: "run-a", followsSessionId: null });
    expect(ctx.resumes[0]?.prompt).toContain(`question ${deepening?.id ?? ""}`);

    // Act: the reply's turn ends with its answer.
    const update = `\`\`\`ticket-update\n${JSON.stringify({ ticket: 1, title: "Mode détaché précisé" })}\n\`\`\``;
    research({ id: "run-b" }, `Plus loin.\n\n${answerBlock({ questionId: deepening?.id, answer: "Approfondi.", proposals: [] })}\n\n${update}`);
    await ctx.watch().tick();
    await ctx.watch().tick();

    // Assert: the turn read once, by the deepening's question alone.
    expect((await ctx.db.select().from(questions).where(eq(questions.id, deepening?.id ?? "")))[0]).toMatchObject({ state: "answered", answer: "Approfondi.", sentFromRunId: "run-b" });
    const [after] = ticketsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/tickets`).expect(200)).body).tickets;
    expect(after).toMatchObject({ title: "Mode détaché précisé" });
    expect(after?.history.filter((h) => h.kind === "edited")).toHaveLength(1);
  });

  it("starts a research recorded as the successor of an earlier one gone from the export", async () => {
    // Arrange
    await createIdea();
    await deepen().expect(200);
    // `session` BR-35: a launch the export never named leaves the list after an hour.
    ctx.clock.set(new Date(ctx.clock.now().getTime() + 61 * 60_000).toISOString());

    // Act
    const ticket = ticketSchema.parse((await deepen().expect(200)).body);

    // Assert
    expect(ctx.resumes).toHaveLength(0);
    expect(ctx.launches).toHaveLength(2);
    expect(ticket.researchSessionId).toBe(NEXT);
    expect(ticket.history.filter((h) => h.kind === "research").map((h) => [h.from, h.to])).toEqual([
      [null, FIRST],
      [FIRST, NEXT],
    ]);
    expect((await ctx.db.select().from(questions)).find((q) => q.agentSessionId === NEXT)?.followsSessionId).toBe(FIRST);
  });

  it("records the copy Claude Code resumed the earlier research as as its successor, no second run, the list showing it under the earlier one with both links", async () => {
    // Arrange
    await firstResearch("run-copy");
    ctx.answerResume(() => Promise.resolve<BackgroundJob>({ id: "bg-4444", sessionId: COPY }));

    // Act
    const ticket = ticketSchema.parse((await deepen().expect(200)).body);

    // Assert
    expect(ctx.launches).toHaveLength(1);
    expect(ticket.researchSessionId).toBe(COPY);
    expect(ticket.history.filter((h) => h.kind === "research").map((h) => [h.from, h.to])).toEqual([
      [null, FIRST],
      [FIRST, COPY],
    ]);
    const copy = (await ctx.db.select().from(questions)).find((q) => q.agentSessionId === COPY);
    expect(copy).toMatchObject({ state: "running", sentFromRunId: null, followsSessionId: FIRST });
    research({ id: "run-n" }, `Suite.

${answerBlock({ questionId: copy?.id, answer: "Approfondi dans la copie.", proposals: [] })}`, COPY);
    const list = await sessions();
    expect(list.find((s) => s.id === COPY)).toMatchObject({ parentId: FIRST, isResearch: true, researchFollows: FIRST, researchFollowedBy: null });
    expect(list.find((s) => s.id === FIRST)).toMatchObject({ researchFollows: null, researchFollowedBy: COPY });
    await ctx.watch().tick();
    expect((await ctx.db.select().from(questions).where(eq(questions.id, copy?.id ?? "")))[0]).toMatchObject({ state: "answered", answer: "Approfondi dans la copie." });
  });

  it("refuses with « Lancer les sessions en CLI » off, an archived earlier research left archived", async () => {
    // Arrange
    await firstResearch("run-cli-off");
    await request(ctx.app).put(`/v1/sessions/${FIRST}/archive`).expect(204);
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: false } }).expect(200);

    // Act
    const res = await deepen().expect(409);

    // Assert
    expect(res.body).toMatchObject({ code: "cli_launch_off" });
    expect((await ctx.db.select().from(sessionArchives)).map((a) => a.sessionId)).toEqual([FIRST]);
  });

  it("starts the successor of an archived earlier research whose transcript is unreadable, never unarchiving it", async () => {
    // Arrange
    const transcript = await firstResearch("run-gone");
    await request(ctx.app).put(`/v1/sessions/${FIRST}/archive`).expect(204);
    rmSync(transcript);
    ctx.clock.set(new Date(ctx.clock.now().getTime() + 61 * 60_000).toISOString());

    // Act
    const ticket = ticketSchema.parse((await deepen().expect(200)).body);

    // Assert
    expect(ctx.resumes).toHaveLength(0);
    expect(ticket.researchSessionId).toBe(NEXT);
    expect((await ctx.db.select().from(sessionArchives)).map((a) => a.sessionId)).toEqual([FIRST]);
  });

  it("unarchives an archived earlier research whose transcript reads, then replies to it", async () => {
    // Arrange
    await firstResearch("run-archived");
    await request(ctx.app).put(`/v1/sessions/${FIRST}/archive`).expect(204);

    // Act
    const ticket = ticketSchema.parse((await deepen().expect(200)).body);

    // Assert
    expect(ctx.resumes.map((r) => r.sessionId)).toEqual([FIRST]);
    expect(ticket.researchSessionId).toBe(FIRST);
    expect((await sessions()).find((s) => s.id === FIRST)?.isArchived).toBe(false);
  });

  it("refuses while the earlier research is at work, nothing started nor recorded", async () => {
    // Arrange
    await createIdea();
    await deepen().expect(200);
    research({ id: "run-working", phase: "working" }, "…");

    // Act
    const res = await deepen().expect(409);

    // Assert
    expect(res.body).toMatchObject({ code: "not_resumable" });
    expect(ctx.launches).toHaveLength(1);
    const [ticket] = ticketsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/tickets`).expect(200)).body).tickets;
    expect(ticket?.history.filter((h) => h.kind === "research")).toHaveLength(1);
  });
});
