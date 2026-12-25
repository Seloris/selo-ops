import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createApp } from "./app.js";
import { readConfig } from "./config.js";
import { migrateDatabase, openDatabase } from "./db/client.js";
import { createQuestionRepository } from "./features/questions/questions.repository.js";
import { createClaudeLauncher } from "./features/launches/launches.launcher.js";
import { createSystemFolderOpener } from "./features/bugs/bugs.opener.js";
import { createDesktopRestarter } from "./features/builds/builds.restarter.js";
import { createWhisperTranscriber } from "./features/dictation/dictation.transcriber.js";
import { createPrerequisiteTools } from "./features/prerequisites/prerequisites.tools.js";
import { createWebPusher } from "./features/push/push.pusher.js";
import { isBaseCheckout } from "./features/projects/projects.instance.js";
import { createClaudeRunner } from "./features/questions/questions.runner.js";
import { ESTIMATE_MODEL } from "./features/todos/todos.estimate.js";
import { createClaudeStopper } from "./features/sessions/sessions.stopper.js";
import { endStaleLiveSessions, pruneDeadProjectFiles } from "./features/sessions/sessions.export.js";
import { isPidAlive, readStatusFiles } from "./features/sessions/sessions.outside.js";
import { createRemoteService } from "./features/remote/remote.service.js";
import { createClaudeTerminal } from "./features/trust/trust.terminal.js";
import { createClaudeUsageReader } from "./features/usage/usage.reader.js";
import { createPluginRunner } from "./features/servers/servers.runner.js";
import { createSystem } from "./features/servers/servers.system.js";
import { systemClock } from "./shared/clock.js";
import { bindLoopback, bindPort, DATA_FOLDER_HELD_EXIT, lockDataDir } from "./shared/listen.js";

const config = readConfig();
// `session` BR-38: a second API on this port stops here, before it opens the database the first one holds.
const { serve } = await bindPort(config.PORT, config.API_HOST);
const phone = config.PHONE_PORT === undefined ? null : await bindLoopback(config.PHONE_PORT);
// `desktop` BR-03: another live API on this data folder, whatever its port, stops this one too.
await lockDataDir(config.PGLITE_DIR).catch((error: unknown) => {
  if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE") throw error;
  console.error(`the data folder ${config.PGLITE_DIR} is held by another running API (the desktop app's, or a dev run of this checkout): stop it first`);
  process.exit(DATA_FOLDER_HELD_EXIT);
});
const db = openDatabase(config.PGLITE_DIR);
await migrateDatabase(db);
// `question` BR-04: an old headless run cut by the previous stop has no process left to answer.
await createQuestionRepository(db).interruptRunning(systemClock.now());
// `session` BR-32: a setting the read side already treats as optional never keeps the API from starting.
try {
  createRemoteService({ opsDir: config.opsDir, clock: systemClock }).prepare();
} catch (error) {
  console.warn("phone mode not turned on:", error instanceof Error ? error.message : error);
}
// `session` BR-66, `project` BR-10: the export's dead files purged at start, then once a day; the reader's cache drops them.
const purgeOpsExport = () => {
  try {
    const live = new Set(readStatusFiles(config.claudeSessionsDir).filter((s) => isPidAlive(s.pid)).map((s) => s.sessionId));
    const { ended } = endStaleLiveSessions(config.opsDir, systemClock.now(), live);
    console.log(`stale live export sessions: ${String(ended)} ended`);
  } catch (error) {
    console.warn("stale live export sessions not ended:", error instanceof Error ? error.message : error);
  }
  try {
    const { skipped, deleted } = pruneDeadProjectFiles(config.opsDir, systemClock.now());
    console.log(`dead project export files: ${String(deleted)} deleted, ${String(skipped)} skipped`);
  } catch (error) {
    console.warn("dead project export files not pruned:", error instanceof Error ? error.message : error);
  }
};
purgeOpsExport();
setInterval(purgeOpsExport, 24 * 60 * 60 * 1000);
const app = createApp({
  db,
  clock: systemClock,
  opsDir: config.opsDir,
  claudeSessionsDir: config.claudeSessionsDir,
  claudeProjectsDir: config.claudeProjectsDir,
  claudePluginsFile: config.claudePluginsFile,
  claudeSettingsFile: config.claudeSettingsFile,
  claudeConfigFile: config.claudeConfigFile,
  todoEstimator: createClaudeRunner({ bin: config.CLAUDE_BIN, options: { model: ESTIMATE_MODEL, tools: "" } }),
  sessionLauncher: createClaudeLauncher({ bin: config.CLAUDE_BIN, jobsDir: config.claudeJobsDir, apiUrl: config.apiUrl }),
  sessionStopper: createClaudeStopper({ bin: config.CLAUDE_BIN }),
  pusher: createWebPusher(),
  transcriber: createWhisperTranscriber(),
  homeDir: homedir(),
  folderOpener: createSystemFolderOpener(),
  claudeTerminal: createClaudeTerminal({ bin: config.CLAUDE_BIN }),
  usageReader: createClaudeUsageReader({ readCredentials: () => readFileSync(config.claudeCredentialsFile, "utf8"), fetch: globalThis.fetch, clock: systemClock }),
  allowedHosts: config.allowedHosts,
  webDir: config.WEB_DIST_DIR,
  rebuildStateFile: config.rebuildStateFile,
  distDir: config.distDir,
  appChangelogFile: config.appChangelogFile,
  apiRestarter: config.SELO_DESKTOP_EXE === undefined ? undefined : createDesktopRestarter({ exe: config.SELO_DESKTOP_EXE }),
  apiUrl: config.apiUrl,
  bugMonitor: config.bugMonitor,
  attachmentsDir: config.attachmentsDir,
  diskFolders: config.diskFolders,
  serverRunner: createPluginRunner({ pluginsFile: config.claudePluginsFile, apiUrl: config.apiUrl }),
  serverSystem: createSystem(),
  prerequisiteTools: createPrerequisiteTools({ bin: config.CLAUDE_BIN }),
  sharedReadsMs: 1000,
  processKeptMs: 30_000,
});
serve(app);
phone?.serve(app);
console.log(`api listening on http://${config.API_HOST}:${config.PORT}, reading ${config.opsDir}`);

// app FR-15: the sessions watched every 5 s, the app open or not; the next tick waits for this one, and a failed one
// never stops the watch.
const WATCH_MS = 5000;
const watch = app.pushWatch();
const watchLoop = async () => {
  try {
    await watch.tick();
  } catch (error) {
    console.error("watch failed:", error instanceof Error ? error.message : error);
  }
  setTimeout(() => void watchLoop(), WATCH_MS);
};
void watchLoop();

// `server` BR-06, BR-07: the keeper every 2 s, the next tick waiting for this one; a failed one never stops it.
const KEEPER_MS = 2000;
const keeperLoop = async () => {
  try {
    await app.serverKeeper.tick();
  } catch (error) {
    console.error("server keeper failed:", error instanceof Error ? error.message : error);
  }
  setTimeout(() => void keeperLoop(), KEEPER_MS);
};
void keeperLoop();

// `life` BR-03: the reminders every 30 s, BR-06: the vault's sync every 10 minutes (its first 10 s after start); each
// next tick waits for this one, and a failed one never stops it.
const runEvery = (name: string, tick: () => Promise<void>, everyMs: number, firstMs = everyMs) => {
  const loop = async () => {
    try {
      await tick();
    } catch (error) {
      console.error(`${name} failed:`, error instanceof Error ? error.message : error);
    }
    setTimeout(() => void loop(), everyMs);
  };
  setTimeout(() => void loop(), firstMs);
};
runEvery("reminders", app.lifeReminders.tick, 30_000, 0);
runEvery("vault sync", app.vaultSync.tick, 10 * 60_000, 10_000);

// `project` BR-18: the merged worktrees removed on their own, apart from the watch since a removal may take minutes; the
// next tick waits for this one, and a failed one never stops it. Only the API of Selo Ops' base checkout (`.git` a folder):
// its data holds the switch and the landings, while a worktree's dev API has its own.
const SWEEP_MS = 10_000;
if (isBaseCheckout(config.bugMonitor.root)) {
  const sweep = app.worktreeSweep();
  const sweepLoop = async () => {
    try {
      await sweep.tick();
    } catch (error) {
      console.error("worktree cleanup failed:", error instanceof Error ? error.message : error);
    }
    setTimeout(() => void sweepLoop(), SWEEP_MS);
  };
  void sweepLoop();
  // `settings` BR-35: Selo Ops' own landings, here alone for the same reason: two APIs would each land the same entry.
  runEvery("automatic landing", app.autoLanding().tick, SWEEP_MS);
  // `project` BR-57: the worktrees of the branches waiting for their test, freed here alone too.
  runEvery("test queue", app.testQueue.tick, SWEEP_MS);
  // `server` BR-13: the turns on a project's one instance of its app, given here alone too.
  runEvery("instance queue", app.instanceQueue.tick, WATCH_MS);
}
