import { execFile } from "node:child_process";
import { join } from "node:path";
import { z } from "zod";
import { isOlder, pluginOf, runEnv } from "../servers/servers.runner.js";
import { MIN_TEST_QUEUE_PLUGIN } from "../settings/settings.service.js";
import type { FreeBlock } from "./projects.schema.js";

// What the installed selo-flow's `landing.mjs` refused, as it words it (English).
export class LandingToolError extends Error {
  constructor(
    readonly code: Exclude<FreeBlock["code"], "session_working">,
    message: string,
    readonly files: FreeBlock["files"] = [],
    // The files in conflict, for a merge it left under way.
    readonly conflicts: string[] | null = null,
  ) {
    super(message);
  }
}

// `project` BR-57: the selo plugin's own commands on a landing entry's worktree, run from the project's main checkout; the
// entry's file has one writer, the plugin.
export interface LandingTool {
  free(root: string, worktree: string): Promise<void>;
  restore(root: string, worktree: string): Promise<void>;
  // BR-58, BR-59: the main checkout put on the entry's branch and updated, or an update under way concluded; the files in
  // conflict, none once it is done.
  test(root: string, worktree: string): Promise<string[]>;
  // BR-60: the main checkout put back on the base branch.
  // `isAbort`: an update not finished undone (BR-62), else refused.
  untest(root: string, worktree: string, isAbort?: boolean): Promise<void>;
  // The branch the main checkout is on registered again, what was committed on top of its entry folded in.
  register(root: string, baseBranch: string): Promise<void>;
  // The installed plugin's folder, for a session's prompt.
  pluginPath(root: string): string;
}

const refusalSchema = z.object({ conflicts: z.array(z.string()).nullable().catch(null), reason: z.string(), files: z.array(z.object({ file: z.string(), change: z.enum(["modified", "new", "deleted"]) })).catch([]) });

const EXIT_CODES: Record<number, LandingToolError["code"]> = { 4: "moved", 5: "uncommitted" };
// Its other refusals share exit 1: told apart by their words, « failed » when none is known.
const codeOf = (exit: number, reason: string): LandingToolError["code"] => {
  if (EXIT_CODES[exit] !== undefined) return EXIT_CODES[exit];
  if (/its app runs in/.test(reason)) return "running_app";
  if (/live Claude session|selo session .+ there|pid \d+ of the lock is running|cannot prove the session ended/.test(reason)) return "live_session";
  return reason.startsWith("kept:") ? "locked" : "failed";
};

// Removing a worktree with its dependencies takes minutes on Windows, and its lock waits up to two for a landing.
const TIMEOUT_MS = 10 * 60_000;

export function createLandingTool({ pluginsFile, apiUrl }: { pluginsFile: string; apiUrl: string }): LandingTool {
  const pluginFor = (root: string) => {
    const plugin = pluginOf(pluginsFile, root);
    if (plugin === null || isOlder(plugin.version, MIN_TEST_QUEUE_PLUGIN)) throw new LandingToolError("plugin_too_old", `selo-flow ${plugin?.version ?? "(none)"} is installed; « File de test » needs ${MIN_TEST_QUEUE_PLUGIN} or later`);
    return plugin;
  };
  const run = async (root: string, ...args: string[]): Promise<void> => {
    const plugin = pluginFor(root);
    await new Promise<void>((resolve, reject) => {
      execFile(process.execPath, [join(plugin.path, "scripts", "landing.mjs"), ...args], { cwd: root, env: runEnv(process.env, apiUrl), windowsHide: true, timeout: TIMEOUT_MS, encoding: "utf8" }, (error, stdout, stderr) => {
        if (error === null) {
          resolve();
          return;
        }
        let answer: unknown = null;
        try {
          answer = JSON.parse(stdout);
        } catch {
          // Killed, or stopped before it answered: its error output says why.
        }
        const refusal = refusalSchema.safeParse(answer).data ?? { conflicts: null, reason: stderr.trim() || error.message, files: [] };
        reject(new LandingToolError(codeOf(typeof error.code === "number" ? error.code : 1, refusal.reason), refusal.reason, refusal.files, refusal.conflicts));
      });
    });
  };
  return {
    free: (root, worktree) => run(root, "free", worktree),
    restore: (root, worktree) => run(root, "restore", worktree),
    test: async (root, worktree) => {
      try {
        await run(root, "test", worktree);
        return [];
      } catch (error) {
        if (error instanceof LandingToolError && error.conflicts !== null && error.conflicts.length > 0) return error.conflicts;
        throw error;
      }
    },
    untest: (root, worktree, isAbort = false) => run(root, "untest", worktree, ...(isAbort ? ["--abort"] : [])),
    register: (root, baseBranch) => run(root, "add", root, "--base", baseBranch),
    pluginPath: (root) => pluginFor(root).path,
  };
}
