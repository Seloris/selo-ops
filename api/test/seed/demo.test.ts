import { GUIDED_BACK, GUIDED_FRESH, GUIDED_RESUMING, LAUNCH_FAILED, LAUNCH_MERGED, LAUNCH_OPEN } from "../../src/seed/demo.guided.js";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/app.js";
import { migrateDatabase, openDatabase } from "../../src/db/client.js";
import { bugsResponseSchema } from "../../src/features/bugs/bugs.schema.js";
import { landedPrDetailSchema, landedPrsResponseSchema, prFilesResponseSchema, projectFileResponseSchema, projectsResponseSchema } from "../../src/features/projects/projects.schema.js";
import { pluginVersionsSchema } from "../../src/features/plugin-versions/plugin-versions.schema.js";
import { qaRunDetailSchema, qaRunsResponseSchema } from "../../src/features/qa/qa.schema.js";
import { sheetThreadSchema } from "../../src/features/question-sheets/question-sheets.discussions.schema.js";
import { questionSheetSchema } from "../../src/features/question-sheets/question-sheets.schema.js";
import { questionsResponseSchema } from "../../src/features/questions/questions.schema.js";
import { conversationSchema, fileDiffSchema, olderArchivedSchema, queuedRepliesResponseSchema, sessionSchema, sessionsListSchema, guidedReviewFileSchema } from "../../src/features/sessions/sessions.schema.js";
import { settingsSchema } from "../../src/features/settings/settings.schema.js";
import { statsResponseSchema } from "../../src/features/stats/stats.schema.js";
import { ticketsResponseSchema } from "../../src/features/tickets/tickets.schema.js";
import { todosResponseSchema } from "../../src/features/todos/todos.schema.js";
import { lifeSchema, notesResponseSchema } from "../../src/features/life/life.schema.js";
import { notificationsSchema } from "../../src/features/push/push.schema.js";
import { usageQuotasSchema } from "../../src/features/usage/usage.schema.js";
import { seedDemo } from "../../src/seed/demo.js";
import { createDemoEstimator } from "../../src/seed/demo.todos.js";
import { createDemoLauncher, createDemoPusher, createDemoStopper, createDemoTranscriber, createDemoUsageReader, DEMO_TRANSCRIPTION, demoFolderOpener } from "../../src/seed/demo.launcher.js";
import { createTestClock } from "../setup.js";
import { seedDemoServers } from "../../src/seed/demo.servers.js";
import { createAppSettingsRepository } from "../../src/features/settings/settings.repository.js";
import { normRoot } from "../../src/features/sessions/sessions.outside.js";
import { serversResponseSchema } from "../../src/features/servers/servers.schema.js";
import { appsResponseSchema } from "../../src/features/apps/apps.schema.js";
import { createDemoSettingsOverview } from "../../src/seed/demo.settings.js";
import { settingsOverviewSchema } from "../../src/features/projects/projects.schema.js";
import { projectSettingsSchema } from "../../src/features/settings/settings.schema.js";

async function demoApp() {
  const dir = mkdtempSync(join(tmpdir(), "selo-ops-demo-test-"));
  const folders = {
    opsDir: join(dir, "selo"),
    claudeSessionsDir: join(dir, "claude", "sessions"),
    claudeProjectsDir: join(dir, "claude", "projects"),
    claudePluginsFile: join(dir, "claude", "plugins", "installed_plugins.json"),
    claudeSettingsFile: join(dir, "claude", "settings.json"),
    codeDir: join(dir, "code"),
    scratchDir: join(dir, "scratch"),
    bugsDir: join(dir, "scratch", "bugs"),
    attachmentsDir: join(dir, "attachments"),
  };
  const db = openDatabase();
  await migrateDatabase(db);
  const clock = createTestClock();
  await seedDemo(db, clock, folders);
  const servers = await seedDemoServers(normRoot(folders.codeDir), clock.now().getTime(), createAppSettingsRepository(db));
  return createApp({ db, clock, ...folders, serverRunner: servers.runner, serverSystem: servers.system, todoEstimator: createDemoEstimator(10), sessionLauncher: createDemoLauncher(0), sessionStopper: createDemoStopper(folders.claudeSessionsDir, 0), isProcessAlive: () => false, pusher: createDemoPusher(), transcriber: createDemoTranscriber(), usageReader: createDemoUsageReader(clock), folderOpener: demoFolderOpener, apiUrl: "http://127.0.0.1:3101", bugMonitor: { root: join(folders.codeDir, "selo-ops"), bugsDir: folders.bugsDir }, settingsOverview: createDemoSettingsOverview(folders.codeDir) });
}

// Each test seeds a fresh demo, its real repository included (git processes): slower than a route test.
describe("demo", { timeout: 30_000 }, () => {
  // `session` BR-103: the working times the browser test reads.
  it("seeds a working time that counts live and one that stands still", async () => {
    // Arrange
    const app = await demoApp();

    // Act
    const { sessions } = sessionsListSchema.parse((await request(app).get("/v1/sessions")).body);
    const workedOf = (id: string) => sessions.find((s) => s.id.startsWith(id));

    // Assert
    expect(workedOf("9a4c2e71")).toMatchObject({ workedMs: 150_000, workingSince: expect.any(String) as string });
    expect(workedOf("e4b7c1d2")).toMatchObject({ workedMs: 590_000, workingSince: null });
  });

  // `session` BR-93, `project` BR-20: the reviews the browser test reads.
  it("seeds a functional review with its points, a code review, a plan, a « Terminé » with its reason, and two held entries", async () => {
    // Arrange
    const app = await demoApp();

    // Act
    const { sessions, projects } = sessionsListSchema.parse((await request(app).get("/v1/sessions").expect(200)).body);
    const atelier = projectsResponseSchema.parse((await request(app).get("/v1/projects").expect(200)).body).projects.find((p) => p.name === "atelier-web")!;
    const { entries } = (await request(app).get(`/v1/projects/${atelier.id}/landings`).expect(200)).body as { entries: { worktree: string; isHeld: boolean; isOrphan: boolean }[] };
    const harbor = projectsResponseSchema.parse((await request(app).get("/v1/projects").expect(200)).body).projects.find((p) => p.name === "harbor-mobile")!;
    const { tickets } = (await request(app).get(`/v1/projects/${harbor.id}/tickets`).expect(200)).body as { tickets: { status: string; isHeld: boolean; review: { kind: string } | null }[] };

    // Assert
    const reviews = sessions.filter((s) => s.review !== null).map((s) => [s.review!.kind, s.review!.points.length, s.landingEntry?.isHeld ?? null]);
    expect(reviews).toEqual(expect.arrayContaining([["functional", 2, true], ["code", 0, true], ["plan", 0, null], ["none", 0, null]]));
    expect(sessions.find((s) => s.review?.kind === "none")?.review?.reason).toMatch(/\S/);
    expect(entries.filter((e) => e.isHeld).map((e) => e.worktree).sort()).toEqual(["returns-label", "tab-color"]);
    // Both held entries' worktrees recorded by git, whatever form of the temporary folder's path it writes: never « Orphelin ».
    expect(entries.filter((e) => e.isHeld && e.isOrphan)).toEqual([]);
    // `workbench` FR-76: a ticket in « Review » whose review waits on the person.
    expect(tickets.filter((t) => t.status === "review" && t.isHeld && t.review?.kind === "functional")).toHaveLength(1);
    expect(projects.length).toBeGreaterThan(0);
    // sessions-live FR-216: the code review's work has a real diff, so that a line takes a comment.
    const code = sessions.find((s) => s.review?.kind === "code")!;
    const summary = (await request(app).get(`/v1/sessions/${code.id}/files`).expect(200)).body as { files: { added: number | null }[] };
    expect(summary.files.length).toBe(3);
    expect(summary.files.every((f) => (f.added ?? 0) > 0)).toBe(true);
    expect(code.landingEntry?.sha).toBe(code.commits.at(-1)?.sha);
  });

  // `session` BR-109, BR-110, sessions-live FR-245, FR-246: the launched reviews the browser test reads.
  it("offers a guided review on a work not merged, on a merged one and on a failed one, each prepared without Claude Code", async () => {
    // Arrange
    const app = await demoApp();
    const read = async () => sessionsListSchema.parse((await request(app).get("/v1/sessions").expect(200)).body).sessions;
    const pick = (sessions: Awaited<ReturnType<typeof read>>, id: string) => sessions.find((s) => s.id === id)!;
    const offered = await read();

    // Act
    await request(app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
    const enabled = await read();
    for (const id of [LAUNCH_OPEN, LAUNCH_MERGED, LAUNCH_FAILED]) await request(app).put(`/v1/sessions/${id}/launched-review`).send({ runId: pick(enabled, id).runId }).expect(202);
    const ready = async (id: string) => pick(await read(), id);

    // Assert
    expect([LAUNCH_OPEN, LAUNCH_MERGED, LAUNCH_FAILED].map((id) => pick(offered, id).guidedLaunch)).toEqual([{ block: "cli_off" }, { block: "cli_off" }, { block: "cli_off" }]);
    expect(pick(offered, LAUNCH_FAILED).launchedReview).toMatchObject({ state: "failed", failure: "timeout", isMerged: true });
    expect([LAUNCH_OPEN, LAUNCH_MERGED, LAUNCH_FAILED].map((id) => pick(enabled, id).guidedLaunch)).toEqual([{ block: null }, { block: null }, { block: null }]);
    await vi.waitFor(async () => {
      expect((await ready(LAUNCH_OPEN)).launchedReview).toMatchObject({ state: "ready", isMerged: false, fileCount: 3 });
      expect((await ready(LAUNCH_MERGED)).launchedReview).toMatchObject({ state: "ready", isMerged: true, fileCount: 1 });
      expect((await ready(LAUNCH_FAILED)).launchedReview).toMatchObject({ state: "ready", isMerged: true, fileCount: 1 });
    }, { timeout: 20_000, interval: 200 });
    expect((await ready(LAUNCH_MERGED)).guidedReview?.files).toMatchObject([{ path: "web/src/features/catalog/ui/SortMenu.tsx", kind: "changed", line: "Ajoute le tri par nouveauté, choisi par défaut." }]);
  });

  // `session` BR-96 to BR-99, sessions-live FR-224 to FR-228: the guided reviews the browser test reads.
  it("seeds a guided review not read yet, one back after a comment and one at work on two", async () => {
    // Arrange
    const app = await demoApp();

    // Act
    const { sessions } = sessionsListSchema.parse((await request(app).get("/v1/sessions").expect(200)).body);
    const statesOf = (id: string) => sessions.find((s) => s.id === id)?.guidedReview?.files.map((f) => f.state);
    const fileOf = async (id: string, path: string) => guidedReviewFileSchema.parse((await request(app).get(`/v1/sessions/${id}/guided-review/file`).query({ path }).expect(200)).body);

    // Assert
    expect(sessions.filter((s) => s.guidedReview !== null).map((s) => s.id).sort()).toEqual([GUIDED_FRESH, GUIDED_BACK, GUIDED_RESUMING].sort());
    expect(statesOf(GUIDED_FRESH)).toEqual(["to-read", "to-read", "to-read", "to-read", "to-read"]);
    expect(statesOf(GUIDED_BACK)).toEqual(["validated", "changed", "validated", "validated", "to-read"]);
    expect(statesOf(GUIDED_RESUMING)).toEqual(["validated", "commented", "to-read", "commented", "to-read"]);
    expect(sessions.find((s) => s.id === GUIDED_RESUMING)?.guidedReview).toMatchObject({ isWaiting: false, isResuming: true });
    const back = sessions.find((s) => s.id === GUIDED_BACK)!.guidedReview!.files;
    const changed = await fileOf(GUIDED_BACK, back[1]!.path);
    expect(new Set([changed.base, changed.seen, changed.content]).size).toBe(3);
    expect(changed.seen).not.toBeNull();
    expect(changed.base).not.toBeNull();
    const deleted = await fileOf(GUIDED_BACK, back[4]!.path);
    expect(deleted).toMatchObject({ kind: "deleted", content: null, unreadable: "deleted" });
    expect(deleted.base).toMatch(/\S/);
  });

  it("seeds an open question sheet, a closed one, an unreadable one and a dev agent's, each on a session it lists", async () => {
    // Arrange
    const app = await demoApp();

    // Act
    const { sessions, questionSheets } = sessionsListSchema.parse((await request(app).get("/v1/sessions").expect(200)).body);

    // Assert
    expect(questionSheets.map((s) => [s.state, s.treatedCount, s.pointCount]).sort()).toEqual([["closed", 2, 2], ["open", 1, 3], ["open", 3, 7], ["unreadable", 0, 0]]);
    expect(questionSheets.every((sheet) => sessions.some((s) => s.id === sheet.sessionId))).toBe(true);
    const read = await Promise.all(questionSheets.map(async (sheet) => questionSheetSchema.parse((await request(app).get(`/v1/sessions/${sheet.sessionId}/question-sheet`).expect(200)).body)));
    const discussions = read.flatMap((sheet) => sheet.discussions.map((d) => ({ ...d, sheetSessionId: sheet.sessionId })));
    expect(discussions.map((d) => [d.isMain, d.state, d.numbers])).toEqual([[true, "to-validate", ["Q3"]], [false, "to-validate", ["Q1"]]]);
    for (const d of discussions) {
      expect(sessions.some((s) => s.id === d.sessionId)).toBe(false);
      const { messages } = sheetThreadSchema.parse((await request(app).get(`/v1/sessions/${d.sheetSessionId}/question-sheet/discussions/${d.id}/conversation`).expect(200)).body);
      expect(messages.map((m) => [m.numbers, m.offset])).toEqual([[d.numbers, 0], [[], d.conclusions[0]?.offset]]);
    }
  });

  // `servers` FR-01 to FR-13: the mockup's states on the demo's projects, its actions on its fakes only.
  it("seeds servers of every state the servers page shows, and its start rewrites its own records", async () => {
    // Arrange
    const app = await demoApp();

    // Act
    const body = serversResponseSchema.parse((await request(app).get("/v1/servers").expect(200)).body);
    const byName = new Map(body.projects.map((p) => [p.name, p]));
    const atelier = byName.get("atelier-web");
    const sizeGuide = atelier?.checkouts.find((c) => c.worktree === "size-guide");
    await request(app).post(`/v1/servers/${atelier?.id ?? ""}/start`).send({ checkout: sizeGuide?.root, names: ["api"] }).expect(204);
    const after = serversResponseSchema.parse((await request(app).get("/v1/servers").expect(200)).body);

    // Assert
    const servers = body.projects.flatMap((p) => p.checkouts.flatMap((c) => c.servers));
    expect(new Set(servers.map((s) => s.state))).toEqual(new Set(["running", "starting", "crashed", "stopped"]));
    expect(servers.some((s) => s.foreign !== null)).toBe(true);
    expect(servers.some((s) => s.isDemo)).toBe(true);
    expect(servers.some((s) => s.givenUp !== null)).toBe(true);
    expect(servers.some((s) => s.startedBy?.kind === "session")).toBe(true);
    expect(byName.get("selo-ops")?.checkouts[0]?.desktopPorts).toEqual([3900, 3901]);
    expect(byName.get("harbor-mobile")).toMatchObject({ fixedPorts: true, seenServices: [expect.objectContaining({ isRunning: true })] });
    expect(byName.get("ledger-api")?.manifest).toBe("missing");
    expect(atelier?.services[0]).toMatchObject({ name: "mailpit", state: "stopped" });
    expect(body.crashedCount).toBeGreaterThan(0);
    const restarted = after.projects.find((p) => p.name === "atelier-web")?.checkouts.find((c) => c.worktree === "size-guide")?.servers.find((s) => s.name === "api");
    expect(restarted?.state).toBe("running");
  });

  // `apps` FR-01 to FR-05: the demo's fronts as apps, two of them shown, started on the fake runner.
  it("seeds the fronts of the base checkouts as apps, two shown, and starts one on its fakes", async () => {
    // Arrange
    const app = await demoApp();

    // Act
    const { apps } = appsResponseSchema.parse((await request(app).get("/v1/apps").expect(200)).body);
    const front = apps.find((a) => a.projectName === "harbor-mobile" && a.component === "frontoffice");
    await request(app).post(`/v1/apps/${front?.projectId ?? ""}/frontoffice/start`).expect(204);
    const after = appsResponseSchema.parse((await request(app).get("/v1/apps").expect(200)).body).apps;

    // Assert
    expect(apps.map((a) => `${a.projectName}/${a.component}`).sort()).toEqual(["atelier-web/web", "harbor-mobile/backoffice", "harbor-mobile/frontoffice", "selo-ops/web"]);
    expect(apps.filter((a) => a.isShown).map((a) => [a.component, a.name]).sort()).toEqual([["frontoffice", "Harbor client"], ["web", null]]);
    expect(apps.find((a) => a.component === "backoffice")?.isLocked).toBe(true);
    expect(after.find((a) => a.component === "frontoffice")?.state).toBe("running");
  });

  // `projects` FR-38: the places « Réglages du projet » reads, a forced « Ports fixes » on the detached project and a set B,
  // ignored by git, on an attached one.
  it("gives each project's settings overview in the shape the API validates, its local settings file read from disk", async () => {
    // Arrange
    const app = await demoApp();
    const { projects } = projectsResponseSchema.parse((await request(app).get("/v1/projects").expect(200)).body);
    const idOf = (name: string) => projects.find((p) => p.name === name)!.id;

    // Act
    const overviewOf = async (name: string) => settingsOverviewSchema.parse((await request(app).get(`/v1/projects/${idOf(name)}/settings-overview`).expect(200)).body);
    const [harbor, atelier, ledger] = [await overviewOf("harbor-mobile"), await overviewOf("atelier-web"), await overviewOf("ledger-api")];
    const atelierSettings = projectSettingsSchema.parse((await request(app).get(`/v1/projects/${idOf("atelier-web")}/settings`).expect(200)).body);

    // Assert
    expect(harbor.companion).not.toBeNull();
    expect(harbor.isFixedPortsForced).toBe(true);
    expect(atelier.companion).toBeNull();
    expect(atelier.isFixedPortsForced).toBe(false);
    expect(atelier.localSettings.isPresent).toBe(true);
    expect(ledger.localSettings.isPresent).toBe(false);
    expect(atelierSettings.values.SELO_WORKTREE).toBe("always");
    expect(atelierSettings.warning).toBeNull();
  });

  it("suggests a ticket and sizes a to-do without Claude Code, in the shape the API validates", async () => {
    // Arrange
    const app = await demoApp();
    const project = projectsResponseSchema.parse((await request(app).get("/v1/projects").expect(200)).body).projects[0];
    const path = `/v1/projects/${project?.id ?? ""}`;

    // Act
    const suggestion = await request(app).post(`${path}/tickets/suggest`).send({ text: "le compteur reste à 0" });
    const added = await request(app).post(`${path}/todos`).send({ title: "Trier la liste" });

    // Assert
    expect([suggestion.status, (suggestion.body as { type: string }).type]).toEqual([200, "bug"]);
    expect(added.status).toBe(201);
    const sizeOf = async () => todosResponseSchema.parse((await request(app).get(`${path}/todos`).expect(200)).body).items.find((i) => i.title === "Trier la liste")?.size;
    await expect.poll(sizeOf).toBe("M");
  });

  it("lists a bug of each case the bugs page shows, each found in a session it lists", async () => {
    // Arrange
    const app = await demoApp();

    // Act
    const { bugs, skippedFiles, isCliLaunchOn, seloOpsProject } = bugsResponseSchema.parse((await request(app).get("/v1/bugs").expect(200)).body);
    const sessions = sessionsListSchema.parse((await request(app).get("/v1/sessions")).body).sessions;
    const sessionIds = new Set(sessions.map((s) => s.id));

    // Assert
    expect(bugs.map((b) => [b.status, b.project === null])).toEqual([["open", false], ["open", true], ["launched", false], ["fixed", false], ["dismissed", false]]);
    expect(bugs.every((b) => sessionIds.has(b.sessionId))).toBe(true);
    expect(skippedFiles).toEqual(["20261101-090000-1.json"]);
    expect(isCliLaunchOn).toBe(false);
    // `bugs` FR-05: Selo Ops' own project found in the export.
    expect(seloOpsProject).not.toBeNull();
  });

  it("gives both usage quotas through its fake, never Claude (sessions-live FR-104)", async () => {
    // Arrange
    const app = await demoApp();

    // Act
    const quotas = usageQuotasSchema.parse((await request(app).get("/v1/usage")).body);

    // Assert
    expect(quotas.fiveHour?.utilization).toBe(42);
    expect(quotas.sevenDay?.utilization).toBe(60);
  });

  it("transcribes a dictation with its seeded program and model, through its fake", async () => {
    // Arrange
    const app = await demoApp();

    // Act
    const settings = settingsSchema.parse((await request(app).get("/v1/settings")).body);
    const res = await request(app).post("/v1/transcribe").set("Content-Type", "audio/wav").send(Buffer.from("audio"));

    // Assert
    expect(settings.seloOps.whisperProgram).not.toBeNull();
    expect(settings.seloOps.whisperModel).not.toBeNull();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ text: DEMO_TRANSCRIPTION });
  });

  it("lists a session waiting on a permission, with the command to allow", async () => {
    // Arrange
    const app = await demoApp();

    // Act
    const res = await request(app).get("/v1/sessions");

    // Assert
    expect(res.status).toBe(200);
    const waiting = sessionsListSchema.parse(res.body).sessions.filter((s) => s.state === "awaiting-permission" && !s.waits.some((w) => w.isWaiting));
    expect(waiting).toHaveLength(1);
    expect(waiting[0]).toMatchObject({ isOutsideSelo: false, flow: "pilot", skill: "fastlane", permissionTool: expect.stringMatching(/\S/) });
  });

  it("holds the phone mode on and every kind of wait the browser test answers, a second answer refused", async () => {
    // Arrange
    const app = await demoApp();

    // Act
    const remote = await request(app).get("/v1/remote");
    const { sessions } = sessionsListSchema.parse((await request(app).get("/v1/sessions")).body);
    const waits = sessions.flatMap((s) => s.waits);

    // Assert
    expect(remote.body).toMatchObject({ phone: true });
    const held = waits.filter((w) => w.isWaiting);
    expect(held.map((w) => w.kind).sort()).toEqual(["permission", "permission", "question", "question", "question"]);
    expect(held.some((w) => w.questions?.some((q) => q.multiSelect))).toBe(true);
    expect(held.some((w) => w.agentId !== null)).toBe(true);
    const readOnly = waits.filter((w) => !w.isWaiting);
    expect(readOnly.map((w) => [w.kind, w.waitUntil === null])).toEqual(expect.arrayContaining([["permission", true], ["question", true], ["question", false]]));
    const single = held.find((w) => w.questions?.length === 1);
    const session = sessions.find((s) => s.waits.includes(single!));
    const body = { answers: { [single!.questions![0]!.question]: single!.questions![0]!.options[0]!.label } };
    expect((await request(app).post(`/v1/sessions/${session!.id}/waits/${single!.stamp}/answer`).send(body)).status).toBe(204);
    expect((await request(app).post(`/v1/sessions/${session!.id}/waits/${single!.stamp}/answer`).send(body)).status).toBe(409);
  });

  // `session` BR-64: « Archivées » loads one older archived session on demand.
  it("holds sessions archived more than 3 days ago, out of the list, counted and given apart", async () => {
    // Arrange
    const app = await demoApp();

    // Act
    const list = sessionsListSchema.parse((await request(app).get("/v1/sessions")).body);
    const older = olderArchivedSchema.parse((await request(app).get("/v1/sessions/archived")).body);

    // Assert
    expect(older.sessions.length).toBeGreaterThan(0);
    expect(list.sessions.some((s) => older.sessions.some((o) => o.id === s.id))).toBe(false);
    expect(list.olderArchived.reduce((sum, p) => sum + p.count, 0)).toBe(older.sessions.length);
  });

  it("shows every case of usage the browser test needs", async () => {
    // Arrange
    const app = await demoApp();

    // Act
    const res = await request(app).get("/v1/sessions");

    // Assert
    const rows = sessionsListSchema.parse(res.body).sessions.filter((s) => !s.isOutsideSelo);
    // `session` BR-64: each session whole, as its detail reads it.
    const sessions = await Promise.all(rows.map(async (s) => sessionSchema.parse((await request(app).get(`/v1/sessions/${s.id}`)).body)));
    const runs = sessions.flatMap((s) => (s.runUsage ? [s.runUsage] : []));
    expect(runs.some((r) => !r.settled)).toBe(true);
    expect(runs.some((r) => r.partial)).toBe(true);
    expect(runs.some((r) => r.prompts.length === 50)).toBe(true);
    expect(runs.some((r) => r.prompts.some((p) => p.at === null))).toBe(true);
    expect(sessions.some((s) => s.subagents.some((a) => a.usage === null && a.model === null) && s.usage !== null)).toBe(true);
    expect(sessions.some((s) => s.usage === null)).toBe(true);
    // The session whose export model is null takes its run's.
    expect(sessions.find((s) => s.id === "d3b16f74-e0a9-4c25-87d1-4f9e2b6c0a58")?.model).toBe("claude-sonnet-5-5");
  });

  it("updates ledger-api and refuses harbor-mobile, whose release train runs (`project` BR-44)", async () => {
    // Arrange
    const app = await demoApp();
    await request(app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
    const { projects } = projectsResponseSchema.parse((await request(app).get("/v1/projects")).body);
    const update = (name: string) => request(app).post(`/v1/projects/${projects.find((p) => p.name === name)?.id ?? ""}/selo-update`).send({ isAutoMode: false });

    // Act
    const ledger = await update("ledger-api");
    const harbor = await update("harbor-mobile");

    // Assert
    expect(ledger.status).toBe(201);
    expect([harbor.status, harbor.body.code]).toEqual([409, "landing_running"]);
  });

  it("gives the selo plugins' versions against selo-ops' marketplace, sessions and projects behind (app FR-44)", async () => {
    // Arrange
    const app = await demoApp();

    // Act
    const res = await request(app).get("/v1/plugin-versions");
    const { projects } = projectsResponseSchema.parse((await request(app).get("/v1/projects")).body);

    // Assert
    const versions = pluginVersionsSchema.parse(res.body);
    expect(versions.reference?.name).toBe("selo-ops");
    const [flow, feed] = versions.plugins;
    expect([flow?.name, flow?.developed, feed?.name, feed?.developed]).toEqual(["selo-flow", "3.27.0", "selo-feed", "3.13.0"]);
    expect(flow?.sessions.some((s) => s.state === "behind")).toBe(true);
    expect(flow?.sessions.some((s) => s.state === "unknown")).toBe(true);
    expect(feed?.sessions.some((s) => s.state === "behind" && s.version === "3.11.1")).toBe(true);
    expect(flow?.projects?.behind.map((p) => p.name)).toEqual(["harbor-mobile", "ledger-api"]);
    expect(new Map(projects.map((p) => [p.name, p.seloVersion]))).toEqual(new Map([["atelier-web", null], ["harbor-mobile", "3.12.0"], ["ledger-api", "3.10.0"], ["selo-ops", "3.27.0"]]));
    // projects FR-05: the exports written by the developed selo-feed, but harbor-mobile's.
    expect(new Map(projects.map((p) => [p.name, p.feedVersion]))).toEqual(new Map([["atelier-web", "3.13.0"], ["harbor-mobile", "3.12.0"], ["ledger-api", "3.13.0"], ["selo-ops", "3.13.0"]]));
    // projects FR-32: each project's settings give the selo version its card and its view show.
    for (const p of projects) expect((await request(app).get(`/v1/projects/${p.id}/settings-overview`).expect(200)).body.manifest.selo).toBe(p.seloVersion);
  });

  it("lists every exported session with its writer version, and selo installed at two versions", async () => {
    // Arrange
    const app = await demoApp();

    // Act
    const res = await request(app).get("/v1/sessions");

    // Assert
    const { sessions, plugins } = sessionsListSchema.parse(res.body);
    // A launch not yet seen by the export has no writer (`session` BR-36).
    const exported = sessions.filter((s) => !s.isOutsideSelo && s.flow !== "launch");
    expect(exported.every((s) => s.writtenBy === "3.13.0")).toBe(true);
    expect(plugins).toEqual([
      { name: "selo-flow", versions: ["3.27.0", "3.21.1"] },
      { name: "selo-feed", versions: ["3.13.0"] },
    ]);
  });

  it("holds an orchestrator with children waiting on the person, at work or done with a « Prêt » landing (`session` BR-38, sessions-live FR-178), and the free session embedded in it (BR-43)", async () => {
    // Arrange
    const app = await demoApp();

    // Act
    const res = await request(app).get("/v1/sessions");

    // Assert
    const { sessions } = sessionsListSchema.parse(res.body);
    // A landing session's parent is the session that developed its work (BR-47), no orchestrator.
    // Ticket #4's orchestrator's own children aside (`ticket` BR-24).
    const children = sessions.filter((s) => s.parentId !== null && !s.isLanding && s.parentId !== "3e7b1d95-a2c4-4f60-8b17-d9e5c3a0f286");
    expect(children).toHaveLength(4);
    expect(children.find((c) => c.id === "5a6e3d92-81bf-4c07-9e2a-d4f1b0c87e36")?.request).toBe("Pourquoi le build du front casse depuis ce matin ?");
    expect(new Set(children.map((c) => c.parentId)).size).toBe(1);
    expect(sessions.find((s) => s.id === children[0]?.parentId)?.isOrchestrator).toBe(true);
    expect(children.some((c) => c.state === "awaiting-answer")).toBe(true);
    expect(children.find((c) => c.id === "5c8e2a71-d4f9-4b36-a0e7-91b3f6d2c845")).toMatchObject({ state: "job-done", landingEntry: { status: "ready" } });
  });

  it("holds a release train launched by harbor-mobile's dev agent, under its dev agent, landing three worktrees (`session` BR-56, sessions-live FR-156)", async () => {
    // Arrange
    const app = await demoApp();

    // Act
    const { sessions } = sessionsListSchema.parse((await request(app).get("/v1/sessions")).body);

    // Assert
    const train = sessions.find((s) => s.id === "9a4c2e71-3b8d-4f06-a5e9-c1d7b0f38e25");
    expect(train).toMatchObject({ isLanding: true, parentId: "4b2e8d10-7c3f-4a95-b6e1-0d9f2a7c5e38" });
    expect(sessions.find((s) => s.id === train?.parentId)?.isDevAgent).toBe(true);
    expect(train?.landingWorks.map((w) => w.step)).toEqual(["merged", "conflict", "waiting"]);
    expect(sessions.filter((s) => s.landedBy === train?.id).map((s) => s.parentId)).toEqual([null, null]);
  });

  it("holds an orchestrator that is no dev agent, in ledger-api (`session` BR-39)", async () => {
    // Arrange
    const app = await demoApp();

    // Act
    const res = await request(app).get("/v1/sessions");

    // Assert
    const { sessions } = sessionsListSchema.parse(res.body);
    const orchestrator = sessions.find((s) => s.id === "6f2a4c80-b3d1-4e57-9a08-e5c2d7f13b49");
    expect(orchestrator?.isOrchestrator).toBe(true);
    expect(orchestrator?.isDevAgent).toBe(false);
  });

  it("records one bug monitor, named « bug-monitor », on a session of the export", async () => {
    // Arrange
    const app = await demoApp();

    // Act
    const res = await request(app).get("/v1/sessions");

    // Assert
    const monitors = sessionsListSchema.parse(res.body).sessions.filter((s) => s.isBugMonitor);
    expect(monitors).toHaveLength(1);
    expect(monitors[0]).toMatchObject({ name: "selo-ops/bug-monitor", isArchived: false });
  });

  it("lists harbor-mobile's recettes, one per state, a report with each verdict and one « KO » handed", async () => {
    // Arrange
    const app = await demoApp();
    const projects = projectsResponseSchema.parse((await request(app).get("/v1/projects").expect(200)).body).projects;
    const harbor = projects.find((p) => p.name === "harbor-mobile");

    // Act
    const { runs } = qaRunsResponseSchema.parse((await request(app).get(`/v1/projects/${harbor?.id ?? ""}/qa-runs`).expect(200)).body);
    const reported = runs.find((r) => r.state === "reported" && r.id === r.sessionId);
    const detail = qaRunDetailSchema.parse((await request(app).get(`/v1/projects/${harbor?.id ?? ""}/qa-runs/${reported?.id ?? ""}`).expect(200)).body);
    const ofTester = runs.find((r) => r.id !== r.sessionId);
    const testerDetail = qaRunDetailSchema.parse((await request(app).get(`/v1/projects/${harbor?.id ?? ""}/qa-runs/${ofTester?.id ?? ""}`).expect(200)).body);

    // Assert
    expect(runs.map((r) => [r.state, r.isMalformed])).toEqual([["running", false], ["reported", false], ["reported", false], ["no-report", true], ["no-report", false]]);
    expect(testerDetail.report?.checks).toHaveLength(2);
    expect(reported?.counts).toEqual({ passed: 1, failed: 3, blocked: 1 });
    expect(detail.report?.checks.map((c) => c.severity)).toEqual([null, "blocker", "major", "minor", null]);
    expect(detail.report?.checks.filter((c) => c.handedAt !== null)).toHaveLength(1);
  });

  it("holds the three « Worker Vérificateur » sessions as ordinary ones, two of them archived", async () => {
    // Arrange
    const app = await demoApp();

    // Act
    const res = await request(app).get("/v1/sessions");

    // Assert
    const runs = sessionsListSchema.parse(res.body).sessions.filter((s) => s.name === "Worker Vérificateur");
    expect(runs).toHaveLength(3);
    expect(runs.filter((r) => r.isArchived)).toHaveLength(2);
    expect(JSON.stringify(res.body)).not.toContain("isWorkerRun");
  });

  it("shows an interactive pilot, an autonomous pilot on build and a job done with its next steps", async () => {
    // Arrange
    const app = await demoApp();

    // Act
    const res = await request(app).get("/v1/sessions");

    // Assert
    const { sessions } = sessionsListSchema.parse(res.body);
    expect(sessions.some((s) => s.flow === "pilot" && s.mode === null)).toBe(true);
    expect(sessions.some((s) => s.flow === "pilot" && s.mode === "autonomous" && s.skill === "build")).toBe(true);
    expect(sessions.some((s) => s.flow === "autopilot")).toBe(false);
    const done = sessions.find((s) => s.state === "job-done" && s.nextSteps.length >= 2);
    expect(done?.nextSteps.map((n) => n.command)).toContain(done?.nextAction);
  });

  it("shows every blueprint state, a worktree's own blueprint and mockup, a project without planning and readable files", async () => {
    // Arrange
    const app = await demoApp();

    // Act
    const res = await request(app).get("/v1/projects");

    // Assert
    const { projects } = projectsResponseSchema.parse(res.body);
    const blueprints = projects.flatMap((p) => p.blueprints);
    expect(new Set(blueprints.map((b) => b.state))).toEqual(new Set(["draft", "ready", "building", "review", "merging", "done", "legacy"]));
    expect(blueprints.some((b) => b.worktreeBranch !== null)).toBe(true);
    expect(projects.flatMap((p) => p.mockups).some((m) => m.worktreeBranch !== null)).toBe(true);
    expect(blueprints.some((b) => b.sessionIds.length > 0)).toBe(true);
    const nextPrompts = blueprints.flatMap((b) => (b.nextPrompt ? [b.nextPrompt] : []));
    expect(nextPrompts.length).toBeGreaterThan(0);
    expect(nextPrompts.every((p) => p.startsWith("/selo-flow:"))).toBe(true);
    // `project` BR-04: the demo's weather-cli has no selo planning and is no project, its session shows on Sessions live alone.
    expect(projects.map((p) => p.name)).not.toContain("weather-cli");
    expect(projects.some((p) => p.ideaCount > 0 && p.debtCount > 0)).toBe(true);
    for (const p of projects) {
      // `workbench` FR-19: « À faire · {n} » on any project of the demo.
      expect(todosResponseSchema.parse((await request(app).get(`/v1/projects/${p.id}/todos`).expect(200)).body).items.length, p.name).toBeGreaterThan(0);
      for (const file of [...p.sheets.map((s) => s.file), ...p.blueprints.map((b) => b.file), ".planning/ideas.md"]) {
        const read = await request(app).get(`/v1/projects/${p.id}/file`).query({ path: file });
        expect(read.status, `${p.name} ${file}`).toBe(200);
        expect(projectFileResponseSchema.parse(read.body).text).toMatch(/^# /);
      }
    }
    const changelogs = await Promise.all(projects.map((p) => request(app).get(`/v1/projects/${p.id}/file`).query({ path: ".planning/changelog.md" })));
    expect(changelogs.some((r) => r.status === 200 && /^## \d{4}-\d{2}-\d{2}$/m.test(projectFileResponseSchema.parse(r.body).text))).toBe(true);
    expect(changelogs.some((r) => r.status === 404)).toBe(true);
  });

  it("reads every demo project's landed PRs, a project with none of its own included (workbench FR-42)", async () => {
    // Arrange
    const app = await demoApp();
    const { projects } = projectsResponseSchema.parse((await request(app).get("/v1/projects")).body);

    // Act
    const statuses = await Promise.all(projects.map(async (p) => [p.name, (await request(app).get(`/v1/projects/${p.id}/landed`)).status] as const));

    // Assert
    expect(statuses).toEqual(projects.map((p) => [p.name, 200]));
  });

  it("gives selo-ops landed PRs past one page, a folded-at-start file among them, and an open PR with its diff (workbench FR-26 to FR-28)", async () => {
    // Arrange
    const app = await demoApp();
    const project = projectsResponseSchema.parse((await request(app).get("/v1/projects")).body).projects.find((p) => p.name === "selo-ops");
    const id = project?.id ?? "";

    // Act
    const landed = landedPrsResponseSchema.parse((await request(app).get(`/v1/projects/${id}/landed`).expect(200)).body);
    const more = landedPrsResponseSchema.parse((await request(app).get(`/v1/projects/${id}/landed`).query({ skip: landed.nextSkip }).expect(200)).body);
    const stats = more.prs.find((p) => p.subject === "feat(stats): statistics page");
    const detail = landedPrDetailSchema.parse((await request(app).get(`/v1/projects/${id}/landed/${stats?.sha ?? "0000"}`).expect(200)).body);
    const open = prFilesResponseSchema.parse((await request(app).get(`/v1/projects/${id}/landings/landed-prs/files`).expect(200)).body);

    // Assert
    expect(landed.prs).toHaveLength(30);
    expect(stats?.version).toBe("0.5");
    expect(detail.files?.map((f) => f.file)).toContain("package-lock.json");
    expect(detail.files?.find((f) => f.file === "api/src/features/stats/stats.fixtures.ts")?.added).toBe(600);
    expect(open.files?.map((f) => f.file)).toEqual(["package.json", "web/src/features/workbench/ui/LandedList.tsx"]);
  });

  it("shows a file's committed and uncommitted diff", async () => {
    // Arrange
    const app = await demoApp();
    const id = "d3b16f74-e0a9-4c25-87d1-4f9e2b6c0a58";

    // Act
    const script = await request(app).get(`/v1/sessions/${id}/diff`).query({ file: "selo-run.mjs" });

    // Assert
    const diff = fileDiffSchema.parse(script.body);
    expect(diff.isAvailable).toBe(true);
    expect(diff.commits).toHaveLength(1);
    expect(diff.commits[0]?.diff).toContain("+spawn(");
    expect(diff.uncommitted?.diff).toContain("+spawn(\"node\", [\"scripts/run.mjs\"");
  });

  it("seeds a settings file of its own, its selo settings at their defaults", async () => {
    // Arrange
    const app = await demoApp();

    // Act
    const res = await request(app).get("/v1/settings");

    // Assert
    const settings = settingsSchema.parse(res.body);
    expect(settings.state).toBe("ok");
    expect(settings.path.startsWith(tmpdir())).toBe(true);
    expect(Object.values(settings.values).every((v) => v === null)).toBe(true);
  });

  it("seeds an answered and a failed question on a blueprint, their proposals two waiting and one settled of each outcome, on a research session, and a recette session", async () => {
    // Arrange
    const app = await demoApp();
    const projects = projectsResponseSchema.parse((await request(app).get("/v1/projects")).body).projects;
    const project = projects.find((p) => p.name === "ledger-api");
    const harbor = projects.find((p) => p.name === "harbor-mobile");
    const file = ".planning/blueprints/2026-10-20-monthly-balance.md";

    // Act
    const listed = await request(app).get(`/v1/projects/${project?.id ?? ""}/questions`).query({ path: file });
    const all = questionsResponseSchema.parse((await request(app).get(`/v1/projects/${project?.id ?? ""}/questions`).query({ kind: "all" })).body).questions;
    const asked = await request(app).post(`/v1/projects/${project?.id ?? ""}/questions`).send({ path: file, preset: "explain" });
    const { agents, sessions } = sessionsListSchema.parse((await request(app).get("/v1/sessions").expect(200)).body);

    // Assert
    expect(project?.blueprints.map((b) => b.file)).toContain(file);
    expect(questionsResponseSchema.parse(listed.body).questions.map((q) => q.state).sort()).toEqual(["answered", "failed"]);
    expect(all.flatMap((q) => q.proposals.map((p) => p.status)).sort()).toEqual(["accepted", "accepted", "refused", "waiting", "waiting"]);
    // The demo's CLI mode is off: no research starts.
    expect(asked.status).toBe(409);
    expect(agents.find((a) => a.targetId === project?.id && a.kind === "researcher")).toMatchObject({ sessionId: null, pendingProposals: 2 });
    // ledger-api's research, harbor-mobile's (`researcher` BR-11), and its two bug researches (`researcher` BR-07), which
    // propose nothing.
    expect(sessions.filter((s) => s.isResearch).map((s) => s.pendingProposals).sort()).toEqual([0, 0, 2, 2]);
    expect(sessions.filter((s) => s.isRecette)).toHaveLength(1);
    expect(agents.find((a) => a.targetId === harbor?.id && a.kind === "qaTester")).toMatchObject({ sessionId: null, lastRecette: { state: "reported" } });
  });

  it("seeds a research of harbor-mobile to send to its dev agent and one of ledger-api sent already (sessions-live FR-231)", async () => {
    // Arrange
    const app = await demoApp();

    // Act
    const { sessions } = sessionsListSchema.parse((await request(app).get("/v1/sessions").expect(200)).body);

    // Assert
    const researched = sessions.filter((s) => s.researchQuestion !== null);
    expect(researched.map((s) => [s.folder.split(/[\\/]/).at(-1), s.researchQuestion?.developedAt === null]).sort()).toEqual([
      ["harbor-mobile", true],
      ["ledger-api", false],
    ]);
  });

  it("seeds a bug reported from a session as a « Bug · Accepté » ticket of harbor-mobile, its links recorded", async () => {
    // Arrange
    const app = await demoApp();
    const harbor = projectsResponseSchema.parse((await request(app).get("/v1/projects")).body).projects.find((p) => p.name === "harbor-mobile");

    // Act
    const { tickets } = ticketsResponseSchema.parse((await request(app).get(`/v1/projects/${harbor?.id ?? ""}/tickets`).expect(200)).body);

    // Assert
    expect(tickets.find((t) => t.source?.kind === "report")).toMatchObject({ id: 1, type: "bug", status: "accepted", reportedSessionId: expect.any(String) as unknown, researchSessionId: expect.any(String) as unknown, handedAt: null });
  });

  it("seeds a ticket of harbor-mobile carried by an orchestrator, « Construction », its children done, at work and waiting, and one whose orchestrator waits (`ticket` BR-24, BR-25)", async () => {
    // Arrange
    const app = await demoApp();
    const harbor = projectsResponseSchema.parse((await request(app).get("/v1/projects")).body).projects.find((p) => p.name === "harbor-mobile");

    // Act
    const { tickets } = ticketsResponseSchema.parse((await request(app).get(`/v1/projects/${harbor?.id ?? ""}/tickets`).expect(200)).body);
    const { sessions } = sessionsListSchema.parse((await request(app).get("/v1/sessions").expect(200)).body);

    // Assert
    const ticket = tickets.find((t) => t.id === 4);
    expect(ticket).toMatchObject({ launchMode: "orchestrator", status: "building", stall: null, landed: null });
    expect(tickets.find((t) => t.id === 5)).toMatchObject({ launchMode: "orchestrator", status: "framing", stall: "orchestrator_waiting" });
    expect(sessions.find((s) => s.id === ticket?.sessionId)?.isOrchestrator).toBe(true);
    expect(sessions.filter((s) => s.parentId === ticket?.sessionId).map((s) => s.state).sort()).toEqual(["awaiting-answer", "job-done", "working"]);
  });

  it("seeds two harbor-mobile tickets whose launch waits behind another ticket's session, one never handed from the board (`ticket` BR-15)", async () => {
    // Arrange
    const app = await demoApp();
    const harbor = projectsResponseSchema.parse((await request(app).get("/v1/projects")).body).projects.find((p) => p.name === "harbor-mobile");

    // Act
    const { tickets } = ticketsResponseSchema.parse((await request(app).get(`/v1/projects/${harbor?.id ?? ""}/tickets`).expect(200)).body);

    // Assert
    expect(tickets.find((t) => t.id === 14)).toMatchObject({ status: "framing", stall: "queued", queuedBehind: { ticketId: 8 } });
    expect(tickets.find((t) => t.id === 15)).toMatchObject({ status: "accepted", handedAt: null, stall: "queued", queuedBehind: { ticketId: 8 } });
  });

  it("seeds a harbor-mobile ticket at each step of its session, one in its 2e passage (`session` BR-91, BR-92)", async () => {
    // Arrange
    const app = await demoApp();
    const harbor = projectsResponseSchema.parse((await request(app).get("/v1/projects")).body).projects.find((p) => p.name === "harbor-mobile");

    // Act
    const { tickets } = ticketsResponseSchema.parse((await request(app).get(`/v1/projects/${harbor?.id ?? ""}/tickets`).expect(200)).body);

    // Assert
    expect(tickets.filter((t) => t.id >= 10 && t.id <= 13).map((t) => [t.id, t.status, t.passage, t.stall])).toEqual([
      [10, "framing", 1, null],
      [11, "review", 1, null],
      [12, "building", 2, null],
      [13, "done", 1, null],
    ]);
  });

  it("gives the stats every flow, two models, an undated part and weeks under all", async () => {
    // Arrange
    const app = await demoApp();

    // Act
    const all = statsResponseSchema.parse((await request(app).get("/v1/stats").query({ period: "all", tz: "Europe/Paris" })).body);
    const week = statsResponseSchema.parse((await request(app).get("/v1/stats").query({ tz: "Europe/Paris" })).body);

    // Assert
    expect(all.granularity).toBe("week");
    expect(all.undated).not.toBeNull();
    expect(new Set(all.flows.map((f) => f.flow))).toEqual(new Set(["free", "fastlane", "blueprint", "pilot", "questions", "undated"]));
    expect(all.models.length).toBeGreaterThanOrEqual(3);
    expect(all.projects.length).toBeGreaterThanOrEqual(3);
    expect(week.totals.questions).toBeGreaterThan(0);
    expect(week.topSessions.length).toBeGreaterThan(0);
  });
  it("offers a reply to its closed terminal session and refuses one to the session a terminal holds (`session` BR-54)", async () => {
    // Arrange
    const app = await demoApp();

    // Act
    const { sessions } = sessionsListSchema.parse((await request(app).get("/v1/sessions")).body);

    // Assert: the CLI mode stays off in the demo (`bugs` FR-05), so both read it first; the held one takes no reply whatever it.
    expect(sessions.find((s) => s.id === "6e2c9a14-3b7d-4f05-a8c1-d5e0b9f72a36")).toMatchObject({ isClosed: true, canReply: true, replyBlock: "cli_off" });
    expect(sessions.find((s) => s.id === "a3f8d061-9c2e-4b74-8d15-e7b0c4a92f58")).toMatchObject({ canReply: false, replyBlock: "cli_off" });
  });
  it("cuts the turn of the working background session, or sends it a message now (sessions-live FR-151, FR-236)", async () => {
    // Arrange
    const id = "5c8a2e47-1f9d-4b36-a0e5-7d3b9c1f6a82";
    const app = await demoApp();
    await request(app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
    const read = async () => sessionsListSchema.parse((await request(app).get("/v1/sessions")).body).sessions.find((s) => s.id === id);
    const before = await read();

    // Act
    await request(app).post(`/v1/sessions/${id}/turn/stop`).expect(204);
    const cut = await read();
    const sent = await request(app).post(`/v1/sessions/${id}/queue/send`).send({ prompt: "Reprends par les tests" });

    // Assert
    expect(before).toMatchObject({ state: "working", replyBlock: "working", isInBackground: true });
    expect(cut).toMatchObject({ state: "turn-ended", isStopped: false, isClosed: false, canReply: true });
    expect(sent.status).toBe(204);
  });
  // `session` BR-114: what the browser test reads of the references shown as pills.
  it("seeds a thread and a queued message citing known, archived and unknown tickets and sessions, and two open sessions of the same title", async () => {
    // Arrange
    const app = await demoApp();
    const id = "3b6d9f12-5a8c-4e07-b1d4-7c0e2a5f8b69";

    // Act
    const { sessions } = sessionsListSchema.parse((await request(app).get("/v1/sessions").expect(200)).body);
    const { messages } = conversationSchema.parse((await request(app).get(`/v1/sessions/${id}/conversation`).expect(200)).body);
    const { items } = queuedRepliesResponseSchema.parse((await request(app).get(`/v1/sessions/${id}/queue`).expect(200)).body);
    const harbor = projectsResponseSchema.parse((await request(app).get("/v1/projects")).body).projects.find((p) => p.name === "harbor-mobile");
    const ticketsPath = `/v1/projects/${harbor?.id ?? ""}/tickets`;
    // `ticket` BR-26: the archived ones come from a read of their own.
    const tickets = [ticketsPath, `${ticketsPath}?status=archived`].map((path) => request(app).get(path).expect(200));
    const known = (await Promise.all(tickets)).flatMap((res) => ticketsResponseSchema.parse(res.body).tickets);

    // Assert
    const title = sessions.find((s) => s.id === id)?.title;
    expect(sessions.filter((s) => s.title === title && !s.isArchived)).toHaveLength(2);
    const thread = messages.flatMap((m) => m.parts).map((p) => (p.kind === "text" ? p.text : "")).join("\n");
    for (const text of [thread, items.map((i) => i.prompt).join("\n")]) {
      const cited = [...text.matchAll(/@([0-9a-f-]{36})/g)].map((m) => sessions.find((s) => s.id === m[1])?.isArchived);
      expect(cited).toEqual(expect.arrayContaining([false, true]));
      const statuses = [...text.matchAll(/#(\d+)/g)].map((m) => known.find((t) => t.id === Number(m[1]))?.status);
      expect(statuses).toEqual(expect.arrayContaining(["review", "archived", undefined]));
    }
    expect(thread).toContain("@00000000-1111-4222-8333-444444444444");
  });

  it("gives the CLI sessions b81e0c44 and 5c8a2e47 and the stuck launch a background process, and an App session none", async () => {
    // Arrange
    const app = await demoApp();
    const { sessions } = sessionsListSchema.parse((await request(app).get("/v1/sessions")).body);

    // Assert
    expect(sessions.filter((s) => s.isInBackground).map((s) => s.id).sort()).toEqual(["3b6d9f12-5a8c-4e07-b1d4-7c0e2a5f8b69", "3c9e1f7a-5b2d-4e80-9f16-a7d4c2b8e053", "5c8a2e47-1f9d-4b36-a0e5-7d3b9c1f6a82", "b81e0c44-6a2f-4c19-8d3e-5f07a9c2e611"]);
    expect(sessions.some((s) => s.origin === "app" && !s.isInBackground)).toBe(true);
  });

  it("seeds a conversation of over 200 messages with each kind of part, and one for a session outside selo", async () => {
    // Arrange
    const app = await demoApp();
    const { sessions } = sessionsListSchema.parse((await request(app).get("/v1/sessions")).body);
    const outside = sessions.find((s) => s.isOutsideSelo);

    // Act
    const latest = conversationSchema.parse((await request(app).get("/v1/sessions/3f9c2a71-5b0e-4d8a-9c1f-a2e7b6d40c13/conversation")).body);
    const older = conversationSchema.parse((await request(app).get(`/v1/sessions/3f9c2a71-5b0e-4d8a-9c1f-a2e7b6d40c13/conversation?before=${latest.before}`)).body);
    const ofOutside = conversationSchema.parse((await request(app).get(`/v1/sessions/${outside?.id}/conversation`)).body);

    // Assert
    expect(latest.messages).toHaveLength(200);
    expect(latest.before).not.toBeNull();
    const parts = [...older.messages, ...latest.messages].flatMap((m) => m.parts);
    expect(new Set(parts.map((p) => p.kind))).toEqual(new Set(["text", "pasted", "image", "tool", "attachment"]));
    expect(older.messages[0]?.parts).toEqual([{ kind: "text", text: "/selo-flow:build .planning/blueprints/2026-11-14-monthly-balance.md" }]);
    expect(older.before).toBeNull();
    expect(latest.messages.flatMap((m) => (m.received ? [[m.received.kind, m.received.sessionId, m.received.isFailed, m.received.typed.length]] : []))).toEqual([
      ["report", null, false, 0],
      ["report", null, false, 0],
      ["session", "2b8f6c15-4e7d-4a91-b3c0-8d2e5f6a1b97", false, 0],
      ["report", null, true, 0],
      ["selo-ops", null, false, 0],
      ["selo-ops", null, false, 0],
      ["session", null, false, 1],
    ]);
    expect(ofOutside.messages.length).toBeGreaterThan(0);
  });

  // `life` BR-02, BR-04, BR-06: LifeOS's Areas, to-dos in every group and a vault in « démo », its notes read.
  it("seeds LifeOS with late, today's and later to-dos, favourites and a demo vault of notes", async () => {
    // Arrange
    const app = await demoApp();

    // Act
    const life = lifeSchema.parse((await request(app).get("/v1/life").expect(200)).body);
    const { notes } = notesResponseSchema.parse((await request(app).get("/v1/life/notes").expect(200)).body);

    // Assert
    expect(life.areas.map((a) => a.name)).toEqual(["Aria", "Santé", "Maison", "Admin et finances"]);
    expect(new Set(life.todos.map((t) => t.dueState))).toEqual(new Set(["late", "today", null]));
    expect(life.todos.some((t) => t.doneOn !== null)).toBe(true);
    expect(life.favourites.some((f) => f.filing === null)).toBe(true);
    expect(life.vault.state).toBe("demo");
    expect(notes.find((n) => n.title === "Plan de lancement")?.filing).toEqual({ kind: "project", id: life.projects.find((p) => p.name === "Aria Cuisine")?.id });
    expect(life.counts.notes).toBe(notes.length);
    // `life` BR-03: one reminder already in the centre.
    const centre = notificationsSchema.parse((await request(app).get("/v1/notifications").expect(200)).body).notifications;
    expect(centre.filter((n) => n.state === "reminder").map((n) => n.title)).toEqual(["Déclarer la TVA du trimestre"]);
  });
});
