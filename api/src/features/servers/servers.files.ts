import { execFile } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

export const LOG_LINES = 500;

// `servers` FR-11: a log's latest lines, the file before it (`.log.1`) first when the log is short; each file opened, read and
// closed at once (Node shares its deletion on Windows, so the plugin's rotation never fails on it). Only a path a run record names.
export function tailLog(file: string, count = LOG_LINES): string[] {
  const linesOf = (path: string) => {
    try {
      const lines = readFileSync(path, "utf8").split(/\r?\n/);
      if (lines.at(-1) === "") lines.pop();
      return lines;
    } catch {
      return [];
    }
  };
  const current = linesOf(file);
  const lines = current.length >= count ? current : [...linesOf(`${file}.1`), ...current];
  return lines.slice(-count);
}

// A log a run record names, read only under the repository's `selo/logs/`: the record is a file anyone may write.
export function logUnder(gitDir: string, log: string | null | undefined): string | null {
  if (log == null) return null;
  const key = (path: string) => path.replace(/\\/g, "/").toLowerCase();
  const path = resolve(log);
  return key(path).startsWith(`${key(resolve(gitDir, "selo", "logs"))}/`) ? path : null;
}

// `server` BR-07: build output and dependencies are not code.
const EXCLUDED = /(^|\/)(bin|obj|node_modules|dist)\//i;

export interface CodeChanges {
  count: number;
  // The newest change, in ms.
  newestAt: number;
}

export type ChangedFiles = (root: string, path: string, sinceMs: number) => Promise<CodeChanges | null>;

// `server` BR-07: the files git tracks under the component's path changed since it started, by their mtime; one git listing
// per folder every 5 s at most; git failing reads as no change.
export function createChangedFiles({ cacheMs = 5000, now = () => Date.now() } = {}): ChangedFiles {
  const cache = new Map<string, { at: number; files: Promise<string[]> }>();
  const tracked = (root: string, path: string) => {
    const key = `${root}\0${path}`;
    const hit = cache.get(key);
    if (hit !== undefined && now() - hit.at < cacheMs) return hit.files;
    const files = run("git", ["-c", "core.fsmonitor=false", "ls-files", "-z", "--", path], { cwd: root, windowsHide: true, timeout: 5000, maxBuffer: 16 * 1024 * 1024 })
      .then(({ stdout }) => stdout.split("\0").filter((f) => f !== "" && !EXCLUDED.test(f)))
      .catch(() => []);
    cache.set(key, { at: now(), files });
    return files;
  };
  return async (root, path, sinceMs) => {
    let count = 0;
    let newestAt = 0;
    for (const file of await tracked(root, path)) {
      let mtime: number;
      try {
        mtime = statSync(join(root, file)).mtimeMs;
      } catch {
        continue;
      }
      if (mtime > sinceMs) {
        count += 1;
        newestAt = Math.max(newestAt, mtime);
      }
    }
    return count === 0 ? null : { count, newestAt };
  };
}
