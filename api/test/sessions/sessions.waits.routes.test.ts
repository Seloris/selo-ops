import { eq } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ExportRun, PendingFile } from "../../src/features/sessions/sessions.export.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import { createSessionLinkRepository } from "../../src/features/sessions/sessions.repository.js";
import { sessionsListSchema, type SessionRow } from "../../src/features/sessions/sessions.schema.js";
import { buildPendingFile, buildRun, buildRunningStatusFile, buildRunUsage, buildSessionFile, buildTokens } from "../factories.js";
import { createTestContext } from "../setup.js";

// The questions and permissions the selo-feed hook writes into the export (`session` BR-30, BR-31), and Selo Ops' answer
// to them (`session` BR-33): files in a temporary export folder, never a real `claude`.

const EPOCH = Date.parse("2026-01-01T00:00:00.000Z");
const at = (ms: number) => new Date(EPOCH + ms).toISOString();

const permission = (overrides: Partial<PendingFile> = {}) =>
  buildPendingFile({ kind: "permission", questions: undefined, toolName: "Bash", summary: "npm test", description: "Run the tests", ...overrides });

const twoQuestions = (overrides: Partial<PendingFile> = {}) =>
  buildPendingFile({
    questions: [
      { question: "Which colour?", header: "Colour", options: [{ label: "Blue", description: null }, { label: "Red", description: null }], multiSelect: false },
      { question: "Which sizes?", header: null, options: [{ label: "S", description: null }, { label: "M", description: null }, { label: "L", description: null }], multiSelect: true },
    ],
    ...overrides,
  });

describe("waits of the export", () => {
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
    const [session] = sessions;
    expect(sessions).toHaveLength(1);
    if (session === undefined) throw new Error("no session listed");
    return session;
  };

  // A session of the export in the given phase, with the waits given tied to it.
  const exported = (phase: ExportRun["phase"], ...waits: PendingFile[]) => {
    const file = buildSessionFile({ current: buildRun({ phase }) });
    ctx.seed.session(file);
    for (const wait of waits) ctx.seed.pending({ ...wait, sessionId: file.sessionId });
    return file;
  };

  describe("GET /v1/sessions", () => {
    it("gives a session its waiting question, whole, and reads « awaiting-answer » over working", async () => {
      // Arrange
      const wait = buildPendingFile();
      exported("working", wait);

      // Act
      const session = await only();

      // Assert
      expect(session.state).toBe("awaiting-answer");
      expect(session.question).toBe("Which colour?");
      expect(session.waits).toEqual([
        {
          stamp: wait.stamp,
          kind: "question",
          agentId: null,
          at: wait.at,
          isWaiting: true,
          waitUntil: wait.waitUntil,
          questions: [
            { question: "Which colour?", header: "Colour", options: [{ label: "Blue", description: "The brand's" }, { label: "Red", description: null }], multiSelect: false },
          ],
          toolName: null,
          summary: null,
          description: null,
        },
      ]);
    });

    it.each(["turn-ended", "job-done", "awaiting-commit"] as const)("reads a waiting permission « awaiting-permission » over %s, with its readable line", async (phase) => {
      // Arrange
      exported(phase, permission({ agentId: "agent-7" }));

      // Act
      const session = await only();

      // Assert
      expect(session).toMatchObject({ state: "awaiting-permission", permissionTool: "npm test" });
      expect(session.waits[0]).toMatchObject({ kind: "permission", agentId: "agent-7", toolName: "Bash", summary: "npm test", description: "Run the tests", questions: null });
    });

    it("lists several waits oldest first, the state from the oldest waiting one", async () => {
      // Arrange
      const newer = buildPendingFile({ at: at(2_000) });
      const older = permission({ at: at(1_000) });
      exported("working", newer, older);

      // Act
      const session = await only();

      // Assert
      expect(session.state).toBe("awaiting-permission");
      expect(session.waits.map((w) => w.stamp)).toEqual([older.stamp, newer.stamp]);
    });

    it("keeps « Arrêtée » for a session Selo Ops stopped, its waits hidden", async () => {
      // Arrange
      const file = buildSessionFile({ current: buildRun({ phase: "working" }) });
      ctx.seed.session(file);
      ctx.seed.pending(buildPendingFile({ sessionId: file.sessionId }));
      await createSessionLinkRepository(ctx.db).saveMany([{ sessionId: file.sessionId, origin: "cli", jobId: "bg-1", bridgeSessionId: null, desktopSessionId: null }]);
      expect((await request(ctx.app).post(`/v1/sessions/${file.sessionId}/stop`)).status).toBe(204);

      // Act
      const session = await only();

      // Assert
      expect(session).toMatchObject({ state: "stopped", waits: [] });
    });

    it("keeps the phase of a session ended in Claude Code, its waits hidden", async () => {
      // Arrange
      const file = buildSessionFile({ status: "ended", current: buildRun({ phase: "turn-ended" }) });
      ctx.seed.session(file);
      ctx.seed.pending(buildPendingFile({ sessionId: file.sessionId }));

      // Act
      const session = await only();

      // Assert
      expect(session).toMatchObject({ state: "turn-ended", isClosed: true, waits: [] });
    });

    it("skips a wait whose stamp is no UUID", async () => {
      // Arrange
      const file = exported("working");
      ctx.seed.pending(buildPendingFile({ sessionId: file.sessionId, stamp: "not-a-uuid" }));

      // Act
      const session = await only();

      // Assert
      expect(session).toMatchObject({ state: "working", waits: [] });
    });

    it("skips an unreadable wait and one of another schema version", async () => {
      // Arrange
      const file = exported("working");
      ctx.seed.raw("pending", "a.json", "{ not json");
      ctx.seed.raw("pending", "b.json", JSON.stringify({ ...buildPendingFile({ sessionId: file.sessionId }), schemaVersion: 2 }));

      // Act
      const session = await only();

      // Assert
      expect(session).toMatchObject({ state: "working", waits: [] });
    });

    it("ignores a wait of no session of the export", async () => {
      // Arrange
      exported("working");
      ctx.seed.pending(buildPendingFile({ sessionId: "11111111-1111-4111-8111-111111111111" }));

      // Act
      const session = await only();

      // Assert
      expect(session.waits).toEqual([]);
    });

    it("hides a read-only question while Claude Code says the session awaits no answer", async () => {
      // Arrange
      exported("working", buildPendingFile({ waiting: false, waitUntil: null }));

      // Act
      const session = await only();

      // Assert
      expect(session).toMatchObject({ state: "working", waits: [] });
    });

    it("shows a read-only question while the session is « awaiting-answer » by Claude Code's status file, with its text", async () => {
      // Arrange
      const file = exported("working", buildPendingFile({ waiting: false, waitUntil: null }));
      ctx.seed.running(buildRunningStatusFile({ sessionId: file.sessionId, cwd: file.root, status: "waiting", waitingFor: "input needed" }));

      // Act
      const session = await only();

      // Assert
      expect(session).toMatchObject({ state: "awaiting-answer", question: "Which colour?" });
      expect(session.waits).toMatchObject([{ isWaiting: false, waitUntil: null }]);
    });

    it("shows a read-only permission only while the session waits on a permission dialog", async () => {
      // Arrange
      const file = exported("working", permission({ waiting: false, waitUntil: null }));
      ctx.seed.running(buildRunningStatusFile({ sessionId: file.sessionId, cwd: file.root, status: "waiting", waitingFor: "permission prompt" }));
      ctx.seed.transcript(file.rootKey, file.sessionId, [{ type: "user", message: { role: "user", content: "Fix the build" } }]);
      ctx.clock.set(at(14_999));
      const tooSoon = await only();
      ctx.clock.set(at(15_000));

      // Act
      const session = await only();

      // Assert
      expect(tooSoon).toMatchObject({ state: "working", waits: [] });
      expect(session).toMatchObject({ state: "awaiting-permission", permissionTool: "npm test" });
      expect(session.waits).toHaveLength(1);
    });

    it("turns a wait past its deadline read-only, by the API's clock", async () => {
      // Arrange
      const file = exported("working", buildPendingFile());
      ctx.seed.running(buildRunningStatusFile({ sessionId: file.sessionId, cwd: file.root, status: "waiting", waitingFor: "input needed" }));
      ctx.clock.set(at(570_000));

      // Act
      const session = await only();

      // Assert
      expect(session.state).toBe("awaiting-answer");
      expect(session.waits).toMatchObject([{ isWaiting: false, waitUntil: at(570_000) }]);
    });

    // Ticket #225: the hook gives up at its deadline and removes its file, then Claude Code's dialog asks the question.
    describe("a question its hook released at its deadline", () => {
      const released = async () => {
        const wait = buildPendingFile();
        const file = exported("working", wait);
        const status = buildRunningStatusFile({ sessionId: file.sessionId, cwd: file.root, status: "busy" });
        ctx.seed.running(status);
        expect((await only()).waits).toMatchObject([{ stamp: wait.stamp, isWaiting: true }]);
        ctx.clock.set(at(570_000));
        ctx.seed.unpending(wait.stamp);
        ctx.seed.running({ ...status, status: "waiting", waitingFor: "input needed" });
        return { wait, status };
      };

      it("shows it as last read, read-only, while Claude Code's dialog asks it", async () => {
        // Arrange
        const { wait } = await released();

        // Act
        const session = await only();

        // Assert
        expect(session).toMatchObject({ state: "awaiting-answer", question: "Which colour?" });
        expect(session.waits).toMatchObject([{ stamp: wait.stamp, isWaiting: false, waitUntil: wait.waitUntil, questions: [{ question: "Which colour?" }] }]);
      });

      it("drops it once the session moved on", async () => {
        // Arrange
        const { status } = await released();
        expect((await only()).waits).toHaveLength(1);
        ctx.seed.running({ ...status, status: "busy" });
        expect((await only()).waits).toEqual([]);
        ctx.seed.running({ ...status, status: "waiting", waitingFor: "input needed" });

        // Act
        const session = await only();

        // Assert
        expect(session).toMatchObject({ state: "awaiting-answer", waits: [] });
      });

      it("keeps both of two parallel calls whose hooks gave up apart", async () => {
        // Arrange
        const first = buildPendingFile({ at: at(0), waitUntil: at(570_000) });
        const second = buildPendingFile({ at: at(1_000), waitUntil: at(571_000) });
        const file = exported("working", first, second);
        const status = buildRunningStatusFile({ sessionId: file.sessionId, cwd: file.root, status: "busy" });
        ctx.seed.running(status);
        expect((await only()).waits).toHaveLength(2);
        ctx.clock.set(at(570_500));
        ctx.seed.unpending(first.stamp);
        ctx.seed.running({ ...status, status: "waiting", waitingFor: "input needed" });
        expect((await only()).waits.map((w) => w.stamp)).toEqual([first.stamp, second.stamp]);
        ctx.clock.set(at(571_500));
        ctx.seed.unpending(second.stamp);

        // Act
        const session = await only();

        // Assert
        expect(session.waits).toMatchObject([{ stamp: first.stamp, isWaiting: false }, { stamp: second.stamp, isWaiting: false }]);
      });

      it("never keeps a wait its hook did not hold (phone mode off)", async () => {
        // Arrange
        const wait = buildPendingFile({ waiting: false, waitUntil: null });
        const file = exported("working", wait);
        const status = buildRunningStatusFile({ sessionId: file.sessionId, cwd: file.root, status: "waiting", waitingFor: "input needed" });
        ctx.seed.running(status);
        expect((await only()).waits).toHaveLength(1);
        ctx.seed.unpending(wait.stamp);

        // Act
        const session = await only();

        // Assert
        expect(session).toMatchObject({ state: "awaiting-answer", waits: [] });
      });

      it("drops it once a new run starts", async () => {
        // Arrange
        const wait = buildPendingFile();
        const file = exported("working", wait);
        const status = buildRunningStatusFile({ sessionId: file.sessionId, cwd: file.root, status: "busy" });
        ctx.seed.running(status);
        expect((await only()).waits).toHaveLength(1);
        ctx.clock.set(at(570_000));
        ctx.seed.unpending(wait.stamp);
        ctx.seed.session({ ...file, current: buildRun({ phase: "working", since: at(569_000) }) });
        ctx.seed.running({ ...status, status: "waiting", waitingFor: "input needed" });

        // Act
        const session = await only();

        // Assert
        expect(session.waits).toEqual([]);
      });

      it("never keeps one Selo Ops released to Claude Code's dialog", async () => {
        // Arrange
        const wait = buildPendingFile();
        const file = exported("working", wait);
        expect((await only()).waits).toHaveLength(1);
        await request(ctx.app).post(`/v1/sessions/${file.sessionId}/waits/${wait.stamp}/answer`).send({ release: true }).expect(204);
        ctx.seed.unpending(wait.stamp);
        ctx.seed.running(buildRunningStatusFile({ sessionId: file.sessionId, cwd: file.root, status: "waiting", waitingFor: "input needed" }));

        // Act
        const session = await only();

        // Assert
        expect(session.waits).toEqual([]);
      });
    });

    // Ticket #145: the question answered by a prompt typed in Claude Code instead of the dialog, then the turn ended with
    // its footer; the hook's pending file still says it waits, before its deadline.
    const passedRun = (overrides: Partial<ExportRun> = {}) =>
      buildRun({
        phase: "job-done",
        since: at(0),
        usage: buildRunUsage({ prompts: [{ at: at(0), calls: 2, tokens: buildTokens() }, { at: at(48_000), calls: 3, tokens: buildTokens() }] }),
        trail: [
          { at: at(0), skill: null, step: null, substep: null, phase: "working" },
          { at: at(82_000), skill: null, step: null, substep: null, phase: "job-done" },
        ],
        ...overrides,
      });
    const passed = (run: ExportRun, wait: PendingFile) => {
      const file = buildSessionFile({ current: run });
      ctx.seed.session(file);
      ctx.seed.pending({ ...wait, sessionId: file.sessionId });
      ctx.clock.set(at(90_000));
      return file;
    };

    it.each([
      ["question", buildPendingFile({ at: at(35_966), waitUntil: at(605_966) })],
      ["permission", permission({ at: at(35_966), waitUntil: at(605_966) })],
    ] as const)("drops a waiting %s the session went past, a prompt then the turn's end after it", async (_, wait) => {
      // Arrange
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
      passed(passedRun(), wait);

      // Act
      const session = await only();

      // Assert
      expect(session).toMatchObject({ state: "job-done", question: null, permissionTool: null, waits: [], canReply: true, replyBlock: null });
    });

    it("drops a waiting question once a later prompt shows, the turn still at work", async () => {
      // Arrange
      passed(passedRun({ phase: "working", trail: [{ at: at(0), skill: null, step: null, substep: null, phase: "working" }] }), buildPendingFile({ at: at(35_966), waitUntil: at(605_966) }));

      // Act
      const session = await only();

      // Assert
      expect(session).toMatchObject({ state: "working", question: null, waits: [] });
    });

    it.each([
      ["a turn's end alone", passedRun({ usage: buildRunUsage({ prompts: [{ at: at(0), calls: 2, tokens: buildTokens() }] }) })],
      ["a new main run", passedRun({ since: at(48_000), usage: buildRunUsage({ prompts: [{ at: at(48_000), calls: 2, tokens: buildTokens() }] }), trail: [] })],
    ] as const)("drops a waiting question the session went past by %s", async (_, run) => {
      // Arrange
      passed(run, buildPendingFile({ at: at(35_966), waitUntil: at(605_966) }));

      // Act
      const session = await only();

      // Assert
      expect(session).toMatchObject({ question: null, waits: [] });
      expect(session.state).not.toBe("awaiting-answer");
    });

    it("keeps a subagent's waiting question past a later prompt and turn end, a background one may still wait", async () => {
      // Arrange
      passed(passedRun(), buildPendingFile({ agentId: "agent-7", at: at(35_966), waitUntil: at(605_966) }));

      // Act
      const session = await only();

      // Assert
      expect(session).toMatchObject({ state: "awaiting-answer", waits: [{ agentId: "agent-7", isWaiting: true }] });
    });

    // Ticket #257: the process that asked killed (the PC shut down), its session resumed by a prompt that keeps the run « En
    // cours », the plugin writing the run's prompts only at the turn's end; the dead hook's file still says it waits.
    const asked = { at: at(35_966), waitUntil: at(605_966) };
    const resumed = (startedAt: readonly number[], wait = buildPendingFile(asked)) => {
      const file = passed(passedRun({ phase: "working", usage: null, trail: [{ at: at(0), skill: null, step: null, substep: null, phase: "working" }] }), wait);
      startedAt.forEach((ms, i) => ctx.seed.running(buildRunningStatusFile({ pid: i === 0 ? process.pid : process.ppid, sessionId: file.sessionId, kind: "bg", startedAt: EPOCH + ms })));
      return { file, wait };
    };

    it.each([
      ["question", buildPendingFile(asked)],
      ["subagent's question", buildPendingFile({ ...asked, agentId: "agent-7" })],
      ["permission", permission(asked)],
    ] as const)("drops a waiting %s whose process is gone, its session at work in one started after it", async (_, wait) => {
      // Arrange
      resumed([48_000], wait);

      // Act
      const session = await only();

      // Assert
      expect(session).toMatchObject({ state: "working", question: null, permissionTool: null, waits: [] });
    });

    it.each([
      ["its own process", [10_000]],
      ["its own process, a later one beside it", [48_000, 10_000]],
    ] as const)("keeps a waiting question while %s lives", async (_, startedAt) => {
      // Arrange
      resumed(startedAt);

      // Act
      const session = await only();

      // Assert
      expect(session).toMatchObject({ state: "awaiting-answer", waits: [{ isWaiting: true }] });
    });

    it("refuses an answer to a question whose process is gone", async () => {
      // Arrange
      const { file, wait } = resumed([48_000]);

      // Act
      const res = await request(ctx.app).post(`/v1/sessions/${file.sessionId}/waits/${wait.stamp}/answer`).send({ answers: { "Which colour?": "Blue" } });

      // Assert
      expect(res.status).toBe(409);
      expect(ctx.written.answerNames()).toEqual([]);
    });

    it("keeps a waiting question asked after the run's last prompt and turn end", async () => {
      // Arrange
      passed(passedRun({ phase: "working" }), buildPendingFile({ at: at(85_000), waitUntil: at(655_000) }));

      // Act
      const session = await only();

      // Assert
      expect(session).toMatchObject({ state: "awaiting-answer", question: "Which colour?" });
    });

    it("hides a wait past its deadline once nothing else holds the session", async () => {
      // Arrange
      exported("turn-ended", buildPendingFile());
      ctx.clock.set(at(570_000));

      // Act
      const session = await only();

      // Assert
      expect(session).toMatchObject({ state: "turn-ended", waits: [] });
    });
  });

  describe("POST /v1/sessions/:id/waits/:stamp/answer", () => {
    const answer = (sessionId: string, stamp: string, body: string | object) => request(ctx.app).post(`/v1/sessions/${sessionId}/waits/${stamp}/answer`).send(body);

    it("writes a question's answer, a label, and leaves no temp file", async () => {
      // Arrange
      const wait = buildPendingFile();
      const file = exported("working", wait);

      // Act
      const res = await answer(file.sessionId, wait.stamp, { answers: { "Which colour?": "Blue" } });

      // Assert
      expect(res.status).toBe(204);
      expect(ctx.written.answer(wait.stamp)).toEqual({ stamp: wait.stamp, answers: { "Which colour?": "Blue" } });
      expect(ctx.written.answerNames()).toEqual([`${wait.stamp}.json`]);
    });

    it("writes a free text, trimmed, and a multi-select's labels", async () => {
      // Arrange
      const wait = twoQuestions();
      const file = exported("working", wait);

      // Act
      const res = await answer(file.sessionId, wait.stamp, { answers: { "Which colour?": "  Green, please  ", "Which sizes?": ["S", "L"] } });

      // Assert
      expect(res.status).toBe(204);
      expect(ctx.written.answer(wait.stamp)).toEqual({ stamp: wait.stamp, answers: { "Which colour?": "Green, please", "Which sizes?": ["S", "L"] } });
    });

    it("takes one free text for a multi-select", async () => {
      // Arrange
      const wait = twoQuestions();
      const file = exported("working", wait);

      // Act
      const res = await answer(file.sessionId, wait.stamp, { answers: { "Which colour?": "Red", "Which sizes?": "XL only" } });

      // Assert
      expect(res.status).toBe(204);
      expect(ctx.written.answer(wait.stamp)).toMatchObject({ answers: { "Which sizes?": "XL only" } });
    });

    it("writes an allow, and a deny with its message", async () => {
      // Arrange
      const allowed = permission();
      const denied = permission();
      const file = exported("working", allowed, denied);

      // Act
      const allow = await answer(file.sessionId, allowed.stamp, { behavior: "allow" });
      const deny = await answer(file.sessionId, denied.stamp, { behavior: "deny", message: " Pas maintenant. " });

      // Assert
      expect([allow.status, deny.status]).toEqual([204, 204]);
      expect(ctx.written.answer(allowed.stamp)).toEqual({ stamp: allowed.stamp, behavior: "allow" });
      expect(ctx.written.answer(denied.stamp)).toEqual({ stamp: denied.stamp, behavior: "deny", message: "Pas maintenant." });
    });

    it("writes a deny with no message as a bare deny", async () => {
      // Arrange
      const wait = permission();
      const file = exported("working", wait);

      // Act
      const res = await answer(file.sessionId, wait.stamp, { behavior: "deny", message: "   " });

      // Assert
      expect(res.status).toBe(204);
      expect(ctx.written.answer(wait.stamp)).toEqual({ stamp: wait.stamp, behavior: "deny" });
    });

    it("writes a release for a question and for a permission, so the hook gives Claude Code's dialog", async () => {
      // Arrange
      const question = buildPendingFile();
      const asked = permission();
      const file = exported("working", question, asked);

      // Act
      const released = await answer(file.sessionId, question.stamp, { release: true });
      const releasedPermission = await answer(file.sessionId, asked.stamp, { release: true });

      // Assert
      expect([released.status, releasedPermission.status]).toEqual([204, 204]);
      expect(ctx.written.answer(question.stamp)).toEqual({ stamp: question.stamp, release: true });
      expect(ctx.written.answer(asked.stamp)).toEqual({ stamp: asked.stamp, release: true });
      expect(ctx.written.answerNames().sort()).toEqual([`${question.stamp}.json`, `${asked.stamp}.json`].sort());
    });

    it("refuses a release once the wait has its answer (409 wait_resolved)", async () => {
      // Arrange
      const wait = buildPendingFile();
      const file = exported("working", wait);
      ctx.seed.answer(wait.stamp, JSON.stringify({ stamp: wait.stamp, answers: { "Which colour?": "Red" } }));

      // Act
      const res = await answer(file.sessionId, wait.stamp, { release: true });

      // Assert
      expect(res.status).toBe(409);
      expect(res.body.code).toBe("wait_resolved");
      expect(ctx.written.answer(wait.stamp)).toMatchObject({ answers: { "Which colour?": "Red" } });
    });

    it("refuses a release once the wait is past its deadline (409 wait_resolved)", async () => {
      // Arrange
      const wait = buildPendingFile();
      const file = exported("working", wait);
      ctx.clock.set(at(570_000));

      // Act
      const res = await answer(file.sessionId, wait.stamp, { release: true });

      // Assert
      expect(res.status).toBe(409);
      expect(res.body.code).toBe("wait_resolved");
      expect(ctx.written.answerNames()).toEqual([]);
    });

    describe("409 wait_resolved", () => {
      const refused = async (sessionId: string, stamp: string) => {
        const res = await answer(sessionId, stamp, { answers: { "Which colour?": "Blue" } });
        expect(res.status).toBe(409);
        expect(res.body.code).toBe("wait_resolved");
        expect(ctx.written.answerNames().filter((n) => n.startsWith(stamp))).toHaveLength(ctx.written.answer(stamp) === null ? 0 : 1);
      };

      it("when the wait has no pending file", async () => {
        const file = exported("working");
        await refused(file.sessionId, buildPendingFile().stamp);
      });

      it("when the hook does not wait", async () => {
        const wait = buildPendingFile({ waiting: false, waitUntil: null });
        const file = exported("working", wait);
        await refused(file.sessionId, wait.stamp);
      });

      it("when the deadline passed, by the API's clock", async () => {
        const wait = buildPendingFile();
        const file = exported("working", wait);
        ctx.clock.set(at(570_000));
        await refused(file.sessionId, wait.stamp);
      });

      it("when the session went past the wait, a prompt typed after it", async () => {
        const wait = buildPendingFile({ at: at(1_000) });
        const file = buildSessionFile({ current: buildRun({ usage: buildRunUsage({ prompts: [{ at: at(0), calls: 1, tokens: buildTokens() }, { at: at(2_000), calls: 1, tokens: buildTokens() }] }) }) });
        ctx.seed.session(file);
        ctx.seed.pending({ ...wait, sessionId: file.sessionId });
        await refused(file.sessionId, wait.stamp);
      });

      it("when an answer is already there", async () => {
        const wait = buildPendingFile();
        const file = exported("working", wait);
        ctx.seed.answer(wait.stamp, JSON.stringify({ stamp: wait.stamp, answers: { "Which colour?": "Red" } }));
        await refused(file.sessionId, wait.stamp);
        expect(ctx.written.answer(wait.stamp)).toMatchObject({ answers: { "Which colour?": "Red" } });
      });

      it("when the wait is another session's", async () => {
        const wait = buildPendingFile();
        exported("working", wait);
        const other = exported("working");
        await refused(other.sessionId, wait.stamp);
      });

      it("for a second answer sent meanwhile", async () => {
        // Arrange
        const wait = buildPendingFile();
        const file = exported("working", wait);

        // Act
        const [first, second] = await Promise.all([
          answer(file.sessionId, wait.stamp, { answers: { "Which colour?": "Blue" } }),
          answer(file.sessionId, wait.stamp, { answers: { "Which colour?": "Red" } }),
        ]);

        // Assert
        expect([first.status, second.status].sort()).toEqual([204, 409]);
        expect(ctx.written.answerNames()).toEqual([`${wait.stamp}.json`]);
      });
    });

    describe("400", () => {
      const invalid = async (stamp: string, body: string | object, wait?: PendingFile) => {
        const file = exported("working", ...(wait ? [wait] : []));
        const res = await answer(file.sessionId, stamp, body);
        expect(res.status).toBe(400);
        expect(ctx.written.answerNames()).toEqual([]);
      };

      it("when the stamp is no UUID", async () => {
        await invalid("..%2F..%2Fsessions%2Fx", { behavior: "allow" });
      });

      it("for an unknown question", async () => {
        const wait = buildPendingFile();
        await invalid(wait.stamp, { answers: { "Which colour?": "Blue", "Which shape?": "Round" } }, wait);
      });

      it("for a question left unanswered", async () => {
        const wait = twoQuestions();
        await invalid(wait.stamp, { answers: { "Which colour?": "Blue" } }, wait);
      });

      it("for a label no option of the multi-select holds", async () => {
        const wait = twoQuestions();
        await invalid(wait.stamp, { answers: { "Which colour?": "Blue", "Which sizes?": ["S", "XXL"] } }, wait);
      });

      it("for several answers to a single-select question", async () => {
        const wait = buildPendingFile();
        await invalid(wait.stamp, { answers: { "Which colour?": ["Blue", "Red"] } }, wait);
      });

      it("for an answer of the wrong kind", async () => {
        const wait = buildPendingFile();
        await invalid(wait.stamp, { behavior: "allow" }, wait);
      });

      it("for answers to a permission", async () => {
        const wait = permission();
        await invalid(wait.stamp, { answers: { "Which colour?": "Blue" } }, wait);
      });

      it("for a text of 2001 characters", async () => {
        const wait = buildPendingFile();
        await invalid(wait.stamp, { answers: { "Which colour?": "x".repeat(2001) } }, wait);
      });

      it("for a deny message of 2001 characters", async () => {
        const wait = permission();
        await invalid(wait.stamp, { behavior: "deny", message: "x".repeat(2001) }, wait);
      });

      it("for a release sent with an answer", async () => {
        const wait = buildPendingFile();
        await invalid(wait.stamp, { release: true, answers: { "Which colour?": "Blue" } }, wait);
      });

      it("for a release sent with a behavior", async () => {
        const wait = permission();
        await invalid(wait.stamp, { release: true, behavior: "allow" }, wait);
      });

      it("for a blank text", async () => {
        const wait = buildPendingFile();
        await invalid(wait.stamp, { answers: { "Which colour?": "   " } }, wait);
      });
    });
  });

  // sessions-live FR-153, `session` BR-61: « J'ai lu » on what a session asks of the person.
  describe("POST /v1/sessions/:id/attention/read", () => {
    const readAttention = (sessionId: string, runId: string, stamps: string[] = []) => request(ctx.app).post(`/v1/sessions/${sessionId}/attention/read`).send({ runId, stamps });

    it("marks a question's waits read, kept across reads, the state, the question and the hook's wait untouched", async () => {
      // Arrange
      const wait = buildPendingFile();
      const file = exported("working", wait);
      expect((await only()).attention).toEqual({ kind: "question", isRead: false });

      // Act
      const res = await readAttention(file.sessionId, file.current!.id, [wait.stamp]);

      // Assert
      expect(res.status).toBe(204);
      for (const pass of [1, 2]) {
        const session = await only();
        expect(session, `read ${String(pass)}`).toMatchObject({ state: "awaiting-answer", question: "Which colour?", attention: { kind: "question", isRead: true } });
        expect(session.waits[0]).toMatchObject({ stamp: wait.stamp, isWaiting: true });
      }
      expect(ctx.written.answer(wait.stamp)).toBeNull();
      const [row] = await ctx.db.select().from(appSettings).where(eq(appSettings.key, "readWaits"));
      expect(row?.value).toEqual([wait.stamp]);
    });

    it("marks a read-only question read too", async () => {
      // Arrange
      const wait = buildPendingFile({ waiting: false, waitUntil: null });
      const file = exported("working", wait);
      ctx.seed.running(buildRunningStatusFile({ sessionId: file.sessionId, cwd: file.root, status: "waiting", waitingFor: "input needed" }));

      // Act
      const res = await readAttention(file.sessionId, file.current!.id, [wait.stamp]);

      // Assert
      expect(res.status).toBe(204);
      expect((await only()).attention).toEqual({ kind: "question", isRead: true });
    });

    it("is unread again once a later wait comes", async () => {
      // Arrange
      const first = buildPendingFile({ at: at(1_000) });
      const file = exported("working", first);
      await readAttention(file.sessionId, file.current!.id, [first.stamp]).expect(204);

      // Act
      ctx.seed.pending({ ...buildPendingFile({ at: at(2_000) }), sessionId: file.sessionId });

      // Assert
      expect((await only()).attention).toEqual({ kind: "question", isRead: false });
    });

    it("leaves unread a wait come after the one the person saw, and refuses when none was seen (409 attention_changed)", async () => {
      // Arrange
      const seen = buildPendingFile({ at: at(1_000) });
      const file = exported("working", seen);
      const unseen = permission({ at: at(2_000) });
      ctx.seed.pending({ ...unseen, sessionId: file.sessionId });

      // Act
      const res = await readAttention(file.sessionId, file.current!.id, [seen.stamp]);
      const none = await readAttention(file.sessionId, file.current!.id, []);

      // Assert
      expect(res.status).toBe(204);
      expect((await only()).attention).toEqual({ kind: "permission", isRead: false });
      expect(none.status).toBe(409);
      expect(none.body.code).toBe("attention_changed");
    });

    it("marks a permission's wait read", async () => {
      // Arrange
      const wait = permission();
      const file = exported("working", wait);
      expect((await only()).attention).toEqual({ kind: "permission", isRead: false });

      // Act
      const res = await readAttention(file.sessionId, file.current!.id, [wait.stamp]);

      // Assert
      expect(res.status).toBe(204);
      expect(await only()).toMatchObject({ state: "awaiting-permission", attention: { kind: "permission", isRead: true } });
    });

    it.each<[string, ExportRun["phase"], "question" | "commit"]>([
      ["a question asked in the text alone", "awaiting-answer", "question"],
      ["a commit to validate", "awaiting-commit", "commit"],
    ])("marks read %s on its run only, the state untouched", async (_case, phase, kind) => {
      // Arrange
      const file = exported(phase);
      const runId = file.current!.id;

      // Act
      const res = await readAttention(file.sessionId, runId);

      // Assert
      expect(res.status).toBe(204);
      expect(await only()).toMatchObject({ state: phase, attention: { kind, isRead: true } });
      ctx.seed.session({ ...file, current: { ...file.current!, id: "next-turn" }, runs: [{ ...file.current!, id: "next-turn" }] });
      expect(await only()).toMatchObject({ state: phase, attention: { kind, isRead: false } });
    });

    it("refuses a run that is no longer the current one (409 run_changed)", async () => {
      const file = exported("awaiting-answer");
      const res = await readAttention(file.sessionId, "older-run");
      expect(res.status).toBe(409);
      expect(res.body.code).toBe("run_changed");
    });

    it.each(["turn-ended", "working", "job-done"] as const)("refuses a session %s, which asks nothing (409 no_attention)", async (phase) => {
      const file = exported(phase);
      expect((await only()).attention).toBeNull();
      const res = await readAttention(file.sessionId, file.current!.id);
      expect(res.status).toBe(409);
      expect(res.body.code).toBe("no_attention");
    });

    it("asks nothing once archived", async () => {
      // Arrange
      const file = exported("awaiting-commit");

      // Act
      await request(ctx.app).put(`/v1/sessions/${file.sessionId}/archive`).expect((r) => expect(r.status).toBeLessThan(300));

      // Assert
      expect((await only()).attention).toBeNull();
    });

    it("refuses an unknown session (404)", async () => {
      expect((await readAttention("unknown", "run")).status).toBe(404);
    });
  });
});
