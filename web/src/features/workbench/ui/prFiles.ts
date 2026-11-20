import type { components } from "../../../api/schema.d.ts";
import type { FileDiff } from "../../sessions/data/useFileDiffQuery.ts";
import type { FileSummary } from "../../sessions/data/useFileSummaryQuery.ts";

export type PrFile = components["schemas"]["PrFile"];

// `workbench` FR-28: the lines beyond which a file starts folded.
const BIG = 500;
const LOCKFILES = new Set(["package-lock.json", "pnpm-lock.yaml", "yarn.lock", "Cargo.lock"]);

// `workbench` FR-28: a file beyond 500 lines changed, a binary file (no counts) or a lockfile starts folded.
export function startsFolded(f: Pick<PrFile, "file" | "added" | "removed">): boolean {
  if (f.added === null || f.removed === null || f.added + f.removed > BIG) return true;
  const name = f.file.slice(f.file.lastIndexOf("/") + 1);
  return LOCKFILES.has(name) || name.endsWith(".lock");
}

const STATUS = { A: "added", M: "modified", D: "deleted" } as const;

// `workbench` FR-33: the PR's files as the diff explorer reads a session's (sessions-live FR-55), from the diff the
// detail already holds: nothing uncommitted.
export function explorerSummary(files: PrFile[]): FileSummary {
  return { isAvailable: true, files: files.map((f) => ({ file: f.file, status: STATUS[f.status], added: f.added, removed: f.removed, isUncommitted: false })) };
}

// `workbench` FR-33: one file's diff as one part, the PR's commit (sessions-live FR-56).
export function explorerDiff(files: PrFile[], file: string, commit: { sha: string; subject: string }): FileDiff {
  const f = files.find((x) => x.file === file);
  return { file, isAvailable: true, commits: f ? [{ sha: commit.sha, subject: commit.subject, diff: f.diff, isCut: f.isCut }] : [], uncommitted: null };
}
