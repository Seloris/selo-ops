import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { eq } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { CALLER_HEADER } from "../../src/features/agent-tools/agent-tools.schema.js";
import { LaunchError } from "../../src/features/launches/launches.launcher.js";
import { attachmentSchema } from "../../src/features/attachments/attachments.schema.js";
import { sessionArchives, sessionNames, sessionOrchestrators, sessionStops } from "../../src/features/sessions/sessions.table.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import { INTAKE_JSON_SCHEMA } from "../../src/features/tickets/tickets.intake.js";
import { ticketsResponseSchema, ticketViewSchema } from "../../src/features/tickets/tickets.schema.js";
import { ESTIMATE_JSON_SCHEMA } from "../../src/features/todos/todos.estimate.js";
import { buildBug, buildPendingFile, buildProjectFile, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { BUG_MONITOR_ROOT, createTestContext, LAUNCHED_SESSION_ID } from "../setup.js";

// `ticket` BR-01 to BR-10, `workbench` FR-42 to FR-50: the board's tickets.

const slash = (path: string) => path.replace(/\\/g, "/");
const DEV_ID = LAUNCHED_SESSION_ID;

describe("tickets", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let root: string;
  let id: string;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
    root = slash(ctx.code.repo("ledger-api"));
    id = rootKeyOf(root);
    ctx.seed.project(buildProjectFile({ root }));
    ctx.clock.set("2026-11-23T10:00:00.000Z");
  });

  const writeFile = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  const stored = () => JSON.parse(readFileSync(join(root, ".planning/tickets.json"), "utf8")) as { next: number; tickets: { id: number; status: string }[] };
  const list = async () => ticketsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/tickets`).expect(200)).body).tickets;
  // BR-26: the archived tickets, read only when asked for.
  const archived = async () => ticketsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/tickets?status=archived`).expect(200)).body).tickets;
  const listAll = async () => [...(await list()), ...(await archived())].sort((a, b) => a.id - b.id);
  const create = (body: object) => request(ctx.app).post(`/v1/projects/${id}/tickets`).send(body);
  const historyOf = (body: unknown) => (body as { history: { kind: string; from: string | null; to: string | null; reason?: string }[] }).history.map((h) => [h.kind, h.from, h.to, h.reason]);
  const recordDevAgent = () => ctx.db.insert(appSettings).values({ key: "devAgents", value: { [id]: { sessionId: DEV_ID, predecessors: [] } } });
  const queued = async () => {
    const [row] = await ctx.db.select().from(appSettings).where(eq(appSettings.key, "orchestratorEvents"));
    return (row?.value ?? {}) as Record<string, { work: Record<string, unknown> }[]>;
  };

  describe("read (BR-01, BR-04)", () => {
    it("reads the ideas and to-do items as tickets once, numbered in order, and writes nothing on a read that changes nothing", async () => {
      // Arrange
      writeFile(".planning/ideas.md", "# Ideas\n\n## app\n\n- 2026-10-20 — **Thème sombre:** pour le soir.\n");
      writeFile(".planning/todo.md", "# To-do\n\n## Filtre par branche\n\n- Id: abc123\n- Launched: 2026-11-01\n");

      // Act
      const first = await list();
      const second = await list();

      // Assert
      expect(first.map((t) => [t.id, t.type, t.status, t.title])).toEqual([
        [1, "idea", "new", "Thème sombre"],
        [2, "dev", "framing", "Filtre par branche"],
      ]);
      expect(first[0]).toMatchObject({ fields: { text: "pour le soir.", scope: "app" }, intake: "import", source: { kind: "idea" } });
      expect(second).toEqual(first);
      expect(stored().next).toBe(3);
    });

    it("reads an absent file as no ticket, and refuses an unreadable one with 503 tickets_unreadable, never overwriting it", async () => {
      // Arrange
      const empty = await list();
      writeFile(".planning/tickets.json", "{ not json");

      // Act
      const res = await request(ctx.app).get(`/v1/projects/${id}/tickets`);
      const write = await create({ type: "dev", title: "X" });

      // Assert
      expect(empty).toEqual([]);
      expect([res.status, res.body.code]).toEqual([503, "tickets_unreadable"]);
      expect(write.status).toBe(503);
      expect(readFileSync(join(root, ".planning/tickets.json"), "utf8")).toBe("{ not json");
    });

    it("reads the bug list in Selo Ops' own project, its statuses moving the tickets unless the person set one (BR-05)", async () => {
      // Arrange
      const seloOps = slash(ctx.code.repo(BUG_MONITOR_ROOT));
      ctx.seed.project(buildProjectFile({ root: seloOps, manifest: { name: "selo-ops" } }));
      const ownId = rootKeyOf(seloOps);
      const bug = buildBug({ id: "20261117-090000-1", status: "open" });
      ctx.bugs.write(`${bug.id}.json`, bug);
      const read = async () => ticketsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${ownId}/tickets`).expect(200)).body).tickets;

      // Act
      const before = await read();
      ctx.bugs.write(`${bug.id}.json`, { ...bug, status: "fixed" });
      const after = await read();

      // Assert
      expect(before.map((t) => [t.type, t.status, t.source?.key])).toEqual([["bug", "new", bug.id]]);
      expect(after[0]?.status).toBe("done");
      expect(await list()).toEqual([]);
    });
  });

  describe("create and edit (BR-02, BR-07, BR-09)", () => {
    it("creates a ticket with the project's next number, 201, a dev ticket estimated", async () => {
      // Act
      const idea = await create({ type: "idea", title: "Raccourci", fields: { text: "Ctrl+K", scope: "app" } });
      const dev = await create({ type: "dev", title: "Export", status: "accepted", intake: "auto", rawText: "exporter le journal", suggestedType: "dev" });
      ctx.todoRuns[0]?.resolve({ answer: "", structuredOutput: { size: "S" }, model: "haiku", durationMs: 5, tokens: null });

      // Assert
      expect(idea.status).toBe(201);
      expect(ticketViewSchema.parse(idea.body)).toMatchObject({ id: 1, type: "idea", status: "new", fields: { text: "Ctrl+K", scope: "app" } });
      expect(ticketViewSchema.parse(dev.body)).toMatchObject({ id: 2, status: "accepted", intake: "auto", isEstimating: true });
      expect(ctx.todoRuns[0]?.input.jsonSchema).toBe(ESTIMATE_JSON_SCHEMA);
      await expect.poll(async () => (await list())[1]?.estimate?.size).toBe("S");
    });

    it("shows a ticket's shares as its size's, the ones written before included, an earlier duration kept (`todo` BR-02, BR-03)", async () => {
      // Arrange: an M's old shares under a size since chosen S, delivered or not; an old M; a duration.
      const estimates = [
        { size: "S", weeklyPercent: 0.7, fiveHourPercent: 30, duration: null, isSizeChosen: true },
        { size: "M", weeklyPercent: 0.7, fiveHourPercent: 30, duration: null, isSizeChosen: false },
        { size: "L", weeklyPercent: null, fiveHourPercent: null, duration: null, isSizeChosen: true },
        { size: "L", weeklyPercent: null, fiveHourPercent: null, duration: "~1 j", isSizeChosen: true },
        null,
      ];
      const ticket = (estimate: object | null, i: number) => ({
        id: i + 1, type: "bug", status: i === 1 ? "done" : "accepted", isStatusManual: false, title: "Rendu du logo", fields: {}, estimate, intake: "manual", rawText: null, suggestedType: null, source: null,
        createdAt: "2026-11-20T10:00:00.000Z", handedAt: null, sessionId: null, landed: i === 1 ? { sha: "abc1234", at: null } : null, researchSessionId: null, history: [],
      });
      writeFile(".planning/tickets.json", JSON.stringify({ next: 6, tickets: estimates.map(ticket) }));
      const sharesOf = (estimate: { size: string | null; weeklyPercent: number | null; fiveHourPercent: number | null; duration: string | null } | null | undefined) => estimate && [estimate.size, estimate.weeklyPercent, estimate.fiveHourPercent, estimate.duration];

      // Act
      const read = await list();
      const resized = await Promise.all([1, 4].map((n) => request(ctx.app).patch(`/v1/projects/${id}/tickets/${String(n)}`).send({ size: "M" }).expect(200)));

      // Assert
      expect([1, 2, 3, 4, 5].map((n) => sharesOf(read.find((t) => t.id === n)?.estimate))).toEqual([["S", 0.6, 4, null], ["M", 0.9, 6, null], ["L", 1.3, 10, null], ["L", null, null, "~1 j"], null]);
      expect(resized.map((r) => sharesOf(ticketViewSchema.parse(r.body).estimate))).toEqual([["M", 0.9, 6, null], ["M", null, null, "~1 j"]]);
      const written = JSON.parse(readFileSync(join(root, ".planning/tickets.json"), "utf8")) as { tickets: { id: number; estimate: Parameters<typeof sharesOf>[0] }[] };
      expect([1, 4].map((n) => sharesOf(written.tickets.find((w) => w.id === n)?.estimate))).toEqual([["M", 0.9, 6, null], ["M", null, null, "~1 j"]]);
      expect(ctx.todoRuns).toHaveLength(0);
    });

    it("refuses an empty title or an unknown type with 400, an unknown ticket with 404", async () => {
      // Act
      const results = await Promise.all([create({ type: "dev", title: " " }), create({ type: "task", title: "X" }), request(ctx.app).patch(`/v1/projects/${id}/tickets/9`).send({ title: "Y" })]);

      // Assert
      expect(results.map((r) => r.status)).toEqual([400, 400, 404]);
    });

    it("switches the type and moves the status by hand, kept in the history", async () => {
      // Arrange
      await create({ type: "idea", title: "Raccourci" });

      // Act
      const res = await request(ctx.app).patch(`/v1/projects/${id}/tickets/1`).send({ type: "dev", status: "accepted" });

      // Assert
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ type: "dev", status: "accepted", isStatusManual: true });
      expect((res.body as { history: { kind: string; from: string | null; to: string | null }[] }).history.map((h) => [h.kind, h.from, h.to])).toEqual([
        ["created", null, "new"],
        ["type", "idea", "dev"],
        ["status", "new", "accepted"],
      ]);
    });

    it("keeps a due date set at creation, changes and clears it as an edit, and refuses a day that does not exist (BR-21)", async () => {
      // Arrange
      const created = await create({ type: "bug", title: "Kookiez", dueDate: "2026-11-24" });
      const patch = (body: object) => request(ctx.app).patch(`/v1/projects/${id}/tickets/1`).send(body);

      // Act
      const changed = await patch({ dueDate: "2026-12-01" });
      const unchanged = await patch({ dueDate: "2026-12-01" });
      const cleared = await patch({ dueDate: null });
      const invalid = await Promise.all([create({ type: "dev", title: "X", dueDate: "2026-02-30" }), patch({ dueDate: "demain" }), create({ type: "dev", title: "X", dueDate: null })]);

      // Assert
      expect(created.status).toBe(201);
      expect(ticketViewSchema.parse(created.body).dueDate).toBe("2026-11-24");
      expect(ticketViewSchema.parse(changed.body).dueDate).toBe("2026-12-01");
      expect(ticketViewSchema.parse(cleared.body).dueDate).toBeNull();
      expect(stored().tickets[0]).toMatchObject({ id: 1, dueDate: null });
      expect(historyOf(cleared.body).map(([kind]) => kind)).toEqual(["created", "edited", "edited"]);
      expect(historyOf(unchanged.body)).toHaveLength(2);
      expect(invalid.map((r) => r.status)).toEqual([400, 400, 400]);
      expect((await create({ type: "idea", title: "Sans date" })).body).not.toHaveProperty("dueDate");
    });
  });

  describe("an idea accepted (BR-17)", () => {
    const patch = (ticketId: number, body: object) => request(ctx.app).patch(`/v1/projects/${id}/tickets/${String(ticketId)}`).send(body).expect(200);

    it("becomes a dev once moved from « À trier » to « Accepté », its fiche kept and its history saying why", async () => {
      // Arrange
      await create({ type: "idea", title: "Raccourci", fields: { text: "Ctrl+K", scope: "web" } });

      // Act
      const res = await patch(1, { status: "accepted" });

      // Assert
      expect(res.body).toMatchObject({ id: 1, type: "dev", status: "accepted", isStatusManual: true, fields: { text: "Ctrl+K", scope: "web", description: "Ctrl+K" } });
      expect(historyOf(res.body)).toEqual([
        ["created", null, "new", undefined],
        ["type", "idea", "dev", "accepted"],
        ["status", "new", "accepted", undefined],
      ]);
    });

    it("records « Accepter en dev » with its reason, keeping a description the idea already had", async () => {
      // Arrange
      await create({ type: "idea", title: "Raccourci", fields: { text: "Ctrl+K", description: "Ouvre la recherche" } });

      // Act
      const res = await patch(1, { type: "dev", status: "accepted" });

      // Assert
      expect(res.body).toMatchObject({ type: "dev", fields: { text: "Ctrl+K", description: "Ouvre la recherche" } });
      expect(historyOf(res.body).filter((h) => h[0] === "type")).toEqual([["type", "idea", "dev", "accepted"]]);
    });

    it("leaves a bug accepted, an idea archived, moved back from « Archivé » or created in « Accepté », as they are", async () => {
      // Arrange
      await create({ type: "bug", title: "Compteur à 0" });
      await create({ type: "idea", title: "Archivée" });
      await create({ type: "idea", title: "Restaurée", status: "accepted" });
      await patch(3, { status: "archived" });

      // Act
      await patch(1, { status: "accepted" });
      await patch(2, { status: "archived" });
      await patch(3, { status: "accepted" });

      // Assert
      expect((await listAll()).map((t) => [t.id, t.type, t.status])).toEqual([
        [1, "bug", "accepted"],
        [2, "idea", "archived"],
        [3, "idea", "accepted"],
      ]);
    });
  });

  describe("launch (BR-06)", () => {
    it("hands a dev ticket to the dev agent with its number, then refuses a second launch with 409 already_launched", async () => {
      // Arrange
      await recordDevAgent();
      await create({ type: "dev", title: "Export", fields: { description: "En Markdown" } });

      // Act
      const launched = await request(ctx.app).post(`/v1/projects/${id}/tickets/1/launch`);
      const again = await request(ctx.app).post(`/v1/projects/${id}/tickets/1/launch`);

      // Assert
      expect(launched.status).toBe(200);
      expect(launched.body).toMatchObject({ status: "framing", handedAt: "2026-11-23T10:00:00.000Z", isStatusManual: false });
      expect(await queued()).toEqual({ [DEV_ID]: [{ work: { request: "#1 Export: En Markdown", bugId: null, ticketId: 1 } }] });
      expect([again.status, again.body.code]).toEqual([409, "already_launched"]);
    });

    it("hands the launch choices the person made with the ticket (`dev-agent` BR-12)", async () => {
      // Arrange
      await recordDevAgent();
      await create({ type: "dev", title: "Export", fields: { description: "En Markdown" } });

      // Act
      const launched = await request(ctx.app).post(`/v1/projects/${id}/tickets/1/launch`).send({ launch: { lane: "blueprint", model: "haiku", effort: "high" } });

      // Assert
      expect(launched.status).toBe(200);
      expect(await queued()).toEqual({ [DEV_ID]: [{ work: { request: "#1 Export: En Markdown", bugId: null, ticketId: 1, launch: { lane: "blueprint", model: "haiku", effort: "high" } } }] });
    });

    it("hands an idea as it is, its text and scope with its number and choices, once, the ticket becoming a dev (BR-17)", async () => {
      // Arrange
      await recordDevAgent();
      await create({ type: "idea", title: "Raccourci", fields: { text: "Ctrl+K ouvre la recherche", scope: "web" } });

      // Act
      const launched = await request(ctx.app).post(`/v1/projects/${id}/tickets/1/launch`).send({ launch: { singleCommit: true } });
      const again = await request(ctx.app).post(`/v1/projects/${id}/tickets/1/launch`);

      // Assert
      expect(launched.status).toBe(200);
      expect(launched.body).toMatchObject({ id: 1, type: "dev", status: "framing", handedAt: "2026-11-23T10:00:00.000Z", fields: { text: "Ctrl+K ouvre la recherche", scope: "web", description: "Ctrl+K ouvre la recherche" } });
      expect(historyOf(launched.body)).toEqual([
        ["created", null, "new", undefined],
        ["type", "idea", "dev", "launched"],
        ["launched", "new", "framing", undefined],
      ]);
      await expect.poll(() => ctx.todoRuns.length).toBe(1);
      expect(ctx.todoRuns[0]?.input.prompt).toContain("Ctrl+K ouvre la recherche");
      expect(await queued()).toEqual({ [DEV_ID]: [{ work: { request: "#1 Raccourci: Ctrl+K ouvre la recherche\n\nScope: web", bugId: null, ticketId: 1, launch: { singleCommit: true } } }] });
      expect([again.status, again.body.code]).toEqual([409, "already_launched"]);
    });

    it("refuses a project with no dev agent with 409 no_dev_agent", async () => {
      // Arrange
      await create({ type: "bug", title: "Compteur à 0" });

      // Act
      const bug = await request(ctx.app).post(`/v1/projects/${id}/tickets/1/launch`);

      // Assert
      expect([bug.status, bug.body.code]).toEqual([409, "no_dev_agent"]);
    });

    it("records the session a launch names the ticket in", async () => {
      // Arrange
      await create({ type: "dev", title: "Export" });
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);

      // Act
      await request(ctx.app).post(`/v1/projects/${id}/sessions`).send({ folder: root, command: "/selo-flow:pilot Export", title: "Export", isAutoMode: true, ticketId: 1 }).expect(201);

      // Assert
      expect((await list())[0]).toMatchObject({ sessionId: LAUNCHED_SESSION_ID, status: "framing" });
    });

    it("names an idea's research « Recherche · #{n} {title} » (BR-10, researcher BR-10)", async () => {
      // Arrange
      await create({ type: "idea", title: "Thème sombre", fields: { text: "Pour le soir.", scope: "app" } });
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);

      // Act
      await request(ctx.app).post(`/v1/projects/${id}/tickets/1/research`).expect(200);

      // Assert
      expect(await ctx.db.select().from(sessionNames)).toEqual([{ sessionId: LAUNCHED_SESSION_ID, name: "Recherche · #1 Thème sombre", updatedAt: ctx.clock.now() }]);
      expect(ctx.launches[0]?.name).toContain("· Recherche · #1 Thème");
    });
  });

  describe("handed on to another project (BR-19, `dev-agent` BR-14, `bug-monitor` BR-17)", () => {
    const CHILD = "5e1b9d70-2c4a-4f83-8d6e-a9f0c3b7e214";

    it("hands a bug whose defect lies in another project to that project's dev agent, started for it, and follows its session and landing there", async () => {
      // Arrange: Selo Ops' board with its own dev agent; the bug's defect in ledger-api, which has no dev agent yet.
      const seloOps = slash(ctx.code.repo(BUG_MONITOR_ROOT));
      ctx.seed.project(buildProjectFile({ root: seloOps, manifest: { name: "selo-ops" } }));
      const ownId = rootKeyOf(seloOps);
      await ctx.db.insert(appSettings).values({ key: "devAgents", value: { [ownId]: { sessionId: "own-dev", predecessors: [] } } });
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
      const bug = buildBug({ id: "20261117-090000-1", status: "open", fixProjectId: id });
      ctx.bugs.write(`${bug.id}.json`, bug);
      const board = async () => ticketsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${ownId}/tickets`).expect(200)).body).tickets;
      await board();
      const worktree = `${root}/.claude/worktrees/fix`;

      // Act: handed from Selo Ops' board; ledger-api's dev agent then starts its child naming the bug and Selo Ops' ticket.
      await request(ctx.app).post(`/v1/projects/${ownId}/tickets/1/launch`).expect(200);
      ctx.answerLaunch(() => Promise.resolve({ id: "bg-5e1b", sessionId: CHILD }));
      await request(ctx.app)
        .post(`/v1/projects/${id}/sessions`)
        .send({ folder: root, command: "/selo-flow:pilot Corrige --worktree --questions none", title: "Corrige", isAutoMode: true, parentSessionId: DEV_ID, bugId: bug.id, ticketId: 1, ticketProjectId: ownId })
        .expect(201);
      ctx.seed.session(buildSessionFile({ sessionId: CHILD, root: worktree, status: "ended", current: buildRun({ phase: "job-done", commits: [{ sha: "ccccccc3", subject: "fix(app): y" }] }) }));
      writeFile(".git/selo/landings/fix.json", JSON.stringify({ worktree: "fix", path: worktree, branch: "fix", baseBranch: "main", sha: "ccccccc3", subject: "fix(app): y", changelog: "- Corrigé — Y.", readyAt: "2026-11-23T10:05:00.000Z", status: "ready" }));
      const [ticket] = await board();

      // Assert
      expect(ctx.launches[0]).toMatchObject({ cwd: root });
      expect((await queued())[DEV_ID]).toEqual([{ work: { request: expect.stringContaining("#1 ") as unknown, bugId: bug.id, ticketId: 1, originProjectId: ownId } }]);
      expect((ctx.bugs.read(`${bug.id}.json`) as { status: string }).status).toBe("launched");
      expect(ticket).toMatchObject({ sessionId: CHILD, workProjectId: id, status: "review", stall: null, landingWorktree: "fix", landingProjectId: id });
      expect(existsSync(join(root, ".planning/tickets.json"))).toBe(false);
    });

    it("keeps a bug whose fixProjectId names Selo Ops' own project, such as a selo bug now its plugins live in its checkout, with its own dev agent: nothing handed on", async () => {
      // Arrange
      const seloOps = slash(ctx.code.repo(BUG_MONITOR_ROOT));
      ctx.seed.project(buildProjectFile({ root: seloOps, manifest: { name: "selo-ops" } }));
      const ownId = rootKeyOf(seloOps);
      await ctx.db.insert(appSettings).values({ key: "devAgents", value: { [ownId]: { sessionId: DEV_ID, predecessors: [] } } });
      const bug = buildBug({ id: "20261117-090000-1", status: "open", fixProjectId: ownId });
      ctx.bugs.write(`${bug.id}.json`, bug);
      const board = async () => ticketsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${ownId}/tickets`).expect(200)).body).tickets;
      await board();

      // Act
      const launched = await request(ctx.app).post(`/v1/projects/${ownId}/tickets/1/launch`);

      // Assert
      expect(launched.status).toBe(200);
      expect(launched.body).toMatchObject({ workProjectId: null });
      expect((await queued())[DEV_ID]).toEqual([{ work: { request: expect.stringContaining("#1 ") as unknown, bugId: bug.id, ticketId: 1 } }]);
    });
  });

  describe("stalled (BR-15)", () => {
    const launch = () => request(ctx.app).post(`/v1/projects/${id}/tickets/1/launch`);
    const handOne = async () => {
      await recordDevAgent();
      await create({ type: "dev", title: "Export" });
      await launch().expect(200);
    };
    // A status set back by hand before BR-29, its hand-off kept.
    const setBack = (status: string) => {
      const doc = JSON.parse(readFileSync(join(root, ".planning/tickets.json"), "utf8")) as { tickets: Record<string, unknown>[] };
      doc.tickets[0] = { ...doc.tickets[0], status, isStatusManual: true };
      writeFile(".planning/tickets.json", JSON.stringify(doc));
    };
    const recordSession = (sessionId: string) => {
      const doc = JSON.parse(readFileSync(join(root, ".planning/tickets.json"), "utf8")) as { tickets: Record<string, unknown>[] };
      doc.tickets[0] = { ...doc.tickets[0], sessionId };
      writeFile(".planning/tickets.json", JSON.stringify(doc));
    };

    it("stalls a ticket no session started for 10 minutes after its hand-off, then launches it again once, its waiting work replaced", async () => {
      // Arrange
      await handOne();
      const before = (await list())[0];
      ctx.clock.set("2026-11-23T10:10:00.000Z");

      // Act
      const stalled = (await list())[0];
      const again = await launch();

      // Assert
      expect(before?.stall).toBeNull();
      expect(stalled?.stall).toBe("no_session");
      expect(again.status).toBe(200);
      expect(again.body).toMatchObject({ status: "framing", handedAt: "2026-11-23T10:10:00.000Z", sessionId: null, stall: null });
      expect(await queued()).toEqual({ [DEV_ID]: [{ work: { request: "#1 Export: Export", bugId: null, ticketId: 1 } }] });
      expect((await list())[0]?.history.filter((h) => h.kind === "launched")).toHaveLength(2);
    });

    it("stalls a ticket whose session ended with nothing to land, or that the export no longer has, its old session kept in the history", async () => {
      // Arrange
      await handOne();
      ctx.seed.session(buildSessionFile({ sessionId: "s-ended", root, status: "ended" }));
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
      await request(ctx.app).post(`/v1/projects/${id}/sessions`).send({ folder: root, command: "/selo-flow:pilot Export", title: "Export", isAutoMode: true, ticketId: 1 }).expect(201);
      const gone = (await list())[0]?.stall;
      ctx.clock.set("2026-11-23T10:10:00.000Z");
      const goneLater = (await list())[0]?.stall;

      // Act
      recordSession("s-ended");
      const ended = (await list())[0];
      const again = await launch();

      // Assert
      expect([gone, goneLater, ended?.stall]).toEqual([null, "session_gone", "session_ended"]);
      expect(again.body).toMatchObject({ sessionId: null, stall: null });
      expect(again.body.history.some((h: { kind: string; to: string | null }) => h.kind === "session" && h.to === LAUNCHED_SESSION_ID)).toBe(true);
    });

    it("stalls no ticket whose session waits for the quota's reset, its process ended, and resumes it no more once launched again (`session` BR-116)", async () => {
      // Arrange
      await handOne();
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
      // Not the default answer's id, which a dev agent started again takes.
      const WAITING = "3b8d5f12-7c4e-4a96-8f01-d5e2a9c6b730";
      ctx.answerLaunch(() => Promise.resolve({ id: "bg-3b8d", sessionId: WAITING }));
      await request(ctx.app).post(`/v1/projects/${id}/sessions`).send({ folder: root, command: "/selo-flow:pilot Export", title: "Export", isAutoMode: true, ticketId: 1 }).expect(201);
      ctx.answerLaunch(() => Promise.resolve({ id: "bg-1234", sessionId: LAUNCHED_SESSION_ID }));
      // Past the quotas read at the launch.
      const at = "2026-11-23T10:05:00.000Z";
      ctx.clock.set(at);
      ctx.seed.session(buildSessionFile({ sessionId: WAITING, root, status: "ended", close: { ok: false, blockers: ["not-done"] }, writtenAt: at, current: buildRun({ phase: "stopped", error: "rate_limit", updatedAt: at }) }));
      ctx.answerUsage(() => Promise.resolve({ fiveHour: { utilization: 100, resetsAt: "2026-11-23T11:00:00.000Z" }, sevenDay: null }));
      const watch = ctx.watch();
      await watch.tick();
      const sessionNow = async () => (await request(ctx.app).get("/v1/sessions").expect(200)).body.sessions.find((s: { id: string }) => s.id === WAITING);
      const during = [(await sessionNow()).state, (await list())[0]?.stall];

      // Act
      recordSession("s-again");
      await watch.tick();
      ctx.answerUsage(() => Promise.resolve({ fiveHour: { utilization: 5, resetsAt: "2026-11-23T16:00:00.000Z" }, sevenDay: null }));
      ctx.clock.set("2026-11-23T11:05:00.000Z");
      // Read here: the app keeps its last quotas from one test to the next, and the limit would hold the launches after it.
      await request(ctx.app).get("/v1/usage").expect(200);
      await watch.tick();
      const after = await sessionNow();

      // Assert
      expect(during).toEqual(["working", null]);
      expect(ctx.resumes.filter((r) => r.sessionId === WAITING)).toEqual([]);
      expect(after).toMatchObject({ state: "stopped", quotaWait: null });
    });

    it("launches a stalled ticket of the bug list again, its bug left « lancé » and its first work replaced", async () => {
      // Arrange
      const seloOps = slash(ctx.code.repo(BUG_MONITOR_ROOT));
      ctx.seed.project(buildProjectFile({ root: seloOps, manifest: { name: "selo-ops" } }));
      const ownId = rootKeyOf(seloOps);
      await ctx.db.insert(appSettings).values({ key: "devAgents", value: { [ownId]: { sessionId: DEV_ID, predecessors: [] } } });
      const bug = buildBug({ id: "20261117-090000-1", status: "open" });
      ctx.bugs.write(`${bug.id}.json`, bug);
      const tickets = async () => ticketsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${ownId}/tickets`).expect(200)).body).tickets;
      await tickets();
      await request(ctx.app).post(`/v1/projects/${ownId}/tickets/1/launch`).expect(200);
      ctx.bugs.write(`${bug.id}.json`, { ...bug, status: "launched" });
      ctx.clock.set("2026-11-23T10:10:00.000Z");

      // Act
      const stall = (await tickets())[0]?.stall;
      const again = await request(ctx.app).post(`/v1/projects/${ownId}/tickets/1/launch`);

      // Assert
      expect(stall).toBe("no_session");
      expect(again.status).toBe(200);
      expect((await queued())[DEV_ID]?.map((e) => [e.work.bugId, e.work.ticketId])).toEqual([[null, 1]]);
    });

    it("never stalls a ticket whose session runs, and refuses its launch with 409 already_launched", async () => {
      // Arrange
      await handOne();
      ctx.seed.session(buildSessionFile({ sessionId: "s-live", root }));
      recordSession("s-live");
      ctx.clock.set("2026-11-23T12:00:00.000Z");

      // Act
      const live = (await list())[0];
      const refused = await launch();

      // Assert
      expect(live?.stall).toBeNull();
      expect([refused.status, refused.body.code]).toEqual([409, "already_launched"]);
    });

    it("reads an old status set by hand on a handed ticket from its session: « Prêt à merger » with nothing waiting stalls (kookiz #7)", async () => {
      // Arrange
      await handOne();
      ctx.seed.session(buildSessionFile({ sessionId: "s-done", root, current: buildRun({ phase: "job-done" }) }));
      const doc = JSON.parse(readFileSync(join(root, ".planning/tickets.json"), "utf8")) as { tickets: Record<string, unknown>[] };
      doc.tickets[0] = { ...doc.tickets[0], sessionId: "s-done", status: "ready", isStatusManual: true };
      writeFile(".planning/tickets.json", JSON.stringify(doc));

      // Act
      const res = ticketsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/tickets`).expect(200)).body);

      // Assert
      expect(res.tickets[0]).toMatchObject({ status: "building", stall: "session_ended" });
      // « Lancer les sessions en CLI » off: its session takes no reply, « Relancer » offered.
      expect(res.gaps).toEqual([{ ticketId: 1, kind: "stalled", stall: "session_ended", sessionId: "s-done", fixes: ["relaunch", "deliver"] }]);
    });

    it("reads a handed ticket set back by hand before BR-29, nothing of it at work, as not launched, and launches it again", async () => {
      // Arrange: #240, the person dragged the handed ticket back before any session started.
      await handOne();
      setBack("accepted");
      ctx.clock.set("2026-11-23T10:10:00.000Z");

      // Act
      const read = (await list())[0];
      const again = await launch();

      // Assert
      expect(read).toMatchObject({ status: "accepted", isStatusManual: true, stall: null });
      expect(again.body).toMatchObject({ status: "framing", isStatusManual: false, stall: null });
    });

    it("says at once that its work waits behind the dev agent's question, never sent meanwhile", async () => {
      // Arrange: #240, the dev agent waits on the person's answer to its question tool, so its events stay queued.
      ctx.seed.session(buildSessionFile({ sessionId: DEV_ID, root, current: buildRun({ phase: "awaiting-answer" }) }));
      ctx.seed.pending(buildPendingFile({ sessionId: DEV_ID }));
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
      await handOne();

      // Act
      const held = (await list())[0];
      const watch = ctx.watch();
      await watch.tick();
      ctx.clock.set("2026-11-23T10:30:00.000Z");
      await watch.tick();
      await new Promise((resolve) => setTimeout(resolve, 50));

      // Assert
      expect(held?.stall).toBe("agent_question");
      expect(ctx.resumes).toEqual([]);
      expect((await queued())[DEV_ID]).toHaveLength(1);
    });

    it("sends its work to a dev agent at rest, with no hold said", async () => {
      // Arrange: the control of the case above, the same agent at rest.
      ctx.seed.session(buildSessionFile({ sessionId: DEV_ID, root, current: buildRun({ phase: "turn-ended" }) }));
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
      await handOne();

      // Act
      const atRest = (await list())[0];
      const watch = ctx.watch();
      await watch.tick();
      ctx.clock.set("2026-11-23T10:30:00.000Z");
      await watch.tick();
      await new Promise((resolve) => setTimeout(resolve, 50));

      // Assert
      expect(atRest?.stall).toBeNull();
      expect(ctx.resumes.map((r) => r.sessionId)).toEqual([DEV_ID]);
    });

    it("says its work is kept for a dev agent Selo Ops stopped, « En pause », and the edit's answer says it too", async () => {
      // Arrange
      const agent = buildSessionFile({ sessionId: DEV_ID, root, current: buildRun({ phase: "working" }) });
      ctx.seed.session(agent);
      await ctx.db.insert(sessionStops).values({ sessionId: DEV_ID, runId: agent.current!.id, stoppedAt: ctx.clock.now(), isBeforeReply: false, reason: null });
      await handOne();

      // Act
      const edited = await request(ctx.app).patch(`/v1/projects/${id}/tickets/1`).send({ title: "Export CSV" }).expect(200);

      // Assert
      expect(edited.body.stall).toBe("agent_paused");
      expect((await list())[0]?.stall).toBe("agent_paused");
    });

    it("says its work is kept for a dev agent whose turn the person cut (`session` BR-102)", async () => {
      // Arrange
      const agent = buildSessionFile({ sessionId: DEV_ID, root, current: buildRun({ phase: "working" }) });
      ctx.seed.session(agent);
      await ctx.db.insert(sessionStops).values({ sessionId: DEV_ID, runId: agent.current!.id, stoppedAt: ctx.clock.now(), isBeforeReply: false, reason: "turn" });

      // Act
      await handOne();

      // Assert
      expect((await list())[0]?.stall).toBe("agent_paused");
    });

    it("says no hold for a ticket whose work waits for another project's dev agent", async () => {
      // Arrange: the same agent, switched off, holds a work handed on from another project with the same number.
      await handOne();
      await ctx.db.insert(appSettings).values({ key: "disabledAgents", value: { [id]: ["devAgent"] } });
      await ctx.db.update(appSettings).set({ value: { [DEV_ID]: [{ work: { request: "#1 Autre", bugId: null, ticketId: 1, originProjectId: "other-project" } }] } }).where(eq(appSettings.key, "orchestratorEvents"));

      // Act
      const ticket = (await list())[0];

      // Assert
      expect(ticket?.stall).toBeNull();
    });

    it("says its work is kept for a dev agent switched off, and never once that work was sent", async () => {
      // Arrange
      await handOne();
      await ctx.db.insert(appSettings).values({ key: "disabledAgents", value: { [id]: ["devAgent"] } });

      // Act
      const kept = (await list())[0]?.stall;
      await ctx.db.delete(appSettings).where(eq(appSettings.key, "orchestratorEvents"));
      const sent = (await list())[0]?.stall;

      // Assert
      expect([kept, sent]).toEqual(["agent_paused", null]);
    });

    describe("a launch held behind another work's session (`session` BR-78)", () => {
      const HOLDER_ID = "5e1b9d70-2c4a-4f83-8d6e-a9f0c3b7e214";
      const holderFile = (phase: "working" | "job-done", extra: object = {}) => buildSessionFile({ sessionId: HOLDER_ID, root, current: buildRun({ phase, ...extra }) });
      const setting = async (key: string) => (await ctx.db.select().from(appSettings).where(eq(appSettings.key, key)))[0]?.value;
      const child = (ticketId: number) =>
        request(ctx.app).post(`/v1/projects/${id}/sessions`).send({ folder: root, command: `/selo-flow:pilot #${String(ticketId)} --worktree --questions none`, title: `#${String(ticketId)}`, isAutoMode: true, ticketId, parentSessionId: DEV_ID, touches: ["settings"] });
      // #1 handed to the dev agent, #2 launched and holding the sheet, #1's launch held behind it.
      const holdOne = async () => {
        await handOne();
        await create({ type: "dev", title: "Réglages", status: "accepted" }).expect(201);
        await request(ctx.app).post(`/v1/projects/${id}/tickets/2/launch`).expect(200);
        await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
        await ctx.db.insert(sessionOrchestrators).values({ sessionId: DEV_ID, request: null, launchedAt: ctx.clock.now() });
        ctx.seed.session(buildSessionFile({ sessionId: DEV_ID, root, current: buildRun({ phase: "turn-ended" }) }));
        ctx.answerLaunch(() => Promise.resolve({ id: "bg-5e1b", sessionId: HOLDER_ID }));
        await child(2).expect(201);
        ctx.seed.session(holderFile("working"));
        // The hand-offs were sent to the dev agent, which made the launches above.
        await ctx.db.delete(appSettings).where(eq(appSettings.key, "orchestratorEvents"));
        await child(1).expect(202);
      };
      const read = async () => {
        const res = ticketsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/tickets`).expect(200)).body);
        return { ticket: res.tickets.find((t) => t.id === 1), gaps: res.gaps.filter((g) => g.ticketId === 1) };
      };
      const release = async () => {
        const watch = ctx.watch();
        await watch.tick();
        ctx.seed.session(holderFile("job-done"));
        await watch.tick();
        return watch;
      };
      // Its holder done, its start refused: the launch given back to its orchestrator.
      const giveBack = async () => {
        ctx.answerLaunch(() => Promise.reject(new LaunchError("launch-failed", "disk full")));
        const watch = await release();
        await vi.waitFor(async () => expect(await setting("orchestratorChains")).toEqual({}));
        return watch;
      };

      it("reads it waiting at once and past 10 minutes, behind the other ticket, neither stalled nor out of sync", async () => {
        // Arrange
        await holdOne();

        // Act
        const atOnce = await read();
        ctx.clock.set("2026-11-23T12:00:00.000Z");
        const later = await read();

        // Assert
        for (const { ticket, gaps } of [atOnce, later]) {
          expect(ticket).toMatchObject({ status: "framing", stall: "queued", queuedBehind: { sessionId: HOLDER_ID, ticketId: 2 } });
          expect(gaps).toEqual([]);
        }
      });

      it("names the holder's session alone when no ticket of the project recorded it", async () => {
        // Arrange
        await holdOne();
        await request(ctx.app).delete(`/v1/projects/${id}/tickets/2`).expect(204);
        await ctx.db.insert(sessionNames).values({ sessionId: HOLDER_ID, name: "Verbosité", updatedAt: ctx.clock.now() });

        // Act
        const { ticket } = await read();

        // Assert
        expect(ticket?.queuedBehind).toEqual({ sessionId: HOLDER_ID, name: "Verbosité", ticketId: null });
      });

      it("refuses its launch and its relaunch, so that it never starts twice", async () => {
        // Arrange
        await holdOne();
        ctx.clock.set("2026-11-23T12:00:00.000Z");

        // Act
        const again = await launch();
        const moved = await request(ctx.app).post(`/v1/projects/${id}/tickets/1/move`).send({ status: "framing", action: "relaunch" });

        // Assert
        expect([again.status, again.body.code]).toEqual([409, "already_launched"]);
        expect([moved.status, moved.body.code]).toEqual([409, "move_refused"]);
        expect(await queued()).toEqual({});
      });

      it("still waits, behind nothing, once given back, then 10 minutes after the dev agent got it, and only then stalls", async () => {
        // Arrange
        await holdOne();
        ctx.clock.set("2026-11-23T11:00:00.000Z");
        const watch = await giveBack();

        // Act
        const unsent = (await read()).ticket;
        ctx.clock.set("2026-11-23T11:05:00.000Z");
        await watch.tick();
        await vi.waitFor(async () => expect(await queued()).toEqual({}));
        const sent = (await read()).ticket;
        ctx.clock.set("2026-11-23T11:15:00.000Z");
        const forgotten = (await read()).ticket;

        // Assert
        expect(await setting("orchestratorChains")).toEqual({});
        for (const t of [unsent, sent]) expect(t).toMatchObject({ stall: "queued", queuedBehind: null });
        expect(forgotten).toMatchObject({ stall: "no_session", queuedBehind: null });
      });

      it("says the dev agent's question once given back behind it", async () => {
        // Arrange
        await holdOne();
        ctx.seed.session(buildSessionFile({ sessionId: DEV_ID, root, current: buildRun({ phase: "awaiting-answer" }) }));
        ctx.seed.pending(buildPendingFile({ sessionId: DEV_ID }));
        await giveBack();

        // Act
        const { ticket } = await read();

        // Assert
        expect(ticket).toMatchObject({ stall: "agent_question", queuedBehind: null });
      });

      it("waits no more once the dev agent launched it again, even when its session ended at once", async () => {
        // Arrange
        await holdOne();
        ctx.clock.set("2026-11-23T11:00:00.000Z");
        const watch = await giveBack();
        ctx.clock.set("2026-11-23T11:05:00.000Z");
        await watch.tick();
        await vi.waitFor(async () => expect(await queued()).toEqual({}));
        ctx.clock.set("2026-11-23T11:06:00.000Z");
        ctx.answerLaunch(() => Promise.resolve({ id: "bg-s1", sessionId: "s-1" }));
        await child(1).expect(201);

        // Act
        const launched = (await read()).ticket;
        ctx.seed.session(buildSessionFile({ sessionId: "s-1", root, status: "ended" }));
        const ended = (await read()).ticket;

        // Assert
        expect(launched).toMatchObject({ sessionId: "s-1", stall: null, queuedBehind: null });
        expect(ended).toMatchObject({ stall: "session_ended", queuedBehind: null });
      });

      it("waits for a ticket launched again whose earlier session ended", async () => {
        // Arrange
        await holdOne();
        ctx.seed.session(buildSessionFile({ sessionId: "s-ended", root, status: "ended" }));
        recordSession("s-ended");

        // Act
        const { ticket } = await read();

        // Assert
        expect(ticket).toMatchObject({ sessionId: "s-ended", stall: "queued", queuedBehind: { ticketId: 2 } });
      });

      const ORCHESTRATOR_ID = "9a7c2f10-6b3d-4e58-9c21-d4f0a8b7e635";
      const work = (args: object = {}) => `launch_child ${JSON.stringify({ projectId: id, ticketId: 1, touches: ["settings"], ...args })}`;
      const write = async (key: string, value: unknown) => {
        await ctx.db.delete(appSettings).where(eq(appSettings.key, key));
        await ctx.db.insert(appSettings).values({ key, value });
      };
      // #1's launch given back to `orchestratorId`, not sent yet.
      const giveBackTo = async (orchestratorId: string) => {
        await write("orchestratorChains", {});
        await write("orchestratorEvents", { [orchestratorId]: [{ sessionId: HOLDER_ID, state: "job-done", request: null, question: null, recap: null, chained: [work()] }] });
      };
      const move = (body: object, ticketId = 1) => request(ctx.app).post(`/v1/projects/${id}/tickets/${String(ticketId)}/move`).send(body);
      const askingAgent = () => {
        ctx.seed.session(buildSessionFile({ sessionId: DEV_ID, root, current: buildRun({ phase: "awaiting-answer" }) }));
        ctx.seed.pending(buildPendingFile({ sessionId: DEV_ID }));
      };
      const heldAnywhere = async () => JSON.stringify([await setting("orchestratorChains"), await setting("orchestratorEvents"), await setting("orchestratorReleased")]).includes("ticketId");

      it("says the dev agent's question for a ticket whose earlier session ended, and a relaunch replaces the launch given back", async () => {
        // Arrange
        await holdOne();
        ctx.seed.session(buildSessionFile({ sessionId: "s-ended", root, status: "ended" }));
        recordSession("s-ended");
        askingAgent();
        await giveBack();

        // Act
        const { ticket, gaps } = await read();
        const resumed = await move({ status: "framing", action: "resume" });
        await launch().expect(200);

        // Assert
        expect(ticket).toMatchObject({ sessionId: "s-ended", stall: "agent_question", queuedBehind: null });
        expect(gaps).toEqual([]);
        expect([resumed.status, resumed.body.code]).toEqual([409, "move_refused"]);
        expect(await heldAnywhere()).toBe(true);
        expect((await queued())[DEV_ID]?.filter((e) => "chained" in e)).toEqual([]);
        expect((await queued())[DEV_ID]?.filter((e) => "work" in e)).toHaveLength(1);
      });

      it.each([
        ["set back", { status: "accepted", action: "stop" }],
        ["archived", { status: "archived", action: "stop" }],
        ["marked delivered", { status: "done", action: "deliver" }],
      ])("forgets the launch of a ticket %s, never given back once its holder landed (BR-29)", async (_name, body) => {
        // Arrange
        await holdOne();

        // Act
        await move(body).expect(200);
        const { ticket } = await read();
        await release();

        // Assert
        expect(ticket?.stall ?? null).toBeNull();
        expect(await heldAnywhere()).toBe(false);
      });

      it("launches again a ticket set back, once", async () => {
        // Arrange
        await holdOne();
        await move({ status: "accepted", action: "stop" }).expect(200);

        // Act
        await launch().expect(200);
        await release();

        // Assert
        await vi.waitFor(async () => expect(await queued()).toEqual({}));
        expect((await read()).ticket).toMatchObject({ status: "framing", stall: null });
        expect(await heldAnywhere()).toBe(false);
        const prompts = ctx.resumes.map((r) => JSON.stringify(r)).join("\n");
        expect(prompts.split("#1 Export")).toHaveLength(2);
        expect(prompts).not.toContain("launch_child {");
      });

      it.each(["unsent", "sent"])("forgets a launch given back, %s, once its ticket is archived", async (stage) => {
        // Arrange
        await holdOne();
        if (stage === "unsent") await giveBackTo(DEV_ID);
        else {
          await write("orchestratorChains", {});
          await write("orchestratorReleased", [{ work: work(), at: ctx.clock.now().toISOString() }]);
        }
        const before = (await read()).ticket?.stall;

        // Act
        await move({ status: "archived", action: "stop" }).expect(200);

        // Assert
        expect(before).toBe("queued");
        expect(await heldAnywhere()).toBe(false);
      });

      it.each(["archived", "stopped", "gone"])("ignores a launch held for an orchestrator %s, the ticket launched again in its place", async (how) => {
        // Arrange
        await holdOne();
        const orchestrator = buildSessionFile({ sessionId: ORCHESTRATOR_ID, root, current: buildRun({ phase: "working" }) });
        ctx.seed.session(orchestrator);
        await write("orchestratorChains", { [ORCHESTRATOR_ID]: [{ afterSessionId: HOLDER_ID, work: work(), touches: ["settings"], at: ctx.clock.now().toISOString() }] });
        ctx.clock.set("2026-11-23T10:30:00.000Z");
        const before = (await read()).ticket?.stall;

        // Act
        if (how === "gone") await write("orchestratorChains", { "no-such-session": [{ afterSessionId: HOLDER_ID, work: work(), touches: ["settings"] }] });
        else if (how === "archived") await ctx.db.insert(sessionArchives).values({ sessionId: ORCHESTRATOR_ID, runId: orchestrator.current!.id, archivedAt: ctx.clock.now() });
        else await ctx.db.insert(sessionStops).values({ sessionId: ORCHESTRATOR_ID, runId: orchestrator.current!.id, stoppedAt: ctx.clock.now(), isBeforeReply: false, reason: null });
        const after = (await read()).ticket?.stall;
        const again = await launch();

        // Assert
        expect([before, after]).toEqual(["queued", "no_session"]);
        expect(again.status).toBe(200);
        expect(await setting("orchestratorChains")).toEqual({});
      });

      it.each([
        ["off", "agent_paused"],
        ["paused", "agent_paused"],
        ["asking", "agent_question"],
      ])("says the hold of another project's dev agent %s, once the launch is given back to it", async (how, stall) => {
        // Arrange
        await holdOne();
        const agent = buildSessionFile({ sessionId: ORCHESTRATOR_ID, root, current: buildRun({ phase: how === "asking" ? "awaiting-answer" : "working" }) });
        ctx.seed.session(agent);
        if (how === "asking") ctx.seed.pending(buildPendingFile({ sessionId: ORCHESTRATOR_ID }));
        await write("devAgents", { [id]: { sessionId: DEV_ID, predecessors: [] }, "other-project": { sessionId: ORCHESTRATOR_ID, predecessors: [] } });
        await giveBackTo(ORCHESTRATOR_ID);
        if (how === "off") await write("disabledAgents", { "other-project": ["devAgent"] });
        if (how === "paused") await ctx.db.insert(sessionStops).values({ sessionId: ORCHESTRATOR_ID, runId: agent.current!.id, stoppedAt: ctx.clock.now(), isBeforeReply: false, reason: null });

        // Act
        const { ticket } = await read();

        // Assert
        expect(ticket).toMatchObject({ stall, queuedBehind: null });
      });

      it("reads waiting too a ticket never handed from the board, its launch refused, and forgets that launch once archived", async () => {
        // Arrange
        await holdOne();
        await create({ type: "dev", title: "Tri", status: "accepted" }).expect(201);
        await child(3).expect(202);
        const read3 = async () => (await list()).find((t) => t.id === 3);

        // Act
        const waiting = await read3();
        const launched = await request(ctx.app).post(`/v1/projects/${id}/tickets/3/launch`);
        const moved = await move({ status: "framing", action: "launch" }, 3);
        await request(ctx.app).patch(`/v1/projects/${id}/tickets/3`).send({ status: "archived" }).expect(200);

        // Assert
        expect(waiting).toMatchObject({ status: "accepted", handedAt: null, stall: "queued", queuedBehind: { ticketId: 2 } });
        for (const res of [launched, moved]) expect([res.status, res.body.code]).toEqual([409, "already_launched"]);
        expect((await setting("orchestratorChains") as Record<string, unknown[]>)[DEV_ID]).toHaveLength(1);
      });

      it("keeps the held launch of a ticket accepted out of triage, and forgets it once put back there", async () => {
        // Arrange
        await holdOne();
        await create({ type: "dev", title: "Tri" }).expect(201);
        await child(3).expect(202);
        const patch = (status: string) => request(ctx.app).patch(`/v1/projects/${id}/tickets/3`).send({ status }).expect(200);

        // Act
        const accepted = (await patch("accepted")).body as { stall: string | null };
        const back = (await patch("new")).body as { stall: string | null };

        // Assert
        expect([accepted.stall, back.stall]).toEqual(["queued", null]);
      });

      it("holds several launches behind one session, the oldest started once it is free, the next behind it, back to its real state once dropped", async () => {
        // Arrange
        const NEXT_ID = "c3d9e8f7-1a2b-4c5d-8e6f-0a1b2c3d4e5f";
        await holdOne();
        await create({ type: "dev", title: "Tri", status: "accepted" }).expect(201);
        ctx.clock.set(new Date(ctx.clock.now().getTime() + 1_000).toISOString());
        await child(3).expect(202);
        const both = await list();
        ctx.answerLaunch(() => Promise.resolve({ id: "bg-c3d9", sessionId: NEXT_ID }));

        // Act
        await release();
        await vi.waitFor(async () => expect(await setting("orchestratorChains")).toEqual({ [DEV_ID]: [expect.objectContaining({ afterSessionId: NEXT_ID })] }));
        const [started, next] = [await list(), await queued()];
        const tools = (path: string) => `/v1/agent-tools/${path}`;
        const { held } = (await request(ctx.app).get(tools("list_children")).set(CALLER_HEADER, DEV_ID).expect(200)).body as { held: { heldId: string }[] };
        await request(ctx.app).post(tools("drop_held")).set(CALLER_HEADER, DEV_ID).send({ heldId: held[0]?.heldId }).expect(200);
        const dropped = (await list()).find((t) => t.id === 3);

        // Assert
        for (const n of [1, 3]) expect(both.find((t) => t.id === n)).toMatchObject({ stall: "queued", queuedBehind: { ticketId: 2 } });
        expect(started.find((t) => t.id === 1)).toMatchObject({ sessionId: NEXT_ID, stall: null, queuedBehind: null });
        expect(started.find((t) => t.id === 3)).toMatchObject({ stall: "queued", queuedBehind: { sessionId: NEXT_ID, ticketId: 1 } });
        expect(next).toEqual({});
        expect(dropped).toMatchObject({ stall: null, queuedBehind: null });
      });

      it.each([
        ["the quota", "queued"],
        ["its dev agent switched off", "agent_paused"],
        ["the quota, its dev agent asking", "queued"],
      ])("says nothing holds a launch any more while %s forbids its start", async (what, stall) => {
        // Arrange
        await holdOne();
        if (what.startsWith("the quota")) ctx.answerUsage(() => Promise.resolve({ fiveHour: { utilization: 95, resetsAt: "2099-01-01T00:00:00.000Z" }, sevenDay: null }));
        else await ctx.db.insert(appSettings).values({ key: "disabledAgents", value: { [id]: ["devAgent"] } });
        if (what.endsWith("asking")) askingAgent();
        // Past the 5 minutes a quota read is kept.
        ctx.clock.set(new Date(ctx.clock.now().getTime() + 6 * 60_000).toISOString());

        // Act
        await release();
        const { ticket } = await read();
        // The last quota read outlives the test.
        ctx.answerUsage(() => Promise.resolve({ fiveHour: { utilization: 0, resetsAt: null }, sevenDay: null }));
        ctx.clock.set(new Date(ctx.clock.now().getTime() + 6 * 60_000).toISOString());
        await request(ctx.app).get("/v1/usage").expect(200);

        // Assert
        expect(ticket).toMatchObject({ stall, queuedBehind: null });
        expect((await setting("orchestratorChains") as Record<string, unknown[]>)[DEV_ID]).toHaveLength(1);
      });

      it("forgets its held launch once a session is started for it another way, so that it starts once", async () => {
        // Arrange
        await holdOne();
        ctx.answerLaunch(() => Promise.resolve({ id: "bg-s1", sessionId: "s-1" }));

        // Act
        await request(ctx.app).post(`/v1/projects/${id}/sessions`).send({ folder: root, command: "/selo-flow:pilot #1", title: "#1", isAutoMode: true, ticketId: 1, parentSessionId: DEV_ID }).expect(201);

        // Assert
        expect(await setting("orchestratorChains")).toEqual({});
      });

      it("ignores a launch chained after a child, which waits on no sheet (`session` BR-71)", async () => {
        // Arrange
        await holdOne();
        await write("orchestratorChains", { [DEV_ID]: [{ afterSessionId: HOLDER_ID, work: work({ touches: undefined }) }] });

        // Act
        const waiting = (await read()).ticket;
        await release();
        const unsent = (await read()).ticket;

        // Assert
        for (const t of [waiting, unsent]) expect(t).toMatchObject({ stall: null, queuedBehind: null });
      });

      it("ignores a held work that names no ticket, or another project's", async () => {
        // Arrange
        await holdOne();
        const launchOf = (args: object) => ({ afterSessionId: HOLDER_ID, touches: ["settings"], work: `launch_child ${JSON.stringify(args)}` });
        await ctx.db
          .update(appSettings)
          .set({ value: { [DEV_ID]: [{ afterSessionId: HOLDER_ID, work: "Lance la suite de #1" }, launchOf({ projectId: id }), launchOf({ projectId: id, ticketId: 1, ticketProjectId: "other-project" })] } })
          .where(eq(appSettings.key, "orchestratorChains"));

        // Act
        const { ticket } = await read();

        // Assert
        expect(ticket).toMatchObject({ stall: null, queuedBehind: null });
      });
    });

    it("moves a ticket set back by hand to « En cours » once the session it was handed for starts", async () => {
      // Arrange
      await handOne();
      setBack("accepted");
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);

      // Act
      await request(ctx.app).post(`/v1/projects/${id}/sessions`).send({ folder: root, command: "/selo-flow:pilot Export", title: "Export", isAutoMode: true, ticketId: 1 }).expect(201);

      // Assert
      expect((await list())[0]).toMatchObject({ status: "framing", isStatusManual: false, sessionId: LAUNCHED_SESSION_ID });
    });

    it("leaves an archived ticket archived when its session starts", async () => {
      // Arrange
      await handOne();
      await request(ctx.app).post(`/v1/projects/${id}/tickets/1/move`).send({ status: "archived", action: "stop" }).expect(200);
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);

      // Act
      await request(ctx.app).post(`/v1/projects/${id}/sessions`).send({ folder: root, command: "/selo-flow:pilot Export", title: "Export", isAutoMode: true, ticketId: 1 }).expect(201);

      // Assert
      expect((await archived())[0]).toMatchObject({ status: "archived", isStatusManual: true, stall: null });
    });
  });

  describe("attachments (BR-14)", () => {
    const uploadAny = async (content: string, name: string) =>
      attachmentSchema.parse(
        (await request(ctx.app).post("/v1/attachments?anyType=true").set("Content-Type", "application/octet-stream").set("X-File-Name", encodeURIComponent(name)).send(Buffer.from(content)).expect(201)).body,
      );
    const patch = (body: object) => request(ctx.app).patch(`/v1/projects/${id}/tickets/1`).send(body);

    it("keeps the files attached at creation, then adds and removes them by their whole list, each change in the history", async () => {
      // Arrange
      const log = await uploadAny("trace", "trace.log");
      const notes = await uploadAny("notes", "notes.txt");

      // Act
      const created = await create({ type: "bug", title: "Crash", attachments: [log.id] });
      const added = await patch({ attachments: [log.id, notes.id] });
      const removed = await patch({ attachments: [notes.id] });

      // Assert
      expect(created.status).toBe(201);
      expect(created.body.attachments).toEqual([{ id: log.id, name: "trace.log", isImage: false }]);
      expect(added.body.attachments).toEqual([
        { id: log.id, name: "trace.log", isImage: false },
        { id: notes.id, name: "notes.txt", isImage: false },
      ]);
      expect(removed.body.attachments).toEqual([{ id: notes.id, name: "notes.txt", isImage: false }]);
      expect((removed.body.history as { kind: string }[]).filter((h) => h.kind === "edited")).toHaveLength(2);
      expect((await list())[0]?.attachments).toEqual([{ id: notes.id, name: "notes.txt", isImage: false }]);
    });

    it("refuses a file Selo Ops does not hold with 400 attachment_unknown, and a sixth file with 400, the ticket kept", async () => {
      // Arrange
      await create({ type: "dev", title: "Export" });
      const ids = await Promise.all([1, 2, 3, 4, 5, 6].map((n) => uploadAny(String(n), `${String(n)}.txt`).then((a) => a.id)));

      // Act
      const unknown = await patch({ attachments: ["0f3c7b1e-6d2a-4c58-9a1b-2e4f6d8c0a13"] });
      const tooMany = await patch({ attachments: ids });

      // Assert
      expect([unknown.status, unknown.body.code]).toEqual([400, "attachment_unknown"]);
      expect(tooMany.status).toBe(400);
      expect((await list())[0]?.attachments).toBeUndefined();
    });

    it("hands its files to the dev agent with the launch, their references ending the request", async () => {
      // Arrange
      await recordDevAgent();
      const log = await uploadAny("trace", "trace.log");
      await create({ type: "dev", title: "Export", fields: { description: "En Markdown" }, attachments: [log.id] });

      // Act
      const launched = await request(ctx.app).post(`/v1/projects/${id}/tickets/1/launch`);

      // Assert
      expect(launched.status).toBe(200);
      expect(await queued()).toEqual({ [DEV_ID]: [{ work: { request: `#1 Export: En Markdown\n\n[attached: ${log.path}]`, bugId: null, ticketId: 1, attachments: [log.id] } }] });
    });
  });

  describe("delete (BR-13)", () => {
    const remove = (n: number) => request(ctx.app).delete(`/v1/projects/${id}/tickets/${String(n)}`);

    it("deletes a ticket with 204, its number never given again, and answers 404 for an unknown one", async () => {
      // Arrange
      await create({ type: "dev", title: "Export" });
      await create({ type: "bug", title: "Crash" });

      // Act
      const deleted = await remove(2);
      const unknown = await remove(9);
      const next = await create({ type: "idea", title: "Thème" });

      // Assert
      expect([deleted.status, unknown.status]).toEqual([204, 404]);
      expect(next.body).toMatchObject({ id: 3 });
      expect((await list()).map((t) => t.id)).toEqual([1, 3]);
    });

    it("never reads an idea or a to-do item again once its ticket is deleted, leaving their files as they are", async () => {
      // Arrange
      const ideas = "# Ideas\n\n## app\n\n- 2026-10-20 — **Thème sombre:** pour le soir.\n";
      const todo = "# To-do\n\n## Filtre par branche\n\n- Id: abc123\n";
      writeFile(".planning/ideas.md", ideas);
      writeFile(".planning/todo.md", todo);
      await list();

      // Act
      await remove(1).expect(204);
      await remove(2).expect(204);
      await create({ type: "dev", title: "Export" }).expect(201);

      // Assert
      expect((await list()).map((t) => [t.id, t.title])).toEqual([[3, "Export"]]);
      const file = stored() as ReturnType<typeof stored> & { removed?: string[] };
      expect(file.next).toBe(4);
      expect(file.removed).toEqual([expect.stringMatching(/^idea:/), "todo:abc123"]);
      expect(readFileSync(join(root, ".planning/ideas.md"), "utf8")).toBe(ideas);
      expect(readFileSync(join(root, ".planning/todo.md"), "utf8")).toBe(todo);
    });

    it("never reads a bug of the bug list again once its ticket is deleted, leaving the bug as it is", async () => {
      // Arrange
      const seloOps = slash(ctx.code.repo(BUG_MONITOR_ROOT));
      ctx.seed.project(buildProjectFile({ root: seloOps, manifest: { name: "selo-ops" } }));
      const ownId = rootKeyOf(seloOps);
      const bug = buildBug({ id: "20261117-090000-1", status: "open" });
      ctx.bugs.write(`${bug.id}.json`, bug);
      const read = async () => ticketsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${ownId}/tickets`).expect(200)).body).tickets;
      await read();

      // Act
      await request(ctx.app).delete(`/v1/projects/${ownId}/tickets/1`).expect(204);

      // Assert
      expect(await read()).toEqual([]);
      expect(ctx.bugs.read(`${bug.id}.json`)).toMatchObject({ status: "open" });
    });

    it("leaves the session started for a deleted ticket running, without its ticket", async () => {
      // Arrange
      await create({ type: "dev", title: "Export" });
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
      await remove(1).expect(204);

      // Act
      const launched = await request(ctx.app).post(`/v1/projects/${id}/sessions`).send({ folder: root, command: "/selo-flow:pilot Export", title: "Export", isAutoMode: true, ticketId: 1 });

      // Assert
      expect(launched.status).toBe(201);
      expect(await list()).toEqual([]);
    });
  });

  describe("archived (BR-26, `workbench` FR-73)", () => {
    const archiveDelivered = () => request(ctx.app).post(`/v1/projects/${id}/tickets/archive-delivered`);
    // `ticket` BR-29: « Livré » without a merge is marked by its move.
    const setStatus = (n: number, status: string) => request(ctx.app).post(`/v1/projects/${id}/tickets/${String(n)}/move`).send({ status, action: "deliver" }).expect(200);

    it("archives every « Livré » ticket in one write, set by hand with its move in its history, the others left as they are", async () => {
      // Arrange
      await create({ type: "dev", title: "Export" });
      await create({ type: "bug", title: "Crash" });
      await create({ type: "idea", title: "Thème" });
      await setStatus(1, "done");
      await setStatus(2, "done");

      // Act
      const first = await archiveDelivered().expect(200);
      const second = await archiveDelivered().expect(200);

      // Assert
      expect([first.body, second.body]).toEqual([{ archivedCount: 2 }, { archivedCount: 0 }]);
      expect((await list()).map((t) => [t.id, t.status])).toEqual([[3, "new"]]);
      const put = await archived();
      expect(put.map((t) => [t.id, t.status, t.isStatusManual])).toEqual([
        [1, "archived", true],
        [2, "archived", true],
      ]);
      expect(historyOf(put[0]).at(-1)).toEqual(["status", "done", "archived", undefined]);
    });

    it("answers 404 for an unknown project and leaves an unreadable file as it is with 503", async () => {
      // Arrange
      writeFile(".planning/tickets.json", "{ not json");

      // Act
      const unknown = await request(ctx.app).post("/v1/projects/nope/tickets/archive-delivered");
      const unreadable = await archiveDelivered();

      // Assert
      expect([unknown.status, unreadable.status]).toEqual([404, 503]);
      expect(readFileSync(join(root, ".planning/tickets.json"), "utf8")).toBe("{ not json");
    });

    it("leaves the archived tickets out of a read, giving their count and landed works, and returns them alone when asked for", async () => {
      // Arrange
      await create({ type: "dev", title: "Export" });
      await create({ type: "dev", title: "Thème" });
      const doc = JSON.parse(readFileSync(join(root, ".planning/tickets.json"), "utf8")) as { tickets: Record<string, unknown>[] };
      doc.tickets[0] = { ...doc.tickets[0], status: "archived", isStatusManual: true, landed: { sha: "abc1234", at: "2026-11-20T10:00:00.000Z" } };
      writeFile(".planning/tickets.json", JSON.stringify(doc));

      // Act
      const res = ticketsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/tickets`).expect(200)).body);
      const only = await archived();
      const refused = await request(ctx.app).get(`/v1/projects/${id}/tickets?status=done`);

      // Assert
      expect(res.tickets.map((t) => t.id)).toEqual([2]);
      expect([res.archivedCount, res.archivedLandedShas]).toEqual([1, ["abc1234"]]);
      expect(only.map((t) => t.id)).toEqual([1]);
      expect(refused.status).toBe(400);
    });

    it("never reads an archived ticket's idea or to-do item again, and keeps it archived on every later read", async () => {
      // Arrange
      writeFile(".planning/ideas.md", "# Ideas\n\n## app\n\n- 2026-10-20 — **Thème sombre:** pour le soir.\n");
      writeFile(".planning/todo.md", "# To-do\n\n## Filtre par branche\n\n- Id: abc123\n- Launched: 2026-11-01\n");
      await list();
      await setStatus(1, "done");
      await setStatus(2, "done");
      await archiveDelivered().expect(200);

      // Act
      await list();
      const after = await listAll();

      // Assert
      expect(after.map((t) => [t.id, t.status])).toEqual([
        [1, "archived"],
        [2, "archived"],
      ]);
      expect(stored().next).toBe(3);
    });

    it("keeps an archived ticket the person never moved archived when a session starts for it (BR-06)", async () => {
      // Arrange
      await create({ type: "dev", title: "Export" });
      const doc = JSON.parse(readFileSync(join(root, ".planning/tickets.json"), "utf8")) as { tickets: Record<string, unknown>[] };
      doc.tickets[0] = { ...doc.tickets[0], status: "archived", isStatusManual: false };
      writeFile(".planning/tickets.json", JSON.stringify(doc));
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);

      // Act
      await request(ctx.app).post(`/v1/projects/${id}/sessions`).send({ folder: root, command: "/selo-flow:pilot Export", title: "Export", isAutoMode: true, ticketId: 1 }).expect(201);

      // Assert
      expect(await list()).toEqual([]);
      expect((await archived())[0]).toMatchObject({ status: "archived", sessionId: LAUNCHED_SESSION_ID });
    });

    it("keeps a ticket its bug archived (« écarté ») archived when the bug is launched or fixed again (BR-05)", async () => {
      // Arrange
      const seloOps = slash(ctx.code.repo(BUG_MONITOR_ROOT));
      ctx.seed.project(buildProjectFile({ root: seloOps, manifest: { name: "selo-ops" } }));
      const ownId = rootKeyOf(seloOps);
      const bug = buildBug({ id: "20261117-090000-1", status: "dismissed" });
      ctx.bugs.write(`${bug.id}.json`, bug);
      const read = async (query = "") => ticketsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${ownId}/tickets${query}`).expect(200)).body).tickets;
      await read();

      // Act
      ctx.bugs.write(`${bug.id}.json`, { ...bug, status: "launched" });
      const launched = await read();
      ctx.bugs.write(`${bug.id}.json`, { ...bug, status: "fixed" });
      await read();
      const kept = await read("?status=archived");

      // Assert
      expect(launched).toEqual([]);
      expect(kept.map((t) => [t.status, t.isStatusManual])).toEqual([["archived", false]]);
    });
  });

  describe("generated from a recette (BR-20, `workbench` FR-61)", () => {
    const generate = (tickets: object[]) => request(ctx.app).post(`/v1/projects/${id}/tickets/batch`).send({ tickets });
    const fromCheck = (index: number, extra: object = {}) => ({ type: "bug", title: `Check ${String(index)}`, fields: { observed: "KO" }, source: { kind: "recette", key: `run-1:${String(index)}` }, reportedSessionId: "qa-session", ...extra });

    it("creates the tickets in « À trier » in one write, each recording its check and the recette's session, a dev estimated", async () => {
      // Act
      const res = await generate([fromCheck(0), fromCheck(2, { type: "dev", fields: { description: "Corriger" } })]);

      // Assert
      expect(res.status).toBe(201);
      expect((res.body as { tickets: unknown[] }).tickets.map((t) => ticketViewSchema.parse(t)).map((t) => [t.id, t.type, t.status, t.source, t.reportedSessionId])).toEqual([
        [1, "bug", "new", { kind: "recette", key: "run-1:0" }, "qa-session"],
        [2, "dev", "new", { kind: "recette", key: "run-1:2" }, "qa-session"],
      ]);
      expect(stored().next).toBe(3);
      expect(ctx.todoRuns).toHaveLength(1);
    });

    it("skips a check a ticket already records, « Créer un bug »'s included, and a check twice in the same batch", async () => {
      // Arrange
      await create(fromCheck(0)).expect(201);

      // Act
      const res = await generate([fromCheck(0), fromCheck(1), fromCheck(1, { title: "Again" })]);

      // Assert
      expect((res.body as { tickets: { id: number; title: string }[] }).tickets.map((t) => [t.id, t.title])).toEqual([[2, "Check 1"]]);
      expect((await list()).map((t) => t.source?.key)).toEqual(["run-1:0", "run-1:1"]);
    });

    it("refuses a batch with an invalid ticket, writing none, and an unreadable file with 503, never overwriting it", async () => {
      // Act
      const invalid = await generate([fromCheck(0), fromCheck(1, { title: "" })]);
      const afterInvalid = await list();
      writeFile(".planning/tickets.json", "{ not json");
      const unreadable = await generate([fromCheck(0)]);

      // Assert
      expect(invalid.status).toBe(400);
      expect(afterInvalid).toEqual([]);
      expect([unreadable.status, unreadable.body.code]).toEqual([503, "tickets_unreadable"]);
      expect(readFileSync(join(root, ".planning/tickets.json"), "utf8")).toBe("{ not json");
    });
  });

  describe("suggest (BR-03)", () => {
    const TOKENS = { input: 1200, cacheRead: 0, cacheWrite: 4800, output: 150 };
    const suggest = (text: string) => request(ctx.app).post(`/v1/projects/${id}/tickets/suggest`).send({ text }).then((r) => r);

    it("answers the run's suggestion on « Modèle de saisie », Haiku while never set", async () => {
      // Act
      const pending = suggest("quand je fais un retour bug le compteur reste à 0");
      await expect.poll(() => ctx.todoRuns.length).toBe(1);
      ctx.todoRuns[0]?.resolve({ answer: "", structuredOutput: { type: "bug", reason: "Un écart.", title: "Compteur à 0", fields: { expected: "1", observed: "0" } }, model: "haiku", durationMs: 5, tokens: TOKENS });
      const res = await pending;

      // Assert
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ type: "bug", reason: "Un écart.", title: "Compteur à 0", fields: { expected: "1", observed: "0" }, model: "haiku", tokens: TOKENS });
      expect(ctx.todoRuns[0]?.input.model).toBe("haiku");
      expect(ctx.todoRuns[0]?.input.jsonSchema).toBe(INTAKE_JSON_SCHEMA);
    });

    it("keeps the analysis' tokens on a ticket created in Auto, none on a manual one, refusing a negative count", async () => {
      // Act
      const auto = await create({ type: "bug", title: "Compteur à 0", intake: "auto", rawText: "le compteur reste à 0", suggestedType: "bug", intakeTokens: TOKENS });
      const manual = await create({ type: "bug", title: "Compteur à 1" });
      const manualWithTokens = await create({ type: "bug", title: "Compteur à 2", intake: "manual", intakeTokens: TOKENS });
      const refused = await create({ type: "bug", title: "X", intake: "auto", intakeTokens: { ...TOKENS, output: -1 } });

      // Assert
      expect([auto.status, manual.status, manualWithTokens.status, refused.status]).toEqual([201, 201, 201, 400]);
      const tickets = await list();
      expect(tickets.find((t) => t.id === 1)?.intakeTokens).toEqual(TOKENS);
      expect(tickets.find((t) => t.id === 2)?.intakeTokens).toBeUndefined();
      expect(tickets.find((t) => t.id === 3)?.intakeTokens).toBeUndefined();
    });

    it("answers 502 suggest_failed on an answer out of shape", async () => {
      // Act
      const pending = suggest("du texte");
      await expect.poll(() => ctx.todoRuns.length).toBe(1);
      ctx.todoRuns[0]?.resolve({ answer: "je ne sais pas", model: "haiku", durationMs: 5, tokens: null });
      const res = await pending;

      // Assert
      expect([res.status, res.body.code]).toEqual([502, "suggest_failed"]);
    });

    it("runs as before with no file: the text alone, no file to read, in the OS temp folder", async () => {
      // Act
      const pending = suggest("du texte");
      await expect.poll(() => ctx.todoRuns.length).toBe(1);
      ctx.todoRuns[0]?.resolve({ answer: "", structuredOutput: { type: "dev", title: "T" }, model: "haiku", durationMs: 5, tokens: null });
      await pending;

      // Assert
      expect(ctx.todoRuns[0]?.input.files).toBeUndefined();
      expect(ctx.todoRuns[0]?.input.cwd).toBe(tmpdir());
      expect(ctx.todoRuns[0]?.input.prompt).not.toMatch(/Read tool/);
    });

    it("lets the run read the images attached and nothing else, the other files left out, in an empty folder of the OS temp folder", async () => {
      // Arrange
      const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
      const upload = async (content: Buffer, name: string) =>
        attachmentSchema.parse((await request(ctx.app).post("/v1/attachments?anyType=true").set("Content-Type", "application/octet-stream").set("X-File-Name", name).send(content).expect(201)).body);
      const shot = await upload(png, "shot.png");
      const log = await upload(Buffer.from("trace"), "trace.log");

      // Act
      const pending = request(ctx.app).post(`/v1/projects/${id}/tickets/suggest`).send({ text: "le bouton déborde", attachments: [shot.id, log.id] }).then((r) => r);
      await expect.poll(() => ctx.todoRuns.length).toBe(1);
      const run = ctx.todoRuns[0]?.input;
      const cwd = run?.cwd ?? "";
      const wasEmpty = readdirSync(cwd).length === 0;
      ctx.todoRuns[0]?.resolve({ answer: "", structuredOutput: { type: "bug", title: "Bouton qui déborde" }, model: "haiku", durationMs: 5, tokens: null });
      const res = await pending;

      // Assert
      expect(res.status).toBe(200);
      expect(run?.files).toEqual([shot.path]);
      expect(run?.prompt).toContain(shot.path);
      expect(run?.prompt).not.toContain("trace.log");
      expect(dirname(cwd)).toBe(tmpdir());
      expect(wasEmpty).toBe(true);
      expect(existsSync(cwd)).toBe(false);
    });

    it("refuses a file Selo Ops does not hold with 400 attachment_unknown, no run started", async () => {
      // Act
      const res = await request(ctx.app).post(`/v1/projects/${id}/tickets/suggest`).send({ text: "x", attachments: ["0f3c7b1e-6d2a-4c58-9a1b-2e4f6d8c0a13"] });

      // Assert
      expect([res.status, res.body.code]).toEqual([400, "attachment_unknown"]);
      expect(ctx.todoRuns).toHaveLength(0);
    });
  });
});
