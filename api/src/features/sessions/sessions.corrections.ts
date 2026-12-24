import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Clock } from "../../shared/clock.js";
import { ConflictError } from "../../shared/errors.js";
import { sessionOptionsOf, type LaunchService } from "../launches/launches.service.js";
import type { ProjectService } from "../projects/projects.service.js";
import type { ExportGuidedReview } from "./sessions.export.js";
import { GitFailedError, type GitDiffReader } from "./sessions.git.js";
import { LIST_FOLDER, snapshotOf } from "./sessions.guided.js";
import type { LaunchedReviewState, SessionFileReadingRepository, SessionLaunchedReviewRepository, SessionNameRepository, SessionParentRepository } from "./sessions.repository.js";
import { GUIDED_FILE_MAX, NAME_MAX, type ReplyBody, type Session } from "./sessions.schema.js";
import { worktreeNameOf, type SessionService } from "./sessions.service.js";
import type { CorrectionsAttempt } from "./sessions.table.js";

// `session` BR-111: the corrections of a launched guided review, sent as the first prompt of selo-flow's `fastlane guided`
// (rules-guided-review.md, « After the work »): to the reviewed session, or for a merged work to a new one in a new worktree.

type GuidedList = ExportGuidedReview["list"];
type MergedReview = LaunchedReviewState & { commitRead: string };
const isMerged = (review: LaunchedReviewState): review is MergedReview => review.commitRead !== null;

// What is ready to go: the list file written, and for a merged work its worktree, the person's edits in it.
export interface PreparedCorrections extends Pick<CorrectionsAttempt, "file" | "hashes"> {
  worktree: string | null;
}

const slash = (path: string) => path.replace(/\\/g, "/");
// The base of its names: the reviewed session's worktree, else its id.
const nameOf = (session: Session) => (worktreeNameOf(session.folder) ?? session.id.slice(0, 8)).replace(/-review(?:-\d+)?$/, "").slice(0, 90);
const commandOf = (file: string, message: string, worktree: string | null) => `/selo-flow:fastlane guided ${file}: ${message}${worktree === null ? "" : ` --worktree ${worktree}`} --questions none`;

export function createCorrectionsSender({
  reviews,
  readings,
  git,
  reply,
  launches,
  projects,
  sessions,
  parents,
  names,
  clock,
}: {
  reviews: Pick<SessionLaunchedReviewRepository, "update">;
  readings: Pick<SessionFileReadingRepository, "edited" | "carry">;
  git: Pick<GitDiffReader, "textAt" | "uncommittedStats" | "commonDir" | "commitAt" | "addWorktree" | "dirtyPaths">;
  reply: (id: string, body: ReplyBody) => Promise<void>;
  launches: Pick<LaunchService, "launch" | "assertSetupLaunchable">;
  projects: Pick<ProjectService, "projectIdsHolding">;
  sessions: Pick<SessionService, "correctingSession">;
  parents: Pick<SessionParentRepository, "save">;
  names: Pick<SessionNameRepository, "save">;
  clock: Clock;
}) {
  // The list file, where selo-flow writes its own (« The list »).
  const writeList = async (root: string, name: string, list: GuidedList): Promise<string> => {
    const common = await git.commonDir(root);
    if (common === null) throw new GitFailedError();
    const file = `${slash(common)}/${LIST_FOLDER}/${name}.json`;
    mkdirSync(dirname(file), { recursive: true });
    const tmp = `${file}.${String(process.pid)}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(list, null, 2)}\n`, "utf8");
    renameSync(tmp, file);
    return file;
  };

  const write = (worktree: string, path: string, content: string) => {
    const { real } = snapshotOf(worktree, { path, kind: "changed" });
    if (real !== null) writeFileSync(real, content, "utf8");
  };

  const projectOf = (root: string): string => {
    const projectId = projects.projectIdsHolding([root])[0];
    if (projectId == null) throw new ConflictError("guided_no_checkout", "No project holds the work's base checkout");
    return projectId;
  };
  const titleOf = (session: Pick<Session, "title">) => `Relecture : ${session.title}`.slice(0, NAME_MAX);
  // The session a sent review's corrections are with, null when none shows.
  const takenBy = ({ sessionId, worktree, commitRead }: LaunchedReviewState, { file, at }: CorrectionsAttempt) =>
    sessions.correctingSession({ file, since: at, worktree: commitRead === null ? null : worktree, reviewedId: sessionId });

  // Whether the worktree made for a failed send still holds what Selo Ops wrote there and nothing else, no session in it.
  const isOurs = async (review: MergedReview): Promise<boolean> => {
    const { worktree, commitRead, attempt } = review;
    if (worktree === null || attempt === null || attempt.isPending || !existsSync(join(worktree, ".git")) || takenBy(review, attempt) !== null) return false;
    try {
      const isAsWritten = Object.entries(attempt.hashes).every(([path, hash]) => snapshotOf(worktree, { path, kind: "deleted" }).hash === hash);
      return isAsWritten && (await git.commitAt(worktree, "HEAD")) === commitRead && (await git.dirtyPaths(worktree)).every((path) => attempt.hashes[path] !== undefined);
    } catch {
      return false;
    }
  };

  // The worktree of a send that failed is taken again, or another made when it is gone or no longer only Selo Ops' own.
  const worktreeOf = async (session: Session, review: MergedReview): Promise<string> => {
    const { root, worktree, commitRead } = review;
    if (worktree !== null && (await isOurs(review))) return worktree;
    const base = slash(root ?? "");
    for (let n = 1; ; n += 1) {
      const name = `${nameOf(session)}-review${n === 1 ? "" : `-${String(n)}`}`;
      const path = `${base}/.claude/worktrees/${name}`;
      const branch = `worktree-${name}`;
      if (existsSync(path) || (await git.commitAt(base, `refs/heads/${branch}`)) !== null) continue;
      // `project` BR-55: held before it is there, so that no cleanup takes it.
      await reviews.update(session.id, { worktree: path });
      try {
        await git.addWorktree(base, path, branch, commitRead);
      } catch (error) {
        await reviews.update(session.id, { worktree: null });
        throw error;
      }
      return path;
    }
  };

  return {
    // `session` BR-112: the files the person's edits really change, one edited then put back left out: against the commit read
    // for a merged work, else against the work's last commit.
    async changedEdits({ sessionId, root, commitRead }: LaunchedReviewState): Promise<string[]> {
      const edited = await readings.edited(sessionId);
      if (root === null || !existsSync(root) || edited.length === 0) return [];
      const paths = edited.map((e) => e.path);
      if (commitRead === null) {
        const dirty = new Set((await git.uncommittedStats(root, paths)).map((s) => s.file));
        return paths.filter((path) => dirty.has(path));
      }
      const originals = await Promise.all(paths.map((path) => git.textAt(root, commitRead, path, GUIDED_FILE_MAX)));
      return edited.filter((e, i) => e.content !== null && e.content !== originals[i]).map((e) => e.path);
    },

    // Everything a send needs before it goes; one that fails here sent nothing.
    async prepare(session: Session, review: LaunchedReviewState, list: GuidedList): Promise<PreparedCorrections> {
      if (!isMerged(review)) return { file: await writeList(review.root ?? session.folder, `${nameOf(session)}-review`, list), hashes: {}, worktree: null };
      const root = review.root ?? "";
      projectOf(root);
      // Before a worktree is made for nothing.
      await launches.assertSetupLaunchable(true, { folder: root, ask: `corrections ${session.id}` });
      const worktree = await worktreeOf(session, review);
      // Those put back too: an earlier send may have written them otherwise.
      for (const { path, content } of await readings.edited(session.id)) if (content !== null) write(worktree, path, content);
      const hashes = Object.fromEntries(
        list.files.flatMap((f) => {
          try {
            return [[f.path, snapshotOf(worktree, f).hash]];
          } catch (error) {
            // To read again there.
            console.error(`reading of ${f.path} not carried:`, error instanceof Error ? error.message : error);
            return [];
          }
        }),
      );
      return { file: await writeList(root, worktreeNameOf(worktree) ?? "", list), hashes, worktree };
    },

    // The person's word, as a reply: never held by the quota (`session` BR-68). To the session itself, or for a merged work to
    // a new one, whose id comes back, null when it is not known.
    async deliver(session: Session, { root }: LaunchedReviewState, { file, worktree }: PreparedCorrections, message: string): Promise<string | null> {
      if (worktree === null) {
        await reply(session.id, { runId: session.runId, prompt: commandOf(file, message, null) });
        return null;
      }
      const title = titleOf(session);
      const command = commandOf(file, message, worktreeNameOf(worktree));
      const launch = { folder: root ?? "", command, title, name: title, parentSessionId: session.id, ...sessionOptionsOf(session), isQuotaOverride: true };
      return (await launches.launch(projectOf(root ?? ""), launch, { ticketRequest: `Corrections de la relecture guidée de « ${session.title} ».` })).sessionId;
    },

    takenBy,

    // A session whose launch gave no answer in time, found since: under the reviewed one, with its name, as a launch records it.
    // shortcut: not on the reviewed session's ticket (`ticket` BR-28); upgrade if such a launch is ever seen.
    async adopt(reviewed: Pick<Session, "id" | "title">, sessionId: string): Promise<void> {
      await parents.save({ sessionId, parentId: reviewed.id, how: "named", linkedAt: clock.now() });
      await names.save({ sessionId, name: titleOf(reviewed), updatedAt: clock.now() });
    },

    // The readings go on in the new session, each file as its worktree held it before that session started: one it changed
    // since reads as changed, with what the person read.
    async carryReadings({ sessionId, root, commitRead }: LaunchedReviewState, to: string, worktree: string, list: GuidedList, hashes: Record<string, string>): Promise<void> {
      const edited = new Map((await readings.edited(sessionId)).map((e) => [e.path, e.content]));
      const files: { path: string; hash: string; content: string | null }[] = [];
      for (const f of list.files) {
        const hash = hashes[f.path];
        if (hash === undefined) continue;
        const now = snapshotOf(worktree, { path: f.path, kind: "deleted" });
        const read = async () => edited.get(f.path) ?? (root === null || commitRead === null ? null : await git.textAt(root, commitRead, f.path, GUIDED_FILE_MAX));
        files.push({ path: f.path, hash, content: now.hash === hash ? now.content : await read() });
      }
      await readings.carry(sessionId, to, files);
    },

    // A review ended after a failed send: the edits written in its worktree taken back, so that « Nettoyer » removes it; a
    // worktree something else changed or works in is left as it is.
    async undo(review: LaunchedReviewState): Promise<void> {
      if (!isMerged(review) || review.root === null || review.worktree === null || !(await isOurs(review))) return;
      for (const { path } of await readings.edited(review.sessionId)) {
        const original = await git.textAt(review.root, review.commitRead, path, GUIDED_FILE_MAX);
        if (original !== null) write(review.worktree, path, original);
      }
    },
  };
}

export type CorrectionsSender = ReturnType<typeof createCorrectionsSender>;
