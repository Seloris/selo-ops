import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import type { Clock } from "../../shared/clock.js";
import { AppError, ConflictError, NotFoundError } from "../../shared/errors.js";
import { sameCommit } from "../projects/projects.landings.js";
import type { ProjectManifestReader } from "../projects/projects.settings.js";
import { RunError, type QuestionRunner } from "../questions/questions.runner.js";
import type { ExportGuidedReview } from "./sessions.export.js";
import { GitFailedError, type FileStat, type GitDiffReader } from "./sessions.git.js";
import { settleComments, type GuidedSource } from "./sessions.guided.js";
import type { LaunchedReviewState, SessionArchiveRepository, SessionFileReadingRepository, SessionLaunchedReviewRepository } from "./sessions.repository.js";
import { createReviewablePaths, isHandoff, LIST_JSON_SCHEMA, LIST_MODEL, LIST_TIMEOUT_MS, listedFilesOf, listPromptOf, type ChangedFile, type ComponentLayout } from "./sessions.reviewfiles.js";
import type { CorrectionsSender } from "./sessions.corrections.js";
import { isReviewPending, type Session } from "./sessions.schema.js";
import type { ReviewWork, SessionService } from "./sessions.service.js";
import type { CorrectionsAttempt, LaunchedFailure } from "./sessions.table.js";

// `session` BR-109, BR-110: a guided review Selo Ops launches on a session whose work is finished: its files read from git,
// what changed in each told by one headless run that only gets the diff, the list kept until the review ends.

// The selo-flow that brings `/selo-flow:fastlane guided`, which takes the corrections; an older one reads it as a request.
export const GUIDED_PLUGIN_MIN = "3.27.0";
export const isGuidedPlugin = (version: string | null) => version !== null && version.localeCompare(GUIDED_PLUGIN_MIN, "en", { numeric: true }) >= 0;

type RecordedCommit = ReviewWork["commits"][number];
// A base branch commit that is a recorded one, or the one it was squashed or rebased into: its subject, committed since.
// A commit's time is to the second, the run's start to the millisecond.
export const isSameWork = (c: { sha: string; subject: string; at: string }, recorded: RecordedCommit) =>
  sameCommit(c.sha, recorded.sha) || (c.subject === recorded.subject && Date.parse(c.at) >= Math.floor(Date.parse(recorded.since) / 1000) * 1000);

// `project` BR-55: the session is « Terminé » on a run started since its corrections were sent.
export const isCorrected = (session: Pick<Session, "state" | "runs">, { sentAt }: Pick<LaunchedReviewState, "sentAt">) =>
  session.state === "job-done" && sentAt !== null && session.runs.some((r) => Date.parse(r.since) > sentAt.getTime());

// `session` BR-111: Claude Code gave no answer in time, or Selo Ops restarted: whether the corrections went is read from the
// sessions, this long after they were sent at most.
const UNKNOWN_OUTCOMES = ["reply_timeout", "launch_timeout"];
const ATTEMPT_WAIT_MS = 3 * 60_000;

// What a root commit is compared with.
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
const KIND = { A: "new", M: "changed", D: "deleted" } as const;
const DETAIL_MAX = 500;

class PreparationError extends Error {
  constructor(
    readonly failure: LaunchedFailure,
    readonly detail: string | null = null,
  ) {
    super(detail ?? failure);
    this.name = "PreparationError";
  }
}
const failureOf = (error: unknown): { failure: LaunchedFailure; detail: string | null } => {
  if (error instanceof PreparationError) return { failure: error.failure, detail: error.detail };
  if (error instanceof GitFailedError) return { failure: "git_failed", detail: null };
  if (error instanceof NotFoundError) return { failure: "gone", detail: null };
  if (error instanceof RunError && error.code === "missing-binary") return { failure: "claude_not_found", detail: error.detail };
  return { failure: "run_failed", detail: (error instanceof RunError ? error.detail : error instanceof Error ? error.message : String(error))?.slice(0, DETAIL_MAX) ?? null };
};

interface WorkDiff {
  // The commit the files are compared with, the base branch's commit they are read at, null for the files on disk, and the
  // checkout their paths start from.
  base: string;
  commitRead: string | null;
  root: string;
  files: ChangedFile[];
}

export function createLaunchedReviewService({
  sessions,
  reviews,
  archives,
  readings,
  isLanding,
  isTesting,
  restoreFor,
  corrections,
  git,
  manifests,
  runner,
  hiddenRuns,
  timeoutMs = LIST_TIMEOUT_MS,
  clock,
}: {
  sessions: Pick<SessionService, "one" | "all" | "archive" | "unarchive" | "reviewWork">;
  reviews: SessionLaunchedReviewRepository;
  archives: Pick<SessionArchiveRepository, "save">;
  // What the person read of its files, gone with it.
  readings: Pick<SessionFileReadingRepository, "removeMany" | "restart" | "markSent" | "dropComments">;
  // `project` BR-55: whether a landing of the worktree holding the folder starts or runs.
  isLanding: (folder: string) => Promise<boolean>;
  // `project` BR-58: whether that worktree's branch is under test in the main checkout; BR-57: the worktree made again when
  // it was freed for a test.
  isTesting: (folder: string) => Promise<boolean>;
  restoreFor: (folder: string) => Promise<void>;
  // `session` BR-111: what the person changed, and their word sent.
  corrections: CorrectionsSender;
  git: GitDiffReader;
  manifests: Pick<ProjectManifestReader, "layout">;
  // The to-do estimates' runner: Claude Code with no tool, hook nor transcript in the server, a fake in the tests and the demo.
  runner: QuestionRunner;
  // The session ids of the runs, so that Sessions live never lists their process as a session outside selo.
  hiddenRuns: Set<string>;
  timeoutMs?: number;
  clock: Clock;
}) {
  const isReviewable = createReviewablePaths();
  // The reviews whose word is on its way: not dropped meanwhile.
  const sending = new Map<string, Promise<void>>();
  const isSending = (row: LaunchedReviewState) => sending.has(row.sessionId) || row.attempt?.isPending === true;
  const sendingError = () => new ConflictError("guided_sending", "The corrections are on their way, or may have gone");
  // The preparations of this process, taken before anything is awaited: a second click joins the first, and the tick starts
  // again only the rows no preparation holds.
  const active = new Map<string, { controller: AbortController; launched: Promise<void> }>();

  // The commits of the work on the base branch, null when its last one that touches a file to read is not there.
  const commitsOnBase = async (work: ReviewWork, tip: string, isWanted: (path: string) => boolean): Promise<string[] | null> => {
    const log = await git.firstParentLog(work.baseRoot, tip);
    const found: string[] = work.landedSha === null ? [] : [work.landedSha];
    for (const commit of [...work.commits].reverse()) {
      const inLog = log.find((c) => (work.isInWorktree ? isSameWork(c, commit) : sameCommit(c.sha, commit.sha)))?.sha;
      const onBase = inLog ?? ((await git.isAncestor(work.baseRoot, commit.sha, tip)) ? commit.sha : null);
      const stats = await git.commitStats(work.baseRoot, onBase ?? commit.sha, []);
      if (stats !== null && !stats.some((s) => isWanted(s.file))) continue;
      if (onBase !== null) found.push(onBase);
      else if (found.length === 0) return null;
    }
    return found.length === 0 ? null : found;
  };

  // A merged work: the files its commits changed, as they are now on the base branch against what they were before its first.
  const mergedDiff = async (work: ReviewWork, tip: string, shas: string[], isWanted: (path: string) => boolean): Promise<WorkDiff> => {
    const root = work.baseRoot;
    const heads = [...(await git.commitsOf(root, shas))].map(([asked, head]) => ({ ...head, rank: shas.indexOf(asked) }));
    // Newest first in `shas`: two commits of the same second keep their order.
    const ordered = [...new Map(heads.map((h) => [h.sha, h])).values()].sort((a, b) => Date.parse(a.date) - Date.parse(b.date) || b.rank - a.rank);
    const first = ordered[0];
    if (first === undefined) throw new GitFailedError();
    const last = new Map<string, FileStat["status"]>();
    for (const { sha } of ordered) for (const s of (await git.commitStats(root, sha, [])) ?? []) if (isWanted(s.file)) last.set(s.file, s.status);
    const base = (await git.commitAt(root, `${first.sha}^`)) ?? EMPTY_TREE;
    const paths = [...last.keys()];
    // A file others removed since is left out, one the work removed is not.
    const stats = paths.length === 0 ? [] : (await git.rangeStats(root, base, tip, paths)).filter((s) => s.status !== "D" || last.get(s.file) === "D");
    const patches = stats.length === 0 ? new Map<string, never>() : await git.rangePatches(root, base, tip, stats.map((s) => s.file));
    return { base, commitRead: tip, root, files: stats.map((s) => ({ path: s.file, kind: KIND[s.status], ...(patches.get(s.file) ?? { diff: "", isCut: true }) })) };
  };

  // A work not merged: its checkout as it is on disk against its merge base with the base branch: all of a worktree's, a
  // shared checkout's only where the session wrote.
  const openDiff = async (work: ReviewWork, tip: string, isWanted: (path: string) => boolean): Promise<WorkDiff> => {
    const checkout = await git.checkoutOf(work.folder);
    if (checkout === null) throw new PreparationError(work.isInWorktree ? "worktree_gone" : "gone");
    const { top, prefix } = checkout;
    const base = await git.mergeBase(top, tip, "HEAD");
    if (base === null) throw new GitFailedError();
    const own = work.files.map((f) => `${prefix}${f.replace(/\\/g, "/")}`).filter(isWanted);
    const isOwn = new Set(own);
    const tracked = work.isInWorktree ? await git.uncommittedStats(top, [], base) : [];
    // The files git does not track yet show only where the session wrote them.
    const written = own.length === 0 ? [] : (await git.uncommittedStats(top, own, base)).filter((s) => isOwn.has(s.file));
    const stats = [...new Map([...tracked, ...written].map((s) => [s.file, s])).values()].filter((s) => isWanted(s.file));
    const patches = stats.length === 0 ? new Map<string, never>() : await git.rangePatches(top, base, null, stats.map((s) => s.file));
    const files: ChangedFile[] = [];
    for (const s of stats) {
      const patch = patches.get(s.file);
      const text = patch === undefined || patch.diff === "" ? await git.uncommittedDiff(top, s.file) : patch;
      files.push({ path: s.file, kind: KIND[s.status], ...(text ?? { diff: "", isCut: true }) });
    }
    return { base, commitRead: null, root: top, files };
  };

  const diffOf = async (work: ReviewWork, components: readonly ComponentLayout[]): Promise<WorkDiff> => {
    const isWanted = (path: string) => !path.startsWith('"') && isReviewable(path, [work.folder, work.baseRoot]) && !isHandoff(path, components);
    const tip = await git.commitAt(work.baseRoot, work.baseRef);
    if (tip === null) throw new GitFailedError();
    const shas = await commitsOnBase(work, tip, isWanted);
    return shas === null ? openDiff(work, tip, isWanted) : mergedDiff(work, tip, shas, isWanted);
  };

  const listOf = async (id: string, signal: AbortSignal): Promise<void> => {
    const work = await sessions.reviewWork(id);
    // A project whose manifest cannot be read has no component: its files in the order of their paths.
    const components = await manifests.layout(work.baseRoot).catch((): ComponentLayout[] => []);
    const { base, commitRead, root, files } = await diffOf(work, components);
    if (signal.aborted) return;
    if (files.length === 0) throw new PreparationError("nothing_to_read");
    await reviews.update(id, { fileCount: files.length, commitRead, root });
    const sessionId = randomUUID();
    const timeout = AbortSignal.timeout(timeoutMs);
    hiddenRuns.add(sessionId);
    let output: unknown;
    try {
      const prompt = listPromptOf({ files, components, subjects: work.commits.map((c) => c.subject), recap: work.recap });
      // Outside the project: no CLAUDE.md read.
      ({ structuredOutput: output } = await runner.run({ cwd: tmpdir(), prompt, sessionId, signal: AbortSignal.any([signal, timeout]), model: LIST_MODEL, jsonSchema: LIST_JSON_SCHEMA }));
    } catch (error) {
      throw timeout.aborted ? new PreparationError("timeout") : error;
    } finally {
      hiddenRuns.delete(sessionId);
    }
    if (signal.aborted) return;
    const listed = listedFilesOf(output, files, components);
    if (listed === null) throw new PreparationError("run_failed");
    if (listed.length === 0) throw new PreparationError("nothing_to_read");
    const list: ExportGuidedReview["list"] = { lane: "fastlane", base, checks: null, files: listed };
    await reviews.update(id, { state: "ready", fileCount: listed.length, list });
  };

  // Not awaited: the row says where it stands. One given up on (`cancel`, `forget`) writes nothing more.
  const prepare = async (id: string, controller: AbortController): Promise<void> => {
    try {
      await listOf(id, controller.signal);
    } catch (error) {
      if (controller.signal.aborted) return;
      console.error(`guided review of ${id} not prepared:`, error instanceof Error ? error.message : error);
      await reviews.update(id, { state: "failed", ...failureOf(error) }).catch((e: unknown) => console.error("guided review failure not recorded:", e instanceof Error ? e.message : e));
    } finally {
      if (active.get(id)?.controller === controller) active.delete(id);
    }
  };

  // The row removed and its preparation given up on, once the click that may still be writing it is done.
  const drop = async (id: string): Promise<LaunchedReviewState | undefined> => {
    const running = active.get(id);
    running?.controller.abort();
    await running?.launched.catch(() => undefined);
    if (active.get(id) === running) active.delete(id);
    const open = await reviews.find(id);
    if (open?.state === "ready" && !isSending(open)) await corrections.undo(open);
    const row = await reviews.remove(id);
    if (row !== undefined) await readings.removeMany([id]);
    return row;
  };
  // The session as it was before, its archive put back.
  const end = async (id: string): Promise<void> => {
    const row = await drop(id);
    if (row === undefined) throw new NotFoundError("Launched review", id);
    if (row.archivedAt !== null) await archives.save({ sessionId: id, runId: row.runId, archivedAt: row.archivedAt, archivedWith: null });
  };
  // The row of a review whose list is open to the person's word.
  const openRow = async (id: string): Promise<LaunchedReviewState> => {
    const row = await reviews.find(id);
    if (row === undefined || (row.state !== "ready" && row.state !== "sent")) throw new ConflictError("guided_not_open", "The session has no guided review under way");
    return row;
  };
  // A ready review whose worktree is gone: its work merged by hand meanwhile, which « Réessayer » reads as merged, or lost.
  const lostFailureOf = async (id: string): Promise<LaunchedFailure> => {
    const work = await sessions.reviewWork(id);
    const tip = await git.commitAt(work.baseRoot, work.baseRef);
    return tip !== null && (await commitsOnBase(work, tip, () => true)) !== null ? "merged" : "worktree_gone";
  };

  const start = async (id: string, runId: string): Promise<boolean> => {
    const row = await reviews.find(id);
    if (row?.state === "ready" || (row?.state === "sent" && row.commitRead === null)) return false;
    if (row?.state === "preparing") return true;
    const session = await sessions.one(id);
    if (session.runId !== runId) throw new ConflictError("run_changed", "The session moved on to another run");
    if (session.guidedLaunch === null) throw new ConflictError("guided_not_offered", "The session takes no guided review");
    if (session.guidedLaunch.block !== null) throw new ConflictError("guided_launch_blocked", session.guidedLaunch.block);
    const isStarted = await reviews.start({ sessionId: id, runId, fileCount: session.touchedFiles.filter((path) => isReviewable(path, [session.folder])).length, archivedAt: session.archivedAt === null ? null : new Date(session.archivedAt), launchedAt: clock.now() });
    if (!isStarted) return false;
    try {
      // `project` BR-55: read once the hold is recorded, as a landing reads the hold once it is marked starting.
      if (await isLanding(session.folder)) throw new ConflictError("guided_launch_blocked", "landing");
      if (await isTesting(session.folder)) throw new ConflictError("guided_launch_blocked", "testing");
      await restoreFor(session.folder);
      if (row === undefined) await readings.removeMany([id]);
      else await readings.restart(id);
      if (session.isArchived) await sessions.unarchive(id);
    } catch (error) {
      if (row === undefined) await reviews.remove(id);
      else await reviews.update(id, { state: row.state, failure: row.failure, detail: row.detail, commitRead: row.commitRead, root: row.root, worktree: row.worktree, sentAt: row.sentAt, followUpId: row.followUpId, attempt: row.attempt });
      throw error;
    }
    return true;
  };

  // The corrections taken: what goes with the person's word, the row last so that a restart meanwhile takes it up again.
  const settle = async (row: LaunchedReviewState, attempt: CorrectionsAttempt, followUpId: string | null): Promise<void> => {
    const id = row.sessionId;
    const sentAt = new Date(attempt.at);
    await settleComments(readings, id, attempt.comments, sentAt);
    if (row.commitRead !== null) {
      const list = await reviews.list(id);
      if (followUpId === null || row.worktree === null || list === null) await readings.removeMany([id]);
      else await corrections.carryReadings(row, followUpId, row.worktree, list, attempt.hashes);
      if (row.archivedAt !== null) await archives.save({ sessionId: id, runId: row.runId, archivedAt: row.archivedAt, archivedWith: null });
    }
    await reviews.update(id, { state: "sent", sentAt, followUpId, attempt: null });
  };

  const deliver = async (session: Session, message: string, sentAt: Date, comments: string[] | null): Promise<void> => {
    const row = await openRow(session.id);
    if (row.attempt?.isPending === true) throw sendingError();
    const list = await reviews.list(session.id);
    if (list === null) throw new ConflictError("guided_not_open", "The session has no guided review under way");
    const prepared = await corrections.prepare(session, row, list);
    const attempt: CorrectionsAttempt = { at: sentAt.toISOString(), isPending: true, file: prepared.file, comments, hashes: prepared.hashes };
    // Recorded before it goes: neither a timeout nor a restart sends it twice.
    await reviews.update(session.id, { attempt });
    let followUpId: string | null;
    try {
      followUpId = await corrections.deliver(session, row, prepared, message);
    } catch (error) {
      if (!(error instanceof AppError && UNKNOWN_OUTCOMES.includes(error.code))) await reviews.update(session.id, { attempt: { ...attempt, isPending: false } });
      throw error;
    }
    await settle({ ...row, worktree: prepared.worktree }, attempt, followUpId);
  };

  // A send whose outcome is not known: gone when a session shows its corrections, not gone when none did in time.
  const settlePending = async (row: LaunchedReviewState, attempt: CorrectionsAttempt): Promise<void> => {
    const takenBy = corrections.takenBy(row, attempt);
    if (takenBy !== null) {
      if (row.commitRead !== null) await corrections.adopt(await sessions.one(row.sessionId), takenBy);
      await settle(row, attempt, row.commitRead === null ? null : takenBy);
    } else if (clock.now().getTime() - Date.parse(attempt.at) > ATTEMPT_WAIT_MS) await reviews.update(row.sessionId, { attempt: { ...attempt, isPending: false } });
  };

  return {
    // `session` BR-110: one at a time per session, a second click joining the first; a failed one tried again.
    async launch(id: string, runId: string): Promise<void> {
      const running = active.get(id);
      if (running !== undefined) return running.launched;
      const controller = new AbortController();
      const isStarted = start(id, runId);
      const launched = isStarted.then(() => undefined);
      // With nobody joining, its refusal is the one thrown below.
      launched.catch(() => undefined);
      active.set(id, { controller, launched });
      try {
        if ((await isStarted) && !controller.signal.aborted) void prepare(id, controller);
        else if (active.get(id)?.controller === controller) active.delete(id);
      } catch (error) {
        if (active.get(id)?.controller === controller) active.delete(id);
        throw error;
      }
    },

    // sessions-live FR-246: « Annuler », « Fermer ». Edits written on disk are the work's now: only its session commits them.
    async cancel(id: string): Promise<void> {
      const row = await reviews.find(id);
      if (row !== undefined && isSending(row)) throw sendingError();
      if (row?.state === "sent") throw new ConflictError("guided_sent", "The corrections of the review are sent");
      if (row?.state === "ready" && row.commitRead === null && (await corrections.changedEdits(row)).length > 0) throw new ConflictError("guided_edited", "The person's edits are in the work's files");
      await end(id);
    },

    // `session` BR-112: finished with nothing to send.
    end,

    async sourceOf(id: string, isLaunched: boolean): Promise<GuidedSource | null> {
      const row = await reviews.find(id);
      const isOpen = row !== undefined && row.root !== null && (row.state === "ready" || row.state === "sent");
      if (isOpen && (isLaunched || row.commitRead === null)) return { root: row.root ?? "", commitRead: row.commitRead };
      if (isLaunched) throw new ConflictError("guided_not_open", "The session has no guided review under way");
      return null;
    },

    async edits(id: string): Promise<{ paths: string[]; isSent: boolean }> {
      const row = await openRow(id);
      return { paths: await corrections.changedEdits(row), isSent: row.state === "sent" };
    },

    // `session` BR-111: to the session itself, or for a merged work to a new one, the reviewed session then as it was before.
    async send(session: Session, message: string, sentAt: Date, comments: string[] | null): Promise<void> {
      const going = deliver(session, message, sentAt, comments);
      sending.set(session.id, going);
      try {
        await going;
      } finally {
        sending.delete(session.id);
      }
    },

    // `project` BR-55: the person's archive ends it, unless it would lose their edits, uncommitted in the work's files, or
    // comes while their word is on its way.
    async assertArchivable(id: string): Promise<void> {
      const row = await reviews.find(id);
      if (row === undefined) return;
      if (isSending(row)) throw sendingError();
      if (row.state === "ready" && row.commitRead === null && (await corrections.changedEdits(row)).length > 0) throw new ConflictError("guided_edited", "The person's edits are in the work's files");
    },
    async forget(id: string): Promise<void> {
      // One sent between the check and the archive.
      await sending.get(id)?.catch(() => undefined);
      await drop(id);
    },

    // The preparations a restart of Selo Ops cut, and the ready reviews whose worktree went.
    // Ends too the ones whose corrections are done (`project` BR-55): the session « Terminé » on a run since, or archived.
    async tick(): Promise<void> {
      const rows = await reviews.states();
      const isCorrecting = (row: LaunchedReviewState) => row.state === "sent" && row.commitRead === null;
      const listed = rows.some(isCorrecting) ? (await sessions.all()).sessions : [];
      for (const row of rows) {
        if (row.attempt?.isPending === true) {
          if (sending.has(row.sessionId)) continue;
          try {
            await settlePending(row, row.attempt);
          } catch (error) {
            console.error(`corrections of ${row.sessionId} not checked:`, error instanceof Error ? error.message : error);
          }
          continue;
        }
        const session = isCorrecting(row) ? listed.find((s) => s.id === row.sessionId) : undefined;
        const isGone = isCorrecting(row) && row.root !== null && !existsSync(row.root);
        if (isGone || (session !== undefined && (session.isArchived || isCorrected(session, row)))) {
          try {
            await drop(row.sessionId);
            // Back in the archive the launch lifted, unless its new commit waits on the person's review (BR-93).
            if (row.archivedAt !== null && session?.isArchived === false && !isReviewPending(session)) await sessions.archive(row.sessionId);
          } catch (error) {
            console.error(`guided review of ${row.sessionId} not ended:`, error instanceof Error ? error.message : error);
          }
          continue;
        }
        if (row.state === "ready" && row.commitRead === null && row.root !== null && !existsSync(row.root)) {
          try {
            await reviews.update(row.sessionId, { state: "failed", failure: await lostFailureOf(row.sessionId), detail: null });
          } catch (error) {
            console.error(`guided review of ${row.sessionId} not checked:`, error instanceof Error ? error.message : error);
          }
          continue;
        }
        if (row.state !== "preparing" || active.has(row.sessionId)) continue;
        const controller = new AbortController();
        active.set(row.sessionId, { controller, launched: Promise.resolve() });
        void prepare(row.sessionId, controller);
      }
    },
  };
}

export type LaunchedReviewService = ReturnType<typeof createLaunchedReviewService>;
