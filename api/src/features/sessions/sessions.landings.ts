import type { LandingEntryFile } from "../projects/projects.landings.js";
import type { LandingRelease, LandingWork } from "./sessions.schema.js";
import type { SessionLanding } from "./sessions.table.js";

type Commit = { sha: string; subject: string; at?: string | null | undefined };

// A commit's time as an ISO instant; null when absent or unreadable.
const isoOf = (at: string | null | undefined): string | null => {
  const ms = at == null ? NaN : Date.parse(at);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
};

// `session` BR-63: the reason of an entry gone from the queue with no landing commit.
export const REMOVED = "Retiré de la file";
const RELEASE = /^chore\(release\): (\d+\.\d+)\b/;

// sessions-live FR-156, FR-158: a landing session's worktrees, in the order it lands them (`rows` sorted so), each with its
// step, and its release commit (`session` BR-56). `session` BR-63: a worktree is merged once its landing commit is on the
// base branch: a commit of its subject among the landing's commits (its entry gone, or, the landing ended, a later entry
// of the same worktree name being another work), or, its entry gone, its recorded commit on the base branch
// (`isOnBase`); its commit, the newest of the landing's commits with its subject. An entry « Échec », one still there once
// the landing ended, or one gone with no landing commit once the landing ended (« Retiré de la file », never merged) is
// left for later; while the landing runs, the first worktree not
// merged is the one it works on: « conflit » once re-squashed (its entry's commit no longer the one recorded) or while the
// landing waits on the person's answer, else « merge en cours »; the ones after it wait. An entry file unreadable this
// poll (`unreadable`, half-written by landing.mjs) keeps its worktree in the landing, never read as merged.
export function landingWorksOf(
  rows: readonly SessionLanding[],
  entries: readonly LandingEntryFile[],
  commits: readonly Commit[],
  landing: { isRunning: boolean; isAwaitingAnswer: boolean; isOnBase?: (sha: string) => boolean },
  subjectOf: (row: SessionLanding) => string | null,
  unreadable: readonly string[] = [],
): { works: LandingWork[]; release: LandingRelease | null } {
  const newest = [...commits].reverse();
  let isCurrentTaken = false;
  const works = rows.map((row): LandingWork => {
    const entry = entries.find((e) => e.worktree === row.worktree);
    const subject = entry?.subject ?? row.subject ?? subjectOf(row);
    const commit = subject === null ? undefined : newest.find((c) => c.subject === subject);
    const base = { worktree: row.worktree, sessionId: row.developingSessionId ?? row.landedSessionId, commit: null, reason: null };
    const isUnread = entry === undefined && landing.isRunning && unreadable.includes(`${row.worktree}.json`);
    const isLanded = commit !== undefined || (entry === undefined && landing.isOnBase?.(row.sha) === true);
    if (!isUnread && isLanded && (entry === undefined || !landing.isRunning)) {
      return { ...base, step: "merged", commit: commit === undefined ? null : { sha: commit.sha, subject: commit.subject, at: isoOf(commit.at) } };
    }
    if (entry !== undefined && (entry.status === "failed" || !landing.isRunning)) return { ...base, step: "later", reason: entry.reason };
    if (entry === undefined && !landing.isRunning) return { ...base, step: "later", reason: REMOVED };
    if (isCurrentTaken) return { ...base, step: "waiting" };
    isCurrentTaken = true;
    return { ...base, step: (entry !== undefined && entry.sha !== row.sha) || landing.isAwaitingAnswer ? "conflict" : "merging" };
  });
  const release = newest.find((c) => RELEASE.test(c.subject));
  return { works, release: release === undefined ? null : { sha: release.sha, version: RELEASE.exec(release.subject)?.[1] ?? "", at: isoOf(release.at) } };
}

// `session` BR-56: the base branch's commits a landing made, whatever the export recorded: each commit of `log` (newest
// first) committed between the landing's first link and the session's last write whose subject is one of its works' or a
// release's, oldest first. The window keeps out another session's commits and an older commit of the same subject; one
// landing session per project at a time (BR-49) keeps out another's release.
export function landedCommitsOf(subjects: readonly (string | null)[], log: readonly { sha: string; subject: string; at: string }[], from: Date, to: Date) {
  const wanted = new Set(subjects.filter((s) => s !== null));
  // A commit's time is to the second, the link to the millisecond.
  const start = Math.floor(from.getTime() / 1000) * 1000;
  return log.filter((c) => {
    const at = Date.parse(c.at);
    return at >= start && at <= to.getTime() && (wanted.has(c.subject) || RELEASE.test(c.subject));
  }).reverse();
}
