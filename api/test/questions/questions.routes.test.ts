import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { eq, sql } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createQuestionRepository } from "../../src/features/questions/questions.repository.js";
import { questionSchema, questionsResponseSchema, type Proposal } from "../../src/features/questions/questions.schema.js";
import { questions } from "../../src/features/questions/questions.table.js";
import type { ExportRun } from "../../src/features/sessions/sessions.export.js";
import { sessionsListSchema } from "../../src/features/sessions/sessions.schema.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildExportBlueprint, buildExportSheet, buildProjectFile, buildQuestion, buildRun, buildRunningStatusFile, buildSessionFile, buildStatusFile, rootKeyOf } from "../factories.js";
import { BUG_MONITOR_ROOT, createTestContext, LAUNCHED_SESSION_ID } from "../setup.js";

// `question` BR-01 to BR-06, `researcher` BR-03 to BR-06: a question asked of a project, answered by its own research
// session (a fake launcher here, never `claude`), its proposals settled by the person.

const slash = (path: string) => path.replace(/\\/g, "/");
const BLUEPRINT = ".planning/blueprints/2026-01-01-due-date.md";
const SHEET = ".planning/pages/home.md";
const RESEARCHER = LAUNCHED_SESSION_ID;
const DEV_ID = "8e1d4c27-0b3a-4f65-a9d2-c7e0b5f81a46";
const answerText = (json: unknown) => `Voici la réponse.\n\n\`\`\`research-answer\n${typeof json === "string" ? json : JSON.stringify(json)}\n\`\`\``;

describe("questions", () => {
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
    ctx.seed.project(buildProjectFile({ root, sheets: [buildExportSheet()], blueprints: [buildExportBlueprint()] }));
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
  });

  const ask = (body: object, project = id) => request(ctx.app).post(`/v1/projects/${project}/questions`).send(body);
  const list = async (query: object = {}) => questionsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/questions`).query(query).expect(200)).body).questions;
  const rowsOf = () => ctx.db.select().from(questions);
  const rowOf = async (questionId: string) => (await ctx.db.select().from(questions).where(eq(questions.id, questionId)))[0];
  const read = async (key: string) => (await ctx.db.select().from(appSettings).where(eq(appSettings.key, key)))[0]?.value;
  const settle = (questionId: string, index: number, isAccepted: boolean) => request(ctx.app).post(`/v1/questions/${questionId}/proposals/${String(index)}`).send({ isAccepted });
  // The researcher's session in the export, in `phase` on `run`, its transcript's last message of Claude `text`.
  const researcher = (run: Partial<ExportRun>, text: string | null, sessionId = RESEARCHER, folder = root) => {
    const lines = text === null ? [] : [{ type: "assistant", timestamp: "2026-01-01T00:01:00.000Z", message: { id: `msg_${String(run.id)}`, role: "assistant", content: [{ type: "text", text }] } }];
    const transcriptPath = ctx.seed.transcript("researcher", sessionId, [{ type: "user", timestamp: "2026-01-01T00:00:30.000Z", message: { role: "user", content: "Selo Ops: question" } }, ...lines]);
    ctx.seed.session(buildSessionFile({ sessionId, root: folder, transcriptPath, current: buildRun({ phase: "turn-ended", ...run }) }));
  };
  const tick = async () => ctx.watch().tick();

  describe("POST /v1/projects/{id}/questions", () => {
    it("starts its own research session: in the checkout, in auto mode, read-only, its instructions then the question as its first prompt", async () => {
      // Act
      const res = await ask({ path: BLUEPRINT, preset: "explain" });

      // Assert
      expect(res.status).toBe(202);
      const question = questionSchema.parse(res.body);
      expect(question.state).toBe("running");
      expect(ctx.launches).toHaveLength(1);
      const [started] = ctx.launches;
      expect(started).toMatchObject({ cwd: root, isAutoMode: true, disallowedTools: ["Edit", "Write", "NotebookEdit"] });
      expect(started?.command.startsWith("Selo Ops' research instructions")).toBe(true);
      expect(started?.command).toContain(`question ${question.id}`);
      expect(started?.command).toContain(BLUEPRINT);
      expect(started?.command).not.toContain('"bug"');
      expect(await rowOf(question.id)).toMatchObject({ state: "running", agentSessionId: RESEARCHER, sentFromRunId: null });
    });

    it("offers « Bug » proposals in Selo Ops' own project alone", async () => {
      // Arrange
      const seloOps = slash(ctx.code.repo(BUG_MONITOR_ROOT));
      ctx.seed.project(buildProjectFile({ root: seloOps, manifest: { name: "selo-ops" } }));

      // Act
      await ask({ text: "Un bug ?" }, rootKeyOf(seloOps)).expect(202);

      // Assert
      expect(ctx.launches[0]?.command).toContain('"bug"');
    });

    it("refuses with 409 while « Lancer les sessions en CLI » is off, and keeps nothing", async () => {
      // Arrange
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: false } }).expect(200);

      // Act
      const res = await ask({ text: "Bonjour" });

      // Assert
      expect(res.status).toBe(409);
      expect((res.body as ProblemDetails).code).toBe("cli_launch_off");
      expect(await rowsOf()).toHaveLength(0);
      expect(ctx.launches).toHaveLength(0);
    });

    it("starts a second question at once in a session of its own while the first one runs", async () => {
      // Arrange
      let launched = 0;
      ctx.answerLaunch(() => Promise.resolve({ id: null, sessionId: `research-${String((launched += 1))}` }));
      const first = questionSchema.parse((await ask({ text: "Première" })).body);

      // Act
      const second = questionSchema.parse((await ask({ text: "Seconde" })).body);

      // Assert
      expect([first.state, second.state]).toEqual(["running", "running"]);
      expect(ctx.launches).toHaveLength(2);
      expect((await rowOf(first.id))?.agentSessionId).toBe("research-1");
      expect((await rowOf(second.id))?.agentSessionId).toBe("research-2");
    });

    it("starts a question left « En file » from before on the watch's tick", async () => {
      // Arrange
      await createQuestionRepository(ctx.db).insert(buildQuestion({ projectId: id, text: "Ancienne", state: "queued" }));

      // Act
      await tick();

      // Assert
      expect(ctx.launches).toHaveLength(1);
      expect((await rowsOf())[0]).toMatchObject({ state: "running", agentSessionId: RESEARCHER });
    });

    it("fails the question « agent-failed » when the researcher cannot be started", async () => {
      // Arrange
      ctx.answerLaunch(() => Promise.resolve({ id: null, sessionId: null }));

      // Act
      const res = await ask({ text: "Bonjour" });

      // Assert
      expect(questionSchema.parse(res.body)).toMatchObject({ state: "failed", error: "agent-failed" });
    });

    it("returns 404 for an unknown project or a file that is no blueprint nor sheet of it", async () => {
      // Act
      const responses = await Promise.all([ask({ text: "Bonjour" }, "nope"), ask({ path: ".planning/ideas.md", preset: "explain" })]);

      // Assert
      expect(responses.map((r) => r.status)).toEqual([404, 404]);
      expect(await rowsOf()).toHaveLength(0);
    });

    it.each([
      ["an empty text", { text: "   " }],
      ["a text of 2001 characters", { text: "a".repeat(2001) }],
      ["a preset on the whole project", { preset: "explain" }],
      ["all the specs with a file", { kind: "specs", path: BLUEPRINT, text: "Bonjour" }],
      ["both a preset and a text", { path: BLUEPRINT, preset: "explain", text: "Bonjour" }],
    ])("returns 400 for %s", async (_name, body) => {
      // Act
      const res = await ask(body);

      // Assert
      expect(res.status).toBe(400);
      expect(await rowsOf()).toHaveLength(0);
    });
  });

  describe("the researcher's reply", () => {
    it("answers the question from its fixed shape, with its proposals waiting, its model and tokens", async () => {
      // Arrange
      const first = questionSchema.parse((await ask({ text: "Première" })).body);
      const proposals = [{ kind: "development", title: "Ajouter un index", text: "Indexer les factures par date." }];
      researcher({ id: "run-a" }, answerText({ questionId: first.id, answer: "**Oui.**", proposals }));

      // Act
      await tick();

      // Assert
      expect(await rowOf(first.id)).toMatchObject({
        state: "answered",
        answer: "**Oui.**",
        model: "claude-opus-5-5",
        proposals: [{ ...proposals[0], status: "waiting", settledAt: null, bugId: null }],
      });
      expect(ctx.resumes).toHaveLength(0);
    });

    it("waits while the research session is at work", async () => {
      // Arrange
      const first = questionSchema.parse((await ask({ text: "Première" })).body);
      researcher({ id: "run-a", phase: "working" }, null);

      // Act
      await tick();

      // Assert
      expect((await rowOf(first.id))?.state).toBe("running");
    });

    it("neither resumes nor stops the research session once it answered", async () => {
      // Arrange
      const first = questionSchema.parse((await ask({ text: "Seule" })).body);
      researcher({ id: "run-a" }, answerText({ questionId: first.id, answer: "Fait.", proposals: [] }));

      // Act
      await tick();

      // Assert
      expect((await rowOf(first.id))?.state).toBe("answered");
      expect(ctx.resumes).toHaveLength(0);
      expect(ctx.stops).toEqual([]);
    });

    it.each([
      ["no fixed shape", "Je ne sais pas."],
      ["another question's id", answerText({ questionId: "other", answer: "x", proposals: [] })],
      ["a broken JSON", answerText("{ nope")],
    ])("fails the question « malformed » for %s", async (_name, text) => {
      // Arrange
      const first = questionSchema.parse((await ask({ text: "Bonjour" })).body);
      researcher({ id: "run-a" }, text);

      // Act
      await tick();

      // Assert
      expect(await rowOf(first.id)).toMatchObject({ state: "failed", error: "malformed" });
    });

    it("fails the question « agent-stopped » when the researcher stopped in error without a reply", async () => {
      // Arrange
      const first = questionSchema.parse((await ask({ text: "Bonjour" })).body);
      researcher({ id: "run-a", phase: "stopped", error: "API Error" }, null);

      // Act
      await tick();

      // Assert
      expect(await rowOf(first.id)).toMatchObject({ state: "failed", error: "agent-stopped" });
    });

    it("fails the question « timeout » 15 minutes into its turn", async () => {
      // Arrange
      const first = questionSchema.parse((await ask({ text: "Bonjour" })).body);
      researcher({ id: "run-a", phase: "working" }, null);
      ctx.seed.running(buildRunningStatusFile({ sessionId: RESEARCHER, kind: "bg", cwd: root }));
      ctx.clock.set("2026-01-01T00:14:59.000Z");
      await tick();
      expect((await rowOf(first.id))?.state).toBe("running");

      // Act
      ctx.clock.set("2026-01-01T00:15:00.000Z");
      await tick();

      // Assert
      expect(await rowOf(first.id)).toMatchObject({ state: "failed", error: "timeout" });
    });

    it("reads a « Bug » outside Selo Ops' own project as a « Développement »", async () => {
      // Arrange
      const first = questionSchema.parse((await ask({ text: "Bonjour" })).body);
      researcher({ id: "run-a" }, answerText({ questionId: first.id, answer: "x", proposals: [{ kind: "bug", title: "Total faux", text: "Le total ignore les avoirs." }] }));

      // Act
      await tick();

      // Assert
      expect((await rowOf(first.id))?.proposals[0]?.kind).toBe("development");
    });
  });

  describe("POST /v1/questions/{id}/proposals/{index}", () => {
    const proposal = (kind: Proposal["kind"]): Proposal => ({ kind, title: "Ajouter un index", text: "Indexer les factures par date.", status: "waiting", settledAt: null, bugId: null });
    const answered = async (kind: Proposal["kind"], projectId = id) => {
      const row = buildQuestion({ projectId, proposals: [proposal(kind)] });
      await createQuestionRepository(ctx.db).insert(row);
      return row;
    };

    it("hands a « Développement » to the project's dev agent on « Oui »", async () => {
      // Arrange
      await ctx.db.insert(appSettings).values({ key: "devAgents", value: { [id]: { sessionId: DEV_ID, predecessors: [] } } });
      const row = await answered("development");

      // Act
      const res = await settle(row.id, 0, true);

      // Assert
      expect(res.status).toBe(200);
      expect(questionSchema.parse(res.body).proposals[0]).toMatchObject({ status: "accepted", settledAt: "2026-01-01T00:00:00.000Z" });
      expect(JSON.stringify(await read("orchestratorEvents"))).toContain("Indexer les factures par date.");
    });

    it("hands the person's launch choices with a « Développement » on « Oui » (`dev-agent` BR-12)", async () => {
      // Arrange
      await ctx.db.insert(appSettings).values({ key: "devAgents", value: { [id]: { sessionId: DEV_ID, predecessors: [] } } });
      const row = await answered("development");

      // Act
      const res = await request(ctx.app).post(`/v1/questions/${row.id}/proposals/0`).send({ isAccepted: true, launch: { lane: "fastlane", noBrowser: true } });

      // Assert
      expect(res.status).toBe(200);
      const events = (await read("orchestratorEvents")) as Record<string, { work: { launch?: unknown } }[]>;
      expect(events[DEV_ID]?.[0]?.work.launch).toEqual({ lane: "fastlane", noBrowser: true });
    });

    it("ignores launch choices on an « Idée » and on « Non »", async () => {
      // Arrange
      const idea = await answered("idea");
      const development = await answered("development");

      // Act
      const accepted = await request(ctx.app).post(`/v1/questions/${idea.id}/proposals/0`).send({ isAccepted: true, launch: { singleCommit: true } });
      const refused = await request(ctx.app).post(`/v1/questions/${development.id}/proposals/0`).send({ isAccepted: false, launch: { singleCommit: true } });

      // Assert
      expect([accepted.status, refused.status]).toEqual([200, 200]);
      expect(questionSchema.parse(refused.body).proposals[0]?.status).toBe("refused");
      expect(await read("orchestratorEvents")).toBeUndefined();
    });

    it("refuses « Oui » on a « Développement » without a dev agent, and keeps it waiting", async () => {
      // Arrange
      const row = await answered("development");

      // Act
      const res = await settle(row.id, 0, true);

      // Assert
      expect(res.status).toBe(409);
      expect((res.body as ProblemDetails).code).toBe("no_dev_agent");
      expect((await rowOf(row.id))?.proposals[0]?.status).toBe("waiting");
    });

    it("appends an « Idée » to the project's ideas under « app » on « Oui »", async () => {
      // Arrange
      const row = await answered("idea");

      // Act
      await settle(row.id, 0, true).expect(200);

      // Assert
      const ideas = readFileSync(join(root, ".planning", "ideas.md"), "utf8");
      expect(ideas).toContain("## app");
      expect(ideas).toContain("Indexer les factures par date.");
    });

    it("adds an « ouvert » bug found in the researcher's session on « Oui » in Selo Ops' own project", async () => {
      // Arrange
      const seloOps = slash(ctx.code.repo(BUG_MONITOR_ROOT));
      ctx.seed.project(buildProjectFile({ root: seloOps, manifest: { name: "selo-ops" } }));
      const row = await answered("bug", rootKeyOf(seloOps));

      // Act
      const res = await settle(row.id, 0, true);

      // Assert
      const settled = questionSchema.parse(res.body).proposals[0];
      expect(settled?.bugId).toMatch(/^\d{8}-\d{6}-1$/);
      expect(ctx.bugs.read(`${String(settled?.bugId)}.json`)).toMatchObject({ status: "open", sessionId: row.agentSessionId, title: "Ajouter un index", project: { name: "selo-ops" } });
    });

    it("refuses « Oui » on a « Bug » outside Selo Ops' own project with 422", async () => {
      // Arrange
      const row = await answered("bug");

      // Act
      const res = await settle(row.id, 0, true);

      // Assert
      expect(res.status).toBe(422);
      expect((res.body as ProblemDetails).code).toBe("bug_elsewhere");
    });

    it("refuses on « Non », and refuses settling it again with 409", async () => {
      // Arrange
      const row = await answered("development");

      // Act
      const refused = await settle(row.id, 0, false);
      const again = await settle(row.id, 0, true);

      // Assert
      expect(questionSchema.parse(refused.body).proposals[0]?.status).toBe("refused");
      expect(again.status).toBe(409);
    });

    it("keeps both answers when two proposals of one question are settled at once", async () => {
      // Arrange
      const row = buildQuestion({ projectId: id, proposals: [proposal("idea"), proposal("idea")] });
      await createQuestionRepository(ctx.db).insert(row);

      // Act
      await Promise.all([settle(row.id, 0, true).expect(200), settle(row.id, 1, false).expect(200)]);

      // Assert
      expect((await rowOf(row.id))?.proposals.map((p) => p.status)).toEqual(["accepted", "refused"]);
    });

    it("returns 404 for an unknown question or proposal", async () => {
      // Arrange
      const row = await answered("idea");

      // Act
      const responses = await Promise.all([settle("nope", 0, true), settle(row.id, 3, true)]);

      // Assert
      expect(responses.map((r) => r.status)).toEqual([404, 404]);
    });
  });

  // `researcher` BR-11, sessions-live FR-231: « Lancer un dev » on a whole research.
  describe("POST /v1/questions/{id}/develop", () => {
    const proposal = (kind: Proposal["kind"], text: string): Proposal => ({ kind, title: `Titre ${text}`, text, status: "waiting", settledAt: null, bugId: null });
    const withDevAgent = () => ctx.db.insert(appSettings).values({ key: "devAgents", value: { [id]: { sessionId: DEV_ID, predecessors: [] } } });
    const answered = async (overrides: Parameters<typeof buildQuestion>[0] = {}) => {
      const row = buildQuestion({ projectId: id, agentSessionId: RESEARCHER, text: "Comment accélérer les factures ?", answer: "Indexer la table par date.", ...overrides });
      await createQuestionRepository(ctx.db).insert(row);
      return row;
    };
    const develop = (questionId: string, body: object = {}) => request(ctx.app).post(`/v1/questions/${questionId}/develop`).send(body);
    const works = async () => Object.values(((await read("orchestratorEvents")) ?? {}) as Record<string, { work?: { request: string; launch?: unknown } }[]>).flat().flatMap((e) => (e.work === undefined ? [] : [e.work]));
    const listedResearch = async () => sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body).sessions.find((s) => s.id === RESEARCHER);

    it("hands the question, the answer and the « Développement » proposals waiting to the dev agent, with the launch choices, and archives the research", async () => {
      // Arrange
      await withDevAgent();
      researcher({ id: "run-a" }, null);
      const row = await answered({ proposals: [proposal("development", "Ajouter un index."), proposal("idea", "Une idée."), { ...proposal("development", "Déjà refusée."), status: "refused", settledAt: "2026-01-01T00:00:00.000Z" }] });

      // Act
      const res = await develop(row.id, { launch: { lane: "fastlane" } });

      // Assert
      expect(res.status).toBe(200);
      const question = questionSchema.parse(res.body);
      expect(question.developedAt).toBe("2026-01-01T00:00:00.000Z");
      expect(question.proposals.map((p) => p.status)).toEqual(["accepted", "waiting", "refused"]);
      const [work, ...others] = await works();
      expect(others).toHaveLength(0);
      expect(work?.request).toContain("Comment accélérer les factures ?");
      expect(work?.request).toContain("Indexer la table par date.");
      expect(work?.request).toContain("Ajouter un index.");
      expect(work?.request).toContain(RESEARCHER);
      expect(work?.request).not.toContain("Une idée.");
      expect(work?.request).not.toContain("Déjà refusée.");
      expect(work?.launch).toEqual({ lane: "fastlane" });
      expect((await rowOf(row.id))?.developedAt?.toISOString()).toBe("2026-01-01T00:00:00.000Z");
      expect(await listedResearch()).toMatchObject({ isArchived: true });
    });

    it("refuses a second « Lancer un dev » with 409, the work handed once", async () => {
      // Arrange
      await withDevAgent();
      const row = await answered();
      await develop(row.id).expect(200);

      // Act
      const res = await develop(row.id);

      // Assert
      expect(res.status).toBe(409);
      expect((res.body as ProblemDetails).code).toBe("research_developed");
      expect(await works()).toHaveLength(1);
    });

    it("hands a « Développement » once when its « Oui » and « Lancer un dev » come at once", async () => {
      // Arrange
      await withDevAgent();
      const row = await answered({ proposals: [proposal("development", "Ajouter un index.")] });

      // Act
      await Promise.all([develop(row.id).expect(200), settle(row.id, 0, true)]);

      // Assert
      const handed = (await works()).filter((w) => w.request.includes("Ajouter un index."));
      expect(handed).toHaveLength(1);
    });

    it("refuses a question not answered with 409", async () => {
      // Arrange
      await withDevAgent();
      const row = await answered({ state: "running", answer: null, answeredAt: null });

      // Act
      const res = await develop(row.id);

      // Assert
      expect(res.status).toBe(409);
      expect((res.body as ProblemDetails).code).toBe("question_not_answered");
      expect(await works()).toHaveLength(0);
    });

    it("refuses without a dev agent, changing nothing", async () => {
      // Arrange
      researcher({ id: "run-a" }, null);
      const row = await answered({ proposals: [proposal("development", "Ajouter un index.")] });

      // Act
      const res = await develop(row.id);

      // Assert
      expect(res.status).toBe(409);
      expect((res.body as ProblemDetails).code).toBe("no_dev_agent");
      expect(await rowOf(row.id)).toMatchObject({ developedAt: null, proposals: [{ status: "waiting" }] });
      expect(await listedResearch()).toMatchObject({ isArchived: false });
    });

    it("keeps the work handed when the research's session cannot be archived, its stop failing", async () => {
      // Arrange
      const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
      await withDevAgent();
      researcher({ id: "run-a", phase: "working" }, null);
      ctx.seed.status(buildStatusFile({ sessionId: RESEARCHER, kind: "bg", entrypoint: "cli", jobId: "job-research" }));
      ctx.answerStop(() => Promise.reject(new Error("daemon down")));
      const row = await answered();

      // Act
      const res = await develop(row.id);

      // Assert
      expect(res.status).toBe(200);
      expect(questionSchema.parse(res.body).developedAt).not.toBeNull();
      expect(await works()).toHaveLength(1);
      expect(ctx.stops).toEqual(["job-research"]);
      expect(await listedResearch()).toMatchObject({ isArchived: false });
      expect(logged).toHaveBeenCalledWith(expect.stringContaining("not archived"), expect.anything());
      logged.mockRestore();
    });

    it("hands a research with no session, archiving nothing", async () => {
      // Arrange
      await withDevAgent();
      researcher({ id: "run-a" }, null);
      const row = await answered({ agentSessionId: null });

      // Act
      const res = await develop(row.id);

      // Assert
      expect(res.status).toBe(200);
      const [work] = await works();
      expect(work?.request).toContain(": Develop what this research found.");
      expect(work?.request).not.toContain("null");
      expect(await listedResearch()).toMatchObject({ isArchived: false });
    });

    it("titles a quick question's work as the page does, its label then its file", async () => {
      // Arrange
      await withDevAgent();
      const row = await answered({ preset: "explain", text: null, path: BLUEPRINT, targetKind: "blueprint" });

      // Act
      await develop(row.id).expect(200);

      // Assert
      const [work] = await works();
      expect(work?.request.startsWith(`Explique-moi vite · ${BLUEPRINT}: `)).toBe(true);
      expect(work?.request).toContain(`About: ${BLUEPRINT}`);
    });

    // The research's transcript: Selo Ops' prompt, its answer, then `later` turns, a person's text or Claude's.
    const conversation = (later: { role: "person" | "claude"; text: string }[]) => {
      const lines = [
        { type: "assistant", timestamp: "2026-01-01T00:01:00.000Z", message: { id: "msg_answer", role: "assistant", content: [{ type: "text", text: answerText({ questionId: "q", answer: "Indexer.", proposals: [] }) }] } },
        ...later.map((turn, i) =>
          turn.role === "person"
            ? { type: "user", timestamp: "2026-01-01T00:02:00.000Z", message: { role: "user", content: turn.text } }
            : { type: "assistant", timestamp: "2026-01-01T00:02:00.000Z", message: { id: `msg_${String(i)}`, role: "assistant", content: [{ type: "text", text: turn.text }] } },
        ),
      ];
      const transcriptPath = ctx.seed.transcript("researcher", RESEARCHER, [{ type: "user", timestamp: "2026-01-01T00:00:30.000Z", message: { role: "user", content: "Selo Ops: question" } }, ...lines]);
      ctx.seed.session(buildSessionFile({ sessionId: RESEARCHER, root, transcriptPath, current: buildRun({ id: "run-b", phase: "turn-ended" }) }));
    };

    it("carries the person's later messages in the research and its latest answer, after the first answer", async () => {
      // Arrange
      await withDevAgent();
      conversation([
        { role: "person", text: "Et si on prend en compte ce qui est fait sur #284 ?" },
        { role: "claude", text: "Première relecture." },
        { role: "claude", text: "Recommandation révisée : réutiliser le lecteur de #284." },
      ]);
      const row = await answered();

      // Act
      await develop(row.id).expect(200);

      // Assert
      const [work] = await works();
      const request = work?.request ?? "";
      expect(request).toContain("Et si on prend en compte ce qui est fait sur #284 ?");
      expect(request).toContain("Recommandation révisée : réutiliser le lecteur de #284.");
      expect(request).not.toContain("Première relecture.");
      expect(request.indexOf("Et si on prend")).toBeGreaterThan(request.indexOf("Indexer la table par date."));
    });

    it("adds no follow-up when the person wrote nothing after the answer", async () => {
      // Arrange
      await withDevAgent();
      conversation([]);
      const row = await answered();

      // Act
      await develop(row.id).expect(200);

      // Assert
      const [work] = await works();
      expect(work?.request).not.toContain("Follow-ups");
    });

    it("bounds the follow-ups: the newest messages kept, each cut", async () => {
      // Arrange
      await withDevAgent();
      const older = Array.from({ length: 6 }, (_, i) => ({ role: "person" as const, text: `Relance ${String(i)}` }));
      conversation([...older, { role: "person", text: "x".repeat(5_000) }, { role: "claude", text: "y".repeat(10_000) }]);
      const row = await answered();

      // Act
      await develop(row.id).expect(200);

      // Assert
      const [work] = await works();
      const request = work?.request ?? "";
      expect(request).not.toContain("Relance 0");
      expect(request).toContain("Relance 5");
      expect(request).not.toContain("x".repeat(1_000));
      expect(request).not.toContain("y".repeat(4_000));
      expect(request).toContain("y".repeat(1_000));
      expect(request.length).toBeLessThan(10_000);
    });

    it("hands the research when its transcript cannot be read, with no follow-up", async () => {
      // Arrange
      await withDevAgent();
      const row = await answered();

      // Act
      const res = await develop(row.id);

      // Assert
      expect(res.status).toBe(200);
      expect((await works())[0]?.request).not.toContain("Follow-ups");
    });

    it("lists a research session's newest question once answered, sent or not, for « Lancer un dev »", async () => {
      // Arrange
      await withDevAgent();
      researcher({ id: "run-a" }, null);
      const row = await answered({ askedAt: new Date("2026-01-01T00:00:00.000Z") });

      // Act
      const before = (await listedResearch())?.researchQuestion;
      await develop(row.id).expect(200);
      const after = (await listedResearch())?.researchQuestion;

      // Assert
      expect(before).toEqual({ id: row.id, developedAt: null });
      expect(after).toEqual({ id: row.id, developedAt: "2026-01-01T00:00:00.000Z" });
    });

    it("lists the research's newest answered question, a later failed or running one not hiding it", async () => {
      // Arrange
      researcher({ id: "run-a" }, null);
      const row = await answered({ askedAt: new Date("2026-01-01T00:00:00.000Z") });
      await answered({ id: randomUUID(), state: "failed", answer: null, answeredAt: null, askedAt: new Date("2026-01-01T00:05:00.000Z") });
      await answered({ id: randomUUID(), state: "running", answer: null, answeredAt: null, askedAt: new Date("2026-01-01T00:10:00.000Z") });

      // Act
      const listed = await listedResearch();

      // Assert
      expect(listed?.researchQuestion).toEqual({ id: row.id, developedAt: null });
    });

    it("lists none while no question of the research is answered", async () => {
      // Arrange
      researcher({ id: "run-a" }, null);
      await answered({ state: "running", answer: null, answeredAt: null });

      // Act
      const listed = await listedResearch();

      // Assert
      expect(listed?.isResearch).toBe(true);
      expect(listed?.researchQuestion).toBeNull();
    });

    it("lists none on a bug research, answered as it is", async () => {
      // Arrange
      researcher({ id: "run-a" }, null);
      await answered({ targetKind: "session", path: randomUUID(), isResearch: true });

      // Act
      const listed = await listedResearch();

      // Assert
      expect(listed?.researchQuestion).toBeNull();
    });

    it("carries no follow-up for an older question of a deepened research, the later turns being its newer question's", async () => {
      // Arrange
      await withDevAgent();
      conversation([{ role: "person", text: "Et pour le ticket #12 ?" }, { role: "claude", text: "Réponse au ticket." }]);
      const older = await answered({ askedAt: new Date("2026-01-01T00:00:00.000Z") });
      await answered({ id: randomUUID(), text: "Approfondis", askedAt: new Date("2026-01-01T00:05:00.000Z") });

      // Act
      await develop(older.id).expect(200);

      // Assert
      const [work] = await works();
      expect(work?.request).not.toContain("Et pour le ticket #12 ?");
      expect(work?.request).not.toContain("Follow-ups");
    });

    it("cuts a long answer when follow-ups come with it, so that the latest answer stays in the work", async () => {
      // Arrange
      await withDevAgent();
      conversation([{ role: "person", text: "Et si on prend en compte #284 ?" }, { role: "claude", text: "Recommandation révisée." }]);
      const row = await answered({ answer: "a".repeat(9_000) });

      // Act
      await develop(row.id).expect(200);

      // Assert
      const request = (await works())[0]?.request ?? "";
      expect(request).not.toContain("a".repeat(3_000));
      expect(request).toContain("a".repeat(2_000));
      expect(request).toContain("Recommandation révisée.");
    });

    it("keeps a long answer whole when no follow-up comes with it", async () => {
      // Arrange
      await withDevAgent();
      conversation([]);
      const row = await answered({ answer: "a".repeat(5_000) });

      // Act
      await develop(row.id).expect(200);

      // Assert
      expect((await works())[0]?.request).toContain("a".repeat(5_000));
    });

    it("returns 404 for an unknown question", async () => {
      // Act
      const res = await develop("nope");

      // Assert
      expect(res.status).toBe(404);
    });
  });

  describe("« À valider »", () => {
    it("counts the proposals waiting on the research session and on « Recherche », and pushes « Proposition à valider » once", async () => {
      // Arrange
      await request(ctx.app).put("/v1/notify").send({ states: ["to-validate"], flagged: [], notify: [] }).expect(200);
      await request(ctx.app).post("/v1/push/devices").send({ endpoint: "https://push.example.com/1", keys: { p256dh: "k", auth: "a" } }).expect((r) => expect(r.status).toBeLessThan(300));
      const first = questionSchema.parse((await ask({ text: "Bonjour" })).body);
      researcher({ id: "run-a", phase: "working" }, null);
      const watch = ctx.watch();
      await watch.tick();
      researcher({ id: "run-b" }, answerText({ questionId: first.id, answer: "x", proposals: [{ kind: "idea", title: "Idée", text: "Une idée." }] }));

      // Act
      await watch.tick();
      await watch.tick();

      // Assert
      const listed = sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body);
      expect(listed.sessions.find((s) => s.id === RESEARCHER)).toMatchObject({ isResearch: true, isRecette: false, pendingProposals: 1 });
      expect(listed.agents.find((a) => a.targetId === id && a.kind === "researcher")).toMatchObject({ sessionId: null, pendingProposals: 1 });
      const pushed = ctx.pushes.filter((p) => JSON.stringify(p.payload).includes("Proposition à valider"));
      expect(pushed).toHaveLength(1);
    });
  });

  // sessions-live FR-153, `session` BR-61, `researcher` BR-05: « J'ai lu » on a research's proposals waiting.
  describe("POST /v1/sessions/{id}/attention/read on proposals", () => {
    const waiting = (): Proposal => ({ kind: "idea", title: "Idée", text: "Une idée.", status: "waiting", settledAt: null, bugId: null });
    const withProposals = async (count: number) => {
      const row = buildQuestion({ projectId: id, agentSessionId: RESEARCHER, proposals: Array.from({ length: count }, waiting) });
      await createQuestionRepository(ctx.db).insert(row);
      return row;
    };
    const readAttention = (sessionId = RESEARCHER, runId = "run-a") => request(ctx.app).post(`/v1/sessions/${sessionId}/attention/read`).send({ runId, stamps: [] });
    const listed = async () => sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body).sessions.find((s) => s.id === RESEARCHER);

    it("marks a research's proposals read, kept across reads, each still settled as before, nothing sent", async () => {
      // Arrange
      researcher({ id: "run-a" }, null);
      const row = await withProposals(2);
      expect(await listed()).toMatchObject({ pendingProposals: 2, attention: { kind: "proposals", isRead: false } });

      // Act
      const res = await readAttention();

      // Assert
      expect(res.status).toBe(204);
      for (const pass of [1, 2]) expect(await listed(), `read ${String(pass)}`).toMatchObject({ state: "turn-ended", pendingProposals: 2, attention: { kind: "proposals", isRead: true } });
      await settle(row.id, 0, false).expect(200);
      expect(await listed()).toMatchObject({ pendingProposals: 1, attention: { kind: "proposals", isRead: true } });
      expect(ctx.launches).toHaveLength(0);
    });

    it("is unread again once a later turn brings a new proposal", async () => {
      // Arrange
      researcher({ id: "run-a" }, null);
      await withProposals(1);
      await readAttention().expect(204);

      // Act
      await withProposals(1);

      // Assert
      expect(await listed()).toMatchObject({ pendingProposals: 2, attention: { kind: "proposals", isRead: false } });
    });

    it("asks nothing once every proposal is settled", async () => {
      // Arrange
      researcher({ id: "run-a" }, null);
      const row = await withProposals(1);

      // Act
      await settle(row.id, 0, false).expect(200);

      // Assert
      expect(await listed()).toMatchObject({ pendingProposals: 0, attention: null });
      const res = await readAttention();
      expect(res.status).toBe(409);
      expect((res.body as ProblemDetails).code).toBe("no_attention");
    });
  });

  describe("GET /v1/projects/{id}/questions", () => {
    it("lists one target's questions newest first, and every question of the project with kind=all", async () => {
      // Arrange
      const repo = createQuestionRepository(ctx.db);
      await repo.insert(buildQuestion({ projectId: id, targetKind: "blueprint", path: BLUEPRINT, text: "Première", askedAt: new Date("2026-01-01T00:00:00.000Z") }));
      await repo.insert(buildQuestion({ projectId: id, targetKind: "blueprint", path: BLUEPRINT, text: "Seconde", askedAt: new Date("2026-01-01T00:05:00.000Z") }));
      await repo.insert(buildQuestion({ projectId: id, targetKind: "sheet", path: SHEET, text: "Sur la page", askedAt: new Date("2026-01-01T00:06:00.000Z") }));
      await repo.insert(buildQuestion({ projectId: id, text: "Sur le projet", askedAt: new Date("2026-01-01T00:07:00.000Z") }));
      await repo.insert(buildQuestion({ projectId: id, targetKind: "specs", text: "Sur les specs", askedAt: new Date("2026-01-01T00:08:00.000Z") }));

      // Act / Assert
      expect((await list({ path: BLUEPRINT })).map((q) => q.text)).toEqual(["Seconde", "Première"]);
      expect((await list()).map((q) => q.text)).toEqual(["Sur le projet"]);
      expect((await list({ kind: "specs" })).map((q) => q.text)).toEqual(["Sur les specs"]);
      expect((await list({ kind: "all" })).map((q) => q.text)).toEqual(["Sur les specs", "Sur le projet", "Sur la page", "Seconde", "Première"]);
    });
  });

  describe("DELETE /v1/questions/{id}", () => {
    it("deletes a question", async () => {
      // Arrange
      await ask({ text: "Première" }).expect(202);
      const second = questionSchema.parse((await ask({ text: "Seconde" })).body);

      // Act
      const res = await request(ctx.app).delete(`/v1/questions/${second.id}`);

      // Assert
      expect(res.status).toBe(204);
      expect((await rowsOf()).map((r) => r.text)).toEqual(["Première"]);
    });

    it("deletes a running question, its answer left unread", async () => {
      // Arrange
      const first = questionSchema.parse((await ask({ text: "Bonjour" })).body);
      await request(ctx.app).delete(`/v1/questions/${first.id}`).expect(204);
      researcher({ id: "run-a" }, answerText({ questionId: first.id, answer: "x", proposals: [] }));

      // Act
      await tick();

      // Assert
      expect(await rowsOf()).toHaveLength(0);
    });

    it("returns 404 for an unknown question", async () => {
      // Act
      const res = await request(ctx.app).delete("/v1/questions/nope");

      // Assert
      expect(res.status).toBe(404);
    });
  });

  describe("start-up", () => {
    it("marks an old headless run left running « Interrompue », never a question the researcher answers", async () => {
      // Arrange
      const repo = createQuestionRepository(ctx.db);
      const old = buildQuestion({ projectId: id, state: "running", runSessionId: randomUUID(), agentSessionId: null });
      await repo.insert(old);
      const first = questionSchema.parse((await ask({ text: "Bonjour" })).body);

      // Act
      await repo.interruptRunning(ctx.clock.now());

      // Assert
      expect(await rowOf(old.id)).toMatchObject({ state: "failed", error: "interrupted" });
      expect((await rowOf(first.id))?.state).toBe("running");
    });
  });

  describe("migration", () => {
    it("deletes the questions asked with the « Résume » preset, and keeps the others", async () => {
      // Arrange
      const repo = createQuestionRepository(ctx.db);
      await repo.insert(buildQuestion({ projectId: id, preset: "summary", text: null }));
      await repo.insert(buildQuestion({ projectId: id, preset: "explain", text: null }));
      await repo.insert(buildQuestion({ projectId: id, preset: null, text: "Libre" }));
      const dir = fileURLToPath(new URL("../../drizzle/", import.meta.url));
      const file = readdirSync(dir).find((f) => f.endsWith(".sql") && readFileSync(join(dir, f), "utf8").includes('DELETE FROM "questions"'));

      // Act
      await ctx.db.execute(sql.raw(readFileSync(join(dir, file ?? "missing.sql"), "utf8")));

      // Assert
      expect((await rowsOf()).map((r) => r.preset ?? r.text).sort()).toEqual(["Libre", "explain"]);
    });
  });

  describe("sessions", () => {
    it("never lists an old headless run as a session outside selo", async () => {
      // Arrange
      const old = buildQuestion({ projectId: id, runSessionId: randomUUID() });
      await createQuestionRepository(ctx.db).insert(old);
      ctx.seed.running(buildRunningStatusFile({ sessionId: old.runSessionId ?? "", cwd: root, entrypoint: "sdk-cli" }));
      ctx.seed.running(buildRunningStatusFile({ cwd: root }));

      // Act
      const res = await request(ctx.app).get("/v1/sessions");

      // Assert
      const sessions = sessionsListSchema.parse(res.body).sessions;
      expect(sessions).toHaveLength(1);
      expect(sessions.map((s) => s.id)).not.toContain(old.runSessionId);
    });
  });
});
