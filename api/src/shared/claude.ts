import { spawn as nodeSpawn, type ChildProcess, type ChildProcessWithoutNullStreams, type SpawnOptionsWithoutStdio } from "node:child_process";

// One Claude Code command run to its end (`claude --bg …`, `claude stop …`): no shell, the arguments as they are, its
// output's tail kept, its whole tree ended on a timeout so that a command given up on never goes on.

export type Spawn = (command: string, args: string[], options: SpawnOptionsWithoutStdio) => ChildProcessWithoutNullStreams;

// Claude Code refuses to start inside another session's environment (an API started from a session).
// SELO_STARTED_BY says who runs a selo script: an API started from « Serveurs » has it, its sessions are not Selo Ops.
// PHONE_PORT is this API's alone (`desktop` BR-04): one that a session runs would find it taken and stop.
const SESSION_ENV = ["CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT", "CLAUDE_CODE_SSE_PORT", "SELO_STARTED_BY", "PHONE_PORT"];

export function runEnvOf(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const copy = { ...env };
  for (const key of SESSION_ENV) delete copy[key];
  return copy;
}

// On Windows `kill` ends `claude.exe` alone, not the processes it started: `taskkill /T` ends the tree, no shell.
export function killTree(child: Pick<ChildProcess, "pid" | "kill">): void {
  if (process.platform === "win32" && child.pid !== undefined) {
    const killer = nodeSpawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
    killer.on("error", () => child.kill());
    return;
  }
  child.kill();
}

export type ClaudeProcessErrorCode = "missing-binary" | "spawn-failed" | "timeout";

export class ClaudeProcessError extends Error {
  constructor(
    readonly code: ClaudeProcessErrorCode,
    readonly detail: string | null,
  ) {
    super(detail ?? code);
    this.name = "ClaudeProcessError";
  }
}

export interface ClaudeRun {
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

const OUTPUT_TAIL = 2000;
// The output may still arrive after the exit (on Windows above all): read until its end, at most this long.
const DRAIN_MS = 200;

// `bin`: `claude` on the PATH, else CLAUDE_BIN. On Windows a `claude.cmd` cannot start without a shell: CLAUDE_BIN then
// names the executable. Resolves whatever the exit code: the caller reads it.
export function runClaude({
  bin,
  args,
  cwd,
  env = process.env,
  spawn = nodeSpawn,
  timeoutMs,
}: {
  bin: string;
  args: string[];
  cwd?: string | undefined;
  env?: NodeJS.ProcessEnv | undefined;
  spawn?: Spawn | undefined;
  timeoutMs: number;
}): Promise<ClaudeRun> {
  return new Promise((resolve, reject) => {
    let child: ChildProcessWithoutNullStreams;
    try {
      child = spawn(bin, args, { ...(cwd === undefined ? {} : { cwd }), env: runEnvOf(env), shell: false, windowsHide: true });
    } catch (error) {
      reject(new ClaudeProcessError("missing-binary", error instanceof Error ? error.message : String(error)));
      return;
    }
    let stdout = "";
    let stderr = "";
    let isSettled = false;
    const settle = (fn: () => void) => {
      if (isSettled) return;
      isSettled = true;
      clearTimeout(timer);
      fn();
    };
    const timer = setTimeout(() => {
      killTree(child);
      settle(() => reject(new ClaudeProcessError("timeout", null)));
    }, timeoutMs);
    timer.unref();
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout = (stdout + chunk).slice(-OUTPUT_TAIL);
    });
    child.stderr.on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-OUTPUT_TAIL);
    });
    child.on("error", (error: NodeJS.ErrnoException) => {
      const code = error.code === "ENOENT" || error.code === "EINVAL" || error.code === "EACCES" ? "missing-binary" : "spawn-failed";
      settle(() => reject(new ClaudeProcessError(code, error.message)));
    });
    // `exit`, not `close`: a background session may keep the pipes it inherited open.
    child.on("exit", (exitCode) => {
      const finish = () => {
        clearTimeout(drain);
        child.stdout.destroy();
        child.stderr.destroy();
        settle(() => resolve({ exitCode, stdout, stderr }));
      };
      const drain = setTimeout(finish, DRAIN_MS);
      if (child.stdout.readableEnded) finish();
      else child.stdout.once("end", finish);
    });
    child.stdin.on("error", () => undefined);
    child.stdin.end();
  });
}
