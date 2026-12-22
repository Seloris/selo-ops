import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { LaunchError, type BackgroundJob } from "../../src/features/launches/launches.launcher.js";
import { StopError } from "../../src/features/sessions/sessions.stopper.js";
import { EVENTS_TITLE } from "../../src/features/sessions/sessions.orchestrators.js";
import { sessionArchives, sessionNames, sessionNotes, sessionOrchestrators, sessionParents } from "../../src/features/sessions/sessions.table.js";
import { createAppSettingsRepository } from "../../src/features/settings/settings.repository.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { argLengthOf, FIRST_PROMPT_MAX, HANDOVER_TITLE } from "../../src/features/launches/launches.prompt.js";
import { buildPendingFile, buildProjectFile, buildRun, buildRunningStatusFile, buildSessionFile, buildStatusFile, rootKeyOf } from "../factories.js";
import { createTestContext, LAUNCHED_SESSION_ID } from "../setup.js";

// sessions-live FR-182: a session recreated on the current plugins, its first prompt, options and parent kept, the old one
// archived (a fake launcher here, never `claude`).

const slash = (path: string) => path.replace(/\\/g, "/");
const PARENT_ID = "7d2c9e41-3a5b-4f80-9c16-b0e4a8d2f357";
const DEV_AGENT_ID = "3b9e2f71-5c4d-4a86-8e10-d6a2c4f8b913";

const person = (text: string) => ({ type: "user", timestamp: "2026-11-17T09:00:00.000Z", message: { role: "user", content: text } });
const claude = (text: string, id = "msg_1") => ({ type: "assistant", timestamp: "2026-11-17T09:01:00.000Z", message: { id, model: "claude-opus-5-5", role: "assistant", content: [{ type: "text", text }], stop_reason: "end_turn" } });
const SELO_OPS_PROMPT = `${EVENTS_TITLE}\n\nUne session enfant est « Job done ».`;
const HANDOVER = "## Handover\n### Decisions\nTags en minuscules.\n### Answers\nnone\n### State\nAPI faite, non commitée.\n### Files\napi/src/tags.ts, worktree tag, branche tag\n### Resume\nÉtape 2, le web.";
const FIRST_PROMPT = "<command-message>selo-flow:fastlane</command-message>\n<command-name>/selo-flow:fastlane</command-name>\n<command-args>Ajoute un tag --worktree tag --questions none</command-args>";

describe("POST /v1/sessions/:id/recreate", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let root: string;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
    root = slash(ctx.code.repo("ledger-api"));
    ctx.seed.project(buildProjectFile({ root }));
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
  });

  const oldSession = (overrides: Parameters<typeof buildSessionFile>[0] = {}, lines: unknown[] = [person(FIRST_PROMPT), claude("Fait."), person("et le test ?")]) => {
    const file = buildSessionFile({ root, status: "ended", ...overrides });
    const transcriptPath = ctx.seed.transcript("old-folder", file.sessionId, lines);
    ctx.seed.session({ ...file, transcriptPath });
    return file.sessionId;
  };
  const recreate = (id: string, body: object = {}) => request(ctx.app).post(`/v1/sessions/${id}/recreate`).send(body);
  const archived = async () => (await ctx.db.select().from(sessionArchives)).map((a) => a.sessionId);

  it("starts its first prompt again in its folder, with its mode and model's family, then archives the old one", async () => {
    // Arrange
    const id = oldSession({ model: "claude-sonnet-4-6", permissionMode: "auto" });

    // Act
    const res = await recreate(id);

    // Assert
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ sessionId: LAUNCHED_SESSION_ID });
    expect(ctx.launches).toHaveLength(1);
    expect(ctx.launches[0]).toMatchObject({ cwd: root, command: "/selo-flow:fastlane Ajoute un tag --worktree tag --questions none", isAutoMode: true, model: "sonnet" });
    expect(await archived()).toEqual([id]);
  });

  it("keeps the old session's parent and name", async () => {
    // Arrange
    const id = oldSession();
    await ctx.db.insert(sessionParents).values({ sessionId: id, parentId: PARENT_ID, how: "named", linkedAt: ctx.clock.now() });
    await ctx.db.insert(sessionNames).values({ sessionId: id, name: "Tags", updatedAt: ctx.clock.now() });

    // Act
    await recreate(id).expect(201);

    // Assert
    expect((await ctx.db.select().from(sessionParents)).find((p) => p.sessionId === LAUNCHED_SESSION_ID)).toMatchObject({ parentId: PARENT_ID, how: "named" });
    expect((await ctx.db.select().from(sessionNames)).find((n) => n.sessionId === LAUNCHED_SESSION_ID)?.name).toBe("Tags");
  });

  it.each([[null], ["NE PAS MERGE"]])("copies the old session's note to the new one, %j here (`session` BR-21)", async (text) => {
    // Arrange
    const id = oldSession();
    if (text !== null) await ctx.db.insert(sessionNotes).values({ sessionId: id, text, updatedAt: ctx.clock.now() });

    // Act
    await recreate(id).expect(201);

    // Assert
    expect((await ctx.db.select().from(sessionNotes)).map((n) => [n.sessionId, n.text]).sort()).toEqual(text === null ? [] : [[id, text], [LAUNCHED_SESSION_ID, text]].sort());
    expect(ctx.launches[0]?.command).not.toContain("NE PAS MERGE");
  });

  it("keeps how an « Action suivante »'s session was its parent", async () => {
    // Arrange
    const id = oldSession();
    await ctx.db.insert(sessionParents).values({ sessionId: id, parentId: PARENT_ID, how: "next", linkedAt: ctx.clock.now() });

    // Act
    await recreate(id).expect(201);

    // Assert
    expect((await ctx.db.select().from(sessionParents)).find((p) => p.sessionId === LAUNCHED_SESSION_ID)).toMatchObject({ parentId: PARENT_ID, how: "next" });
  });

  it("puts a session that had no parent under none, even with a dev agent recorded", async () => {
    // Arrange
    const id = oldSession();
    await createAppSettingsRepository(ctx.db).write("devAgents", { [rootKeyOf(root)]: { sessionId: DEV_AGENT_ID, predecessors: [] } });

    // Act
    await recreate(id).expect(201);

    // Assert
    expect(await ctx.db.select().from(sessionParents)).toEqual([]);
  });

  // sessions-live FR-182: the old one's effort, none when Selo Ops does not offer its level or the export gives none.
  it.each([
    ["xhigh", "xhigh"],
    ["turbo", undefined],
    [null, undefined],
  ])("starts from an effort of %s on %s", async (old, effort) => {
    // Act
    await recreate(oldSession({ effort: old })).expect(201);

    // Assert
    expect(ctx.launches.map((l) => l.effort)).toEqual([effort]);
  });

  it("gives no model when the old one's family is unknown", async () => {
    // Arrange
    const id = oldSession({ model: "some-other-model", permissionMode: "default" });

    // Act
    await recreate(id).expect(201);

    // Assert
    expect(ctx.launches[0]?.isAutoMode).toBe(false);
    expect(ctx.launches[0]?.model).toBe(await createAppSettingsRepository(ctx.db).sessionModel());
  });

  it("refuses an orchestrator, archiving nothing and starting nothing", async () => {
    // Arrange
    const id = oldSession();
    await ctx.db.insert(sessionOrchestrators).values({ sessionId: id, request: "Orchestre", launchedAt: ctx.clock.now() });

    // Act
    const res = await recreate(id);

    // Assert
    expect(res.status).toBe(409);
    expect((res.body as ProblemDetails).code).toBe("not_recreatable");
    expect(ctx.launches).toHaveLength(0);
    expect(await archived()).toEqual([]);
  });

  it("refuses an archived session", async () => {
    // Arrange
    const id = oldSession();
    await request(ctx.app).put(`/v1/sessions/${id}/archive`).expect(204);

    // Act
    const res = await recreate(id);

    // Assert
    expect(res.status).toBe(409);
    expect((res.body as ProblemDetails).code).toBe("not_recreatable");
  });

  it("refuses a session whose transcript holds no prompt and whose request is cut, archiving nothing", async () => {
    // Arrange
    const id = oldSession({ current: buildRun({ request: "x".repeat(200) }) }, [claude("Rien.")]);

    // Act
    const res = await recreate(id);

    // Assert
    expect(res.status).toBe(409);
    expect((res.body as ProblemDetails).code).toBe("first_prompt_unreadable");
    expect(await archived()).toEqual([]);
  });

  it("refuses a session whose first message is Selo Ops' own, never its later reply", async () => {
    // Arrange
    const id = oldSession({ current: buildRun({ request: "x".repeat(200) }) }, [person(SELO_OPS_PROMPT), claude("Fait."), person("oui")]);

    // Act
    const res = await recreate(id);

    // Assert
    expect(res.status).toBe(409);
    expect((res.body as ProblemDetails).code).toBe("first_prompt_unreadable");
    expect(await archived()).toEqual([]);
  });

  it("starts the export's request when the transcript holds no prompt and the request is whole", async () => {
    // Arrange
    const id = oldSession({ current: buildRun({ request: "Ajoute un tag" }) }, [claude("Rien.")]);

    // Act
    await recreate(id).expect(201);

    // Assert
    expect(ctx.launches[0]?.command).toBe("Ajoute un tag");
  });

  it("archives nothing while « Lancer les sessions en CLI » is off", async () => {
    // Arrange
    const id = oldSession();
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: false } }).expect(200);

    // Act
    const res = await recreate(id);

    // Assert
    expect(res.status).toBe(409);
    expect((res.body as ProblemDetails).code).toBe("cli_launch_off");
    expect(await archived()).toEqual([]);
  });

  it("refuses a first prompt no launch would take, archiving nothing", async () => {
    // Arrange
    const id = oldSession({}, [person("x".repeat(20_001))]);

    // Act
    const res = await recreate(id);

    // Assert
    expect(res.status).toBe(409);
    expect((res.body as ProblemDetails).code).toBe("first_prompt_unreadable");
    expect(await archived()).toEqual([]);
  });

  it("leaves the old session archived when Claude Code fails to start the new one", async () => {
    // Arrange
    const id = oldSession();
    ctx.answerLaunch(() => Promise.reject(new LaunchError("launch-failed", "Not logged in")));

    // Act
    const res = await recreate(id);

    // Assert
    expect(res.status).toBe(502);
    expect((res.body as ProblemDetails).code).toBe("launch_failed");
    expect(await archived()).toEqual([id]);
  });

  it("archives and starts nothing when the old CLI session's stop fails", async () => {
    // Arrange
    const id = oldSession({ status: "live", current: buildRun({ phase: "working" }) });
    ctx.seed.status(buildStatusFile({ sessionId: id, kind: "bg", entrypoint: "cli", jobId: "8a34d51d" }));
    ctx.answerStop(() => Promise.reject(new StopError("stop-failed", "No background session 8a34d51d")));

    // Act
    const res = await recreate(id);

    // Assert
    expect(res.status).toBe(502);
    expect((res.body as ProblemDetails).code).toBe("stop_failed");
    expect(await archived()).toEqual([]);
    expect(ctx.launches).toHaveLength(0);
  });

  it("refuses a second recreation of the same session while the first runs", async () => {
    // Arrange
    const id = oldSession();
    let finish: (job: BackgroundJob) => void = () => undefined;
    ctx.answerLaunch(() => new Promise<BackgroundJob>((resolve) => (finish = resolve)));

    // Act
    const first = recreate(id).then((r) => r);
    await vi.waitFor(() => expect(ctx.launches).toHaveLength(1));
    const second = await recreate(id);
    finish({ id: "bg-1", sessionId: LAUNCHED_SESSION_ID });
    const firstRes = await first;

    // Assert
    expect(second.status).toBe(409);
    expect((second.body as ProblemDetails).code).toBe("recreate_in_progress");
    expect(firstRes.status).toBe(201);
    expect(ctx.launches).toHaveLength(1);
  });

  it("reruns its first prompt alone with mode rerun, asking it nothing", async () => {
    // Arrange
    const id = oldSession();

    // Act
    await recreate(id, { mode: "rerun" }).expect(201);

    // Assert
    expect(ctx.resumes).toHaveLength(0);
    expect(ctx.launches[0]?.command).toBe("/selo-flow:fastlane Ajoute un tag --worktree tag --questions none");
    expect(await archived()).toEqual([id]);
  });

  describe("mode continue (sessions-live FR-184, `session` BR-80)", () => {
    const linesOf = (first: string) => [person(first), claude("Fait."), person("et le test ?")];
    // An old session whose turn ended; its reply writes `reply` (or those lines) after its prompt in a new run that ended
    // (`turn` overrides the file then).
    const continuable = (reply: string | unknown[] | null, turn: Parameters<typeof buildSessionFile>[0] = {}, overrides: Parameters<typeof buildSessionFile>[0] = {}, first = FIRST_PROMPT) => {
      const LINES = linesOf(first);
      const file = buildSessionFile({ root, status: "ended", model: "claude-sonnet-4-6", permissionMode: "auto", current: buildRun({ phase: "turn-ended" }), ...overrides });
      ctx.seed.session({ ...file, transcriptPath: ctx.seed.transcript("old-folder", file.sessionId, LINES) });
      const archivedAtReply: string[][] = [];
      ctx.answerResume(async (input) => {
        archivedAtReply.push(await archived());
        if (reply !== null) {
          const transcriptPath = ctx.seed.transcript("old-folder", file.sessionId, [...LINES, person(input.prompt), ...(typeof reply === "string" ? [claude(reply, "msg_2")] : reply)]);
          ctx.seed.session({ ...file, transcriptPath, current: buildRun({ phase: "turn-ended", updatedAt: "2099-01-01T00:00:00.000Z" }), ...turn });
        }
        return { id: "bg-2", sessionId: file.sessionId };
      });
      return { id: file.sessionId, archivedAtReply };
    };

    it("asks the handover, then archives and starts the first prompt with it before its options", async () => {
      // Arrange
      const { id, archivedAtReply } = continuable(HANDOVER);
      await ctx.db.insert(sessionParents).values({ sessionId: id, parentId: PARENT_ID, how: "named", linkedAt: ctx.clock.now() });
      await ctx.db.insert(sessionNames).values({ sessionId: id, name: "Tags", updatedAt: ctx.clock.now() });

      // Act
      const res = await recreate(id, { mode: "continue" });

      // Assert
      expect(res.status).toBe(201);
      expect(ctx.resumes).toHaveLength(1);
      expect(ctx.resumes[0]?.prompt.startsWith(HANDOVER_TITLE)).toBe(true);
      expect(archivedAtReply).toEqual([[]]);
      expect(await archived()).toEqual([id]);
      expect(ctx.launches[0]).toMatchObject({
        cwd: root,
        command: `/selo-flow:fastlane Ajoute un tag\n\nThe handover of session ${id}, which this session replaces: resume its work from it.\n\n${HANDOVER}\n\n--worktree tag --questions none`,
        isAutoMode: true,
        model: "sonnet",
      });
      expect((await ctx.db.select().from(sessionParents)).find((p) => p.sessionId === LAUNCHED_SESSION_ID)).toMatchObject({ parentId: PARENT_ID, how: "named" });
      expect((await ctx.db.select().from(sessionNames)).find((n) => n.sessionId === LAUNCHED_SESSION_ID)?.name).toBe("Tags");
    });

    it("copies the old session's note to the new one, never into its first prompt (`session` BR-21)", async () => {
      // Arrange
      const { id } = continuable(HANDOVER);
      await ctx.db.insert(sessionNotes).values({ sessionId: id, text: "NE PAS MERGE", updatedAt: ctx.clock.now() });

      // Act
      await recreate(id, { mode: "continue" }).expect(201);

      // Assert
      expect((await ctx.db.select().from(sessionNotes)).find((n) => n.sessionId === LAUNCHED_SESSION_ID)?.text).toBe("NE PAS MERGE");
      expect(`${ctx.resumes[0]?.prompt}${ctx.launches[0]?.command}`).not.toContain("NE PAS MERGE");
    });

    it("never takes the handover's request as the old session's request", async () => {
      // Arrange
      const { id } = continuable(null);
      const file = buildSessionFile({ root, status: "ended", runs: [buildRun({ phase: "turn-ended", request: "Ajoute un tag" })], current: buildRun({ phase: "turn-ended", request: `${HANDOVER_TITLE}\n\nRequest x.` }) });
      ctx.seed.session({ ...file, sessionId: id });

      // Act
      const res = await request(ctx.app).get(`/v1/sessions/${id}`);

      // Assert
      expect((res.body as { request: string }).request).toBe("Ajoute un tag");
    });

    it("cuts a handover over 10 000 characters, naming the old session", async () => {
      // Arrange
      const { id } = continuable(`${HANDOVER}\n${"x".repeat(12_000)}`);

      // Act
      await recreate(id, { mode: "continue" }).expect(201);

      // Assert
      const command = ctx.launches[0]?.command ?? "";
      expect(command).toContain(`The handover is cut: read it whole in session ${id}'s last reply`);
      expect(command.endsWith("--worktree tag --questions none")).toBe(true);
      expect(command.length).toBeLessThan(FIRST_PROMPT.length + 10_100);
      expect(argLengthOf(command)).toBeLessThanOrEqual(FIRST_PROMPT_MAX);
    });

    it("keeps the cut within the first prompt's size beside a long first prompt full of quotes", async () => {
      // Arrange
      const { id } = continuable(`${HANDOVER}\n${"x".repeat(12_000)}`, {}, {}, FIRST_PROMPT.replace("Ajoute un tag", `Ajoute un tag ${'"'.repeat(9_500)}`));

      // Act
      await recreate(id, { mode: "continue" }).expect(201);

      // Assert
      const command = ctx.launches[0]?.command ?? "";
      expect(command).toContain(`The handover is cut: read it whole in session ${id}'s last reply`);
      expect(command).toContain("### Decisions");
      expect(command.endsWith("--worktree tag --questions none")).toBe(true);
      expect(argLengthOf(command)).toBeLessThanOrEqual(FIRST_PROMPT_MAX);
    });

    it("refuses a first prompt leaving no room for the handover, asking nothing (handover_no_room)", async () => {
      // Arrange
      const { id } = continuable(HANDOVER, {}, {}, FIRST_PROMPT.replace("Ajoute un tag", `Ajoute un tag ${'"'.repeat(13_500)}`));

      // Act
      const res = await recreate(id, { mode: "continue" });

      // Assert
      expect(res.status).toBe(409);
      expect((res.body as ProblemDetails).code).toBe("handover_no_room");
      expect(ctx.resumes).toHaveLength(0);
      expect(await archived()).toEqual([]);
    });

    it("reads the handover's turn alone, not a turn a queued message started after it", async () => {
      // Arrange
      const { id } = continuable([claude(HANDOVER, "msg_2"), person("et la doc ?"), claude("Doc faite.", "msg_3")]);

      // Act
      await recreate(id, { mode: "continue" }).expect(201);

      // Assert
      expect(ctx.launches[0]?.command).toContain(HANDOVER);
    });

    it("reads again while the turn's end shows before its text", async () => {
      // Arrange
      const { id } = continuable([]);

      // Act
      const pending = recreate(id, { mode: "continue" }).then((r) => r);
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
      await new Promise((resolve) => setTimeout(resolve, 50));
      ctx.seed.transcript("old-folder", id, [...linesOf(FIRST_PROMPT), person(ctx.resumes[0]?.prompt ?? ""), claude(HANDOVER, "msg_2")]);
      const res = await pending;

      // Assert
      expect(res.status).toBe(201);
      expect(ctx.launches[0]?.command).toContain(HANDOVER);
    });

    it.each([
      ["a reply without the handover", "Je ne peux pas écrire de passation."],
      ["a malformed handover", "## Handover\n### Decisions\nTags en minuscules."],
    ])("archives and starts nothing on %s (handover_missing)", async (_, reply) => {
      // Arrange
      const { id } = continuable(reply);

      // Act
      const res = await recreate(id, { mode: "continue" });

      // Assert
      expect(res.status).toBe(409);
      expect((res.body as ProblemDetails).code).toBe("handover_missing");
      expect(await archived()).toEqual([]);
      expect(ctx.launches).toHaveLength(0);
    });

    it("archives and starts nothing when the turn ends on a question (handover_missing)", async () => {
      // Arrange
      const { id } = continuable(HANDOVER, { status: "live", current: buildRun({ phase: "awaiting-answer", updatedAt: "2099-01-01T00:00:00.000Z" }) });
      ctx.seed.pending(buildPendingFile({ sessionId: id, waitUntil: "2099-01-01T00:00:00.000Z" }));

      // Act
      const res = await recreate(id, { mode: "continue" });

      // Assert
      expect(res.status).toBe(409);
      expect((res.body as ProblemDetails).code).toBe("handover_missing");
      expect(await archived()).toEqual([]);
    });

    it("archives and starts nothing when no turn ends within 5 minutes (handover_timeout)", async () => {
      // Arrange
      const { id } = continuable(null);

      // Act
      const pending = recreate(id, { mode: "continue" }).then((r) => r);
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
      ctx.clock.set(new Date(ctx.clock.now().getTime() + 5 * 60_000).toISOString());
      const res = await pending;

      // Assert
      expect(res.status).toBe(409);
      expect((res.body as ProblemDetails).code).toBe("handover_timeout");
      expect(await archived()).toEqual([]);
      expect(ctx.launches).toHaveLength(0);
    });

    it("archives and starts nothing when the session still works at the deadline, its prompt shown (handover_timeout)", async () => {
      // Arrange
      const { id } = continuable("Je regarde…", { status: "live", current: buildRun({ phase: "working", updatedAt: "2099-01-01T00:00:00.000Z" }) });

      // Act
      const pending = recreate(id, { mode: "continue" }).then((r) => r);
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
      await new Promise((resolve) => setTimeout(resolve, 50));
      ctx.clock.set(new Date(ctx.clock.now().getTime() + 5 * 60_000).toISOString());
      const res = await pending;

      // Assert
      expect(res.status).toBe(409);
      expect((res.body as ProblemDetails).code).toBe("handover_timeout");
      expect(await archived()).toEqual([]);
      expect(ctx.launches).toHaveLength(0);
    });

    it.each([
      ["at work", "working", { status: "live" as const, current: buildRun({ phase: "working" }) }, null],
      ["waiting on a question", "waiting", { status: "live" as const, current: buildRun({ phase: "awaiting-answer" }) }, buildPendingFile()],
      ["waiting on a permission", "waiting", { status: "live" as const, current: buildRun({ phase: "turn-ended" }) }, buildPendingFile({ kind: "permission", questions: undefined, toolName: "Bash", summary: "npm test" })],
    ])("refuses a session %s with its reason, asking nothing (not_resumable)", async (_, reason, overrides, wait) => {
      // Arrange
      const { id } = continuable(HANDOVER, {}, overrides);
      if (wait !== null) ctx.seed.pending({ ...wait, sessionId: id });

      // Act
      const res = await recreate(id, { mode: "continue" });

      // Assert
      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({ code: "not_resumable", detail: reason });
      expect(ctx.resumes).toHaveLength(0);
      expect(await archived()).toEqual([]);
    });

    it("refuses a closed session whose folder is gone, asking nothing (not_resumable)", async () => {
      // Arrange
      const gone = `${root}/.claude/worktrees/gone`;
      ctx.seed.project(buildProjectFile({ root: gone, repo: `${root}/.git`, branch: "gone" }));
      const { id } = continuable(HANDOVER, {}, { root: gone });

      // Act
      const res = await recreate(id, { mode: "continue" });

      // Assert
      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({ code: "not_resumable", detail: "gone" });
      expect(ctx.resumes).toHaveLength(0);
      expect(await archived()).toEqual([]);
    });

    it("refuses a session held outside the background, asking nothing (not_resumable)", async () => {
      // Arrange
      const { id } = continuable(HANDOVER, {}, { status: "live" });
      ctx.seed.running(buildRunningStatusFile({ sessionId: id, kind: "interactive", jobId: null, status: "idle" }));

      // Act
      const res = await recreate(id, { mode: "continue" });

      // Assert
      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({ code: "not_resumable", detail: "held" });
      expect(ctx.resumes).toHaveLength(0);
    });

    it("asks nothing while « Lancer les sessions en CLI » is off", async () => {
      // Arrange
      const { id } = continuable(HANDOVER);
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: false } }).expect(200);

      // Act
      const res = await recreate(id, { mode: "continue" });

      // Assert
      expect((res.body as ProblemDetails).code).toBe("cli_launch_off");
      expect(ctx.resumes).toHaveLength(0);
    });
  });

  it("returns 404 for an unknown session", async () => {
    // Act
    const res = await recreate("00000000-0000-4000-8000-999999999999");

    // Assert
    expect(res.status).toBe(404);
  });

  it("archives nothing while the quota holds, and goes on the person's « lancer quand même »", async () => {
    // Arrange
    const id = oldSession();
    // Past the usage service's 5-minute cache of the earlier tests' reads; last, since the service keeps these quotas.
    ctx.clock.set("2027-01-01T00:00:00.000Z");
    ctx.answerUsage(() => Promise.resolve({ fiveHour: { utilization: 95, resetsAt: "2099-01-01T00:00:00.000Z" }, sevenDay: null }));

    // Act
    const held = await recreate(id);
    const heldContinue = await recreate(id, { mode: "continue" });
    const forced = await recreate(id, { isQuotaOverride: true });

    // Assert
    expect(held.status).toBe(409);
    expect((held.body as ProblemDetails).code).toBe("quota_near");
    expect((heldContinue.body as ProblemDetails).code).toBe("quota_near");
    expect(ctx.resumes).toHaveLength(0);
    expect(forced.status).toBe(201);
    expect(await archived()).toEqual([id]);
  });
});
