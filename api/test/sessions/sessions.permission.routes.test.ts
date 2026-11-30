import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ExportRun } from "../../src/features/sessions/sessions.export.js";
import { sessionSchema, sessionsListSchema, type Session, type SessionRow } from "../../src/features/sessions/sessions.schema.js";
import { DEAD_RUN_MS } from "../../src/features/sessions/sessions.service.js";
import { buildRun, buildRunningStatusFile, buildSessionFile, transcriptFolderOf } from "../factories.js";
import { createTestContext } from "../setup.js";

// A session waiting on a permission dialog (`session` BR-16), or on an answer the export missed (`session` BR-17):
// Claude Code's status file of its running process says so, its transcript names the tool to allow.

const EPOCH = Date.parse("2026-01-01T00:00:00.000Z");
const at = (ms: number) => new Date(EPOCH + ms).toISOString();
// No process has this pid: the status file a crash left behind.
const DEAD_PID = 2 ** 30 + 7;

const prompt = (text: string) => ({ type: "user", uuid: "u-1", message: { role: "user", content: text } });
const toolUse = (id: string, name: string, input: Record<string, unknown> = {}) => ({
  type: "assistant",
  message: { id: `m-${id}`, model: "claude-opus-5-5", role: "assistant", content: [{ type: "tool_use", id, name, input }] },
});
const toolResult = (id: string) => ({
  type: "user",
  uuid: `r-${id}`,
  message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: "ok" }] },
});

describe("sessions waiting on a permission or an answer", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  const only = async (): Promise<SessionRow> => {
    const res = await request(ctx.app).get("/v1/sessions");
    expect(res.status).toBe(200);
    const { sessions } = sessionsListSchema.parse(res.body);
    expect(sessions).toHaveLength(1);
    return sessions[0]!;
  };
  // `session` BR-64: the only session whole, its trail included.
  const whole = async (): Promise<Session> => {
    const { id } = await only();
    return sessionSchema.parse((await request(ctx.app).get(`/v1/sessions/${id}`)).body);
  };

  // A session of the export whose running process waits, since EPOCH, on what `status` says, with its transcript.
  const exported = (
    {
      phase = "working",
      ...status
    }: Parameters<typeof buildRunningStatusFile>[0] & { phase?: ExportRun["phase"] } = {},
    lines: unknown[] = [prompt("Fix the build"), toolUse("t1", "Bash", { command: "npm test" })],
    file = buildSessionFile({ current: buildRun({ phase }) }),
  ) => {
    ctx.seed.session(file);
    ctx.seed.running(
      buildRunningStatusFile({ sessionId: file.sessionId, cwd: file.root, status: "waiting", waitingFor: "permission prompt", ...status }),
    );
    ctx.seed.transcript(file.rootKey, file.sessionId, lines);
    return file;
  };

  describe("GET /v1/sessions", () => {
    it("keeps the run's phase while the permission wait is under 15 s", async () => {
      // Arrange
      exported();
      ctx.clock.set(at(14_999));

      // Act
      const session = await only();

      // Assert
      expect(session).toMatchObject({ state: "working", permissionTool: null });
    });

    it("gives a session waiting on a permission for 15 s « awaiting-permission », with the command to allow", async () => {
      // Arrange
      exported();
      ctx.clock.set(at(15_000));

      // Act
      const session = await only();

      // Assert
      expect(session).toMatchObject({ state: "awaiting-permission", permissionTool: "npm test" });
    });

    it.each([["awaiting-answer"], ["awaiting-commit"], ["stopped"], ["turn-ended"], ["job-done"]] as const)(
      "overrides the export's phase %s",
      async (phase) => {
        // Arrange
        exported({ phase });
        ctx.clock.set(at(60_000));

        // Act
        const session = await only();

        // Assert
        expect(session.state).toBe("awaiting-permission");
      },
    );

    it.each([
      ["permission prompt", "awaiting-permission"],
      ["sandbox request", "awaiting-permission"],
      ["worker request", "turn-ended"],
      ["goal proposal", "turn-ended"],
      ["input needed", "turn-ended"],
      [null, "turn-ended"],
    ] as const)("gives a wait on %s the state %s", async (waitingFor, state) => {
      // Arrange
      exported({ phase: "turn-ended", waitingFor });
      ctx.clock.set(at(60_000));

      // Act
      const session = await only();

      // Assert
      expect(session.state).toBe(state);
    });

    // `session` BR-17: the export misses a question asked through Claude Code's dialog; the status file does not.
    it.each([
      ["input needed", "awaiting-answer"],
      ["permission prompt", "working"],
      ["sandbox request", "working"],
      ["worker request", "working"],
      ["goal proposal", "working"],
      [null, "working"],
    ] as const)("gives a working run whose process waits on %s the state %s at once", async (waitingFor, state) => {
      // Arrange
      exported({ phase: "working", waitingFor });
      ctx.clock.set(at(0));

      // Act
      const session = await only();

      // Assert
      expect(session).toMatchObject({ state, permissionTool: null });
    });

    it("gives no text to a question the export missed, not even an earlier one it kept", async () => {
      // Arrange
      exported({ waitingFor: "input needed" }, undefined, buildSessionFile({ current: buildRun({ phase: "working", question: "A or B?" }) }));

      // Act
      const session = await only();

      // Assert
      expect(session).toMatchObject({ state: "awaiting-answer", question: null });
    });

    it("gives a run kept working by its subagents « awaiting-answer » while the process waits on an answer", async () => {
      // Arrange
      const main = buildRun({ phase: "turn-ended", since: at(0) });
      const file = buildSessionFile({ current: main, runs: [main, buildRun({ agentId: "a-1", phase: "working", since: at(1) })] });
      exported({ waitingFor: "input needed" }, undefined, file);

      // Act
      const session = await only();

      // Assert
      expect(session.state).toBe("awaiting-answer");
    });

    it.each([["awaiting-commit"], ["stopped"], ["turn-ended"], ["job-done"]] as const)(
      "keeps the export's phase %s while the process waits on an answer",
      async (phase) => {
        // Arrange
        exported({ phase, waitingFor: "input needed" });
        ctx.clock.set(at(60_000));

        // Act
        const session = await only();

        // Assert
        expect(session.state).toBe(phase);
      },
    );

    it("keeps a working run « working » while the process is busy", async () => {
      // Arrange
      exported({ phase: "working", status: "busy", waitingFor: "input needed" });
      ctx.clock.set(at(60_000));

      // Act
      const session = await only();

      // Assert
      expect(session.state).toBe("working");
    });

    // `session` BR-23: a stop hook that timed out leaves the export « working »; the status file says the turn ended.
    it("gives a working run « turn-ended » once its process went idle after the run's last update", async () => {
      // Arrange
      exported({ status: "idle", waitingFor: null, statusUpdatedAt: EPOCH + 13_000 }, undefined, buildSessionFile({ current: buildRun({ phase: "working", updatedAt: at(0) }) }));
      ctx.clock.set(at(60_000));

      // Act
      const session = await only();

      // Assert
      expect(session.state).toBe("turn-ended");
    });

    it("ends the trail of a run whose turn the export missed when its process went idle", async () => {
      // Arrange
      const trail = [{ at: at(0), skill: "fastlane", step: null, substep: "code", phase: "working" as const }];
      exported({ status: "idle", waitingFor: null, statusUpdatedAt: EPOCH + 13_000 }, undefined, buildSessionFile({ current: buildRun({ phase: "working", updatedAt: at(0), trail }) }));
      ctx.clock.set(at(60_000));

      // Act
      const session = await whole();

      // Assert
      expect(session.trail).toEqual([...trail, { at: at(13_000), skill: "fastlane", step: null, substep: "code", phase: "turn-ended" }]);
    });

    it.each([
      ["before", -1_000],
      ["at", 0],
    ] as const)("keeps a working run « working » when its process went idle %s the run's last update", async (_when, offset) => {
      // Arrange
      exported({ status: "idle", waitingFor: null, statusUpdatedAt: EPOCH + 10_000 + offset }, undefined, buildSessionFile({ current: buildRun({ phase: "working", updatedAt: at(10_000) }) }));
      ctx.clock.set(at(60_000));

      // Act
      const session = await only();

      // Assert
      expect(session.state).toBe("working");
    });

    it("dates an idle process whose status file gives no status date by its last update", async () => {
      // Arrange
      exported({ status: "idle", waitingFor: null, statusUpdatedAt: null, updatedAt: EPOCH + 13_000 }, undefined, buildSessionFile({ current: buildRun({ phase: "working", updatedAt: at(0) }) }));
      ctx.clock.set(at(60_000));

      // Act
      const session = await only();

      // Assert
      expect(session.state).toBe("turn-ended");
    });

    it("keeps a run whose turn the export missed « working » while its subagents work", async () => {
      // Arrange
      const main = buildRun({ phase: "working", since: at(0), updatedAt: at(0) });
      const file = buildSessionFile({ current: main, runs: [main, buildRun({ agentId: "a-1", phase: "working", since: at(1) })] });
      exported({ status: "idle", waitingFor: null, statusUpdatedAt: EPOCH + 13_000 }, undefined, file);
      ctx.clock.set(at(60_000));

      // Act
      const session = await only();

      // Assert
      expect(session.state).toBe("working");
    });

    // `session` BR-23: a process that died without its end hook leaves no live status file and its export file still.
    it("gives a working run « turn-ended », its subagents too, once no live process names it and its export is still for 10 minutes", async () => {
      // Arrange
      const trail = [{ at: at(0), skill: null, step: null, substep: null, phase: "working" as const }];
      const main = buildRun({ phase: "working", since: at(0), updatedAt: at(0), trail });
      ctx.seed.session(buildSessionFile({ writtenAt: at(5_000), current: main, runs: [main, buildRun({ agentId: "a-1", phase: "working", since: at(1) })] }));
      ctx.clock.set(at(5_000 + DEAD_RUN_MS));

      // Act
      const session = await whole();

      // Assert
      expect(session.state).toBe("turn-ended");
      expect(session.trail.at(-1)).toMatchObject({ at: at(5_000), phase: "turn-ended" });
    });

    it("gives an ended run « turn-ended » though a background subagent of it still read working, once no live process names it", async () => {
      // Arrange
      const main = buildRun({ phase: "turn-ended", since: at(0), updatedAt: at(0) });
      ctx.seed.session(buildSessionFile({ writtenAt: at(0), current: main, runs: [main, buildRun({ agentId: "a-1", phase: "working", since: at(1) })] }));
      ctx.clock.set(at(DEAD_RUN_MS));

      // Act
      const session = await only();

      // Assert
      expect(session.state).toBe("turn-ended");
    });

    it.each([
      ["no live process, its export written under 10 minutes ago", null, DEAD_RUN_MS - 1],
      ["a live process outside the background, its export still for an hour", "cli", 60 * 60_000],
      ["a live background process, its export still for an hour", "bg", 60 * 60_000],
    ] as const)("keeps a working run « working » with %s", async (_name, live, still) => {
      // Arrange
      const file = buildSessionFile({ writtenAt: at(0), current: buildRun({ phase: "working", updatedAt: at(0) }) });
      if (live !== null) exported({ status: "busy", waitingFor: null, ...(live === "bg" ? { kind: "bg", jobId: "bg-1" } : {}) }, undefined, file);
      else ctx.seed.session(file);
      ctx.clock.set(at(still));

      // Act
      const session = await only();

      // Assert
      expect(session.state).toBe("working");
    });

    it("keeps a closed session « working » whatever its process says", async () => {
      // Arrange
      exported({ status: "idle", waitingFor: null, statusUpdatedAt: EPOCH + 13_000 }, undefined, buildSessionFile({ status: "ended", current: buildRun({ phase: "working", updatedAt: at(0) }) }));
      ctx.clock.set(at(60_000));

      // Act
      const session = await only();

      // Assert
      expect(session.state).toBe("working");
    });

    it("keeps a closed session's phase whatever its process waits on", async () => {
      // Arrange
      exported({ waitingFor: "input needed" }, undefined, buildSessionFile({ status: "ended", current: buildRun({ phase: "working" }) }));
      ctx.clock.set(at(60_000));

      // Act
      const session = await only();

      // Assert
      expect(session.state).toBe("working");
    });

    it("dates a wait whose status file gives no wait date by its last update", async () => {
      // Arrange
      exported({ statusUpdatedAt: null, updatedAt: EPOCH + 50_000 });
      ctx.clock.set(at(60_000));

      // Act
      const session = await only();

      // Assert
      expect(session.state).toBe("working");
    });

    it("dates a wait whose status file gives no date but its start by that start", async () => {
      // Arrange
      exported({ statusUpdatedAt: null, updatedAt: null });
      ctx.clock.set(at(60_000));

      // Act
      const session = await only();

      // Assert
      expect(session.state).toBe("awaiting-permission");
    });

    it.each([["busy"], ["idle"]] as const)("keeps the run's phase while the process is %s", async (status) => {
      // Arrange
      exported({ phase: "turn-ended", status });
      ctx.clock.set(at(60_000));

      // Act
      const session = await only();

      // Assert
      expect(session).toMatchObject({ state: "turn-ended", permissionTool: null });
    });

    it("keeps the run's phase when the waiting process is gone", async () => {
      // Arrange
      exported({ pid: DEAD_PID });
      ctx.clock.set(at(60_000));

      // Act
      const session = await only();

      // Assert
      expect(session.state).toBe("working");
    });

    it("keeps the phase of a closed session", async () => {
      // Arrange
      exported({}, undefined, buildSessionFile({ status: "ended", current: buildRun({ phase: "stopped" }) }));
      ctx.clock.set(at(60_000));

      // Act
      const session = await only();

      // Assert
      expect(session).toMatchObject({ state: "stopped", isClosed: true, permissionTool: null });
    });

    it("takes the latest status file of a session that has two", async () => {
      // Arrange
      const file = exported({ updatedAt: EPOCH });
      const resumed = buildRunningStatusFile({ sessionId: file.sessionId, cwd: file.root, status: "busy", updatedAt: EPOCH + 1 });
      ctx.seed.rawStatus(`resumed-${file.sessionId}.json`, JSON.stringify(resumed));
      ctx.clock.set(at(60_000));

      // Act
      const session = await only();

      // Assert
      expect(session.state).toBe("working");
    });

    it("finds the transcript in another folder when the export's folder has none", async () => {
      // Arrange
      const file = buildSessionFile({ current: buildRun() });
      ctx.seed.session(file);
      ctx.seed.running(buildRunningStatusFile({ sessionId: file.sessionId, cwd: file.root, status: "waiting", waitingFor: "permission prompt" }));
      ctx.seed.transcript("elsewhere", file.sessionId, [toolUse("t1", "Bash", { command: "git status" })]);
      ctx.clock.set(at(60_000));

      // Act
      const session = await only();

      // Assert
      expect(session.permissionTool).toBe("git status");
    });

    it("gives a session outside selo waiting on a permission for 15 s « awaiting-permission », with its tool", async () => {
      // Arrange
      const cwd = ctx.code.folder("scratch");
      const status = buildRunningStatusFile({ cwd, status: "waiting", waitingFor: "sandbox request" });
      ctx.seed.running(status);
      ctx.seed.transcript(transcriptFolderOf(cwd), status.sessionId, [prompt("Clean up"), toolUse("t1", "Write", { file_path: "a.ts" })]);
      ctx.clock.set(at(15_000));

      // Act
      const session = await only();

      // Assert
      expect(session).toMatchObject({ isOutsideSelo: true, state: "awaiting-permission", permissionTool: "Write" });
    });

    it.each([
      ["a shell command", [toolUse("t1", "Bash", { command: "rm -rf dist" })], "rm -rf dist"],
      ["a terminal command", [toolUse("t1", "mcp__terminal__run_in_terminal", { command: "npm run dev" })], "npm run dev"],
      ["another tool", [toolUse("t1", "Edit", { file_path: "a.ts" })], "Edit"],
      ["the last open call", [toolUse("t1", "Bash", { command: "ls" }), toolResult("t1"), toolUse("t2", "WebFetch", { url: "x" })], "WebFetch"],
      ["no open call", [toolUse("t1", "Bash", { command: "ls" }), toolResult("t1")], null],
      ["an open subagent", [toolUse("t1", "Bash", { command: "ls" }), toolResult("t1"), toolUse("t2", "Agent", { prompt: "Go" })], null],
      ["an open task", [toolUse("t2", "Task", { prompt: "Go" })], null],
      ["no transcript line", [], null],
      ["an empty shell command", [toolUse("t1", "Bash", { command: " " })], "Bash"],
      [
        "a subagent's call in the main transcript",
        [toolUse("t1", "Edit", { file_path: "a.ts" }), { ...toolUse("t2", "Bash", { command: "ls" }), isSidechain: true }],
        "Edit",
      ],
    ] as const)("names the tool to allow for %s", async (_case, lines, tool) => {
      // Arrange
      exported({}, [prompt("Fix the build"), ...lines]);
      ctx.clock.set(at(60_000));

      // Act
      const session = await only();

      // Assert
      expect(session).toMatchObject({ state: "awaiting-permission", permissionTool: tool });
    });

    it("gives no tool to a session that waits on nothing", async () => {
      // Arrange
      ctx.seed.session(buildSessionFile({ current: buildRun({ phase: "awaiting-answer", question: "A or B?" }) }));

      // Act
      const session = await only();

      // Assert
      expect(session).toMatchObject({ state: "awaiting-answer", permissionTool: null });
    });
  });
});
