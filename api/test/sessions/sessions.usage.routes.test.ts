import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sessionSchema, sessionsListSchema, type Session } from "../../src/features/sessions/sessions.schema.js";
import {
  buildRun,
  buildRunningStatusFile,
  buildRunUsage,
  buildSessionFile,
  buildTokens,
  buildUsage,
  transcriptFolderOf,
} from "../factories.js";
import { createTestContext } from "../setup.js";

// Usage since the plugin's 2.2.0 (`session` BR-18, BR-19, BR-20): read from the export, never counted.

const SONNET = "claude-sonnet-5-5";
const HAIKU = "claude-haiku-5-5";

describe("sessions usage", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  const only = async (): Promise<Session> => {
    const res = await request(ctx.app).get("/v1/sessions");
    expect(res.status).toBe(200);
    const { sessions } = sessionsListSchema.parse(res.body);
    expect(sessions).toHaveLength(1);
    // `session` BR-64: whole, as its detail reads it.
    return sessionSchema.parse((await request(ctx.app).get(`/v1/sessions/${sessions[0]!.id}`)).body);
  };

  describe("GET /v1/sessions", () => {
    it("returns the session's totals and its current run's usage as the export gives them", async () => {
      // Arrange
      const usage = buildUsage({ calls: 80, tokens: buildTokens({ input: 5 }) });
      const runUsage = buildRunUsage({
        skills: [
          { name: "selo-flow:build", count: 1, how: "command" },
          { name: "write-api-tests", count: 2, how: "tool" },
          { name: "caveman", count: 1, how: "someday-new" },
        ],
        prompts: [
          { at: null, calls: 3, tokens: buildTokens() },
          { at: "2026-01-01T10:00:00.000Z", calls: 9, tokens: buildTokens() },
        ],
        settled: false,
        partial: true,
      });
      ctx.seed.session(buildSessionFile({ usage, current: buildRun({ usage: runUsage }) }));

      // Act
      const session = await only();

      // Assert
      expect(session.usage).toEqual(usage);
      expect(session.runUsage).toEqual(runUsage);
    });

    it("gives each subagent of the current run its real model and its usage", async () => {
      // Arrange
      const current = buildRun({ since: "2026-01-01T09:00:00.000Z" });
      const tokens = buildTokens({ output: 400 });
      const agentUsage = buildRunUsage({ calls: 4, tokens, byModel: [{ model: HAIKU, calls: 4, tokens }], prompts: [] });
      const runner = buildRun({ agentId: "a-1", request: "selo-flow:runner", since: "2026-01-01T09:05:00.000Z", updatedAt: "2026-01-01T09:08:00.000Z", usage: agentUsage });
      const stopped = buildRun({ agentId: "a-2", request: "selo-flow:reviewer", since: "2026-01-01T09:06:00.000Z", updatedAt: "2026-01-01T09:07:00.000Z", usage: null });
      ctx.seed.session(buildSessionFile({ current, runs: [stopped, runner, current] }));

      // Act
      const session = await only();

      // Assert
      expect(session.subagents).toEqual([
        { type: "selo-flow:reviewer", task: null, state: "working", since: "2026-01-01T09:06:00.000Z", updatedAt: "2026-01-01T09:07:00.000Z", model: null, usage: null },
        { type: "selo-flow:runner", task: null, state: "working", since: "2026-01-01T09:05:00.000Z", updatedAt: "2026-01-01T09:08:00.000Z", model: HAIKU, usage: { calls: 4, tokens, byModel: [{ model: HAIKU, calls: 4, tokens }] } },
      ]);
    });

    it("still lists a session whose file has no usage", async () => {
      // Arrange
      const file = buildSessionFile();
      expect(Object.keys(file)).not.toContain("usage");
      expect(Object.keys(file.current ?? {})).not.toContain("usage");
      ctx.seed.session(file);

      // Act
      const session = await only();

      // Assert
      expect(session).toMatchObject({ id: file.sessionId, usage: null, runUsage: null });
    });

    it("still lists a session whose usage does not read, with no usage", async () => {
      // Arrange
      const file = buildSessionFile();
      const broken = {
        ...file,
        usage: { calls: "many", tokens: null },
        current: { ...file.current, usage: { calls: 3, tokens: buildTokens(), byModel: [] } },
        runs: [{ ...file.current, usage: { calls: 3, tokens: buildTokens(), byModel: [] } }],
      };
      ctx.seed.raw("sessions", `${file.sessionId}.json`, JSON.stringify(broken));

      // Act
      const session = await only();

      // Assert
      expect(session).toMatchObject({ id: file.sessionId, usage: null, runUsage: null });
    });

    it("takes the session's model from its latest main run with usage when the export gives none, never a subagent's", async () => {
      // Arrange
      const tokens = buildTokens();
      const older = buildRun({ since: "2026-01-01T08:00:00.000Z", usage: buildRunUsage({ byModel: [{ model: HAIKU, calls: 1, tokens }] }) });
      const latest = buildRun({ since: "2026-01-01T09:00:00.000Z", usage: buildRunUsage({ byModel: [{ model: SONNET, calls: 1, tokens }] }) });
      const current = buildRun({ since: "2026-01-01T10:00:00.000Z", usage: null });
      const agent = buildRun({
        agentId: "a-1",
        since: "2026-01-01T10:01:00.000Z",
        usage: buildRunUsage({ byModel: [{ model: "claude-opus-5-5", calls: 1, tokens }] }),
      });
      ctx.seed.session(buildSessionFile({ model: null, current, runs: [agent, current, latest, older] }));

      // Act
      const session = await only();

      // Assert
      expect(session.model).toBe(SONNET);
    });

    it("keeps the export's model when it gives one", async () => {
      // Arrange
      const tokens = buildTokens();
      const current = buildRun({ usage: buildRunUsage({ byModel: [{ model: HAIKU, calls: 1, tokens }] }) });
      ctx.seed.session(buildSessionFile({ model: SONNET, current }));

      // Act
      const session = await only();

      // Assert
      expect(session.model).toBe(SONNET);
    });

    it("gives no model when neither the export nor any main run's usage names one", async () => {
      // Arrange
      const current = buildRun({ usage: buildRunUsage({ byModel: [] }) });
      const agent = buildRun({ agentId: "a-1", usage: buildRunUsage() });
      ctx.seed.session(buildSessionFile({ model: null, current, runs: [agent, current] }));

      // Act
      const session = await only();

      // Assert
      expect(session.model).toBeNull();
    });

    it("gives a session outside selo no usage and its transcript's model", async () => {
      // Arrange
      const cwd = ctx.code.folder("scratch");
      const status = buildRunningStatusFile({ cwd });
      ctx.seed.running(status);
      ctx.seed.transcript(transcriptFolderOf(cwd), status.sessionId, [
        { type: "user", uuid: "u-1", message: { role: "user", content: "Fix the build" } },
        { type: "assistant", message: { id: "m1", model: SONNET, role: "assistant", content: [{ type: "text", text: "Done." }] } },
      ]);

      // Act
      const session = await only();

      // Assert
      expect(session).toMatchObject({ isOutsideSelo: true, model: SONNET, usage: null, runUsage: null, runs: [], isRunListCut: false });
    });

    it("lists every main run of the session, oldest first, with its cleaned request and its usage and activity, never a subagent", async () => {
      // Arrange
      const tokens = buildTokens({ output: 7 });
      const runUsage = buildRunUsage({
        calls: 3,
        tokens,
        byModel: [{ model: SONNET, calls: 3, tokens }],
        tools: [{ name: "Read", count: 2 }],
        skills: [{ name: "selo-flow:build", count: 1, how: "command" }],
        prompts: [{ at: "2026-01-01T08:01:00.000Z", calls: 3, tokens }],
      });
      const first = buildRun({ since: "2026-01-01T08:00:00.000Z", request: "<ide_selection>x</ide_selection>Why one prompt?", usage: runUsage });
      const unreadable = buildRun({ since: "2026-01-01T08:30:00.000Z", request: null, usage: null });
      const current = buildRun({ since: "2026-01-01T09:00:00.000Z", request: "x".repeat(200), usage: runUsage });
      const agent = buildRun({ agentId: "a-1", request: "selo-flow:runner", since: "2026-01-01T09:01:00.000Z", usage: runUsage });
      ctx.seed.session(buildSessionFile({ current, runs: [agent, current, unreadable, first] }));

      // Act
      const session = await only();

      // Assert
      expect(session.runs).toEqual([
        { since: "2026-01-01T08:00:00.000Z", request: "Why one prompt?", isRequestCut: false, isRequestImage: false, usage: runUsage },
        { since: "2026-01-01T08:30:00.000Z", request: "", isRequestCut: false, isRequestImage: false, usage: null },
        { since: "2026-01-01T09:00:00.000Z", request: "x".repeat(200), isRequestCut: true, isRequestImage: false, usage: runUsage },
      ]);
      expect(session.isRunListCut).toBe(false);
    });

    it("says the run list is cut once the export holds its 100 runs, subagents included", async () => {
      // Arrange
      const current = buildRun({ since: "2026-01-01T09:00:00.000Z" });
      const agents = Array.from({ length: 99 }, (_, i) => buildRun({ agentId: `a-${i}`, since: "2026-01-01T09:01:00.000Z" }));
      ctx.seed.session(buildSessionFile({ current, runs: [current, ...agents] }));

      // Act
      const session = await only();

      // Assert
      expect(session.runs).toHaveLength(1);
      expect(session.isRunListCut).toBe(true);
    });

    it("does not say the run list is cut while the export holds fewer than 100 runs", async () => {
      // Arrange
      const current = buildRun({ since: "2026-01-01T09:00:00.000Z" });
      const agents = Array.from({ length: 98 }, (_, i) => buildRun({ agentId: `a-${i}`, since: "2026-01-01T09:01:00.000Z" }));
      ctx.seed.session(buildSessionFile({ current, runs: [current, ...agents] }));

      // Act
      const session = await only();

      // Assert
      expect(session.isRunListCut).toBe(false);
    });
  });

  // `session` BR-45: the context is the transcript's, its last main call's input, never the export's.
  describe("context size", () => {
    const call = (usage: Record<string, number>, extra: Record<string, unknown> = {}) => ({
      type: "assistant",
      message: { model: SONNET, role: "assistant", content: [], usage: { output_tokens: 900, ...usage } },
      ...extra,
    });

    it("gives the input, cache read and cache written of the last main call, output left out", async () => {
      // Arrange
      const transcriptPath = ctx.seed.transcript("C--code-ledger-api", "s-context", [
        '{"type":"assistant","cut line',
        call({ input_tokens: 1, cache_read_input_tokens: 10, cache_creation_input_tokens: 5 }),
        call({ input_tokens: 2, cache_read_input_tokens: 120_000, cache_creation_input_tokens: 3_000 }),
        call({ input_tokens: 9, cache_read_input_tokens: 9_000, cache_creation_input_tokens: 0 }, { isSidechain: true }),
        { type: "assistant", message: { model: "<synthetic>", role: "assistant", content: [], usage: { input_tokens: 0, output_tokens: 0 } } },
        { type: "user", message: { role: "user", content: "Go on" } },
      ]);
      ctx.seed.session(buildSessionFile({ transcriptPath }));

      // Act
      const session = await only();

      // Assert
      expect(session.contextTokens).toBe(123_002);
    });

    it("gives what a compaction kept when it follows the last main call", async () => {
      // Arrange
      const transcriptPath = ctx.seed.transcript("C--code-ledger-api", "s-compacted", [
        call({ input_tokens: 2, cache_read_input_tokens: 230_000, cache_creation_input_tokens: 1_000 }),
        { type: "system", subtype: "compact_boundary", compactMetadata: { trigger: "manual", preTokens: 231_002, postTokens: 24_771 } },
        { type: "user", message: { role: "user", content: "Summary of the conversation" } },
      ]);
      ctx.seed.session(buildSessionFile({ transcriptPath }));

      // Act
      const session = await only();

      // Assert
      expect(session.contextTokens).toBe(24_771);
    });

    // Claude Code writes request snapshots of hundreds of KB between two calls: the last call sits far from the end.
    const bulk = (kb: number) => [
      { type: "api-request-shape", shape: { system: "é".repeat((kb * 1024) / 4) } },
      { type: "attachment", attachment: { type: "prompt_snapshot", text: "x".repeat((kb * 1024) / 2) } },
    ];

    it("gives the last main call's context when megabytes of request lines follow it", async () => {
      // Arrange
      const transcriptPath = ctx.seed.transcript("C--code-ledger-api", "s-far-call", [
        call({ input_tokens: 1, cache_read_input_tokens: 10, cache_creation_input_tokens: 5 }),
        call({ input_tokens: 2, cache_read_input_tokens: 120_000, cache_creation_input_tokens: 3_000 }),
        ...bulk(400),
        ...bulk(400),
        { type: "user", message: { role: "user", content: "Go on" } },
      ]);
      ctx.seed.session(buildSessionFile({ transcriptPath }));

      // Act
      const session = await only();

      // Assert
      expect(session.contextTokens).toBe(123_002);
    });

    it("gives the last main call's context behind one line longer than a read", async () => {
      // Arrange
      const transcriptPath = ctx.seed.transcript("C--code-ledger-api", "s-long-line", [
        call({ input_tokens: 3, cache_read_input_tokens: 60_000, cache_creation_input_tokens: 0 }),
        { type: "attachment", attachment: { type: "prompt_snapshot", text: "x".repeat(600 * 1024) } },
      ]);
      ctx.seed.session(buildSessionFile({ transcriptPath }));

      // Act
      const session = await only();

      // Assert
      expect(session.contextTokens).toBe(60_003);
    });

    it("gives no context when the transcript holds no main call yet", async () => {
      // Arrange
      const transcriptPath = ctx.seed.transcript("C--code-ledger-api", "s-no-call", [{ type: "user", message: { role: "user", content: "Go" } }]);
      ctx.seed.session(buildSessionFile({ transcriptPath }));

      // Act
      const session = await only();

      // Assert
      expect(session.contextTokens).toBeNull();
    });

    it("gives the context of a session outside selo from its transcript", async () => {
      // Arrange
      const cwd = ctx.code.folder("scratch");
      const status = buildRunningStatusFile({ cwd });
      ctx.seed.running(status);
      ctx.seed.transcript(transcriptFolderOf(cwd), status.sessionId, [
        { type: "user", uuid: "u1", message: { role: "user", content: "Fix the build" } },
        call({ input_tokens: 4, cache_read_input_tokens: 50_000, cache_creation_input_tokens: 1_000 }),
        ...bulk(400),
      ]);

      // Act
      const session = await only();

      // Assert
      expect(session.contextTokens).toBe(51_004);
    });
  });

  // `session` BR-52: the threshold of the session's model in Claude Code's user settings, the export naming it exactly.
  describe("auto-compact threshold", () => {
    const OPUS = "claude-opus-5-5";

    it("gives the threshold of the session's model, named exactly", async () => {
      // Arrange
      ctx.settings.write(JSON.stringify({ modelSettings: { [OPUS]: { autoCompactWindow: 400_000 }, [SONNET]: { autoCompactWindow: 150_000 } } }));
      ctx.seed.session(buildSessionFile({ model: OPUS }));

      // Act
      const session = await only();

      // Assert
      expect(session.autoCompactWindow).toBe(400_000);
    });

    it.each([
      ["no settings file", null],
      ["a file that does not read", "{ not json"],
      ["no entry for the model", JSON.stringify({ modelSettings: { [SONNET]: { autoCompactWindow: 150_000 } } })],
      ["a value of zero", JSON.stringify({ modelSettings: { [OPUS]: { autoCompactWindow: 0 } } })],
      ["a negative value", JSON.stringify({ modelSettings: { [OPUS]: { autoCompactWindow: -1 } } })],
      ["a value that is not a number", JSON.stringify({ modelSettings: { [OPUS]: { autoCompactWindow: "400000" } } })],
      ["modelSettings that is not an object", JSON.stringify({ modelSettings: 3 })],
    ])("gives none, and still lists the session, with %s", async (_case, content) => {
      // Arrange
      if (content !== null) ctx.settings.write(content);
      ctx.seed.session(buildSessionFile({ model: OPUS }));

      // Act
      const session = await only();

      // Assert
      expect(session.autoCompactWindow).toBeNull();
    });
  });
});
