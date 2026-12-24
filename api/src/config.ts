import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { CHANGELOG_FILE } from "./features/projects/projects.service.js";
import type { DiskFolders } from "./features/stats/stats.disk.js";

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  // The loopback address by default: the API serves the person's sessions and file diffs, never the local network.
  API_HOST: z.string().min(1).default("127.0.0.1"),
  // `desktop` BR-04: the phone's port, on the loopback addresses alone; the desktop app's « Build » alone gives it.
  PHONE_PORT: z.coerce.number().int().positive().optional(),
  PGLITE_DIR: z.string().default(".data/pglite"),
  SELO_OPS_DIR: z.string().optional(),
  CLAUDE_CONFIG_DIR: z.string().optional(),
  // The Claude Code executable that answers questions (`question` BR-01) and starts sessions (`session` BR-24): `claude` on the PATH by default.
  CLAUDE_BIN: z.string().min(1).default("claude"),
  // `app` FR-14: the names the API answers besides the machine's own, comma-separated (the machine's tailnet name).
  SELO_OPS_ALLOWED_HOSTS: z.string().default(""),
  // `desktop` FR-02: the built interface's folder (web/dist), served by the API in the desktop app's « Build » mode.
  WEB_DIST_DIR: z.string().min(1).optional(),
  // `app` FR-22: the rebuild script's state file; this checkout's by default, the only one the demo reads when set.
  REBUILD_STATE_FILE: z.string().min(1).optional(),
  // `app` FR-29: the desktop app's own program, given when it starts the API in « Build », which restarts it with --restart.
  SELO_DESKTOP_EXE: z.string().min(1).optional(),
  // `bug-monitor` BR-06: the bug list's folder; this checkout's `.claude/local/bugs` by default.
  BUGS_DIR: z.string().min(1).optional(),
  // `session` BR-55: the files attached to messages; beside the data folder by default, never the ops export.
  ATTACHMENTS_DIR: z.string().min(1).optional(),
});

export type Config = z.infer<typeof envSchema> & { allowedHosts: string[]; opsDir: string; claudeSessionsDir: string; claudeProjectsDir: string; claudeJobsDir: string; claudePluginsFile: string; claudeSettingsFile: string; claudeConfigFile: string; claudeCredentialsFile: string; rebuildStateFile: string; distDir: string; appChangelogFile: string; apiUrl: string; attachmentsDir: string; diskFolders: DiskFolders; bugMonitor: { root: string; bugsDir: string } };

// The repository the running API comes from, two folders above this file in src/ and in dist/ alike.
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

// As the selo plugin's ops.mjs resolves it: SELO_OPS_DIR, else CLAUDE_CONFIG_DIR/selo, else ~/.claude/selo.
export function readConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.parse(env);
  const configDir = parsed.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
  const opsDir = parsed.SELO_OPS_DIR || join(configDir, "selo");
  // Claude Code's status files of running processes (`session` BR-11, BR-12) and its transcripts (`session` BR-12).
  return {
    ...parsed,
    allowedHosts: parsed.SELO_OPS_ALLOWED_HOSTS.split(",").map((host) => host.trim()).filter(Boolean),
    opsDir,
    claudeSessionsDir: join(configDir, "sessions"),
    claudeProjectsDir: join(configDir, "projects"),
    // Claude Code's background jobs, whose state file gives a launched session's id (`session` BR-24).
    claudeJobsDir: join(configDir, "jobs"),
    // Claude Code's list of installed plugins (`session` BR-01).
    claudePluginsFile: join(configDir, "plugins", "installed_plugins.json"),
    // Claude Code's user settings file, whose `env` block holds the person's selo settings (`settings` BR-01).
    claudeSettingsFile: join(configDir, "settings.json"),
    // `project` BR-65, BR-66: Claude Code's own configuration, where it keeps the folders it trusts; beside ~/.claude, not in it.
    claudeConfigFile: join(parsed.CLAUDE_CONFIG_DIR || homedir(), ".claude.json"),
    // Claude Code's sign-in, read for the usage quotas (sessions-live FR-104), never written.
    claudeCredentialsFile: join(configDir, ".credentials.json"),
    // `app` FR-22: where `scripts/rebuild-dist.mjs` records the targets it built and those it could not.
    rebuildStateFile: parsed.REBUILD_STATE_FILE ?? join(REPO_ROOT, ".claude", "local", "rebuild-state.json"),
    // `app` FR-27, FR-28: where the rebuild copies the installer, and the app's own changelog.
    distDir: join(REPO_ROOT, "dist"),
    appChangelogFile: join(REPO_ROOT, CHANGELOG_FILE),
    // `session` BR-39: the address an orchestrator posts its children to.
    apiUrl: `http://${parsed.API_HOST === "0.0.0.0" ? "127.0.0.1" : parsed.API_HOST}:${String(parsed.PORT)}`,
    // `session` BR-55: absolute, since a message's reference names the file's path.
    attachmentsDir: resolve(parsed.ATTACHMENTS_DIR ?? join(dirname(parsed.PGLITE_DIR), "attachments")),
    // stats FR-12: the folders measured besides the attachments and the worktrees.
    diskFolders: {
      database: [resolve(parsed.PGLITE_DIR)],
      builds: [join(REPO_ROOT, "api", "dist"), join(REPO_ROOT, "web", "dist"), join(REPO_ROOT, "desktop", "src-tauri", "target")],
      installers: [join(REPO_ROOT, "dist")],
      local: [join(REPO_ROOT, ".claude", "local")],
    },
    // `bug-monitor` BR-01, BR-06: the monitor starts in this checkout and writes its bug list beside Selo Ops' other local
    // files that git ignores.
    bugMonitor: { root: REPO_ROOT, bugsDir: parsed.BUGS_DIR ?? join(REPO_ROOT, ".claude", "local", "bugs") },
  };
}
