import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import request from "supertest";
import { afterAll, beforeAll, vi } from "vitest";
import { createApp } from "../../src/app.js";
import { migrateDatabase, openDatabase } from "../../src/db/client.js";
import { landingsResponseSchema, projectsResponseSchema } from "../../src/features/projects/projects.schema.js";
import { createAppSettingsRepository } from "../../src/features/settings/settings.repository.js";
import { seedDemo } from "../../src/seed/demo.js";
import { createDemoLauncher, createDemoPusher, createDemoStopper, createDemoTranscriber, createDemoUsageReader, demoFolderOpener, demoTerminal } from "../../src/seed/demo.launcher.js";
import { createDemoEstimator } from "../../src/seed/demo.todos.js";
import { createDemoPrerequisites } from "../../src/seed/demo.prerequisites.js";
import { createDemoInstances } from "../../src/seed/demo.instance.js";
import { createInstanceTool } from "../../src/features/projects/projects.instance.js";
import { createDemoSettingsOverview } from "../../src/seed/demo.settings.js";
import { seedDemoServers } from "../../src/seed/demo.servers.js";
import { seedDemoTestQueue } from "../../src/seed/demo.testqueue.js";
import { normRoot } from "../../src/features/sessions/sessions.outside.js";
import { systemClock, type Clock } from "../../src/shared/clock.js";

// The demo with its test queue, one project per state; `useDemoQueues()` seeds one for the file that calls it.
export let app: ReturnType<typeof createApp>;
export let appAt: (clock: Clock) => ReturnType<typeof createApp>;
export let dir: string;
export const ids = new Map<string, string>();
export const landings = async (name: string) => landingsResponseSchema.parse((await request(app).get(`/v1/projects/${ids.get(name) ?? name}/landings`).expect(200)).body);
export const underTest = async (name: string) => (await landings(name)).testQueue?.underTest ?? null;
export const post = (name: string, action: string, body: object = {}) => request(app).post(`/v1/projects/${ids.get(name) ?? name}/landings/date-filter/${action}`).send(body);
export const until = (check: () => Promise<void>) => vi.waitFor(async () => {
  await app.testQueue.tick();
  await check();
}, { timeout: 40_000, interval: 300 });

export function useDemoQueues({ apiUrl = "http://127.0.0.1:3101" }: { apiUrl?: string } = {}) {
  beforeAll(async () => {
    // The long form, as `demo.ts`; never the prefix of a demo's own folder, which a cleanup by hand may delete mid-run.
    dir = realpathSync.native(mkdtempSync(join(tmpdir(), "selo-ops-queue-seed-")));
    const folders = {
      opsDir: join(dir, "selo"), claudeSessionsDir: join(dir, "claude", "sessions"), claudeProjectsDir: join(dir, "claude", "projects"), claudePluginsFile: join(dir, "claude", "plugins", "installed_plugins.json"),
      claudeSettingsFile: join(dir, "claude", "settings.json"), claudeConfigFile: join(dir, "claude", ".claude.json"), codeDir: join(dir, "code"), scratchDir: join(dir, "scratch"), bugsDir: join(dir, "scratch", "bugs"), attachmentsDir: join(dir, "attachments"),
    };
    vi.stubEnv("SELO_CLAUDE_HOME", dirname(folders.claudeSessionsDir));
    const db = openDatabase();
    await migrateDatabase(db);
    await seedDemo(db, systemClock, folders);
    const servers = await seedDemoServers(normRoot(folders.codeDir), systemClock.now().getTime(), createAppSettingsRepository(db));
    const instances = createDemoInstances(servers, createInstanceTool({ pluginsFile: folders.claudePluginsFile, apiUrl }));
    const { launcher } = await seedDemoTestQueue(db, systemClock.now().getTime(), folders, createDemoLauncher(0), instances, 100);
    await createAppSettingsRepository(db).setCliLaunch(true);
    appAt = (clock) => createApp({ db, clock, ...folders, sessionLauncher: launcher, sessionStopper: createDemoStopper(folders.claudeSessionsDir, 0), isProcessAlive: () => false, apiUrl, serverRunner: instances.runner, serverSystem: instances.system, instanceTool: instances.tool, todoEstimator: createDemoEstimator(10), pusher: createDemoPusher(), transcriber: createDemoTranscriber(), usageReader: createDemoUsageReader(systemClock), homeDir: dir, folderOpener: demoFolderOpener, claudeTerminal: demoTerminal, bugMonitor: { root: join(folders.codeDir, "selo-ops"), bugsDir: folders.bugsDir }, prerequisiteTools: createDemoPrerequisites(folders, undefined, 0), pushReach: { reach: "local-only" }, settingsOverview: createDemoSettingsOverview(folders.codeDir) });
    app = appAt(systemClock);
    for (const p of projectsResponseSchema.parse((await request(app).get("/v1/projects").expect(200)).body).projects) ids.set(p.name, p.id);
  }, 120_000);
  afterAll(() => {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  });
}
