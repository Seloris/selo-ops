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
const modeOf = (value: string | undefined) => Number(value) || 0;

// Plain text laid out as on the terminal, colours left out: the output is played on a grid of rows, so a frame drawn
// again over an earlier one keeps only its newest text. An absolute move sets the row and the column (the text before the
// first one, a cut tail's partial row, is dropped); a line end starts the next row, a lone CR its first column; a
// cursor-forward moves n columns and an erase blanks n; an erase of the line or the display clears what it covers; any
// other sequence is dropped.
// shortcut: one column per code point; a wide or combining character shifts the rest of its row. Upgrade if a frame shows them.
export function renderScreen(raw: string): string {
  let rows = new Map<number, string[]>();
  let row = 0;
  let column = 0;
  let hasMoved = false;
  const line = () => {
    const found = rows.get(row);
    if (found !== undefined) return found;
    const created: string[] = [];
    rows.set(row, created);
    return created;
  };
  const write = (text: string) => {
    if (text === "") return;
    const cells = line();
    for (const char of text) {
      while (cells.length < column) cells.push(" ");
      cells[column] = char;
      column += 1;
    }
  };
  let last = 0;
  for (const match of raw.matchAll(TOKEN)) {
    write(raw.slice(last, match.index));
    last = match.index + match[0].length;
    const [token, params, final] = match;
    if (token === "\n" || token === "\r\n") {
      row += 1;
      column = 0;
    } else if (token === "\r") {
      column = 0;
    } else if (final === "C") {
      column = Math.min(column + countOf(params), MAX_RUN);
    } else if (final === "X") {
      const cells = line();
      for (let i = column; i < Math.min(column + countOf(params), cells.length); i += 1) cells[i] = " ";
    } else if (final === "K") {
      const cells = line();
      const mode = modeOf(params);
      if (mode === 0) cells.length = Math.min(cells.length, column);
      else if (mode === 1) cells.fill(" ", 0, Math.min(column + 1, cells.length));
      else cells.length = 0;
    } else if (final === "J") {
      const mode = modeOf(params);
      if (mode === 0) {
        line().length = Math.min(line().length, column);
        for (const key of rows.keys()) if (key > row) rows.delete(key);
      } else if (mode >= 2) rows.clear();
    } else if (final === "H" || final === "f") {
      if (!hasMoved) rows = new Map();
      hasMoved = true;
      const [r, c] = (params ?? "").split(";").map(countOf);
      row = r ?? 1;
      column = (c ?? 1) - 1;
    }
  }
  write(raw.slice(last));
  const keys = [...rows.keys()];
  if (keys.length === 0) return "";
  const lines: string[] = [];
  for (let r = Math.min(...keys); r <= Math.max(...keys); r += 1) lines.push((rows.get(r) ?? []).join("").trimEnd());
  return lines.join("\n").replace(/^\n+|\n+$/g, "");
}
