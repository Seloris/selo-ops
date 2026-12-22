import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { type BackgroundJob, LaunchError } from "../../src/features/launches/launches.launcher.js";
import { launchedSessionSchema } from "../../src/features/launches/launches.schema.js";
import { pluginVersionsSchema } from "../../src/features/plugin-versions/plugin-versions.schema.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildProjectFile, buildRun, buildRunningStatusFile, buildSessionFile, rootKeyOf } from "../factories.js";
import { createTestContext, LAUNCHED_SESSION_ID } from "../setup.js";

// `project` BR-44: a project « En retard » brought up to date by a session of its main checkout, a fake launcher starting it.

const slash = (path: string) => path.replace(/\\/g, "/");
const SECOND_ID = "7e3a5c10-4d7c-4e28-b6f1-2a8c0d9e7f53";
const LANDING_ID = "6d2f8a14-3b7c-4e95-a0d1-c8e4b2f7a936";

describe("POST /v1/projects/{id}/selo-update", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let root: string;
  let id: string;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  // The app's 5-minute usage cache lives for the whole file: each test reads on a day of its own.
  let day = 0;
  beforeEach(async () => {
    await ctx.reset();
    day += 1;
    ctx.clock.set(`2026-01-${String(day).padStart(2, "0")}T00:00:00.000Z`);
    seedReference("3.24.0");
    install({ scope: "user", version: "3.24.0" });
    root = seedProject("ledger-api", "3.10.0");
    id = rootKeyOf(root);
    await cli(true);
  });

  const write = (path: string, data: unknown) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, typeof data === "string" ? data : JSON.stringify(data));
  };
  const cli = (isOn: boolean) => request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: isOn } }).expect(200);
  const seedReference = (version: string) => {
    const reference = slash(ctx.code.repo("selo-ops"));
    write(join(reference, ".claude-plugin", "marketplace.json"), { name: "selo", plugins: [{ name: "selo-flow", source: "./plugins/selo-flow" }] });
    write(join(reference, "plugins", "selo-flow", ".claude-plugin", "plugin.json"), { name: "selo-flow", version });
    ctx.seed.project(buildProjectFile({ root: reference, manifest: { name: "selo-ops", selo: version } }));
  };
  const install = (...entries: { scope: string; version: string; projectPath?: string }[]) =>
    ctx.seed.plugins(JSON.stringify({ plugins: { "selo-flow@selo": entries.map((e) => ({ installPath: `/cache/${e.version}`, ...e })) } }));
  const seedProject = (name: string, selo: string | null) => {
    const folder = slash(ctx.code.repo(name));
    ctx.seed.project(buildProjectFile({ root: folder, baseBranch: "main", manifest: { name: `${name}-manifest`, selo } }));
    return folder;
  };
  const update = (project = id, body: object = { isAutoMode: false }) => request(ctx.app).post(`/v1/projects/${project}/selo-update`).send(body);
  const refusalOf = (res: request.Response) => [res.status, (res.body as ProblemDetails).code];
  const answer = (sessionId: string | null) => ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-1234", sessionId }));
  const updateSessionIds = async () => {
    const res = await request(ctx.app).get("/v1/plugin-versions").expect(200);
    const behind = pluginVersionsSchema.parse(res.body).plugins.find((p) => p.name === "selo-flow")?.projects?.behind ?? [];
    return Object.fromEntries(behind.map((p) => [p.name, p.updateSessionId]));
  };

  it("starts one session of the main checkout on the setup update, and gives it with the project behind", async () => {
    // Arrange
    ctx.seed.project(buildProjectFile({ root: slash(ctx.code.worktree(root, "wt", "claude/x")), repo: `${root}/.git`, branch: "claude/x" }));
    const before = await updateSessionIds();

    // Act
    const res = await update(id, { isAutoMode: true });

    // Assert
    expect(res.status).toBe(201);
    expect(launchedSessionSchema.parse(res.body)).toEqual({ id: "bg-1234", sessionId: LAUNCHED_SESSION_ID, name: "ledger-api · mise à jour selo", folder: root });
    expect(ctx.launches).toEqual([{ cwd: root, name: "ledger-api · mise à jour selo", command: "/selo-flow:setup update", isAutoMode: true, model: "opus" }]);
    expect(before).toEqual({ "ledger-api-manifest": null });
    expect(await updateSessionIds()).toEqual({ "ledger-api-manifest": LAUNCHED_SESSION_ID });
    const { sessions } = (await request(ctx.app).get("/v1/sessions").expect(200)).body as { sessions: { id: string; request: string }[] };
    expect(sessions.find((s) => s.id === LAUNCHED_SESSION_ID)?.request).toBe("mise à jour selo");
  });

  it("starts a detached project's in its checkout with the same command", async () => {
    // Arrange
    write(join(root, ".selo", "selo.yaml"), "selo: 3.10.0\nname: ledger-api\n");

    // Act
    const res = await update();

    // Assert
    expect(res.status).toBe(201);
    expect(ctx.launches.map((l) => [l.cwd, l.command])).toEqual([[root, "/selo-flow:setup update"]]);
  });

  it("refuses an unknown project and an invalid body", async () => {
    expect((await update("nowhere")).status).toBe(404);
    expect((await update(id, {})).status).toBe(400);
    expect((await update(id, { isAutoMode: false, command: "/x" })).status).toBe(400);
    expect(ctx.launches).toEqual([]);
  });

  it.each([
    ["up to date", "3.24.0"],
    ["newer", "3.25.0"],
    ["of unknown version", null],
  ])("refuses a project %s with 409 not_behind", async (_, version) => {
    // Arrange
    const other = rootKeyOf(seedProject("atelier-web", version));

    // Act, Assert
    expect(refusalOf(await update(other))).toEqual([409, "not_behind"]);
    expect(ctx.launches).toEqual([]);
  });

  it.each([
    ["the project's version", [{ scope: "user", version: "3.10.0" }]],
    ["an older version", [{ scope: "user", version: "3.9.0" }]],
    ["no version", []],
  ])("refuses with 409 plugin_not_newer while the installed selo-flow is %s", async (_, entries) => {
    // Arrange
    install(...entries);

    // Act, Assert
    expect(refusalOf(await update())).toEqual([409, "plugin_not_newer"]);
    expect(ctx.launches).toEqual([]);
  });

  it("compares the version installed for the project, not another project's", async () => {
    // Arrange
    install({ scope: "project", version: "3.24.0", projectPath: "C:/code/elsewhere" }, { scope: "user", version: "3.10.0" });

    // Act, Assert
    expect(refusalOf(await update())).toEqual([409, "plugin_not_newer"]);
  });

  it("refuses while « Lancer les sessions en CLI » is off", async () => {
    // Arrange
    await cli(false);

    // Act, Assert
    expect(refusalOf(await update())).toEqual([409, "cli_launch_off"]);
    expect(ctx.launches).toEqual([]);
  });

  it("refuses near the quota unless the person overrides it", async () => {
    // Arrange
    ctx.answerUsage(() => Promise.resolve({ fiveHour: { utilization: 95, resetsAt: new Date(ctx.clock.now().getTime() + 3_600_000).toISOString() }, sevenDay: null }));

    // Act
    const held = await update();
    const overridden = await update(id, { isAutoMode: false, isQuotaOverride: true });

    // Assert
    expect(refusalOf(held)).toEqual([409, "quota_near"]);
    expect(overridden.status).toBe(201);
  });

  it("refuses while a landing session of the project starts or runs", async () => {
    // Arrange
    const path = `${root}/.claude/worktrees/tags`;
    write(join(root, ".git", "worktrees", "tags", "gitdir"), `${path}/.git\n`);
    write(join(root, ".git", "selo", "landings", "tags.json"), { worktree: "tags", path, branch: "tags", baseBranch: "main", sha: "a1b2c3d", subject: "feat(home): tags", readyAt: "2026-11-20T10:00:00.000Z", status: "ready" });
    let finish: (job: BackgroundJob) => void = () => {};
    ctx.answerLaunch(() => new Promise<BackgroundJob>((resolve) => (finish = resolve)));
    const landing = request(ctx.app).post(`/v1/projects/${id}/landings/tags/launch`).then((res) => res);
    await vi.waitFor(() => expect(ctx.launches).toHaveLength(1));

    // Act
    const starting = await update();
    finish({ id: "bg-land", sessionId: LANDING_ID });
    expect((await landing).status).toBe(201);
    const running = await update();

    // Assert
    expect(refusalOf(starting)).toEqual([409, "landing_running"]);
    expect(refusalOf(running)).toEqual([409, "landing_running"]);
    expect(ctx.launches).toHaveLength(1);
  });

  it("starts one session for two clicks at once, the second refused with 409 update_running", async () => {
    // Arrange
    let finish: (job: BackgroundJob) => void = () => {};
    ctx.answerLaunch(() => new Promise<BackgroundJob>((resolve) => (finish = resolve)));

    // Act
    const first = update().then((res) => res);
    const second = await vi.waitFor(async () => {
      expect(ctx.launches).toHaveLength(1);
      return update();
    });
    finish({ id: "bg-1234", sessionId: LAUNCHED_SESSION_ID });

    // Assert
    expect(refusalOf(second)).toEqual([409, "update_running"]);
    expect((await first).status).toBe(201);
    expect(refusalOf(await update())).toEqual([409, "update_running"]);
    expect(ctx.launches).toHaveLength(1);
  });

  it("keeps both sessions of two projects started at once", async () => {
    // Arrange
    const other = rootKeyOf(seedProject("atelier-web", "3.10.0"));
    const ids = [LAUNCHED_SESSION_ID, SECOND_ID];
    ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: `bg-${String(ids.length)}`, sessionId: ids.pop() ?? null }));

    // Act
    const [one, two] = await Promise.all([update(), update(other)]);

    // Assert
    expect([one.status, two.status]).toEqual([201, 201]);
    expect(Object.values(await updateSessionIds()).sort()).toEqual([LAUNCHED_SESSION_ID, SECOND_ID].sort());
  });

  it("refuses while the update session still waits on the person, the project already at the new version included", async () => {
    // Arrange
    await update().expect(201);
    ctx.seed.session(buildSessionFile({ sessionId: LAUNCHED_SESSION_ID, root, current: buildRun({ phase: "awaiting-commit" }) }));
    const open = await updateSessionIds();
    const behind = await update();
    ctx.seed.project(buildProjectFile({ root, baseBranch: "main", manifest: { name: "ledger-api", selo: "3.24.0" } }));

    // Act, Assert
    expect(open).toEqual({ "ledger-api-manifest": LAUNCHED_SESSION_ID });
    expect(refusalOf(behind)).toEqual([409, "update_running"]);
    expect(refusalOf(await update())).toEqual([409, "update_running"]);
  });

  it("refuses while the update session's turn ended with its process alive", async () => {
    // Arrange
    await update().expect(201);
    ctx.seed.session(buildSessionFile({ sessionId: LAUNCHED_SESSION_ID, root, current: buildRun({ phase: "turn-ended" }) }));
    ctx.seed.running(buildRunningStatusFile({ sessionId: LAUNCHED_SESSION_ID, kind: "bg", jobId: "bg-1234", status: "idle" }));

    // Act, Assert
    expect(refusalOf(await update())).toEqual([409, "update_running"]);
  });

  it.each([
    ["job done", { current: buildRun({ phase: "job-done" }) }],
    ["its turn ended with no live process", { current: buildRun({ phase: "turn-ended" }) }],
    ["closed", { status: "ended" as const }],
  ])("starts a new one once the update session is over: %s", async (_, file) => {
    // Arrange
    await update().expect(201);
    ctx.seed.session(buildSessionFile({ sessionId: LAUNCHED_SESSION_ID, root, ...file }));
    const over = await updateSessionIds();
    answer(SECOND_ID);

    // Act
    const res = await update();

    // Assert
    expect(over).toEqual({ "ledger-api-manifest": null });
    expect(res.status).toBe(201);
    expect(await updateSessionIds()).toEqual({ "ledger-api-manifest": SECOND_ID });
  });

  it("starts a new one once the person archived or stopped the update session", async () => {
    // Arrange
    await update().expect(201);
    ctx.seed.session(buildSessionFile({ sessionId: LAUNCHED_SESSION_ID, root }));
    ctx.seed.running(buildRunningStatusFile({ sessionId: LAUNCHED_SESSION_ID, kind: "bg", jobId: "bg-1234", status: "idle" }));
    await request(ctx.app).post(`/v1/sessions/${LAUNCHED_SESSION_ID}/stop`).expect(204);
    answer(SECOND_ID);

    // Act
    const afterStop = await update();
    ctx.seed.session(buildSessionFile({ sessionId: SECOND_ID, root, current: buildRun({ phase: "job-done" }) }));
    await request(ctx.app).put(`/v1/sessions/${SECOND_ID}/archive`).expect(204);
    const afterArchive = await update();

    // Assert
    expect(afterStop.status).toBe(201);
    expect(afterArchive.status).toBe(201);
  });

  it("keeps nothing of a launch that failed, so that it can be tried again", async () => {
    // Arrange
    ctx.answerLaunch(() => Promise.reject(new LaunchError("launch-failed", "Not logged in")));

    // Act
    const failed = await update();
    const kept = await updateSessionIds();
    answer(LAUNCHED_SESSION_ID);
    const again = await update();

    // Assert
    expect(refusalOf(failed)).toEqual([502, "launch_failed"]);
    expect(kept).toEqual({ "ledger-api-manifest": null });
    expect(again.status).toBe(201);
  });
});
