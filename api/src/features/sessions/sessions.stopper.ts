import { ClaudeProcessError, runClaude, type Spawn } from "../../shared/claude.js";

// `session` BR-26: a CLI session is stopped through Claude Code's own stop of a background job, never by ending its
// process (Claude Code's supervisor restarts a process that dies).

export type StopErrorCode = "missing-binary" | "stop-failed" | "timeout";

export class StopError extends Error {
  constructor(
    readonly code: StopErrorCode,
    readonly detail: string | null,
  ) {
    super(detail ?? code);
    this.name = "StopError";
  }
}

export interface SessionStopper {
  stop(jobId: string): Promise<void>;
}

export const STOP_TIMEOUT_MS = 30_000;

export function createClaudeStopper({
  bin,
  spawn,
  env,
  timeoutMs = STOP_TIMEOUT_MS,
}: {
  bin: string;
  spawn?: Spawn;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
}): SessionStopper {
  return {
    stop: async (jobId) => {
      let run;
      try {
        run = await runClaude({ bin, args: ["stop", jobId], env, spawn, timeoutMs });
      } catch (error) {
        if (error instanceof ClaudeProcessError) throw new StopError(error.code === "spawn-failed" ? "stop-failed" : error.code, error.detail);
        throw error;
      }
      // Claude Code's own words alone: the page gives the cause in its own language.
      if (run.exitCode !== 0) throw new StopError("stop-failed", run.stderr.trim() || run.stdout.trim() || `exit code ${String(run.exitCode)}`);
    },
  };
}
