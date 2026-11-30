import { eq } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { BackgroundJob } from "../../src/features/launches/launches.launcher.js";
import { questionSchema } from "../../src/features/questions/questions.schema.js";
import { questions } from "../../src/features/questions/questions.table.js";
import type { ExportRun } from "../../src/features/sessions/sessions.export.js";
import { sessionNames, sessionParents } from "../../src/features/sessions/sessions.table.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildProjectFile, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { createTestContext } from "../setup.js";

// `researcher` BR-06, `sessions-live` FR-135: a research, a question on the whole project answered by its own session (a
// fake launcher here, never `claude`).

const slash = (path: string) => path.replace(/\\/g, "/");
const SUB = "6f2a8c14-9e3b-4d71-b5c0-8a1d2e3f4b59";
const READ_ONLY = ["Edit", "Write", "NotebookEdit"];
const answerText = (json: unknown) => `Voici.\n\n\`\`\`research-answer\n${JSON.stringify(json)}\n\`\`\``;

describe("POST /v1/projects/{id}/research", () => {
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
    ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-2222", sessionId: SUB }));
  });

  const research = (body: object, project = id) => request(ctx.app).post(`/v1/projects/${project}/research`).send(body);
  const rowOf = async (questionId: string) => (await ctx.db.select().from(questions).where(eq(questions.id, questionId)))[0];
  // A session in the export, in `phase` on `run`, its transcript's last message of Claude `text`.
  const sessionWith = (sessionId: string, run: Partial<ExportRun>, text: string | null) => {
    const lines = text === null ? [] : [{ type: "assistant", timestamp: "2026-01-01T00:01:00.000Z", message: { id: `msg_${sessionId}`, role: "assistant", content: [{ type: "text", text }] } }];
    const transcriptPath = ctx.seed.transcript("research", sessionId, [{ type: "user", timestamp: "2026-01-01T00:00:30.000Z", message: { role: "user", content: "question" } }, ...lines]);
    ctx.seed.session(buildSessionFile({ sessionId, root, transcriptPath, current: buildRun({ phase: "turn-ended", ...run }) }));
  };

  it("starts its own session: read-only, in auto mode, on « Modèle du researcher », under no parent, its instructions then the question", async () => {
    // Arrange
    await request(ctx.app).put(`/v1/projects/${id}/agents/researcher`).send({ model: "haiku" }).expect(204);

    // Act
    const res = await research({ text: "  Où est calculé le total ?  " });

    // Assert
    expect(res.status).toBe(201);
    const question = questionSchema.parse(res.body);
    expect(question).toMatchObject({ state: "running", targetKind: "project", path: null, text: "Où est calculé le total ?" });
    expect(ctx.launches).toHaveLength(1);
    const [started] = ctx.launches;
    expect(started).toMatchObject({ cwd: root, isAutoMode: true, model: "haiku", disallowedTools: READ_ONLY });
    expect(started?.command.startsWith("Selo Ops' research instructions")).toBe(true);
    expect(started?.command).toContain(`question ${question.id}, about the whole project`);
    expect(started?.command).toContain("Où est calculé le total ?");
    expect(await ctx.db.select().from(sessionParents)).toEqual([]);
    expect(await rowOf(question.id)).toMatchObject({ isResearch: true, agentSessionId: SUB, sentFromRunId: null });
  });

  it("names its session « Recherche · {question} », and its Remote Control name after it (researcher BR-10)", async () => {
    // Act
    await research({ text: "Où est\ncalculé le total ?" }).expect(201);

    // Assert
    expect(await ctx.db.select().from(sessionNames)).toEqual([{ sessionId: SUB, name: "Recherche · Où est calculé le total ?", updatedAt: ctx.clock.now() }]);
    expect(ctx.launches[0]?.name).toContain("· Recherche · Où est calculé");
  });

  it("cuts a long question's name at a word within 80 characters", async () => {
    // Arrange
    const text = "Pourquoi le total des factures remisées ignore-t-il la remise quand la facture a plusieurs lignes de produits ?";

    // Act
    await research({ text }).expect(201);

    // Assert
    const [row] = await ctx.db.select().from(sessionNames);
    expect(row?.name).toBe("Recherche · Pourquoi le total des factures remisées ignore-t-il la remise…");
    expect(row?.name.length).toBeLessThanOrEqual(80);
  });

  it("runs two researches at once, each in its own session", async () => {
    // Arrange
    let calls = 0;
    ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: `bg-${String(++calls)}`, sessionId: `research-${String(calls)}` }));

    // Act
    const first = questionSchema.parse((await research({ text: "Une" })).body);
    const second = questionSchema.parse((await research({ text: "Deux" })).body);

    // Assert
    expect([first.state, second.state]).toEqual(["running", "running"]);
    expect([(await rowOf(first.id))?.agentSessionId, (await rowOf(second.id))?.agentSessionId]).toEqual(["research-1", "research-2"]);
  });

  it("refuses with 409 while « Lancer les sessions en CLI » is off, and keeps nothing", async () => {
    // Arrange
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: false } }).expect(200);

    // Act
    const res = await research({ text: "Bonjour" });

    // Assert
    expect(res.status).toBe(409);
    expect((res.body as ProblemDetails).code).toBe("cli_launch_off");
    expect(await ctx.db.select().from(questions)).toEqual([]);
    expect(ctx.launches).toEqual([]);
  });

  it("fails the research « agent-failed » when Claude Code names no session", async () => {
    // Arrange
    ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: null, sessionId: null }));

    // Act
    const res = await research({ text: "Bonjour" });

    // Assert
    expect(res.status).toBe(201);
    expect(questionSchema.parse(res.body)).toMatchObject({ state: "failed", error: "agent-failed" });
  });

  it.each([
    ["an empty text", { text: "   " }],
    ["a text of 2001 characters", { text: "a".repeat(2001) }],
  ])("refuses %s with 400", async (_name, body) => {
    // Act, Assert
    await research(body).expect(400);
    expect(ctx.launches).toEqual([]);
  });

  it("returns 404 for an unknown project", async () => {
    // Act, Assert
    await research({ text: "Bonjour" }, "nope").expect(404);
  });

  it("reads its session's reply as the answer, with its proposals waiting, never resuming it", async () => {
    // Arrange
    const question = questionSchema.parse((await research({ text: "Un index ?" })).body);
    const proposals = [{ kind: "development", title: "Ajouter un index", text: "Indexer les factures par date." }];
    sessionWith(SUB, { id: "run-a" }, answerText({ questionId: question.id, answer: "Oui.", proposals }));

    // Act
    await ctx.watch().tick();

    // Assert
    expect(await rowOf(question.id)).toMatchObject({ state: "answered", answer: "Oui.", proposals: [{ ...proposals[0], status: "waiting" }] });
    expect(ctx.resumes).toEqual([]);
  });
});
