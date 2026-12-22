import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { eq, sql } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { BackgroundJob } from "../../src/features/launches/launches.launcher.js";
import { BUG_EVENTS_TITLE, BUG_MONITOR_NAME } from "../../src/features/sessions/sessions.bugmonitor.js";
import { API_URL_TITLE } from "../../src/features/sessions/sessions.orchestrators.js";
import type { ExportRun, SessionFile } from "../../src/features/sessions/sessions.export.js";
import { sessionsListSchema, type SessionRow as Session } from "../../src/features/sessions/sessions.schema.js";
import { sessionArchives, sessionLinks, sessionNames, sessionNotes, sessionOrchestrators, sessionParents, sessionStops } from "../../src/features/sessions/sessions.table.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import { buildProjectFile, buildRun, buildRunningStatusFile, buildSessionFile, rootKeyOf } from "../factories.js";
import { API_URL, BUG_MONITOR_ROOT, createTestContext, LAUNCHED_SESSION_ID } from "../setup.js";

// `bug-monitor` BR-01 to BR-04: one « Moniteur de bugs » session started in Selo Ops' checkout while both switches are
// on, kept for good, and sent each « Job done » of another session as one reply once it can be resumed (a fake launcher
// here, never `claude`).

const MONITOR_ID = LAUNCHED_SESSION_ID;
const NEXT_MONITOR_ID = "3a7c1e90-5b2d-4f86-8e14-c9d0b2a6f357";
const OTHER_ID = "5e1b9d70-2c4a-4f83-8d6e-a9f0c3b7e214";
const SECOND_ID = "8e1d4c27-0b3a-4f65-a9d2-c7e0b5f81a46";
const SUCCESSOR_ID = "c4e2a817-9d3b-4f60-b5a1-7e8d0c2f9b34";
const CHILD_ID = "6d0f2b93-1e4c-4a75-8b3d-f2a9c6e1d058";
// The monitor's job, as its launch recorded it (the fake launcher answers `bg-1234` by default).
const MONITOR_JOB = "bg-1234";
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
  const list = async (): Promise<Session[]> => sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body).sessions;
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
      expect(launched!.name).toBe("selo-ops · bug-monitor");
      expect(launched!.command).toContain(ctx.bugs.dir);
      expect(launched!.command).toContain(API_URL);
      await vi.waitFor(async () => expect(await ctx.db.select().from(sessionNames)).toEqual([{ sessionId: MONITOR_ID, name: BUG_MONITOR_NAME, updatedAt: ctx.clock.now() }]));
      expect((await list()).find((s) => s.id === MONITOR_ID)).toMatchObject({ name: BUG_MONITOR_NAME });
    });

    it("names a new monitor « selo-ops/bug-monitor »", () => {
      // Assert
      expect(BUG_MONITOR_NAME).toBe("selo-ops/bug-monitor");
    });

    it("renames the recorded monitor still named « bug-monitor » on a tick, never a name the person gave", async () => {
      // Arrange
      await switches(false);
      await ctx.db.insert(appSettings).values({ key: "bugMonitorState", value: { sessionId: MONITOR_ID, events: [] } });
      await ctx.db.insert(sessionNames).values([
        { sessionId: MONITOR_ID, name: "bug-monitor", updatedAt: ctx.clock.now() },
        { sessionId: OTHER_ID, name: "bug-monitor", updatedAt: ctx.clock.now() },
      ]);
      file(MONITOR_ID, seloOps, "working");

      // Act
      await ctx.watch().tick();

      // Assert
      const names = new Map((await ctx.db.select().from(sessionNames)).map((n) => [n.sessionId, n.name]));
      expect(names.get(MONITOR_ID)).toBe(BUG_MONITOR_NAME);
      expect(names.get(OTHER_ID)).toBe("bug-monitor");
    });

    it("flags the recorded monitor's session, and no other", async () => {
      // Arrange
      await start();

      // Act
      const sessions = await list();

      // Assert
      expect(sessions.filter((s) => s.isBugMonitor).map((s) => s.id)).toEqual([MONITOR_ID]);
      expect(sessions.find((s) => s.id === OTHER_ID)).toMatchObject({ isBugMonitor: false });
    });

    it("lists the monitor and the sessions that were it with no parent, links recorded for them under the dev agent ignored", async () => {
      // Arrange
      await switches(false);
      await ctx.db.insert(appSettings).values({ key: "bugMonitorState", value: { sessionId: MONITOR_ID, events: [], predecessors: [NEXT_MONITOR_ID] } });
      file(OTHER_ID, ledger, "working");
      file(MONITOR_ID, seloOps, "working");
      file(NEXT_MONITOR_ID, seloOps, "job-done");
      file(CHILD_ID, seloOps, "working");
      await ctx.db.insert(sessionParents).values([MONITOR_ID, NEXT_MONITOR_ID, CHILD_ID].map((sessionId) => ({ sessionId, parentId: OTHER_ID, how: "named" as const, linkedAt: ctx.clock.now() })));

      // Act
      const parentOf = new Map((await list()).map((s) => [s.id, s.parentId]));

      // Assert
      expect(parentOf.get(MONITOR_ID)).toBeNull();
      expect(parentOf.get(NEXT_MONITOR_ID)).toBeNull();
      expect(parentOf.get(CHILD_ID)).toBe(OTHER_ID);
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
      expect(whileOff).toEqual({ sessionId: MONITOR_ID, events: [], predecessors: [], delivered: [], startedAt: ctx.clock.now().toISOString(), failedAt: null, apiUrlGiven: { sessionId: MONITOR_ID, apiUrl: API_URL }, rulesGiven: MONITOR_ID });
      expect(ctx.stops).toEqual([]);
      expect(await ctx.db.select().from(sessionArchives)).toEqual([]);
      expect(ctx.launches).toHaveLength(1);
      expect(ctx.resumes).toEqual([]);
      expect((await state()).sessionId).toBe(MONITOR_ID);
    });
  });

  // `bug-monitor` BR-02, BR-03, BR-12: « Moniteur de bugs : écoute des sessions » and the row's switch, apart.
  describe("its listening and its row's switch", () => {
    it("starts no monitor and queues no event while listening is off, its row on", async () => {
      // Arrange
      await switches(false);
      const other = file(OTHER_ID, ledger, "working");
      const watch = ctx.watch();
      await watch.tick();

      // Act
      move(other, "job-done");
      await watch.tick();

      // Assert
      expect(ctx.launches).toEqual([]);
      expect(await state()).toMatchObject({ sessionId: null, events: [] });
    });

    it("starts no monitor and queues no event while its row's switch is off, listening on", async () => {
      // Arrange
      await switches(true);
      await request(ctx.app).put(`/v1/projects/${rootKeyOf(seloOps)}/agents/bugMonitor`).send({ isEnabled: false }).expect(204);
      const other = file(OTHER_ID, ledger, "working");
      const watch = ctx.watch();
      await watch.tick();

      // Act
      move(other, "job-done");
      await watch.tick();

      // Assert
      expect(ctx.launches).toEqual([]);
      expect(await state()).toMatchObject({ sessionId: null, events: [] });
    });

    it("sends the events queued before listening went off, and queues no new one", async () => {
      // Arrange
      const { monitor, other, watch } = await start("working");
      const second = file(SECOND_ID, ledger, "working");
      await watch.tick();
      move(other, "job-done");
      await watch.tick();

      // Act
      await switches(false);
      move(second, "job-done");
      move(monitor, "turn-ended");
      await watch.tick();
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));

      // Assert
      expect(ctx.resumes[0]!.prompt).toContain(`1. Session ${OTHER_ID}`);
      expect(ctx.resumes[0]!.prompt).not.toContain(SECOND_ID);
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
      const done = move(asked, "job-done", { recap: { text: "Tag ajouté" } });
      move(monitor, "job-done");
      await watch.tick();

      // Assert
      expect((await state()).events).toEqual([{ sessionId: OTHER_ID, project: "ledger-api", folder: ledger, request: "Ajoute un tag", recap: "Tag ajouté", runId: done.current!.id }]);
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
      move(monitor, "turn-ended", {}, { status: "ended", close: { ok: true, blockers: [] } });
      const closed = (await list()).find((s) => s.id === MONITOR_ID);
      await ctx.watch().tick();
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
      await vi.waitFor(async () => expect((await state()).events).toEqual([]));

      // Assert
      expect(keptWhileWorking).toBe(0);
      expect(closed).toMatchObject({ isClosed: false, canReply: true });
      const [sent] = ctx.resumes;
      expect(sent!.sessionId).toBe(MONITOR_ID);
      expect(sent!.prompt.startsWith(`${BUG_EVENTS_TITLE}\n`)).toBe(true);
      expect(sent!.prompt).toContain(ctx.bugs.dir);
      expect(sent!.prompt.indexOf(`1. Session ${OTHER_ID}`)).toBeLessThan(sent!.prompt.indexOf(`2. Session ${SECOND_ID}`));
      expect(sent!.prompt.length).toBeLessThanOrEqual(20_000);
      // Review 2026-12-10 S9: its launch gave it the full rules, its events recall them in short.
      expect(sent!.prompt).toContain("as the rules of your first prompt say");
      expect(sent!.prompt).not.toContain("Selo Ops sends you the sessions");
    });

    it("gives the full rules with the first events of a monitor whose context is unknown, then the reminder", async () => {
      // Arrange: a monitor recorded before Selo Ops kept which one holds the rules.
      const { monitor, other, watch } = await start("turn-ended");
      await ctx.db.update(appSettings).set({ value: sql`${appSettings.value} - 'rulesGiven'` }).where(eq(appSettings.key, "bugMonitorState"));
      const second = file(SECOND_ID, ledger, "working");
      await watch.tick();

      // Act
      move(other, "job-done");
      await watch.tick();
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
      await vi.waitFor(async () => expect((await state()).events).toEqual([]));
      move(monitor, "turn-ended", { id: "monitor-run-2" });
      move(second, "job-done");
      await watch.tick();
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(2));

      // Assert
      expect(ctx.resumes[0]!.prompt).toContain("Selo Ops sends you the sessions");
      expect(ctx.resumes[1]!.prompt).toContain("as the rules of your first prompt say");
      expect(ctx.resumes[1]!.prompt).not.toContain("Selo Ops sends you the sessions");
    });

    // Review 2026-12-10 S9: Selo Ops' own machinery is no event.
    it("queues no « Job done » of an orchestrator", async () => {
      // Arrange
      const { other, watch } = await start("working");
      const second = file(SECOND_ID, ledger, "working");
      await watch.tick();
      await ctx.db.insert(sessionOrchestrators).values([{ sessionId: OTHER_ID, request: "Orchestrer", launchedAt: ctx.clock.now() }]);

      // Act
      move(other, "job-done");
      move(second, "job-done");
      await watch.tick();

      // Assert
      expect((await state()).events.map((e) => e.sessionId)).toEqual([SECOND_ID]);
    });

    it("leaves another closed session resumable while its folder is there, as any session (`session` BR-28)", async () => {
      // Arrange
      await start("turn-ended");

      // Act
      file(SECOND_ID, ledger, "turn-ended", {}, { status: "ended" });

      // Assert
      expect((await list()).find((s) => s.id === SECOND_ID)).toMatchObject({ isClosed: true, canReply: true });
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

    it("never sends again a « Job done » already sent, its run entering it again after the person's turn, a new run's sent", async () => {
      // Arrange: a batch sent.
      const { monitor, other, watch } = await start("turn-ended");
      const done = move(other, "job-done");
      await watch.tick();
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
      await vi.waitFor(async () => expect((await state()).events).toEqual([]));

      // Act: the person's turn on the monitor, the same run of the other session entering « Job done » again (a stop
      // before a reply lifted), then a new event.
      const personTurn = move(monitor, "working", { id: "run-person" });
      await watch.tick();
      move(personTurn, "turn-ended");
      await watch.tick();
      move(done, "awaiting-answer");
      await watch.tick();
      move(done, "job-done");
      await watch.tick();
      const second = file(SECOND_ID, ledger, "working");
      await watch.tick();
      move(second, "job-done");
      await watch.tick();
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(2));
      await vi.waitFor(async () => expect((await state()).events).toEqual([]));
      move(personTurn, "turn-ended", { id: "run-events" });
      const next = move(done, "working", { id: "run-next" });
      await watch.tick();
      move(next, "job-done");
      await watch.tick();
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(3));

      // Assert
      expect(ctx.resumes[1]!.prompt).toContain(`1. Session ${SECOND_ID}`);
      expect(ctx.resumes[1]!.prompt).not.toContain(OTHER_ID);
      expect(ctx.resumes[2]!.prompt).toContain(`1. Session ${OTHER_ID}`);
    });

    it("queues a run's « Job done » once while it waits, its state entering it again", async () => {
      // Arrange
      const { other, watch } = await start("turn-ended");
      await switches(true, false);

      // Act
      const done = move(other, "job-done");
      await watch.tick();
      move(done, "awaiting-answer");
      await watch.tick();
      move(done, "job-done");
      await watch.tick();

      // Assert
      expect((await state()).events).toHaveLength(1);
    });

    it("sends an event queued before events named their run", async () => {
      // Arrange
      const { watch } = await start("turn-ended");
      const queued = { sessionId: OTHER_ID, project: "ledger-api", folder: ledger, request: "Ajoute un tag", recap: null };
      await ctx.db
        .update(appSettings)
        .set({ value: { sessionId: MONITOR_ID, events: [queued] } })
        .where(eq(appSettings.key, "bugMonitorState"));

      // Act
      await watch.tick();
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));

      // Assert
      expect(ctx.resumes[0]!.prompt).toContain(`1. Session ${OTHER_ID}`);
      expect((await state()).sessionId).toBe(MONITOR_ID);
    });

    // `session` BR-60: Selo Ops moved port since the monitor's launch.
    it("states Selo Ops' current API address in its events, in place of any other it was given", async () => {
      // Arrange
      const { other, watch } = await start("turn-ended");

      // Act
      move(other, "job-done");
      await watch.tick();

      // Assert
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
      expect(ctx.resumes[0]!.prompt).toContain(`Selo Ops' API is now at ${API_URL}: use this address for every call to Selo Ops' API`);
    });

    it("wakes once, with the current address alone, a monitor with no event pending whose given address is unknown, never one its launch gave it", async () => {
      // Arrange
      const { watch } = await start("turn-ended");
      await watch.tick();
      const afterLaunch = ctx.resumes.length;
      await ctx.db
        .update(appSettings)
        .set({ value: { sessionId: MONITOR_ID, events: [] } })
        .where(eq(appSettings.key, "bugMonitorState"));

      // Act
      await watch.tick();
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
      await vi.waitFor(async () => expect(await state()).toMatchObject({ apiUrlGiven: { sessionId: MONITOR_ID, apiUrl: API_URL } }));
      await watch.tick();

      // Assert
      expect(afterLaunch).toBe(0);
      expect(ctx.resumes).toHaveLength(1);
      expect(ctx.resumes[0]!.prompt.startsWith(`${API_URL_TITLE}\n\n`)).toBe(true);
      expect(ctx.resumes[0]!.prompt).toContain(`Selo Ops' API is now at ${API_URL}`);
    });

    it("sends no address while listening is off", async () => {
      // Arrange
      const { watch } = await start("turn-ended");
      await ctx.db
        .update(appSettings)
        .set({ value: { sessionId: MONITOR_ID, events: [], apiUrlGiven: { sessionId: MONITOR_ID, apiUrl: "http://127.0.0.1:3999" } } })
        .where(eq(appSettings.key, "bugMonitorState"));
      await switches(false);

      // Act
      await watch.tick();

      // Assert
      expect(ctx.resumes).toEqual([]);
    });
  });

  // `bug-monitor` BR-14: an idle monitor started fresh once a day, after 04:00 local time, through the reset (BR-12).
  describe("its fresh start", () => {
    // The day after the monitor's start, past 04:00 local time, whatever the machine's time zone.
    const nextDay = () => ctx.clock.set(new Date(2026, 0, 2, 4, 0, 1).toISOString());

    it("archives the idle monitor after 04:00 on the next day and starts a new one itself", async () => {
      // Arrange
      const { watch } = await start("turn-ended");
      ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-9999", sessionId: NEXT_MONITOR_ID }));

      // Act
      nextDay();
      await watch.tick();
      await recorded(NEXT_MONITOR_ID);

      // Assert
      expect((await ctx.db.select().from(sessionArchives)).map((a) => a.sessionId)).toEqual([MONITOR_ID]);
      expect(ctx.launches).toHaveLength(2);
    });

    it("leaves the idle monitor as it is while listening is off", async () => {
      // Arrange
      const { watch } = await start("turn-ended");
      await switches(false);

      // Act
      nextDay();
      await watch.tick();
      await watch.tick();

      // Assert
      expect(await ctx.db.select().from(sessionArchives)).toEqual([]);
      expect(ctx.launches).toHaveLength(1);
      expect((await state()).sessionId).toBe(MONITOR_ID);
    });

    it("keeps a monitor whose turn the person cut as it is (`session` BR-102)", async () => {
      // Arrange
      const { monitor, watch } = await start("turn-ended");
      await ctx.db.insert(sessionStops).values({ sessionId: MONITOR_ID, runId: monitor.current!.id, stoppedAt: ctx.clock.now(), isBeforeReply: false, reason: "turn" });

      // Act
      nextDay();
      await watch.tick();
      await watch.tick();
      // A fresh start runs on its own after the tick: left the time to archive the monitor.
      await new Promise((resolve) => setTimeout(resolve, 300));

      // Assert
      expect(await ctx.db.select().from(sessionArchives)).toEqual([]);
      expect(ctx.launches).toHaveLength(1);
      expect((await state()).sessionId).toBe(MONITOR_ID);
    });

    it("keeps a monitor at work, or with an event pending, as it is", async () => {
      // Arrange
      const { monitor, other, watch } = await start("working");

      // Act
      nextDay();
      // Still writing its export: a monitor at work, never one whose process died (`session` BR-23).
      move(monitor, "working", {}, { writtenAt: ctx.clock.now().toISOString() });
      await watch.tick();
      move(other, "job-done");
      move(monitor, "turn-ended", { id: "run-2" });
      await watch.tick();

      // Assert
      expect(await ctx.db.select().from(sessionArchives)).toEqual([]);
      expect((await state()).sessionId).toBe(MONITOR_ID);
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

  describe("after a /clear", () => {
    // `bug-monitor` BR-10: Claude Code went on in the monitor's job under a new session id, whose export holds no run yet.
    const clear = () => {
      ctx.answerJobSession((jobId) => (jobId === MONITOR_JOB ? SUCCESSOR_ID : null));
      ctx.seed.session(buildSessionFile({ sessionId: SUCCESSOR_ID, root: seloOps, runs: [], current: null }));
    };
    const fullState = async () => (await state()) as Awaited<ReturnType<typeof state>> & { predecessors?: string[] };

    it("records the successor as the monitor, with the predecessor's name, children, job and API address given (`session` BR-60)", async () => {
      // Arrange
      const { watch } = await start("turn-ended");
      await ctx.db.insert(sessionParents).values({ sessionId: CHILD_ID, parentId: MONITOR_ID, how: "named", linkedAt: ctx.clock.now() });
      clear();

      // Act
      await watch.tick();

      // Assert
      expect(await fullState()).toMatchObject({ sessionId: SUCCESSOR_ID, predecessors: [MONITOR_ID], apiUrlGiven: { sessionId: SUCCESSOR_ID, apiUrl: API_URL } });
      expect(ctx.resumes).toEqual([]);
      expect(await ctx.db.select().from(sessionNames)).toEqual([{ sessionId: SUCCESSOR_ID, name: BUG_MONITOR_NAME, updatedAt: ctx.clock.now() }]);
      expect((await ctx.db.select().from(sessionParents)).map((p) => [p.sessionId, p.parentId])).toEqual([[CHILD_ID, SUCCESSOR_ID]]);
      expect((await ctx.db.select().from(sessionLinks).where(eq(sessionLinks.sessionId, SUCCESSOR_ID)))[0]).toMatchObject({ origin: "cli", jobId: MONITOR_JOB });
      expect((await list()).find((s) => s.id === MONITOR_ID)).toMatchObject({ isBugMonitor: false, name: null, isArchived: false });
    });

    it("moves the predecessor's note to the successor (`session` BR-21)", async () => {
      // Arrange
      const { watch } = await start("turn-ended");
      const notes = async () => (await ctx.db.select().from(sessionNotes)).map((n) => [n.sessionId, n.text]);
      await ctx.db.insert(sessionNotes).values({ sessionId: MONITOR_ID, text: "à relire", updatedAt: ctx.clock.now() });
      clear();

      // Act
      await watch.tick();

      // Assert
      expect(await notes()).toEqual([[SUCCESSOR_ID, "à relire"]]);
    });

    it("keeps the queued events for the successor, followed with the CLI mode off too", async () => {
      // Arrange
      const { watch, other } = await start("working");
      move(other, "job-done");
      await watch.tick();
      await switches(true, false);
      clear();

      // Act
      await watch.tick();

      // Assert
      const after = await fullState();
      expect(after.sessionId).toBe(SUCCESSOR_ID);
      expect(after.events.map((e) => e.sessionId)).toEqual([OTHER_ID]);
    });

    it.each([
      ["ended", (monitor: SessionFile) => void move(monitor, "turn-ended", {}, { status: "ended" })],
      ["missing from the export", () => ctx.seed.raw("sessions", `${MONITOR_ID}.json`, "{ not json")],
    ])("starts no new monitor with the predecessor %s, read after read", async (_, leave) => {
      // Arrange
      const { watch, monitor } = await start("turn-ended");
      clear();
      leave(monitor);

      // Act
      await watch.tick();
      await watch.tick();
      await watch.tick();

      // Assert
      expect((await state()).sessionId).toBe(SUCCESSOR_ID);
      expect(ctx.launches).toHaveLength(1);
    });

    it("waits a minute for the export file of a successor the job already names, then forgets it as missing", async () => {
      // Arrange
      const { watch } = await start("turn-ended");
      ctx.answerJobSession((jobId) => (jobId === MONITOR_JOB ? SUCCESSOR_ID : null));
      ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-9999", sessionId: NEXT_MONITOR_ID }));

      // Act
      await watch.tick();
      await watch.tick();
      await watch.tick();
      const withinTheMinute = await state();
      ctx.clock.set(new Date(ctx.clock.now().getTime() + 60_000).toISOString());
      await watch.tick();
      await watch.tick();

      // Assert
      expect(withinTheMinute.sessionId).toBe(SUCCESSOR_ID);
      await recorded(NEXT_MONITOR_ID);
      expect(ctx.launches).toHaveLength(2);
    });

    it("follows a chain of clears, and never moves back to a predecessor its job still names", async () => {
      // Arrange
      const { watch } = await start("turn-ended");
      const third = "1b7e3d60-4a2c-4e98-9f15-d3c6a0b8e472";
      clear();
      await watch.tick();

      // Act
      ctx.answerJobSession((jobId) => (jobId === MONITOR_JOB ? third : null));
      await watch.tick();
      const afterChain = await fullState();
      ctx.answerJobSession((jobId) => (jobId === MONITOR_JOB ? MONITOR_ID : null));
      await watch.tick();

      // Assert
      expect(afterChain).toMatchObject({ sessionId: third, predecessors: [MONITOR_ID, SUCCESSOR_ID] });
      expect(await fullState()).toMatchObject({ sessionId: third, predecessors: [MONITOR_ID, SUCCESSOR_ID] });
      expect(await ctx.db.select().from(sessionNames)).toEqual([{ sessionId: third, name: BUG_MONITOR_NAME, updatedAt: ctx.clock.now() }]);
    });

    it("queues no event when the predecessor enters « Job done »", async () => {
      // Arrange
      const { watch, monitor } = await start("working");
      clear();
      await watch.tick();

      // Act
      move(monitor, "job-done");
      await watch.tick();

      // Assert
      expect((await state()).events).toEqual([]);
    });

    it.each([
      ["names the same session (no clear, a compaction)", () => MONITOR_ID],
      ["cannot be read", () => null],
    ])("changes nothing while the job's state %s", async (_, current) => {
      // Arrange
      const { watch } = await start("turn-ended");
      ctx.answerJobSession(current);

      // Act
      await watch.tick();

      // Assert
      expect(await fullState()).toMatchObject({ sessionId: MONITOR_ID, predecessors: [] });
      expect(await ctx.db.select().from(sessionNames)).toEqual([{ sessionId: MONITOR_ID, name: BUG_MONITOR_NAME, updatedAt: ctx.clock.now() }]);
    });

    it("sends the events to a successor with no run yet through the reply path, its process stopped first", async () => {
      // Arrange
      const { watch, other } = await start("turn-ended");
      clear();
      await watch.tick();
      ctx.seed.running(buildRunningStatusFile({ sessionId: SUCCESSOR_ID, kind: "bg", jobId: MONITOR_JOB, status: "idle", cwd: seloOps }));
      ctx.answerStop(() => {
        ctx.clearStatus();
        return Promise.resolve();
      });

      // Act
      move(other, "job-done");
      await watch.tick();

      // Assert
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
      expect(ctx.stops).toEqual([MONITOR_JOB]);
      expect(ctx.resumes[0]!.sessionId).toBe(SUCCESSOR_ID);
      expect(slash(ctx.resumes[0]!.cwd)).toBe(seloOps);
      expect(ctx.resumes[0]!.prompt).toContain(`1. Session ${OTHER_ID}`);
      // `bug-monitor` BR-04: its context cleared, the successor gets the full rules again.
      expect(ctx.resumes[0]!.prompt).toContain("Selo Ops sends you the sessions");
      await vi.waitFor(async () => expect((await state()).events).toEqual([]));
    });

    it("reads a monitor recorded before its predecessors were kept", async () => {
      // Arrange
      file(MONITOR_ID, seloOps, "turn-ended");
      await ctx.db.insert(appSettings).values({ key: "bugMonitorState", value: { sessionId: MONITOR_ID, events: [] } });

      // Act
      const sessions = await list();

      // Assert
      expect(sessions.find((s) => s.id === MONITOR_ID)).toMatchObject({ isBugMonitor: true });
    });
  });

  describe("its rename", () => {
    // Re-run on rows seeded after the migrations, as the API's start runs it on a database of before.
    const migrate = async () => {
      const dir = fileURLToPath(new URL("../../drizzle/", import.meta.url));
      const found = readdirSync(dir).find((f) => f.endsWith("_rename_bug_monitor.sql"));
      expect(found).toBeDefined();
      await ctx.db.execute(sql.raw(readFileSync(join(dir, found ?? "missing.sql"), "utf8")));
    };
    const nameRow = (sessionId: string, name: string) => ({ sessionId, name, updatedAt: ctx.clock.now() });

    it("renames the recorded monitor still named « Moniteur de bugs », and no other session of that name", async () => {
      // Arrange
      await ctx.db.insert(appSettings).values({ key: "bugMonitorState", value: { sessionId: MONITOR_ID, events: [] } });
      await ctx.db.insert(sessionNames).values([nameRow(MONITOR_ID, "Moniteur de bugs"), nameRow(OTHER_ID, "Moniteur de bugs")]);

      // Act
      await migrate();

      // Assert
      const names = new Map((await ctx.db.select().from(sessionNames)).map((n) => [n.sessionId, n.name]));
      expect(names.get(MONITOR_ID)).toBe("bug-monitor");
      expect(names.get(OTHER_ID)).toBe("Moniteur de bugs");
    });

    it("keeps a name the person gave the monitor", async () => {
      // Arrange
      await ctx.db.insert(appSettings).values({ key: "bugMonitorState", value: { sessionId: MONITOR_ID, events: [] } });
      await ctx.db.insert(sessionNames).values(nameRow(MONITOR_ID, "Mes bugs"));

      // Act
      await migrate();

      // Assert
      expect(await ctx.db.select().from(sessionNames)).toEqual([nameRow(MONITOR_ID, "Mes bugs")]);
    });

    it("renames nothing while no monitor is recorded", async () => {
      // Arrange
      await ctx.db.insert(sessionNames).values(nameRow(MONITOR_ID, "Moniteur de bugs"));

      // Act
      await migrate();

      // Assert
      expect(await ctx.db.select().from(sessionNames)).toEqual([nameRow(MONITOR_ID, "Moniteur de bugs")]);
    });
  });
});
