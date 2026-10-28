import { ClaudeProcessError, runClaude, type Spawn } from "../../shared/claude.js";

// `session` BR-24: a Claude Code session started in the background with Remote Control on, under a session id Selo Ops
// gives it, in the folder it starts in; the selo plugins' hooks export it like any other session.

export type LaunchErrorCode = "missing-binary" | "launch-failed" | "timeout";

export class LaunchError extends Error {
  constructor(
    readonly code: LaunchErrorCode,
    readonly detail: string | null,
  ) {
    super(detail ?? code);
    this.name = "LaunchError";
  }
}

export interface LaunchInput {
  // The checkout the session starts in.
  cwd: string;
  // The Remote Control name.
  name: string;
  // The session's first prompt.
  command: string;
  // The Claude Code session id Selo Ops gives it, so that the session is known before the export sees it.
  sessionId: string;
  // Claude Code's auto mode instead of the person's own permission settings.
  isAutoMode: boolean;
}

export interface SessionLauncher {
  // The id `claude --bg` prints, null when it prints none.
  launch(input: LaunchInput): Promise<{ id: string | null }>;
}

export const NAME_MAX = 40;

// « {projet} · {demande} », the request on one line and cut to 40 characters.
export function remoteControlNameOf(project: string, request: string): string {
  const line = request.replace(/\s+/g, " ").trim();
  const cut = line.length > NAME_MAX ? `${line.slice(0, NAME_MAX - 1).trimEnd()}…` : line;
  return `${project} · ${cut}`;
}

// Claude Code moves a background session to a worktree of its own before its first edit unless told otherwise: the
// session edits the folder it starts in, as the person chose it.
const NO_ISOLATION = JSON.stringify({ worktree: { bgIsolation: "none" } });

export function launchArgsOf({ name, command, sessionId, isAutoMode }: Omit<LaunchInput, "cwd">): string[] {
  return [
    "--bg",
    ...["--remote-control", name],
    ...["--session-id", sessionId],
    ...["--settings", NO_ISOLATION],
    ...(isAutoMode ? ["--permission-mode", "auto"] : []),
    command,
  ];
}

// `--bg` returns at once; past this delay the start is a failure.
export const LAUNCH_TIMEOUT_MS = 30_000;
const ID_MAX = 200;

const lastLineOf = (text: string) =>
  text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== "")
    .pop() ?? null;

export function createClaudeLauncher({
  bin,
  spawn,
  env,
  timeoutMs = LAUNCH_TIMEOUT_MS,
}: {
  bin: string;
  spawn?: Spawn;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
}): SessionLauncher {
  return {
    launch: async ({ cwd, ...input }) => {
      let run;
      try {
        run = await runClaude({ bin, args: launchArgsOf(input), cwd, env, spawn, timeoutMs });
      } catch (error) {
        if (error instanceof ClaudeProcessError) throw new LaunchError(error.code === "spawn-failed" ? "launch-failed" : error.code, error.detail);
        throw error;
      }
      if (run.exitCode !== 0) throw new LaunchError("launch-failed", run.stderr.trim() || run.stdout.trim() || `exit code ${String(run.exitCode)}`);
      return { id: lastLineOf(run.stdout)?.slice(0, ID_MAX) ?? null };
    },
  };
}
