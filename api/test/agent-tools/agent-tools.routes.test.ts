import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { agentToolsSchema, childrenSchema, handOffSchema, toolLandingsSchema, toolProjectsSchema, toolSessionsSchema, toolTicketsSchema } from "../../src/features/agent-tools/agent-tools.schema.js";
import type { BackgroundJob } from "../../src/features/launches/launches.launcher.js";
import { autoArchivedOf } from "../../src/features/agent-tools/agent-tools.service.js";
import { landingCommandOf, RESEARCH_ANSWER_FENCE } from "../../src/features/launches/launches.prompt.js";
import { sheetDiscussions } from "../../src/features/question-sheets/question-sheets.discussions.table.js";
import type { ExportRun, PendingFile, SessionFile } from "../../src/features/sessions/sessions.export.js";
import { createSessionLandingRepository, createSessionLinkRepository, createSessionParentRepository } from "../../src/features/sessions/sessions.repository.js";
import type { Conversation, Session } from "../../src/features/sessions/sessions.schema.js";
import { StopError } from "../../src/features/sessions/sessions.stopper.js";
import { sessionArchives, sessionOrchestrators, sessionParents } from "../../src/features/sessions/sessions.table.js";
import { createAppSettingsRepository } from "../../src/features/settings/settings.repository.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import { STALL_MS } from "../../src/features/tickets/tickets.service.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildBug, buildPendingFile, buildProjectFile, buildRun, buildRunUsage, buildSessionFile, rootKeyOf } from "../factories.js";
import { BUG_MONITOR_ROOT, createTestContext, LAUNCHED_SESSION_ID } from "../setup.js";

// `session` BR-76: the tools Selo Ops gives an orchestrator, a dev agent included, scoped to its own children (a fake
// launcher here, never `claude`).

const ORCHESTRATOR_ID = "1b7e4c2a-3d5f-4a69-8c0e-2f1a9b3c4d5e";
const OTHER_ORCHESTRATOR_ID = "2c8f5d3b-4e6a-4b7a-9d1f-3a2b0c4d5e6f";
const CHILD_ID = "5e1b9d70-2c4a-4f83-8d6e-a9f0c3b7e214";
const OTHER_CHILD_ID = "8e1d4c27-0b3a-4f65-a9d2-c7e0b5f81a46";
const FREE_ID = "aa27189d-4b1c-4e7a-9f3d-2c6e8b0d5a17";
const PREDECESSOR_ID = "3d9a6e4c-5f7b-4c8b-ae20-4b3c1d5e6f70";
const STAMP = "5e1c0d2a-7b3f-4c91-8a6e-999999999999";
const TOOLS = ["list_children", "list_projects", "launch_child", "reply_child", "answer_wait", "chain_after", "drop_held", "read_conversation", "hand_off", "ask_research"];
const TICKET_TOOLS = ["list_tickets", "create_ticket", "update_ticket", "delete_ticket", "research_ticket", "launch_ticket"];
const MERGE_TOOLS = ["list_landings", "land", "remove_landing", "archive_merged_sessions", "clean_worktrees"];
// The tools with no argument, a GET; any other a POST with its arguments as body.
const GETS = ["list_children", "list_projects", "list_landings"];
const slash = (path: string) => path.replace(/\\/g, "/");
const codeOf = (res: request.Response) => (res.body as ProblemDetails).code;
const runOf = (file: SessionFile) => file.current?.id ?? "";

describe("agent tools", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let root: string;
  let projectId: string;

  beforeAll(async () => {
    ctx = await createTestContext({ replyStopPoll: { intervalMs: 5, attempts: 5 } });
  });

  beforeEach(async () => {
    await ctx.reset();
    root = slash(ctx.code.repo("ledger-api"));
    projectId = rootKeyOf(root);
    ctx.seed.project(buildProjectFile({ root }));
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
    await ctx.db.insert(sessionOrchestrators).values([ORCHESTRATOR_ID, OTHER_ORCHESTRATOR_ID].map((sessionId) => ({ sessionId, request: "Prépare la version 2.4", launchedAt: ctx.clock.now() })));
  });

  const as = (caller: string | null) => ({
    get: (path: string) => {
      const call = request(ctx.app).get(path);
      return caller === null ? call : call.set("X-Selo-Session-Id", caller);
    },
    post: (path: string, body: object) => {
      const call = request(ctx.app).post(path);
      return (caller === null ? call : call.set("X-Selo-Session-Id", caller)).send(body);
    },
  });
  const catalogue = async (caller: string | null) => agentToolsSchema.parse((await as(caller).get("/v1/agent-tools").expect(200)).body).tools;
  const tool = (name: string, body: object, caller = ORCHESTRATOR_ID) => as(caller).post(`/v1/agent-tools/${name}`, body);
  // A session of the export in `phase`, the child of `parentId` when given.
  const session = async (sessionId: string, phase: ExportRun["phase"], parentId: string | null = null, waits: PendingFile[] = []) => {
    const file = buildSessionFile({ sessionId, root, current: buildRun({ phase, request: "Ajoute un tag" }) });
    ctx.seed.session(file);
    for (const wait of waits) ctx.seed.pending({ ...wait, sessionId });
    if (parentId !== null) await createSessionParentRepository(ctx.db).save({ sessionId, parentId, how: "named", linkedAt: ctx.clock.now() });
    return file;
  };
  const recordDevAgent = (sessionId: string, predecessors: string[]) => createAppSettingsRepository(ctx.db).write("devAgents", { [projectId]: { sessionId, predecessors } });

  describe("GET /v1/agent-tools", () => {
    it("serves a recorded orchestrator the whole catalogue, each tool with an object input schema and its own route", async () => {
      // Act
      const tools = await catalogue(ORCHESTRATOR_ID);

      // Assert
      expect(tools.map((t) => t.name)).toEqual(TOOLS);
      for (const t of tools) {
        expect(t.inputSchema).toMatchObject({ type: "object" });
        expect(t.path).toBe(`/v1/agent-tools/${t.name}`);
        expect(t.method).toBe(GETS.includes(t.name) ? "GET" : "POST");
        expect(t.description).not.toBe("");
      }
      expect(tools.find((t) => t.name === "launch_child")?.inputSchema).not.toHaveProperty("properties.parentSessionId");
    });

    it("marks the six tools every dev agent uses, loaded with its session, no other", async () => {
      // Arrange
      await recordDevAgent(ORCHESTRATOR_ID, []);

      // Act
      const tools = await catalogue(ORCHESTRATOR_ID);

      // Assert
      expect(tools.filter((t) => t.isAlwaysLoaded).map((t) => t.name)).toEqual(["list_children", "launch_child", "list_tickets", "create_ticket", "launch_ticket", "list_landings"]);
    });

    // The first prompts no longer give these tools' arguments: their description names each one.
    it.each(["chain_after", "drop_held", "read_conversation", "hand_off", "ask_research", "list_tickets", "create_ticket", "research_ticket", "land", "remove_landing", "clean_worktrees", "list_sessions"])("describes every argument of %s", async (name) => {
      // Arrange
      await recordDevAgent(ORCHESTRATOR_ID, []);

      // Act
      const found = (await catalogue(ORCHESTRATOR_ID)).find((t) => t.name === name);

      // Assert
      // chain_after's afterSessionId is the earlier name of childId, kept for the agents that learnt it: not to be taught.
      const keys = Object.keys(found?.inputSchema.properties ?? {}).filter((key) => key !== "afterSessionId");
      expect(keys).not.toEqual([]);
      for (const key of keys) expect(found?.description).toMatch(new RegExp(`\\b${key}\\b`));
    });

    it("serves a dev agent the catalogue and its children through the id of its session before a /clear, that one still recorded", async () => {
      // Arrange: the predecessor's own orchestrator record stays after the /clear.
      await ctx.db.insert(sessionOrchestrators).values({ sessionId: PREDECESSOR_ID, request: "Agent dev", launchedAt: ctx.clock.now() });
      await recordDevAgent(ORCHESTRATOR_ID, [PREDECESSOR_ID]);
      await session(CHILD_ID, "working", ORCHESTRATOR_ID);

      // Act
      const tools = await catalogue(PREDECESSOR_ID);
      const children = childrenSchema.parse((await as(PREDECESSOR_ID).get("/v1/agent-tools/list_children").expect(200)).body).children;
      const launched = await tool("launch_child", { projectId, folder: root, command: "Ajoute un tag", title: "Ajoute un tag", isAutoMode: true }, PREDECESSOR_ID);

      // Assert: a dev agent, so the ticket and merge tools too (`ticket` BR-22, `dev-agent` BR-17).
      expect(tools.map((t) => t.name)).toEqual([...TOOLS, ...TICKET_TOOLS, ...MERGE_TOOLS, "list_sessions"]);
      expect(children.map((c) => c.id)).toEqual([CHILD_ID]);
      expect(launched.status).toBe(201);
      expect(await ctx.db.select().from(sessionParents).where(eq(sessionParents.sessionId, LAUNCHED_SESSION_ID))).toEqual([expect.objectContaining({ parentId: ORCHESTRATOR_ID })]);
    });

    it("serves an empty catalogue to a child, a free session, an unknown session and a call with no session", async () => {
      // Arrange
      await session(CHILD_ID, "working", ORCHESTRATOR_ID);
      await session(FREE_ID, "working");

      // Act / Assert
      for (const caller of [CHILD_ID, FREE_ID, "4e0b7f5d-6a8c-4d9c-bf31-5c4d2e6f7081", null]) expect(await catalogue(caller)).toEqual([]);
    });

    it("waits for a launch in flight, so that an orchestrator asking as it starts gets its tools", async () => {
      // Arrange
      let finish: (job: BackgroundJob) => void = () => undefined;
      ctx.answerLaunch(() => new Promise<BackgroundJob>((resolve) => (finish = resolve)));
      const launching = request(ctx.app).post(`/v1/projects/${projectId}/sessions`).send({ folder: root, command: "Prépare la version 2.5", title: "Prépare la version 2.5", isAutoMode: true, isOrchestrator: true }).then((r) => r);
      await vi.waitFor(() => expect(ctx.launches).toHaveLength(1));

      // Act
      const asked = catalogue(LAUNCHED_SESSION_ID);
      setTimeout(() => finish({ id: "bg-1234", sessionId: LAUNCHED_SESSION_ID }), 20);

      // Assert
      expect(await asked).toHaveLength(TOOLS.length);
      expect((await launching).status).toBe(201);
    });
  });

  describe("caller", () => {
    const bodies = (): Record<string, object> => ({
      launch_child: { projectId, folder: root, command: "Ajoute un tag", title: "Ajoute un tag", isAutoMode: true },
      reply_child: { childId: CHILD_ID, runId: "run-1", prompt: "Oui" },
      answer_wait: { childId: CHILD_ID, stamp: STAMP, behavior: "allow" },
      chain_after: { childId: CHILD_ID, work: "Ajoute le filtre" },
      drop_held: { heldId: "0123456789abcdef" },
      read_conversation: { childId: FREE_ID },
      hand_off: { projectId, request: "Ajoute un export" },
      ask_research: { projectId, text: "Pourquoi ?" },
    });

    it.each(TOOLS)("refuses %s to a session that is no orchestrator", async (name) => {
      // Arrange
      await session(CHILD_ID, "turn-ended", ORCHESTRATOR_ID);

      // Act
      const res = GETS.includes(name) ? await as(CHILD_ID).get(`/v1/agent-tools/${name}`) : await tool(name, bodies()[name] ?? {}, CHILD_ID);

      // Assert
      expect([res.status, codeOf(res)]).toEqual([403, "not_orchestrator"]);
      expect(ctx.launches).toEqual([]);
      expect(ctx.resumes).toEqual([]);
    });

    it("refuses a call with no session, a list or an action", async () => {
      // Act
      const responses = [await as(null).get("/v1/agent-tools/list_projects"), await as(null).post("/v1/agent-tools/launch_child", bodies().launch_child ?? {})];

      // Assert
      for (const res of responses) expect([res.status, codeOf(res)]).toEqual([403, "not_orchestrator"]);
      expect(ctx.launches).toEqual([]);
    });
  });

  describe("list_children and list_projects", () => {
    it("lists the caller's own children only, each with its current run id", async () => {
      // Arrange
      const file = await session(CHILD_ID, "turn-ended", ORCHESTRATOR_ID);
      await session(OTHER_CHILD_ID, "working", OTHER_ORCHESTRATOR_ID);

      // Act
      const res = await as(ORCHESTRATOR_ID).get("/v1/agent-tools/list_children").expect(200);

      // Assert
      const { children, held } = childrenSchema.parse(res.body);
      expect(children).toEqual([expect.objectContaining({ id: CHILD_ID, state: "turn-ended", runId: runOf(file), isArchived: false, canReply: true, waits: [] })]);
      expect(held).toEqual([]);
      expect(Object.keys((res.body as { children: object[] }).children[0] ?? {}).sort()).toEqual(["canReply", "folder", "id", "isArchived", "name", "question", "recap", "request", "runId", "state", "waits"]);
    });

    // `session` BR-76: an archived child is done; most of what a dev agent read of its children was them.
    it("leaves the archived children out, counted, and gives them a page at a time on request, their request and recap cut short", async () => {
      // Arrange
      const archivedIds = Array.from({ length: 21 }, (_, i) => `5e1b9d70-2c4a-4f83-8d6e-0000000000${String(i).padStart(2, "0")}`);
      const archived = archivedIds.map((sessionId, i) => buildSessionFile({ sessionId, root, writtenAt: new Date(Date.parse("2026-01-01T10:00:00.000Z") + i * 60_000).toISOString(), current: buildRun({ phase: "turn-ended", request: "Ajoute un tag" }) }));
      for (const file of archived) ctx.seed.session(file);
      ctx.seed.session(buildSessionFile({ sessionId: CHILD_ID, root, current: buildRun({ phase: "turn-ended", request: "r".repeat(2_000), recap: { text: "c".repeat(2_000) } }) }));
      await ctx.db.insert(sessionParents).values([CHILD_ID, ...archivedIds].map((sessionId) => ({ sessionId, parentId: ORCHESTRATOR_ID, how: "named" as const, linkedAt: ctx.clock.now() })));
      await ctx.db.insert(sessionArchives).values(archived.map((file) => ({ sessionId: file.sessionId, runId: runOf(file), archivedAt: ctx.clock.now() })));
      const read = async (query = "") => childrenSchema.parse((await as(ORCHESTRATOR_ID).get(`/v1/agent-tools/list_children${query}`).expect(200)).body);

      // Act
      const open = await read();
      const first = await read("?archivedOffset=0");
      const second = await read("?archivedOffset=20");

      // Assert
      expect(open.children.map((c) => c.id)).toEqual([CHILD_ID]);
      expect([open.children[0]?.request.length, open.children[0]?.recap?.length]).toEqual([300, 300]);
      expect(open.archivedCount).toBe(21);
      expect(first.children.map((c) => c.id)).toEqual(archivedIds.slice(1).reverse());
      expect(first.children.every((c) => c.isArchived)).toBe(true);
      expect(second.children.map((c) => c.id)).toEqual([archivedIds[0]]);
      for (const query of ["?archivedOffset=-1", "?archivedOffset=x", "?offset=0"]) await as(ORCHESTRATOR_ID).get(`/v1/agent-tools/list_children${query}`).expect(400);
    });

    it("lists the projects with their root, base branch and worktrees, main when the project names none", async () => {
      // Act
      const { projects } = toolProjectsSchema.parse((await as(ORCHESTRATOR_ID).get("/v1/agent-tools/list_projects").expect(200)).body);

      // Assert
      expect(projects).toEqual([{ id: projectId, root, baseBranch: "main", worktrees: [] }]);
    });

    // `session` BR-76, ticket #233: the base branch of the project's own selo.yaml, never assumed.
    it("gives a project's base branch as its selo.yaml names it", async () => {
      // Arrange
      writeFileSync(join(root, "selo.yaml"), "selo: 3.10.0\nname: ledger\nbase_branch: feat/user/daniel\n");

      // Act
      const { projects } = toolProjectsSchema.parse((await as(ORCHESTRATOR_ID).get("/v1/agent-tools/list_projects").expect(200)).body);

      // Assert
      expect(projects[0]?.baseBranch).toBe("feat/user/daniel");
    });
  });

  describe("launch_child", () => {
    const body = () => ({ projectId, folder: root, command: "/selo-flow:pilot Ajoute un tag --worktree --questions none", title: "Ajoute un tag", name: "Tag", isAutoMode: true });

    it("starts the child with the caller recorded as its parent", async () => {
      // Act
      const res = await tool("launch_child", { ...body(), effort: "high" });

      // Assert
      expect(res.status).toBe(201);
      expect(ctx.launches).toEqual([expect.objectContaining({ cwd: root, effort: "high", command: "/selo-flow:pilot Ajoute un tag --worktree --questions none" })]);
      expect(await ctx.db.select().from(sessionParents).where(eq(sessionParents.sessionId, LAUNCHED_SESSION_ID))).toEqual([expect.objectContaining({ parentId: ORCHESTRATOR_ID, how: "named" })]);
    });

    // `session` BR-78: the same queue per spec sheet as the HTTP launch.
    it("queues a child whose sheet another child holds, answering 202 with the holder", async () => {
      // Arrange
      await tool("launch_child", { ...body(), touches: ["home"] }).expect(201);
      await session(LAUNCHED_SESSION_ID, "working", ORCHESTRATOR_ID);

      // Act
      const res = await tool("launch_child", { ...body(), title: "Trie les tags", touches: ["home"] });

      // Assert
      expect(res.status).toBe(202);
      expect(res.body).toMatchObject({ sessionId: null, queuedAfter: LAUNCHED_SESSION_ID });
      expect(ctx.launches).toHaveLength(1);
    });

    it.each([[{ parentSessionId: OTHER_ORCHESTRATOR_ID }], [{ isOrchestrator: true }], [{ landing: "fix-tag" }], [{ extra: true }], [{ touches: ["../home"] }]])("refuses %o in its arguments", async (extra) => {
      // Act
      const res = await tool("launch_child", { ...body(), ...extra });

      // Assert
      expect(res.status).toBe(400);
      expect(ctx.launches).toEqual([]);
    });

    it("keeps the launch's bug, ticket, attachments and quota guard", async () => {
      // Arrange: the quota read the day before the other tests' clock, so that its usage cache and its last read with a
      // window no longer hold once the clock is reset.
      ctx.clock.set("2025-12-31T00:00:00.000Z");
      ctx.answerUsage(() => Promise.resolve({ fiveHour: { utilization: 95, resetsAt: "2025-12-31T01:00:00.000Z" }, sevenDay: null }));
      await request(ctx.app).post(`/v1/projects/${projectId}/tickets`).send({ type: "dev", title: "Export" }).expect(201);

      // Act
      const held = await tool("launch_child", body());
      const bug = await tool("launch_child", { ...body(), isQuotaOverride: true, bugId: "20261117-101500-1" });
      const attached = await tool("launch_child", { ...body(), isQuotaOverride: true, attachments: ["0f3c7b1e-6d2a-4c58-9a1b-2e4f6d8c0a13"] });
      const ticketed = await tool("launch_child", { ...body(), isQuotaOverride: true, ticketId: 1, ticketProjectId: projectId });

      // Assert
      expect([held.status, codeOf(held)]).toEqual([409, "quota_near"]);
      expect(bug.status).toBe(404);
      expect([attached.status, codeOf(attached)]).toEqual([400, "attachment_unknown"]);
      expect(ticketed.status).toBe(201);
      expect(ctx.launches).toHaveLength(1);
      const { tickets } = (await request(ctx.app).get(`/v1/projects/${projectId}/tickets`).expect(200)).body as { tickets: { sessionId: string | null }[] };
      expect(tickets[0]?.sessionId).toBe(LAUNCHED_SESSION_ID);
    });
  });

  describe("reply_child", () => {
    it("replies to the caller's child on the run it read", async () => {
      // Arrange
      const file = await session(CHILD_ID, "turn-ended", ORCHESTRATOR_ID);

      // Act
      const res = await tool("reply_child", { childId: CHILD_ID, runId: runOf(file), prompt: "Oui, continue" });

      // Assert
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ isDone: true });
      expect(ctx.resumes).toEqual([expect.objectContaining({ sessionId: CHILD_ID, prompt: "Oui, continue" })]);
    });

    it("refuses a run the child left (run_changed) and a reply sent again (reply_in_progress), resuming it once", async () => {
      // Arrange
      const file = await session(CHILD_ID, "turn-ended", ORCHESTRATOR_ID);

      // Act
      const stale = await tool("reply_child", { childId: CHILD_ID, runId: "run-gone", prompt: "Oui" });
      await tool("reply_child", { childId: CHILD_ID, runId: runOf(file), prompt: "Oui" }).expect(200);
      const again = await tool("reply_child", { childId: CHILD_ID, runId: runOf(file), prompt: "Oui" });

      // Assert
      expect([stale.status, codeOf(stale)]).toEqual([409, "run_changed"]);
      expect([again.status, codeOf(again)]).toEqual([409, "reply_in_progress"]);
      expect(ctx.resumes).toHaveLength(1);
    });

    it("refuses another orchestrator's child and an archived child", async () => {
      // Arrange
      const other = await session(OTHER_CHILD_ID, "turn-ended", OTHER_ORCHESTRATOR_ID);
      const file = await session(CHILD_ID, "turn-ended", ORCHESTRATOR_ID);
      await request(ctx.app).put(`/v1/sessions/${CHILD_ID}/archive`).expect(204);

      // Act
      const responses = [await tool("reply_child", { childId: OTHER_CHILD_ID, runId: runOf(other), prompt: "Oui" }), await tool("reply_child", { childId: CHILD_ID, runId: runOf(file), prompt: "Oui" })];

      // Assert
      for (const res of responses) {
        expect(res.status).toBe(403);
        expect(codeOf(res)).toBe("not_your_child");
      }
      expect(ctx.resumes).toEqual([]);
    });
  });

  describe("answer_wait", () => {
    it("answers the wait named by its stamp, never another one", async () => {
      // Arrange
      const older = buildPendingFile({ at: "2026-01-01T00:00:00.000Z" });
      const newer = buildPendingFile({ at: "2026-01-01T00:00:01.000Z" });
      await session(CHILD_ID, "working", ORCHESTRATOR_ID, [newer, older]);

      // Act
      const res = await tool("answer_wait", { childId: CHILD_ID, stamp: newer.stamp, answers: { "Which colour?": "Blue" } });

      // Assert
      expect(res.status).toBe(200);
      expect(ctx.written.answer(newer.stamp)).toEqual({ stamp: newer.stamp, answers: { "Which colour?": "Blue" } });
      expect(ctx.written.answer(older.stamp)).toBeNull();
    });

    it("allows a permission wait", async () => {
      // Arrange
      const wait = buildPendingFile({ kind: "permission", questions: undefined, toolName: "Bash", summary: "npm test" });
      await session(CHILD_ID, "working", ORCHESTRATOR_ID, [wait]);

      // Act
      const res = await tool("answer_wait", { childId: CHILD_ID, stamp: wait.stamp, behavior: "allow" });

      // Assert
      expect(res.status).toBe(200);
      expect(ctx.written.answer(wait.stamp)).toEqual({ stamp: wait.stamp, behavior: "allow" });
    });

    it("refuses an answer whose shape does not match the wait's kind, and a wait that no longer waits", async () => {
      // Arrange
      const wait = buildPendingFile();
      await session(CHILD_ID, "working", ORCHESTRATOR_ID, [wait]);

      // Act
      const mismatch = await tool("answer_wait", { childId: CHILD_ID, stamp: wait.stamp, behavior: "allow" });
      const gone = await tool("answer_wait", { childId: CHILD_ID, stamp: STAMP, answers: { "Which colour?": "Blue" } });
      const both = await tool("answer_wait", { childId: CHILD_ID, stamp: wait.stamp, behavior: "allow", answers: { "Which colour?": "Blue" } });
      const noStamp = await tool("answer_wait", { childId: CHILD_ID, answers: { "Which colour?": "Blue" } });

      // Assert
      expect([mismatch.status, codeOf(mismatch)]).toEqual([400, "answer_kind_mismatch"]);
      expect([gone.status, codeOf(gone)]).toEqual([409, "wait_changed"]);
      expect(both.status).toBe(400);
      expect(noStamp.status).toBe(400);
      expect(ctx.written.answer(wait.stamp)).toBeNull();
    });

    it("refuses another orchestrator's child and an archived child", async () => {
      // Arrange
      const other = buildPendingFile();
      const own = buildPendingFile();
      await session(OTHER_CHILD_ID, "working", OTHER_ORCHESTRATOR_ID, [other]);
      await session(CHILD_ID, "turn-ended", ORCHESTRATOR_ID, [own]);
      await request(ctx.app).put(`/v1/sessions/${CHILD_ID}/archive`).expect(204);

      // Act
      const responses = [
        await tool("answer_wait", { childId: OTHER_CHILD_ID, stamp: other.stamp, answers: { "Which colour?": "Blue" } }),
        await tool("answer_wait", { childId: CHILD_ID, stamp: own.stamp, answers: { "Which colour?": "Blue" } }),
      ];

      // Assert
      for (const res of responses) expect([res.status, codeOf(res)]).toEqual([403, "not_your_child"]);
      expect(ctx.written.answer(other.stamp)).toBeNull();
      expect(ctx.written.answer(own.stamp)).toBeNull();
    });
  });

  describe("chain_after", () => {
    const chains = async () => (await ctx.db.select().from(appSettings).where(eq(appSettings.key, "orchestratorChains")))[0]?.value ?? {};

    it("chains a work after the caller's open child, named by childId or afterSessionId, with when it was held", async () => {
      // Arrange
      await session(CHILD_ID, "working", ORCHESTRATOR_ID);

      // Act
      const res = await tool("chain_after", { childId: CHILD_ID, work: "Ajoute le filtre" });
      const legacy = await tool("chain_after", { afterSessionId: CHILD_ID, work: "Trie les tags" });

      // Assert
      expect(res.status).toBe(200);
      expect(legacy.status).toBe(200);
      const at = ctx.clock.now().toISOString();
      expect(await chains()).toEqual({ [ORCHESTRATOR_ID]: [{ afterSessionId: CHILD_ID, work: "Ajoute le filtre", at }, { afterSessionId: CHILD_ID, work: "Trie les tags", at }] });
    });

    it("refuses both childId and afterSessionId, or neither, with 400, chaining nothing", async () => {
      // Arrange
      await session(CHILD_ID, "working", ORCHESTRATOR_ID);

      // Act
      const both = await tool("chain_after", { childId: CHILD_ID, afterSessionId: CHILD_ID, work: "Ajoute le filtre" });
      const neither = await tool("chain_after", { work: "Ajoute le filtre" });

      // Assert
      expect(both.status).toBe(400);
      expect(neither.status).toBe(400);
      expect(await chains()).toEqual({});
    });

    it("refuses another orchestrator's child and an archived child", async () => {
      // Arrange
      await session(OTHER_CHILD_ID, "working", OTHER_ORCHESTRATOR_ID);
      await session(CHILD_ID, "turn-ended", ORCHESTRATOR_ID);
      await request(ctx.app).put(`/v1/sessions/${CHILD_ID}/archive`).expect(204);

      // Act
      const responses = [await tool("chain_after", { childId: OTHER_CHILD_ID, work: "Ajoute le filtre" }), await tool("chain_after", { childId: CHILD_ID, work: "Ajoute le filtre" })];

      // Assert
      for (const res of responses) expect([res.status, codeOf(res)]).toEqual([403, "not_your_child"]);
      expect(await chains()).toEqual({});
    });
  });

  // `session` BR-81: the works Selo Ops holds for an orchestrator, given with its children, dropped on its call alone.
  describe("held works and drop_held", () => {
    const children = async (caller = ORCHESTRATOR_ID) => childrenSchema.parse((await as(caller).get("/v1/agent-tools/list_children").expect(200)).body);
    const launch = (title: string, touches: string[]) => tool("launch_child", { projectId, folder: root, command: `/selo-flow:pilot ${title} --worktree --questions none`, title, name: title, isAutoMode: true, touches });

    it("lists a work chained after a child and a launch queued behind another orchestrator's session, each with its id and when it was held", async () => {
      // Arrange: the holder is another orchestrator's child.
      await session(CHILD_ID, "working", ORCHESTRATOR_ID);
      await tool("chain_after", { childId: CHILD_ID, work: "Ajoute le filtre" }).expect(200);
      await tool("launch_child", { projectId, folder: root, command: "Trie", title: "Trie", isAutoMode: true, touches: ["home"] }, OTHER_ORCHESTRATOR_ID).expect(201);
      await session(LAUNCHED_SESSION_ID, "working", OTHER_ORCHESTRATOR_ID);
      ctx.clock.set(new Date(ctx.clock.now().getTime() + 60_000).toISOString());
      await launch("Tags", ["home"]).expect(202);

      // Act
      const { held } = await children();

      // Assert
      const at = ctx.clock.now().toISOString();
      expect(held).toEqual([
        { heldId: expect.stringMatching(/^[0-9a-f]{16}$/) as unknown, kind: "chained", childId: CHILD_ID, work: "Ajoute le filtre", at: new Date(ctx.clock.now().getTime() - 60_000).toISOString() },
        { heldId: expect.stringMatching(/^[0-9a-f]{16}$/) as unknown, kind: "queued", behindSessionId: LAUNCHED_SESSION_ID, behindName: null, name: "Tags", touches: ["home"], at },
      ]);
      expect((await children(OTHER_ORCHESTRATOR_ID)).held).toEqual([]);
    });

    it("gives a work stored before ids the same id on each read, then drops it for good, refusing it again with 404 held_unknown", async () => {
      // Arrange: a chain stored with no `at`.
      await session(CHILD_ID, "working", ORCHESTRATOR_ID);
      await ctx.db.insert(appSettings).values({ key: "orchestratorChains", value: { [ORCHESTRATOR_ID]: [{ afterSessionId: CHILD_ID, work: "Ajoute le filtre" }, { afterSessionId: CHILD_ID, work: "Trie les tags" }] } });
      const first = (await children()).held;
      const [dropped] = first;

      // Act
      const res = await tool("drop_held", { heldId: dropped?.heldId ?? "" });
      const again = await tool("drop_held", { heldId: dropped?.heldId ?? "" });

      // Assert
      expect((await children()).held.map((h) => h.heldId)).toEqual([first[1]?.heldId]);
      expect(first.map((h) => h.at)).toEqual([null, null]);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ isDone: true });
      expect([again.status, codeOf(again)]).toEqual([404, "held_unknown"]);
    });

    it("refuses another orchestrator's held work with 404 held_unknown, keeping it", async () => {
      // Arrange
      await session(CHILD_ID, "working", ORCHESTRATOR_ID);
      await tool("chain_after", { childId: CHILD_ID, work: "Ajoute le filtre" }).expect(200);
      const [held] = (await children()).held;

      // Act
      const res = await tool("drop_held", { heldId: held?.heldId ?? "" }, OTHER_ORCHESTRATOR_ID);

      // Assert
      expect([res.status, codeOf(res)]).toEqual([404, "held_unknown"]);
      expect((await children()).held).toHaveLength(1);
    });
  });

  // `session` BR-81: the free session attached to the caller (BR-43), read as GET /v1/sessions/{id}/conversation.
  describe("read_conversation", () => {
    const attach = (sessionId: string, parentId: string, how: "embedded" | "named") => createSessionParentRepository(ctx.db).save({ sessionId, parentId, how, linkedAt: ctx.clock.now() });

    it("reads the attached free session's conversation as its route does, an archived one too", async () => {
      // Arrange
      await session(FREE_ID, "turn-ended");
      await attach(FREE_ID, ORCHESTRATOR_ID, "embedded");
      await request(ctx.app).put(`/v1/sessions/${FREE_ID}/archive`).expect(204);
      const route = (await request(ctx.app).get(`/v1/sessions/${FREE_ID}/conversation`).expect(200)).body as unknown;

      // Act
      const res = await tool("read_conversation", { childId: FREE_ID });

      // Assert
      expect(res.status).toBe(200);
      expect(res.body).toEqual(route);
    });

    it("refuses a named child, another orchestrator's free session and before with from", async () => {
      // Arrange
      await session(CHILD_ID, "turn-ended", ORCHESTRATOR_ID);
      await session(FREE_ID, "turn-ended");
      await attach(FREE_ID, OTHER_ORCHESTRATOR_ID, "embedded");

      // Act
      const child = await tool("read_conversation", { childId: CHILD_ID });
      const other = await tool("read_conversation", { childId: FREE_ID });
      const both = await tool("read_conversation", { childId: FREE_ID, before: 10, from: 0 });

      // Assert
      expect([child.status, codeOf(child)]).toEqual([403, "not_your_child"]);
      expect([other.status, codeOf(other)]).toEqual([403, "not_your_child"]);
      expect(both.status).toBe(400);
    });

    // `dev-agent` BR-18: ticket #261, a research refused to its project's dev agent.
    describe("a project's dev agent", () => {
      // A session with no parent whose last message is `text`.
      const spoken = (sessionId: string, folder: string, text = "C'est fait.") => {
        const transcriptPath = ctx.seed.transcript(`folder-${sessionId}`, sessionId, [
          { type: "user", uuid: `u-${sessionId}`, message: { role: "user", content: "Pourquoi le total est faux ?" } },
          { type: "assistant", uuid: `a-${sessionId}`, message: { id: `m-${sessionId}`, role: "assistant", content: [{ type: "text", text }] } },
        ]);
        ctx.seed.session({ ...buildSessionFile({ sessionId, root: folder, current: buildRun({ phase: "turn-ended" }) }), transcriptPath });
      };

      beforeEach(async () => {
        await recordDevAgent(ORCHESTRATOR_ID, [PREDECESSOR_ID]);
      });

      it("reads a research of its project nobody launched for it, its answer and its proposals whole, through a predecessor's id too", async () => {
        // Arrange
        const answer = `\`\`\`${RESEARCH_ANSWER_FENCE}\n{"questionId": "q-1", "answer": "Le total ignore la TVA.", "proposals": [{"kind": "development", "title": "Compter la TVA", "text": "${"Détail. ".repeat(2000)}"}]}\n\`\`\``;
        spoken(FREE_ID, root, answer);

        // Act
        const res = await tool("read_conversation", { childId: FREE_ID });
        const throughPredecessor = await tool("read_conversation", { childId: FREE_ID }, PREDECESSOR_ID);

        // Assert
        expect(res.status).toBe(200);
        expect((res.body as Conversation).messages.at(-1)?.parts).toEqual([{ kind: "text", text: answer }]);
        expect(throughPredecessor.body).toEqual(res.body);
      });

      it("reads another orchestrator's child, an archived session and one of a worktree since removed", async () => {
        // Arrange
        await session(OTHER_CHILD_ID, "turn-ended", OTHER_ORCHESTRATOR_ID);
        spoken(CHILD_ID, root);
        await request(ctx.app).put(`/v1/sessions/${CHILD_ID}/archive`).expect(204);
        spoken(FREE_ID, `${root}/.claude/worktrees/gone`);

        // Act
        const responses = [];
        for (const childId of [OTHER_CHILD_ID, CHILD_ID, FREE_ID]) responses.push(await tool("read_conversation", { childId }));

        // Assert
        expect(responses.map((r) => r.status)).toEqual([200, 200, 200]);
      });

      it("refuses a session of another project, one in no project and one Selo Ops does not know", async () => {
        // Arrange
        const other = slash(ctx.code.repo("billing-web"));
        ctx.seed.project(buildProjectFile({ root: other }));
        spoken(FREE_ID, other);
        spoken(CHILD_ID, `${root}-elsewhere`);

        // Act
        const responses = [];
        for (const childId of [FREE_ID, CHILD_ID, OTHER_CHILD_ID]) responses.push(await tool("read_conversation", { childId }));

        // Assert
        for (const res of responses) expect([res.status, codeOf(res)]).toEqual([403, "not_your_child"]);
      });

      it("refuses a session of a project nested in its own project's folder", async () => {
        // Arrange
        ctx.seed.project(buildProjectFile({ root: `${root}/samples/todo-app` }));
        spoken(FREE_ID, `${root}/samples/todo-app/web`);

        // Act
        const res = await tool("read_conversation", { childId: FREE_ID });

        // Assert
        expect([res.status, codeOf(res)]).toEqual([403, "not_your_child"]);
      });

      it("leaves a plain orchestrator its attached free session alone", async () => {
        // Arrange
        spoken(FREE_ID, root);

        // Act
        const res = await tool("read_conversation", { childId: FREE_ID }, OTHER_ORCHESTRATOR_ID);

        // Assert
        expect([res.status, codeOf(res)]).toEqual([403, "not_your_child"]);
      });

      it("still replies to, answers and chains after its own children alone", async () => {
        // Arrange
        const file = await session(FREE_ID, "turn-ended");

        // Act
        const responses = [
          await tool("reply_child", { childId: FREE_ID, runId: runOf(file), prompt: "Continue" }),
          await tool("answer_wait", { childId: FREE_ID, stamp: STAMP, behavior: "allow" }),
          await tool("chain_after", { childId: FREE_ID, work: "Ajoute un export" }),
        ];

        // Assert
        for (const res of responses) expect([res.status, codeOf(res)]).toEqual([403, "not_your_child"]);
        expect(ctx.resumes).toEqual([]);
      });

      // `dev-agent` BR-19: Selo Ops' own project is the one this API's checkout belongs to.
      describe("Selo Ops' own project's", () => {
        let seloOps: string;
        const recordSeloOpsAgent = (id: string) =>
          createAppSettingsRepository(ctx.db).write("devAgents", { [projectId]: { sessionId: ORCHESTRATOR_ID, predecessors: [] }, [id]: { sessionId: OTHER_ORCHESTRATOR_ID, predecessors: [PREDECESSOR_ID] } });

        beforeEach(async () => {
          seloOps = slash(ctx.code.repo(BUG_MONITOR_ROOT));
          ctx.seed.project(buildProjectFile({ root: seloOps, manifest: { name: "selo-ops" } }));
          await recordSeloOpsAgent(rootKeyOf(seloOps));
        });

        it("reads and lists any project's session, its own included, through a predecessor's id too", async () => {
          // Arrange
          spoken(FREE_ID, root);
          spoken(CHILD_ID, seloOps);

          // Act
          const responses = [];
          for (const caller of [OTHER_ORCHESTRATOR_ID, PREDECESSOR_ID]) for (const childId of [FREE_ID, CHILD_ID]) responses.push(await tool("read_conversation", { childId }, caller));
          const other = await tool("list_sessions", { projectId }, OTHER_ORCHESTRATOR_ID);
          const own = await tool("list_sessions", {}, OTHER_ORCHESTRATOR_ID);

          // Assert
          expect(responses.map((r) => r.status)).toEqual([200, 200, 200, 200]);
          expect(toolSessionsSchema.parse(other.body).sessions.map((s) => s.id)).toEqual([FREE_ID]);
          expect(toolSessionsSchema.parse(own.body).sessions.map((s) => s.id)).toEqual([CHILD_ID]);
        });

        it("still refuses a session no project holds, one Selo Ops does not know and an unknown project's list", async () => {
          // Arrange
          spoken(FREE_ID, `${root}-elsewhere`);

          // Act
          const unheld = await tool("read_conversation", { childId: FREE_ID }, OTHER_ORCHESTRATOR_ID);
          const unknown = await tool("read_conversation", { childId: OTHER_CHILD_ID }, OTHER_ORCHESTRATOR_ID);
          const list = await tool("list_sessions", { projectId: "C--work-gone" }, OTHER_ORCHESTRATOR_ID);

          // Assert
          for (const res of [unheld, unknown]) expect([res.status, codeOf(res)]).toEqual([403, "not_your_child"]);
          expect(list.status).toBe(404);
        });

        it("never lists nor reads a question sheet's discussion", async () => {
          // Arrange
          spoken(FREE_ID, seloOps);
          await ctx.db.insert(sheetDiscussions).values({ id: STAMP, sheetSessionId: CHILD_ID, sessionId: FREE_ID, isMain: true, startedAt: ctx.clock.now(), messages: [], conclusions: [], unreadable: [], told: {} });

          // Act
          const read = await tool("read_conversation", { childId: FREE_ID }, OTHER_ORCHESTRATOR_ID);
          const list = await tool("list_sessions", {}, OTHER_ORCHESTRATOR_ID);

          // Assert
          expect([read.status, codeOf(read)]).toEqual([403, "not_your_child"]);
          expect(list.body).toEqual({ total: 0, sessions: [] });
        });

        it("still drives its own children alone", async () => {
          // Arrange
          const file = await session(FREE_ID, "turn-ended");

          // Act
          const responses = [
            await tool("reply_child", { childId: FREE_ID, runId: runOf(file), prompt: "Continue" }, OTHER_ORCHESTRATOR_ID),
            await tool("answer_wait", { childId: FREE_ID, stamp: STAMP, behavior: "allow" }, OTHER_ORCHESTRATOR_ID),
            await tool("chain_after", { childId: FREE_ID, work: "Ajoute un export" }, OTHER_ORCHESTRATOR_ID),
          ];

          // Assert
          for (const res of responses) expect([res.status, codeOf(res)]).toEqual([403, "not_your_child"]);
          expect(ctx.resumes).toEqual([]);
        });

        it("gives nothing more to another project's dev agent, one whose project is named selo-ops too included", async () => {
          // Arrange
          const namesake = slash(ctx.code.repo("fork"));
          ctx.seed.project(buildProjectFile({ root: namesake, manifest: { name: "selo-ops" } }));
          await recordSeloOpsAgent(rootKeyOf(namesake));
          spoken(FREE_ID, seloOps);

          // Act
          const responses = [];
          for (const caller of [ORCHESTRATOR_ID, OTHER_ORCHESTRATOR_ID])
            responses.push([codeOf(await tool("read_conversation", { childId: FREE_ID }, caller)), codeOf(await tool("list_sessions", { projectId: rootKeyOf(seloOps) }, caller))]);

          // Assert
          expect(responses).toEqual([["not_your_child", "not_your_project"], ["not_your_child", "not_your_project"]]);
        });
      });
    });
  });

  // `dev-agent` BR-18: how a dev agent finds a session nobody gave it the id of.
  describe("list_sessions", () => {
    const written = (sessionId: string, folder: string, writtenAt: string) => {
      ctx.seed.session(buildSessionFile({ sessionId, root: folder, writtenAt, current: buildRun({ phase: "turn-ended", request: "Ajoute un tag" }) }));
    };
    const idsOf = (res: request.Response) => toolSessionsSchema.parse(res.body).sessions.map((s) => s.id);

    beforeEach(async () => {
      await recordDevAgent(ORCHESTRATOR_ID, []);
    });

    it("lists its project's sessions alone, whoever started them, archived and in a worktree too, the last written first", async () => {
      // Arrange
      const other = slash(ctx.code.repo("billing-web"));
      ctx.seed.project(buildProjectFile({ root: other }));
      written(CHILD_ID, root, "2026-10-01T08:00:00.000Z");
      written(FREE_ID, `${root}/.claude/worktrees/gone`, "2026-10-01T10:00:00.000Z");
      written(OTHER_CHILD_ID, root, "2026-10-01T09:00:00.000Z");
      written(PREDECESSOR_ID, other, "2026-10-01T11:00:00.000Z");
      await createSessionParentRepository(ctx.db).save({ sessionId: OTHER_CHILD_ID, parentId: OTHER_ORCHESTRATOR_ID, how: "named", linkedAt: ctx.clock.now() });
      await request(ctx.app).put(`/v1/sessions/${CHILD_ID}/archive`).expect(204);

      // Act
      const res = await tool("list_sessions", {});
      const named = await tool("list_sessions", { projectId });

      // Assert
      expect(res.status).toBe(200);
      expect(idsOf(res)).toEqual([FREE_ID, OTHER_CHILD_ID, CHILD_ID]);
      expect(res.body).toMatchObject({ total: 3, sessions: [{ isArchived: false }, { parentId: OTHER_ORCHESTRATOR_ID }, { isArchived: true }] });
      expect(named.body).toEqual(res.body);
    });

    it("gives 50 sessions a page from the offset, none past the last", async () => {
      // Arrange
      for (let n = 0; n < 51; n += 1) written(`9f000000-0000-4000-8000-${String(n).padStart(12, "0")}`, root, new Date(Date.UTC(2026, 9, 1, 8, n)).toISOString());

      // Act
      const pages = [await tool("list_sessions", {}), await tool("list_sessions", { offset: 50 }), await tool("list_sessions", { offset: 51 })];

      // Assert
      expect(pages.map((p) => idsOf(p).length)).toEqual([50, 1, 0]);
      expect(idsOf(pages[1]!)).toEqual(["9f000000-0000-4000-8000-000000000000"]);
      expect((pages[2]!.body as { total: number }).total).toBe(51);
    });

    it("refuses another project, a caller that is no dev agent and a negative offset", async () => {
      // Arrange
      const other = slash(ctx.code.repo("billing-web"));
      ctx.seed.project(buildProjectFile({ root: other }));

      // Act
      const elsewhere = await tool("list_sessions", { projectId: rootKeyOf(other) });
      const callers = [];
      for (const caller of [OTHER_ORCHESTRATOR_ID, CHILD_ID, null]) callers.push(await as(caller).post("/v1/agent-tools/list_sessions", {}));
      const negative = await tool("list_sessions", { offset: -1 });

      // Assert
      expect([elsewhere.status, codeOf(elsewhere)]).toEqual([403, "not_your_project"]);
      for (const res of callers) expect([res.status, codeOf(res)]).toEqual([403, "not_dev_agent"]);
      expect(negative.status).toBe(400);
    });
  });

  describe("hand_off and ask_research", () => {
    it("hands a work to the project's dev agent", async () => {
      // Arrange
      await recordDevAgent(OTHER_ORCHESTRATOR_ID, []);

      // Act
      const res = await tool("hand_off", { projectId, request: "Ajoute un export CSV" });

      // Assert
      expect(res.status).toBe(202);
      expect(res.body).toEqual({ devAgentId: OTHER_ORCHESTRATOR_ID });
    });

    it("asks a research on the project", async () => {
      // Act
      const res = await tool("ask_research", { projectId, text: "Où est calculé le total ?" });

      // Assert
      expect(res.status).toBe(201);
      expect(ctx.launches).toHaveLength(1);
      expect(ctx.launches[0]?.command).toContain("Où est calculé le total ?");
      expect((res.body as { agentSessionId: string | null }).agentSessionId).toBe(LAUNCHED_SESSION_ID);
    });
  });

  // `session` BR-114: a reference as it is copied, « @{id} ».
  describe("a session's id written with its « @ »", () => {
    const at = (id: string) => `@${id}`;

    it("replies to, answers and chains after the caller's child as with its bare id", async () => {
      // Arrange
      const wait = buildPendingFile();
      const waiting = await session(CHILD_ID, "working", ORCHESTRATOR_ID, [wait]);
      const idle = await session(OTHER_CHILD_ID, "turn-ended", ORCHESTRATOR_ID);

      // Act
      const replied = await tool("reply_child", { childId: at(OTHER_CHILD_ID), runId: runOf(idle), prompt: `Reprends ${at(CHILD_ID)}` });
      const answered = await tool("answer_wait", { childId: at(CHILD_ID), stamp: wait.stamp, answers: { "Which colour?": "Blue" } });
      const chained = await tool("chain_after", { childId: at(waiting.sessionId), work: "Ajoute le filtre" });
      const legacy = await tool("chain_after", { afterSessionId: at(waiting.sessionId), work: "Trie les tags" });

      // Assert
      expect([replied.status, answered.status, chained.status, legacy.status]).toEqual([200, 200, 200, 200]);
      // The prompt keeps its references as written.
      expect(ctx.resumes).toEqual([expect.objectContaining({ sessionId: OTHER_CHILD_ID, prompt: `Reprends ${at(CHILD_ID)}` })]);
      expect(ctx.written.answer(wait.stamp)).toEqual({ stamp: wait.stamp, answers: { "Which colour?": "Blue" } });
      const held = childrenSchema.parse((await as(ORCHESTRATOR_ID).get("/v1/agent-tools/list_children").expect(200)).body).held;
      expect(held.map((h) => (h.kind === "chained" ? [h.childId, h.work] : null))).toEqual([[CHILD_ID, "Ajoute le filtre"], [CHILD_ID, "Trie les tags"]]);
    });

    it("reads the attached free session's conversation as with its bare id", async () => {
      // Arrange
      await session(FREE_ID, "turn-ended");
      await createSessionParentRepository(ctx.db).save({ sessionId: FREE_ID, parentId: ORCHESTRATOR_ID, how: "embedded", linkedAt: ctx.clock.now() });
      const bare = await tool("read_conversation", { childId: FREE_ID }).expect(200);

      // Act
      const res = await tool("read_conversation", { childId: at(FREE_ID) });

      // Assert
      expect(res.status).toBe(200);
      expect(res.body).toEqual(bare.body);
    });

    it("records a handed work's source session under its bare id", async () => {
      // Act
      const parsed = handOffSchema.parse({ projectId, request: "Ajoute un export CSV", source: { sessionId: at(CHILD_ID), runId: "run-1" } });

      // Assert
      expect(parsed.source).toEqual({ sessionId: CHILD_ID, runId: "run-1" });
    });

    it("drops one « @ » alone, and refuses an unknown session as before", async () => {
      // Arrange
      await session(CHILD_ID, "working", ORCHESTRATOR_ID);

      // Act
      const responses = [
        await tool("reply_child", { childId: at(FREE_ID), runId: "run-1", prompt: "Oui" }),
        await tool("answer_wait", { childId: at(FREE_ID), stamp: STAMP, answers: { "Which colour?": "Blue" } }),
        await tool("chain_after", { childId: at(FREE_ID), work: "Ajoute le filtre" }),
        await tool("chain_after", { afterSessionId: at(FREE_ID), work: "Ajoute le filtre" }),
        await tool("chain_after", { childId: at(at(CHILD_ID)), work: "Ajoute le filtre" }),
        await tool("read_conversation", { childId: at(FREE_ID) }),
      ];

      // Assert
      for (const res of responses) expect([res.status, codeOf(res)]).toEqual([403, "not_your_child"]);
    });

    it("leaves the published input schemas as they were", async () => {
      // Act
      const tools = await catalogue(ORCHESTRATOR_ID);

      // Assert
      const id = { type: "string", minLength: 1, maxLength: 200 };
      const propertiesOf = (name: string) => tools.find((t) => t.name === name)?.inputSchema.properties as Record<string, unknown>;
      for (const name of ["reply_child", "answer_wait", "chain_after", "read_conversation"]) expect(propertiesOf(name).childId).toEqual(id);
      expect(propertiesOf("chain_after").afterSessionId).toEqual(id);
      expect(propertiesOf("hand_off").source).toMatchObject({ type: "object", properties: { sessionId: id, runId: id }, required: ["sessionId", "runId"], additionalProperties: false });
    });
  });

  // `ticket` BR-22, BR-23: a project's dev agent alone gets its project's tickets, never another project's.
  describe("ticket tools", () => {
    const createInProject = (id: string, body: object) => request(ctx.app).post(`/v1/projects/${id}/tickets`).send(body).expect(201);
    const ticketsFile = (folder: string) => join(folder, ".planning/tickets.json");
    const editStored = (folder: string, id: number, change: Record<string, unknown>) => {
      const doc = JSON.parse(readFileSync(ticketsFile(folder), "utf8")) as { tickets: { id: number }[] };
      doc.tickets = doc.tickets.map((t) => (t.id === id ? { ...t, ...change } : t));
      writeFileSync(ticketsFile(folder), JSON.stringify(doc));
    };
    const queued = async () => {
      const [row] = await ctx.db.select().from(appSettings).where(eq(appSettings.key, "orchestratorEvents"));
      return (row?.value ?? {}) as Record<string, { work: Record<string, unknown> }[]>;
    };
    // What the tool changed, as the person's board reads it: the tool answers it short.
    const whole = async (ticketId: number) => {
      const read = async (query: string) => ((await request(ctx.app).get(`/v1/projects/${projectId}/tickets${query}`).expect(200)).body as { tickets: { id: number }[] }).tickets;
      return [...(await read("")), ...(await read("?status=archived"))].find((t) => t.id === ticketId);
    };
    const historyOf = (body: unknown) => (body as { history: { kind: string; from: string | null; to: string | null }[] }).history.map((h) => [h.kind, h.from, h.to]);
    const bodies: Record<string, object> = {
      create_ticket: { type: "dev", title: "Export CSV" },
      update_ticket: { ticketId: 1, title: "Export CSV des écritures" },
      delete_ticket: { ticketId: 1 },
      research_ticket: { ticketId: 1 },
      launch_ticket: { ticketId: 1 },
    };
    const call = (name: string, caller: string | null) => as(caller).post(`/v1/agent-tools/${name}`, bodies[name] ?? {});
    const list = async (body: object = {}, caller = ORCHESTRATOR_ID) => toolTicketsSchema.parse((await as(caller).post("/v1/agent-tools/list_tickets", body).expect(200)).body).tickets;

    beforeEach(async () => {
      await recordDevAgent(ORCHESTRATOR_ID, [PREDECESSOR_ID]);
    });

    it("leaves the ticket and merge tools out of a plain orchestrator's catalogue", async () => {
      // Act
      const tools = await catalogue(OTHER_ORCHESTRATOR_ID);
      const devAgentTools = await catalogue(ORCHESTRATOR_ID);

      // Assert
      expect(tools.map((t) => t.name)).toEqual(TOOLS);
      expect(devAgentTools.map((t) => t.name)).toEqual([...TOOLS, ...TICKET_TOOLS, ...MERGE_TOOLS, "list_sessions"]);
    });

    it.each(TICKET_TOOLS)("refuses %s not_dev_agent to a plain orchestrator, a child, a free session and a call with no session, writing nothing", async (name) => {
      // Arrange
      await createInProject(projectId, { type: "dev", title: "Export" });
      await session(CHILD_ID, "turn-ended", ORCHESTRATOR_ID);
      await session(FREE_ID, "working");
      const before = readFileSync(ticketsFile(root), "utf8");

      // Act
      const responses = [];
      for (const caller of [OTHER_ORCHESTRATOR_ID, CHILD_ID, FREE_ID, null]) responses.push(await call(name, caller));

      // Assert
      for (const res of responses) expect([res.status, codeOf(res)]).toEqual([403, "not_dev_agent"]);
      expect(readFileSync(ticketsFile(root), "utf8")).toBe(before);
      expect(await queued()).toEqual({});
    });

    it("validates the body first, refusing a projectId or a key the tool does not take", async () => {
      // Act
      const responses = [
        await tool("create_ticket", { type: "dev", title: "Export", projectId }),
        await tool("create_ticket", { type: "dev", title: "Export", intake: "auto" }),
        await tool("update_ticket", { ticketId: 1, title: "X", attachments: [] }),
        await tool("update_ticket", { ticketId: 1, title: "X", projectId }),
        await tool("update_ticket", { ticketId: 1 }),
        await tool("update_ticket", { ticketId: 1, status: "merged" }),
        await tool("launch_ticket", { ticketId: 1, projectId }),
        await tool("delete_ticket", { ticketId: 1, projectId }),
        await tool("list_tickets", { status: [] }),
        await tool("list_tickets", { status: ["open"] }),
      ];

      // Assert
      for (const res of responses) expect(res.status).toBe(400);
    });

    it("lists its own project's tickets only, through a predecessor's id too", async () => {
      // Arrange
      const other = slash(ctx.code.repo("billing-web"));
      ctx.seed.project(buildProjectFile({ root: other }));
      await createInProject(projectId, { type: "idea", title: "Thème sombre", fields: { text: "Pour le soir." }, dueDate: "2026-12-24" });
      await createInProject(rootKeyOf(other), { type: "bug", title: "Total faux" });

      // Act
      const own = await list();
      const throughPredecessor = await list({}, PREDECESSOR_ID);

      // Assert
      expect(own).toEqual([{ id: 1, type: "idea", status: "new", title: "Thème sombre", fields: { text: "Pour le soir." }, size: null, dueDate: "2026-12-24", stall: null, handedAt: null, sessionId: null }]);
      expect(throughPredecessor).toEqual(own);
    });

    it("lists the tickets neither « Livré » nor « Archivé » by default, the statuses named otherwise, with their size", async () => {
      // Arrange
      for (const title of ["Export", "Import", "Thème", "Tri"]) await createInProject(projectId, { type: "dev", title });
      editStored(root, 2, { status: "done" });
      editStored(root, 3, { status: "archived" });
      await tool("update_ticket", { ticketId: 4, size: "M" }).expect(200);

      // Act
      const open = await list();
      const closed = await list({ status: ["done", "archived"] });

      // Assert
      expect(open.map((t) => [t.id, t.status, t.size])).toEqual([[1, "new", null], [4, "new", "M"]]);
      expect(closed.map((t) => [t.id, t.status])).toEqual([[2, "done"], [3, "archived"]]);
    });

    it("reads a status named before the steps as the steps it became: in_progress « Cadrage » and « Construction », ready « Review »", async () => {
      // Arrange: #1 stored « En cours » by the bug list (`ticket` BR-05), never launched, reads « Construction ».
      for (const title of ["Export", "Import"]) await createInProject(projectId, { type: "dev", title });
      editStored(root, 1, { status: "in_progress" });

      // Act
      const inProgress = await list({ status: ["in_progress"] });
      const ready = await list({ status: ["ready", "new"] });

      // Assert
      expect(inProgress.map((t) => [t.id, t.status])).toEqual([[1, "building"]]);
      expect(ready.map((t) => [t.id, t.status])).toEqual([[2, "new"]]);
    });

    it("creates a ticket with the project's next number, manual, a « created » history", async () => {
      // Arrange
      await createInProject(projectId, { type: "dev", title: "Export" });

      // Act
      const res = await tool("create_ticket", { type: "idea", title: "Raccourci", fields: { text: "Ctrl+K" }, status: "accepted" });

      // Assert
      expect(res.status).toBe(201);
      expect(res.body).toEqual({ id: 2, status: "accepted", title: "Raccourci", stall: null });
      const ticket = await whole(2);
      expect(ticket).toMatchObject({ id: 2, type: "idea", status: "accepted", intake: "manual", title: "Raccourci" });
      expect(historyOf(ticket)).toEqual([["created", null, "accepted"]]);
      expect(await tool("create_ticket", { type: "dev", title: "X", status: "in_progress" }).then((r) => r.status)).toBe(400);
    });

    it("creates a dev ticket with its size, chosen and never estimated, and its due date", async () => {
      // Act
      const res = await tool("create_ticket", { type: "dev", title: "Export", size: "L", dueDate: "2026-12-24" });

      // Assert
      expect(res.status).toBe(201);
      expect(await whole(1)).toMatchObject({ dueDate: "2026-12-24", estimate: { size: "L", weeklyPercent: 1.3, fiveHourPercent: 10, isSizeChosen: true }, isEstimating: false });
      expect(ctx.todoRuns).toHaveLength(0);
    });

    it("switches a ticket's type keeping its fiche's other texts, checks the fields against the new type, sets its size and clears its due date", async () => {
      // Arrange
      await createInProject(projectId, { type: "dev", title: "Export", fields: { description: "Les écritures." }, dueDate: "2026-12-24" });

      // Act
      const switched = await tool("update_ticket", { ticketId: 1, type: "bug", fields: { steps: "1. Ouvrir" }, size: "S", dueDate: null });
      const outside = await tool("update_ticket", { ticketId: 1, fields: { text: "Une idée" } });

      // Assert
      expect(switched.status).toBe(200);
      expect(await whole(1)).toMatchObject({ type: "bug", fields: { description: "Les écritures.", steps: "1. Ouvrir" }, dueDate: null, estimate: { size: "S", isSizeChosen: true } });
      expect([outside.status, codeOf(outside)]).toEqual([400, "field_outside_fiche"]);
    });

    it("edits a ticket's title and fiche, refusing a field outside its type's fiche with 400 field_outside_fiche", async () => {
      // Arrange
      await createInProject(projectId, { type: "dev", title: "Export" });

      // Act
      const edited = await tool("update_ticket", { ticketId: 1, title: "Export CSV", fields: { description: "Les écritures du mois." } });
      const outside = await tool("update_ticket", { ticketId: 1, fields: { steps: "1. Ouvrir" } });

      // Assert
      expect(edited.status).toBe(200);
      expect(edited.body).toEqual({ id: 1, status: "new", title: "Export CSV", stall: null });
      const ticket = await whole(1);
      expect(ticket).toMatchObject({ title: "Export CSV", fields: { description: "Les écritures du mois." }, isStatusManual: false });
      expect(historyOf(ticket)).toEqual([["created", null, "new"], ["edited", null, null]]);
      expect([outside.status, codeOf(outside)]).toEqual([400, "field_outside_fiche"]);
    });

    it("accepts a never-handed idea, a status set by hand that makes it a dev, and archives a handed ticket", async () => {
      // Arrange
      await createInProject(projectId, { type: "idea", title: "Thème sombre", fields: { text: "Pour le soir." } });
      await createInProject(projectId, { type: "dev", title: "Export" });
      await tool("launch_ticket", { ticketId: 2 }).expect(200);

      // Act
      const accepted = await tool("update_ticket", { ticketId: 1, status: "accepted" });
      const archived = await tool("update_ticket", { ticketId: 2, status: "archived" });

      // Assert
      expect([accepted.status, archived.status]).toEqual([200, 200]);
      const idea = await whole(1);
      expect(idea).toMatchObject({ type: "dev", status: "accepted", isStatusManual: true });
      expect(historyOf(idea).slice(1)).toEqual([["type", "idea", "dev"], ["status", "new", "accepted"]]);
      expect(await whole(2)).toMatchObject({ status: "archived", isStatusManual: true });
    });

    it("moves a ticket as the person's drag does, without the question, refusing « Review » and the retired statuses with their reason (`ticket` BR-23, BR-29)", async () => {
      // Arrange: #1 handed, #2 landed.
      await createInProject(projectId, { type: "dev", title: "Export" });
      await createInProject(projectId, { type: "dev", title: "Import" });
      await tool("launch_ticket", { ticketId: 1 }).expect(200);
      editStored(root, 2, { status: "done", landed: { sha: "abc1234", at: "2026-12-10T09:00:00.000Z" } });

      // Act
      const ready = await tool("update_ticket", { ticketId: 1, status: "ready" });
      const review = await tool("update_ticket", { ticketId: 1, status: "review" });
      const moves = [];
      for (const status of ["done", "accepted", "framing"]) moves.push({ res: await tool("update_ticket", { ticketId: 1, status }), ticket: await whole(1) });
      const landed = await tool("update_ticket", { ticketId: 2, status: "archived" });

      // Assert
      expect([ready.status, (ready.body as { code: string }).code]).toEqual([409, "status_retired"]);
      expect([review.status, (review.body as { code: string }).code]).toEqual([409, "step_follows_session"]);
      for (const [i, status] of ["done", "accepted", "framing"].entries()) expect([moves[i]?.res.status, (moves[i]?.res.body as { status: string }).status]).toEqual([200, status]);
      expect(moves[0]?.ticket).toMatchObject({ deliveredAt: ctx.clock.now().toISOString() });
      expect(moves[1]?.ticket).toMatchObject({ isStatusManual: true, handedAt: null, deliveredAt: null });
      expect(historyOf(moves[2]?.ticket).filter(([kind]) => kind === "status" || kind === "launched").slice(-3)).toEqual([["status", "framing", "done"], ["status", "done", "accepted"], ["launched", "accepted", "framing"]]);
      expect(landed.status).toBe(200);
      expect(await whole(2)).toMatchObject({ status: "archived", isStatusManual: true });
    });

    it("keeps « Livré » set by hand on a handed ticket through the next reads", async () => {
      // Arrange: #1 handed, then stalled.
      await createInProject(projectId, { type: "dev", title: "Export" });
      await tool("launch_ticket", { ticketId: 1 }).expect(200);
      ctx.clock.set(new Date(ctx.clock.now().getTime() + STALL_MS).toISOString());

      // Act
      await tool("update_ticket", { ticketId: 1, status: "done" }).expect(200);
      await list();
      const read = await list({ status: ["done"] });

      // Assert
      expect(read.map((t) => [t.id, t.status])).toEqual([[1, "done"]]);
    });

    it("keeps archived a bug-list ticket the dev agent archived, whatever its bug says after", async () => {
      // Arrange: Selo Ops' own project, its dev agent the caller.
      const seloOps = slash(ctx.code.repo(BUG_MONITOR_ROOT));
      ctx.seed.project(buildProjectFile({ root: seloOps, manifest: { name: "selo-ops" } }));
      await createAppSettingsRepository(ctx.db).write("devAgents", { [rootKeyOf(seloOps)]: { sessionId: ORCHESTRATOR_ID, predecessors: [] } });
      const bug = buildBug({ id: "20261117-090000-1", status: "open" });
      ctx.bugs.write(`${bug.id}.json`, bug);
      await list();

      // Act
      await tool("update_ticket", { ticketId: 1, status: "archived" }).expect(200);
      ctx.bugs.write(`${bug.id}.json`, { ...bug, status: "launched" });
      const after = await list({ status: ["archived", "building"] });

      // Assert
      expect(after.map((t) => [t.id, t.status])).toEqual([[1, "archived"]]);
      expect((ctx.bugs.read(`${bug.id}.json`) as { status: string }).status).toBe("launched");
    });

    it("refuses a created ticket's field outside its type's fiche with 400 field_outside_fiche, writing nothing", async () => {
      // Act
      const res = await tool("create_ticket", { type: "dev", title: "Export", fields: { steps: "1. Ouvrir" } });

      // Assert
      expect([res.status, codeOf(res)]).toEqual([400, "field_outside_fiche"]);
      expect(await list()).toEqual([]);
    });

    it("answers a move to the status it reads with the ticket as it is, with no status entry in its history", async () => {
      // Arrange
      await createInProject(projectId, { type: "dev", title: "Export" });

      // Act
      const res = await tool("update_ticket", { ticketId: 1, status: "new" });

      // Assert
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ status: "new" });
      expect(historyOf(await whole(1))).toEqual([["created", null, "new"]]);
    });

    it("answers « Cadrage » for a launched ticket that does not stall with the ticket as it is, never relaunching it", async () => {
      // Arrange
      await createInProject(projectId, { type: "dev", title: "Export" });
      await tool("launch_ticket", { ticketId: 1 }).expect(200);

      // Act
      const res = await tool("update_ticket", { ticketId: 1, status: "framing" });

      // Assert
      expect([res.status, (res.body as { status: string }).status]).toEqual([200, "framing"]);
      expect(historyOf(await whole(1)).filter(([kind]) => kind === "launched")).toHaveLength(1);
    });

    it("records a replayed move once in the history", async () => {
      // Arrange
      await createInProject(projectId, { type: "dev", title: "Export" });

      // Act
      await tool("update_ticket", { ticketId: 1, status: "archived" }).expect(200);
      const replayed = await tool("update_ticket", { ticketId: 1, status: "archived" });

      // Assert
      expect(replayed.status).toBe(200);
      expect(historyOf(await whole(1))).toEqual([["created", null, "new"], ["status", "new", "archived"]]);
    });

    it("moves a never-handed archived ticket back to « Accepté »", async () => {
      // Arrange
      await createInProject(projectId, { type: "dev", title: "Export" });
      await tool("update_ticket", { ticketId: 1, status: "archived" }).expect(200);

      // Act
      const res = await tool("update_ticket", { ticketId: 1, status: "accepted" });

      // Assert
      expect(res.status).toBe(200);
      expect(await whole(1)).toMatchObject({ status: "accepted", isStatusManual: true });
    });

    it("archives a « Prêt à merger » ticket, landed or not", async () => {
      // Arrange: #1 ready, #2 ready with its landing recorded.
      await createInProject(projectId, { type: "dev", title: "Export" });
      await createInProject(projectId, { type: "dev", title: "Import" });
      const handedAt = ctx.clock.now().toISOString();
      editStored(root, 1, { status: "ready", handedAt });
      editStored(root, 2, { status: "ready", handedAt, landed: { sha: "abc1234", at: handedAt } });

      // Act
      const ready = await tool("update_ticket", { ticketId: 1, status: "archived" });
      const landed = await tool("update_ticket", { ticketId: 2, status: "archived" });

      // Assert
      expect(ready.status).toBe(200);
      expect(landed.status).toBe(200);
      expect(await whole(1)).toMatchObject({ status: "archived", isStatusManual: true });
      expect(await whole(2)).toMatchObject({ status: "archived", isStatusManual: true });
    });

    it("names the other project whose dev agent got a bug's fix launched from the board", async () => {
      // Arrange: Selo Ops' own project, its dev agent the caller; the bug's defect in ledger-api, whose dev agent is another.
      const seloOps = slash(ctx.code.repo(BUG_MONITOR_ROOT));
      ctx.seed.project(buildProjectFile({ root: seloOps, manifest: { name: "selo-ops" } }));
      const ownId = rootKeyOf(seloOps);
      await createAppSettingsRepository(ctx.db).write("devAgents", { [ownId]: { sessionId: ORCHESTRATOR_ID, predecessors: [] }, [projectId]: { sessionId: OTHER_ORCHESTRATOR_ID, predecessors: [] } });
      const bug = buildBug({ id: "20261117-090000-1", status: "open", fixProjectId: projectId });
      ctx.bugs.write(`${bug.id}.json`, bug);
      await list();

      // Act
      const res = await tool("launch_ticket", { ticketId: 1 });

      // Assert
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ status: "framing", handedToProjectId: projectId });
      expect((await queued())[OTHER_ORCHESTRATOR_ID]).toEqual([{ work: expect.objectContaining({ ticketId: 1, originProjectId: ownId }) as unknown }]);
      expect((await queued())[ORCHESTRATOR_ID]).toBeUndefined();
    });

    it("launches a ticket, handed to the dev agent as its work, then refuses it again with 409 already_launched", async () => {
      // Arrange
      await createInProject(projectId, { type: "dev", title: "Export", fields: { description: "Les écritures." } });

      // Act
      const launched = await tool("launch_ticket", { ticketId: 1, launch: { lane: "fastlane" } }, PREDECESSOR_ID);
      const again = await tool("launch_ticket", { ticketId: 1 });

      // Assert
      expect(launched.status).toBe(200);
      expect(launched.body).toEqual({ id: 1, status: "framing", title: "Export", stall: null, handedToProjectId: null });
      expect(await whole(1)).toMatchObject({ status: "framing", sessionId: null });
      expect((await queued())[ORCHESTRATOR_ID]).toEqual([{ work: expect.objectContaining({ ticketId: 1, launch: { lane: "fastlane" } }) as unknown }]);
      expect([again.status, codeOf(again)]).toEqual([409, "already_launched"]);
    });

    it("never reaches another project's ticket: its number read in the caller's own project, the other file untouched", async () => {
      // Arrange
      const other = slash(ctx.code.repo("billing-web"));
      ctx.seed.project(buildProjectFile({ root: other }));
      await createInProject(rootKeyOf(other), { type: "dev", title: "Total faux" });
      const before = readFileSync(ticketsFile(other), "utf8");

      // Act
      const responses = [await tool("update_ticket", { ticketId: 1, status: "archived" }), await tool("launch_ticket", { ticketId: 1 })];

      // Assert
      for (const res of responses) expect(res.status).toBe(404);
      expect(readFileSync(ticketsFile(other), "utf8")).toBe(before);
      expect(await queued()).toEqual({});
    });

    it("deletes a ticket as its route does, its number never given again, then refuses it with 404", async () => {
      // Arrange
      await createInProject(projectId, { type: "dev", title: "Export" });

      // Act
      const res = await tool("delete_ticket", { ticketId: 1 });
      const again = await tool("delete_ticket", { ticketId: 1 });
      const next = await tool("create_ticket", { type: "dev", title: "Import" });

      // Assert
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ isDone: true });
      expect(again.status).toBe(404);
      expect(next.body).toMatchObject({ id: 2 });
    });

    it("deepens an idea through Selo Ops' research, recorded on it, and is refused as its route with the CLI mode off", async () => {
      // Arrange
      await createInProject(projectId, { type: "idea", title: "Thème sombre", fields: { text: "Pour le soir." } });

      // Act
      const res = await tool("research_ticket", { ticketId: 1 });
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: false } }).expect(200);
      const off = await tool("research_ticket", { ticketId: 1 });
      const route = await request(ctx.app).post(`/v1/projects/${projectId}/tickets/1/research`);

      // Assert
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ id: 1, researchSessionId: LAUNCHED_SESSION_ID });
      expect(ctx.launches[0]?.command).toContain("Thème sombre");
      expect([off.status, codeOf(off)]).toEqual([route.status, codeOf(route)]);
      expect(off.status).toBe(409);
    });
  });

  // `dev-agent` BR-17: the project's « File de merge », its dev agent's alone.
  describe("merge tools", () => {
    const WORKTREE = "tag-filter";
    const OTHER = "size-guide";
    const LAND_ID = "6a2f9c41-8d3e-4b57-a1c0-9e8d7f6b5a43";
    const pathOf = (name: string) => `${root}/.claude/worktrees/${name}`;
    const entry = (name: string, rec: Record<string, unknown> = {}) => {
      mkdirSync(join(root, ".git", "worktrees", name), { recursive: true });
      writeFileSync(join(root, ".git", "worktrees", name, "gitdir"), `${pathOf(name)}/.git\n`);
      mkdirSync(join(root, ".git", "selo", "landings"), { recursive: true });
      const e = { worktree: name, path: pathOf(name), branch: name, baseBranch: "main", sha: "a1b2c3d", subject: `feat(home): ${name}`, body: "", files: ["src/a.ts"], changelog: null, blueprint: null, readyAt: "2026-01-01T10:00:00.000Z", status: "ready", reason: null, ...rec };
      writeFileSync(join(root, ".git", "selo", "landings", `${name}.json`), JSON.stringify(e));
    };
    const landings = async (caller = ORCHESTRATOR_ID) => toolLandingsSchema.parse((await as(caller).get("/v1/agent-tools/list_landings").expect(200)).body);
    const bodies: Record<string, object> = { land: { worktrees: [WORKTREE] }, remove_landing: { worktree: WORKTREE }, archive_merged_sessions: {}, clean_worktrees: {} };

    beforeEach(async () => {
      await recordDevAgent(ORCHESTRATOR_ID, [PREDECESSOR_ID]);
    });

    it.each(MERGE_TOOLS)("refuses %s not_dev_agent to a plain orchestrator, a child and a call with no session, landing and removing nothing", async (name) => {
      // Arrange
      entry(WORKTREE);
      await session(CHILD_ID, "turn-ended", ORCHESTRATOR_ID);

      // Act
      const responses = [];
      for (const caller of [OTHER_ORCHESTRATOR_ID, CHILD_ID, null]) responses.push(name === "list_landings" ? await as(caller).get(`/v1/agent-tools/${name}`) : await as(caller).post(`/v1/agent-tools/${name}`, bodies[name] ?? {}));

      // Assert
      for (const res of responses) expect([res.status, codeOf(res)]).toEqual([403, "not_dev_agent"]);
      expect(ctx.launches).toEqual([]);
      expect((await landings()).entries.map((e) => e.worktree)).toEqual([WORKTREE]);
    });

    it("keeps another project's dev agent on its own queue: it sees none of this one's entries and cannot land them", async () => {
      // Arrange
      entry(WORKTREE);
      const other = slash(ctx.code.repo("billing-web"));
      ctx.seed.project(buildProjectFile({ root: other }));
      await createAppSettingsRepository(ctx.db).write("devAgents", { [projectId]: { sessionId: ORCHESTRATOR_ID, predecessors: [] }, [rootKeyOf(other)]: { sessionId: OTHER_ORCHESTRATOR_ID, predecessors: [] } });

      // Act
      const view = await landings(OTHER_ORCHESTRATOR_ID);
      const res = await as(OTHER_ORCHESTRATOR_ID).post("/v1/agent-tools/land", { worktrees: [WORKTREE] });

      // Assert
      expect(view.entries).toEqual([]);
      expect(res.status).toBe(404);
      expect(ctx.launches).toEqual([]);
    });

    it("reads the queue as the landing route does, with each entry's ticket and the merged sessions' count", async () => {
      // Arrange
      entry(WORKTREE);
      const route = (await request(ctx.app).get(`/v1/projects/${projectId}/landings`).expect(200)).body as { entries: { files: string[]; body: string }[] };

      // Act
      const view = await landings(PREDECESSOR_ID);

      // Assert
      expect(view).toEqual({ ...route, entries: route.entries.map((e) => ({ ...e, files: undefined, body: undefined, ticketId: null })), mergedSessionCount: 0 });
      expect(view.entries.map((e) => [e.worktree, e.status])).toEqual([[WORKTREE, "ready"]]);
      const [raw] = ((await as(ORCHESTRATOR_ID).get("/v1/agent-tools/list_landings").expect(200)).body as { entries: object[] }).entries;
      expect(raw).not.toHaveProperty("files");
      expect(raw).not.toHaveProperty("body");
    });

    // `project` BR-20: the dev agent never lands an entry « Retenu » by its review (nor Selo Ops: below).
    it("refuses landing_held for an entry whose review waits, served isHeld in list_landings, nothing launched", async () => {
      // Arrange
      entry(WORKTREE, { review: { kind: "code", reason: "migration", points: [] } });

      // Act
      const res = await as(ORCHESTRATOR_ID).post("/v1/agent-tools/land", { worktrees: [WORKTREE] });

      // Assert
      expect([res.status, codeOf(res)]).toEqual([409, "landing_held"]);
      expect((await landings()).entries).toEqual([expect.objectContaining({ worktree: WORKTREE, isHeld: true })]);
      expect(ctx.launches).toEqual([]);
    });

    // `project` BR-65: the person alone can trust.
    it("refuses folder_not_trusted for a landing in a checkout Claude Code does not trust, nothing launched nor trusted", async () => {
      // Arrange
      entry(WORKTREE);
      ctx.trust.write({ projects: {} });

      // Act
      const res = await as(ORCHESTRATOR_ID).post("/v1/agent-tools/land", { worktrees: [WORKTREE] });

      // Assert
      expect([res.status, codeOf(res)]).toEqual([409, "folder_not_trusted"]);
      expect((await landings()).entries.map((e) => [e.worktree, e.status])).toEqual([[WORKTREE, "ready"]]);
      expect(ctx.launches).toEqual([]);
      expect(ctx.trust.read()).toEqual({ projects: {} });
    });

    // `project` BR-56: nor one waiting for its test.
    it("refuses landing_awaiting_test for an entry waiting in « File de test », served so in list_landings, nothing launched", async () => {
      // Arrange
      entry(WORKTREE);
      mkdirSync(join(root, ".claude"), { recursive: true });
      writeFileSync(join(root, ".claude", "settings.local.json"), JSON.stringify({ env: { SELO_TEST_QUEUE: "on" } }));

      // Act
      const res = await as(ORCHESTRATOR_ID).post("/v1/agent-tools/land", { worktrees: [WORKTREE] });

      // Assert
      expect([res.status, codeOf(res)]).toEqual([409, "landing_awaiting_test"]);
      expect((await landings()).entries).toEqual([expect.objectContaining({ worktree: WORKTREE, test: expect.objectContaining({ isAwaiting: true }) as unknown })]);
      expect(ctx.launches).toEqual([]);
    });

    it("lands one worktree as its landing, then refuses another landing_running while it runs", async () => {
      // Arrange
      entry(WORKTREE);
      entry(OTHER, { sha: "e5f6a7b" });
      ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-land", sessionId: LAND_ID }));

      // Act
      const res = await tool("land", { worktrees: [WORKTREE] });
      ctx.seed.session(buildSessionFile({ sessionId: LAND_ID, root, current: buildRun({ phase: "working" }) }));
      const second = await tool("land", { worktrees: [OTHER] });

      // Assert
      expect(res.status).toBe(201);
      expect(ctx.launches[0]?.command).toBe(landingCommandOf(WORKTREE));
      expect([second.status, codeOf(second)]).toEqual([409, "landing_running"]);
      expect(ctx.launches).toHaveLength(1);
      expect(await ctx.db.select().from(sessionParents).where(eq(sessionParents.sessionId, LAND_ID))).toEqual([expect.objectContaining({ parentId: ORCHESTRATOR_ID })]);
    });

    it("lands several worktrees as one release train, oldest first", async () => {
      // Arrange
      entry(WORKTREE);
      entry(OTHER, { sha: "e5f6a7b", readyAt: "2026-01-01T09:00:00.000Z" });

      // Act
      const res = await tool("land", { worktrees: [WORKTREE, OTHER] });

      // Assert
      expect(res.status).toBe(201);
      expect(ctx.launches[0]?.command).toBe(landingCommandOf([OTHER, WORKTREE]));
    });

    it("refuses an orphan entry, an unknown worktree, a worktree twice and the quota near, as the routes do", async () => {
      // Arrange
      entry(WORKTREE);
      mkdirSync(join(root, ".git", "selo", "landings"), { recursive: true });
      writeFileSync(join(root, ".git", "selo", "landings", "gone.json"), JSON.stringify({ worktree: "gone", path: `${root}/gone`, branch: "gone", baseBranch: "main", sha: "a1b2c3d", subject: "x", readyAt: "2026-01-01T10:00:00.000Z", status: "ready" }));

      // Act
      const orphan = await tool("land", { worktrees: ["gone"] });
      const unknown = await tool("land", { worktrees: ["nope"] });
      const twice = await tool("land", { worktrees: [WORKTREE, WORKTREE] });
      ctx.clock.set("2025-12-31T00:00:00.000Z");
      ctx.answerUsage(() => Promise.resolve({ fiveHour: { utilization: 95, resetsAt: "2025-12-31T01:00:00.000Z" }, sevenDay: null }));
      const quota = await tool("land", { worktrees: [WORKTREE] });

      // Assert
      expect([orphan.status, codeOf(orphan)]).toEqual([409, "landing_orphan"]);
      expect(unknown.status).toBe(404);
      expect(twice.status).toBe(400);
      expect([quota.status, codeOf(quota)]).toEqual([409, "quota_near"]);
      expect(ctx.launches).toEqual([]);
    });

    it("removes an entry, then refuses it with 404", async () => {
      // Arrange
      entry(WORKTREE);

      // Act
      const res = await tool("remove_landing", { worktree: WORKTREE });
      const again = await tool("remove_landing", { worktree: WORKTREE });

      // Assert
      expect(res.body).toEqual({ isDone: true });
      expect((await landings()).entries).toEqual([]);
      expect(again.status).toBe(404);
    });

    it("archives the merged sessions only: an ended landing and the work it landed, works first, never a running one, a pinned one nor another project's", async () => {
      // Arrange: three landing sessions of the project, one of another, and the work the first one landed, its landing commit recorded (`session` BR-63).
      const WORK_ID = "5e1d8b30-7c2f-4a46-90bf-8d7c6e5a4f32";
      ctx.seed.session(buildSessionFile({ sessionId: WORK_ID, root, current: buildRun({ phase: "job-done" }) }));
      const RUNNING_ID = "7b3a0d52-9e4f-4c68-b2d1-0f9e8a7c6b54";
      const PINNED_ID = "8c4b1e63-0f5a-4d79-83e2-1a0f9b8d7c65";
      const ELSEWHERE_ID = "9d5c2f74-1a6b-4e8a-94f3-2b1a0c9e8d76";
      const elsewhere = slash(ctx.code.repo("billing-web"));
      ctx.seed.project(buildProjectFile({ root: elsewhere }));
      const rows = [[LAND_ID, root, "job-done"], [RUNNING_ID, root, "working"], [PINNED_ID, root, "job-done"], [ELSEWHERE_ID, elsewhere, "job-done"]] as const;
      for (const [i, [sessionId, folder, phase]] of rows.entries()) {
        ctx.seed.session(buildSessionFile({ sessionId, root: folder, current: buildRun({ phase, ...(sessionId === LAND_ID ? { commits: [{ sha: "1111111", subject: "feat(x): 0" }] } : {}) }) }));
        await createSessionLandingRepository(ctx.db).save({ sessionId, worktree: `w${String(i)}`, worktreePath: `${folder}/.claude/worktrees/w${String(i)}`, sha: `abc000${String(i)}`, landedSessionId: sessionId === LAND_ID ? WORK_ID : null, developingSessionId: null, changelog: null, subject: `feat(x): ${String(i)}`, linkedAt: ctx.clock.now() });
      }
      await createAppSettingsRepository(ctx.db).write("notifyChoice", { states: [], flagged: [PINNED_ID], notify: [], projects: {} });

      // Act
      const before = (await landings()).mergedSessionCount;
      const res = await tool("archive_merged_sessions", {});

      // Assert
      expect(before).toBe(2);
      expect(res.body).toEqual({ archived: [WORK_ID, LAND_ID], failed: [] });
      const listed = (await request(ctx.app).get("/v1/sessions").expect(200)).body as { sessions: { id: string; isArchived: boolean }[] };
      expect(listed.sessions.filter((s) => s.isArchived).map((s) => s.id).sort()).toEqual([WORK_ID, LAND_ID].sort());
      expect((await landings()).mergedSessionCount).toBe(0);
    });

    // Works stayed listed for good: a landing's archive stops it, which hid that it had ended.
    it("archives a merged work whose landing was archived before it, so reads « Arrêtée » (`session` BR-58)", async () => {
      // Arrange
      const WORK_ID = "5e1d8b30-7c2f-4a46-90bf-8d7c6e5a4f32";
      ctx.seed.session(buildSessionFile({ sessionId: WORK_ID, root, current: buildRun({ phase: "job-done" }) }));
      ctx.seed.session(buildSessionFile({ sessionId: LAND_ID, root, current: buildRun({ phase: "job-done", commits: [{ sha: "1111111", subject: "feat(x): 0" }] }) }));
      await createSessionLinkRepository(ctx.db).saveMany([{ sessionId: LAND_ID, origin: "cli", jobId: "6a2f9c41", bridgeSessionId: null, desktopSessionId: null }]);
      await createSessionLandingRepository(ctx.db).save({ sessionId: LAND_ID, worktree: "w0", worktreePath: `${root}/.claude/worktrees/w0`, sha: "abc0000", landedSessionId: WORK_ID, developingSessionId: null, changelog: null, subject: "feat(x): 0", linkedAt: ctx.clock.now() });
      await request(ctx.app).put(`/v1/sessions/${LAND_ID}/archive`).expect(204);
      const landing = ((await request(ctx.app).get("/v1/sessions").expect(200)).body as { sessions: { id: string; state: string }[] }).sessions.find((s) => s.id === LAND_ID);

      // Act
      const res = await tool("archive_merged_sessions", {});

      // Assert
      expect(landing?.state).toBe("stopped");
      expect(res.body).toEqual({ archived: [WORK_ID], failed: [] });
    });

    it("never archives a work only removed from the queue: its landing ended with no landing commit (`session` BR-58, BR-63)", async () => {
      // Arrange: the landing ended, its work's entry gone, no commit of the entry's subject and its sha not on the base branch.
      const WORK_ID = "5e1d8b30-7c2f-4a46-90bf-8d7c6e5a4f32";
      ctx.seed.session(buildSessionFile({ sessionId: WORK_ID, root, current: buildRun({ phase: "job-done" }) }));
      ctx.seed.session(buildSessionFile({ sessionId: LAND_ID, root, current: buildRun({ phase: "job-done", commits: [] }) }));
      await createSessionLandingRepository(ctx.db).save({ sessionId: LAND_ID, worktree: "w0", worktreePath: `${root}/.claude/worktrees/w0`, sha: "abc0000", landedSessionId: WORK_ID, developingSessionId: null, changelog: null, subject: "feat(x): 0", linkedAt: ctx.clock.now() });

      // Act
      const res = await tool("archive_merged_sessions", {});

      // Assert
      expect(res.body).toEqual({ archived: [LAND_ID], failed: [] });
    });

    it("previews and removes worktrees as « Nettoyer »'s routes answer", async () => {
      // Act
      const preview = await tool("clean_worktrees", {});
      const previewRoute = await request(ctx.app).get(`/v1/projects/${projectId}/worktrees/cleanup`);
      const removal = await tool("clean_worktrees", { worktrees: [WORKTREE] });
      const removalRoute = await request(ctx.app).post(`/v1/projects/${projectId}/worktrees/cleanup`).send({ worktrees: [WORKTREE] });
      const invalid = await tool("clean_worktrees", { worktrees: ["../x"] });

      // Assert
      expect([preview.status, preview.body]).toEqual([previewRoute.status, previewRoute.body]);
      expect([removal.status, removal.body]).toEqual([removalRoute.status, removalRoute.body]);
      expect(invalid.status).toBe(400);
    });
  });

  // `session` BR-119, `settings` BR-42: the merged sessions Selo Ops archives by itself on the watch's tick.
  describe("automatic archive of the merged sessions", () => {
    const LAND_ID = "6a2f9c41-8d3e-4b57-a1c0-9e8d7f6b5a43";
    const WORK_ID = "5e1d8b30-7c2f-4a46-90bf-8d7c6e5a4f32";
    // The runs start before it (`buildRun`), one after it is a later run.
    const MERGED_AT = "2026-01-01T00:10:00.000Z";
    const AFTER_MERGE = "2026-01-01T00:20:00.000Z";
    const setting = (value: "on" | null, id = projectId) => request(ctx.app).put(`/v1/projects/${id}/settings`).send({ SELO_AUTO_ARCHIVE: value }).expect(200);
    const work = (over: Partial<ExportRun> = {}, sessionId = WORK_ID, folder = root) => {
      const file = buildSessionFile({ sessionId, root: folder, current: buildRun({ phase: "job-done", ...over }) });
      ctx.seed.session(file);
      return file;
    };
    let landed: SessionFile;
    const landingFile = () => landed;
    // The sessions as the watch reads them, their landing « Job done ».
    const listOf = async (works: string[]): Promise<Session[]> => {
      for (const id of works) work({}, id);
      await landing(works);
      return Promise.all([...works, LAND_ID].map(async (id) => (await request(ctx.app).get(`/v1/sessions/${id}`).expect(200)).body as Session));
    };
    // A landing of `works`, each « Mergé » unless its session is in `unmerged` (gone from the queue with no landing commit).
    const landing = async (works: string[], { over = {}, unmerged = [], sessionId = LAND_ID, folder = root }: { over?: Partial<ExportRun>; unmerged?: string[]; sessionId?: string; folder?: string } = {}) => {
      const commits = works.filter((id) => !unmerged.includes(id)).map((id, i) => ({ sha: `111111${String(i)}`, subject: `feat(x): ${id}`, at: MERGED_AT }));
      landed = work({ commits, ...over }, sessionId, folder);
      for (const id of works) {
        await createSessionLandingRepository(ctx.db).save({ sessionId, worktree: `w-${id}`, worktreePath: `${folder}/.claude/worktrees/w-${id}`, sha: "abc0000", landedSessionId: id, developingSessionId: null, changelog: null, subject: `feat(x): ${id}`, linkedAt: ctx.clock.now() });
      }
    };
    const archived = async () => (await ctx.db.select().from(sessionArchives)).map((a) => a.sessionId).sort();
    const linked = (...ids: string[]) => createSessionLinkRepository(ctx.db).saveMany(ids.map((sessionId) => ({ sessionId, origin: "cli" as const, jobId: sessionId.slice(0, 8), bridgeSessionId: null, desktopSessionId: null })));
    const consult = (id: string, runId: string) => request(ctx.app).put(`/v1/sessions/${id}/consulted`).send({ runId }).expect(204);
    const laterRun = (file: SessionFile, over: Partial<ExportRun> = {}) => {
      const run = buildRun({ phase: "job-done", since: AFTER_MERGE, updatedAt: AFTER_MERGE, ...over });
      ctx.seed.session({ ...file, current: run, runs: [file.current!, run] });
      return run;
    };
    const queued = (id: string) => createAppSettingsRepository(ctx.db).write("queuedReplies", { [id]: [{ id: "0b9d6f2e-3c1a-4e57-8a0f-6d2b9c4e1a73", prompt: "Et le filtre ?", attachments: [], queuedAt: ctx.clock.now().toISOString() }] });

    it("archives a landing and the work it merged, never consulted, once the setting is on, and nothing while it is off", async () => {
      // Arrange
      work();
      await landing([WORK_ID]);
      const watch = ctx.watch();

      // Act
      await watch.tick();
      const off = await archived();
      await setting("on");
      await watch.tick();

      // Assert
      expect(off).toEqual([]);
      expect(await archived()).toEqual([WORK_ID, LAND_ID].sort());
    });

    it("leaves another project's merged sessions listed", async () => {
      // Arrange
      const elsewhere = slash(ctx.code.repo("billing-web"));
      ctx.seed.project(buildProjectFile({ root: elsewhere }));
      work({}, WORK_ID, elsewhere);
      await landing([WORK_ID], { folder: elsewhere });
      await setting("on");

      // Act
      await ctx.watch().tick();

      // Assert
      expect(await archived()).toEqual([]);
    });

    it.each(["working", "awaiting-answer", "stopped"] as const)("leaves a merged session « %s » listed", async (phase) => {
      // Arrange
      work({ phase });
      await landing([WORK_ID]);
      await setting("on");

      // Act
      await ctx.watch().tick();

      // Assert
      expect(await archived()).toEqual([LAND_ID]);
    });

    it("leaves a pinned session, a dev agent and an orchestrator listed", async () => {
      // Arrange
      const PINNED_ID = "8c4b1e63-0f5a-4d79-83e2-1a0f9b8d7c65";
      await recordDevAgent(ORCHESTRATOR_ID, []);
      const works = [PINNED_ID, ORCHESTRATOR_ID, OTHER_ORCHESTRATOR_ID];
      for (const id of works) work({}, id);
      await landing(works);
      await createAppSettingsRepository(ctx.db).write("notifyChoice", { states: [], flagged: [PINNED_ID], notify: [], projects: {} });
      await setting("on");

      // Act
      await ctx.watch().tick();

      // Assert
      expect(await archived()).toEqual([LAND_ID]);
    });

    it("leaves a landing listed while one of its works is not merged, and that work with it", async () => {
      // Arrange
      work();
      work({}, FREE_ID);
      await landing([WORK_ID, FREE_ID], { unmerged: [FREE_ID] });
      await setting("on");

      // Act
      await ctx.watch().tick();

      // Assert
      expect(await archived()).toEqual([WORK_ID]);
    });

    it("leaves a landing still running, and its work, listed", async () => {
      // Arrange
      work();
      await landing([WORK_ID], { over: { phase: "working" } });
      await setting("on");

      // Act
      await ctx.watch().tick();

      // Assert
      expect(await archived()).toEqual([]);
    });

    it("leaves a merged session listed while a child its launch named is not archived", async () => {
      // Arrange
      work();
      await landing([WORK_ID]);
      await session(CHILD_ID, "working", WORK_ID);
      await setting("on");

      // Act
      await ctx.watch().tick();

      // Assert
      expect(await archived()).toEqual([LAND_ID]);
    });

    it("never archives again a session the person unarchived, until a new run of it ends and is consulted", async () => {
      // Arrange
      const file = work();
      await landing([WORK_ID]);
      await setting("on");
      const watch = ctx.watch();
      await watch.tick();
      await request(ctx.app).delete(`/v1/sessions/${WORK_ID}/archive`).expect(204);

      // Act
      await consult(WORK_ID, file.current!.id);
      await watch.tick();
      await ctx.restartedWatch().tick();
      const unarchived = await archived();
      const next = laterRun(file);
      await watch.tick();
      const unread = await archived();
      await consult(WORK_ID, next.id);
      await watch.tick();

      // Assert
      expect(unarchived).toEqual([LAND_ID]);
      expect(unread).toEqual([LAND_ID]);
      expect(await archived()).toEqual([WORK_ID, LAND_ID].sort());
    });

    it("leaves a landing the person unarchived listed, across a restart, its work archived still", async () => {
      // Arrange: with its CLI link, the archive stopped it; the work, at work, had not followed.
      const file = work({ phase: "working" });
      await landing([WORK_ID]);
      await linked(LAND_ID);
      await setting("on");
      const watch = ctx.watch();
      await watch.tick();
      const first = await archived();
      await request(ctx.app).delete(`/v1/sessions/${LAND_ID}/archive`).expect(204);
      ctx.seed.session({ ...file, current: { ...file.current!, phase: "job-done" }, runs: [] });

      // Act
      await watch.tick();
      await ctx.restartedWatch().tick();

      // Assert
      expect(first).toEqual([LAND_ID]);
      expect(ctx.stops).toEqual([LAND_ID.slice(0, 8)]);
      expect(await archived()).toEqual([WORK_ID]);
    });

    it("archives, once consulted, a new run of a session archived and never unarchived", async () => {
      // Arrange
      const file = work();
      await landing([WORK_ID]);
      await setting("on");
      const watch = ctx.watch();
      await watch.tick();
      const next = laterRun(file);

      // Act
      await watch.tick();
      const unread = (await ctx.db.select().from(sessionArchives)).find((a) => a.sessionId === WORK_ID)?.runId;
      await consult(WORK_ID, next.id);
      await watch.tick();

      // Assert
      expect(unread).toBe(file.current!.id);
      expect((await ctx.db.select().from(sessionArchives)).find((a) => a.sessionId === WORK_ID)?.runId).toBe(next.id);
    });

    it("leaves listed until consulted a session the person wrote to since its merge, in a new run or in the same one", async () => {
      // Arrange: the landing answers in a new run, the work in its own.
      const prompts = [MERGED_AT, AFTER_MERGE].map((at) => ({ at, calls: 1, tokens: { input: 1, cacheRead: 0, cacheWrite: 0, output: 1 } }));
      const file = work({ usage: buildRunUsage({ prompts }) });
      await landing([WORK_ID]);
      const land = laterRun(landingFile());
      await setting("on");
      const watch = ctx.watch();

      // Act
      await watch.tick();
      const unread = await archived();
      await consult(WORK_ID, file.current!.id);
      await consult(LAND_ID, land.id);
      await watch.tick();

      // Assert
      expect(unread).toEqual([]);
      expect(await archived()).toEqual([WORK_ID, LAND_ID].sort());
    });

    it("leaves listed until consulted a session whose merge has no known time", async () => {
      // Arrange
      work();
      await landing([WORK_ID], { over: { commits: [{ sha: "1111110", subject: `feat(x): ${WORK_ID}` }] } });
      await setting("on");

      // Act
      await ctx.watch().tick();

      // Assert
      expect(await archived()).toEqual([]);
    });

    it("archives a work and a landing « Tour terminé »", async () => {
      // Arrange
      work({ phase: "turn-ended" });
      await landing([WORK_ID], { over: { phase: "turn-ended" } });
      await setting("on");

      // Act
      await ctx.watch().tick();

      // Assert
      expect(await archived()).toEqual([WORK_ID, LAND_ID].sort());
    });

    it.each(["working", "stopped"] as const)("leaves listed the work of a landing archived « %s », its run never ended", async (phase) => {
      // Arrange
      work();
      await landing([WORK_ID], { over: { phase } });
      await linked(LAND_ID);
      await request(ctx.app).put(`/v1/sessions/${LAND_ID}/archive`).expect(204);
      await setting("on");

      // Act
      await ctx.watch().tick();
      await recordDevAgent(ORCHESTRATOR_ID, []);
      const byHand = await tool("archive_merged_sessions", {});

      // Assert
      expect(await archived()).toEqual([LAND_ID]);
      expect(byHand.body).toEqual({ archived: [], failed: [] });
    });

    it("leaves listed a session holding a queued message, the message kept while the quota holds it", async () => {
      // Arrange
      work();
      await landing([WORK_ID]);
      await linked(WORK_ID);
      await setting("on");
      await queued(WORK_ID);
      ctx.clock.set("2025-12-31T00:00:00.000Z");
      ctx.answerUsage(() => Promise.resolve({ fiveHour: { utilization: 95, resetsAt: "2025-12-31T01:00:00.000Z" }, sevenDay: null }));

      // Act
      await ctx.watch().tick();

      // Assert
      expect(ctx.resumes).toEqual([]);
      expect(await archived()).toEqual([LAND_ID]);
      expect(await createAppSettingsRepository(ctx.db).read("queuedReplies")).toHaveProperty(WORK_ID);
    });

    it("never archives a session whose queued message leaves on that same tick", async () => {
      // Arrange
      work();
      await landing([WORK_ID]);
      await linked(WORK_ID);
      await setting("on");
      await queued(WORK_ID);
      const watch = ctx.watch();

      // Act
      await watch.tick();
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
      await watch.tick();

      // Assert
      expect(ctx.resumes[0]).toMatchObject({ sessionId: WORK_ID });
      expect(await archived()).toEqual([LAND_ID]);
    });

    it.each([
      ["went back to work on the same run", (file: SessionFile) => ctx.seed.session({ ...file, current: { ...file.current!, phase: "working" }, runs: [] })],
      ["started a new run", (file: SessionFile) => void laterRun(file)],
      ["was pinned", (file: SessionFile) => createAppSettingsRepository(ctx.db).write("notifyChoice", { states: [], flagged: [file.sessionId], notify: [], projects: {} })],
    ])("leaves listed a session that %s while the one before it was archived", async (_how, change) => {
      // Arrange: whichever goes first, its stop changes the other.
      const files = [work(), work({}, FREE_ID)];
      await landing([WORK_ID, FREE_ID]);
      await linked(WORK_ID, FREE_ID);
      await setting("on");
      ctx.answerStop(async () => {
        if (ctx.stops.length === 1) await change(files.find((f) => !ctx.stops[0]!.startsWith(f.sessionId.slice(0, 8)))!);
      });

      // Act
      await ctx.watch().tick();

      // Assert
      const first = files.find((f) => ctx.stops[0]!.startsWith(f.sessionId.slice(0, 8)))!.sessionId;
      expect(ctx.stops).toHaveLength(1);
      expect(await archived()).toEqual([first, LAND_ID].sort());
    });

    it("leaves listed a session with another work not merged (`session` BR-117), and one whose launched review is open (BR-110)", async () => {
      // Arrange
      const merged = (await listOf([WORK_ID, FREE_ID]));

      // Act
      const ids = (over: Partial<Session>) => autoArchivedOf(merged.map((s) => (s.id === WORK_ID ? { ...s, ...over } : s)), new Set(), new Map()).map((s) => s.id).sort();

      // Assert
      const review = { failure: null, detail: null, fileCount: 1, isMerged: true, followUpId: null, at: MERGED_AT };
      expect(ids({})).toEqual([WORK_ID, FREE_ID, LAND_ID].sort());
      for (const pendingWork of ["open", "ended"] as const) expect(ids({ pendingWork })).toEqual([FREE_ID, LAND_ID].sort());
      for (const state of ["preparing", "ready", "failed"] as const) expect(ids({ launchedReview: { ...review, state } })).toEqual([FREE_ID, LAND_ID].sort());
      expect(ids({ launchedReview: { ...review, state: "sent" } })).toEqual([WORK_ID, FREE_ID, LAND_ID].sort());
    });

    it("reads an unreadable settings file as off", async () => {
      // Arrange
      work();
      await landing([WORK_ID]);
      mkdirSync(join(root, ".claude"), { recursive: true });
      writeFileSync(join(root, ".claude", "settings.local.json"), '{ "env": { "SELO_AUTO_ARCHIVE": "on" ');

      // Act
      await ctx.watch().tick();

      // Assert
      expect(await archived()).toEqual([]);
    });

    it("gives the work chained after a session to its dev agent before archiving it (`session` BR-71)", async () => {
      // Arrange
      await recordDevAgent(ORCHESTRATOR_ID, []);
      await session(ORCHESTRATOR_ID, "working");
      const file = work({ phase: "working" });
      await createSessionParentRepository(ctx.db).save({ sessionId: WORK_ID, parentId: ORCHESTRATOR_ID, how: "named", linkedAt: ctx.clock.now() });
      await landing([WORK_ID]);
      await setting("on");
      const watch = ctx.watch();
      await watch.tick();
      await tool("chain_after", { childId: WORK_ID, work: "Ajoute le filtre" }).expect(200);

      // Act
      ctx.seed.session({ ...file, current: { ...file.current!, phase: "job-done" }, runs: [] });
      await watch.tick();

      // Assert
      const queue = (await createAppSettingsRepository(ctx.db).read("orchestratorEvents")) as Record<string, object[]>;
      expect(queue[ORCHESTRATOR_ID]).toContainEqual(expect.objectContaining({ sessionId: WORK_ID, state: "job-done", chained: ["Ajoute le filtre"] }));
      expect(await archived()).toContain(WORK_ID);
    });

    it("leaves listed a session whose stop fails, never tried again on that run, the others archived", async () => {
      // Arrange
      work();
      await landing([WORK_ID]);
      await createSessionLinkRepository(ctx.db).saveMany([{ sessionId: WORK_ID, origin: "cli", jobId: "5e1d8b30", bridgeSessionId: null, desktopSessionId: null }]);
      ctx.answerStop(() => Promise.reject(new StopError("stop-failed", "No background session")));
      const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
      await setting("on");
      const watch = ctx.watch();

      // Act
      await watch.tick();
      await watch.tick();

      // Assert
      expect(await archived()).toEqual([LAND_ID]);
      expect(ctx.stops).toHaveLength(1);
      error.mockRestore();
    });
  });

  // `settings` BR-35: Selo Ops' own landings while the project's « Merge » is « Seul quand rien n'attend ».
  describe("automatic landing", () => {
    const LAND_ID = "7b3a0d52-9e4f-4c68-b2d1-0f9e8a7c6b54";
    const pathOf = (name: string) => `${root}/.claude/worktrees/${name}`;
    const entry = (name: string, rec: Record<string, unknown> = {}) => {
      mkdirSync(join(root, ".git", "worktrees", name), { recursive: true });
      writeFileSync(join(root, ".git", "worktrees", name, "gitdir"), `${pathOf(name)}/.git\n`);
      mkdirSync(join(root, ".git", "selo", "landings"), { recursive: true });
      const e = { worktree: name, path: pathOf(name), branch: name, baseBranch: "main", sha: "a1b2c3d", subject: `feat(home): ${name}`, body: "", files: ["src/a.ts"], changelog: null, blueprint: null, readyAt: "2026-01-01T10:00:00.000Z", status: "ready", reason: null, ...rec };
      writeFileSync(join(root, ".git", "selo", "landings", `${name}.json`), JSON.stringify(e));
    };
    const merge = (value: string) => request(ctx.app).put(`/v1/projects/${projectId}/settings`).send({ SELO_MERGE: value }).expect(200);
    // The export is read once per turn of the event loop: a session file written after a read is seen on the next one.
    const nextTurn = () => new Promise((resolve) => setImmediate(resolve));

    it("lands the oldest « Prêt » entry, not orphan, whatever session made it", async () => {
      // Arrange
      await merge("auto");
      entry("newer", { sha: "e5f6a7b", readyAt: "2026-01-02T10:00:00.000Z" });
      entry("older", { readyAt: "2026-01-01T09:00:00.000Z" });
      entry("failed", { sha: "c3d4e5f", readyAt: "2025-12-31T10:00:00.000Z", status: "failed", reason: "conflict" });
      mkdirSync(join(root, ".git", "selo", "landings"), { recursive: true });
      writeFileSync(join(root, ".git", "selo", "landings", "gone.json"), JSON.stringify({ worktree: "gone", path: `${root}/gone`, branch: "gone", baseBranch: "main", sha: "a1b2c3d", subject: "x", readyAt: "2025-12-30T10:00:00.000Z", status: "ready" }));

      // Act
      await ctx.app.autoLanding().tick();

      // Assert
      expect(ctx.launches.map((l) => l.command)).toEqual([landingCommandOf("older")]);
    });

    // `project` BR-20: a work « Retenu » by its review never lands, nor blocks the queue behind it.
    it("skips an entry held by its review, landing the next one", async () => {
      // Arrange
      await merge("auto");
      entry("held", { readyAt: "2026-01-01T08:00:00.000Z", review: { kind: "functional+code", reason: "touches the schema", points: [] } });
      entry("older", { sha: "e5f6a7b", readyAt: "2026-01-01T09:00:00.000Z" });

      // Act
      await ctx.app.autoLanding().tick();

      // Assert
      expect(ctx.launches.map((l) => l.command)).toEqual([landingCommandOf("older")]);
    });

    it("lands nothing while its only « Prêt » entry is held by its review", async () => {
      // Arrange
      await merge("auto");
      entry("held", { review: { kind: "code", reason: "touches the rights", points: [] } });

      // Act
      await ctx.app.autoLanding().tick();

      // Assert
      expect(ctx.launches).toEqual([]);
    });

    it("starts one landing at a time: none while the project's landing runs, the next once it ended", async () => {
      // Arrange
      await merge("auto");
      entry("older", { readyAt: "2026-01-01T09:00:00.000Z" });
      entry("newer", { sha: "e5f6a7b" });
      ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-land", sessionId: LAND_ID }));
      const loop = ctx.app.autoLanding();
      await loop.tick();
      ctx.seed.session(buildSessionFile({ sessionId: LAND_ID, root, current: buildRun({ phase: "working" }) }));

      // Act
      await loop.tick();
      const whileRunning = ctx.launches.length;
      ctx.seed.session(buildSessionFile({ sessionId: LAND_ID, root, status: "ended", current: buildRun({ phase: "job-done", commits: [] }) }));
      await nextTurn();
      await loop.tick();

      // Assert
      expect(whileRunning).toBe(1);
      expect(ctx.launches.map((l) => l.command)).toEqual([landingCommandOf("older"), landingCommandOf("newer")]);
    });

    it("lands nothing under « Je le lance », the default", async () => {
      // Arrange
      entry("older");

      // Act
      await ctx.app.autoLanding().tick();
      await merge("ask");
      await ctx.app.autoLanding().tick();

      // Assert
      expect(ctx.launches).toEqual([]);
    });

    it.each([
      ["the user file's « Merge »", () => ctx.settings.write(JSON.stringify({ env: { SELO_MERGE: "auto" } }))],
      ["the former « Merge automatique »", () => createAppSettingsRepository(ctx.db).write("automerge", [projectId])],
    ])("lands under %s", async (_case, arrange) => {
      // Arrange
      entry("older");
      await arrange();

      // Act
      await ctx.app.autoLanding().tick();

      // Assert
      expect(ctx.launches).toHaveLength(1);
    });

    // A SELO_MODE auto only skips the yes: nothing changes until « Merge » is chosen.
    it.each([
      ["the user file's SELO_MODE auto", () => ctx.settings.write(JSON.stringify({ env: { SELO_MODE: "auto" } }))],
      ["the project's SELO_MODE auto", () => writeFileSync(join(root, ".claude", "settings.local.json"), JSON.stringify({ env: { SELO_MODE: "auto" } }))],
      ["the project's SELO_MODE manual over the user file's « Merge »", () => {
        ctx.settings.write(JSON.stringify({ env: { SELO_MERGE: "auto" } }));
        writeFileSync(join(root, ".claude", "settings.local.json"), JSON.stringify({ env: { SELO_MODE: "manual" } }));
      }],
    ])("lands nothing under %s alone", async (_case, arrange) => {
      // Arrange
      entry("older");
      mkdirSync(join(root, ".claude"), { recursive: true });
      arrange();

      // Act
      await ctx.app.autoLanding().tick();

      // Assert
      expect(ctx.launches).toEqual([]);
    });

    // Fails closed: an unreadable file that could decide never makes Selo Ops land.
    it.each([
      ["an unreadable project file over the user file's « Merge »", () => {
        ctx.settings.write(JSON.stringify({ env: { SELO_MERGE: "auto" } }));
        writeFileSync(join(root, ".claude", "settings.local.json"), "{ broken");
      }],
      ["an unreadable user file under the former « Merge automatique »", async () => {
        ctx.settings.write("{ broken");
        await createAppSettingsRepository(ctx.db).write("automerge", [projectId]);
      }],
    ])("lands nothing under %s", async (_case, arrange) => {
      // Arrange
      entry("older");
      mkdirSync(join(root, ".claude"), { recursive: true });
      await arrange();

      // Act
      await ctx.app.autoLanding().tick();

      // Assert
      expect(ctx.launches).toEqual([]);
    });

    it("never starts a landing again for a commit already launched", async () => {
      // Arrange
      await merge("auto");
      entry("older");
      ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-land", sessionId: LAND_ID }));
      const loop = ctx.app.autoLanding();
      await loop.tick();
      ctx.seed.session(buildSessionFile({ sessionId: LAND_ID, root, status: "ended", current: buildRun({ phase: "job-done", commits: [] }) }));
      await nextTurn();

      // Act
      await loop.tick();

      // Assert
      expect(ctx.launches).toHaveLength(1);
    });

    it("logs a refused start once, never throwing, and starts nothing", async () => {
      // Arrange
      await merge("auto");
      entry("older");
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: false } }).expect(200);
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      const loop = ctx.app.autoLanding();

      // Act
      await loop.tick();
      await loop.tick();

      // Assert
      expect(ctx.launches).toEqual([]);
      expect(warn).toHaveBeenCalledTimes(1);
      warn.mockRestore();
    });
  });
});
