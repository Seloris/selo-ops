import { eq } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { notifications, pushDevices } from "../../src/features/push/push.table.js";
import { notificationsSchema, notifyChoiceSchema, pushKeySchema } from "../../src/features/push/push.schema.js";
import type { ExportRun, SessionFile } from "../../src/features/sessions/sessions.export.js";
import { createSessionLandingRepository, createSessionParentRepository } from "../../src/features/sessions/sessions.repository.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildProjectFile, buildRun, buildSessionFile } from "../factories.js";
import { createTestContext } from "../setup.js";

// app FR-05, FR-07, FR-15, FR-16: the devices registered for web push, the notify choice kept by Selo Ops, and the watch
// of the sessions that pushes on a change of state (a fake pusher here, never a real push service).

const PHONE = "https://push.example.com/send/phone";
const LAPTOP = "https://push.example.com/send/laptop";
const device = (endpoint: string) => ({ endpoint, expirationTime: null, keys: { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" } });

describe("web push", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  const register = (endpoint: string) => request(ctx.app).post("/v1/push/devices").send(device(endpoint));
  const saveChoice = (body: unknown) => request(ctx.app).put("/v1/notify").send(body as object);
  const choose = async (choice: { states?: string[]; flagged?: string[]; notify?: string[]; projects?: Record<string, { mode: string; states: string[] }> }) => {
    const res = await saveChoice({ states: [], flagged: [], notify: [], ...choice });
    expect(res.status).toBe(200);
  };
  const projectIdOf = async (file: SessionFile) =>
    ((await request(ctx.app).get("/v1/sessions")).body as { sessions: { id: string; projectId: string }[] }).sessions.find((s) => s.id === file.sessionId)!.projectId;
  const endpoints = async () => (await ctx.db.select({ endpoint: pushDevices.endpoint }).from(pushDevices)).map((d) => d.endpoint).sort();
  // A session of the project « ledger-api », whose state the test then moves.
  const seedSession = (phase: ExportRun["phase"], overrides: Partial<SessionFile> = {}) => {
    ctx.seed.project(buildProjectFile());
    const file = buildSessionFile({ current: buildRun({ phase, request: "Add the due date" }), ...overrides });
    ctx.seed.session(file);
    return file;
  };
  const move = (file: SessionFile, phase: ExportRun["phase"], overrides: Partial<SessionFile> = {}) => {
    const current = { ...file.current!, phase };
    ctx.seed.session({ ...file, current, runs: [current], ...overrides });
  };

  describe("GET /v1/push/key", () => {
    it("generates the VAPID keys once, then gives the same public key", async () => {
      // Act
      const first = pushKeySchema.parse((await request(ctx.app).get("/v1/push/key")).body);
      const second = pushKeySchema.parse((await request(ctx.app).get("/v1/push/key")).body);

      // Assert
      expect(first.publicKey).toMatch(/^[A-Za-z0-9_-]{80,}$/);
      expect(second.publicKey).toBe(first.publicKey);
      const [stored] = await ctx.db.select().from(appSettings).where(eq(appSettings.key, "vapidKeys"));
      expect(stored!.value).toMatchObject({ publicKey: first.publicKey, privateKey: expect.any(String) });
    });
  });

  describe("POST /v1/push/devices", () => {
    it("registers a device once, keyed by its endpoint, its keys updated on a second registration", async () => {
      // Act
      const first = await register(PHONE);
      const again = await request(ctx.app).post("/v1/push/devices").send({ ...device(PHONE), keys: { p256dh: "other", auth: "other" } });

      // Assert
      expect(first.status).toBe(204);
      expect(again.status).toBe(204);
      const rows = await ctx.db.select().from(pushDevices);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ endpoint: PHONE, p256dh: "other", auth: "other" });
    });

    it.each(["http://push.example.com/send/phone", "file:///etc/passwd", "not a url"])("refuses the endpoint %s with a 400", async (endpoint) => {
      // Act
      const res = await register(endpoint);

      // Assert
      expect(res.status).toBe(400);
      expect((res.body as ProblemDetails).errors).toHaveProperty(["body.endpoint"]);
      expect(await endpoints()).toEqual([]);
    });
  });

  describe("GET and PUT /v1/notify", () => {
    // app FR-36: « Review attendue » alone checked while never saved.
    it("reads « Review attendue » alone checked before any save", async () => {
      // Act
      const res = await request(ctx.app).get("/v1/notify");

      // Assert
      expect(res.status).toBe(200);
      expect(notifyChoiceSchema.parse(res.body)).toEqual({ states: ["awaiting-review"], flagged: [], notify: [], projects: {} });
    });

    it("keeps the checked states and the flags with their switches, a switch only on a flagged session", async () => {
      // Act
      const res = await saveChoice({ states: ["awaiting-answer", "job-done", "awaiting-answer"], flagged: ["a", "b"], notify: ["b", "c"] });
      const read = await request(ctx.app).get("/v1/notify");

      // Assert
      expect(res.status).toBe(200);
      const expected = { states: ["awaiting-answer", "job-done"], flagged: ["a", "b"], notify: ["b"], projects: {} };
      expect(res.body).toEqual(expected);
      expect(read.body).toEqual(expected);
      const [stored] = await ctx.db.select().from(appSettings).where(eq(appSettings.key, "notifyChoice"));
      expect(stored!.value).toEqual(expected);
    });

    it("keeps each project's own choice, and keeps the stored ones on a save without them (an older interface)", async () => {
      // Arrange
      const projects = { p1: { mode: "custom", states: ["job-done", "job-done"] }, p2: { mode: "none", states: [] } };
      await choose({ states: ["stopped"], projects });

      // Act
      const res = await saveChoice({ states: ["awaiting-answer"], flagged: ["a"], notify: [] });

      // Assert
      expect(res.body).toEqual({ states: ["awaiting-answer"], flagged: ["a"], notify: [], projects: { p1: { mode: "custom", states: ["job-done"] }, p2: { mode: "none", states: [] } } });
    });

    it("refuses a project choice with an unknown mode with a 400", async () => {
      // Act
      const res = await saveChoice({ states: [], flagged: [], notify: [], projects: { p1: { mode: "muted", states: [] } } });

      // Assert
      expect(res.status).toBe(400);
    });

    it("reads a choice stored before the projects' choices as « Par défaut »", async () => {
      // Arrange
      await ctx.db.insert(appSettings).values({ key: "notifyChoice", value: { states: ["awaiting-answer"], flagged: [], notify: [] } });

      // Act
      const res = await request(ctx.app).get("/v1/notify");

      // Assert
      // app FR-36: « Review attendue » added once to a choice saved before it.
      expect(res.body).toEqual({ states: ["awaiting-answer", "awaiting-review"], flagged: [], notify: [] });
    });

    it("refuses an unknown state with a 400 and keeps the choice", async () => {
      // Arrange
      await choose({ states: ["stopped"] });

      // Act
      const res = await saveChoice({ states: ["sleeping"], flagged: [], notify: [] });

      // Assert
      expect(res.status).toBe(400);
      expect((await request(ctx.app).get("/v1/notify")).body).toMatchObject({ states: ["stopped"] });
    });
  });

  describe("the watch", () => {
    it("pushes once to every device when a session enters a checked state, then not again while it stays there", async () => {
      // Arrange
      await register(PHONE);
      await register(LAPTOP);
      await choose({ states: ["awaiting-answer"] });
      const file = seedSession("working");
      const watch = ctx.watch();
      await watch.tick();

      // Act
      move(file, "awaiting-answer");
      await watch.tick();
      await watch.tick();

      // Assert
      expect(ctx.pushes.map((p) => p.endpoint).sort()).toEqual([LAPTOP, PHONE]);
      expect(ctx.pushes[0]!.payload).toEqual({ title: "Attend ta réponse · ledger-api", body: "Add the due date", tag: file.sessionId, url: `/?session=${file.sessionId}` });
    });

    it("pushes a step-by-step session waiting on its plan as « Attend ta réponse » (`session` BR-97)", async () => {
      // Arrange
      await register(PHONE);
      await choose({ states: ["awaiting-answer"] });
      const file = seedSession("working");
      const watch = ctx.watch();
      await watch.tick();
      const plan = { lane: "fastlane", stage: null, files: [], reused: [], current: null, version: 1, change: null };

      // Act
      const current = { ...file.current!, phase: "turn-ended" as const, stepByStep: { step: "plan" as const, file: "x.json", plan, at: "2026-12-19T10:00:00.000Z" } };
      ctx.seed.session({ ...file, current, runs: [current] });
      await watch.tick();

      // Assert
      expect(ctx.pushes.map((p) => (p.payload as { title: string }).title)).toEqual(["Attend ta réponse · ledger-api"]);
    });

    it("names a landing session « Merge {worktree} » in its body (`session` BR-53)", async () => {
      // Arrange
      await register(PHONE);
      await choose({ states: ["awaiting-answer"] });
      ctx.seed.project(buildProjectFile());
      const file = buildSessionFile({ current: buildRun({ phase: "working", request: "Land the worktree due-date on the base branch, following the sections" }) });
      ctx.seed.session(file);
      await createSessionLandingRepository(ctx.db).save({
        sessionId: file.sessionId, worktree: "due-date", worktreePath: "/w/due-date", sha: "abc1234", landedSessionId: null, developingSessionId: null, changelog: null, subject: null, linkedAt: new Date(),
      });
      const watch = ctx.watch();
      await watch.tick();

      // Act
      move(file, "awaiting-answer");
      await watch.tick();

      // Assert
      expect(ctx.pushes.map((p) => p.payload.body)).toEqual(["Merge due-date"]);
    });

    it("names a release train « Merge {first worktree} +{n-1} » in its body (`session` BR-56)", async () => {
      // Arrange
      await register(PHONE);
      await choose({ states: ["awaiting-answer"] });
      ctx.seed.project(buildProjectFile());
      const file = buildSessionFile({ current: buildRun({ phase: "working", request: "Land the release train size-guide +2: the worktrees size-guide, due-date, tags, in this order" }) });
      ctx.seed.session(file);
      await createSessionLandingRepository(ctx.db).save({
        sessionId: file.sessionId, worktree: "size-guide", worktreePath: "/w/size-guide", sha: "abc1234", landedSessionId: null, developingSessionId: null, changelog: null, subject: null, linkedAt: new Date(),
      });
      const watch = ctx.watch();
      await watch.tick();

      // Act
      move(file, "awaiting-answer");
      await watch.tick();

      // Assert
      expect(ctx.pushes.map((p) => p.payload.body)).toEqual(["Merge size-guide +2"]);
    });

    // `session` BR-75: the session's title, in the push and in the centre.
    it("names a session by its title, its name first", async () => {
      // Arrange
      await register(PHONE);
      await choose({ states: ["awaiting-answer"] });
      const file = seedSession("working");
      await request(ctx.app).put(`/v1/sessions/${file.sessionId}/name`).send({ text: "Échéances" }).expect(204);
      const watch = ctx.watch();
      await watch.tick();

      // Act
      move(file, "awaiting-answer");
      await watch.tick();

      // Assert
      expect(ctx.pushes.map((p) => p.payload.body)).toEqual(["Échéances"]);
      expect(notificationsSchema.parse((await request(ctx.app).get("/v1/notifications")).body).notifications.map((n) => n.title)).toEqual(["Échéances"]);
    });

    it("pushes again when a session moves from a checked state to another", async () => {
      // Arrange
      await register(PHONE);
      await choose({ states: ["awaiting-answer", "awaiting-commit"] });
      const file = seedSession("awaiting-answer");
      const watch = ctx.watch();
      await watch.tick();

      // Act
      move(file, "awaiting-commit");
      await watch.tick();

      // Assert
      expect(ctx.pushes.map((p) => p.payload.title)).toEqual(["Commit à valider · ledger-api"]);
    });

    // `session` BR-70: a reply's resume reads « En cours », then its run's state again when its prompt never shows.
    it("raises nothing again for a session back in its state after a reply, once for its new run", async () => {
      // Arrange
      await choose({ states: ["job-done"] });
      await register(PHONE);
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
      const run = buildRun({ phase: "job-done" });
      const file = buildSessionFile({ current: run });
      ctx.seed.session(file);
      const watch = ctx.watch();
      await watch.tick();
      const reply = () => request(ctx.app).post(`/v1/sessions/${file.sessionId}/reply`).send({ prompt: "Continue", runId: run.id }).expect(204);

      // Act
      await reply();
      await watch.tick();
      ctx.clock.set(new Date(ctx.clock.now().getTime() + 2 * 60_000).toISOString());
      await watch.tick();
      const onceBack = ctx.pushes.length;
      await reply();
      await watch.tick();
      const next = buildRun({ phase: "job-done" });
      ctx.seed.session({ ...file, current: next, runs: [next, run] });
      await watch.tick();

      // Assert
      expect(onceBack).toBe(0);
      expect(ctx.pushes).toHaveLength(1);
    });

    it("raises nothing for a session its first tick read while a reply resumed it, nor for its parent", async () => {
      // Arrange
      await choose({ states: ["job-done"] });
      await register(PHONE);
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
      const file = seedSession("job-done");
      const parent = seedSession("job-done");
      await createSessionParentRepository(ctx.db).save({ sessionId: file.sessionId, parentId: parent.sessionId, how: "named", linkedAt: ctx.clock.now() });
      await request(ctx.app).post(`/v1/sessions/${file.sessionId}/reply`).send({ prompt: "Continue", runId: file.current!.id }).expect(204);
      const watch = ctx.watch();
      await watch.tick();

      // Act
      ctx.clock.set(new Date(ctx.clock.now().getTime() + 2 * 60_000).toISOString());
      await watch.tick();

      // Assert
      expect(ctx.pushes).toEqual([]);
    });

    it("raises nothing on its first tick, for a session already in a checked state", async () => {
      // Arrange
      await register(PHONE);
      await choose({ states: ["awaiting-answer"] });
      seedSession("awaiting-answer");

      // Act
      await ctx.watch().tick();

      // Assert
      expect(ctx.pushes).toEqual([]);
    });

    it("raises nothing for a session sitting in a state when that state gets checked", async () => {
      // Arrange
      await register(PHONE);
      seedSession("awaiting-answer");
      const watch = ctx.watch();
      await watch.tick();

      // Act
      await choose({ states: ["awaiting-answer"] });
      await watch.tick();

      // Assert
      expect(ctx.pushes).toEqual([]);
    });

    it("raises nothing for a session missing from one read that comes back in the same state", async () => {
      // Arrange
      await register(PHONE);
      await choose({ states: ["awaiting-answer"] });
      const file = seedSession("awaiting-answer");
      const watch = ctx.watch();
      await watch.tick();

      // Act
      ctx.seed.raw("sessions", `${file.sessionId}.json`, "{ half-written");
      await watch.tick();
      ctx.seed.session(file);
      await watch.tick();

      // Assert
      expect(ctx.pushes).toEqual([]);
    });

    it("raises nothing for a session entering a state the choice does not check", async () => {
      // Arrange
      await register(PHONE);
      await choose({ states: ["awaiting-answer"] });
      const file = seedSession("working");
      const watch = ctx.watch();
      await watch.tick();

      // Act
      move(file, "turn-ended");
      await watch.tick();

      // Assert
      expect(ctx.pushes).toEqual([]);
    });

    it.each(["turn-ended", "job-done"] as const)("pushes once for a flagged session with its switch on reaching %s, whatever the checked states", async (phase) => {
      // Arrange
      await register(PHONE);
      const file = seedSession("working");
      await choose({ states: [], flagged: [file.sessionId], notify: [file.sessionId] });
      const watch = ctx.watch();
      await watch.tick();

      // Act
      move(file, phase);
      await watch.tick();

      // Assert
      expect(ctx.pushes).toHaveLength(1);
    });

    it("pushes once when a switched-on session reaches a state the bell checks too", async () => {
      // Arrange
      await register(PHONE);
      const file = seedSession("working");
      await choose({ states: ["job-done"], flagged: [file.sessionId], notify: [file.sessionId] });
      const watch = ctx.watch();
      await watch.tick();

      // Act
      move(file, "job-done");
      await watch.tick();

      // Assert
      expect(ctx.pushes).toHaveLength(1);
    });

    it("raises nothing for the bug monitor's switch stored before, while a checked state still notifies it", async () => {
      // Arrange
      await register(PHONE);
      const file = seedSession("working");
      await ctx.db.insert(appSettings).values({ key: "bugMonitorState", value: { sessionId: file.sessionId, events: [] } });
      await choose({ states: [], flagged: [file.sessionId], notify: [file.sessionId] });
      const watch = ctx.watch();
      await watch.tick();

      // Act
      move(file, "turn-ended");
      await watch.tick();
      const bySwitch = ctx.pushes.length;
      await choose({ states: ["working"], flagged: [file.sessionId], notify: [file.sessionId] });
      move(file, "working");
      await watch.tick();

      // Assert
      expect(bySwitch).toBe(0);
      expect(ctx.pushes).toHaveLength(1);
    });

    it("raises nothing for a closed or an archived session", async () => {
      // Arrange
      await register(PHONE);
      await choose({ states: ["stopped"] });
      const closing = seedSession("working");
      const archived = seedSession("working");
      const watch = ctx.watch();
      await watch.tick();

      // Act
      move(closing, "stopped", { status: "ended", close: { ok: true, blockers: [] } });
      expect((await request(ctx.app).put(`/v1/sessions/${archived.sessionId}/archive`)).status).toBe(204);
      move(archived, "stopped");
      await watch.tick();

      // Assert
      expect(ctx.pushes).toEqual([]);
    });

    it("unregisters a device its push service reports gone, and keeps one that fails otherwise", async () => {
      // Arrange
      await register(PHONE);
      await register(LAPTOP);
      await choose({ states: ["awaiting-answer"] });
      ctx.answerPush((endpoint) => (endpoint === PHONE ? 410 : 500));
      const file = seedSession("working");
      const watch = ctx.watch();
      await watch.tick();

      // Act
      move(file, "awaiting-answer");
      await watch.tick();

      // Assert
      expect(ctx.pushes).toHaveLength(2);
      expect(await endpoints()).toEqual([LAPTOP]);
    });

    it("pushes by the project's own states, never for a project on « Aucune », whatever « Par défaut » checks", async () => {
      // Arrange
      await register(PHONE);
      const file = seedSession("working");
      const projectId = await projectIdOf(file);
      await choose({ states: ["awaiting-answer"], projects: { [projectId]: { mode: "custom", states: ["job-done"] } } });
      const watch = ctx.watch();
      await watch.tick();

      // Act
      move(file, "awaiting-answer");
      await watch.tick();
      move(file, "job-done");
      await watch.tick();
      await choose({ states: ["awaiting-answer"], projects: { [projectId]: { mode: "none", states: ["awaiting-answer"] } } });
      move(file, "awaiting-answer");
      await watch.tick();

      // Assert
      expect(ctx.pushes.map((p) => p.payload.title)).toEqual(["Terminé · ledger-api"]);
    });

    it("pushes a pinned session with « Me notifier » on at its turn's end even for a project on « Aucune » (app FR-07)", async () => {
      // Arrange
      await register(PHONE);
      const file = seedSession("working");
      const projectId = await projectIdOf(file);
      await choose({ flagged: [file.sessionId], notify: [file.sessionId], projects: { [projectId]: { mode: "none", states: [] } } });
      const watch = ctx.watch();
      await watch.tick();

      // Act
      move(file, "turn-ended");
      await watch.tick();

      // Assert
      expect(ctx.pushes.map((p) => p.payload.title)).toEqual(["Tour terminé · ledger-api"]);
    });

    it("still pushes by a choice stored before the projects' choices", async () => {
      // Arrange
      await register(PHONE);
      await ctx.db.insert(appSettings).values({ key: "notifyChoice", value: { states: ["awaiting-answer"], flagged: [], notify: [] } });
      const file = seedSession("working");
      const watch = ctx.watch();
      await watch.tick();

      // Act
      move(file, "awaiting-answer");
      await watch.tick();

      // Assert
      expect(ctx.pushes).toHaveLength(1);
    });

    it("reuses the VAPID keys the routes generated", async () => {
      // Arrange
      const { publicKey } = pushKeySchema.parse((await request(ctx.app).get("/v1/push/key")).body);
      await register(PHONE);
      await choose({ states: ["awaiting-answer"] });
      const file = seedSession("working");
      const watch = ctx.watch();
      await watch.tick();

      // Act
      move(file, "awaiting-answer");
      await watch.tick();

      // Assert
      expect(ctx.pushes[0]!.publicKey).toBe(publicKey);
    });
  });
  describe("the notification centre (app FR-35)", () => {
    const list = async () => notificationsSchema.parse((await request(ctx.app).get("/v1/notifications")).body).notifications;
    // One notification per state the session enters, each a checked one.
    const raise = async (phases: ExportRun["phase"][]) => {
      await choose({ states: ["awaiting-answer", "awaiting-commit", "stopped", "job-done"] });
      const file = seedSession("working");
      const watch = ctx.watch();
      await watch.tick();
      for (const phase of phases) {
        move(file, phase);
        await watch.tick();
      }
      return file;
    };

    it("records what is raised, newest first, even with no device registered, a question the session moved on from read", async () => {
      // Arrange
      ctx.clock.set(new Date("2026-11-30T10:00:00Z").toISOString());

      // Act
      const file = await raise(["awaiting-answer", "awaiting-commit"]);

      // Assert
      expect(ctx.pushes).toEqual([]);
      const projectId = await projectIdOf(file);
      const row = { sessionId: file.sessionId, projectId, projectName: "ledger-api", title: "Add the due date", createdAt: "2026-11-30T10:00:00.000Z", isRead: false };
      expect(await list()).toEqual([
        { id: expect.any(Number), ...row, state: "awaiting-commit" },
        { id: expect.any(Number), ...row, state: "awaiting-answer", isRead: true },
      ]);
    });

    it("keeps the last 50 only", async () => {
      // Arrange
      await raise(Array.from({ length: 26 }, (): ExportRun["phase"][] => ["awaiting-answer", "awaiting-commit"]).flat());

      // Act
      const rows = await ctx.db.select({ state: notifications.state }).from(notifications);

      // Assert
      expect(rows).toHaveLength(50);
      expect((await list())[0]!.state).toBe("awaiting-commit");
    });

    it("marks one read, then all read, the read state read back", async () => {
      // Arrange
      await raise(["stopped", "job-done"]);
      const [newest, oldest] = await list();

      // Act
      const one = await request(ctx.app).post(`/v1/notifications/${oldest!.id}/read`);
      const afterOne = await list();
      const all = await request(ctx.app).post("/v1/notifications/read");

      // Assert
      expect(one.status).toBe(204);
      expect(afterOne.map((n) => [n.id, n.isRead])).toEqual([[newest!.id, false], [oldest!.id, true]]);
      expect(all.status).toBe(204);
      const rows = await ctx.db.select({ readAt: notifications.readAt }).from(notifications);
      expect(rows.every((r) => r.readAt !== null)).toBe(true);
    });

    // `session` BR-61: the unread follows what the session asks of the person.
    it("reads a notification once what its session asks is marked read", async () => {
      // Arrange
      const file = await raise(["awaiting-commit"]);
      const watch = ctx.watch();
      await watch.tick();

      // Act
      await request(ctx.app).post(`/v1/sessions/${file.sessionId}/attention/read`).send({ runId: file.current!.id, stamps: [] }).expect(204);
      await watch.tick();

      // Assert
      expect((await list()).map((n) => [n.state, n.isRead])).toEqual([["awaiting-commit", true]]);
    });

    it("reads a notification once the session no longer asks, and leaves the others unread", async () => {
      // Arrange
      const file = await raise(["job-done", "awaiting-answer"]);
      const watch = ctx.watch();
      await watch.tick();

      // Act
      move(file, "working");
      await watch.tick();

      // Assert
      expect((await list()).map((n) => [n.state, n.isRead])).toEqual([["awaiting-answer", true], ["job-done", false]]);
    });

    it("catches up on its first tick, as after a restart, the notification of a session that no longer asks", async () => {
      // Arrange
      const file = await raise(["awaiting-answer"]);
      move(file, "turn-ended");

      // Act
      await ctx.watch().tick();

      // Assert
      expect((await list()).map((n) => [n.state, n.isRead])).toEqual([["awaiting-answer", true]]);
    });

    it("reads at once a notification raised while what its session asks is already marked read", async () => {
      // Arrange
      await choose({ states: ["awaiting-commit"] });
      const file = seedSession("awaiting-commit");
      const watch = ctx.watch();
      await watch.tick();
      await request(ctx.app).post(`/v1/sessions/${file.sessionId}/attention/read`).send({ runId: file.current!.id, stamps: [] }).expect(204);
      move(file, "working");
      await watch.tick();

      // Act
      move(file, "awaiting-commit");
      await watch.tick();

      // Assert
      expect((await list()).map((n) => [n.state, n.isRead])).toEqual([["awaiting-commit", true]]);
    });

    it("answers 204 for an unknown id and 400 for one that is no positive integer", async () => {
      // Act
      const unknown = await request(ctx.app).post("/v1/notifications/999/read");
      const bad = await request(ctx.app).post("/v1/notifications/abc/read");

      // Assert
      expect(unknown.status).toBe(204);
      expect(bad.status).toBe(400);
    });
  });
});
