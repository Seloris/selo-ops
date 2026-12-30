import { execFile } from "node:child_process";
import type { Clock } from "../../shared/clock.js";
import type { OpsExportReader, SessionFile } from "../sessions/sessions.export.js";
import type { SessionLandingRepository } from "../sessions/sessions.repository.js";
import type { SessionLanding } from "../sessions/sessions.table.js";
import { pathKey, sameCommit } from "./projects.landings.js";

// The one answer to « is this work on the base branch », read from its commits: the worktrees cleaned (`project` BR-16), a
// stalled landing (BR-17) and a session's step (`session` BR-91). A worktree is removed on it: a doubt is never a yes.

interface GitResult {
  isOk: boolean;
  out: string;
  err: string;
}

// No shell; no fsmonitor hook.
export const git = (cwd: string, args: string[], env?: NodeJS.ProcessEnv): Promise<GitResult> =>
  new Promise((resolve) => {
    execFile("git", ["-c", "core.fsmonitor=false", "-c", "core.quotepath=off", "--no-pager", ...args], { cwd, timeout: 120_000, maxBuffer: 16 * 1024 * 1024, windowsHide: true, encoding: "utf8", ...(env === undefined ? {} : { env: { ...process.env, ...env } }) }, (error, stdout, stderr) =>
      resolve({ isOk: error === null, out: stdout, err: (stderr.trim() || error?.message) ?? "" }),
    );
  });

// When a landing session Selo Ops recorded for a commit was at work (`session` BR-56), in ms.
export interface LandingWindow {
  from: number;
  to: number;
}

const FRAGMENTS = ".planning/changelog.d/";
const filesOf = (out: string) => out.split("\0").filter((f) => f !== "");

// `project` BR-16, on the commit read (a later commit keeps its branch): no commit the base branch lacks (a branch with none
// of its own included); else its subject on a commit the base branch received since their common ancestor, whose files the
// work changed hold the same content as the commit's, or, that commit received during a landing recorded for it
// (`windowsOf`), one that changes each of them.
// `folder`: a project's folder of a shared companion (`project` BR-28), where its changelog and fragments sit.
export async function isLanded(root: string, base: string, head: string, { folder = null, windowsOf }: { folder?: string | null; windowsOf?: () => Promise<LandingWindow[]> } = {}): Promise<boolean> {
  const ahead = await git(root, ["rev-list", "--count", `refs/heads/${base}..${head}`]);
  if (!ahead.isOk) return false;
  if (ahead.out.trim() === "0") return true;
  const [mergeBase, tip] = await Promise.all([git(root, ["merge-base", `refs/heads/${base}`, head]), git(root, ["log", "-1", "--format=%s", head])]);
  if (!mergeBase.isOk || !tip.isOk) return false;
  const from = mergeBase.out.trim();
  const [log, changed] = await Promise.all([git(root, ["log", "--first-parent", "--format=%H%x09%cI%x09%s", `${from}..refs/heads/${base}`]), git(root, ["diff", "--name-only", "--no-renames", "-z", from, head])]);
  if (!log.isOk || !changed.isOk) return false;
  const files = filesOf(changed.out);
  const subject = tip.out.trim();
  const received = log.out.split(/\r?\n/).flatMap((line) => {
    const [sha = "", at = "", ...rest] = line.split("\t");
    return sha !== "" && rest.join("\t") === subject ? [{ sha, at: Date.parse(at) }] : [];
  });
  if (received.length === 0) return false;
  for (const { sha } of received) {
    const differing = await git(root, ["diff", "--name-only", "--no-renames", "-z", sha, head, "--", ...files]);
    if (!differing.isOk) continue;
    const folded = await Promise.all(filesOf(differing.out).map((f) => isFolded(root, sha, head, f, folder)));
    if (folded.every(Boolean)) return true;
  }
  const own = files.filter((f) => !f.startsWith(FRAGMENTS));
  if (own.length === 0 || windowsOf === undefined) return false;
  const windows = await windowsOf();
  for (const { sha } of received.filter((c) => windows.some((w) => c.at >= w.from && c.at <= w.to))) {
    const landed = await git(root, ["diff", "--name-only", "--no-renames", "-z", `${sha}^`, sha]);
    if (!landed.isOk) continue;
    const names = new Set(filesOf(landed.out));
    if (own.every((f) => names.has(f))) return true;
  }
  return false;
}

// A changelog fragment a landing folds: gone from its commit, each of its lines in that commit's changelog.
async function isFolded(root: string, landing: string, head: string, file: string, folder: string | null): Promise<boolean> {
  const prefix = folder === null ? "" : `${folder}/`;
  if (!file.startsWith(`${prefix}${FRAGMENTS}`)) return false;
  const [kept, fragment, changelog] = await Promise.all([git(root, ["cat-file", "-e", `${landing}:${file}`]), git(root, ["show", `${head}:${file}`]), git(root, ["show", `${landing}:${prefix}.planning/changelog.md`])]);
  if (kept.isOk || !fragment.isOk || !changelog.isOk) return false;
  const lines = new Set(changelog.out.split(/\r?\n/).map((l) => l.trim()));
  return fragment.out.split(/\r?\n/).every((l) => l.trim() === "" || lines.has(l.trim()));
}

// The windows of the landing sessions of `rows`: from the launch to the session's last write, or to the project's next
// landing. `session_landings` is written at the launch and proves no success, so none for a session gone from the export
// (its end unknown), nor for one that lands another work of the same subject, whose commit could be the one found.
function windowsOf(root: string, own: SessionLanding[], rows: SessionLanding[], files: SessionFile[]): LandingWindow[] {
  const isHere = (r: SessionLanding) => pathKey(r.worktreePath).startsWith(`${pathKey(root)}/`);
  return own.filter(isHere).flatMap((row) => {
    const file = files.find((f) => f.sessionId === row.sessionId);
    const isAmbiguous = rows.some((r) => r.sessionId === row.sessionId && pathKey(r.worktreePath) !== pathKey(row.worktreePath) && (r.subject === null || row.subject === null || r.subject === row.subject));
    if (file === undefined || isAmbiguous) return [];
    const start = row.linkedAt.getTime();
    const next = Math.min(...rows.filter((r) => r.sessionId !== row.sessionId && isHere(r) && r.linkedAt.getTime() > start).map((r) => r.linkedAt.getTime()));
    // A commit's time is to the second, the link to the millisecond.
    return [{ from: Math.floor(start / 1000) * 1000, to: Math.min(Date.parse(file.writtenAt), next - 1) }];
  });
}

// `session` BR-01: git never runs on each 5 s read.
const CACHE_MS = 30_000;

export function createOnBaseReader({ landings, opsExport, clock }: { landings: Pick<SessionLandingRepository, "list">; opsExport: Pick<OpsExportReader, "read">; clock: Clock }) {
  const readWindows = async (root: string, isOwn: (row: SessionLanding) => boolean) => {
    const rows = await landings.list();
    const own = rows.filter(isOwn);
    return own.length === 0 ? [] : windowsOf(root, own, rows, opsExport.read().sessions);
  };

  const readWork = async (root: string, base: string, sessionId: string, commits: readonly { sha: string; subject: string }[]): Promise<boolean | null> => {
    const shas = commits.map((c) => c.sha);
    const [ref, known, off] = await Promise.all([
      git(root, ["rev-parse", "-q", "--verify", `refs/heads/${base}^{commit}`]),
      git(root, ["log", "--no-walk=unsorted", "--ignore-missing", "--no-show-signature", "--format=%H", ...shas, "--"]),
      git(root, ["rev-list", "--ignore-missing", ...shas, `^refs/heads/${base}`, "--"]),
    ]);
    if (!ref.isOk || !known.isOk || !off.isOk) return null;
    const holds = (out: string) => {
      const full = out.split(/\r?\n/);
      return (c: { sha: string }) => full.some((f) => f.startsWith(c.sha.toLowerCase()));
    };
    // A commit git no longer has was replaced: one that waits is held by its branch.
    const here = commits.filter(holds(known.out));
    if (here.length === 0) return null;
    // The last commit the base branch lacks holds the work: the ones before it were squashed into it.
    const last = here.filter(holds(off.out)).at(-1);
    if (last === undefined) return true;
    // Selo Ops may have updated the branch before it landed: the recorded commit is then another one, of the same subject.
    const rows = (await landings.list()).filter((r) => sameCommit(r.sha, last.sha) || ((r.developingSessionId === sessionId || r.landedSessionId === sessionId) && r.subject === last.subject));
    for (const sha of new Set([last.sha, ...rows.map((r) => r.sha)])) {
      if (await isLanded(root, base, sha, { windowsOf: () => readWindows(root, (r) => sameCommit(r.sha, sha)) })) return true;
    }
    return false;
  };

  const kept = new Map<string, { at: number; answer: Promise<boolean | null> }>();
  return {
    // A worktree's or a landing entry's commit.
    isLanded: (root: string, base: string, { path, sha }: { path: string; sha: string }): Promise<boolean> =>
      isLanded(root, base, sha, { windowsOf: () => readWindows(root, (r) => pathKey(r.worktreePath) === pathKey(path) && sameCommit(r.sha, sha)) }),

    // `session` BR-91: a session's work, its commits oldest first, whatever folder it runs in; null when git cannot say (no
    // repository, no base branch, none of its commits there). None of its own: nothing landed.
    isWorkOnBase: (root: string, base: string, sessionId: string, commits: readonly { sha: string; subject: string }[]): Promise<boolean | null> => {
      if (commits.length === 0) return Promise.resolve(false);
      const key = [root, base, sessionId, ...commits.map((c) => c.sha)].join("\n");
      const now = clock.now().getTime();
      const known = kept.get(key);
      if (known !== undefined && now - known.at < CACHE_MS) return known.answer;
      for (const [k, v] of kept) if (now - v.at >= CACHE_MS) kept.delete(k);
      const answer = readWork(root, base, sessionId, commits);
      kept.set(key, { at: now, answer });
      return answer;
    },
  };
}

export type OnBaseReader = ReturnType<typeof createOnBaseReader>;
