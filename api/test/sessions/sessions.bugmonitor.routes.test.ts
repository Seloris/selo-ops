import { eq } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { BackgroundJob } from "../../src/features/launches/launches.launcher.js";
import { BUG_EVENTS_TITLE, BUG_MONITOR_NAME } from "../../src/features/sessions/sessions.bugmonitor.js";
import type { ExportRun, SessionFile } from "../../src/features/sessions/sessions.export.js";
import { sessionsResponseSchema, type Session } from "../../src/features/sessions/sessions.schema.js";
import { sessionArchives, sessionNames } from "../../src/features/sessions/sessions.table.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import { buildProjectFile, buildRun, buildSessionFile } from "../factories.js";
import { API_URL, BUG_MONITOR_ROOT, BUGS_DIR, createTestContext, LAUNCHED_SESSION_ID } from "../setup.js";

// `bug-monitor` BR-01 to BR-04: one « Moniteur de bugs » session started in Selo Ops' checkout while both switches are
// on, kept for good, and sent each « Job done » of another session as one reply once it can be resumed (a fake launcher
// here, never `claude`).

const MONITOR_ID = LAUNCHED_SESSION_ID;
const NEXT_MONITOR_ID = "3a7c1e90-5b2d-4f86-8e14-c9d0b2a6f357";
const OTHER_ID = "5e1b9d70-2c4a-4f83-8d6e-a9f0c3b7e214";
const SECOND_ID = "8e1d4c27-0b3a-4f65-a9d2-c7e0b5f81a46";
const slash = (path: string) => path.replace(/\\/g, "/");

describe("bug monitor", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let seloOps: string;
  let ledger: string;

  beforeAll(async () => {
    ctx = await createTestContext({ replyStopPoll: { intervalMs: 10, attempts: 5 } });
  });

  beforeEach(async () => {
    await ctx.reset();
    seloOps = slash(ctx.code.repo(BUG_MONITOR_ROOT));
    ledger = slash(ctx.code.repo("ledger-api"));
    ctx.seed.project(buildProjectFile({ root: seloOps, manifest: { name: "selo-ops" } }));
    ctx.seed.project(buildProjectFile({ root: ledger }));
  });

  const switches = (bugMonitor: boolean, cliLaunch = true) => request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch, bugMonitor } }).expect(200);
  const file = (sessionId: string, root: string, phase: ExportRun["phase"], run: Partial<ExportRun> = {}, extra: Partial<SessionFile> = {}) => {
    const seeded = buildSessionFile({ sessionId, root, current: buildRun({ phase, request: "Ajoute un tag", ...run }), ...extra });
    ctx.seed.session(seeded);
    return seeded;
  };
  const move = (seeded: SessionFile, phase: ExportRun["phase"], run: Partial<ExportRun> = {}, extra: Partial<SessionFile> = {}) => {
    const current = { ...seeded.current!, phase, ...run };
    const next = { ...seeded, current, runs: [current], ...extra };
    ctx.seed.session(next);
    return next;
  };
  const list = async (): Promise<Session[]> => sessionsResponseSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body).sessions;
  const state = async () => {
    const [row] = await ctx.db.select().from(appSettings).where(eq(appSettings.key, "bugMonitorState"));
    return (row?.value ?? { sessionId: null, events: [] }) as { sessionId: string | null; events: { sessionId: string; project: string; folder: string; request: string | null; recap: string | null }[] };
  };
  const recorded = async (id: string | null) => vi.waitFor(async () => expect((await state()).sessionId).toBe(id));
  // The monitor started and seen by the export in `phase`, another session working, the watch past its baseline.
  const start = async (phase: ExportRun["phase"] = "working") => {
    await switches(true);
    const other = file(OTHER_ID, ledger, "working");
    const watch = ctx.watch();
    await watch.tick();
    await recorded(MONITOR_ID);
    const monitor = file(MONITOR_ID, seloOps, phase);
    await watch.tick();
    return { monitor, other, watch };
  };

  describe("its start", () => {
    it("starts one monitor in Selo Ops' checkout while both switches are on, named, never twice", async () => {
      // Arrange
      await switches(true);
      let land: (job: BackgroundJob) => void = () => undefined;
      ctx.answerLaunch(() => new Promise<BackgroundJob>((resolve) => (land = resolve)));
      const watch = ctx.watch();

      // Act
      await watch.tick();
      await watch.tick();
      land({ id: "bg-1234", sessionId: MONITOR_ID });
      await recorded(MONITOR_ID);
      await watch.tick();
      await watch.tick();

      // Assert
      expect(ctx.launches).toHaveLength(1);
      const [launched] = ctx.launches;
      expect(slash(launched!.cwd)).toBe(seloOps);
      expect(launched!.isAutoMode).toBe(true);
      expect(launched!.name).toContain(BUG_MONITOR_NAME);
      expect(launched!.command).toContain(BUGS_DIR);
      expect(launched!.command).toContain(API_URL);
      await vi.waitFor(async () => expect(await ctx.db.select().from(sessionNames)).toEqual([{ sessionId: MONITOR_ID, name: BUG_MONITOR_NAME, updatedAt: ctx.clock.now() }]));
      expect((await list()).find((s) => s.id === MONITOR_ID)).toMatchObject({ name: BUG_MONITOR_NAME });
    });

    it.each([
      ["« Moniteur de bugs » is off", false, true],
      ["« Lancer les sessions en CLI » is off", true, false],
    ])("starts none while %s", async (_, bugMonitor, cliLaunch) => {
      // Arrange
      await switches(bugMonitor, cliLaunch);

      // Act
      await ctx.watch().tick();

      // Assert
      expect(ctx.launches).toEqual([]);
    });

    it("records no monitor whose launch names no job id, and starts another a minute later", async () => {
      // Arrange
      await switches(true);
      ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: null, sessionId: MONITOR_ID }));
      const watch = ctx.watch();

      // Act
      await watch.tick();
      await vi.waitFor(() => expect(ctx.launches).toHaveLength(1));
      await watch.tick();
      const beforeTheMinute = ctx.launches.length;
      ctx.clock.set("2026-01-01T00:01:00.000Z");
      ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-1234", sessionId: MONITOR_ID }));
      await watch.tick();
      await recorded(MONITOR_ID);

      // Assert
      expect(beforeTheMinute).toBe(1);
      expect(ctx.launches).toHaveLength(2);
    });

    it("tries a failed start again a minute later, never on every tick", async () => {
      // Arrange
      await switches(true);
      ctx.answerLaunch(() => Promise.reject(new Error("claude exploded")));
      const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const watch = ctx.watch();

      // Act
      await watch.tick();
      await vi.waitFor(() => expect(logged).toHaveBeenCalled());
      await watch.tick();
      const beforeTheMinute = ctx.launches.length;
      ctx.clock.set("2026-01-01T00:01:00.000Z");
      ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-1234", sessionId: MONITOR_ID }));
      await watch.tick();
      await recorded(MONITOR_ID);

      // Assert
      expect(beforeTheMinute).toBe(1);
      expect(ctx.launches).toHaveLength(2);
      logged.mockRestore();
    });
  });

  describe("switched off", () => {
    it("queues no event, neither stops nor archives the monitor, and keeps the same one once switched on again", async () => {
      // Arrange
      const { other, watch } = await start("turn-ended");

      // Act
      await switches(false);
      move(other, "job-done");
      await watch.tick();
      const whileOff = await state();
      await switches(true);
      await watch.tick();

      // Assert
      expect(whileOff).toEqual({ sessionId: MONITOR_ID, events: [] });
      expect(ctx.stops).toEqual([]);
      expect(await ctx.db.select().from(sessionArchives)).toEqual([]);
      expect(ctx.launches).toHaveLength(1);
      expect(ctx.resumes).toEqual([]);
      expect((await state()).sessionId).toBe(MONITOR_ID);
    });
  });

  describe("its events", () => {
    it("queues the events while « Lancer les sessions en CLI » is off, and sends them once it is on", async () => {
      // Arrange
      const { other, watch } = await start("turn-ended");
      await switches(true, false);

      // Act
      move(other, "job-done");
      await watch.tick();
      const whileOff = await state();
      await switches(true);
      await watch.tick();
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));

      // Assert
      expect(whileOff.events).toHaveLength(1);
      expect(ctx.resumes[0]!.prompt).toContain(`1. Session ${OTHER_ID}`);
    });

    it("queues the « Job done » of another session only, with its project, folder, request and recap", async () => {
      // Arrange
      await switches(true);
      file(SECOND_ID, ledger, "job-done");
      const other = file(OTHER_ID, ledger, "working");
      const watch = ctx.watch();
      await watch.tick();
      await recorded(MONITOR_ID);
      const monitor = file(MONITOR_ID, seloOps, "working");
      await watch.tick();

      // Act
      const asked = move(other, "awaiting-answer");
      await watch.tick();
      move(asked, "job-done", { recap: { text: "Tag ajouté" } });
      move(monitor, "job-done");
      await watch.tick();

      // Assert
      expect((await state()).events).toEqual([{ sessionId: OTHER_ID, project: "ledger-api", folder: ledger, request: "Ajoute un tag", recap: "Tag ajouté" }]);
    });

    it("sends the events kept across a restart as one prompt, oldest first, once the monitor can be resumed, closed included", async () => {
      // Arrange
      const { monitor, other, watch } = await start("working");
      const second = file(SECOND_ID, ledger, "working");
      await watch.tick();
      move(other, "job-done");
      await watch.tick();
      move(second, "job-done");
      await watch.tick();
      const keptWhileWorking = ctx.resumes.length;

      // Act
      move(monitor, "turn-ended", {}, { status: "ended" });
      const closed = (await list()).find((s) => s.id === MONITOR_ID);
      await ctx.watch().tick();
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
      await vi.waitFor(async () => expect((await state()).events).toEqual([]));

      // Assert
      expect(keptWhileWorking).toBe(0);
      expect(closed).toMatchObject({ isClosed: true, canReply: true });
      const [sent] = ctx.resumes;
      expect(sent!.sessionId).toBe(MONITOR_ID);
      expect(sent!.prompt.startsWith(`${BUG_EVENTS_TITLE}\n`)).toBe(true);
      expect(sent!.prompt).toContain(BUGS_DIR);
      expect(sent!.prompt.indexOf(`1. Session ${OTHER_ID}`)).toBeLessThan(sent!.prompt.indexOf(`2. Session ${SECOND_ID}`));
      expect(sent!.prompt.length).toBeLessThanOrEqual(20_000);
    });

    it("leaves another closed session not resumable", async () => {
      // Arrange
      await start("turn-ended");

      // Act
      file(SECOND_ID, ledger, "turn-ended", {}, { status: "ended" });

      // Assert
      expect((await list()).find((s) => s.id === SECOND_ID)).toMatchObject({ isClosed: true, canReply: false });
    });

    it("holds the events while the person's stop holds the monitor", async () => {
      // Arrange
      const { monitor, other, watch } = await start("working");
      await request(ctx.app).post(`/v1/sessions/${MONITOR_ID}/stop`).expect(204);

      // Act
      move(other, "job-done");
      await watch.tick();
      move(monitor, "turn-ended");
      await watch.tick();

      // Assert
      expect(ctx.resumes).toEqual([]);
      expect((await state()).events).toHaveLength(1);
    });

    it("keeps the events of a failed resume and tries again a minute later", async () => {
      // Arrange
      const { other, watch } = await start("turn-ended");
      ctx.answerResume(() => Promise.reject(new Error("claude exploded")));
      const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);

      // Act
      move(other, "job-done");
      await watch.tick();
      await vi.waitFor(() => expect(logged).toHaveBeenCalled());
      await watch.tick();
      const beforeTheMinute = ctx.resumes.length;
      const kept = (await state()).events.length;
      ctx.clock.set("2026-01-01T00:01:00.000Z");
      ctx.answerResume((input) => Promise.resolve<BackgroundJob>({ id: "bg-5678", sessionId: input.sessionId }));
      await watch.tick();
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(2));
      await vi.waitFor(async () => expect((await state()).events).toEqual([]));

      // Assert
      expect(beforeTheMinute).toBe(1);
      expect(kept).toBe(1);
      logged.mockRestore();
    });
  });

  describe("a new monitor", () => {
    it("starts once the person archived the monitor, and gets the events not sent", async () => {
      // Arrange
      const { other, watch } = await start("working");
      move(other, "job-done");
      await watch.tick();
      ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-9999", sessionId: NEXT_MONITOR_ID }));

      // Act
      await request(ctx.app).put(`/v1/sessions/${MONITOR_ID}/archive`).expect(204);
      await watch.tick();
      await recorded(NEXT_MONITOR_ID);
      file(NEXT_MONITOR_ID, seloOps, "turn-ended");
      await watch.tick();
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));

      // Assert
      expect(ctx.launches).toHaveLength(2);
      expect(ctx.resumes[0]!.sessionId).toBe(NEXT_MONITOR_ID);
      expect(ctx.resumes[0]!.prompt).toContain(`1. Session ${OTHER_ID}`);
    });

    it("starts once the monitor is missing from the export two reads in a row, never after one", async () => {
      // Arrange
      const { watch } = await start("working");
      ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-9999", sessionId: NEXT_MONITOR_ID }));

      // Act
      ctx.seed.raw("sessions", `${MONITOR_ID}.json`, "{ not json");
      await watch.tick();
      const afterOneRead = await state();
      await watch.tick();
      await recorded(NEXT_MONITOR_ID);

      // Assert
      expect(afterOneRead.sessionId).toBe(MONITOR_ID);
      expect(ctx.launches).toHaveLength(2);
    });
  });
});
