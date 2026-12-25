import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createApp } from "./app.js";
import { readConfig } from "./config.js";
import { migrateDatabase, openDatabase } from "./db/client.js";
import { seedDemo } from "./seed/demo.js";
import { createDemoLauncher, createDemoPusher, createDemoStopper, createDemoTranscriber, createDemoUsageReader, demoFolderOpener, demoTerminal } from "./seed/demo.launcher.js";
import { createDemoEstimator } from "./seed/demo.todos.js";
import { seedDemoUpdate } from "./seed/demo.update.js";
import { seedDemoSetups } from "./seed/demo.setups.js";
import { seedDemoServers } from "./seed/demo.servers.js";
import { createDemoPrerequisites, demoPrerequisitesOf } from "./seed/demo.prerequisites.js";
import { seedDemoTrust } from "./seed/demo.trust.js";
import { createDemoInstances } from "./seed/demo.instance.js";
import { createInstanceTool } from "./features/projects/projects.instance.js";
import { createDemoSettingsOverview } from "./seed/demo.settings.js";
import { seedDemoTestQueue } from "./seed/demo.testqueue.js";
import { createAppSettingsRepository } from "./features/settings/settings.repository.js";
import { normRoot } from "./features/sessions/sessions.outside.js";
import { readVersion } from "./features/health/health.routes.js";
import { systemClock } from "./shared/clock.js";

// The demo the browser tests run on: an in-memory database, migrated and seeded at each start, on its
// own port (PORT, given by a run of the app on its slot). Nothing persists, and the developer's server and
// data are never touched: the ops export, Claude Code's status files and transcripts, and the projects' folders it
// reads, and the settings file it writes, are in a fresh temporary folder, never ~/.claude. Its own rebuild state, nothing pending and every target built one minor ahead (`app` FR-27), unless REBUILD_STATE_FILE names one (`app` FR-22). The demo's session links are seeded in the database.
const port = Number(process.env.PORT ?? "3101");
// Its long form: git and `landing.mjs` read none of Windows' short one (`SELODE~1`) as the same folder.
const demoDir = realpathSync.native(mkdtempSync(join(tmpdir(), "selo-ops-demo-")));
const folders = {
  opsDir: join(demoDir, "selo"),
  claudeSessionsDir: join(demoDir, "claude", "sessions"),
  claudeProjectsDir: join(demoDir, "claude", "projects"),
  claudePluginsFile: join(demoDir, "claude", "plugins", "installed_plugins.json"),
  claudeSettingsFile: join(demoDir, "claude", "settings.json"),
  // `project` BR-65: never the person's ~/.claude.json.
  claudeConfigFile: join(demoDir, "claude", ".claude.json"),
  codeDir: join(demoDir, "code"),
  scratchDir: join(demoDir, "scratch"),
  // Always its own: the demo seeds its bug list, never a real one (BUGS_DIR).
  bugsDir: join(demoDir, "scratch", "bugs"),
  // `session` BR-55: the files attached to a seeded message.
  attachmentsDir: join(demoDir, "attachments"),
};
const db = openDatabase();
await migrateDatabase(db);
await seedDemo(db, systemClock, folders);
const servers = await seedDemoServers(normRoot(folders.codeDir), systemClock.now().getTime(), createAppSettingsRepository(db));
await seedDemoSetups(db, systemClock.now().getTime(), folders);
// `project` BR-56: « File de test » runs this checkout's `landing.mjs`, which reads the live sessions here, never in ~/.claude.
process.env.SELO_CLAUDE_HOME = dirname(folders.claudeSessionsDir);
const apiUrl = `http://127.0.0.1:${String(port)}`;
const instances = createDemoInstances(servers, createInstanceTool({ pluginsFile: folders.claudePluginsFile, apiUrl }));
const testQueue = await seedDemoTestQueue(db, systemClock.now().getTime(), folders, createDemoLauncher(), instances);
const { opsDir, claudeSessionsDir, claudeProjectsDir, claudePluginsFile, claudeSettingsFile, claudeConfigFile } = folders;
seedDemoTrust(claudeConfigFile, folders.codeDir);
// The same depth from src/ and dist/, as the health route reads it.
const update = seedDemoUpdate(join(demoDir, "update"), readVersion(new URL("../../VERSION", import.meta.url)), systemClock.now());
// `project` BR-31: the demo's plugins are no install: a rescan lists nothing new, and succeeds.
const demoScanner = { scan: async () => {} };
// Every seeded process bears the demo's own pid: one stopped counts as ended once its status file is gone.
const app = createApp({ db, clock: systemClock, opsDir, claudeSessionsDir, claudeProjectsDir, claudePluginsFile, claudeSettingsFile, claudeConfigFile, todoEstimator: createDemoEstimator(), sessionLauncher: testQueue.launcher, sessionStopper: createDemoStopper(claudeSessionsDir), isProcessAlive: () => false, pusher: createDemoPusher(), transcriber: createDemoTranscriber(), usageReader: createDemoUsageReader(systemClock), homeDir: demoDir, folderOpener: demoFolderOpener, claudeTerminal: demoTerminal, allowedHosts: readConfig().allowedHosts, rebuildStateFile: readConfig().REBUILD_STATE_FILE ?? update.stateFile, distDir: update.distDir, appChangelogFile: update.changelogFile, apiUrl, bugMonitor: { root: join(folders.codeDir, "selo-ops"), bugsDir: folders.bugsDir }, attachmentsDir: folders.attachmentsDir, diskFolders: { database: [join(demoDir, "pglite")], installers: [update.distDir] }, serverRunner: instances.runner, serverSystem: instances.system, instanceTool: instances.tool, projectScanner: demoScanner, prerequisiteTools: createDemoPrerequisites(folders, demoPrerequisitesOf(process.env.DEMO_PREREQUISITES)), settingsOverview: createDemoSettingsOverview(folders.codeDir) });
app.listen(port, "127.0.0.1", () => {
  console.log(`api demo listening on http://127.0.0.1:${port}, reading ${demoDir}`);
});
// `life` BR-03: the demo raises its reminders too (through its fake pusher); its vault is never synced.
setInterval(() => void app.lifeReminders.tick().catch((error: unknown) => console.error("reminders failed:", error instanceof Error ? error.message : error)), 30_000);
// `project` BR-57 to BR-61: its test queue moves on as the real one does, a pass once the last one ended.
const followTests = () =>
  setTimeout(() => {
    void app.testQueue
      .tick()
      .catch((error: unknown) => console.error("test queue failed:", error instanceof Error ? error.message : error))
      .finally(followTests);
  }, 3_000);
followTests();
// `server` BR-13: so do its turns on an instance.
const followInstances = () =>
  setTimeout(() => {
    void app.instanceQueue
      .tick()
      .catch((error: unknown) => console.error("instance queue failed:", error instanceof Error ? error.message : error))
      .finally(followInstances);
  }, 3_000);
followInstances();
