import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { BackgroundJob } from "../../src/features/launches/launches.launcher.js";
import { questionSchema } from "../../src/features/questions/questions.schema.js";
import { questions } from "../../src/features/questions/questions.table.js";
import { TICKET_RETRY_MS, TURN_TIMEOUT_MS } from "../../src/features/questions/questions.service.js";
import type { ExportRun } from "../../src/features/sessions/sessions.export.js";
import { sessionNames } from "../../src/features/sessions/sessions.table.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import { ticketsResponseSchema } from "../../src/features/tickets/tickets.schema.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildProjectFile, buildRun, buildRunningStatusFile, buildSessionFile, rootKeyOf } from "../factories.js";
import { API_URL, BUG_MONITOR_ROOT, createTestContext } from "../setup.js";

// `researcher` BR-07, BR-08, `ticket` BR-12, BR-06: a bug reported from a session, qualified by a bug research of its
// own (a fake launcher here, never `claude`), that creates one « Bug · Accepté » ticket.

const slash = (path: string) => path.replace(/\\/g, "/");
const REPORTED = "4d1c7e2a-8b3f-4a95-9e60-1f2a3b4c5d6e";
const RESEARCH = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
const READ_ONLY = ["Edit", "Write", "NotebookEdit"];
const reply = (json: unknown) => `Voici le bug.\n\n\`\`\`bug-report\n${JSON.stringify(json)}\n\`\`\`\n\n---\n## ✅ JOB DONE`;
const FICHE = {
  title: "Le total ignore les remises",
  steps: "1. Ouvrir une facture remisée.\n2. Lire le total.",
  expected: "Le total déduit la remise.",
  observed: "Le total reste brut.",
  where: "Page facture · `invoice.service.ts`",
  evidence: "La session 4d1c… montre `total = 120` pour une remise de 20.",
};

describe("POST /v1/sessions/{id}/bug-report", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let root: string;
  let id: string;
  let selo: string;
  let seloId: string;

  beforeAll(async () => {
    ctx = await createTestContext({ replyStopPoll: { intervalMs: 5, attempts: 5 } });
  });

  beforeEach(async () => {
    await ctx.reset();
    root = slash(ctx.code.repo("ledger-api"));
    id = rootKeyOf(root);
    ctx.seed.project(buildProjectFile({ root, manifest: { name: "ledger-api" } }));
    selo = slash(ctx.code.repo(BUG_MONITOR_ROOT));
    seloId = rootKeyOf(selo);
    ctx.seed.project(buildProjectFile({ root: selo, manifest: { name: "selo-ops" } }));
    ctx.seed.session(buildSessionFile({ sessionId: REPORTED, root, current: buildRun({ phase: "job-done", request: "Ajoute les remises", recap: { text: "Remises ajoutées." } }) }));
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
    ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-7777", sessionId: RESEARCH }));
  });

  const report = (body: object, session = REPORTED) => request(ctx.app).post(`/v1/sessions/${session}/bug-report`).send(body);
  const rowOf = async (questionId: string) => (await ctx.db.select().from(questions).where(eq(questions.id, questionId)))[0];
  const tickets = async () => ticketsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${seloId}/tickets`).expect(200)).body).tickets;
  // The research's session in the export, its turn in `run`, its last message of Claude `text`.
  const researchWith = (run: Partial<ExportRun>, text: string | null) => {
    const lines = text === null ? [] : [{ type: "assistant", timestamp: "2026-01-01T00:01:00.000Z", message: { id: "msg_bug", role: "assistant", content: [{ type: "text", text }] } }];
    const transcriptPath = ctx.seed.transcript("bug-research", RESEARCH, [{ type: "user", timestamp: "2026-01-01T00:00:30.000Z", message: { role: "user", content: "bug" } }, ...lines]);
    ctx.seed.session(buildSessionFile({ sessionId: RESEARCH, root: selo, transcriptPath, current: buildRun({ phase: "turn-ended", ...run }) }));
  };
  const reported = async (text = "Le total est faux") => questionSchema.parse((await report({ text }).expect(201)).body);

  it("starts a bug research in Selo Ops' base checkout: read-only, auto mode, on « Modèle du researcher », its instructions, the text and the session's facts", async () => {
    // Arrange
    await request(ctx.app).put(`/v1/projects/${seloId}/agents/researcher`).send({ model: "haiku" }).expect(204);

    // Act
    const res = await report({ text: "  Le total est faux  " });

    // Assert
    expect(res.status).toBe(201);
    const question = questionSchema.parse(res.body);
    expect(question).toMatchObject({ projectId: seloId, state: "running", targetKind: "session", path: REPORTED, text: "Le total est faux", agentSessionId: RESEARCH });
    expect(ctx.launches).toHaveLength(1);
    const [started] = ctx.launches;
    expect(started).toMatchObject({ cwd: selo, isAutoMode: true, model: "haiku", disallowedTools: READ_ONLY });
    const command = started?.command ?? "";
    expect(command.startsWith("Selo Ops' bug research instructions")).toBe(true);
    expect(command).toContain(`${API_URL}/v1/sessions/{id}/conversation`);
    expect(command).toContain("```bug-report");
    expect(command).toContain(`bug report ${question.id}`);
    expect(command).toContain("Le total est faux");
    expect(command).toContain(`Session ${REPORTED}`);
    expect(command).toContain("Ajoute les remises");
    expect(command).toContain(`Project: ledger-api (${root})`);
    expect(command).toContain(`Folder: ${root}`);
    expect(command).toContain("Remises ajoutées.");
    expect(await rowOf(question.id)).toMatchObject({ isResearch: true });
  });

  it("names the session by its name when it has one", async () => {
    // Arrange
    await request(ctx.app).put(`/v1/sessions/${REPORTED}/name`).send({ text: "Remises" }).expect(204);

    // Act
    await reported();

    // Assert
    expect(ctx.launches[0]?.command).toContain("« Remises »");
    expect(await ctx.db.select().from(sessionNames).where(eq(sessionNames.sessionId, RESEARCH))).toMatchObject([{ name: "Retour de bug · Remises" }]);
  });

  it("names its session « Retour de bug · {reported session's title} », and its Remote Control name after it (researcher BR-10)", async () => {
    // Act
    await reported();

    // Assert
    expect(await ctx.db.select().from(sessionNames)).toEqual([{ sessionId: RESEARCH, name: "Retour de bug · Ajoute les remises", updatedAt: ctx.clock.now() }]);
    expect(ctx.launches[0]?.name).toContain("· Retour de bug · Ajoute");
  });

  it("never lists a bug research among the project's questions", async () => {
    // Arrange
    await reported();

    // Act
    const listed = (await request(ctx.app).get(`/v1/projects/${id}/questions?kind=all`).expect(200)).body as { questions: unknown[] };

    // Assert
    expect(listed.questions).toEqual([]);
  });

  it("refuses with 409 while « Lancer les sessions en CLI » is off, starting nothing", async () => {
    // Arrange
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: false } }).expect(200);

    // Act
    const res = await report({ text: "Bonjour" });

    // Assert
    expect([res.status, (res.body as ProblemDetails).code]).toEqual([409, "cli_launch_off"]);
    expect(ctx.launches).toEqual([]);
    expect(await ctx.db.select().from(questions)).toEqual([]);
  });

  it("refuses with 422 a session no project holds", async () => {
    // Arrange
    const elsewhere = "7e6d5c4b-3a29-4180-9f7e-6d5c4b3a2918";
    ctx.seed.session(buildSessionFile({ sessionId: elsewhere, root: slash(ctx.code.folder("loose")), current: buildRun({ phase: "job-done" }) }));

    // Act
    const res = await report({ text: "Bonjour" }, elsewhere);

    // Assert
    expect([res.status, (res.body as ProblemDetails).code]).toEqual([422, "session_outside_project"]);
    expect(ctx.launches).toEqual([]);
  });

  it("refuses with 422 while the export lists no project for Selo Ops' own checkout, starting nothing", async () => {
    // Arrange: the export holds the reported session's project alone
    await ctx.reset();
    ctx.seed.project(buildProjectFile({ root, manifest: { name: "ledger-api" } }));
    ctx.seed.session(buildSessionFile({ sessionId: REPORTED, root, current: buildRun({ phase: "job-done" }) }));
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);

    // Act
    const res = await report({ text: "Bonjour" });

    // Assert
    expect([res.status, (res.body as ProblemDetails).code]).toEqual([422, "selo_ops_unknown"]);
    expect(ctx.launches).toEqual([]);
    expect(await ctx.db.select().from(questions)).toEqual([]);
  });

  it("still creates the ticket, naming no project, when the reported session's project is gone as the research ends", async () => {
    // Arrange: the reported session read in a folder no project holds by the time the research replies
    const question = await reported();
    researchWith({ id: "run-b" }, reply({ reportId: question.id, ...FICHE }));
    ctx.seed.session(buildSessionFile({ sessionId: REPORTED, root: slash(ctx.code.folder("loose")), current: buildRun({ phase: "job-done" }) }));

    // Act
    await ctx.watch().tick();

    // Assert
    expect(await tickets()).toMatchObject([{ title: FICHE.title, reportedSessionId: REPORTED, reportedProject: null }]);
  });

  it("creates the ticket in Selo Ops' own board, never in the reported session's project, naming that project", async () => {
    // Arrange
    const question = await reported();
    researchWith({ id: "run-b" }, reply({ reportId: question.id, ...FICHE }));

    // Act
    await ctx.watch().tick();

    // Assert
    const ledger = ticketsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/tickets`).expect(200)).body).tickets;
    expect(ledger).toEqual([]);
    expect(await tickets()).toMatchObject([{ type: "bug", status: "accepted", reportedSessionId: REPORTED, reportedProject: "ledger-api" }]);
  });

  it("refuses with 422 a session of the bug monitor", async () => {
    // Arrange
    await ctx.db.insert(appSettings).values({ key: "bugMonitorState", value: { sessionId: REPORTED, events: [] } });

    // Act
    const res = await report({ text: "Bonjour" });

    // Assert
    expect([res.status, (res.body as ProblemDetails).code]).toEqual([422, "is_bug_monitor"]);
    expect(ctx.launches).toEqual([]);
  });

  it("no longer serves the bug monitor's analysis nor its bug notes", async () => {
    // Act, Assert
    await request(ctx.app).post(`/v1/sessions/${REPORTED}/bug-analysis`).send({}).expect(404);
    await request(ctx.app).post("/v1/bugs/notes").send({ text: "x" }).expect(404);
    expect(ctx.launches).toEqual([]);
  });

  it("returns 404 for an unknown session", async () => {
    // Act, Assert
    await report({ text: "Bonjour" }, "11111111-2222-4333-8444-555555555555").expect(404);
  });

  it.each([
    ["an empty text", { text: "   " }],
    ["a text of 2001 characters", { text: "a".repeat(2001) }],
  ])("refuses %s with 400", async (_name, body) => {
    // Act, Assert
    await report(body).expect(400);
    expect(ctx.launches).toEqual([]);
  });

  it("refuses with 502 and keeps nothing when Claude Code names no session, so that the person sends it again", async () => {
    // Arrange
    ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: null, sessionId: null }));

    // Act
    const res = await report({ text: "Bonjour" });

    // Assert
    expect([res.status, (res.body as ProblemDetails).code]).toEqual([502, "agent_unnamed"]);
    expect(await ctx.db.select().from(questions)).toEqual([]);
    expect(await tickets()).toEqual([]);
  });

  it("creates one « Bug · Accepté » ticket from the research's reply, with its fiche and links, once however often it is read", async () => {
    // Arrange
    const question = await reported("Le total est faux");
    researchWith({ id: "run-b" }, reply({ reportId: question.id, ...FICHE }));

    // Act
    await ctx.watch().tick();
    await ctx.watch().tick();
    const board = await tickets();

    // Assert
    expect(board).toHaveLength(1);
    expect(board[0]).toMatchObject({
      id: 1,
      type: "bug",
      status: "accepted",
      title: FICHE.title,
      fields: { steps: FICHE.steps, expected: FICHE.expected, observed: FICHE.observed, where: FICHE.where, evidence: FICHE.evidence },
      rawText: "Le total est faux",
      source: { kind: "report", key: question.id },
      reportedSessionId: REPORTED,
      reportedProject: "ledger-api",
      researchSessionId: RESEARCH,
      handedAt: null,
    });
    expect(board[0]?.history.map((e) => e.kind)).toEqual(["created", "research"]);
    expect(await rowOf(question.id)).toMatchObject({ state: "answered", answer: FICHE.title });
    expect(ctx.resumes).toEqual([]);
  });

  it("waits for the research's first turn while its process is idle before its prompt, then creates the ticket from its reply", async () => {
    // Arrange: Claude Code lists the new background process, idle, before the export holds any run of it
    const question = await reported();
    ctx.seed.running(buildRunningStatusFile({ sessionId: RESEARCH, kind: "bg", jobId: "bg-7777", status: "idle", cwd: selo }));

    // Act
    await ctx.watch().tick();
    const before = await tickets();
    researchWith({ id: "run-b" }, reply({ reportId: question.id, ...FICHE }));
    await ctx.watch().tick();

    // Assert
    expect(before).toEqual([]);
    expect((await tickets())[0]).toMatchObject({ title: FICHE.title, history: [{ kind: "created" }, { kind: "research" }] });
    expect(await rowOf(question.id)).toMatchObject({ state: "answered", answer: FICHE.title });
  });

  it("flattens and bounds the fiche the research gives, so that the ticket stays readable", async () => {
    // Arrange
    const question = await reported();
    researchWith({ id: "run-b" }, reply({ reportId: question.id, ...FICHE, title: `Ligne une\nligne deux ${"x".repeat(300)}`, where: "w".repeat(300), evidence: "e".repeat(9000) }));

    // Act
    await ctx.watch().tick();
    const [ticket] = await tickets();

    // Assert
    expect(ticket?.title.startsWith("Ligne une ligne deux")).toBe(true);
    expect(ticket?.title.length).toBeLessThanOrEqual(200);
    expect(ticket?.fields.where).toHaveLength(200);
    expect(ticket?.fields.evidence).toHaveLength(8000);
  });

  it.each([
    ["a reply without its block", "J'ai regardé, rien de net.", "malformed"],
    ["a block with a key missing", null, "malformed"],
    ["a block naming another report", "other", "malformed"],
  ])("still creates the ticket from the person's text on %s, the failure in its history", async (_name, kind, error) => {
    // Arrange
    const text = `Le total est faux ${"mot ".repeat(60)}fin`;
    const question = await reported(text);
    const answer = kind === null ? reply({ reportId: question.id, title: "Sans fiche" }) : kind === "other" ? reply({ ...FICHE, reportId: "nope" }) : kind;
    researchWith({ id: "run-b" }, answer);

    // Act
    await ctx.watch().tick();
    const [ticket] = await tickets();

    // Assert
    expect(ticket).toMatchObject({ type: "bug", status: "accepted", rawText: text, fields: { observed: text }, reportedSessionId: REPORTED, researchSessionId: RESEARCH });
    expect(ticket?.title.length).toBeLessThan(200);
    expect(ticket?.title.endsWith("mot")).toBe(true);
    expect(ticket?.history.at(-1)).toMatchObject({ kind: "research_failed", to: error });
    expect(await rowOf(question.id)).toMatchObject({ state: "failed", error });
  });

  it("creates the ticket from the text when the research stops in error", async () => {
    // Arrange
    const question = await reported();
    researchWith({ id: "run-b", phase: "stopped", error: "API Error: 500" }, null);

    // Act
    await ctx.watch().tick();

    // Assert
    expect((await tickets())[0]).toMatchObject({ title: "Le total est faux", history: [{ kind: "created" }, { kind: "research" }, { kind: "research_failed", to: "agent-stopped" }] });
    expect(await rowOf(question.id)).toMatchObject({ state: "failed", error: "agent-stopped" });
  });

  it("stops the research unanswered 15 minutes into its turn and creates the ticket from the text", async () => {
    // Arrange
    const question = await reported();
    researchWith({ id: "run-b", phase: "working" }, null);
    ctx.seed.running(buildRunningStatusFile({ sessionId: RESEARCH, kind: "bg", cwd: selo }));
    ctx.clock.set(new Date(ctx.clock.now().getTime() + TURN_TIMEOUT_MS).toISOString());

    // Act
    await ctx.watch().tick();

    // Assert
    expect((await tickets())[0]?.history.at(-1)).toMatchObject({ kind: "research_failed", to: "timeout" });
    expect(await rowOf(question.id)).toMatchObject({ state: "failed", error: "timeout" });
  });

  it("keeps the research running while the tickets file cannot be read, then creates the ticket once it can", async () => {
    // Arrange
    const question = await reported();
    researchWith({ id: "run-b" }, reply({ reportId: question.id, ...FICHE }));
    mkdirSync(join(selo, ".planning"), { recursive: true });
    writeFileSync(join(selo, ".planning/tickets.json"), "{ not json");

    // Act
    await ctx.watch().tick();
    const whileBroken = (await rowOf(question.id))?.state;
    writeFileSync(join(selo, ".planning/tickets.json"), JSON.stringify({ next: 1, tickets: [] }));
    await ctx.watch().tick();

    // Assert
    expect(whileBroken).toBe("running");
    expect((await tickets()).map((t) => t.title)).toEqual([FICHE.title]);
  });

  it("settles the research without a ticket once the tickets file stays unreadable an hour past its turn's timeout", async () => {
    // Arrange
    const question = await reported();
    researchWith({ id: "run-b" }, reply({ reportId: question.id, ...FICHE }));
    mkdirSync(join(selo, ".planning"), { recursive: true });
    writeFileSync(join(selo, ".planning/tickets.json"), "{ not json");
    ctx.clock.set(new Date(ctx.clock.now().getTime() + TURN_TIMEOUT_MS + TICKET_RETRY_MS).toISOString());

    // Act
    await ctx.watch().tick();

    // Assert
    expect((await rowOf(question.id))?.state).not.toBe("running");
    expect(readFileSync(join(selo, ".planning/tickets.json"), "utf8")).toBe("{ not json");
  });

  describe("a later turn of the bug research (researcher BR-09, ticket BR-16)", () => {
    const update = (json: unknown) => `Ticket complété.\n\n\`\`\`ticket-update\n${JSON.stringify(json)}\n\`\`\``;
    const created = async () => {
      const question = await reported();
      researchWith({ id: "run-b" }, reply({ reportId: question.id, ...FICHE }));
      await ctx.watch().tick();
      return question;
    };
    const edits = (ticket: { history: { kind: string }[] } | undefined) => ticket?.history.filter((h) => h.kind === "edited");

    it("tells the bug research it may update a ticket on the person's request, through its block, never editing the tickets file", async () => {
      // Act
      await reported();

      // Assert
      const command = ctx.launches[0]?.command ?? "";
      expect(command).toContain("Only when the person asks you");
      expect(command).toContain("```ticket-update");
      expect(command).toContain("never edit .planning/tickets.json yourself");
    });

    it("updates the ticket it created from a `ticket-update` block, an « edited » entry by the research", async () => {
      // Arrange
      await created();
      researchWith({ id: "run-c" }, update({ ticket: 1, title: "Le total ignore les remises de ligne", fields: { evidence: "Deuxième constat." } }));

      // Act
      await ctx.watch().tick();
      await ctx.watch().tick();

      // Assert
      const [ticket] = await tickets();
      expect(ticket).toMatchObject({ title: "Le total ignore les remises de ligne", status: "accepted", fields: { steps: FICHE.steps, evidence: "Deuxième constat." } });
      expect(edits(ticket)).toEqual([{ at: expect.any(String) as string, kind: "edited", from: "research", to: RESEARCH }]);
    });

    it("reads a later `bug-report` of the same report as an update of its ticket: title and fiche replaced, once however often it is read", async () => {
      // Arrange
      const question = await created();
      const revised = { ...FICHE, title: "Le total ignore les remises de ligne", observed: "Le total reste brut, ligne par ligne.", where: "" };
      researchWith({ id: "run-c" }, `Je ne peux pas modifier un ticket existant.\n\n${reply({ reportId: question.id, ...revised })}`);

      // Act
      await ctx.watch().tick();
      await ctx.watch().tick();

      // Assert
      const board = await tickets();
      expect(board).toHaveLength(1);
      expect(board[0]?.title).toBe(revised.title);
      expect(board[0]?.fields).toEqual({ steps: FICHE.steps, expected: FICHE.expected, observed: revised.observed, evidence: FICHE.evidence });
      expect(edits(board[0])).toEqual([{ at: expect.any(String) as string, kind: "edited", from: "research", to: RESEARCH }]);
      expect(await rowOf(question.id)).toMatchObject({ state: "answered", answer: FICHE.title, sentFromRunId: "run-c" });
    });

    it("adds no « edited » entry for a later `bug-report` that changes nothing", async () => {
      // Arrange
      const question = await created();
      researchWith({ id: "run-c" }, reply({ reportId: question.id, ...FICHE }));

      // Act
      await ctx.watch().tick();

      // Assert
      expect((await tickets())[0]?.history.map((h) => h.kind)).toEqual(["created", "research"]);
    });

    it("leaves the ticket untouched for a later `bug-report` naming another report, and says so", async () => {
      // Arrange
      const question = await created();
      researchWith({ id: "run-c" }, reply({ ...FICHE, reportId: "other", title: "Ailleurs" }));

      // Act
      await ctx.watch().tick();

      // Assert
      expect((await tickets())[0]).toMatchObject({ title: FICHE.title, history: [{ kind: "created" }, { kind: "research" }] });
      expect((await rowOf(question.id))?.answer).toBe(`${FICHE.title}\n\nMise à jour de ticket illisible : aucun ticket modifié.`);
    });

    it("updates the ticket of a failed research too, created from the person's text", async () => {
      // Arrange
      const question = await reported("Le total est faux");
      researchWith({ id: "run-b" }, "Rien de net.");
      await ctx.watch().tick();
      researchWith({ id: "run-c" }, reply({ reportId: question.id, ...FICHE }));

      // Act
      await ctx.watch().tick();

      // Assert
      expect((await tickets())[0]).toMatchObject({ title: FICHE.title, fields: { steps: FICHE.steps, observed: FICHE.observed } });
    });

    it("keeps the ticket's title when a later `bug-report` gives none", async () => {
      // Arrange
      const question = await created();
      researchWith({ id: "run-c" }, reply({ reportId: question.id, ...FICHE, title: "  ", observed: "Brut." }));

      // Act
      await ctx.watch().tick();

      // Assert
      expect((await tickets())[0]).toMatchObject({ title: FICHE.title, fields: { observed: "Brut." } });
    });

    it("says the bug's ticket is not found when it was deleted, the tickets untouched", async () => {
      // Arrange
      const question = await created();
      await request(ctx.app).delete(`/v1/projects/${seloId}/tickets/1`).expect(204);
      researchWith({ id: "run-c" }, reply({ reportId: question.id, ...FICHE, title: "Revenu" }));

      // Act
      await ctx.watch().tick();

      // Assert
      expect(await tickets()).toEqual([]);
      expect((await rowOf(question.id))?.answer).toBe(`${FICHE.title}\n\nTicket du bug introuvable : aucun ticket modifié.`);
    });

    it("writes no second « edited » entry when the same turn is read again, its read not recorded", async () => {
      // Arrange
      const question = await created();
      researchWith({ id: "run-c" }, reply({ reportId: question.id, ...FICHE, observed: "Brut." }));
      await ctx.watch().tick();
      await ctx.db.update(questions).set({ sentFromRunId: "run-b" }).where(eq(questions.id, question.id));

      // Act
      await ctx.watch().tick();

      // Assert
      expect(edits((await tickets())[0])).toHaveLength(1);
    });

    it("never reads as an update the turn of a bug research settled before its turns were followed, a hand edit kept", async () => {
      // Arrange: its ticket made by run-b, no turn recorded as read, then the ticket edited by hand
      const question = await created();
      await ctx.db.update(questions).set({ sentFromRunId: null }).where(eq(questions.id, question.id));
      await request(ctx.app).patch(`/v1/projects/${seloId}/tickets/1`).send({ title: "Titre corrigé à la main" }).expect(200);

      // Act
      await ctx.watch().tick();
      await ctx.watch().tick();

      // Assert
      const [ticket] = await tickets();
      expect(ticket?.title).toBe("Titre corrigé à la main");
      expect(edits(ticket)?.map((h) => (h as { from?: unknown }).from ?? null)).toEqual([null]);
      expect(await rowOf(question.id)).toMatchObject({ sentFromRunId: "run-b", answer: FICHE.title });
    });

    it("never reads as an update the turn its timeout stopped, ending later", async () => {
      // Arrange
      const question = await reported();
      researchWith({ id: "run-b", phase: "working" }, null);
      ctx.seed.running(buildRunningStatusFile({ sessionId: RESEARCH, kind: "bg", cwd: selo }));
      ctx.clock.set(new Date(ctx.clock.now().getTime() + TURN_TIMEOUT_MS).toISOString());
      await ctx.watch().tick();
      researchWith({ id: "run-b", phase: "stopped" }, reply({ reportId: question.id, ...FICHE }));

      // Act
      await ctx.watch().tick();

      // Assert
      const [ticket] = await tickets();
      expect(ticket).toMatchObject({ title: "Le total est faux" });
      expect(edits(ticket)).toEqual([]);
      expect(await rowOf(question.id)).toMatchObject({ state: "failed", error: "timeout", answer: null, sentFromRunId: "run-b" });
    });
  });

  it("hands the reported bug to the dev agent naming the reported session, so that it reads it through Selo Ops", async () => {
    // Arrange
    const question = await reported();
    researchWith({ id: "run-b" }, reply({ reportId: question.id, ...FICHE }));
    await ctx.watch().tick();
    await ctx.db.insert(appSettings).values({ key: "devAgents", value: { [seloId]: { sessionId: "dev-agent", predecessors: [] } } });

    // Act
    await request(ctx.app).post(`/v1/projects/${seloId}/tickets/1/launch`).expect(200);

    // Assert
    const [row] = await ctx.db.select().from(appSettings).where(eq(appSettings.key, "orchestratorEvents"));
    const work = (row?.value as Record<string, { work: { request: string } }[]>)["dev-agent"]?.[0]?.work.request ?? "";
    expect(work).toContain(`session ${REPORTED} of the project ledger-api`);
    expect(work).toContain("through Selo Ops");
    expect(work).toContain("Reproduce it first");
    expect(JSON.parse(readFileSync(join(selo, ".planning/tickets.json"), "utf8"))).toMatchObject({ tickets: [{ status: "in_progress" }] });
  });
});
