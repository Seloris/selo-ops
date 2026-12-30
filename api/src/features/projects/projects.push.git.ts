import { spawn } from "node:child_process";
import { killTree, runEnvOf } from "../../shared/claude.js";

// The git runs of a push that reach a remote (`project` BR-80 to BR-82): the environment that never asks for anything, and
// a run given up on ended with all it started.

const quoted = (path: string) => `'${path.replace(/'/g, "'\\''")}'`;

// git's own order: GIT_SSH_COMMAND, `core.sshCommand`, GIT_SSH (a program, never a command line), ssh.
function sshCommandOf(env: NodeJS.ProcessEnv, config: ReadonlyMap<string, string>): string {
  const own = env.GIT_SSH_COMMAND || config.get("core.sshcommand") || (env.GIT_SSH ? quoted(env.GIT_SSH) : "ssh");
  const [, double, single, bare] = /^\s*(?:"([^"]+)"|'([^']+)'|(\S+))/.exec(own) ?? [];
  const program = (double ?? single ?? bare ?? "").replace(/^.*[\\/]/, "").replace(/\.exe$/i, "").toLowerCase();
  const variant = env.GIT_SSH_VARIANT || config.get("ssh.variant") || "auto";
  const kind = variant === "auto" ? program : variant;
  // git gives TortoisePlink its `-batch` itself, and a « simple » one takes no option.
  if (kind === "tortoiseplink" || kind === "simple") return own;
  return `${own} ${kind === "plink" || kind === "putty" ? "-batch" : "-o BatchMode=yes"}`;
}

// `config`: git's configuration as the repository resolves it. `isLocalOnly`: git itself refuses any transport but `file`.
export function quietEnvOf({ env, config, isLocalOnly }: { env: NodeJS.ProcessEnv; config: ReadonlyMap<string, string>; isLocalOnly: boolean }): NodeJS.ProcessEnv {
  return {
    ...runEnvOf(env),
    GIT_TERMINAL_PROMPT: "0",
    GCM_INTERACTIVE: "never",
    // Empty, not absent: git then stops looking for one in its configuration.
    GIT_ASKPASS: "",
    SSH_ASKPASS: "",
    SSH_ASKPASS_REQUIRE: "never",
    GIT_SSH_COMMAND: sshCommandOf(env, config),
    // The messages `pushRefusalOf` reads.
    LC_ALL: "C",
    ...(isLocalOnly ? { GIT_ALLOW_PROTOCOL: "file" } : {}),
  };
}

export interface RemoteRun {
  isOk: boolean;
  isTimedOut: boolean;
  stdout: string;
  stderr: string;
}

// The output may still arrive after the exit; a process a hook left behind may hold the pipes for ever.
const DRAIN_MS = 1000;
// What a kill takes at most; the answer waits for it, so that the repository is free when it is given.
const KILL_MS = 5000;

export function runRemoteGit({ cwd, args, env, timeoutMs }: { cwd: string; args: string[]; env: NodeJS.ProcessEnv; timeoutMs: number }): Promise<RemoteRun> {
  return new Promise((resolve) => {
    const isWindows = process.platform === "win32";
    // Elsewhere than on Windows, a process group of its own: ended whole on a timeout.
    const child = spawn("git", ["-c", "credential.interactive=false", "--no-pager", ...args], { cwd, env, shell: false, windowsHide: true, detached: !isWindows, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let isTimedOut = false;
    let last: NodeJS.Timeout | undefined;
    const settle = (isOk: boolean) => {
      clearTimeout(timer);
      clearTimeout(last);
      child.stdout.destroy();
      child.stderr.destroy();
      resolve({ isOk, isTimedOut, stdout, stderr });
    };
    const timer = setTimeout(() => {
      isTimedOut = true;
      last = setTimeout(() => settle(false), KILL_MS);
      if (isWindows || child.pid === undefined) killTree(child);
      else {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          // Ended meanwhile.
        }
      }
    }, timeoutMs);
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
    child.on("error", (error) => {
      stderr += error.message;
      settle(false);
    });
    child.on("exit", (exitCode) => {
      const isOk = exitCode === 0 && !isTimedOut;
      clearTimeout(timer);
      clearTimeout(last);
      last = setTimeout(() => settle(isOk), DRAIN_MS);
      child.on("close", () => settle(isOk));
    });
  });
}
