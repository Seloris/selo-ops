import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExportRun, SessionFile } from "../../src/features/sessions/sessions.export.js";
import { StopError } from "../../src/features/sessions/sessions.stopper.js";
import { sessionArchives, sessionConsultations, sessionLandings, sessionParents, sessionStops } from "../../src/features/sessions/sessions.table.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import { sessionsListSchema, type SessionRow as Session } from "../../src/features/sessions/sessions.schema.js";
import { sessionSteps } from "../../src/features/tickets/tickets.table.js";
import { buildProjectFile, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { createTestContext, LAUNCHED_SESSION_ID, API_URL } from "../setup.js";

// `session` BR-38 to BR-40: a session's parent recorded at Selo Ops' launch and listed with it, an orchestrator's
// instructions, a child its parent named stopped and archived on « Job done » once the person consulted it (a fake launcher
// and stopper here, never `claude`).

const PARENT_ID = "7d2c9e41-3a5b-4f80-9c16-b0e4a8d2f357";
const slash = (path: string) => path.replace(/\\/g, "/");

describe("sub-sessions", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let root: string;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
    root = slash(ctx.code.repo("ledger-api"));
    ctx.seed.project(buildProjectFile({ root }));
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
  });

  const launch = (extra: object = {}) =>
    request(ctx.app)
      .post(`/v1/projects/${rootKeyOf(root)}/sessions`)
      .send({ folder: root, command: "/selo-flow:pilot Ajoute un tag --autonomous", title: "Ajoute un tag", isAutoMode: true, ...extra });
  const list = async (): Promise<Session[]> => {
    const res = await request(ctx.app).get("/v1/sessions");
    expect(res.status).toBe(200);
    return sessionsListSchema.parse(res.body).sessions;
  };
  const listed = async (id: string) => (await list()).find((s) => s.id === id);
  // The launched session as the export then sees it, in a worktree (`session` BR-40: a child on the base checkout is never
  // archived on its consultation), else in the project's checkout.
  const seen = (phase: ExportRun["phase"], { isOnBase = false }: { isOnBase?: boolean } = {}) => {
    const file = buildSessionFile({ sessionId: LAUNCHED_SESSION_ID, root: isOnBase ? root : `${root}/.claude/worktrees/tag`, repo: `${root}/.git`, current: buildRun({ phase }) });
    ctx.seed.session(file);
    return file;
  };
  const move = (file: SessionFile, phase: ExportRun["phase"]) => {
    const current = { ...file.current!, phase };
    ctx.seed.session({ ...file, current, runs: [current] });
  };

  describe("POST /v1/projects/:id/sessions", () => {
    it("records the parent the launch names, and lists it on the launched session not seen yet, then once seen", async () => {
      // Act
      const res = await launch({ parentSessionId: PARENT_ID });

      // Assert
      expect(res.status).toBe(201);
      expect(await ctx.db.select().from(sessionParents)).toEqual([{ sessionId: LAUNCHED_SESSION_ID, parentId: PARENT_ID, how: "named", linkedAt: ctx.clock.now() }]);
      expect((await listed(LAUNCHED_SESSION_ID))?.parentId).toBe(PARENT_ID);
      seen("working");
      expect((await listed(LAUNCHED_SESSION_ID))?.parentId).toBe(PARENT_ID);
    });

    it("records an « Action suivante »'s session as the parent", async () => {
      // Act
      await launch({ source: { sessionId: PARENT_ID, runId: "run-1" } }).expect(201);

      // Assert
      expect(await ctx.db.select().from(sessionParents)).toEqual([{ sessionId: LAUNCHED_SESSION_ID, parentId: PARENT_ID, how: "next", linkedAt: ctx.clock.now() }]);
    });

    it("records the named parent, as named, when the launch also carries an « Action suivante » source", async () => {
      // Act
      await launch({ parentSessionId: PARENT_ID, source: { sessionId: "8e1d4c27-0b3a-4f65-a9d2-c7e0b5f81a46", runId: "run-1" } }).expect(201);

      // Assert
      expect(await ctx.db.select().from(sessionParents)).toEqual([{ sessionId: LAUNCHED_SESSION_ID, parentId: PARENT_ID, how: "named", linkedAt: ctx.clock.now() }]);
    });

    it("records no parent for a launch naming none, or an empty one, and lists null", async () => {
      // Act
      await launch().expect(201);
      await launch({ parentSessionId: "" }).expect(201);

      // Assert
      expect(await ctx.db.select().from(sessionParents)).toEqual([]);
      expect((await listed(LAUNCHED_SESSION_ID))?.parentId).toBeNull();
    });

    it("returns 400 and starts nothing for a body that is not UTF-8, as curl's arguments arrive from Windows' codepage", async () => {
      // Arrange: « complètement » in windows-1252, its « è » a lone 0xE8 byte, sent as raw bytes.
      const body = Buffer.from(JSON.stringify({ folder: root, command: "Revoir complètement", title: "Revoir complètement", isAutoMode: true }), "latin1");

      // Act
      const res = await request(ctx.app).post(`/v1/projects/${rootKeyOf(root)}/sessions`).type("json").serialize(() => body as unknown as string).send({});

      // Assert
      expect(res.status).toBe(400);
      expect(res.body.errors).toEqual({ body: ["The body is not valid UTF-8"] });
      expect(ctx.launches).toEqual([]);
    });

    it("starts a session whose UTF-8 body carries accents, with its accents", async () => {
      // Act
      await launch({ command: "Revoir complètement la fenêtre", title: "Revoir complètement la fenêtre" }).expect(201);

      // Assert
      expect(ctx.launches[0]?.command).toBe("Revoir complètement la fenêtre");
    });

    it("returns 400 and starts nothing for a parent that is no session id, such as an unexpanded variable", async () => {
      // Act
      const res = await launch({ parentSessionId: "$CLAUDE_CODE_SESSION_ID" });

      // Assert
      expect(res.status).toBe(400);
      expect(ctx.launches).toEqual([]);
    });

    it("starts an orchestrator with the request first, then its instructions naming Selo Ops' tools and its own project", async () => {
      // Act
      await launch({ command: "Prépare la version 2.4", title: "Prépare la version 2.4", isOrchestrator: true }).expect(201);

      // Assert
      const [started] = ctx.launches as [(typeof ctx.launches)[number]];
      expect(started.command.startsWith("Prépare la version 2.4\n\nSelo Ops' orchestrator instructions:")).toBe(true);
      expect(started.command).toContain("Selo Ops' tools, mcp__plugin_selo-flow_selo-ops__{tool}");
      expect(started.command).toContain('launch_child, arguments {"projectId":"{project id}","folder":"{folder}","command":"/selo-flow:pilot {work} --worktree --questions none"');
      expect(started.command).toContain("read your children with list_children");
      expect(started.command).toContain(`You run in project ${rootKeyOf(root)}, folder ${root}, base branch main.`);
      for (const gone of ["curl", "/v1/", "$CLAUDE_CODE_SESSION_ID", API_URL]) expect(started.command).not.toContain(gone);
    });

    it("tells an orchestrator to ask the person through the question tool, so that its wait shows", async () => {
      // Act
      await launch({ command: "Prépare la version 2.4", title: "Prépare la version 2.4", isOrchestrator: true }).expect(201);

      // Assert
      const [started] = ctx.launches as [(typeof ctx.launches)[number]];
      expect(started.command).toContain("goes through the AskUserQuestion tool, never in your text alone");
    });

    it("tells an orchestrator to start each subject in its own worktree, a follow-up in that subject's, elsewhere only when asked", async () => {
      // Act
      await launch({ command: "Prépare la version 2.4", title: "Prépare la version 2.4", isOrchestrator: true }).expect(201);

      // Assert
      const [started] = ctx.launches as [(typeof ctx.launches)[number]];
      expect(started.command).toContain("{folder}: the project's checkout, its `root`");
      expect(started.command).toContain("a follow-up launched on that subject's worktree: --worktree {name} in place of --worktree, {name} the last segment of the child's `folder`");
      expect(started.command).toContain("A piece the person asks to run elsewhere drops --worktree and starts in the checkout or worktree they name");
    });

    it("tells an orchestrator to take a request about an existing child back to that child first, before starting a new one", async () => {
      // Act
      await launch({ command: "Prépare la version 2.4", title: "Prépare la version 2.4", isOrchestrator: true }).expect(201);

      // Assert
      const [started] = ctx.launches as [(typeof ctx.launches)[number]];
      expect(started.command).toContain("A request about a subject one of your own children already carries goes back to that child first, before any new child");
      expect(started.command).toContain("its `canReply` true: a reply to it (step 3)");
      expect(started.command).toContain("still at work (`working` or `starting`): tell the person and wait for its event (step 5), never a second session on its worktree");
      expect(started.command).toContain("gone, its work landed: a new child, plain --worktree");
      expect(started.command).toContain("A new child only for a new subject");
    });

    it("tells an orchestrator how to relay the person's answers to its own children, with the fields it reads them from", async () => {
      // Act
      await launch({ command: "Prépare la version 2.4", title: "Prépare la version 2.4", isOrchestrator: true }).expect(201);

      // Assert
      const [started] = ctx.launches as [(typeof ctx.launches)[number]];
      expect(started.command).toContain('reply_child, arguments {"childId":"{child id}","runId":"{run id}","prompt":"{the person\'s answer}"}, {run id} its `runId` as list_children just gave it');
      expect(started.command).toContain("`canReply`");
      expect(started.command).toContain("answer_wait, once, on the wait the person answered, {stamp} its `stamp` as list_children just gave it");
      expect(started.command).toContain("`isWaiting`");
      expect(started.command).toContain('"answers":{"{question}":"{option label or free text}"}');
      expect(started.command).toContain('{"childId":"{child id}","stamp":"{stamp}","behavior":"allow"}');
      expect(started.command).toContain("never an answer the person did not give");
      expect(started.command).toContain("only to one of your own children");
    });

    it("sends a plain launch's command unchanged", async () => {
      // Act
      await launch().expect(201);

      // Assert
      expect(ctx.launches[0]?.command).toBe("/selo-flow:pilot Ajoute un tag --autonomous");
    });

    it("lists an orchestrator as one before and after the export sees it (`session` BR-41)", async () => {
      // Act
      await launch({ command: "Prépare la version 2.4", title: "Prépare la version 2.4", isOrchestrator: true }).expect(201);

      // Assert
      expect((await listed(LAUNCHED_SESSION_ID))?.isOrchestrator).toBe(true);
      seen("working");
      expect((await listed(LAUNCHED_SESSION_ID))?.isOrchestrator).toBe(true);
    });

    it("lists a plain launch as no orchestrator", async () => {
      // Act
      await launch().expect(201);

      // Assert
      expect((await listed(LAUNCHED_SESSION_ID))?.isOrchestrator).toBe(false);
    });
  });

  describe("the watch", () => {
    // `session` BR-117: only a child whose work reads « Mergé » (BR-91) is archived; each one's here, but while its entry waits.
    const merges = (...ids: string[]) =>
      ctx.db
        .insert(sessionSteps)
        .values(ids.map((sessionId) => ({ sessionId, step: "merged", returns: 0, runId: null, since: ctx.clock.now() })))
        .onConflictDoUpdate({ target: sessionSteps.sessionId, set: { step: "merged" } });
    const lands = async (entryFile: string) => {
      rmSync(entryFile);
      await merges(LAUNCHED_SESSION_ID);
    };
    beforeEach(() => merges(LAUNCHED_SESSION_ID, OTHER_ID));

    // A child launched with `extra`, seen working, the watch past its baseline.
    const startChild = async (extra: object) => {
      await launch(extra).expect(201);
      const file = seen("working");
      const watch = ctx.watch();
      await watch.tick();
      return { file, watch };
    };

    // sessions-live FR-111: the person leaves the detail that showed this run in « Job done ».
    const consult = (runId: string) => request(ctx.app).put(`/v1/sessions/${LAUNCHED_SESSION_ID}/consulted`).send({ runId }).expect(204);

    it("leaves listed a child its parent named that enters « Job done », until the person consulted it", async () => {
      // Arrange
      const { file, watch } = await startChild({ parentSessionId: PARENT_ID });

      // Act
      move(file, "job-done");
      await watch.tick();
      await watch.tick();

      // Assert
      expect(await ctx.db.select().from(sessionArchives)).toEqual([]);
      expect(ctx.stops).toEqual([]);
      expect((await listed(LAUNCHED_SESSION_ID))?.state).toBe("job-done");
    });

    it("stops, then archives, a child its parent named in « Job done » once the person consulted that run", async () => {
      // Arrange
      const { file, watch } = await startChild({ parentSessionId: PARENT_ID });
      move(file, "job-done");
      await watch.tick();

      // Act
      await consult(file.current!.id);
      await watch.tick();

      // Assert
      expect(await ctx.db.select().from(sessionArchives)).toEqual([{ sessionId: LAUNCHED_SESSION_ID, runId: file.current!.id, archivedAt: ctx.clock.now(), archivedWith: null }]);
      expect(ctx.stops).toEqual(["bg-1234"]);
      expect(await ctx.db.select().from(sessionStops)).toEqual([{ sessionId: LAUNCHED_SESSION_ID, runId: file.current!.id, stoppedAt: ctx.clock.now(), isBeforeReply: false, reason: null }]);
      expect((await listed(LAUNCHED_SESSION_ID))?.isArchived).toBe(true);
    });

    it("keeps listed a consulted child holding a queued message, the message kept", async () => {
      // Arrange: the quota holds the send.
      const { file, watch } = await startChild({ parentSessionId: PARENT_ID });
      move(file, "job-done");
      await consult(file.current!.id);
      await ctx.db.insert(appSettings).values({ key: "queuedReplies", value: { [LAUNCHED_SESSION_ID]: [{ id: "0b9d6f2e-3c1a-4e57-8a0f-6d2b9c4e1a73", prompt: "Et le filtre ?", attachments: [], queuedAt: ctx.clock.now().toISOString() }] } });
      ctx.clock.set("2025-12-31T00:00:00.000Z");
      ctx.answerUsage(() => Promise.resolve({ fiveHour: { utilization: 95, resetsAt: "2025-12-31T01:00:00.000Z" }, sevenDay: null }));

      // Act
      await watch.tick();

      // Assert
      expect(await ctx.db.select().from(sessionArchives)).toEqual([]);
      expect(ctx.stops).toEqual([]);
    });

    it("keeps listed a consulted child done on the base checkout, until the person archives it (#287)", async () => {
      // Arrange: a child that worked directly on the base branch, no worktree.
      await launch({ parentSessionId: PARENT_ID }).expect(201);
      const file = seen("working", { isOnBase: true });
      const watch = ctx.watch();
      await watch.tick();
      move(file, "job-done");
      await watch.tick();

      // Act
      await consult(file.current!.id);
      await watch.tick();
      await watch.tick();
      const before = await listed(LAUNCHED_SESSION_ID);
      await request(ctx.app).put(`/v1/sessions/${LAUNCHED_SESSION_ID}/archive`).expect(204);

      // Assert
      expect(before).toMatchObject({ state: "job-done", isArchived: false, worktreeState: null });
      expect((await listed(LAUNCHED_SESSION_ID))?.isArchived).toBe(true);
    });

    // A child launched in a worktree whose landing entry selo registered (`project` BR-07), the watch past its baseline.
    const startWorktreeChild = async () => {
      const worktree = `${root}/.claude/worktrees/tag-filter`;
      const entryFile = join(root, ".git", "selo", "landings", "tag-filter.json");
      mkdirSync(join(root, ".git", "selo", "landings"), { recursive: true });
      writeFileSync(entryFile, JSON.stringify({ worktree: "tag-filter", path: worktree, branch: "tag-filter", baseBranch: "main", sha: "a1b2c3d", subject: "feat(home): tag filter", body: "", files: ["src/a.ts"], changelog: null, blueprint: null, readyAt: "2026-01-01T10:00:00.000Z", status: "ready", reason: null }));
      await launch({ parentSessionId: PARENT_ID }).expect(201);
      const file = buildSessionFile({ sessionId: LAUNCHED_SESSION_ID, root: worktree, repo: `${root}/.git`, current: buildRun({ phase: "working" }) });
      ctx.seed.session(file);
      const watch = ctx.watch();
      await watch.tick();
      return { file, watch, entryFile };
    };

    it("leaves listed a waiting child the person archived and unarchived, once landed on the same run", async () => {
      // Arrange: its process ended, so « Archiver » stops nothing and it stays « Job done ».
      const { file, watch, entryFile } = await startWorktreeChild();
      const current = { ...file.current!, phase: "job-done" as const };
      ctx.seed.session({ ...file, status: "ended", current, runs: [current] });
      await watch.tick();
      await consult(current.id);
      await request(ctx.app).put(`/v1/sessions/${LAUNCHED_SESSION_ID}/archive`).expect(204);
      await watch.tick();
      await request(ctx.app).delete(`/v1/sessions/${LAUNCHED_SESSION_ID}/archive`).expect(204);

      // Act
      await lands(entryFile);
      await watch.tick();

      // Assert
      expect(await ctx.db.select().from(sessionArchives)).toEqual([]);
    });

    it("keeps a consulted child in a worktree not landed yet on « Job done », then archives it once landed", async () => {
      // Arrange
      const { file, watch, entryFile } = await startWorktreeChild();

      // Act
      move(file, "job-done");
      await watch.tick();
      await consult(file.current!.id);
      await watch.tick();
      const before = await listed(LAUNCHED_SESSION_ID);
      // The landing removes its entry (selo's rules, « Land »).
      await lands(entryFile);
      await watch.tick();

      // Assert
      expect(before).toMatchObject({ state: "job-done", isArchived: false });
      expect(await ctx.db.select().from(sessionArchives)).toEqual([{ sessionId: LAUNCHED_SESSION_ID, runId: file.current!.id, archivedAt: ctx.clock.now(), archivedWith: null }]);
    });

    it.each([
      ["while its merge runs", (entryFile: string) => writeFileSync(entryFile, readFileSync(entryFile, "utf8").replace('"ready"', '"landing"'))],
      ["whose work left the queue without a merge", (entryFile: string) => rmSync(entryFile)],
    ])("keeps a consulted child listed %s (`session` BR-117)", async (_when, change) => {
      // Arrange
      const { file, watch, entryFile } = await startWorktreeChild();
      move(file, "job-done");
      await watch.tick();
      await consult(file.current!.id);

      // Act
      change(entryFile);
      await watch.tick();
      await watch.tick();

      // Assert
      expect(await listed(LAUNCHED_SESSION_ID)).toMatchObject({ state: "job-done", isClosed: false, isArchived: false });
      expect(await ctx.db.select().from(sessionArchives)).toEqual([]);
    });

    it("keeps a consulted child listed while its launched ticket is not merged, no work registered (`session` BR-117)", async () => {
      // Arrange
      const { file, watch } = await startChild({ parentSessionId: PARENT_ID });
      await ctx.db.delete(sessionSteps);
      move(file, "job-done");
      await watch.tick();
      await consult(file.current!.id);
      await watch.tick();
      const before = await listed(LAUNCHED_SESSION_ID);

      // Act
      await merges(LAUNCHED_SESSION_ID);
      await watch.tick();

      // Assert
      expect(before).toMatchObject({ state: "job-done", isArchived: false });
      expect((await listed(LAUNCHED_SESSION_ID))?.isArchived).toBe(true);
    });

    it("archives once landed a consulted child stopped from Selo Ops, still on that run", async () => {
      // Arrange
      const { file, watch, entryFile } = await startWorktreeChild();
      move(file, "job-done");
      await watch.tick();
      await consult(file.current!.id);
      // `session` BR-26: « Arrêter » on the child, « Arrêtée » on that run.
      await request(ctx.app).post(`/v1/sessions/${LAUNCHED_SESSION_ID}/stop`).expect(204);
      await watch.tick();
      const before = await listed(LAUNCHED_SESSION_ID);

      // Act
      await lands(entryFile);
      await watch.tick();

      // Assert
      expect(before).toMatchObject({ state: "stopped", isArchived: false });
      expect((await listed(LAUNCHED_SESSION_ID))?.isArchived).toBe(true);
      expect(ctx.stops).toEqual(["bg-1234"]);
    });

    it("leaves a landed child in « Job done » until the person consulted it", async () => {
      // Arrange
      const { file, watch, entryFile } = await startWorktreeChild();
      move(file, "job-done");
      await watch.tick();

      // Act
      await lands(entryFile);
      await watch.tick();
      const before = await ctx.db.select().from(sessionArchives);
      await consult(file.current!.id);
      await watch.tick();

      // Assert
      expect(before).toEqual([]);
      expect(await ctx.db.select().from(sessionArchives)).toHaveLength(1);
    });

    it("never archives on a consultation of an earlier run", async () => {
      // Arrange
      const { file, watch } = await startChild({ parentSessionId: PARENT_ID });
      move(file, "job-done");
      await watch.tick();

      // Act
      await consult("an-earlier-run");
      await watch.tick();

      // Assert
      expect(await ctx.db.select().from(sessionConsultations)).toEqual([{ sessionId: LAUNCHED_SESSION_ID, runId: "an-earlier-run", consultedAt: ctx.clock.now() }]);
      expect(await ctx.db.select().from(sessionArchives)).toEqual([]);
    });

    it("keeps one consultation per session, the latest run's, which then archives", async () => {
      // Arrange
      const { file, watch } = await startChild({ parentSessionId: PARENT_ID });
      move(file, "job-done");
      await watch.tick();
      await consult("an-earlier-run");

      // Act
      await consult(file.current!.id);
      await watch.tick();

      // Assert
      expect(await ctx.db.select().from(sessionConsultations)).toEqual([{ sessionId: LAUNCHED_SESSION_ID, runId: file.current!.id, consultedAt: ctx.clock.now() }]);
      expect(await ctx.db.select().from(sessionArchives)).toHaveLength(1);
    });

    it("archives a child already in « Job done » when the watch started, only once the person consulted it", async () => {
      // Arrange
      await launch({ parentSessionId: PARENT_ID }).expect(201);
      const file = seen("job-done");
      const watch = ctx.watch();
      await watch.tick();
      const before = await ctx.db.select().from(sessionArchives);

      // Act
      await consult(file.current!.id);
      await watch.tick();

      // Assert
      expect(before).toEqual([]);
      expect(await ctx.db.select().from(sessionArchives)).toHaveLength(1);
    });

    it("never counts the reading of its conversation as a consultation", async () => {
      // Arrange
      const { file, watch } = await startChild({ parentSessionId: PARENT_ID });
      move(file, "job-done");
      await watch.tick();

      // Act
      await request(ctx.app).get(`/v1/sessions/${LAUNCHED_SESSION_ID}/conversation`);
      await watch.tick();

      // Assert
      expect(await ctx.db.select().from(sessionArchives)).toEqual([]);
    });

    it("returns 404 for the consultation of a session it does not know, and 400 without a run", async () => {
      await request(ctx.app).put("/v1/sessions/0f9e8d7c-6b5a-4f32-9e10-a2b3c4d5e6f7/consulted").send({ runId: "run-1" }).expect(404);
      await request(ctx.app).put(`/v1/sessions/${LAUNCHED_SESSION_ID}/consulted`).send({}).expect(400);
    });

    it("archives nothing for a child whose stop fails, and still archives the other children", async () => {
      // Arrange
      const other = "5e1b9d70-2c4a-4f83-8d6e-a9f0c3b7e214";
      await launch({ parentSessionId: PARENT_ID }).expect(201);
      ctx.answerLaunch(() => Promise.resolve({ id: "bg-9999", sessionId: other }));
      await launch({ parentSessionId: PARENT_ID }).expect(201);
      const first = seen("working");
      const second = buildSessionFile({ sessionId: other, root: `${root}/.claude/worktrees/other`, repo: `${root}/.git`, current: buildRun({ phase: "working" }) });
      ctx.seed.session(second);
      const watch = ctx.watch();
      await watch.tick();
      ctx.answerStop(() => (ctx.stops.length === 1 ? Promise.reject(new StopError("stop-failed", "No background session")) : Promise.resolve()));

      move(first, "job-done");
      move(second, "job-done");
      await watch.tick();
      await consult(first.current!.id);
      await request(ctx.app).put(`/v1/sessions/${other}/consulted`).send({ runId: second.current!.id }).expect(204);

      // Act
      await watch.tick();

      // Assert
      expect([...ctx.stops].sort()).toEqual(["bg-1234", "bg-9999"]);
      expect(await ctx.db.select().from(sessionArchives)).toHaveLength(1);
      expect(await ctx.db.select().from(sessionStops)).toHaveLength(1);
    });

    it("leaves a child of an « Action suivante » listed on « Job done »", async () => {
      // Arrange
      const { file, watch } = await startChild({ source: { sessionId: PARENT_ID, runId: "run-1" } });

      // Act
      move(file, "job-done");
      await watch.tick();
      await consult(file.current!.id);
      await watch.tick();

      // Assert
      expect(await ctx.db.select().from(sessionArchives)).toEqual([]);
    });

    it("leaves a named child entering « Attend ta réponse » listed", async () => {
      // Arrange
      const { file, watch } = await startChild({ parentSessionId: PARENT_ID });

      // Act
      move(file, "awaiting-answer");
      await watch.tick();

      // Assert
      expect(await ctx.db.select().from(sessionArchives)).toEqual([]);
    });

    it("never archives again on the same run a child the person unarchived", async () => {
      // Arrange
      const { file, watch } = await startChild({ parentSessionId: PARENT_ID });
      move(file, "job-done");
      await watch.tick();
      await consult(file.current!.id);
      await watch.tick();
      await request(ctx.app).delete(`/v1/sessions/${LAUNCHED_SESSION_ID}/archive`).expect(204);

      // Act
      await watch.tick();
      move(file, "working");
      await watch.tick();
      move(file, "job-done");
      await watch.tick();

      // Assert
      expect(await ctx.db.select().from(sessionArchives)).toEqual([]);
    });

    const OTHER_ID = "5e1b9d70-2c4a-4f83-8d6e-a9f0c3b7e214";

    it("archives at a later tick a child another stop still held", async () => {
      // Arrange
      const { file, watch } = await startChild({ parentSessionId: PARENT_ID });
      move(file, "job-done");
      await watch.tick();
      await consult(file.current!.id);
      let release = () => {};
      ctx.answerStop(() => new Promise((resolve) => { release = resolve; }));
      const stopping = request(ctx.app).post(`/v1/sessions/${LAUNCHED_SESSION_ID}/stop`).then((res) => res.status);
      await vi.waitFor(() => expect(ctx.stops).toEqual(["bg-1234"]));

      // Act
      await watch.tick();
      const before = await ctx.db.select().from(sessionArchives);
      release();
      const status = await stopping;
      await watch.tick();

      // Assert
      expect(before).toEqual([]);
      expect(status).toBe(204);
      expect(await ctx.db.select().from(sessionArchives)).toHaveLength(1);
      expect(ctx.stops).toEqual(["bg-1234"]);
    });

    it("archives a new run of a child whose stop failed, once done and consulted", async () => {
      // Arrange
      const { file, watch } = await startChild({ parentSessionId: PARENT_ID });
      move(file, "job-done");
      await consult(file.current!.id);
      ctx.answerStop(() => Promise.reject(new StopError("timeout", null)));
      await watch.tick();
      ctx.answerStop(() => Promise.resolve());
      await watch.tick();
      const before = await ctx.db.select().from(sessionArchives);
      const next = buildRun({ id: "run-after-failed-stop", phase: "job-done" });
      ctx.seed.session({ ...file, current: next, runs: [file.current!, next] });

      // Act
      await consult(next.id);
      await watch.tick();

      // Assert
      expect(before).toEqual([]);
      expect(await ctx.db.select().from(sessionArchives)).toMatchObject([{ sessionId: LAUNCHED_SESSION_ID, runId: next.id }]);
    });

    it("never stops nor archives a child whose reply started a new run during the tick", async () => {
      // Arrange: the first child's stop writes the other's new run, between the tick's list and its archive.
      await launch({ parentSessionId: PARENT_ID }).expect(201);
      ctx.answerLaunch(() => Promise.resolve({ id: "bg-9999", sessionId: OTHER_ID }));
      await launch({ parentSessionId: PARENT_ID }).expect(201);
      const files = new Map([["bg-1234", seen("job-done")], ["bg-9999", buildSessionFile({ sessionId: OTHER_ID, root: `${root}/.claude/worktrees/other`, repo: `${root}/.git`, current: buildRun({ phase: "job-done" }) })]]);
      for (const file of files.values()) {
        ctx.seed.session(file);
        await request(ctx.app).put(`/v1/sessions/${file.sessionId}/consulted`).send({ runId: file.current!.id }).expect(204);
      }
      ctx.answerStop(() => {
        const other = [...files].find(([jobId]) => jobId !== ctx.stops[0])![1];
        const next = buildRun({ id: "run-after-reply", phase: "working" });
        ctx.seed.session({ ...other, current: next, runs: [other.current!, next] });
        return Promise.resolve();
      });

      // Act
      await ctx.watch().tick();

      // Assert
      expect(ctx.stops).toHaveLength(1);
      expect(await ctx.db.select().from(sessionArchives)).toMatchObject([{ sessionId: files.get(ctx.stops[0]!)!.sessionId }]);
    });

    it("archives at the next tick a child whose file could not be read during one", async () => {
      // Arrange: the first child's stop breaks the other's file, between the tick's list and its archive.
      await launch({ parentSessionId: PARENT_ID }).expect(201);
      ctx.answerLaunch(() => Promise.resolve({ id: "bg-9999", sessionId: OTHER_ID }));
      await launch({ parentSessionId: PARENT_ID }).expect(201);
      const files = new Map([["bg-1234", seen("job-done")], ["bg-9999", buildSessionFile({ sessionId: OTHER_ID, root: `${root}/.claude/worktrees/other`, repo: `${root}/.git`, current: buildRun({ phase: "job-done" }) })]]);
      for (const file of files.values()) {
        ctx.seed.session(file);
        await request(ctx.app).put(`/v1/sessions/${file.sessionId}/consulted`).send({ runId: file.current!.id }).expect(204);
      }
      const otherOf = (jobId: string) => [...files].find(([id]) => id !== jobId)![1];
      ctx.answerStop(() => {
        if (ctx.stops.length === 1) ctx.seed.raw("sessions", `${otherOf(ctx.stops[0]!).sessionId}.json`, "{");
        return Promise.resolve();
      });
      const watch = ctx.watch();
      await watch.tick();
      const before = await ctx.db.select().from(sessionArchives);

      // Act
      ctx.seed.session(otherOf(ctx.stops[0]!));
      await watch.tick();

      // Assert
      expect(before).toHaveLength(1);
      expect(await ctx.db.select().from(sessionArchives)).toHaveLength(2);
    });

    describe("after a restart of Selo Ops", () => {
      const archived = async () => (await ctx.db.select().from(sessionArchives)).map((a) => a.sessionId);
      // The child's process ended with its turn: « Archiver » stops nothing, so that it stays « Job done » once unarchived.
      const finishEnded = (file: SessionFile) => {
        const current = { ...file.current!, phase: "job-done" as const };
        ctx.seed.session({ ...file, status: "ended", current, runs: [current] });
      };
      const unarchive = () => request(ctx.app).delete(`/v1/sessions/${LAUNCHED_SESSION_ID}/archive`).expect(204);

      it("archives a done child the person had not consulted yet, once consulted", async () => {
        // Arrange
        const { file, watch } = await startChild({ parentSessionId: PARENT_ID });
        move(file, "job-done");
        await watch.tick();
        const restarted = ctx.restartedWatch();
        await restarted.tick();
        const before = await archived();

        // Act
        await consult(file.current!.id);
        await restarted.tick();

        // Assert
        expect(before).toEqual([]);
        expect(await archived()).toEqual([LAUNCHED_SESSION_ID]);
        expect(ctx.stops).toEqual(["bg-1234"]);
      });

      it("archives a consulted child whose work was not landed yet, once landed", async () => {
        // Arrange
        const { file, watch, entryFile } = await startWorktreeChild();
        move(file, "job-done");
        await watch.tick();
        await consult(file.current!.id);
        await watch.tick();
        const restarted = ctx.restartedWatch();
        await restarted.tick();
        const before = await archived();

        // Act
        await lands(entryFile);
        await restarted.tick();

        // Assert
        expect(before).toEqual([]);
        expect(await archived()).toEqual([LAUNCHED_SESSION_ID]);
      });

      it("archives on its first tick a child consulted and landed meanwhile, stuck since", async () => {
        // Arrange
        const { file, watch, entryFile } = await startWorktreeChild();
        move(file, "job-done");
        await watch.tick();
        await consult(file.current!.id);
        await lands(entryFile);

        // Act
        await ctx.restartedWatch().tick();

        // Assert
        expect(await archived()).toEqual([LAUNCHED_SESSION_ID]);
      });

      it("archives a child that ended while Selo Ops was not running, once consulted", async () => {
        // Arrange
        const { file } = await startChild({ parentSessionId: PARENT_ID });
        move(file, "job-done");
        const restarted = ctx.restartedWatch();
        await restarted.tick();

        // Act
        await consult(file.current!.id);
        await restarted.tick();

        // Assert
        expect(await archived()).toEqual([LAUNCHED_SESSION_ID]);
      });

      it("leaves listed a child the person unarchived, even consulted again on that run", async () => {
        // Arrange
        const { file, watch } = await startChild({ parentSessionId: PARENT_ID });
        finishEnded(file);
        await watch.tick();
        await consult(file.current!.id);
        await watch.tick();
        const before = await archived();
        await unarchive();

        // Act
        const restarted = ctx.restartedWatch();
        await restarted.tick();
        await consult(file.current!.id);
        await restarted.tick();

        // Assert
        expect(before).toEqual([LAUNCHED_SESSION_ID]);
        expect(await archived()).toEqual([]);
      });

      it("archives a new run of a child the person unarchived, once done and consulted", async () => {
        // Arrange
        const { file, watch } = await startChild({ parentSessionId: PARENT_ID });
        finishEnded(file);
        await watch.tick();
        await consult(file.current!.id);
        await watch.tick();
        await unarchive();
        const next = buildRun({ id: "run-after-unarchive", phase: "job-done" });
        ctx.seed.session({ ...file, current: next, runs: [file.current!, next] });
        const restarted = ctx.restartedWatch();
        await restarted.tick();

        // Act
        await consult(next.id);
        await restarted.tick();

        // Assert
        expect(await ctx.db.select().from(sessionArchives)).toMatchObject([{ sessionId: LAUNCHED_SESSION_ID, runId: next.id }]);
      });

      it("leaves listed a child whose stop failed", async () => {
        // Arrange
        const { file, watch } = await startChild({ parentSessionId: PARENT_ID });
        move(file, "job-done");
        await watch.tick();
        await consult(file.current!.id);
        ctx.answerStop(() => Promise.reject(new StopError("stop-failed", "No background session")));
        await watch.tick();
        ctx.answerStop(() => Promise.resolve());

        // Act
        await ctx.restartedWatch().tick();

        // Assert
        expect(ctx.stops).toEqual(["bg-1234"]);
        expect(await archived()).toEqual([]);
      });

      it.each([
        ["archives", "job-done", [LAUNCHED_SESSION_ID]],
        ["leaves listed", "working", []],
      ] as const)("%s a consulted child Selo Ops stopped on a « %s » run", async (_does, phase, expected) => {
        // Arrange
        const { file, watch, entryFile } = await startWorktreeChild();
        move(file, phase);
        await watch.tick();
        await consult(file.current!.id);
        await request(ctx.app).post(`/v1/sessions/${LAUNCHED_SESSION_ID}/stop`).expect(204);
        const restarted = ctx.restartedWatch();
        await restarted.tick();

        // Act
        await lands(entryFile);
        await restarted.tick();

        // Assert
        expect(await archived()).toEqual(expected);
      });

      it("archives on the first start that keeps the runs left listed a done child already consulted, stuck before it", async () => {
        // Arrange: no watch ran before, so nothing is kept yet.
        await launch({ parentSessionId: PARENT_ID }).expect(201);
        const file = seen("job-done");
        await consult(file.current!.id);

        // Act
        await ctx.watch().tick();

        // Assert
        expect(await archived()).toEqual([LAUNCHED_SESSION_ID]);
      });

      // Not tellable from a stuck one: its archive stopped nothing, or its landing had stopped it.
      it.each([
        ["whose process had ended", null],
        ["its landing had stopped", "landing"],
      ])("archives once more on that first start a child unarchived before it, %s", async (_what, reason) => {
        // Arrange
        await launch({ parentSessionId: PARENT_ID }).expect(201);
        const file = seen("working");
        finishEnded(file);
        await consult(file.current!.id);
        if (reason !== null) await ctx.db.insert(sessionStops).values({ sessionId: LAUNCHED_SESSION_ID, runId: file.current!.id, stoppedAt: ctx.clock.now(), reason });

        // Act
        const watch = ctx.watch();
        await watch.tick();
        const first = await archived();
        await unarchive();
        await watch.tick();

        // Assert
        expect(first).toEqual([LAUNCHED_SESSION_ID]);
        expect(await archived()).toEqual([]);
      });

      it("leaves both listed on that first start when one is unarchived before its first tick, the other stopped before", async () => {
        // Arrange
        await launch({ parentSessionId: PARENT_ID }).expect(201);
        const stopped = seen("job-done");
        await consult(stopped.current!.id);
        await request(ctx.app).post(`/v1/sessions/${LAUNCHED_SESSION_ID}/stop`).expect(204);
        ctx.answerLaunch(() => Promise.resolve({ id: "bg-9999", sessionId: OTHER_ID }));
        await launch({ parentSessionId: PARENT_ID }).expect(201);
        const other = buildSessionFile({ sessionId: OTHER_ID, root, status: "ended", current: buildRun({ phase: "job-done" }) });
        ctx.seed.session(other);
        await request(ctx.app).put(`/v1/sessions/${OTHER_ID}/consulted`).send({ runId: other.current!.id }).expect(204);
        await request(ctx.app).put(`/v1/sessions/${OTHER_ID}/archive`).expect(204);
        await request(ctx.app).delete(`/v1/sessions/${OTHER_ID}/archive`).expect(204);

        // Act
        await ctx.watch().tick();

        // Assert
        expect(await archived()).toEqual([]);
      });

      it("leaves an already stopped child listed on the first start that keeps the runs left listed", async () => {
        // Arrange: stopped and consulted before any watch kept them, as one auto-archived then unarchived back then.
        await launch({ parentSessionId: PARENT_ID }).expect(201);
        const file = seen("job-done");
        await consult(file.current!.id);
        await request(ctx.app).post(`/v1/sessions/${LAUNCHED_SESSION_ID}/stop`).expect(204);

        // Act
        await ctx.watch().tick();
        await ctx.restartedWatch().tick();

        // Assert
        expect(await archived()).toEqual([]);
      });

      it.each([
        ["an orchestrator", { parentSessionId: PARENT_ID, isOrchestrator: true }],
        ["a child of an « Action suivante »", { source: { sessionId: PARENT_ID, runId: "run-1" } }],
      ])("leaves listed %s, done and consulted", async (_what, extra) => {
        // Arrange
        const { file, watch } = await startChild(extra);
        move(file, "job-done");
        await watch.tick();
        await consult(file.current!.id);

        // Act
        await ctx.restartedWatch().tick();

        // Assert
        expect(await listed(LAUNCHED_SESSION_ID)).toMatchObject({ state: "job-done", isArchived: false });
        expect(await archived()).toEqual([]);
      });

      it("archives a child only once its own named children are archived", async () => {
        // Arrange
        const { file, watch } = await startChild({ parentSessionId: PARENT_ID });
        ctx.seed.session(buildSessionFile({ sessionId: OTHER_ID, root, current: buildRun({ phase: "turn-ended" }) }));
        await ctx.db.insert(sessionParents).values({ sessionId: OTHER_ID, parentId: LAUNCHED_SESSION_ID, how: "named", linkedAt: ctx.clock.now() });
        move(file, "job-done");
        await watch.tick();
        await consult(file.current!.id);
        const restarted = ctx.restartedWatch();
        await restarted.tick();
        const before = await archived();

        // Act
        await request(ctx.app).put(`/v1/sessions/${OTHER_ID}/archive`).expect(204);
        await restarted.tick();

        // Assert
        expect(before).toEqual([]);
        expect((await archived()).sort()).toEqual([OTHER_ID, LAUNCHED_SESSION_ID].sort());
      });
    });
  });

  // sessions-live FR-156: a landing (`session` BR-47) with no dev agent above it is a root of the list, never archived with the work it lands.
  describe("archiving the session that developed a landed work", () => {
    const LANDING_DONE = "a1000000-0000-4000-8000-000000000001";
    const LANDING_RUNNING = "a1000000-0000-4000-8000-000000000002";
    const LANDING_OWN = "a1000000-0000-4000-8000-000000000003";
    const CHILD = "a1000000-0000-4000-8000-000000000004";
    const archived = async () => (await ctx.db.select().from(sessionArchives)).map((a) => [a.sessionId, a.archivedWith]).sort();

    beforeEach(async () => {
      ctx.seed.session(buildSessionFile({ sessionId: PARENT_ID, root, current: buildRun({ phase: "job-done" }) }));
      for (const [id, phase] of [[LANDING_DONE, "job-done"], [LANDING_RUNNING, "working"], [LANDING_OWN, "job-done"], [CHILD, "job-done"]] as const) {
        ctx.seed.session(buildSessionFile({ sessionId: id, root, current: buildRun({ phase }) }));
      }
      for (const id of [LANDING_DONE, LANDING_RUNNING, LANDING_OWN]) {
        await ctx.db.insert(sessionLandings).values({ sessionId: id, worktree: id, worktreePath: `${root}/.claude/worktrees/${id}`, sha: "abc1234", developingSessionId: PARENT_ID, changelog: null, linkedAt: ctx.clock.now() });
      }
      await ctx.db.insert(sessionParents).values({ sessionId: CHILD, parentId: PARENT_ID, how: "named", linkedAt: ctx.clock.now() });
    });

    it("archives it alone, its landings listed as roots and its other children left", async () => {
      // Act
      await request(ctx.app).put(`/v1/sessions/${PARENT_ID}/archive`).expect(204);

      // Assert
      expect(await archived()).toEqual([[PARENT_ID, null]]);
      for (const id of [LANDING_DONE, LANDING_RUNNING, LANDING_OWN]) expect(await listed(id)).toMatchObject({ isArchived: false, parentId: null });
      expect((await listed(CHILD))?.isArchived).toBe(false);
    });

    it("unarchives with it a landing archived with it before landings became roots", async () => {
      // Arrange
      await request(ctx.app).put(`/v1/sessions/${PARENT_ID}/archive`).expect(204);
      await ctx.db.insert(sessionArchives).values({ sessionId: LANDING_DONE, runId: "r", archivedAt: ctx.clock.now(), archivedWith: PARENT_ID });

      // Act
      await request(ctx.app).delete(`/v1/sessions/${PARENT_ID}/archive`).expect(204);

      // Assert
      expect(await archived()).toEqual([]);
    });
  });
});
