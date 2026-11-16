import { ClaudeProcessError, runClaude, type Spawn } from "../../shared/claude.js";

// `session` BR-34: a CLI session's screen, what Claude Code shows in its terminal, read through Claude Code's own log of
// its background job, read-only; a log that fails or takes more than 5 s gives no screen.

export class ScreenError extends Error {
  override name = "ScreenError";
}

export interface SessionScreenReader {
  // The log's raw output: the terminal's own text and escape sequences.
  read(jobId: string): Promise<string>;
}

export const SCREEN_TIMEOUT_MS = 5000;
export const SCREEN_TAIL = 64 * 1024;

export function createClaudeScreenReader({
  bin,
  spawn,
  env,
  timeoutMs = SCREEN_TIMEOUT_MS,
}: {
  bin: string;
  spawn?: Spawn;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
}): SessionScreenReader {
  return {
    read: async (jobId) => {
      let run;
      try {
        run = await runClaude({ bin, args: ["logs", jobId], env, spawn, timeoutMs, outputTail: SCREEN_TAIL });
      } catch (error) {
        if (error instanceof ClaudeProcessError) throw new ScreenError(error.message);
        throw error;
      }
      if (run.exitCode !== 0) throw new ScreenError(run.stderr.trim() || `exit code ${String(run.exitCode)}`);
      // A cut tail may start inside an escape sequence: it starts at the first escape instead.
      const start = run.stdout.length >= SCREEN_TAIL ? run.stdout.indexOf("\x1b") : 0;
      return start > 0 ? run.stdout.slice(start) : run.stdout;
    },
  };
}

// A CSI (ESC [ parameters, intermediates, final byte), an OSC (ESC ] up to BEL or ST), any other escape, a line end.
// eslint-disable-next-line no-control-regex
const TOKEN = /\x1b\[([0-?]*)[ -/]*([@-~])|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?|\x1b[ -/]*[0-~]?|\r\n|\r|\n/g;
// A count far past any terminal's width is a broken sequence, never thousands of spaces.
const MAX_RUN = 1000;

const countOf = (value: string | undefined) => Math.min(Number(value) || 1, MAX_RUN);

// Plain text laid out as on the terminal, colours left out: a cursor-forward or an erase of n columns is n spaces; an
// absolute move to a later row starts new lines, indented to its column, so rows never merge; the first one only sets the
// row a cut tail starts on; any other move and sequence is dropped.
export function renderScreen(raw: string): string {
  let text = "";
  let row: number | null = null;
  let last = 0;
  for (const match of raw.matchAll(TOKEN)) {
    text += raw.slice(last, match.index);
    last = match.index + match[0].length;
    const [token, params, final] = match;
    if (token === "\n" || token === "\r\n") {
      text += "\n";
      if (row !== null) row += 1;
    } else if (final === "C" || final === "X") {
      text += " ".repeat(countOf(params));
    } else if (final === "H" || final === "f") {
      const [r, c] = (params ?? "").split(";").map(countOf);
      const target = r ?? 1;
      if (row !== null && target > row) text += "\n".repeat(target - row) + " ".repeat((c ?? 1) - 1);
      row = row === null ? target : Math.max(row, target);
    }
  }
  text += raw.slice(last);
  return text
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .replace(/^\n+|\n+$/g, "");
}
