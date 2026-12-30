import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../../src/app.js";
import { type Database, migrateDatabase, openDatabase } from "../../src/db/client.js";
import { type DemoFolders, seedDemo } from "../../src/seed/demo.js";
import { createDemoEstimator } from "../../src/seed/demo.todos.js";
import { createDemoLauncher, createDemoPusher, createDemoStopper, createDemoTranscriber, createDemoUsageReader, demoFolderOpener, demoTerminal } from "../../src/seed/demo.launcher.js";
import { createTestClock } from "../setup.js";
import { seedDemoServers } from "../../src/seed/demo.servers.js";
import { createAppSettingsRepository } from "../../src/features/settings/settings.repository.js";
import { normRoot } from "../../src/features/sessions/sessions.outside.js";
import { createDemoPrerequisites } from "../../src/seed/demo.prerequisites.js";
import { createDemoScanner } from "../../src/seed/demo.push.js";
import { createDemoSettingsOverview } from "../../src/seed/demo.settings.js";

// A demo seeded from nothing, its real repositories included (git processes): seconds, so the tests that only read share one.
// `seedMore`: what one test needs beside it.
export async function demoApp(seedMore: (db: Database, now: number, folders: DemoFolders) => Promise<void> = () => Promise.resolve()) {
  const dir = mkdtempSync(join(tmpdir(), "selo-ops-demo-test-"));
  const folders = {
    opsDir: join(dir, "selo"),
    claudeSessionsDir: join(dir, "claude", "sessions"),
    claudeProjectsDir: join(dir, "claude", "projects"),
    claudePluginsFile: join(dir, "claude", "plugins", "installed_plugins.json"),
    claudeSettingsFile: join(dir, "claude", "settings.json"), claudeConfigFile: join(dir, "claude", ".claude.json"),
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
  await seedMore(db, clock.now().getTime(), folders);
  return createApp({ db, clock, ...folders, serverRunner: servers.runner, serverSystem: servers.system, todoEstimator: createDemoEstimator(10), sessionLauncher: createDemoLauncher(0), sessionStopper: createDemoStopper(folders.claudeSessionsDir, 0), isProcessAlive: () => false, pusher: createDemoPusher(), transcriber: createDemoTranscriber(), usageReader: createDemoUsageReader(clock), homeDir: dir, folderOpener: demoFolderOpener, claudeTerminal: demoTerminal, apiUrl: "http://127.0.0.1:3101", bugMonitor: { root: join(folders.codeDir, "selo-ops"), bugsDir: folders.bugsDir }, prerequisiteTools: createDemoPrerequisites(folders, undefined, 0), projectScanner: createDemoScanner(folders.opsDir), pushReach: { reach: "local-only" }, settingsOverview: createDemoSettingsOverview(folders.codeDir) });
}
