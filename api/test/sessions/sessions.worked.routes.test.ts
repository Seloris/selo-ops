import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ExportRun, SessionFile } from "../../src/features/sessions/sessions.export.js";
import { sessionSchema, sessionsListSchema } from "../../src/features/sessions/sessions.schema.js";
import { buildRun, buildRunningStatusFile, buildSessionFile, transcriptFolderOf } from "../factories.js";
import { createTestContext } from "../setup.js";

// `session` BR-103: the time Claude worked in a session, from its transcript, and since when its turn under way counts.

const EPOCH = Date.parse("2026-01-01T00:00:00.000Z");
const at = (s: number) => new Date(EPOCH + s * 1000).toISOString();
const LINES = [
  { type: "user", timestamp: at(-60), message: { role: "user", content: "Fix the build" } },
  { type: "assistant", timestamp: at(-20), message: { role: "assistant", content: [{ type: "tool_use", id: "a", name: "Bash", input: {} }] } },
];

describe("a session's working time", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
    ctx.clock.set(at(0));
  });

  const seed = (phase: ExportRun["phase"], extra: Partial<SessionFile> = {}) => {
    const transcriptPath = ctx.seed.transcript("C--code-ledger-api", "s-worked", LINES);
    const file = buildSessionFile({ transcriptPath, current: buildRun({ phase }), ...extra });
    ctx.seed.session(file);
    return file;
  };
  const only = async () => {
    const { sessions } = sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body);
    expect(sessions).toHaveLength(1);
    return sessions[0]!;
  };
  const running = { workedMs: 40_000, workingSince: at(-20) };
  const still = { workedMs: 40_000, workingSince: null };

  it("gives the time worked and since when the turn under way counts, in the list and in the detail", async () => {
    const { sessionId } = seed("working");

    expect(await only()).toMatchObject(running);
    expect(sessionSchema.parse((await request(ctx.app).get(`/v1/sessions/${sessionId}`).expect(200)).body)).toMatchObject(running);
  });

  it.each(["turn-ended", "job-done", "awaiting-answer", "awaiting-commit", "stopped"] as const)("counts no more once the run is %s", async (phase) => {
    seed(phase);

    expect(await only()).toMatchObject(still);
  });

  it("counts no more once the session ended in Claude Code in the middle of a turn", async () => {
    seed("working", { status: "ended" });

    expect(await only()).toMatchObject(still);
  });

  it("counts no more once its process is gone without its end", async () => {
    // Arrange
    seed("working");

    // Act: past the 10 minutes of `session` BR-23
    ctx.clock.set(at(11 * 60));

    // Assert
    expect(await only()).toMatchObject({ state: "turn-ended", ...still });
  });

  it("counts no more while a background subagent alone keeps the session « En cours »", async () => {
    const current = buildRun({ phase: "turn-ended" });
    seed("turn-ended", { current, runs: [buildRun({ agentId: "agent-1", phase: "working", since: current.since }), current] });

    expect(await only()).toMatchObject({ state: "working", ...still });
  });

  it("counts no more while a permission waits on the person", async () => {
    // Arrange
    const file = seed("working");
    ctx.seed.running(buildRunningStatusFile({ sessionId: file.sessionId, cwd: file.root, status: "waiting", waitingFor: "permission prompt", statusUpdatedAt: EPOCH - 20_000 }));

    // Assert
    expect(await only()).toMatchObject({ state: "awaiting-permission", ...still });
  });

  it("gives none for a session whose export names no transcript", async () => {
    seed("working", { transcriptPath: null });

    expect(await only()).toMatchObject({ workedMs: null, workingSince: null });
  });

  it.each([
    ["busy", running],
    ["idle", still],
  ])("gives a session outside selo's, its process %s", async (status, expected) => {
    // Arrange
    const cwd = ctx.code.folder("scratch");
    const file = buildRunningStatusFile({ cwd, status });
    ctx.seed.running(file);
    ctx.seed.transcript(transcriptFolderOf(cwd), file.sessionId, LINES);

    // Assert
    expect(await only()).toMatchObject({ isOutsideSelo: true, ...expected });
  });
});
