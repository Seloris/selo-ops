import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { LaunchError, type BackgroundJob } from "../../src/features/launches/launches.launcher.js";
import { StopError } from "../../src/features/sessions/sessions.stopper.js";
import { EVENTS_TITLE } from "../../src/features/sessions/sessions.orchestrators.js";
import { sessionArchives, sessionNames, sessionOrchestrators, sessionParents } from "../../src/features/sessions/sessions.table.js";
import { createAppSettingsRepository } from "../../src/features/settings/settings.repository.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildProjectFile, buildRun, buildSessionFile, buildStatusFile, rootKeyOf } from "../factories.js";
import { createTestContext, LAUNCHED_SESSION_ID } from "../setup.js";

// sessions-live FR-182: a session recreated on the current plugins, its first prompt, options and parent kept, the old one
// archived (a fake launcher here, never `claude`).

const slash = (path: string) => path.replace(/\\/g, "/");
const PARENT_ID = "7d2c9e41-3a5b-4f80-9c16-b0e4a8d2f357";
const DEV_AGENT_ID = "3b9e2f71-5c4d-4a86-8e10-d6a2c4f8b913";

const person = (text: string) => ({ type: "user", timestamp: "2026-11-17T09:00:00.000Z", message: { role: "user", content: text } });
const claude = (text: string) => ({ type: "assistant", timestamp: "2026-11-17T09:01:00.000Z", message: { id: "msg_1", model: "claude-opus-5-5", role: "assistant", content: [{ type: "text", text }], stop_reason: "end_turn" } });
const SELO_OPS_PROMPT = `${EVENTS_TITLE}\n\nUne session enfant est « Job done ».`;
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
    const forced = await recreate(id, { isQuotaOverride: true });

    // Assert
    expect(held.status).toBe(409);
    expect((held.body as ProblemDetails).code).toBe("quota_near");
    expect(forced.status).toBe(201);
    expect(await archived()).toEqual([id]);
  });
});
