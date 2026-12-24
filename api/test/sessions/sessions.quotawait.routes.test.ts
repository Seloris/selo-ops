import { eq } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { LaunchError } from "../../src/features/launches/launches.launcher.js";
import { QUOTA_RESUME_PROMPT } from "../../src/features/sessions/sessions.quotawait.js";
import type { ExportRun, SessionFile } from "../../src/features/sessions/sessions.export.js";
import { createSessionLinkRepository } from "../../src/features/sessions/sessions.repository.js";
import { sessionsListSchema } from "../../src/features/sessions/sessions.schema.js";
import { sessionStops } from "../../src/features/sessions/sessions.table.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildProjectFile, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { BUG_MONITOR_ROOT, createTestContext } from "../setup.js";

// `session` BR-116, sessions-live FR-254: a session the account's usage limit stopped, resumed once by Selo Ops after the
// reset (a fake usage reader and a fake launcher here: never a real limit nor a real session).

const STOPPED_AT = "2026-01-01T10:00:00.000Z";
const RESET = "2026-01-01T12:00:00.000Z";
const WEEKLY_RESET = "2026-01-01T15:00:00.000Z";
const AFTER = "2026-01-01T12:01:00.000Z";
const full = (resetsAt: string) => ({ utilization: 100, resetsAt });
const low = { utilization: 5, resetsAt: "2026-01-01T17:00:00.000Z" };

describe("a session stopped by the usage limit", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext({ replyStopPoll: { intervalMs: 10, attempts: 5 } });
  });

  beforeEach(async () => {
    await ctx.reset();
    ctx.clock.set(STOPPED_AT);
    ctx.answerUsage(() => Promise.resolve({ fiveHour: full(RESET), sevenDay: low }));
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
  });

  // The export's shape of a run cut by the limit: stopped, its error the limit's name.
  const limited = async (run: Partial<ExportRun> = {}, extra: Partial<SessionFile> = {}): Promise<SessionFile> => {
    const file = buildSessionFile({ current: buildRun({ phase: "stopped", error: "rate_limit", updatedAt: STOPPED_AT, ...run }), writtenAt: STOPPED_AT, ...extra });
    ctx.seed.session(file);
    await createSessionLinkRepository(ctx.db).saveMany([{ sessionId: file.sessionId, origin: "cli", jobId: "8a34d51d", bridgeSessionId: null, desktopSessionId: null }]);
    return file;
  };
  // The reset recorded by a first tick, right after the stop.
  const waiting = async () => {
    const file = await limited();
    const watch = ctx.watch();
    await watch.tick();
    return { file, watch };
  };
  const read = async (id: string) => sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body).sessions.find((s) => s.id === id)!;
  const at = (iso: string, quotas: { fiveHour: typeof low; sevenDay: typeof low } = { fiveHour: low, sevenDay: low }) => {
    ctx.clock.set(iso);
    ctx.answerUsage(() => Promise.resolve(quotas));
  };
  const stored = async () => (await ctx.db.select().from(appSettings).where(eq(appSettings.key, "quotaResumes")))[0]?.value as Record<string, { isOver: boolean }> | undefined;
  const resumedOnce = (id: string) => vi.waitFor(async () => expect((await stored())?.[id]?.isOver).toBe(true));
  const cancel = (id: string) => request(ctx.app).delete(`/v1/sessions/${id}/quota-wait`);

  it("reads at work until its reset, resumed by nothing before it", async () => {
    // Arrange
    const { file, watch } = await waiting();

    // Act
    ctx.clock.set("2026-01-01T11:59:00.000Z");
    await watch.tick();

    // Assert
    expect(await read(file.sessionId)).toMatchObject({ state: "working", quotaWait: { resetsAt: RESET }, canReply: true });
    expect(ctx.resumes).toEqual([]);
  });

  it("goes on with one message a minute after the reset, never two", async () => {
    // Arrange
    const { file, watch } = await waiting();

    // Act
    at(AFTER);
    await watch.tick();
    await resumedOnce(file.sessionId);
    await watch.tick();
    ctx.clock.set("2026-01-01T13:00:00.000Z");
    await ctx.restartedWatch().tick();

    // Assert
    expect(ctx.resumes).toHaveLength(1);
    expect(ctx.resumes[0]).toMatchObject({ sessionId: file.sessionId, prompt: QUOTA_RESUME_PROMPT });
  });

  it("goes on after a restart of Selo Ops, its process ended or not", async () => {
    // Arrange
    const file = await limited({}, { root: ctx.code.repo("ledger-api").replace(/\\/g, "/"), status: "ended", close: { ok: false, blockers: ["not-done"] } });
    await ctx.watch().tick();

    // Act
    at(AFTER);
    await ctx.restartedWatch().tick();
    await resumedOnce(file.sessionId);

    // Assert
    expect(ctx.resumes).toHaveLength(1);
  });

  it("waits again, then goes on once more, when the resumed run is stopped by the limit too", async () => {
    // Arrange
    const { file, watch } = await waiting();
    at(AFTER);
    await watch.tick();
    await resumedOnce(file.sessionId);
    const next = buildRun({ phase: "stopped", error: "rate_limit", updatedAt: "2026-01-01T14:00:00.000Z" });
    ctx.seed.session({ ...file, current: next, runs: [next, file.current!] });

    // Act
    at("2026-01-01T14:00:00.000Z", { fiveHour: full(low.resetsAt), sevenDay: low });
    await watch.tick();
    const again = await read(file.sessionId);
    at("2026-01-01T17:01:00.000Z");
    await watch.tick();
    await vi.waitFor(() => expect(ctx.resumes).toHaveLength(2));

    // Assert
    expect(again).toMatchObject({ state: "working", quotaWait: { resetsAt: low.resetsAt } });
  });

  it("waits for the other window too while that one holds", async () => {
    // Arrange
    const { file, watch } = await waiting();

    // Act
    at(AFTER, { fiveHour: low, sevenDay: full(WEEKLY_RESET) });
    await watch.tick();
    const held = await read(file.sessionId);
    const early = ctx.resumes.length;
    at("2026-01-01T15:01:00.000Z");
    await watch.tick();
    await resumedOnce(file.sessionId);

    // Assert
    expect(early).toBe(0);
    expect(held.quotaWait).toEqual({ resetsAt: WEEKLY_RESET });
    expect(ctx.resumes).toHaveLength(1);
  });

  it("sends the messages the person queued before it with it, in one reply", async () => {
    // Arrange
    const { file, watch } = await waiting();
    await ctx.db.insert(appSettings).values({ key: "queuedReplies", value: { [file.sessionId]: [{ id: "c4f7a1d8-2e5b-4936-8d0a-6b9e3c1f7a52", prompt: "Ajoute aussi un test", attachments: [], queuedAt: STOPPED_AT }] } });
    await watch.tick();
    const early = ctx.resumes.length;

    // Act
    at(AFTER);
    await watch.tick();
    await resumedOnce(file.sessionId);

    // Assert
    expect(early).toBe(0);
    expect(ctx.resumes.map((r) => r.prompt)).toEqual([`${QUOTA_RESUME_PROMPT}\n\nAjoute aussi un test`]);
    await vi.waitFor(async () => expect((await request(ctx.app).get(`/v1/sessions/${file.sessionId}/queue`)).body.items).toEqual([]));
  });

  it("tries a failed resume again a minute later", async () => {
    // Arrange
    const { file, watch } = await waiting();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    ctx.answerResume(() => Promise.reject(new LaunchError("launch-failed", "Not logged in")));
    at(AFTER);
    await watch.tick();
    await vi.waitFor(() => expect(error).toHaveBeenCalled());
    error.mockRestore();
    ctx.answerResume((input) => Promise.resolve({ id: "bg-5678", sessionId: input.sessionId }));

    // Act
    await watch.tick();
    const early = ctx.resumes.length;
    ctx.clock.set("2026-01-01T12:02:00.000Z");
    await watch.tick();
    await resumedOnce(file.sessionId);

    // Assert
    expect(early).toBe(1);
    expect(ctx.resumes).toHaveLength(2);
  });

  it.each<[string, (file: SessionFile) => Promise<unknown>]>([
    ["stopped", (file) => ctx.db.insert(sessionStops).values({ sessionId: file.sessionId, runId: file.current!.id, stoppedAt: ctx.clock.now(), isBeforeReply: false })],
    ["archived", (file) => request(ctx.app).put(`/v1/sessions/${file.sessionId}/archive`).expect(204)],
    ["answered", async (file) => {
      const next = buildRun({ phase: "turn-ended", updatedAt: STOPPED_AT });
      ctx.seed.session({ ...file, current: next, runs: [next, file.current!] });
    }],
    ["gave up resuming", (file) => cancel(file.sessionId).expect(204)],
  ])("sends nothing to a session the person %s meanwhile", async (_, act) => {
    // Arrange
    const { file, watch } = await waiting();
    await act(file);
    await watch.tick();

    // Act
    at(AFTER);
    await watch.tick();

    // Assert
    expect((await read(file.sessionId))?.quotaWait ?? null).toBeNull();
    expect(ctx.resumes).toEqual([]);
  });

  it.each([
    ["dev agent", "devAgent", "ledger-api"],
    ["bug monitor", "bugMonitor", BUG_MONITOR_ROOT],
  ])("sends nothing to a %s switched off once its process ended, nor once switched on again (`dev-agent` BR-06)", async (_, kind, repo) => {
    // Arrange
    const root = ctx.code.repo(repo).replace(/\\/g, "/");
    ctx.seed.project(buildProjectFile({ root }));
    const file = await limited({}, { root, status: "ended", close: { ok: false, blockers: ["not-done"] } });
    await ctx.db.insert(appSettings).values(kind === "devAgent" ? { key: "devAgents", value: { [rootKeyOf(root)]: { sessionId: file.sessionId, predecessors: [] } } } : { key: "bugMonitorState", value: { sessionId: file.sessionId, events: [] } });
    const watch = ctx.watch();
    await watch.tick();
    const waited = await read(file.sessionId);
    await ctx.db.insert(appSettings).values({ key: "disabledAgents", value: { [rootKeyOf(root)]: [kind] } });

    // Act
    at(AFTER);
    await watch.tick();
    const off = await read(file.sessionId);
    await ctx.db.delete(appSettings).where(eq(appSettings.key, "disabledAgents"));
    await watch.tick();

    // Assert
    expect(waited.quotaWait).toEqual({ resetsAt: RESET });
    expect(ctx.resumes.filter((r) => r.prompt.startsWith(QUOTA_RESUME_PROMPT))).toEqual([]);
    expect(off).toMatchObject({ state: "stopped", quotaWait: null });
  });

  it("sends nothing to a session archived then taken back out", async () => {
    // Arrange
    const { file, watch } = await waiting();
    await request(ctx.app).put(`/v1/sessions/${file.sessionId}/archive`).expect(204);
    await watch.tick();
    await request(ctx.app).delete(`/v1/sessions/${file.sessionId}/archive`).expect(204);

    // Act
    at(AFTER);
    await watch.tick();

    // Assert
    expect(ctx.resumes).toEqual([]);
  });

  it("is « Arrêtée » as any other once « Ne pas reprendre », a second one refused with 404", async () => {
    // Arrange
    const { file } = await waiting();

    // Act
    await cancel(file.sessionId).expect(204);
    const again = await cancel(file.sessionId);

    // Assert
    expect(await read(file.sessionId)).toMatchObject({ state: "stopped", quotaWait: null, error: "rate_limit" });
    expect(again.status).toBe(404);
  });

  it("refuses « Ne pas reprendre » while its message is on its way", async () => {
    // Arrange
    const { file, watch } = await waiting();
    let land = () => undefined as void;
    ctx.answerResume((input) => new Promise((resolve) => (land = () => resolve({ id: "bg-5678", sessionId: input.sessionId }))));
    at(AFTER);
    await watch.tick();
    await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));

    // Act
    const res = await cancel(file.sessionId);
    land();
    await resumedOnce(file.sessionId);

    // Assert
    expect([res.status, (res.body as ProblemDetails).code]).toEqual([409, "queue_sending"]);
  });

  it("is an ordinary stop with another error, without the CLI mode, or with no window at its limit six minutes later", async () => {
    // Arrange
    ctx.answerUsage(() => Promise.resolve({ fiveHour: low, sevenDay: low }));
    const other = await limited({ error: "API Error: overloaded" });
    const file = await limited();
    const watch = ctx.watch();
    await watch.tick();

    // Act
    const undecided = await read(file.sessionId);
    const failed = await read(other.sessionId);
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: false } }).expect(200);
    const noCli = await read(file.sessionId);
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
    ctx.clock.set("2026-01-01T10:06:00.000Z");
    await watch.tick();

    // Assert
    expect(undecided).toMatchObject({ state: "working", quotaWait: { resetsAt: null } });
    for (const s of [failed, noCli, await read(file.sessionId)]) expect(s).toMatchObject({ state: "stopped", quotaWait: null });
    expect(ctx.resumes).toEqual([]);
  });
});
