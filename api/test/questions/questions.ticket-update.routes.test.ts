import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { BackgroundJob } from "../../src/features/launches/launches.launcher.js";
import { questionSchema } from "../../src/features/questions/questions.schema.js";
import { questions } from "../../src/features/questions/questions.table.js";
import type { ExportRun } from "../../src/features/sessions/sessions.export.js";
import { ticketSchema, ticketsResponseSchema } from "../../src/features/tickets/tickets.schema.js";
import { buildProjectFile, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { createTestContext } from "../setup.js";

// `researcher` BR-09, `ticket` BR-16: a research updates an existing ticket on the person's request, through a
// `ticket-update` block Selo Ops reads on each of its turns (a fake launcher here, never `claude`).

const slash = (path: string) => path.replace(/\\/g, "/");
const SUB = "7c3e9d25-1a4b-4e82-a6d1-9b2e3f4a5c60";
const answerBlock = (json: unknown) => `\`\`\`research-answer\n${JSON.stringify(json)}\n\`\`\``;
const updateBlock = (json: unknown) => `\`\`\`ticket-update\n${JSON.stringify(json)}\n\`\`\``;

describe("a research's ticket update", () => {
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
    ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-3333", sessionId: SUB }));
  });

  // `ticket` BR-26: the archived tickets with the others, as a read of each gives them.
  const tickets = async () => (await Promise.all(["", "?status=archived"].map(async (q) => ticketsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/tickets${q}`).expect(200)).body).tickets))).flat();
  const createIdea = async () => ticketSchema.parse((await request(ctx.app).post(`/v1/projects/${id}/tickets`).send({ type: "idea", title: "Idée floue", fields: { text: "À compléter", scope: "app" } }).expect(201)).body);
  const ask = async (text = "Approfondis cette idée (ticket #1)") => questionSchema.parse((await request(ctx.app).post(`/v1/projects/${id}/research`).send({ text }).expect(201)).body);
  const rowOf = async (questionId: string) => (await ctx.db.select().from(questions).where(eq(questions.id, questionId)))[0];
  // The research's session in the export, its turn in `run`, its last message of Claude `text`.
  const turn = (run: Partial<ExportRun>, text: string) => {
    const transcriptPath = ctx.seed.transcript("research", SUB, [
      { type: "user", timestamp: "2026-01-01T00:00:30.000Z", message: { role: "user", content: "question" } },
      { type: "assistant", timestamp: "2026-01-01T00:01:00.000Z", message: { id: `msg_${run.id ?? "x"}`, role: "assistant", content: [{ type: "text", text }] } },
    ]);
    ctx.seed.session(buildSessionFile({ sessionId: SUB, root, transcriptPath, current: buildRun({ phase: "turn-ended", ...run }) }));
  };
  const answered = (questionId: string) => answerBlock({ questionId, answer: "Voici l'idée complète.", proposals: [] });

  it("tells the research to update a ticket only when the person asks, through its block, never editing the tickets file", async () => {
    // Act
    await ask();

    // Assert
    const command = ctx.launches[0]?.command ?? "";
    expect(command).toContain("Only when the person asks you");
    expect(command).toContain("```ticket-update");
    expect(command).toContain("never edit .planning/tickets.json yourself");
  });

  it("updates the ticket from a later turn the person asked for, once however often it is read, its status, launch and sessions untouched", async () => {
    // Arrange
    await createIdea();
    await request(ctx.app).patch(`/v1/projects/${id}/tickets/1`).send({ status: "archived" }).expect(200);
    const question = await ask();
    turn({ id: "run-b" }, `Voici.\n\n${answered(question.id)}`);
    await ctx.watch().tick();
    const before = (await tickets())[0];
    turn({ id: "run-c" }, `Mise à jour.\n\n${answered(question.id)}\n\n${updateBlock({ ticket: 1, title: "Dossier .selo/ séparé", fields: { text: "Tout selo dans .selo/." } })}`);

    // Act
    await ctx.watch().tick();
    await ctx.watch().tick();

    // Assert
    const [ticket] = await tickets();
    expect(ticket).toMatchObject({ title: "Dossier .selo/ séparé", fields: { text: "Tout selo dans .selo/.", scope: "app" }, status: "archived", isStatusManual: true, handedAt: null, sessionId: null });
    expect(ticket?.researchSessionId).toBe(before?.researchSessionId);
    expect(ticket?.history.filter((h) => h.kind === "edited")).toEqual([{ at: expect.any(String) as string, kind: "edited", from: "research", to: SUB }]);
    expect(await rowOf(question.id)).toMatchObject({ sentFromRunId: "run-c", answer: "Voici l'idée complète." });
  });

  it("updates the ticket from the turn that answers the question", async () => {
    // Arrange
    await createIdea();
    const question = await ask("Approfondis le ticket #1 et mets-le à jour");
    turn({ id: "run-b" }, `Voici.\n\n${answered(question.id)}\n\n${updateBlock({ ticket: 1, title: "Idée précisée" })}`);

    // Act
    await ctx.watch().tick();

    // Assert
    expect((await rowOf(question.id))?.state).toBe("answered");
    expect((await tickets())[0]).toMatchObject({ title: "Idée précisée", fields: { text: "À compléter" } });
  });

  it("leaves the tickets untouched for an unknown number and says so after the research's answer", async () => {
    // Arrange
    await createIdea();
    const question = await ask();
    turn({ id: "run-b" }, `Voici.\n\n${answered(question.id)}\n\n${updateBlock({ ticket: 42, title: "Ailleurs" })}`);
    const file = () => readFileSync(join(root, ".planning/tickets.json"), "utf8");
    await tickets();
    const before = file();

    // Act
    await ctx.watch().tick();

    // Assert
    expect(file()).toBe(before);
    expect((await rowOf(question.id))?.answer).toBe("Voici l'idée complète.\n\nTicket #42 introuvable : aucun ticket modifié.");
  });

  it.each([
    ["a status", { ticket: 1, title: "Autre", status: "done" }],
    ["no change", { ticket: 1 }],
    ["a title on two lines", { ticket: 1, title: "Une\ndeux" }],
    ["a text emptied", { ticket: 1, fields: { text: "" } }],
    ["a text outside the type's fiche", { ticket: 1, fields: { description: "Une description de dev" } }],
  ])("refuses a block with %s, the tickets untouched and the refusal said", async (_name, block) => {
    // Arrange
    await createIdea();
    const question = await ask();
    turn({ id: "run-b" }, `Voici.\n\n${answered(question.id)}\n\n${updateBlock(block)}`);

    // Act
    await ctx.watch().tick();

    // Assert
    expect((await tickets())[0]).toMatchObject({ title: "Idée floue", status: "new" });
    expect((await rowOf(question.id))?.answer).toContain("Mise à jour de ticket illisible");
  });

  it("says a deleted ticket is not found, its number never given again", async () => {
    // Arrange
    await createIdea();
    await request(ctx.app).delete(`/v1/projects/${id}/tickets/1`).expect(204);
    const question = await ask();
    turn({ id: "run-b" }, `Voici.\n\n${answered(question.id)}\n\n${updateBlock({ ticket: 1, title: "Revenue" })}`);

    // Act
    await ctx.watch().tick();

    // Assert
    expect(await tickets()).toEqual([]);
    expect((await rowOf(question.id))?.answer).toContain("Ticket #1 introuvable");
  });

  it("reads the turn again on the next tick while the tickets file cannot be written", async () => {
    // Arrange
    await createIdea();
    const path = join(root, ".planning/tickets.json");
    const good = readFileSync(path, "utf8");
    const question = await ask();
    turn({ id: "run-b" }, `Voici.\n\n${answered(question.id)}\n\n${updateBlock({ ticket: 1, title: "Idée précisée" })}`);
    writeFileSync(path, "not json");
    await ctx.watch().tick();
    const unread = await rowOf(question.id);
    writeFileSync(path, good);

    // Act
    await ctx.watch().tick();

    // Assert
    expect(unread?.sentFromRunId).toBeNull();
    expect((await tickets())[0]?.title).toBe("Idée précisée");
    expect((await rowOf(question.id))?.sentFromRunId).toBe("run-b");
  });

  it("ignores a `bug-report` block in an ordinary research's turn", async () => {
    // Arrange
    await createIdea();
    const question = await ask();
    const bug = `\`\`\`bug-report\n${JSON.stringify({ reportId: question.id, title: "Bug", steps: "s", expected: "e", observed: "o", where: "w", evidence: "v" })}\n\`\`\``;
    turn({ id: "run-b" }, `Voici.\n\n${answered(question.id)}\n\n${bug}`);

    // Act
    await ctx.watch().tick();

    // Assert
    expect((await tickets())[0]?.history.map((h) => h.kind)).toEqual(["created"]);
    expect(await rowOf(question.id)).toMatchObject({ sentFromRunId: "run-b", answer: "Voici l'idée complète." });
  });

  it("changes nothing for a turn with no update", async () => {
    // Arrange
    await createIdea();
    const question = await ask();
    turn({ id: "run-b" }, `Voici.\n\n${answered(question.id)}`);

    // Act
    await ctx.watch().tick();

    // Assert
    expect((await tickets())[0]?.history.map((h) => h.kind)).toEqual(["created"]);
    expect(await rowOf(question.id)).toMatchObject({ sentFromRunId: "run-b", answer: "Voici l'idée complète." });
  });
});
