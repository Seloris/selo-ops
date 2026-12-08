import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ExportRun, SessionFile } from "../../src/features/sessions/sessions.export.js";
import {
  createSessionArchiveRepository,
  createSessionLinkRepository,
  createSessionParentRepository,
  createSessionStopRepository,
} from "../../src/features/sessions/sessions.repository.js";
import { sessionSchema, sessionsListSchema, type Session } from "../../src/features/sessions/sessions.schema.js";
import { buildPendingFile, buildRun, buildRunUsage, buildRunningStatusFile, buildSessionFile, buildTokens } from "../factories.js";
import { createTestContext } from "../setup.js";

// The session state machine as one table: each starting phase of the export's run × each event the export, Claude Code's
// status files, Selo Ops' stops, the hooks' waits, the replies, the landings and the archive can bring, and what the API
// serves then: the state, whether the session is closed, why it takes no reply, and the question shown (`question`, and
// the « Question ouverte » blocker when a cell says so). Every cell comes from the `session` domain sheet and the
// sessions-live page spec; the BR named on each row is the rule it checks.

const EPOCH = Date.parse("2026-01-01T00:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();
// One minute after the run's start: past a permission dialog's 15 s (BR-16), short of a dead run's 10 min (BR-23).
const NOW = EPOCH + 60_000;
const MINUTE = 60_000;
const JOB_ID = "8a34d51d";
const TEXT_QUESTION = "Which database?";
const WAIT_QUESTION = "Which colour?";

type Phase = ExportRun["phase"];
const PHASES = ["working", "awaiting-answer", "awaiting-commit", "turn-ended", "job-done", "stopped"] as const satisfies readonly Phase[];
type Start = (typeof PHASES)[number];

interface Expected {
  state: Session["state"];
  replyBlock: Session["replyBlock"];
  question: string | null;
  isClosed?: boolean;
  // The « Question ouverte » blocker served (BR-06), checked only when given.
  hasQuestionBlocker?: boolean;
}

// What each phase serves with no event: an open CLI session of the export whose process ended between turns.
const BASE: Record<Start, Expected> = {
  working: { state: "working", replyBlock: "working", question: null },
  "awaiting-answer": { state: "awaiting-answer", replyBlock: null, question: TEXT_QUESTION },
  "awaiting-commit": { state: "awaiting-commit", replyBlock: null, question: null },
  "turn-ended": { state: "turn-ended", replyBlock: null, question: null },
  "job-done": { state: "job-done", replyBlock: null, question: null },
  stopped: { state: "stopped", replyBlock: null, question: null },
};

// The same expectation for every phase, or each phase's baseline changed by `change`.
const all = (expected: Expected): Record<Start, Expected> => Object.fromEntries(PHASES.map((p) => [p, expected])) as Record<Start, Expected>;
const base = (change: (b: Expected, phase: Start) => Partial<Expected> = () => ({})): Record<Start, Expected> =>
  Object.fromEntries(PHASES.map((p) => [p, { ...BASE[p], ...change(BASE[p], p) }])) as Record<Start, Expected>;
const isCalm = (p: Start) => p === "turn-ended" || p === "job-done";

describe("the session state machine", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext({ replyStopPoll: { intervalMs: 1, attempts: 3 } });
  });

  beforeEach(async () => {
    await ctx.reset();
    ctx.clock.set(new Date(NOW).toISOString());
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
  });

  // A seeded session, and what the arrangements act on.
  interface Seeded {
    file: SessionFile;
    run: ExportRun;
    // The export's file written again with these changes, its run kept.
    rewrite: (change: Partial<SessionFile>, run?: Partial<ExportRun>) => void;
    status: (overrides: Parameters<typeof buildRunningStatusFile>[0]) => void;
    stop: (overrides: { runId?: string; isBeforeReply?: boolean; reason?: string | null }) => Promise<void>;
    reply: () => Promise<number>;
  }

  const seed = async (phase: Start): Promise<Seeded> => {
    const run = buildRun({
      phase,
      question: phase === "awaiting-answer" ? TEXT_QUESTION : null,
      pendingCommit: phase === "awaiting-commit" ? { subject: "fix(home): keep the filter", body: "" } : null,
    });
    let file = buildSessionFile({ current: run });
    ctx.seed.session(file);
    await createSessionLinkRepository(ctx.db).saveMany([{ sessionId: file.sessionId, origin: "cli", jobId: JOB_ID, bridgeSessionId: null, desktopSessionId: null }]);
    const seeded: Seeded = {
      file,
      run,
      rewrite: (change, runChange = {}) => {
        const current = { ...run, ...runChange };
        file = { ...file, ...change, current, runs: [current, ...(change.runs ?? file.runs.filter((r) => r.id !== run.id))] };
        seeded.file = file;
        ctx.seed.session(file);
      },
      status: (overrides) => ctx.seed.running(buildRunningStatusFile({ sessionId: file.sessionId, cwd: file.root, kind: "bg", jobId: JOB_ID, ...overrides })),
      stop: ({ runId = run.id, isBeforeReply = false, reason = null }) =>
        createSessionStopRepository(ctx.db).save({ sessionId: file.sessionId, runId, stoppedAt: new Date(NOW), isBeforeReply, reason }),
      reply: async () => (await request(ctx.app).post(`/v1/sessions/${file.sessionId}/reply`).send({ prompt: "Continue", runId: run.id })).status,
    };
    return seeded;
  };

  const read = async (id: string): Promise<Session> => {
    const res = await request(ctx.app).get(`/v1/sessions/${id}`);
    expect(res.status).toBe(200);
    return sessionSchema.parse(res.body);
  };

  // The question shown: the `question` field, else the first question of a wait served.
  const shownQuestion = (s: Session) => s.question ?? s.waits.find((w) => w.kind === "question")?.questions?.[0]?.question ?? null;

  interface Event {
    name: string;
    rule: string;
    arrange?: (s: Seeded, phase: Start) => Promise<unknown> | unknown;
    expected: Partial<Record<Start, Expected>>;
  }

  const EVENTS: Event[] = [
    { name: "nothing more", rule: "BR-02", expected: base() },
    {
      name: "a question's wait its hook holds",
      rule: "BR-31",
      arrange: (s) => ctx.seed.pending(buildPendingFile({ sessionId: s.file.sessionId })),
      expected: all({ state: "awaiting-answer", replyBlock: "waiting", question: WAIT_QUESTION }),
    },
    {
      name: "a permission's wait its hook holds",
      rule: "BR-31",
      arrange: (s) => ctx.seed.pending(buildPendingFile({ sessionId: s.file.sessionId, kind: "permission", questions: null, toolName: "Bash", summary: "npm test" })),
      expected: all({ state: "awaiting-permission", replyBlock: "waiting", question: null }),
    },
    {
      name: "a question's wait Selo Ops answered, its hook not swept yet",
      rule: "BR-30, BR-33",
      arrange: (s) => {
        const wait = buildPendingFile({ sessionId: s.file.sessionId });
        ctx.seed.pending(wait);
        ctx.seed.answer(wait.stamp, JSON.stringify({ stamp: wait.stamp, answers: { [WAIT_QUESTION]: "Blue" } }));
      },
      expected: base(),
    },
    {
      name: "a read-only question's wait, no dialog of Claude Code",
      rule: "BR-31",
      arrange: (s) => ctx.seed.pending(buildPendingFile({ sessionId: s.file.sessionId, waiting: false, waitUntil: null })),
      expected: base(),
    },
    {
      name: "a question's wait the session went past by a typed prompt",
      rule: "BR-30",
      arrange: (s) => {
        ctx.seed.pending(buildPendingFile({ sessionId: s.file.sessionId }));
        s.rewrite({}, { usage: buildRunUsage({ prompts: [{ at: iso(EPOCH + 30_000), calls: 1, tokens: buildTokens() }] }) });
      },
      expected: base(),
    },
    {
      name: "its background process busy",
      rule: "BR-34",
      arrange: (s) => s.status({ status: "busy" }),
      expected: base(),
    },
    {
      name: "Claude Code's question dialog",
      rule: "BR-17",
      arrange: (s) => s.status({ status: "waiting", waitingFor: "input needed" }),
      expected: base((b, p) =>
        p === "working" ? { state: "awaiting-answer", replyBlock: "waiting", question: null } : p === "awaiting-answer" ? { replyBlock: "waiting" } : {},
      ),
    },
    {
      name: "a permission dialog for 15 s",
      rule: "BR-16",
      arrange: (s) => s.status({ status: "waiting", waitingFor: "permission prompt", statusUpdatedAt: NOW - 15_000 }),
      expected: all({ state: "awaiting-permission", replyBlock: "waiting", question: null }),
    },
    {
      name: "a permission dialog for 14 s",
      rule: "BR-16",
      arrange: (s) => s.status({ status: "waiting", waitingFor: "permission prompt", statusUpdatedAt: NOW - 14_000 }),
      expected: base(),
    },
    {
      name: "a terminal's process holding it",
      rule: "BR-28",
      arrange: (s) => s.status({ kind: "interactive", jobId: null, status: "busy" }),
      expected: base((b, p) => (p === "working" ? {} : { replyBlock: "held" })),
    },
    {
      name: "its process idle since after the run's last update",
      rule: "BR-23",
      arrange: (s) => s.status({ status: "idle", statusUpdatedAt: NOW - 1_000 }),
      expected: base((b, p) => (p === "working" ? { state: "turn-ended", replyBlock: null } : {})),
    },
    {
      name: "its process idle since before the run's last update",
      rule: "BR-23",
      arrange: (s) => {
        s.rewrite({}, { updatedAt: iso(NOW - 1_000) });
        s.status({ status: "idle", statusUpdatedAt: NOW - 2_000 });
      },
      expected: base(),
    },
    {
      name: "no live process and no write for 10 minutes",
      rule: "BR-23",
      arrange: () => ctx.clock.set(new Date(EPOCH + 10 * MINUTE).toISOString()),
      expected: base((b, p) => (p === "working" ? { state: "turn-ended", replyBlock: null } : {})),
    },
    {
      name: "a stop the person made on its run",
      rule: "BR-26",
      arrange: (s) => s.stop({}),
      expected: all({ state: "stopped", replyBlock: null, question: null }),
    },
    {
      name: "a stop its landing made on its run",
      rule: "BR-26",
      arrange: (s) => s.stop({ reason: "landing" }),
      expected: base(),
    },
    {
      name: "a reply's own stop, its resume not gone yet",
      rule: "BR-26, BR-29",
      arrange: (s) => s.stop({ isBeforeReply: true }),
      expected: all({ state: "stopped", replyBlock: null, question: null }),
    },
    {
      name: "a stop the person made on an earlier run",
      rule: "BR-26",
      arrange: (s) => s.stop({ runId: "run-earlier" }),
      expected: base(),
    },
    {
      name: "a reply sent to its run 1 minute ago, its prompt not shown",
      rule: "BR-28",
      arrange: async (s) => {
        await s.reply();
        ctx.clock.set(new Date(NOW + MINUTE).toISOString());
      },
      expected: base((b, p) => (p === "working" ? {} : { state: "working", replyBlock: "replied", question: null })),
    },
    {
      name: "a reply sent to its run 1 minute ago, its process ended with its close ok, the resume not shown yet",
      rule: "BR-70",
      arrange: async (s) => {
        s.rewrite({ status: "ended", close: { ok: true, blockers: [] }, root: ctx.code.folder("ledger-api") });
        await s.reply();
        ctx.clock.set(new Date(NOW + MINUTE).toISOString());
      },
      // A run « En cours » takes no reply: it stays closed.
      expected: base((b, p) => (p === "working" ? { isClosed: true } : { state: "working", replyBlock: "replied", question: null, hasQuestionBlocker: false })),
    },
    {
      name: "a reply sent to its run 2 minutes ago, its process ended with its close ok, the resume never shown",
      rule: "BR-70",
      arrange: async (s) => {
        s.rewrite({ status: "ended", close: { ok: true, blockers: [] }, root: ctx.code.folder("ledger-api") });
        await s.reply();
        ctx.clock.set(new Date(NOW + 2 * MINUTE).toISOString());
      },
      expected: base(() => ({ isClosed: true })),
    },
    {
      name: "a reply that started a copy 1 minute ago, its process ended with its close ok",
      rule: "BR-29, BR-70",
      arrange: async (s) => {
        s.rewrite({ status: "ended", close: { ok: true, blockers: [] }, root: ctx.code.folder("ledger-api") });
        ctx.answerResume(() => Promise.resolve({ id: "copy0001", sessionId: "9e8d7c6b-1a2b-4c3d-8e9f-0a1b2c3d4e5f" }));
        await s.reply();
        ctx.clock.set(new Date(NOW + MINUTE).toISOString());
      },
      expected: base((b, p) => ({ isClosed: true, ...(p === "working" ? {} : { replyBlock: "replied" }) })),
    },
    {
      name: "a reply sent to its run 2 minutes ago, its prompt not shown",
      rule: "BR-28",
      arrange: async (s) => {
        await s.reply();
        ctx.clock.set(new Date(NOW + 2 * MINUTE).toISOString());
      },
      expected: base(),
    },
    {
      name: "a reply sent to its run, its prompt shown",
      rule: "BR-28",
      arrange: async (s) => {
        await s.reply();
        ctx.clock.set(new Date(NOW + 1_000).toISOString());
        s.rewrite({}, { usage: buildRunUsage({ prompts: [{ at: iso(NOW + 1_000), calls: 1, tokens: buildTokens() }] }) });
      },
      expected: base(),
    },
    {
      name: "a reply that started a copy, 10 minutes ago",
      rule: "BR-28, BR-29",
      arrange: async (s) => {
        ctx.answerResume(() => Promise.resolve({ id: "copy0001", sessionId: "9e8d7c6b-1a2b-4c3d-8e9f-0a1b2c3d4e5f" }));
        await s.reply();
        ctx.clock.set(new Date(NOW + 10 * MINUTE).toISOString());
        s.rewrite({ writtenAt: iso(NOW + 10 * MINUTE) });
      },
      expected: base((b, p) => (p === "working" ? {} : { replyBlock: "replied" })),
    },
    {
      name: "an archive of its run",
      rule: "BR-09",
      arrange: (s) => createSessionArchiveRepository(ctx.db).save({ sessionId: s.file.sessionId, runId: s.run.id, archivedAt: new Date(NOW), archivedWith: null }),
      expected: base(() => ({ replyBlock: "archived" })),
    },
    {
      name: "an archive of an earlier run",
      rule: "BR-09",
      arrange: (s) => createSessionArchiveRepository(ctx.db).save({ sessionId: s.file.sessionId, runId: "run-earlier", archivedAt: new Date(NOW), archivedWith: null }),
      expected: base(),
    },
    {
      name: "ended in Claude Code with its close ok, its folder gone",
      rule: "BR-03, BR-28",
      arrange: (s) => s.rewrite({ status: "ended", close: { ok: true, blockers: [] } }),
      expected: base((b, p) => ({ isClosed: true, replyBlock: p === "working" ? "working" : "gone" })),
    },
    {
      name: "ended in Claude Code with its close ok, its folder there",
      rule: "BR-03, BR-28",
      arrange: (s) => s.rewrite({ status: "ended", close: { ok: true, blockers: [] }, root: ctx.code.folder("ledger-api") }),
      expected: base(() => ({ isClosed: true })),
    },
    {
      name: "ended with its close refused, its CLI job recorded, active now, its folder there",
      rule: "BR-03, BR-28",
      arrange: (s) => s.rewrite({ status: "ended", close: { ok: false, blockers: ["not-done"] }, root: ctx.code.folder("ledger-api") }),
      expected: base(),
    },
    {
      name: "ended with its close refused, its CLI job recorded, no write for 10 minutes, its folder there",
      rule: "BR-03, BR-23",
      arrange: (s) => {
        s.rewrite({ status: "ended", close: { ok: false, blockers: ["not-done"] }, root: ctx.code.folder("ledger-api") });
        ctx.clock.set(new Date(EPOCH + 10 * MINUTE).toISOString());
      },
      expected: base((b, p) => (p === "working" ? { state: "turn-ended", replyBlock: null } : {})),
    },
    {
      name: "no live process and no write for 8 days",
      rule: "BR-03",
      arrange: () => ctx.clock.set(new Date(EPOCH + 8 * 24 * 60 * MINUTE).toISOString()),
      expected: base((b, p) => (p === "working" ? { state: "turn-ended", replyBlock: null } : {})),
    },
    {
      name: "ended with its close refused, last active 8 days ago, ended",
      rule: "BR-03",
      arrange: (s) => {
        s.rewrite({ status: "ended", close: { ok: false, blockers: ["not-done"] } });
        ctx.clock.set(new Date(EPOCH + 8 * 24 * 60 * MINUTE).toISOString());
      },
      expected: base((b, p) => ({ isClosed: true, replyBlock: p === "working" ? "working" : "gone" })),
    },
    {
      name: "a subagent of its run still working",
      rule: "BR-02",
      arrange: (s) => s.rewrite({ runs: [buildRun({ agentId: "agent-1", phase: "working", request: "Explore" })] }),
      expected: base((b, p) => (isCalm(p) ? { state: "working", replyBlock: "working" } : {})),
    },
    {
      name: "a background subagent an earlier run launched, still running",
      rule: "BR-02",
      arrange: (s) =>
        s.rewrite({
          runs: [buildRun({ agentId: "agent-2", phase: "working", request: "Explore", since: iso(EPOCH - MINUTE) })],
          backgroundTasks: [{ id: "agent-2", type: "subagent", status: "running", description: "Explore" }],
        }),
      expected: base((b, p) => (isCalm(p) ? { state: "working", replyBlock: "working" } : {})),
    },
    {
      // Left open by the specs: BR-02 keeps an open session « En cours » for its subagents, BR-03 says the process of an
      // ended session counts as ended all the same: its subagents went with it.
      name: "a subagent still working in a session ended with its close refused",
      rule: "BR-02, BR-03",
      arrange: (s) =>
        s.rewrite({ status: "ended", close: { ok: false, blockers: ["background-work"] }, root: ctx.code.folder("ledger-api"), runs: [buildRun({ agentId: "agent-3", phase: "working", request: "Explore" })] }),
      expected: base(),
    },
    {
      name: "the run working again with the question it asked still in the export",
      rule: "BR-06, sessions-live FR-15",
      arrange: (s, p) => p === "working" && s.rewrite({ close: { ok: false, blockers: ["question"] } }, { question: TEXT_QUESTION }),
      expected: { working: { ...BASE.working, hasQuestionBlocker: false } },
    },
    {
      name: "a question's wait its hook holds, and a stop its landing made",
      rule: "BR-26, BR-31",
      arrange: async (s) => {
        ctx.seed.pending(buildPendingFile({ sessionId: s.file.sessionId }));
        await s.stop({ reason: "landing" });
      },
      expected: base(),
    },
    {
      name: "a question's wait its hook holds, and a stop the person made",
      rule: "BR-26, BR-31",
      arrange: async (s) => {
        ctx.seed.pending(buildPendingFile({ sessionId: s.file.sessionId }));
        await s.stop({});
      },
      expected: all({ state: "stopped", replyBlock: null, question: null }),
    },
    {
      // Left open by the specs before this table: BR-16 and BR-26 both held « whatever its run's phase »; BR-31's « unless
      // Selo Ops stopped it » decided it, now written in BR-16.
      name: "a permission dialog for 15 s, and a stop the person made",
      rule: "BR-16, BR-26",
      arrange: async (s) => {
        s.status({ status: "waiting", waitingFor: "permission prompt", statusUpdatedAt: NOW - 15_000 });
        await s.stop({});
      },
      expected: all({ state: "stopped", replyBlock: null, question: null }),
    },
    {
      name: "a permission dialog for 15 s, and a stop its landing made",
      rule: "BR-16, BR-26",
      arrange: async (s) => {
        s.status({ status: "waiting", waitingFor: "permission prompt", statusUpdatedAt: NOW - 15_000 });
        await s.stop({ reason: "landing" });
      },
      expected: base(),
    },
  ];

  const CELLS = EVENTS.flatMap((event) =>
    PHASES.flatMap((phase) => (event.expected[phase] === undefined ? [] : [{ phase, event, expected: event.expected[phase] }])),
  );

  it.each(CELLS.map((c) => [c.phase, c.event.name, c.event.rule, c] as const))("%s × %s (%s)", async (_phase, _name, _rule, { phase, event, expected }) => {
    // Arrange
    const seeded = await seed(phase);
    await event.arrange?.(seeded, phase);

    // Act
    const session = await read(seeded.file.sessionId);

    // Assert
    expect({
      state: session.state,
      isClosed: session.isClosed,
      replyBlock: session.replyBlock,
      canReply: session.canReply,
      question: shownQuestion(session),
      ...(expected.hasQuestionBlocker === undefined ? {} : { hasQuestionBlocker: session.blockers.includes("question") }),
    }).toEqual({
      state: expected.state,
      isClosed: expected.isClosed ?? false,
      replyBlock: expected.replyBlock,
      canReply: expected.replyBlock === null,
      question: expected.question,
      ...(expected.hasQuestionBlocker === undefined ? {} : { hasQuestionBlocker: expected.hasQuestionBlocker }),
    });
  });

  // `session` BR-44: a parent whose named child works reads « En cours », its reply its own run's.
  it.each(PHASES.map((p) => [p] as const))("%s × a child its launch named at work (BR-44)", async (phase) => {
    // Arrange
    const parent = await seed(phase);
    const child = buildSessionFile({ current: buildRun({ phase: "working" }) });
    ctx.seed.session(child);
    await createSessionParentRepository(ctx.db).save({ sessionId: child.sessionId, parentId: parent.file.sessionId, how: "named", linkedAt: new Date(NOW) });

    // Act
    const session = await read(parent.file.sessionId);

    // Assert
    const expected = isCalm(phase) ? { ...BASE[phase], state: "working" as const } : BASE[phase];
    expect({ state: session.state, replyBlock: session.replyBlock, question: shownQuestion(session) }).toEqual({
      state: expected.state,
      replyBlock: expected.replyBlock,
      question: expected.question,
    });
  });

  // `session` BR-12, BR-13: a session outside selo, by its status file alone.
  describe("outside selo", () => {
    const only = async (): Promise<Session> => {
      const { sessions } = sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions")).body);
      expect(sessions).toHaveLength(1);
      return read(sessions[0]!.id);
    };
    const running = (overrides: Parameters<typeof buildRunningStatusFile>[0] = {}) => {
      const status = buildRunningStatusFile({ kind: "bg", jobId: JOB_ID, status: "idle", ...overrides });
      ctx.seed.running(status);
      return status;
    };

    it.each([
      ["busy", { status: "busy" }, { state: "working", replyBlock: "working" }],
      ["idle", { status: "idle" }, { state: "turn-ended", replyBlock: null }],
      ["on Claude Code's question dialog", { status: "waiting", waitingFor: "input needed" }, { state: "awaiting-answer", replyBlock: "waiting" }],
      ["on a permission dialog for 15 s", { status: "waiting", waitingFor: "permission prompt", statusUpdatedAt: NOW - 15_000 }, { state: "awaiting-permission", replyBlock: "waiting" }],
      ["idle in a terminal", { status: "idle", kind: "interactive", jobId: null }, { state: "turn-ended", replyBlock: "held" }],
    ] as const)("serves a session outside selo %s (BR-13)", async (_name, status, expected) => {
      // Arrange
      running(status);

      // Act
      const session = await only();

      // Assert
      expect({ state: session.state, isClosed: session.isClosed, replyBlock: session.replyBlock, question: session.question }).toEqual({ ...expected, isClosed: false, question: null });
    });

    it("serves « Arrêtée » for a session outside selo the person stopped on its run (BR-26)", async () => {
      // Arrange
      const status = running();
      const { runId } = await only();
      await createSessionStopRepository(ctx.db).save({ sessionId: status.sessionId, runId, stoppedAt: new Date(NOW), isBeforeReply: false, reason: null });

      // Act / Assert
      expect(await only()).toMatchObject({ state: "stopped", replyBlock: null });
    });

    it.each([
      [1, "replied"],
      [2, null],
    ] as const)("holds a session outside selo replied %s minute(s) ago until 2 minutes (BR-28)", async (minutes, replyBlock) => {
      // Arrange: the reply stops its background process; it runs again under the same status.
      const status = running();
      const { runId } = await only();
      ctx.answerStop(() => {
        ctx.clearStatus();
        return Promise.resolve();
      });
      await request(ctx.app).post(`/v1/sessions/${status.sessionId}/reply`).send({ prompt: "Continue", runId }).expect(204);
      ctx.seed.running(status);
      ctx.clock.set(new Date(NOW + minutes * MINUTE).toISOString());

      // Act / Assert
      expect(await only()).toMatchObject({ state: replyBlock === null ? "turn-ended" : "working", replyBlock });
    });
  });
});
