import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { BackgroundJob } from "../../src/features/launches/launches.launcher.js";
import { createSessionLinkRepository } from "../../src/features/sessions/sessions.repository.js";
import { queuedRepliesResponseSchema } from "../../src/features/sessions/sessions.schema.js";
import { usageAnswerSchema, type UsageQuotas } from "../../src/features/usage/usage.schema.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildProjectFile, buildRun, buildRunningStatusFile, buildSessionFile, rootKeyOf } from "../factories.js";
import { createTestContext } from "../setup.js";

// `session` BR-68, `settings` BR-19: near « Seuil de quota », Selo Ops starts nothing on its own (a fake launcher and a
// fake usage reader here, never `claude` nor Claude).

const slash = (path: string) => path.replace(/\\/g, "/");
const JOB_ID = "8a34d51d";

describe("the quota guard", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext({ replyStopPoll: { intervalMs: 10, attempts: 5 } });
  });

  // The app, and its 5-minute usage cache, live for the whole file: each test reads on a day of its own, and answers its
  // own quotas (the service keeps the last ones read).
  let day = 0;
  beforeEach(async () => {
    await ctx.reset();
    day += 1;
    ctx.clock.set(`2026-01-${String(day).padStart(2, "0")}T00:00:00.000Z`);
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
  });

  const inHours = (hours: number) => new Date(ctx.clock.now().getTime() + hours * 3_600_000).toISOString();
  const answer = (quotas: UsageQuotas) => ctx.answerUsage(() => Promise.resolve(quotas));
  const usage = async () => usageAnswerSchema.parse((await request(ctx.app).get("/v1/usage").expect(200)).body);
  const seedProject = () => {
    const root = slash(ctx.code.repo("ledger-api"));
    ctx.seed.project(buildProjectFile({ root }));
    return { root, id: rootKeyOf(root) };
  };
  const launch = (id: string, body: object) => request(ctx.app).post(`/v1/projects/${id}/sessions`).send({ command: "/selo-flow:pilot Ajoute un tag", title: "Ajoute un tag", isAutoMode: false, ...body });

  it("holds from the threshold on, 90 % by default, on the window resetting last", async () => {
    // Arrange
    answer({ fiveHour: { utilization: 95, resetsAt: inHours(2) }, sevenDay: { utilization: 90, resetsAt: inHours(48) } });

    // Act
    const held = await usage();

    // Assert
    expect(held.hold).toEqual({ window: "sevenDay", utilization: 90, resetsAt: inHours(48) });
  });

  it("holds nothing below the threshold, nor while usage is unknown, and follows « Seuil de quota »", async () => {
    // Arrange
    answer({ fiveHour: { utilization: 89, resetsAt: inHours(2) }, sevenDay: null });

    // Act
    const below = await usage();
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { quotaThreshold: 80 } }).expect(200);
    const lowered = await usage();

    // Assert
    expect(below.hold).toBeNull();
    expect(lowered.hold).toEqual({ window: "fiveHour", utilization: 89, resetsAt: inHours(2) });
  });

  it("holds nothing while both windows are unknown", async () => {
    // Arrange
    answer({ fiveHour: null, sevenDay: null });
    // The service keeps the last quotas read: past their reset, none holds.
    ctx.clock.set(`2026-02-${String(day).padStart(2, "0")}T00:00:00.000Z`);

    // Act
    const unknown = await usage();

    // Assert
    expect(unknown.hold).toBeNull();
  });

  it("refuses a launch 409 quota_near with its window, and starts it on the person's « lancer quand même »", async () => {
    // Arrange
    const { root, id } = seedProject();
    answer({ fiveHour: { utilization: 93.4, resetsAt: inHours(1) }, sevenDay: { utilization: 20, resetsAt: inHours(100) } });

    // Act
    const held = await launch(id, { folder: root });
    const forced = await launch(id, { folder: root, isQuotaOverride: true });

    // Assert
    expect(held.status).toBe(409);
    expect(held.body as ProblemDetails).toMatchObject({ code: "quota_near", quota: { window: "fiveHour", utilization: 93.4, resetsAt: inHours(1) } });
    expect(forced.status).toBe(201);
    expect(ctx.launches).toHaveLength(1);
  });

  it("refuses a landing 409 quota_near, and starts it on the person's « lancer quand même »", async () => {
    // Arrange
    const { root, id } = seedProject();
    const name = "tag-filter";
    mkdirSync(join(root, ".git", "worktrees", name), { recursive: true });
    writeFileSync(join(root, ".git", "worktrees", name, "gitdir"), `${root}/.claude/worktrees/${name}/.git
`);
    ctx.seed.project(buildProjectFile({ root: `${root}/.claude/worktrees/${name}`, repo: `${root}/.git`, branch: name, baseBranch: "main", aheadCount: 1 }));
    const entry = { worktree: name, path: `${root}/.claude/worktrees/${name}`, branch: name, baseBranch: "main", sha: "a1b2c3d", subject: "feat(home): tag filter", body: "", files: ["src/a.ts"], changelog: null, blueprint: null, readyAt: "2026-01-01T10:00:00.000Z", status: "ready", reason: null };
    mkdirSync(join(root, ".git", "selo", "landings"), { recursive: true });
    writeFileSync(join(root, ".git", "selo", "landings", `${name}.json`), JSON.stringify(entry));
    ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-6d2f", sessionId: "6d2f8a14-3b7c-4e95-a0d1-c8e4b2f7a936" }));
    answer({ fiveHour: null, sevenDay: { utilization: 97, resetsAt: inHours(30) } });

    // Act
    const held = await request(ctx.app).post(`/v1/projects/${id}/landings/${name}/launch`);
    const forced = await request(ctx.app).post(`/v1/projects/${id}/landings/${name}/launch`).send({ isQuotaOverride: true });

    // Assert
    expect(held.status).toBe(409);
    expect(held.body as ProblemDetails).toMatchObject({ code: "quota_near", quota: { window: "sevenDay" } });
    expect(forced.status).toBe(201);
    expect(ctx.launches).toHaveLength(1);
  });

  it("refuses a research while held, writing nothing", async () => {
    // Arrange
    const { id } = seedProject();
    answer({ fiveHour: { utilization: 99, resetsAt: inHours(1) }, sevenDay: null });

    // Act
    const res = await request(ctx.app).post(`/v1/projects/${id}/research`).send({ text: "Pourquoi ce test échoue ?" });

    // Assert
    expect((res.body as ProblemDetails).code).toBe("quota_near");
    expect(ctx.launches).toEqual([]);
  });

  it("keeps a queued reply while held, and sends it once below", async () => {
    // Arrange
    const file = buildSessionFile({ current: buildRun({ phase: "working" }) });
    ctx.seed.session(file);
    await createSessionLinkRepository(ctx.db).saveMany([{ sessionId: file.sessionId, origin: "cli", jobId: JOB_ID, bridgeSessionId: null, desktopSessionId: null }]);
    ctx.seed.running(buildRunningStatusFile({ sessionId: file.sessionId, kind: "bg", jobId: JOB_ID, status: "busy" }));
    await request(ctx.app).post(`/v1/sessions/${file.sessionId}/queue`).send({ prompt: "Ajoute aussi un test" }).expect(201);
    ctx.clearStatus();
    const current = { ...file.current!, phase: "turn-ended" as const };
    ctx.seed.session({ ...file, current, runs: [current] });
    answer({ fiveHour: { utilization: 95, resetsAt: inHours(1) }, sevenDay: null });
    const watch = ctx.watch();

    // Act
    await watch.tick();
    const whileHeld = [...ctx.resumes];
    // Past the usage cache, the quota read again below the threshold.
    answer({ fiveHour: { utilization: 10, resetsAt: inHours(5) }, sevenDay: null });
    ctx.clock.set(inHours(0.1));
    await watch.tick();

    // Assert
    expect(whileHeld).toEqual([]);
    await vi.waitFor(async () => expect(queuedRepliesResponseSchema.parse((await request(ctx.app).get(`/v1/sessions/${file.sessionId}/queue`).expect(200)).body).items).toEqual([]));
    expect(ctx.resumes).toHaveLength(1);
  });
});
