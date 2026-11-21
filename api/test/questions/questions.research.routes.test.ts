import { eq } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { BackgroundJob } from "../../src/features/launches/launches.launcher.js";
import { questionSchema } from "../../src/features/questions/questions.schema.js";
import { questions } from "../../src/features/questions/questions.table.js";
import type { ExportRun } from "../../src/features/sessions/sessions.export.js";
import { sessionLinks, sessionParents } from "../../src/features/sessions/sessions.table.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildProjectFile, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { createTestContext } from "../setup.js";

// `researcher` BR-06, `sessions-live` FR-135: a research, a question on the whole project answered by its own
// sub-session of the researcher (a fake launcher here, never `claude`).

const slash = (path: string) => path.replace(/\\/g, "/");
const RESEARCHER = "3c9e1a57-2b4d-4f86-a0c3-5d7e9f1b2a48";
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
  const read = async (key: string) => (await ctx.db.select().from(appSettings).where(eq(appSettings.key, key)))[0]?.value;
  const rowOf = async (questionId: string) => (await ctx.db.select().from(questions).where(eq(questions.id, questionId)))[0];
  // A CLI session, so that it can be resumed and stopped (`session` BR-28, BR-26).
  const recordResearcher = async () => {
    await ctx.db.insert(appSettings).values({ key: "researchers", value: { [id]: { sessionId: RESEARCHER, predecessors: [] } } });
    await ctx.db.insert(sessionLinks).values({ sessionId: RESEARCHER, origin: "cli", jobId: "bg-7777", bridgeSessionId: null, desktopSessionId: null });
  };
  // A session in the export, in `phase` on `run`, its transcript's last message of Claude `text`.
  const sessionWith = (sessionId: string, run: Partial<ExportRun>, text: string | null) => {
    const lines = text === null ? [] : [{ type: "assistant", timestamp: "2026-01-01T00:01:00.000Z", message: { id: `msg_${sessionId}`, role: "assistant", content: [{ type: "text", text }] } }];
    const transcriptPath = ctx.seed.transcript("research", sessionId, [{ type: "user", timestamp: "2026-01-01T00:00:30.000Z", message: { role: "user", content: "question" } }, ...lines]);
    ctx.seed.session(buildSessionFile({ sessionId, root, transcriptPath, current: buildRun({ phase: "turn-ended", ...run }) }));
  };

  it("starts a sub-session of the recorded researcher: read-only, in auto mode, on « Modèle du researcher », its instructions then the question", async () => {
    // Arrange
    await recordResearcher();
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
    expect(started?.command.startsWith("Selo Ops' researcher instructions")).toBe(true);
    expect(started?.command).toContain(`question ${question.id}, about the whole project`);
    expect(started?.command).toContain("Où est calculé le total ?");
    expect((await ctx.db.select().from(sessionParents)).map((p) => [p.sessionId, p.parentId, p.how])).toEqual([[SUB, RESEARCHER, "named"]]);
    expect(await rowOf(question.id)).toMatchObject({ isResearch: true, agentSessionId: SUB, sentFromRunId: null });
    expect(await read("awakeAgents")).toBeUndefined();
    expect(ctx.resumes).toEqual([]);
  });

  it("starts the researcher first when none is recorded, its switch left off", async () => {
    // Arrange
    let calls = 0;
    ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: `bg-${String(++calls)}`, sessionId: calls === 1 ? RESEARCHER : SUB }));

    // Act
    await research({ text: "Pourquoi ?" }).expect(201);

    // Assert
    expect(ctx.launches).toHaveLength(2);
    expect(ctx.launches[0]?.command).not.toContain("Pourquoi ?");
    expect(ctx.launches[1]?.command).toContain("Pourquoi ?");
    expect(await read("researchers")).toEqual({ [id]: { sessionId: RESEARCHER, predecessors: [] } });
    expect((await ctx.db.select().from(sessionParents)).map((p) => [p.sessionId, p.parentId])).toEqual([[SUB, RESEARCHER]]);
    expect(await read("awakeAgents")).toBeUndefined();
  });

  it("refuses with 409 while « Lancer les sessions en CLI » is off, and keeps nothing", async () => {
    // Arrange
    await recordResearcher();
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: false } }).expect(200);

    // Act
    const res = await research({ text: "Bonjour" });

    // Assert
    expect(res.status).toBe(409);
    expect((res.body as ProblemDetails).code).toBe("cli_launch_off");
    expect(await ctx.db.select().from(questions)).toEqual([]);
    expect(ctx.launches).toEqual([]);
  });

  it("answers 502 and keeps nothing when Claude Code names no sub-session", async () => {
    // Arrange
    await recordResearcher();
    ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: null, sessionId: null }));

    // Act
    const res = await research({ text: "Bonjour" });

    // Assert
    expect(res.status).toBe(502);
    expect(await ctx.db.select().from(questions)).toEqual([]);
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

  it("reads the sub-session's reply as the researcher's answer, with its proposals waiting, never resuming the researcher", async () => {
    // Arrange
    await recordResearcher();
    const question = questionSchema.parse((await research({ text: "Un index ?" })).body);
    const proposals = [{ kind: "development", title: "Ajouter un index", text: "Indexer les factures par date." }];
    sessionWith(SUB, { id: "run-a" }, answerText({ questionId: question.id, answer: "Oui.", proposals }));

    // Act
    await ctx.watch().tick();

    // Assert
    expect(await rowOf(question.id)).toMatchObject({ state: "answered", answer: "Oui.", proposals: [{ ...proposals[0], status: "waiting" }] });
    expect(ctx.resumes).toEqual([]);
  });

  it("sends a question asked while a research runs to the researcher once the research is answered, the researcher reading « En cours » meanwhile", async () => {
    // Arrange
    await recordResearcher();
    sessionWith(RESEARCHER, { id: "run-r" }, null);
    const searched = questionSchema.parse((await research({ text: "Une recherche" })).body);
    const asked = questionSchema.parse((await request(ctx.app).post(`/v1/projects/${id}/questions`).send({ text: "Une question" })).body);
    expect(asked.state).toBe("queued");
    sessionWith(SUB, { id: "run-a" }, answerText({ questionId: searched.id, answer: "Fait.", proposals: [] }));

    // Act
    await ctx.watch().tick();

    // Assert
    expect((await rowOf(searched.id))?.state).toBe("answered");
    expect((await rowOf(asked.id))?.state).toBe("running");
    expect(ctx.resumes).toHaveLength(1);
    expect(ctx.resumes[0]).toMatchObject({ sessionId: RESEARCHER });
    expect(ctx.resumes[0]?.prompt).toContain(`question ${asked.id}`);
  });

  it("holds a question asked while a research runs, never resuming a stopped researcher meanwhile", async () => {
    // Arrange
    await recordResearcher();
    sessionWith(RESEARCHER, { id: "run-r", phase: "stopped" }, null);
    const searched = questionSchema.parse((await research({ text: "Une recherche" })).body);

    // Act
    const asked = questionSchema.parse((await request(ctx.app).post(`/v1/projects/${id}/questions`).send({ text: "Une question" })).body);
    await ctx.watch().tick();

    // Assert
    expect(asked.state).toBe("queued");
    expect((await rowOf(searched.id))?.state).toBe("running");
    expect((await rowOf(asked.id))?.state).toBe("queued");
    expect(ctx.resumes).toEqual([]);
    expect(ctx.launches).toHaveLength(1);
  });

  it("leaves the researcher's switch as it is once its research is answered", async () => {
    // Arrange
    await recordResearcher();
    sessionWith(RESEARCHER, { id: "run-r" }, null);
    const question = questionSchema.parse((await research({ text: "Seule" })).body);
    sessionWith(SUB, { id: "run-a" }, answerText({ questionId: question.id, answer: "Fait.", proposals: [] }));

    // Act
    await ctx.watch().tick();

    // Assert
    expect((await rowOf(question.id))?.state).toBe("answered");
    expect(ctx.stops).toEqual([]);
  });
});
