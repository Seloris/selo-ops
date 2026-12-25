import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ExportRun, SessionFile } from "../../src/features/sessions/sessions.export.js";
import { sessionSchema, sessionsListSchema } from "../../src/features/sessions/sessions.schema.js";
import { sessionParents } from "../../src/features/sessions/sessions.table.js";
import { buildRun, buildRunningStatusFile, buildSessionFile, buildStatusFile } from "../factories.js";
import { createTestContext } from "../setup.js";

// sessions-live FR-237: when the time elapsed since a session's creation stopped counting.

const RUN_END = "2026-01-01T00:10:00.000Z";
const WRITTEN = "2026-01-01T00:15:00.000Z";
const LATER = "2026-01-01T00:20:00.000Z";
const LAST = "2026-01-01T00:30:00.000Z";
const JOB_ID = "8a34d51d";

describe("when a session's elapsed time stands still", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
    ctx.clock.set(LATER);
  });

  const seed = (phase: ExportRun["phase"], extra: Partial<SessionFile> = {}) => {
    const file = buildSessionFile({ current: buildRun({ phase, updatedAt: RUN_END }), writtenAt: WRITTEN, ...extra });
    ctx.seed.session(file);
    return file;
  };
  // A background session, its process running, that Selo Ops can stop.
  const seedCli = (phase: ExportRun["phase"]) => {
    const file = seed(phase);
    ctx.seed.status(buildStatusFile({ sessionId: file.sessionId, kind: "bg", entrypoint: "cli", jobId: JOB_ID }));
    return file;
  };
  const list = async () => sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body).sessions;
  const read = async (id: string) => (await list()).find((s) => s.id === id)!;
  const stop = (id: string) => request(ctx.app).post(`/v1/sessions/${id}/stop`).expect(204);
  const archive = (id: string) => request(ctx.app).put(`/v1/sessions/${id}/archive`).expect(204);

  it.each(["working", "awaiting-answer", "awaiting-commit", "turn-ended"] as const)("counts on while the run is %s", async (phase) => {
    const { sessionId } = seed(phase);

    expect(await read(sessionId)).toMatchObject({ state: phase, settledAt: null });
  });

  it.each(["job-done", "stopped"] as const)("stops at the end of a run %s, whatever the export wrote since, in the list and in the detail", async (phase) => {
    const { sessionId } = seed(phase);

    expect(await read(sessionId)).toMatchObject({ settledAt: RUN_END });
    expect(sessionSchema.parse((await request(ctx.app).get(`/v1/sessions/${sessionId}`).expect(200)).body)).toMatchObject({ settledAt: RUN_END });
  });

  it("counts again once a « Job done » session goes back to work", async () => {
    // Arrange
    const file = seed("job-done");
    const next = buildRun({ phase: "working", since: LATER, updatedAt: LATER });

    // Act
    ctx.seed.session({ ...file, writtenAt: LATER, current: next, runs: [next, ...file.runs] });

    // Assert
    expect(await read(file.sessionId)).toMatchObject({ state: "working", settledAt: null });
  });

  it("stops when Selo Ops stops the session", async () => {
    const { sessionId } = seedCli("turn-ended");

    await stop(sessionId);

    expect(await read(sessionId)).toMatchObject({ state: "stopped", settledAt: LATER });
  });

  it("keeps the end of a « Job done » Selo Ops stops, then archives, later", async () => {
    // Arrange
    const { sessionId } = seedCli("job-done");

    // Act
    await stop(sessionId);
    const stopped = await read(sessionId);
    await archive(sessionId);

    // Assert
    expect(stopped).toMatchObject({ state: "stopped", settledAt: RUN_END });
    expect(await read(sessionId)).toMatchObject({ isArchived: true, settledAt: RUN_END });
  });

  it("stops at the close of a session closed on a turn ended, archived later or not", async () => {
    // Arrange
    const { sessionId } = seed("turn-ended", { status: "ended" });

    // Act
    const closed = await read(sessionId);
    await archive(sessionId);

    // Assert
    expect(closed).toMatchObject({ isClosed: true, settledAt: WRITTEN });
    expect(await read(sessionId)).toMatchObject({ isArchived: true, settledAt: WRITTEN });
  });

  it("stops at the archive of a session archived open", async () => {
    const { sessionId } = seed("turn-ended");

    await archive(sessionId);

    expect(await read(sessionId)).toMatchObject({ isArchived: true, isClosed: false, settledAt: LATER });
  });

  it.each(["turn-ended", "working"] as const)("keeps the archive of a session archived open on a run %s once it closes", async (phase) => {
    // Arrange
    const file = seed(phase);
    await archive(file.sessionId);
    ctx.clock.set(LAST);

    // Act
    const current = phase === "working" ? { ...file.current!, phase: "stopped" as const, updatedAt: LAST } : file.current!;
    ctx.seed.session({ ...file, status: "ended", writtenAt: LAST, current, runs: [current] });

    // Assert
    expect(await read(file.sessionId)).toMatchObject({ isArchived: true, isClosed: true, settledAt: LATER });
  });

  // A « Job done » and its named child, at work until `endChild`.
  const seedFamily = async () => {
    const parent = seed("job-done");
    const child = seed("working");
    await ctx.db.insert(sessionParents).values({ sessionId: child.sessionId, parentId: parent.sessionId, how: "named", linkedAt: ctx.clock.now() });
    const endChild = (at: string) => {
      const current = { ...child.current!, phase: "turn-ended" as const, updatedAt: at };
      ctx.seed.session({ ...child, writtenAt: at, current, runs: [current] });
    };
    return { parent, child, endChild };
  };

  it("counts on for a « Job done » its child at work holds « En cours », then stops at the child's end, its later close or not", async () => {
    // Arrange
    const { parent, child, endChild } = await seedFamily();

    // Act
    const held = await read(parent.sessionId);
    endChild(LATER);
    const freed = await read(parent.sessionId);
    const current = { ...child.current!, phase: "turn-ended" as const, updatedAt: LATER };
    ctx.seed.session({ ...child, status: "ended", writtenAt: LAST, current, runs: [current] });

    // Assert
    expect(held).toMatchObject({ state: "working", settledAt: null });
    expect(freed).toMatchObject({ state: "job-done", settledAt: LATER });
    expect(await read(parent.sessionId)).toMatchObject({ state: "job-done", settledAt: LATER });
  });

  it("keeps the archive of a « Job done » archived while its child works on", async () => {
    // Arrange
    const { parent, endChild } = await seedFamily();
    await archive(parent.sessionId);

    // Act
    endChild(LAST);

    // Assert
    expect(await read(parent.sessionId)).toMatchObject({ isArchived: true, settledAt: LATER });
  });

  it("stops at the archive of the child that held a « Job done », whatever the child does since", async () => {
    // Arrange
    const { parent, child, endChild } = await seedFamily();
    await archive(child.sessionId);

    // Act
    endChild(LAST);

    // Assert
    expect(await read(parent.sessionId)).toMatchObject({ state: "job-done", settledAt: LATER });
  });

  it("counts on for a « Job done » its background subagent holds « En cours », then stops at the subagent's end", async () => {
    // Arrange
    const current = buildRun({ phase: "job-done", updatedAt: RUN_END });
    const subagent = buildRun({ agentId: "agent-1", phase: "working", updatedAt: RUN_END });
    const file = seed("job-done", { current, runs: [current, subagent] });

    // Act
    const held = await read(file.sessionId);
    ctx.seed.session({ ...file, writtenAt: LATER, runs: [current, { ...subagent, phase: "turn-ended", updatedAt: LATER }] });

    // Assert
    expect(held).toMatchObject({ state: "working", settledAt: null });
    expect(await read(file.sessionId)).toMatchObject({ state: "job-done", settledAt: LATER });
  });

  it("counts on for a session outside selo until Selo Ops stops it", async () => {
    // Arrange
    const status = buildRunningStatusFile({ cwd: ctx.code.folder("scratch"), status: "idle", kind: "bg", jobId: JOB_ID });
    ctx.seed.running(status);

    // Act
    const idle = await read(status.sessionId);
    await stop(status.sessionId);

    // Assert
    expect(idle).toMatchObject({ isOutsideSelo: true, settledAt: null });
    expect(await read(status.sessionId)).toMatchObject({ state: "stopped", settledAt: LATER });
  });
});
