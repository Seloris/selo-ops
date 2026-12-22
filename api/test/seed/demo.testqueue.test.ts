import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/app.js";
import { migrateDatabase, openDatabase } from "../../src/db/client.js";
import { landingsResponseSchema, projectsResponseSchema, takenViewSchema } from "../../src/features/projects/projects.schema.js";
import { sessionsListSchema } from "../../src/features/sessions/sessions.schema.js";
import { createAppSettingsRepository } from "../../src/features/settings/settings.repository.js";
import { ticketsResponseSchema } from "../../src/features/tickets/tickets.schema.js";
import { seedDemo } from "../../src/seed/demo.js";
import { createDemoLauncher, createDemoPusher, createDemoStopper, createDemoTranscriber, createDemoUsageReader, demoFolderOpener } from "../../src/seed/demo.launcher.js";
import { createDemoEstimator } from "../../src/seed/demo.todos.js";
import { createDemoSettingsOverview } from "../../src/seed/demo.settings.js";
import { seedDemoServers } from "../../src/seed/demo.servers.js";
import { DEMO_QUEUES, seedDemoTestQueue } from "../../src/seed/demo.testqueue.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { normRoot } from "../../src/features/sessions/sessions.outside.js";
import { systemClock, type Clock } from "../../src/shared/clock.js";

// `workbench` FR-77 to FR-83: the states and the moves the browser test needs, through the real `landing.mjs`.
describe("demo test queue", { timeout: 120_000 }, () => {
  let app: ReturnType<typeof createApp>;
  let appAt: (clock: Clock) => ReturnType<typeof createApp>;
  let dir: string;
  const ids = new Map<string, string>();

  beforeAll(async () => {
    // The long form, as `demo.ts`; never the prefix of a demo's own folder, which a cleanup by hand may delete mid-run.
    dir = realpathSync.native(mkdtempSync(join(tmpdir(), "selo-ops-queue-seed-")));
    const folders = {
      opsDir: join(dir, "selo"), claudeSessionsDir: join(dir, "claude", "sessions"), claudeProjectsDir: join(dir, "claude", "projects"), claudePluginsFile: join(dir, "claude", "plugins", "installed_plugins.json"),
      claudeSettingsFile: join(dir, "claude", "settings.json"), codeDir: join(dir, "code"), scratchDir: join(dir, "scratch"), bugsDir: join(dir, "scratch", "bugs"), attachmentsDir: join(dir, "attachments"),
    };
    vi.stubEnv("SELO_CLAUDE_HOME", dirname(folders.claudeSessionsDir));
    const db = openDatabase();
    await migrateDatabase(db);
    await seedDemo(db, systemClock, folders);
    const servers = await seedDemoServers(normRoot(folders.codeDir), systemClock.now().getTime(), createAppSettingsRepository(db));
    const { launcher } = await seedDemoTestQueue(db, systemClock.now().getTime(), folders, createDemoLauncher(0), 100);
    await createAppSettingsRepository(db).setCliLaunch(true);
    appAt = (clock) => createApp({ db, clock, ...folders, sessionLauncher: launcher, sessionStopper: createDemoStopper(folders.claudeSessionsDir, 0), isProcessAlive: () => false, apiUrl: "http://127.0.0.1:3101", serverRunner: servers.runner, serverSystem: servers.system, todoEstimator: createDemoEstimator(10), pusher: createDemoPusher(), transcriber: createDemoTranscriber(), usageReader: createDemoUsageReader(systemClock), folderOpener: demoFolderOpener, bugMonitor: { root: join(folders.codeDir, "selo-ops"), bugsDir: folders.bugsDir }, settingsOverview: createDemoSettingsOverview(folders.codeDir) });
    app = appAt(systemClock);
    for (const p of projectsResponseSchema.parse((await request(app).get("/v1/projects").expect(200)).body).projects) ids.set(p.name, p.id);
  }, 120_000);
  afterAll(() => {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  });

  const landings = async (name: string) => landingsResponseSchema.parse((await request(app).get(`/v1/projects/${ids.get(name) ?? name}/landings`).expect(200)).body);
  const underTest = async (name: string) => (await landings(name)).testQueue?.underTest ?? null;
  const post = (name: string, action: string, body: object = {}) => request(app).post(`/v1/projects/${ids.get(name) ?? name}/landings/date-filter/${action}`).send(body);
  const until = (check: () => Promise<void>) => vi.waitFor(async () => {
    await app.testQueue.tick();
    await check();
  }, { timeout: 40_000, interval: 300 });

  it("holds one project per state, kept by the first ticks", async () => {
    // Act
    await app.testQueue.tick();
    const views = new Map(await Promise.all(DEMO_QUEUES.map(async ({ name }) => [name, await landings(name)] as const)));

    // Assert
    expect(Object.fromEntries([...views].map(([name, v]) => [name, v.testQueue?.underTest?.state ?? null]))).toEqual(Object.fromEntries(DEMO_QUEUES.map(({ name, row }) => [name, row?.state ?? null])));
    expect(views.get("queue-updating")?.testQueue?.underTest).toMatchObject({ conflicts: ["src/date-filter.ts"], agent: "working" });
    expect(views.get("queue-correcting")?.testQueue?.underTest).toMatchObject({ agent: "working", problem: expect.stringContaining("minutes") as string });
    expect(views.get("queue-retest")?.testQueue?.underTest).toMatchObject({ passes: 2, fix: expect.stringContaining("minutes") as string });
    expect(views.get("queue-merge-failed")?.testQueue?.underTest?.failure?.code).toBe("landing_failed");
    expect(views.get("queue-abandoned")?.testQueue?.abandoned).toMatchObject([{ branch: "claude/date-filter", worktree: "date-filter", migrations: ["0002_delivery_date"] }]);
    expect(views.get("queue-waiting")?.entries.map((e) => [e.worktree, e.test?.isAwaiting, (e.migrations ?? []).length])).toEqual(expect.arrayContaining([["date-filter", true, 1], ["csv-export", true, 0], ["dark-mode", false, 1]]));
    const { tickets } = ticketsResponseSchema.parse((await request(app).get(`/v1/projects/${ids.get("queue-testing") ?? ""}/tickets`).expect(200)).body);
    expect(tickets[0]?.status).toBe("review");
    expect(sessionsListSchema.parse((await request(app).get("/v1/sessions").expect(200)).body).sessions.length).toBeGreaterThan(DEMO_QUEUES.length);
  });

  it("keeps its agents at work however long it stays open", async () => {
    // Arrange
    const later = appAt({ now: () => new Date(Date.now() + 30 * 60_000) });

    // Act
    await later.testQueue.tick();

    // Assert
    for (const [name, state] of [["queue-updating", "updating"], ["queue-correcting", "correcting"], ["queue-merging", "merging"]]) {
      const view = landingsResponseSchema.parse((await request(later).get(`/v1/projects/${ids.get(name ?? "") ?? ""}/landings`).expect(200)).body);
      expect(view.testQueue?.underTest).toMatchObject({ state, agent: "working" });
    }
  });

  it("holds an untested branch with a migration for its review, merged by « Valider et merger »", async () => {
    // Arrange
    const held = async () => sessionsListSchema.parse((await request(app).get("/v1/sessions").expect(200)).body).sessions.find((s) => s.landingEntry?.isHeld === true && s.folder.includes("/queue-abandoned/"));
    const session = await held();
    expect(session?.landingEntry).toMatchObject({ worktree: "dark-mode", isAwaitingTest: false, untestedMigrations: ["0002_theme"] });

    // Act
    const { body } = await request(app).post(`/v1/sessions/${session?.id ?? ""}/review/validate`).send({ runId: session?.runId }).expect(200);

    // Assert
    expect(body).toMatchObject({ landing: "started" });
    await until(async () => expect((await landings("queue-abandoned")).entries.map((e) => e.worktree)).toEqual(["csv-export"]));
  });

  it("names the uncommitted file of the dirty one", async () => {
    // Act
    const problem = (await post("queue-dirty", "test").expect(409)).body as ProblemDetails;

    // Assert
    expect(problem).toMatchObject({ code: "checkout_dirty", files: [{ file: "src/deliveries.ts" }] });
  });

  it("goes from « Tester » to a problem fixed, then merged, the next branch offered", async () => {
    // Act, Assert
    expect(takenViewSchema.parse((await post("queue-waiting", "test").expect(200)).body).state).toBe("testing");
    expect(takenViewSchema.parse((await post("queue-waiting", "problem", { text: "Les minutes manquent" }).expect(200)).body).state).toBe("correcting");
    await until(async () => expect(await underTest("queue-waiting")).toMatchObject({ state: "retest", passes: 2 }));
    await post("queue-waiting", "validate").expect(200);
    await until(async () => expect(await underTest("queue-waiting")).toBeNull());
    const { entries } = await landings("queue-waiting");
    expect(entries.map((e) => e.worktree)).not.toContain("date-filter");
    expect(execFileSync("git", ["log", "-1", "--format=%s", "main"], { cwd: join(dir, "code", "queue-waiting"), encoding: "utf8" }).trim()).toBe("feat(home): filter deliveries by date");
  });

  it("moves the ticket of a branch validated to « Mergé », its entry in the changelog", async () => {
    // Act
    await post("queue-testing", "validate").expect(200);
    await until(async () => expect(await underTest("queue-testing")).toBeNull());

    // Assert
    await until(async () => {
      const { tickets } = ticketsResponseSchema.parse((await request(app).get(`/v1/projects/${ids.get("queue-testing") ?? ""}/tickets`).expect(200)).body);
      expect(tickets[0]).toMatchObject({ status: "done", stall: null });
    });
    expect(execFileSync("git", ["show", "main:.planning/changelog.md"], { cwd: join(dir, "code", "queue-testing"), encoding: "utf8" })).toContain("- Ajouté — Les livraisons se filtrent par date.");
  });

  it("abandons with a reminder", async () => {
    // Act
    await post("queue-retest", "abandon").expect(204);

    // Assert
    expect((await landings("queue-retest")).testQueue).toMatchObject({ underTest: null, abandoned: [{ migrations: ["0002_delivery_date"] }] });
  });
});
