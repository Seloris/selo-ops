import { eq } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { agentToolsSchema, childrenSchema, toolProjectsSchema } from "../../src/features/agent-tools/agent-tools.schema.js";
import type { BackgroundJob } from "../../src/features/launches/launches.launcher.js";
import type { ExportRun, PendingFile, SessionFile } from "../../src/features/sessions/sessions.export.js";
import { createSessionParentRepository } from "../../src/features/sessions/sessions.repository.js";
import { sessionOrchestrators, sessionParents } from "../../src/features/sessions/sessions.table.js";
import { createAppSettingsRepository } from "../../src/features/settings/settings.repository.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildPendingFile, buildProjectFile, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { createTestContext, LAUNCHED_SESSION_ID } from "../setup.js";

// `session` BR-76: the tools Selo Ops gives an orchestrator, a dev agent included, scoped to its own children (a fake
// launcher here, never `claude`).

const ORCHESTRATOR_ID = "1b7e4c2a-3d5f-4a69-8c0e-2f1a9b3c4d5e";
const OTHER_ORCHESTRATOR_ID = "2c8f5d3b-4e6a-4b7a-9d1f-3a2b0c4d5e6f";
const CHILD_ID = "5e1b9d70-2c4a-4f83-8d6e-a9f0c3b7e214";
const OTHER_CHILD_ID = "8e1d4c27-0b3a-4f65-a9d2-c7e0b5f81a46";
const FREE_ID = "aa27189d-4b1c-4e7a-9f3d-2c6e8b0d5a17";
const PREDECESSOR_ID = "3d9a6e4c-5f7b-4c8b-ae20-4b3c1d5e6f70";
const STAMP = "5e1c0d2a-7b3f-4c91-8a6e-999999999999";
const TOOLS = ["list_children", "list_projects", "launch_child", "reply_child", "answer_wait", "chain_after", "hand_off", "ask_research"];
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
        expect(t.method).toBe(t.name.startsWith("list_") ? "GET" : "POST");
        expect(t.description).not.toBe("");
      }
      expect(tools.find((t) => t.name === "launch_child")?.inputSchema).not.toHaveProperty("properties.parentSessionId");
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

      // Assert
      expect(tools).toHaveLength(TOOLS.length);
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
      chain_after: { afterSessionId: CHILD_ID, work: "Ajoute le filtre" },
      hand_off: { projectId, request: "Ajoute un export" },
      ask_research: { projectId, text: "Pourquoi ?" },
    });

    it.each(TOOLS)("refuses %s to a session that is no orchestrator", async (name) => {
      // Arrange
      await session(CHILD_ID, "turn-ended", ORCHESTRATOR_ID);

      // Act
      const res = name.startsWith("list_") ? await as(CHILD_ID).get(`/v1/agent-tools/${name}`) : await tool(name, bodies()[name] ?? {}, CHILD_ID);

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
      const { children } = childrenSchema.parse(res.body);
      expect(children).toEqual([expect.objectContaining({ id: CHILD_ID, state: "turn-ended", runId: runOf(file), isArchived: false, canReply: true, waits: [] })]);
      expect(Object.keys((res.body as { children: object[] }).children[0] ?? {}).sort()).toEqual(["canReply", "folder", "id", "isArchived", "name", "question", "recap", "request", "runId", "state", "waits"]);
    });

    it("lists the projects with their root and worktrees", async () => {
      // Act
      const { projects } = toolProjectsSchema.parse((await as(ORCHESTRATOR_ID).get("/v1/agent-tools/list_projects").expect(200)).body);

      // Assert
      expect(projects).toEqual([{ id: projectId, root, worktrees: [] }]);
    });
  });

  describe("launch_child", () => {
    const body = () => ({ projectId, folder: root, command: "/selo-flow:pilot Ajoute un tag --worktree --questions none", title: "Ajoute un tag", name: "Tag", isAutoMode: true });

    it("starts the child with the caller recorded as its parent", async () => {
      // Act
      const res = await tool("launch_child", body());

      // Assert
      expect(res.status).toBe(201);
      expect(ctx.launches).toEqual([expect.objectContaining({ cwd: root, command: "/selo-flow:pilot Ajoute un tag --worktree --questions none" })]);
      expect(await ctx.db.select().from(sessionParents).where(eq(sessionParents.sessionId, LAUNCHED_SESSION_ID))).toEqual([expect.objectContaining({ parentId: ORCHESTRATOR_ID, how: "named" })]);
    });

    it.each([[{ parentSessionId: OTHER_ORCHESTRATOR_ID }], [{ isOrchestrator: true }], [{ landing: "fix-tag" }], [{ extra: true }]])("refuses %o in its arguments", async (extra) => {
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

    it("chains a work after the caller's open child", async () => {
      // Arrange
      await session(CHILD_ID, "working", ORCHESTRATOR_ID);

      // Act
      const res = await tool("chain_after", { afterSessionId: CHILD_ID, work: "Ajoute le filtre" });

      // Assert
      expect(res.status).toBe(200);
      expect(await chains()).toEqual({ [ORCHESTRATOR_ID]: [{ afterSessionId: CHILD_ID, work: "Ajoute le filtre" }] });
    });

    it("refuses another orchestrator's child and an archived child", async () => {
      // Arrange
      await session(OTHER_CHILD_ID, "working", OTHER_ORCHESTRATOR_ID);
      await session(CHILD_ID, "turn-ended", ORCHESTRATOR_ID);
      await request(ctx.app).put(`/v1/sessions/${CHILD_ID}/archive`).expect(204);

      // Act
      const responses = [await tool("chain_after", { afterSessionId: OTHER_CHILD_ID, work: "Ajoute le filtre" }), await tool("chain_after", { afterSessionId: CHILD_ID, work: "Ajoute le filtre" })];

      // Assert
      for (const res of responses) expect([res.status, codeOf(res)]).toEqual([403, "not_your_child"]);
      expect(await chains()).toEqual({});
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
    });
  });
});
