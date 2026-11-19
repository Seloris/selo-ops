import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "./app.js";
import { readConfig } from "./config.js";
import { migrateDatabase, openDatabase } from "./db/client.js";
import { seedDemo } from "./seed/demo.js";
import { createDemoLauncher, createDemoPusher, createDemoScreenReader, createDemoStopper, createDemoTranscriber, createDemoUsageReader, demoFolderOpener } from "./seed/demo.launcher.js";
import { createDemoQuestionRunner } from "./seed/demo.questions.js";
import { createDemoEstimator } from "./seed/demo.todos.js";
import { systemClock } from "./shared/clock.js";

// The demo the browser tests run on: an in-memory database, migrated and seeded at each start, on its
// own port (PORT, given by a run of the app on its slot). Nothing persists, and the developer's server and
// data are never touched: the ops export, Claude Code's status files and transcripts, and the projects' folders it
// reads, and the settings file it writes, are in a fresh temporary folder, never ~/.claude. No rebuild state unless REBUILD_STATE_FILE names one (`app` FR-22). The demo's session links are seeded in the database.
const port = Number(process.env.PORT ?? "3101");
const demoDir = mkdtempSync(join(tmpdir(), "selo-ops-demo-"));
const folders = {
  opsDir: join(demoDir, "selo"),
  claudeSessionsDir: join(demoDir, "claude", "sessions"),
  claudeProjectsDir: join(demoDir, "claude", "projects"),
  claudePluginsFile: join(demoDir, "claude", "plugins", "installed_plugins.json"),
  claudeSettingsFile: join(demoDir, "claude", "settings.json"),
  codeDir: join(demoDir, "code"),
  scratchDir: join(demoDir, "scratch"),
  // Always its own: the demo seeds its bug list, never a real one (BUGS_DIR).
  bugsDir: join(demoDir, "scratch", "bugs"),
};
const db = openDatabase();
await migrateDatabase(db);
await seedDemo(db, systemClock, folders);
const { opsDir, claudeSessionsDir, claudeProjectsDir, claudePluginsFile, claudeSettingsFile } = folders;
createApp({ db, clock: systemClock, opsDir, claudeSessionsDir, claudeProjectsDir, claudePluginsFile, claudeSettingsFile, questionRunner: createDemoQuestionRunner(), todoEstimator: createDemoEstimator(), sessionLauncher: createDemoLauncher(), sessionStopper: createDemoStopper(), sessionScreenReader: createDemoScreenReader(), pusher: createDemoPusher(), transcriber: createDemoTranscriber(), usageReader: createDemoUsageReader(systemClock), folderOpener: demoFolderOpener, allowedHosts: readConfig().allowedHosts, rebuildStateFile: readConfig().REBUILD_STATE_FILE, apiUrl: `http://127.0.0.1:${String(port)}`, bugMonitor: { root: join(folders.codeDir, "selo-ops"), bugsDir: folders.bugsDir } }).listen(port, "127.0.0.1", () => {
  console.log(`api demo listening on http://127.0.0.1:${port}, reading ${demoDir}`);
});
