import { execFile } from "node:child_process";
import type { ReadEntry } from "./projects.service.js";

// `project` BR-63: a file under a migrations folder, not one the tool keeps beside its migrations.
const isMigration = (file: string) => /(?:^|\/)(?:migrations|drizzle)\//i.test(file) && !/\.designer\.cs$|modelsnapshot\.cs$|(?:^|\/)meta\//i.test(file);
const nameOf = (file: string) => (file.split("/").pop() ?? file).replace(/(?<=.)\.[^.]+$/, "");

// The files a commit adds against its merge base with the base branch, null when git cannot say.
const addedBy = (root: string, base: string, sha: string): Promise<string[] | null> =>
  new Promise((resolve) => {
    execFile("git", ["-c", "core.fsmonitor=false", "-c", "core.quotepath=off", "--no-pager", "diff", "--name-only", "--no-renames", "--diff-filter=A", "-z", `refs/heads/${base}...${sha}`], { cwd: root, timeout: 30_000, maxBuffer: 16 * 1024 * 1024, windowsHide: true, encoding: "utf8" }, (error, stdout) =>
      resolve(error === null ? stdout.split("\0").filter((f) => f !== "") : null),
    );
  });

// `project` BR-63: the migrations each entry's work adds. git is asked once per commit, only when the entry names such a
// file; while it cannot say, every one of them counts, so that a warning is never missed.
export function createMigrationReader() {
  const known = new Map<string, string[]>();
  return async (root: string, entry: Pick<ReadEntry, "files" | "baseBranch" | "sha">): Promise<string[]> => {
    const candidates = entry.files.filter(isMigration);
    if (candidates.length === 0) return [];
    const key = `${root} ${entry.baseBranch} ${entry.sha}`;
    const kept = known.get(key);
    if (kept !== undefined) return kept;
    const added = await addedBy(root, entry.baseBranch, entry.sha);
    const names = candidates.filter((f) => added === null || added.includes(f)).map(nameOf);
    if (added !== null) known.set(key, names);
    return names;
  };
}

export type MigrationReader = ReturnType<typeof createMigrationReader>;
