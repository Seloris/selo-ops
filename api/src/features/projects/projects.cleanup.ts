import { existsSync, lstatSync, readdirSync, rmdirSync } from "node:fs";
import { join } from "node:path";
import { AppError, ConflictError } from "../../shared/errors.js";
import { folderSize } from "../../shared/files.js";
import { isPidAlive } from "../sessions/sessions.outside.js";
import { companionBranchOf, companionOf, HOME_DIR } from "./projects.home.js";
import { pathKey } from "./projects.landings.js";
import { git, isLanded, type OnBaseReader } from "./projects.onbase.js";
import type { Clock } from "../../shared/clock.js";
import type { AutoCleanup, CleanupResult, CleanupWorktree } from "./projects.schema.js";
import type { ProjectService } from "./projects.service.js";

type Skip = NonNullable<CleanupWorktree["skip"]>;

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

const inside = (folder: string, root: string) => {
  const f = pathKey(folder);
  return f === root || f.startsWith(`${root}/`);
};

// `project` BR-16, BR-21: a worktree's companion side: its worktree at `{worktree}/.selo` (null when it has none) and its
// branch's commit (null when the companion has no branch of that name), or "unlanded" when that commit is not on the
// companion's base branch (`{folder}/{baseBranch}` in a shared one, BR-28; the vault's checked-out branch, BR-37, none
// while it is on no branch), so that no selo commit is ever lost. `branch` the companion's own (`{folder}/{branch}` in
// the vault).
type CompanionSide = { path: string | null; branch: string; head: string | null; lock: string | null };
async function companionSide(home: string, worktree: string, branch: string, base: string | null, folder: string | null): Promise<CompanionSide | "unlanded"> {
  if (base === null) return "unlanded";
  const listed = await git(home, ["worktree", "list", "--porcelain"]);
  if (!listed.isOk) return "unlanded";
  const wanted = pathKey(join(worktree, HOME_DIR));
  const own = parseWorktrees(listed.out).find((w) => pathKey(w.path) === wanted);
  const ref = await git(home, ["rev-parse", "-q", "--verify", `refs/heads/${branch}^{commit}`]);
  const head = ref.isOk ? ref.out.trim() : null;
  if (head !== null && !(await isLanded(home, base, head, { folder }))) return "unlanded";
  // Checked out on another branch, or detached: a commit there no branch holds is not checked; its uncommitted files are.
  return { path: own === undefined ? null : own.path, branch, head, lock: own?.lock ?? null };
}

// shortcut: removals run 4 at a time so that 40 worktrees fit in the HTTP request's 300 s; a job with its own progress if they do not.
const REMOVE_CONCURRENCY = 4;
// `project` BR-18: an empty folder younger than this may be a worktree being made.
const EMPTY_FOLDER_MS = 60 * 60 * 1000;

// `workbench` FR-59, `project` BR-16: the worktrees whose work is on the base branch, removed with their branches on the
// person's one confirmation, never one that would lose a commit or a change.
export function createCleanupService({
  projects,
  onBase,
  liveFolders,
  isLandingRunning,
  guidedHolds,
  clock,
  alive = isPidAlive,
}: {
  projects: Pick<ProjectService, "baseOf" | "landings" | "list">;
  onBase: Pick<OnBaseReader, "isLanded">;
  // The folders of the sessions neither archived nor ended.
  liveFolders: () => Promise<string[]>;
  // `session` BR-49: a landing session of the project running or starting writes the same repository.
  isLandingRunning: (projectId: string) => Promise<boolean>;
  // `project` BR-55: the worktrees (`pathKey`) held by a launched guided review.
  guidedHolds: () => Promise<ReadonlySet<string>>;
  clock: Clock;
  alive?: (pid: number) => boolean;
}) {
  const read = async (projectId: string, withSizes: boolean) => {
    const { root, baseBranch } = projects.baseOf(projectId);
    const base = baseBranch ?? "main";
    const listed = await git(root, ["worktree", "list", "--porcelain"]);
    if (!listed.isOk) throw new AppError(502, "git_failed", listed.err);
    // `project` BR-21: a detached project's companion, whose worktree `{worktree}/.selo` holds the worktree's selo work on
    // the branch of the same name; that work must be on the companion's base branch too before either goes. Its git runs
    // in the clone's top (`project` BR-28: a project's folder of a shared companion, its base branch `{folder}/{base}`), or
    // in the vault (BR-37: the worktree's branch `{folder}/{branch}`, the vault's checked-out branch its base).
    const companionRepo = companionOf(root, base);
    const companion = companionRepo?.top ?? null;
    // Only selo's worktrees: one made by hand elsewhere is the person's.
    const worktreesKey = pathKey(join(root, ".claude", "worktrees"));
    const entries = new Set(projects.landings(projectId).entries.map((e) => pathKey(e.path)));
    const running = (projects.list().projects.find((p) => p.id === projectId)?.slots ?? []).filter((s) => s.isRunning).map((s) => pathKey(s.root));
    const live = await liveFolders();
    const holds = await guidedHolds();
    const all = parseWorktrees(listed.out);
    const candidates = all
      .slice(1)
      .filter((w): w is ListedWorktree & { branch: string; head: string } => {
        const key = pathKey(w.path);
        return w.branch !== null && w.head !== null && w.branch !== base && key.startsWith(`${worktreesKey}/`) && !key.slice(worktreesKey.length + 1).includes("/") && existsSync(w.path);
      });
    const found = await Promise.all(
      candidates.map(async (w) => {
        if (!(await onBase.isLanded(root, base, { path: w.path, sha: w.head }))) return null;
        const side = companionRepo === null ? null : await companionSide(companionRepo.top, w.path, companionBranchOf(companionRepo, w.branch), companionRepo.branch, companionRepo.folder);
        if (side === "unlanded") return null;
        const key = pathKey(w.path);
        const skipOf = async (): Promise<Skip | null> => {
          if (entries.has(key)) return "merge_queue";
          if (holds.has(key)) return "guided_review";
          if (live.some((f) => inside(f, key))) return "live_session";
          if (running.includes(key)) return "running_app";
          if (w.lock !== null && !isStaleClaudeLock(w.lock, alive)) return CLAUDE_LOCK.test(w.lock) ? "live_session" : "locked";
          const status = await git(w.path, ["status", "--porcelain"]);
          if (!status.isOk || status.out.trim() !== "") return "uncommitted";
          if (side?.path == null) return null;
          if (side.lock !== null && !isStaleClaudeLock(side.lock, alive)) return "locked";
          const own = await git(side.path, ["status", "--porcelain"]);
          return !own.isOk || own.out.trim() !== "" ? "uncommitted" : null;
        };
        const [skip, sizeBytes] = await Promise.all([skipOf(), withSizes ? folderSize(w.path) : Promise.resolve(0)]);
        return { worktree: w.path.replace(/\\/g, "/").split("/").pop() ?? w.path, path: w.path, branch: w.branch, head: w.head, sizeBytes, skip, lock: w.lock, companion: side === null ? null : { home: companion ?? "", ...side } };
      }),
    );
    return { root, live, registered: new Set(all.map((w) => pathKey(w.path))), worktrees: found.filter((w) => w !== null).sort((a, b) => a.worktree.localeCompare(b.worktree)) };
  };

  const refuseWhileLanding = async (projectId: string) => {
    if (await isLandingRunning(projectId)) throw new ConflictError("landing_running", "A landing session of this project is running");
  };

  // `project` BR-18: the empty folders git lists as no worktree, left behind by a removal; `rmdir` refuses one not empty.
  const removeEmptyFolders = (root: string, live: string[], registered: ReadonlySet<string>) => {
    const dir = join(root, ".claude", "worktrees");
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      const key = pathKey(path);
      if (!entry.isDirectory() || registered.has(key) || live.some((f) => inside(f, key))) continue;
      try {
        if (readdirSync(path).length === 0 && clock.now().getTime() - lstatSync(path).mtimeMs >= EMPTY_FOLDER_MS) rmdirSync(path);
      } catch (error) {
        console.warn(`worktree cleanup: empty folder ${entry.name} kept:`, error instanceof Error ? error.message : error);
      }
    }
  };

  const service = {
    async preview(projectId: string): Promise<{ worktrees: CleanupWorktree[] }> {
      const { worktrees } = await read(projectId, true);
      return { worktrees: worktrees.map(({ worktree, path, branch, sizeBytes, skip }) => ({ worktree, path, branch, sizeBytes, skip })) };
    },

    // Only the worktrees the person was shown and still removable now, read again here: never a path of the request.
    async clean(projectId: string, names: string[]): Promise<CleanupResult> {
      await refuseWhileLanding(projectId);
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
      await refuseWhileLanding(projectId);
      const sized = await Promise.all(todo.map(async (w) => ({ ...w, sizeBytes: await folderSize(w.path) })));
      const removed: typeof sized = [];
      for (let i = 0; i < sized.length; i += REMOVE_CONCURRENCY) {
        await Promise.all(
          sized.slice(i, i + REMOVE_CONCURRENCY).map(async (w) => {
            // The companion's worktree first: the project's removal would delete its folder, git's own record left behind.
            const c = w.companion;
            if (c?.path != null) {
              if (c.lock !== null) await git(c.home, ["worktree", "unlock", c.path]);
              const own = await git(c.home, ["worktree", "remove", c.path]);
              if (!own.isOk) {
                failed.push({ worktree: w.worktree, reason: "remove_failed", message: own.err });
                return;
              }
            }
            if (w.lock !== null) await git(root, ["worktree", "unlock", w.path]);
            const res = await git(root, ["worktree", "remove", w.path]);
            if (res.isOk) removed.push(w);
            else {
              // The project's worktree stays (a locked file on Windows): its companion's made again on its branch, still there.
              if (c?.path != null) await git(c.home, ["worktree", "add", c.path, c.branch]);
              failed.push({ worktree: w.worktree, reason: "remove_failed", message: res.err });
            }
          }),
        );
      }
      // One after another (packed-refs.lock), each only while it still points at the commit read: a commit made since keeps it.
      for (const w of removed) {
        const res = await git(root, ["update-ref", "-d", `refs/heads/${w.branch}`, w.head]);
        if (!res.isOk) failed.push({ worktree: w.worktree, reason: "branch_kept", message: res.err });
        const c = w.companion;
        if (c?.head == null) continue;
        const own = await git(c.home, ["update-ref", "-d", `refs/heads/${c.branch}`, c.head]);
        if (!own.isOk) failed.push({ worktree: w.worktree, reason: "branch_kept", message: own.err });
      }
      return {
        removed: removed.map((w) => ({ worktree: w.worktree, sizeBytes: w.sizeBytes })),
        failed,
        freedBytes: removed.reduce((sum, w) => sum + w.sizeBytes, 0),
      };
    },

    // `project` BR-18: every worktree « Nettoyer » would offer to remove, removed through the same checks, null when none,
    // and the empty folders beside them.
    async sweep(projectId: string): Promise<CleanupResult | null> {
      const { root, live, registered, worktrees } = await read(projectId, false);
      await refuseWhileLanding(projectId);
      removeEmptyFolders(root, live, registered);
      const names = worktrees.filter((w) => w.skip === null).map((w) => w.worktree);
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
  landingProjects,
  record,
  clock,
}: {
  cleanup: Pick<CleanupService, "sweep">;
  projectIds: () => string[];
  isOn: () => Promise<boolean>;
  // The projects of these a landing session runs or starts in, read once per tick: the pass itself checks its own again.
  landingProjects: (projectIds: string[]) => Promise<ReadonlySet<string>>;
  record: (projectId: string, last: AutoCleanup) => void;
  clock: Clock;
}) {
  const dueAt = new Map<string, number>();
  const landing = new Set<string>();
  return {
    async tick(): Promise<void> {
      if (!(await isOn())) return;
      const ids = projectIds();
      const running = await landingProjects(ids);
      for (const id of ids) {
        // A failure is logged and the project retried at its next pass, never blocking the others.
        try {
          const now = clock.now().getTime();
          if (running.has(id)) {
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
