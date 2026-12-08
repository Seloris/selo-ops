import { eq } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { BackgroundJob } from "../../src/features/launches/launches.launcher.js";
import type { ExportRun, SessionFile } from "../../src/features/sessions/sessions.export.js";
import { sessionsListSchema, type SessionRow as Session } from "../../src/features/sessions/sessions.schema.js";
import { sessionArchives, sessionParents } from "../../src/features/sessions/sessions.table.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import { buildProjectFile, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { BUG_MONITOR_ROOT, createTestContext, LAUNCHED_SESSION_ID } from "../setup.js";

// `session` BR-44: an open session « Tour terminé » or « Job done » reads « En cours » while a child its launches named
// is open, not archived, and « En cours » or « Démarrage… »; the watch follows that state (a fake launcher here).

const PARENT_ID = LAUNCHED_SESSION_ID;
const CHILD_ID = "5e1b9d70-2c4a-4f83-8d6e-a9f0c3b7e214";
const OTHER_ID = "8e1d4c27-0b3a-4f65-a9d2-c7e0b5f81a46";
const slash = (path: string) => path.replace(/\\/g, "/");

describe("a parent's activity", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let root: string;

  beforeAll(async () => {
    ctx = await createTestContext({ replyStopPoll: { intervalMs: 10, attempts: 5 } });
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
  const launchOrchestrator = () => launch({ command: "Prépare la version 2.4", title: "Prépare la version 2.4", isOrchestrator: true }).expect(201);
  const launchAs = async (sessionId: string, extra: object) => {
    ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: `bg-${sessionId.slice(0, 4)}`, sessionId }));
    await launch(extra).expect(201);
  };
  const file = (sessionId: string, phase: ExportRun["phase"], extra: Partial<SessionFile> = {}, at = root) => {
    const seeded = buildSessionFile({ sessionId, root: at, current: buildRun({ phase, request: "Ajoute un tag" }), ...extra });
    ctx.seed.session(seeded);
    return seeded;
  };
  const move = (seeded: SessionFile, phase: ExportRun["phase"]) => {
    const current = { ...seeded.current!, phase };
    const next = { ...seeded, current, runs: [current] };
    ctx.seed.session(next);
    return next;
  };
  const link = (sessionId: string, how: "named" | "next" | "embedded", parentId = PARENT_ID) =>
    ctx.db.insert(sessionParents).values({ sessionId, parentId, how, linkedAt: ctx.clock.now() });
  const list = async (): Promise<Session[]> => sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body).sessions;
  const listed = async (id: string) => (await list()).find((s) => s.id === id);

  describe("GET /v1/sessions", () => {
    it.each<[string, ExportRun["phase"]]>([
      ["« Job done »", "job-done"],
      ["« Tour terminé »", "turn-ended"],
    ])("lists an orchestrator at %s with a named child at work « En cours », still resumable on its own run", async (_, phase) => {
      // Arrange
      await launchOrchestrator();
      await launchAs(CHILD_ID, { parentSessionId: PARENT_ID });
      file(PARENT_ID, phase);
      file(CHILD_ID, "working");

      // Act
      const parent = await listed(PARENT_ID);

      // Assert
      expect(parent).toMatchObject({ state: "working", canReply: true });
    });

    it("lists an orchestrator « En cours » while its named child is « Démarrage… »", async () => {
      // Arrange
      await launchOrchestrator();
      file(PARENT_ID, "job-done");
      await launchAs(CHILD_ID, { parentSessionId: PARENT_ID });

      // Act
      const sessions = await list();

      // Assert
      expect(sessions.find((s) => s.id === CHILD_ID)?.state).toBe("starting");
      expect(sessions.find((s) => s.id === PARENT_ID)?.state).toBe("working");
    });

    it("lists the bug monitor « En cours » while a fix session it named works", async () => {
      // Arrange
      await ctx.db.insert(appSettings).values({ key: "bugMonitorState", value: { sessionId: PARENT_ID, events: [] } });
      file(PARENT_ID, "job-done", {}, slash(ctx.code.repo(BUG_MONITOR_ROOT)));
      file(CHILD_ID, "working");
      await link(CHILD_ID, "named");

      // Act
      const parent = await listed(PARENT_ID);

      // Assert
      expect(parent?.state).toBe("working");
    });

    it.each<[string, () => Promise<unknown>]>([
      ["archived", async () => {
        const child = file(CHILD_ID, "working");
        await link(CHILD_ID, "named");
        await ctx.db.insert(sessionArchives).values({ sessionId: CHILD_ID, runId: child.current!.id, archivedAt: ctx.clock.now() });
      }],
      ["closed", async () => {
        file(CHILD_ID, "working", { status: "ended" });
        await link(CHILD_ID, "named");
      }],
      ["« Attend ta réponse »", async () => {
        file(CHILD_ID, "awaiting-answer");
        await link(CHILD_ID, "named");
      }],
      ["of an « Action suivante »", async () => {
        file(CHILD_ID, "working");
        await link(CHILD_ID, "next");
      }],
      ["embedded", async () => {
        file(CHILD_ID, "working");
        await link(CHILD_ID, "embedded");
      }],
    ])("keeps a parent's own « Job done » with a child %s", async (_, arrange) => {
      // Arrange
      file(PARENT_ID, "job-done");
      await arrange();

      // Act
      const parent = await listed(PARENT_ID);

      // Assert
      expect(parent?.state).toBe("job-done");
    });

    it("keeps the own state of a closed parent, and of a parent waiting on the person, with a named child at work", async () => {
      // Arrange
      file(PARENT_ID, "job-done", { status: "ended" });
      file(OTHER_ID, "awaiting-commit");
      file(CHILD_ID, "working");
      await link(CHILD_ID, "named");
      await link("3a7c1e90-5b2d-4f86-8e14-c9d0b2a6f357", "named", OTHER_ID);
      file("3a7c1e90-5b2d-4f86-8e14-c9d0b2a6f357", "working");

      // Act
      const sessions = await list();

      // Assert
      expect(sessions.find((s) => s.id === PARENT_ID)?.state).toBe("job-done");
      expect(sessions.find((s) => s.id === OTHER_ID)?.state).toBe("awaiting-commit");
    });
  });

  describe("the watch", () => {
    const PHONE = "https://push.example.com/send/phone";

    it("pushes the parent's « Job done » only on the tick its last working child stops working", async () => {
      // Arrange
      await request(ctx.app).post("/v1/push/devices").send({ endpoint: PHONE, keys: { p256dh: "key", auth: "auth" } }).expect(204);
      await request(ctx.app).put("/v1/notify").send({ states: ["job-done"], flagged: [], notify: [] }).expect(200);
      const parent = file(PARENT_ID, "working");
      const child = file(CHILD_ID, "working");
      const other = file(OTHER_ID, "working");
      await link(CHILD_ID, "named");
      await link(OTHER_ID, "named");
      const watch = ctx.watch();
      await watch.tick();

      // Act
      move(parent, "job-done");
      await watch.tick();
      move(child, "awaiting-answer");
      await watch.tick();
      const beforeLast = ctx.pushes.map((p) => p.payload.tag);
      move(other, "awaiting-answer");
      await watch.tick();

      // Assert
      expect(beforeLast).toEqual([]);
      expect(ctx.pushes.map((p) => p.payload.tag)).toEqual([PARENT_ID]);
    });

    it("queues the parent's « Job done » to the bug monitor only once its child stops working", async () => {
      // Arrange
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true, bugMonitor: true } }).expect(200);
      const monitorId = "3a7c1e90-5b2d-4f86-8e14-c9d0b2a6f357";
      await ctx.db.insert(appSettings).values({ key: "bugMonitorState", value: { sessionId: monitorId, events: [] } });
      file(monitorId, "working", {}, slash(ctx.code.repo(BUG_MONITOR_ROOT)));
      const parent = file(PARENT_ID, "working");
      const child = file(CHILD_ID, "working");
      await link(CHILD_ID, "named");
      const watch = ctx.watch();
      await watch.tick();
      const queued = async () => {
        const [row] = await ctx.db.select().from(appSettings).where(eq(appSettings.key, "bugMonitorState"));
        return ((row?.value as { events: { sessionId: string }[] }).events).map((e) => e.sessionId);
      };

      // Act
      move(parent, "job-done");
      await watch.tick();
      const whileChildWorks = await queued();
      move(child, "awaiting-answer");
      await watch.tick();

      // Assert
      expect(whileChildWorks).toEqual([]);
      expect(await queued()).toEqual([PARENT_ID]);
    });

    it("still sends a child's event to its orchestrator while another child works", async () => {
      // Arrange
      await launchOrchestrator();
      await launchAs(CHILD_ID, { parentSessionId: PARENT_ID });
      await launchAs(OTHER_ID, { parentSessionId: PARENT_ID });
      file(PARENT_ID, "turn-ended");
      const child = file(CHILD_ID, "working");
      file(OTHER_ID, "working");
      const watch = ctx.watch();
      await watch.tick();

      // Act
      move(child, "awaiting-answer");
      await watch.tick();

      // Assert
      await vi.waitFor(() => expect(ctx.resumes.map((r) => r.sessionId)).toEqual([PARENT_ID]));
      expect((await listed(PARENT_ID))?.state).toBe("working");
    });
  });
});
