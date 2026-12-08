import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";
import { AppError, ConflictError } from "../../shared/errors.js";
import { isPidAlive } from "../sessions/sessions.outside.js";
import { pathKey } from "./projects.landings.js";
import type { Clock } from "../../shared/clock.js";
import type { AutoCleanup, CleanupResult, CleanupWorktree } from "./projects.schema.js";
import type { ProjectService } from "./projects.service.js";

type Skip = NonNullable<CleanupWorktree["skip"]>;

interface GitResult {
  isOk: boolean;
  out: string;
  err: string;
}

// No shell; no fsmonitor hook. Removing a worktree writes the repository: never on the refresh, only on demand or on the
// server's own pass (`project` BR-18), at most every 10 minutes per project.
const git = (cwd: string, args: string[]): Promise<GitResult> =>
  new Promise((resolve) => {
    execFile("git", ["-c", "core.fsmonitor=false", "-c", "core.quotepath=off", "--no-pager", ...args], { cwd, timeout: 120_000, maxBuffer: 16 * 1024 * 1024, windowsHide: true, encoding: "utf8" }, (error, stdout, stderr) =>
      resolve({ isOk: error === null, out: stdout, err: (stderr.trim() || error?.message) ?? "" }),
    );
  });

interface ListedWorktree {
  path: string;
  head: string | null;
  branch: string | null;
  lock: string | null;
}

// `git worktree list --porcelain`: one block per worktree, the main checkout first.
export function parseWorktrees(porcelain: string): ListedWorktree[] {
  return porcelain
    .split(/\r?\n\r?\n/)
    .map((block) => block.split(/\r?\n/))
    .filter((lines) => lines[0]?.startsWith("worktree ") === true)
    .map((lines) => {
      const value = (key: string) => lines.find((l) => l === key || l.startsWith(`${key} `));
      const lock = value("locked");
      return {
        path: (lines[0] ?? "").slice("worktree ".length),
        head: value("HEAD")?.slice("HEAD ".length) ?? null,
        branch: value("branch")?.slice("branch refs/heads/".length) ?? null,
        lock: lock === undefined ? null : lock.slice("locked".length).trim(),
      };
    });
}

// `project` BR-16: Claude Code's own lock, lifted only once its process ended.
const CLAUDE_LOCK = /^claude session .+ \(pid (\d+)\)$/;
const isStaleClaudeLock = (lock: string, alive: (pid: number) => boolean) => {
  const pid = CLAUDE_LOCK.exec(lock)?.[1];
  return pid !== undefined && !alive(Number(pid));
};

// The bytes of a folder's files, links and junctions never followed.
async function folderSize(dir: string): Promise<number> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  const sizes = await Promise.all(
    entries.map(async (e) => {
      const path = join(dir, e.name);
      if (e.isDirectory()) return folderSize(path);
      if (!e.isFile()) return 0;
      try {
        return (await lstat(path)).size;
      } catch {
        return 0;
      }
    }),
  );
  return sizes.reduce((a, b) => a + b, 0);
}

const inside = (folder: string, root: string) => {
  const f = pathKey(folder);
  return f === root || f.startsWith(`${root}/`);
};

// `project` BR-16, BR-17, on the commit read (a later commit keeps its branch): merged, or its subject on a commit the base
// branch received since their common ancestor whose files the work changed hold the same content as the commit's.
export async function isLanded(root: string, base: string, head: string): Promise<boolean> {
  const ahead = await git(root, ["rev-list", "--count", `refs/heads/${base}..${head}`]);
  if (!ahead.isOk) return false;
  if (ahead.out.trim() === "0") return true;
  const [mergeBase, tip] = await Promise.all([git(root, ["merge-base", `refs/heads/${base}`, head]), git(root, ["log", "-1", "--format=%s", head])]);
  if (!mergeBase.isOk || !tip.isOk) return false;
  const from = mergeBase.out.trim();
  const [log, changed] = await Promise.all([git(root, ["log", "--first-parent", "--format=%H%x09%s", `${from}..refs/heads/${base}`]), git(root, ["diff", "--name-only", "-z", from, head])]);
  if (!log.isOk || !changed.isOk) return false;
  const files = changed.out.split("\0").filter((f) => f !== "");
  const subject = tip.out.trim();
  for (const line of log.out.split(/\r?\n/)) {
    const tab = line.indexOf("\t");
    if (tab < 0 || line.slice(tab + 1) !== subject) continue;
    const landing = line.slice(0, tab);
    const differing = await git(root, ["diff", "--name-only", "--no-renames", "-z", landing, head, "--", ...files]);
    if (!differing.isOk) continue;
    const folded = await Promise.all(differing.out.split("\0").filter((f) => f !== "").map((f) => isFolded(root, landing, head, f)));
    if (folded.every(Boolean)) return true;
  }
  return false;
}

// A changelog fragment a landing folds: gone from its commit, each of its lines in that commit's changelog.
async function isFolded(root: string, landing: string, head: string, file: string): Promise<boolean> {
  if (!file.startsWith(".planning/changelog.d/")) return false;
  const [kept, fragment, changelog] = await Promise.all([git(root, ["cat-file", "-e", `${landing}:${file}`]), git(root, ["show", `${head}:${file}`]), git(root, ["show", `${landing}:.planning/changelog.md`])]);
  if (kept.isOk || !fragment.isOk || !changelog.isOk) return false;
  const lines = new Set(changelog.out.split(/\r?\n/).map((l) => l.trim()));
  return fragment.out.split(/\r?\n/).every((l) => l.trim() === "" || lines.has(l.trim()));
}

// shortcut: removals run 4 at a time so that 40 worktrees fit in the HTTP request's 300 s; a job with its own progress if they do not.
const REMOVE_CONCURRENCY = 4;

// `workbench` FR-59, `project` BR-16: the worktrees whose work is on the base branch, removed with their branches on the
// person's one confirmation, never one that would lose a commit or a change.
export function createCleanupService({
  projects,
  liveFolders,
  isLandingRunning,
  alive = isPidAlive,
}: {
  projects: Pick<ProjectService, "baseOf" | "landings" | "list">;
  // The folders of the sessions neither archived nor ended.
  liveFolders: () => Promise<string[]>;
  // `session` BR-49: a landing session of the project running or starting writes the same repository.
  isLandingRunning: (projectId: string) => Promise<boolean>;
  alive?: (pid: number) => boolean;
}) {
  const read = async (projectId: string, withSizes: boolean) => {
    const { root, baseBranch } = projects.baseOf(projectId);
    const base = baseBranch ?? "main";
    const listed = await git(root, ["worktree", "list", "--porcelain"]);
    if (!listed.isOk) throw new AppError(502, "git_failed", listed.err);
    // Only selo's worktrees: one made by hand elsewhere is the person's.
    const home = pathKey(join(root, ".claude", "worktrees"));
    const entries = new Set(projects.landings(projectId).entries.map((e) => pathKey(e.path)));
    const running = (projects.list().projects.find((p) => p.id === projectId)?.slots ?? []).filter((s) => s.isRunning).map((s) => pathKey(s.root));
    const live = await liveFolders();
    const candidates = parseWorktrees(listed.out)
      .slice(1)
      .filter((w): w is ListedWorktree & { branch: string; head: string } => {
        const key = pathKey(w.path);
        return w.branch !== null && w.head !== null && w.branch !== base && key.startsWith(`${home}/`) && !key.slice(home.length + 1).includes("/") && existsSync(w.path);
      });
    const found = await Promise.all(
      candidates.map(async (w) => {
        if (!(await isLanded(root, base, w.head))) return null;
        const key = pathKey(w.path);
        const skipOf = async (): Promise<Skip | null> => {
          if (entries.has(key)) return "merge_queue";
          if (live.some((f) => inside(f, key))) return "live_session";
          if (running.includes(key)) return "running_app";
          if (w.lock !== null && !isStaleClaudeLock(w.lock, alive)) return CLAUDE_LOCK.test(w.lock) ? "live_session" : "locked";
          const status = await git(w.path, ["status", "--porcelain"]);
          return !status.isOk || status.out.trim() !== "" ? "uncommitted" : null;
        };
        const [skip, sizeBytes] = await Promise.all([skipOf(), withSizes ? folderSize(w.path) : Promise.resolve(0)]);
        return { worktree: w.path.replace(/\\/g, "/").split("/").pop() ?? w.path, path: w.path, branch: w.branch, head: w.head, sizeBytes, skip, lock: w.lock };
      }),
    );
    return { root, worktrees: found.filter((w) => w !== null).sort((a, b) => a.worktree.localeCompare(b.worktree)) };
  };

  const service = {
    async preview(projectId: string): Promise<{ worktrees: CleanupWorktree[] }> {
      const { worktrees } = await read(projectId, true);
      return { worktrees: worktrees.map(({ worktree, path, branch, sizeBytes, skip }) => ({ worktree, path, branch, sizeBytes, skip })) };
    },

    // Only the worktrees the person was shown and still removable now, read again here: never a path of the request.
    async clean(projectId: string, names: string[]): Promise<CleanupResult> {
      const refuseWhileLanding = async () => {
        if (await isLandingRunning(projectId)) throw new ConflictError("landing_running", "A landing session of this project is running");
      };
      await refuseWhileLanding();
      const { root, worktrees } = await read(projectId, false);
      const failed: CleanupResult["failed"] = [];
      const todo: typeof worktrees = [];
      for (const name of new Set(names)) {
        const w = worktrees.find((x) => x.worktree === name);
        if (w === undefined) failed.push({ worktree: name, reason: "not_cleanable", message: null });
        else if (w.skip !== null) failed.push({ worktree: name, reason: w.skip, message: null });
        else todo.push(w);
      }
      // The read takes a while: a landing started meanwhile writes the same repository.
      await refuseWhileLanding();
      const sized = await Promise.all(todo.map(async (w) => ({ ...w, sizeBytes: await folderSize(w.path) })));
      const removed: typeof sized = [];
      for (let i = 0; i < sized.length; i += REMOVE_CONCURRENCY) {
        await Promise.all(
          sized.slice(i, i + REMOVE_CONCURRENCY).map(async (w) => {
            if (w.lock !== null) await git(root, ["worktree", "unlock", w.path]);
            const res = await git(root, ["worktree", "remove", w.path]);
            if (res.isOk) removed.push(w);
            else failed.push({ worktree: w.worktree, reason: "remove_failed", message: res.err });
          }),
        );
      }
      // One after another (packed-refs.lock), each only while it still points at the commit read: a commit made since keeps it.
      for (const w of removed) {
        const res = await git(root, ["update-ref", "-d", `refs/heads/${w.branch}`, w.head]);
        if (!res.isOk) failed.push({ worktree: w.worktree, reason: "branch_kept", message: res.err });
      }
      return {
        removed: removed.map((w) => ({ worktree: w.worktree, sizeBytes: w.sizeBytes })),
        failed,
        freedBytes: removed.reduce((sum, w) => sum + w.sizeBytes, 0),
      };
    },

    // `project` BR-18: every worktree « Nettoyer » would offer to remove, removed through the same checks; null when none.
    async sweep(projectId: string): Promise<CleanupResult | null> {
      const names = (await read(projectId, false)).worktrees.filter((w) => w.skip === null).map((w) => w.worktree);
      return names.length === 0 ? null : service.clean(projectId, names);
    },
  };
  return service;
}

export type CleanupService = ReturnType<typeof createCleanupService>;

const SWEEP_EVERY_MS = 10 * 60 * 1000;
// A landing's process is gone a few seconds after its session ended: the worktree it held is free then.
const AFTER_LANDING_MS = 5000;

// `project` BR-18: Selo Ops' own cleanup, whose tick the server runs on a timer and the tests by hand. Fresh state per
// call: each project due at once, then every 10 minutes, and a few seconds after a landing session of it ended.
export function createWorktreeSweep({
  cleanup,
  projectIds,
  isOn,
  isLandingRunning,
  record,
  clock,
}: {
  cleanup: Pick<CleanupService, "sweep">;
  projectIds: () => string[];
  isOn: () => Promise<boolean>;
  isLandingRunning: (projectId: string) => Promise<boolean>;
  record: (projectId: string, last: AutoCleanup) => void;
  clock: Clock;
}) {
  const dueAt = new Map<string, number>();
  const landing = new Set<string>();
  return {
    async tick(): Promise<void> {
      if (!(await isOn())) return;
      for (const id of projectIds()) {
        // A failure is logged and the project retried at its next pass, never blocking the others.
        try {
          const now = clock.now().getTime();
          if (await isLandingRunning(id)) {
            landing.add(id);
            continue;
          }
          if (landing.delete(id)) dueAt.set(id, now + AFTER_LANDING_MS);
          if (now < (dueAt.get(id) ?? 0)) continue;
          dueAt.set(id, now + SWEEP_EVERY_MS);
          const result = await cleanup.sweep(id);
          if (result === null) continue;
          if (result.removed.length > 0) record(id, { at: clock.now().toISOString(), removedCount: result.removed.length, freedBytes: result.freedBytes });
          for (const f of result.failed) console.warn(`worktree cleanup: ${f.worktree} kept (${f.reason})${f.message === null ? "" : `: ${f.message}`}`);
        } catch (error) {
          // A landing started meanwhile: the next tick sees it and passes once it ended.
          if (error instanceof ConflictError) continue;
          console.warn(`worktree cleanup of ${id} failed:`, error instanceof Error ? error.message : error);
        }
      }
    },
  };
}
