import { execFile } from "node:child_process";
import { homedir, tmpdir } from "node:os";
import { ClaudeProcessError, runClaude, type ClaudeRun, type Spawn } from "../../shared/claude.js";
import { AppError } from "../../shared/errors.js";
import type { Prerequisites } from "./prerequisites.schema.js";

export type GitIdentity = Prerequisites["git"];

// What reaches the machine: Claude Code's program, which installs, and git's configuration. Never a default of `createApp`:
// the tests and the demo give a fake.
export interface PrerequisiteTools {
  hasClaude(): Promise<boolean>;
  // As git resolves it in `folder`, an existing one, else in the person's home.
  gitIdentity(folder: string | null): Promise<GitIdentity>;
  // `claude plugin {args}`; rejects with a ClaudeProcessError when it did not run to its end.
  runPluginCommand(args: string[]): Promise<ClaudeRun>;
}

const VERSION_TIMEOUT_MS = 10_000;
export const INSTALL_TIMEOUT_MS = 120_000;
const GIT_TIMEOUT_MS = 5_000;
// `git config`'s exit code for a key that is not set.
const KEY_NOT_SET = 1;

export function createPrerequisiteTools({
  bin,
  spawn,
  env = process.env,
  gitBin = "git",
  home = homedir(),
  installTimeoutMs = INSTALL_TIMEOUT_MS,
}: {
  bin: string;
  spawn?: Spawn;
  env?: NodeJS.ProcessEnv;
  gitBin?: string;
  home?: string;
  installTimeoutMs?: number;
}): PrerequisiteTools {
  // Null: git is not on this machine. Its other failures (a timeout) are never read as an identity missing.
  const git = (cwd: string, args: string[]) =>
    new Promise<{ code: number; stdout: string } | null>((resolve, reject) => {
      execFile(gitBin, args, { cwd, env, timeout: GIT_TIMEOUT_MS, windowsHide: true }, (error, stdout) => {
        const code: unknown = error === null ? 0 : error.code;
        if (typeof code === "number") resolve({ code, stdout });
        else if (code === "ENOENT") resolve(null);
        else reject(new AppError(502, "git_failed", "git could not read its configuration"));
      });
    });
  const hasKey = async (cwd: string, key: string): Promise<boolean> => {
    const res = await git(cwd, ["config", "--get", key]);
    if (res === null || (res.code !== 0 && res.code !== KEY_NOT_SET)) throw new AppError(502, "git_failed", `git could not read ${key}`);
    return res.stdout.trim() !== "";
  };

  return {
    // As a launch starts it. Only a program that cannot be started is missing: a slow or failing one is there.
    hasClaude: () =>
      runClaude({ bin, args: ["--version"], cwd: tmpdir(), env, spawn, timeoutMs: VERSION_TIMEOUT_MS }).then(
        () => true,
        (error: unknown) => {
          if (error instanceof ClaudeProcessError) return error.code === "timeout";
          throw error;
        },
      ),

    gitIdentity: async (folder) => {
      const cwd = folder ?? home;
      // `useConfigOnly`: a name or an email git would guess from the machine is none.
      const idents = await Promise.all(["GIT_AUTHOR_IDENT", "GIT_COMMITTER_IDENT"].map((name) => git(cwd, ["-c", "user.useConfigOnly=true", "var", name])));
      if (idents.includes(null)) return { isFound: false, hasName: false, hasEmail: false };
      // A commit needs both: `author.*` alone gives no committer.
      if (idents.every((ident) => ident?.code === 0)) return { isFound: true, hasName: true, hasEmail: true };
      // An identity given by folder or branch is only told once the folder is a repository, which the add makes of it.
      // Any such include counts, even one for other folders: the add checks again after its `git init` (`assertIdentity`).
      const isRepo = folder !== null && (await git(cwd, ["rev-parse", "--git-dir"]))?.code === 0;
      if (!isRepo && (await git(cwd, ["config", "--get-regexp", "^includeif\\.(gitdir|onbranch)"]))?.code === 0) return { isFound: true, hasName: true, hasEmail: true };
      const [hasName, hasEmail] = await Promise.all([hasKey(cwd, "user.name"), hasKey(cwd, "user.email")]);
      // Both set, and refused by git all the same (a name made only of characters it drops, as « <> »).
      if (hasName && hasEmail) throw new AppError(502, "git_failed", "git refuses the configured user.name or user.email");
      return { isFound: true, hasName, hasEmail };
    },

    // Never from a checkout: its own settings may declare a « selo » marketplace elsewhere (this repository's do).
    runPluginCommand: (args) => runClaude({ bin, args: ["plugin", ...args], cwd: tmpdir(), env, spawn, timeoutMs: installTimeoutMs }),
  };
}
