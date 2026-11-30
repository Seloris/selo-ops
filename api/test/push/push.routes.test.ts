import { eq } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { pushDevices } from "../../src/features/push/push.table.js";
import { notifyChoiceSchema, pushKeySchema } from "../../src/features/push/push.schema.js";
import type { ExportRun, SessionFile } from "../../src/features/sessions/sessions.export.js";
import { createSessionLandingRepository } from "../../src/features/sessions/sessions.repository.js";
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
  const choose = async (choice: { states?: string[]; flagged?: string[]; notify?: string[] }) => {
    const res = await saveChoice({ states: [], flagged: [], notify: [], ...choice });
    expect(res.status).toBe(200);
  };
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
      expect(stored.value).toMatchObject({ publicKey: first.publicKey, privateKey: expect.any(String) });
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
    it("reads no choice before any save", async () => {
      // Act
      const res = await request(ctx.app).get("/v1/notify");

      // Assert
      expect(res.status).toBe(200);
      expect(notifyChoiceSchema.parse(res.body)).toEqual({ states: [], flagged: [], notify: [] });
    });

    it("keeps the checked states and the flags with their switches, a switch only on a flagged session", async () => {
      // Act
      const res = await saveChoice({ states: ["awaiting-answer", "job-done", "awaiting-answer"], flagged: ["a", "b"], notify: ["b", "c"] });
      const read = await request(ctx.app).get("/v1/notify");

      // Assert
      expect(res.status).toBe(200);
      const expected = { states: ["awaiting-answer", "job-done"], flagged: ["a", "b"], notify: ["b"] };
      expect(res.body).toEqual(expected);
      expect(read.body).toEqual(expected);
      const [stored] = await ctx.db.select().from(appSettings).where(eq(appSettings.key, "notifyChoice"));
      expect(stored.value).toEqual(expected);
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
      expect(ctx.pushes[0].payload).toEqual({ title: "Attend ta réponse · ledger-api", body: "Add the due date", tag: file.sessionId, url: `/?session=${file.sessionId}` });
    });

    it("names a landing session « Merge {worktree} » in its body (`session` BR-53)", async () => {
      // Arrange
      await register(PHONE);
      await choose({ states: ["awaiting-answer"] });
      ctx.seed.project(buildProjectFile());
      const file = buildSessionFile({ current: buildRun({ phase: "working", request: "Land the worktree due-date on the base branch, following the sections" }) });
      ctx.seed.session(file);
      await createSessionLandingRepository(ctx.db).save({
        sessionId: file.sessionId, worktree: "due-date", worktreePath: "/w/due-date", sha: "abc1234", landedSessionId: null, developingSessionId: null, changelog: null, linkedAt: new Date(),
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
        sessionId: file.sessionId, worktree: "size-guide", worktreePath: "/w/size-guide", sha: "abc1234", landedSessionId: null, developingSessionId: null, changelog: null, linkedAt: new Date(),
      });
      const watch = ctx.watch();
      await watch.tick();

      // Act
      move(file, "awaiting-answer");
      await watch.tick();

      // Assert
      expect(ctx.pushes.map((p) => p.payload.body)).toEqual(["Merge size-guide +2"]);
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
      seedSession("awaiting-permission");
      const watch = ctx.watch();
      await watch.tick();

      // Act
      await choose({ states: ["awaiting-permission"] });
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
      expect(ctx.pushes[0].publicKey).toBe(publicKey);
    });
  });
});
