import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { eq } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { attachmentSchema } from "../../src/features/attachments/attachments.schema.js";
import { sessionLandings, sessionNames, sessionOrchestrators } from "../../src/features/sessions/sessions.table.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import { ticketsResponseSchema } from "../../src/features/tickets/tickets.schema.js";
import { buildBug, buildPendingFile, buildProjectFile, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { BUG_MONITOR_ROOT, createTestContext, LAUNCHED_SESSION_ID } from "../setup.js";

// `ticket` BR-24, BR-25, `workbench` FR-67: a ticket launched as an orchestrator, its children linked, its status and stall.

const ORCH = "7a1c3e5b-2d4f-4a68-9b0c-1e3f5a7c9d21";
const CHILD_A = "c-a";
const CHILD_B = "c-b";
const WORKTREE = "export";
const HANDED = "2026-11-23T09:00:00.000Z";

describe("a ticket launched as an orchestrator", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let root: string;
  let id: string;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
    root = ctx.code.repo("ledger-api").replace(/\\/g, "/");
    id = rootKeyOf(root);
    ctx.seed.project(buildProjectFile({ root }));
    ctx.clock.set("2026-11-23T10:00:00.000Z");
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
  });

  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  const list = async () => ticketsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/tickets`).expect(200)).body).tickets;
  const launch = (body: object = { mode: "orchestrator" }) => request(ctx.app).post(`/v1/projects/${id}/tickets/1/launch`).send(body);
  const startChild = (childId: string, extra: object = {}, parentSessionId = ORCH) => {
    ctx.answerLaunch(() => Promise.resolve({ id: `bg-${childId}`, sessionId: childId }));
    return request(ctx.app).post(`/v1/projects/${id}/sessions`).send({ folder: root, command: "/selo-flow:fastlane Export --questions none", title: "Export", isAutoMode: true, parentSessionId, ...extra }).expect(201);
  };
  const path = () => `${root}/.claude/worktrees/${WORKTREE}`;
  const session = (sessionId: string, phase: "working" | "turn-ended" | "job-done" | "awaiting-answer", { status = "live", folder = root, sha }: { status?: string; folder?: string; sha?: string } = {}) =>
    ctx.seed.session(buildSessionFile({ sessionId, root: folder, status, current: buildRun({ phase, ...(sha === undefined ? {} : { commits: [{ sha, subject: "feat(home): export" }] }) }) }));
  // A dev ticket handed to the orchestrator ORCH, which started `children` (each at HANDED, or at the time given).
  const orchestratedDoc = (...children: (string | [string, string])[]) =>
    JSON.stringify({
      next: 2,
      tickets: [
        {
          id: 1, type: "dev", status: "in_progress", isStatusManual: false, title: "Export", fields: {}, estimate: null, intake: "manual", rawText: null, suggestedType: null, source: null,
          createdAt: HANDED, handedAt: HANDED, sessionId: ORCH, launchMode: "orchestrator", landed: null, researchSessionId: null,
          history: [
            { at: HANDED, kind: "session", from: null, to: ORCH },
            { at: HANDED, kind: "launched", from: "new", to: "in_progress", mode: "orchestrator" },
            ...children.map((c) => (typeof c === "string" ? { at: HANDED, kind: "session", from: ORCH, to: c } : { at: c[1], kind: "session", from: ORCH, to: c[0] })),
          ],
        },
      ],
    });
  const orchestrated = (...children: (string | [string, string])[]) => write(".planning/tickets.json", orchestratedDoc(...children));
  const entry = (sha: string) =>
    write(`.git/selo/landings/${WORKTREE}.json`, JSON.stringify({ worktree: WORKTREE, path: path(), branch: WORKTREE, baseBranch: "main", sha, subject: "feat(home): export", changelog: "- Ajouté — Export.", readyAt: "2026-11-23T09:30:00.000Z", status: "ready" }));
  // CHILD_A's work landed: its commit in the changelog, its landing recorded.
  const landChildA = async () => {
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", env: { ...process.env, GIT_COMMITTER_DATE: "2026-11-23T09:45:00Z" } }).trim();
    git("init", "-q", "-b", "main");
    for (const [key, value] of [["user.email", "test@example.com"], ["user.name", "Test"], ["commit.gpgsign", "false"], ["core.autocrlf", "false"]] as const) git("config", key, value);
    write(".planning/changelog.md", "# Changelog\n\n## 0.2 — 2026-11-23\n\n- Ajouté — Export.\n");
    git("add", "--", ".planning/changelog.md");
    git("commit", "-q", "-m", "feat(home): export");
    session(CHILD_A, "job-done", { status: "ended", folder: path(), sha: "aaaaaaa1" });
    await ctx.db.insert(sessionLandings).values({ sessionId: "s-landing", worktree: WORKTREE, worktreePath: path(), sha: "aaaaaaa1", landedSessionId: CHILD_A, developingSessionId: CHILD_A, changelog: "- Ajouté — Export.", subject: "feat(home): export", linkedAt: new Date("2026-11-23T09:40:00Z") });
  };

  describe("launch (BR-24)", () => {
    const uploadAny = async (content: string, name: string) =>
      attachmentSchema.parse(
        (await request(ctx.app).post("/v1/attachments?anyType=true").set("Content-Type", "application/octet-stream").set("X-File-Name", encodeURIComponent(name)).send(Buffer.from(content)).expect(201)).body,
      );

    it("starts one orchestrator in a project with no dev agent, named and asked with the ticket's fiche and files, on the model chosen alone, then refuses a second launch", async () => {
      // Arrange
      const log = await uploadAny("trace", "trace.log");
      await request(ctx.app).post(`/v1/projects/${id}/tickets`).send({ type: "dev", title: "Export", fields: { description: "En Markdown" }, attachments: [log.id] }).expect(201);

      // Act
      const launched = await launch({ mode: "orchestrator", launch: { model: "haiku", lane: "blueprint" } });
      const again = await launch();

      // Assert
      expect(launched.status).toBe(200);
      expect(launched.body).toMatchObject({ status: "in_progress", sessionId: LAUNCHED_SESSION_ID, launchMode: "orchestrator", handedAt: "2026-11-23T10:00:00.000Z", stall: null });
      expect((launched.body.history as { kind: string; mode?: string }[]).filter((h) => h.kind === "launched")).toEqual([expect.objectContaining({ mode: "orchestrator" })]);
      expect(ctx.launches).toHaveLength(1);
      expect(ctx.launches[0]).toMatchObject({ cwd: root, model: "haiku" });
      expect(ctx.launches[0]?.command).toContain(`Ticket #1 Export\n\nEn Markdown\n\n[attached: ${log.path}]`);
      expect(ctx.launches[0]?.command).not.toContain("blueprint");
      expect(await ctx.db.select({ sessionId: sessionOrchestrators.sessionId }).from(sessionOrchestrators)).toEqual([{ sessionId: LAUNCHED_SESSION_ID }]);
      expect(await ctx.db.select({ name: sessionNames.name }).from(sessionNames)).toEqual([{ name: "#1 Export" }]);
      expect(await ctx.db.select().from(appSettings).where(eq(appSettings.key, "orchestratorEvents"))).toEqual([]);
      expect([again.status, again.body.code]).toEqual([409, "already_launched"]);
    });

    it("records each child its orchestrator starts on the ticket, the orchestrator staying its session", async () => {
      // Arrange
      await request(ctx.app).post(`/v1/projects/${id}/tickets`).send({ type: "idea", title: "Export", fields: { text: "En Markdown" } }).expect(201);
      ctx.answerLaunch(() => Promise.resolve({ id: "bg-orch", sessionId: ORCH }));
      await launch().expect(200);

      // Act
      await startChild(CHILD_A);
      const [ticket] = await list();

      // Assert
      expect(ticket).toMatchObject({ type: "dev", sessionId: ORCH, status: "in_progress", launchMode: "orchestrator" });
      expect(ticket?.history.filter((h) => h.kind === "session").map((h) => [h.from, h.to])).toEqual([
        [null, ORCH],
        [ORCH, CHILD_A],
      ]);
    });

    it("records a child on its orchestrator's ticket held by another project", async () => {
      // Arrange
      const other = ctx.code.repo("harbor-mobile").replace(/\\/g, "/");
      ctx.seed.project(buildProjectFile({ root: other }));
      mkdirSync(join(other, ".planning"), { recursive: true });
      writeFileSync(join(other, ".planning/tickets.json"), orchestratedDoc());

      // Act
      await startChild(CHILD_A);
      const [ticket] = ticketsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${rootKeyOf(other)}/tickets`).expect(200)).body).tickets;

      // Assert
      expect(ticket?.history.at(-1)).toMatchObject({ kind: "session", from: ORCH, to: CHILD_A });
      expect(await list()).toEqual([]);
    });

    it("keeps the orchestrator as the ticket's session when a child is launched with the ticket's number", async () => {
      // Arrange
      orchestrated();

      // Act
      await startChild(CHILD_A, { ticketId: 1 });
      const [ticket] = await list();

      // Assert
      expect(ticket).toMatchObject({ sessionId: ORCH, launchMode: "orchestrator" });
      expect(ticket?.history.filter((h) => h.kind === "session").map((h) => [h.from, h.to])).toEqual([
        [null, ORCH],
        [ORCH, CHILD_A],
      ]);
    });

    it("titles a child by its own request, its orchestrator by the ticket (`session` BR-75)", async () => {
      // Arrange
      session(ORCH, "turn-ended");
      session(CHILD_A, "working");
      orchestrated(CHILD_A);

      // Act
      const { sessions } = (await request(ctx.app).get("/v1/sessions").expect(200)).body as { sessions: { id: string; title: string }[] };

      // Assert
      expect(sessions.find((s) => s.id === ORCH)?.title).toBe("#1 Export");
      expect(sessions.find((s) => s.id === CHILD_A)?.title).not.toContain("#1");
    });

    it("leaves the tickets untouched for a launch under a session that is no ticket's orchestrator", async () => {
      // Arrange
      orchestrated();
      const before = await list();

      // Act
      await startChild(CHILD_A, {}, "2b4d6f80-1a3c-4e5f-8a7b-9c0d1e2f3a45");

      // Assert
      expect((await list())[0]?.history).toEqual(before[0]?.history);
    });

    it("sets the bug list's bug « lancé » on its ticket's first launch as an orchestrator", async () => {
      // Arrange
      const seloOps = ctx.code.repo(BUG_MONITOR_ROOT).replace(/\\/g, "/");
      ctx.seed.project(buildProjectFile({ root: seloOps, manifest: { name: "selo-ops" } }));
      const ownId = rootKeyOf(seloOps);
      const bug = buildBug({ id: "20261117-090000-1", status: "open" });
      ctx.bugs.write(`${bug.id}.json`, bug);
      await request(ctx.app).get(`/v1/projects/${ownId}/tickets`).expect(200);

      // Act
      const launched = await request(ctx.app).post(`/v1/projects/${ownId}/tickets/1/launch`).send({ mode: "orchestrator" });

      // Assert
      expect(launched.status).toBe(200);
      expect(launched.body).toMatchObject({ launchMode: "orchestrator", sessionId: LAUNCHED_SESSION_ID });
      expect(ctx.bugs.read(`${bug.id}.json`)).toMatchObject({ status: "launched" });
    });

    it("refuses an orchestrator's launch while the dev agent holds the ticket's work behind its question", async () => {
      // Arrange
      await ctx.db.insert(appSettings).values({ key: "devAgents", value: { [id]: { sessionId: LAUNCHED_SESSION_ID, predecessors: [] } } });
      ctx.seed.session(buildSessionFile({ sessionId: LAUNCHED_SESSION_ID, root, current: buildRun({ phase: "awaiting-answer" }) }));
      ctx.seed.pending(buildPendingFile({ sessionId: LAUNCHED_SESSION_ID }));
      await request(ctx.app).post(`/v1/projects/${id}/tickets`).send({ type: "dev", title: "Export" }).expect(201);
      await launch({}).expect(200);
      await request(ctx.app).patch(`/v1/projects/${id}/tickets/1`).send({ status: "accepted" }).expect(200);
      const held = (await list())[0]?.stall;

      // Act
      const refused = await launch();

      // Assert
      expect(held).toBe("agent_question");
      expect([refused.status, refused.body.code]).toEqual([409, "already_launched"]);
      expect(ctx.launches).toHaveLength(0);
    });
  });

  describe("status (BR-25)", () => {
    it("reads « Prêt à merger » while a child's work waits in a landing entry", async () => {
      // Arrange
      session(ORCH, "turn-ended");
      session(CHILD_A, "job-done", { status: "ended", folder: path(), sha: "aaaaaaa1" });
      orchestrated(CHILD_A);
      entry("aaaaaaa1");

      // Act, Assert
      expect((await list())[0]).toMatchObject({ landingWorktree: WORKTREE, stall: null, status: "in_progress" });
    });

    it("stays « En cours » while one child landed and another is at work, then reads « Livré » once nothing is left to run", async () => {
      // Arrange
      await landChildA();
      session(ORCH, "turn-ended");
      session(CHILD_B, "working");
      orchestrated(CHILD_A, CHILD_B);
      const running = (await list())[0];
      session(CHILD_B, "job-done", { status: "ended" });

      // Act
      const done = (await list())[0];

      // Assert
      expect(running).toMatchObject({ status: "in_progress", landed: null, stall: null });
      expect(done).toMatchObject({ status: "done", stall: null });
      expect(done?.landed).not.toBeNull();
    });

    it("stays « En cours » while its orchestrator holds chained works or is at work", async () => {
      // Arrange
      await landChildA();
      orchestrated(CHILD_A);
      session(ORCH, "turn-ended");
      await ctx.db.insert(appSettings).values({ key: "orchestratorChains", value: { [ORCH]: [{ afterSessionId: CHILD_A, work: "launch_child {}" }] } });
      const chained = (await list())[0];
      await ctx.db.delete(appSettings).where(eq(appSettings.key, "orchestratorChains"));
      session(ORCH, "working");

      // Act
      const working = (await list())[0];

      // Assert
      expect([chained?.status, chained?.landed]).toEqual(["in_progress", null]);
      expect([working?.status, working?.landed]).toEqual(["in_progress", null]);
    });

    it("keeps an archived ticket archived with its landing when its orchestrator starts a child (`ticket` BR-26)", async () => {
      // Arrange
      await landChildA();
      session(ORCH, "turn-ended");
      orchestrated(CHILD_A);
      await list();
      const doc = JSON.parse(readFileSync(join(root, ".planning/tickets.json"), "utf8")) as { tickets: Record<string, unknown>[] };
      doc.tickets[0] = { ...doc.tickets[0], status: "archived" };
      write(".planning/tickets.json", JSON.stringify(doc));

      // Act
      await startChild(CHILD_B);

      // Assert
      const stored = (JSON.parse(readFileSync(join(root, ".planning/tickets.json"), "utf8")) as { tickets: { status: string; isStatusManual: boolean; landed: unknown; history: { kind: string; to: string | null }[] }[] }).tickets[0];
      expect(stored).toMatchObject({ status: "archived", isStatusManual: false });
      expect(stored?.landed).not.toBeNull();
      expect(stored?.history.at(-1)).toMatchObject({ kind: "session", to: CHILD_B });
    });

    it("goes back to « En cours » when its orchestrator starts a child after it was delivered", async () => {
      // Arrange
      await landChildA();
      session(ORCH, "turn-ended");
      orchestrated(CHILD_A);
      const delivered = (await list())[0];

      // Act
      await startChild(CHILD_B);
      const [later] = await list();

      // Assert
      expect(delivered?.status).toBe("done");
      expect(later).toMatchObject({ status: "in_progress", landed: null });
      expect(later?.history.slice(-2)).toEqual([expect.objectContaining({ kind: "status", from: "done", to: "in_progress" }), expect.objectContaining({ kind: "session", from: ORCH, to: CHILD_B })]);
    });
  });

  describe("stall and relaunch (BR-25)", () => {
    it("never stalls while a child runs, its orchestrator's turn ended or the orchestrator ended", async () => {
      // Arrange
      session(CHILD_A, "working");
      orchestrated(CHILD_A);
      session(ORCH, "turn-ended");
      ctx.clock.set("2026-11-23T11:00:00.000Z");
      const turnEnded = (await list())[0]?.stall;
      session(ORCH, "job-done", { status: "ended" });

      // Act
      const ended = (await list())[0]?.stall;

      // Assert
      expect([turnEnded, ended]).toEqual([null, null]);
    });

    it("never stalls while a child recorded less than 10 minutes ago is not listed yet", async () => {
      // Arrange
      session(ORCH, "job-done", { status: "ended" });
      orchestrated([CHILD_A, "2026-11-23T10:55:00.000Z"]);
      ctx.clock.set("2026-11-23T11:00:00.000Z");
      const fresh = (await list())[0]?.stall;
      ctx.clock.set("2026-11-23T11:06:00.000Z");

      // Act
      const late = (await list())[0]?.stall;

      // Assert
      expect([fresh, late]).toEqual([null, "session_ended"]);
    });

    it("returns the reply's refusal on a relaunch, starting no new orchestrator", async () => {
      // Arrange
      session(ORCH, "job-done", { status: "ended" });
      orchestrated();
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: false } }).expect(200);

      // Act
      const relaunched = await launch();

      // Assert
      expect(relaunched.status).toBe(409);
      expect(ctx.resumes).toHaveLength(0);
      expect(ctx.launches).toHaveLength(0);
      expect((await list())[0]).toMatchObject({ sessionId: ORCH, stall: "session_ended" });
    });

    it("reads « Attend ta réponse » while its orchestrator waits on the person, and refuses a relaunch meanwhile", async () => {
      // Arrange
      session(ORCH, "awaiting-answer");
      session(CHILD_A, "working");
      orchestrated(CHILD_A);

      // Act
      const [waiting] = await list();
      const relaunch = await launch();

      // Assert
      expect(waiting?.stall).toBe("orchestrator_waiting");
      expect([relaunch.status, relaunch.body.code]).toEqual([409, "already_launched"]);
    });

    it("stalls once its orchestrator ended with nothing running, then goes on in the same orchestrator through a reply", async () => {
      // Arrange
      session(ORCH, "job-done", { status: "ended" });
      session(CHILD_A, "job-done", { status: "ended" });
      orchestrated(CHILD_A);
      const stalled = (await list())[0]?.stall;

      // Act
      const relaunched = await launch();

      // Assert
      expect(stalled).toBe("session_ended");
      expect(relaunched.status).toBe(200);
      expect(ctx.resumes.map((r) => r.sessionId)).toEqual([ORCH]);
      expect(ctx.resumes[0]?.prompt).toContain("#1");
      expect(ctx.launches).toHaveLength(0);
      expect(relaunched.body).toMatchObject({ sessionId: ORCH, launchMode: "orchestrator", status: "in_progress", stall: null });
      expect((await list())[0]?.stall).toBeNull();
      ctx.clock.set("2026-11-23T10:10:00.000Z");
      expect((await list())[0]?.stall).toBe("session_ended");
    });

    it("stalls once its orchestrator left the export with nothing running, then starts a new orchestrator recorded in its place", async () => {
      // Arrange
      session(CHILD_A, "job-done", { status: "ended" });
      orchestrated(CHILD_A);
      ctx.clock.set("2026-11-23T09:20:00.000Z");
      const stalled = (await list())[0]?.stall;

      // Act
      const relaunched = await launch();

      // Assert
      expect(stalled).toBe("session_gone");
      expect(ctx.resumes).toHaveLength(0);
      expect(ctx.launches).toHaveLength(1);
      expect(relaunched.body).toMatchObject({ sessionId: LAUNCHED_SESSION_ID, launchMode: "orchestrator", stall: null });
      expect((relaunched.body.history as { kind: string; to: string | null }[]).some((h) => h.kind === "session" && h.to === ORCH)).toBe(true);
    });

    it("hands the ticket to the dev agent again on an « Agent dev » relaunch, its orchestrator's mode cleared", async () => {
      // Arrange
      await ctx.db.insert(appSettings).values({ key: "devAgents", value: { [id]: { sessionId: LAUNCHED_SESSION_ID, predecessors: [] } } });
      session(ORCH, "job-done", { status: "ended" });
      orchestrated();

      // Act
      const relaunched = await launch({});

      // Assert
      expect(relaunched.status).toBe(200);
      expect(relaunched.body.launchMode).toBeUndefined();
      expect(relaunched.body).toMatchObject({ sessionId: null, status: "in_progress" });
    });
  });
});
