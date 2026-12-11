import { folderSize } from "../../shared/files.js";
import { DISK_KINDS, type DiskKind, type DiskUsageResponse } from "./stats.schema.js";

export type DiskFolders = Partial<Record<DiskKind, string[]>>;

// stats FR-12: these show even empty; another item only when its folders hold bytes.
const ALWAYS: ReadonlySet<DiskKind> = new Set(["attachments", "database", "worktrees"]);
const norm = (path: string) => path.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();

// Walked on each request, never on a poll: the page asks once when it opens; requests during a walk share it.
export function createDiskUsageService({ folders }: { folders: () => DiskFolders }) {
  let pending: Promise<DiskUsageResponse> | null = null;
  const walk = async (): Promise<DiskUsageResponse> => {
    const given = { ...folders() };
    // A dev API run from a worktree: that worktree holds the other items' folders, counted there already.
    const others = DISK_KINDS.filter((k) => k !== "worktrees").flatMap((k) => (given[k] ?? []).map(norm));
    if (given.worktrees) given.worktrees = given.worktrees.filter((w) => !others.some((o) => o.startsWith(`${norm(w)}/`)));
    const items = await Promise.all(
      DISK_KINDS.flatMap((kind) => {
        const paths = given[kind];
        if (paths === undefined) return [];
        const unique = [...new Map(paths.map((p) => [norm(p), p])).values()];
        return [Promise.all(unique.map(folderSize)).then((sizes) => ({ kind, bytes: sizes.reduce((a, b) => a + b, 0) }))];
      }),
    );
    const shown = items.filter((i) => i.bytes > 0 || ALWAYS.has(i.kind));
    return { totalBytes: shown.reduce((sum, i) => sum + i.bytes, 0), items: shown };
  };
  return {
    read: (): Promise<DiskUsageResponse> => (pending ??= walk().finally(() => (pending = null))),
  };
}

export type DiskUsageService = ReturnType<typeof createDiskUsageService>;
