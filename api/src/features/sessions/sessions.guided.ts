import { isUtf8 } from "node:buffer";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import type { Clock } from "../../shared/clock.js";
import { BusinessRuleError, ConflictError, NotFoundError } from "../../shared/errors.js";
import type { ExportGuidedFile, ExportGuidedReview } from "./sessions.export.js";
import type { GitDiffReader } from "./sessions.git.js";
import type { FileReadingState, SessionFileReadingRepository } from "./sessions.repository.js";
import { GUIDED_FILE_MAX, type GuidedFileBody, type GuidedReviewFile, type ReplyBody, type Session, type SessionGuidedReview } from "./sessions.schema.js";

// `session` BR-96 to BR-100: a session's guided review, what the person read of it kept by Selo Ops, and their word sent as
// replies that selo-flow's rules-guided-review.md reads (« The replies »).

// `session` BR-10: a run whose request opens with it is never the session's request.
const GUIDED_REPLY_TITLE = "Guided review:";
export const LIST_FOLDER = "selo/guided-reviews";
// A launched review's first word (`session` BR-111): the prompt the export keeps without its command, cut at 200 characters.
const GUIDED_COMMAND = new RegExp(`^(?:/selo-flow:fastlane )?guided \\S[^\\n]*/${LIST_FOLDER}/`);
export const isGuidedPrompt = (text: string) => text.startsWith(GUIDED_REPLY_TITLE) || GUIDED_COMMAND.test(text);

// The one reply's bound (`session` BR-29); comments past it are refused, never cut.
const PROMPT_MAX = 20_000;
// What `fastlane guided`, its list file and its options take of it (`session` BR-111).
const COMMAND_MAX = 1_000;
const sha256 = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");
// What a deleted file's validation is kept on, so that one that comes back is to read again.
const DELETED_HASH = sha256("guided-review:deleted");
const slash = (path: string) => path.replace(/\\/g, "/");

const isInside = (root: string, target: string) => {
  const rel = relative(root, target);
  const isUp = rel === ".." || rel.startsWith("../") || rel.startsWith("..\\");
  return rel !== "" && !isUp && !isAbsolute(rel);
};

// `session` BR-98: a file of the list on disk, inside the session's folder, no link leading out of it; null for a file the
// work deleted.
function locate(folder: string, { path, kind }: Pick<ExportGuidedFile, "path" | "kind">): string | null {
  const full = resolve(folder, path);
  if (!isInside(folder, full)) throw new ConflictError("guided_file_outside", "The file is outside the session's folder");
  if (!existsSync(full) || !statSync(full).isFile()) {
    if (kind === "deleted") return null;
    throw new ConflictError("guided_file_missing", "The file is not on disk");
  }
  const real = realpathSync(full);
  if (!isInside(realpathSync(folder), real)) throw new ConflictError("guided_file_outside", "The file leads outside the session's folder");
  return real;
}

export interface Snapshot {
  // Null for a deleted file.
  real: string | null;
  hash: string;
  content: string | null;
  unreadable: GuidedReviewFile["unreadable"];
}
export function snapshotOf(folder: string, file: Pick<ExportGuidedFile, "path" | "kind">): Snapshot {
  const real = locate(folder, file);
  if (real === null) return { real, hash: DELETED_HASH, content: null, unreadable: "deleted" };
  const bytes = readFileSync(real);
  const hash = sha256(bytes);
  if (bytes.length > GUIDED_FILE_MAX) return { real, hash, content: null, unreadable: "too-large" };
  // Written back as UTF-8: any other encoding would be damaged by an edit.
  if (bytes.includes(0) || !isUtf8(bytes)) return { real, hash, content: null, unreadable: "binary" };
  return { real, hash, content: bytes.toString("utf8"), unreadable: null };
}

// sessions-live FR-225: the review as the list shows it on each poll, each file's hash kept until its file changes.
export function createGuidedReviewReader() {
  const hashes = new Map<string, { stamp: string; hash: string }>();
  const hashOf = (folder: string, file: ExportGuidedFile): string | null => {
    try {
      const real = locate(folder, file);
      if (real === null) return DELETED_HASH;
      const { mtimeNs, size, ino } = statSync(real, { bigint: true });
      const stamp = [mtimeNs, size, ino].join(":");
      const kept = hashes.get(real);
      if (kept?.stamp === stamp) return kept.hash;
      const hash = sha256(readFileSync(real));
      if (hashes.size >= 5000) hashes.clear();
      hashes.set(real, { stamp, hash });
      return hash;
    } catch {
      // Outside, missing or unreadable: never validated, the file's own route says why.
      return null;
    }
  };
  const checkOf = (check: { ok: boolean; line: string } | null | undefined) => (check == null ? null : { isOk: check.ok, line: check.line });
  return {
    // `folder`: where the list's paths start on disk; null for files read at a commit, which never change under the person.
    viewOf(mark: Pick<ExportGuidedReview, "list" | "at">, folder: string | null, isTurnOver: boolean, readings: readonly FileReadingState[], isLaunched = false): SessionGuidedReview {
      const readingOf = new Map(readings.map((r) => [r.path, r]));
      const files = mark.list.files.map((f): SessionGuidedReview["files"][number] => {
        const path = slash(f.path);
        const read = readingOf.get(path);
        const comment =
          read?.comment == null
            ? null
            : { text: read.comment, hasEdits: read.hasEdits, state: read.commentSentAt === null ? ("kept" as const) : read.commentSentAt.getTime() > Date.parse(mark.at) ? ("sent" as const) : ("answered" as const) };
        // `session` BR-99: validated only as the person read it.
        const isAsRead = read !== undefined && (folder === null || read.hash === hashOf(folder, f));
        const state = comment !== null && comment.state !== "answered" ? "commented" : read === undefined ? "to-read" : !isAsRead ? "changed" : read.isValidated ? "validated" : "to-read";
        return { path, from: f.from ?? null, component: f.component ?? null, isTest: f.test, kind: f.kind, line: f.line, answer: f.answer ?? null, state, isEdited: read?.isEdited ?? false, comment };
      });
      return {
        isWaiting: isTurnOver,
        isResuming: !isTurnOver && files.some((f) => f.comment?.state === "sent"),
        lane: mark.list.lane ?? null,
        base: mark.list.base ?? null,
        isLaunched,
        checks: { tests: checkOf(mark.list.checks?.tests), browser: checkOf(mark.list.checks?.browser) },
        files,
        at: mark.at,
      };
    },
  };
}

// The person's pending edits as one unified hunk: the lines between the common head and tail, removed then added.
// shortcut: one hunk for every edit of the file, no context lines; a line diff (LCS) if the session ever misreads it.
export function editsDiff(path: string, before: string, after: string): string {
  const a = before.split("\n");
  const b = after.split("\n");
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const removed = a.slice(head, a.length - tail);
  const added = b.slice(head, b.length - tail);
  const range = (start: number, count: number) => `${String(count === 0 ? start : start + 1)},${String(count)}`;
  return [`--- a/${path}`, `+++ b/${path}`, `@@ -${range(head, removed.length)} +${range(head, added.length)} @@`, ...removed.map((l) => `-${l}`), ...added.map((l) => `+${l}`)].join("\n");
}

function commentsPrompt(comments: readonly { path: string; comment: string | null; commentEdits: string | null }[], isLaunched: boolean): string {
  const prompt = [
    `${GUIDED_REPLY_TITLE} comments on ${String(comments.length)} file${comments.length === 1 ? "" : "s"}.`,
    ...comments.map((c) =>
      [
        `${c.path}: « ${c.comment ?? ""} »`,
        ...(c.commentEdits === null ? [] : ["The person's pending edits to it, not written: apply this diff to the file as it is first, then the comment.", "```diff", c.commentEdits, "```"]),
      ].join("\n"),
    ),
    "Test again what changed, then come back on the review: the list written again with an answer on each file commented, marked open.",
  ].join("\n\n");
  if (prompt.length > PROMPT_MAX - (isLaunched ? COMMAND_MAX : 0)) throw new BusinessRuleError("guided_comments_too_large", "The comments are too long for a reply");
  return prompt;
}

const notWaiting = () => new ConflictError("guided_not_waiting", "The session waits on no guided review");

// Where a review's files are read: a folder on disk, or for a launched review of a merged work (`session` BR-111) the base
// branch's commit `commitRead` of the repository at `root`, its edits kept with the reading, never written there.
export interface GuidedSource {
  root: string;
  commitRead: string | null;
}

export interface LaunchedReviewDelivery {
  // Where its files are, or once the session took it over, the checkout its own list starts from; null for another review.
  sourceOf: (id: string, isLaunched: boolean) => Promise<GuidedSource | null>;
  // The files the person's edits really change; `isSent`: a first word already reached the session, which came back with no list.
  edits: (id: string) => Promise<{ paths: string[]; isSent: boolean }>;
  // Its end with nothing sent.
  end: (id: string) => Promise<void>;
  // The person's word sent to the session that corrects, then what it changes of the comments (`settleComments`).
  send: (session: Session, message: string, sentAt: Date, comments: string[] | null) => Promise<void>;
}

// The comments once the person's word went: those of the files given sent with it, or with null the ones not sent dropped.
export const settleComments = async (readings: Pick<SessionFileReadingRepository, "markSent" | "dropComments">, id: string, comments: string[] | null, sentAt: Date): Promise<void> =>
  comments === null ? void (await readings.dropComments(id)) : readings.markSent(id, comments, sentAt);

export function createGuidedReviewService({
  sessions,
  launched,
  readings,
  reply,
  git,
  isFormatOn,
  clock,
}: {
  sessions: { one: (id: string) => Promise<Session> };
  // `session` BR-110 to BR-112: the review Selo Ops launched on the session.
  launched: LaunchedReviewDelivery;
  readings: Pick<SessionFileReadingRepository, "find" | "keptComments" | "validate" | "keepComment" | "dropComments" | "markSent">;
  reply: (id: string, body: ReplyBody) => Promise<void>;
  git: Pick<GitDiffReader, "textAt" | "blobAt">;
  // `settings` BR-36: « Formater à la validation ».
  isFormatOn: () => Promise<boolean>;
  clock: Clock;
}) {
  // The sessions a reply is being sent to: nothing is validated, commented nor sent meanwhile, so that no comment is marked
  // sent that the reply did not carry.
  const sending = new Set<string>();
  // The validations and comments being written, which a send waits for so that it carries them.
  const writing = new Map<string, Set<Promise<void>>>();

  // `session` BR-97: the review waits, on the run the page showed.
  const waitingOf = async (id: string, runId?: string) => {
    const s = await sessions.one(id);
    if (runId !== undefined && s.runId !== runId) throw new ConflictError("run_changed", "The session moved on to another run");
    if (s.guidedReview?.isWaiting !== true) throw notWaiting();
    return { s, review: s.guidedReview };
  };
  type Waiting = Awaited<ReturnType<typeof waitingOf>>;
  // The review read once the writes under way are done.
  const send = async (id: string, runId: string, act: (waiting: Waiting) => Promise<void>) => {
    if (sending.has(id)) throw notWaiting();
    sending.add(id);
    try {
      await Promise.allSettled(writing.get(id) ?? []);
      await act(await waitingOf(id, runId));
    } finally {
      sending.delete(id);
    }
  };
  // One write of the review: refused while a send is under way, waited for by the next one.
  const write = async (id: string, runId: string | undefined, act: (waiting: Waiting) => Promise<void>) => {
    if (sending.has(id)) throw notWaiting();
    const underWay = writing.get(id) ?? new Set();
    writing.set(id, underWay);
    const done = waitingOf(id, runId).then(act);
    underWay.add(done);
    try {
      await done;
    } finally {
      underWay.delete(done);
      if (underWay.size === 0) writing.delete(id);
    }
  };
  const listed = (review: SessionGuidedReview, path: string) => {
    const file = review.files.find((f) => f.path === slash(path));
    if (file === undefined) throw new ConflictError("guided_file_unknown", "The file is not one of the review");
    return file;
  };
  const sourceOf = async (s: Session): Promise<GuidedSource> => (await launched.sourceOf(s.id, s.guidedReview?.isLaunched === true)) ?? { root: s.folder, commitRead: null };
  // The file as the person left it: on disk, else at the commit read under their edits kept.
  const currentOf = async (id: string, { root, commitRead }: GuidedSource, file: Pick<ExportGuidedFile, "path" | "kind">): Promise<Snapshot> => {
    if (commitRead === null) return snapshotOf(root, file);
    if (file.kind === "deleted") return { real: null, hash: DELETED_HASH, content: null, unreadable: "deleted" };
    const read = await readings.find(id, file.path);
    if (read?.isEdited === true && read.content !== null) return { real: null, hash: read.hash, content: read.content, unreadable: null };
    const content = await git.textAt(root, commitRead, file.path, GUIDED_FILE_MAX);
    if (content !== null) return { real: null, hash: sha256(content), content, unreadable: null };
    const blob = await git.blobAt(root, commitRead, file.path);
    if (blob === null) throw new ConflictError("guided_file_missing", "The commit read has no such file");
    return { real: null, hash: sha256(`guided-review:blob:${blob.hash}`), content: null, unreadable: blob.size > GUIDED_FILE_MAX ? "too-large" : "binary" };
  };
  // The file the person read, unchanged on disk since, else the content they send is already there (a validation sent twice).
  const checkedFile = async (s: Session, review: SessionGuidedReview, file: GuidedFileBody) => {
    const { path, kind } = listed(review, file.path);
    if (file.content !== undefined && Buffer.byteLength(file.content, "utf8") > GUIDED_FILE_MAX) throw new BusinessRuleError("guided_file_too_large", "The content is over 512 KB");
    const disk = await currentOf(s.id, await sourceOf(s), { path, kind });
    if (file.content !== undefined && disk.content === null) throw new ConflictError("guided_file_read_only", "The file takes no edit");
    if ((file.content === undefined || file.content !== disk.content) && disk.hash !== file.hash) throw new ConflictError("guided_file_changed", "The file changed on disk since it was shown");
    return { path, disk };
  };
  // The person's word, and what it changes of the readings once it went.
  const deliver = async (s: Session, review: SessionGuidedReview, message: string, sentAt: Date, comments: string[] | null) => {
    if (review.isLaunched) return launched.send(s, message, sentAt, comments);
    await reply(s.id, { runId: s.runId, prompt: message });
    await settleComments(readings, s.id, comments, sentAt);
  };
  // The files the person edited; null for a launched review with nothing to send (`session` BR-112).
  const editedOf = async (id: string, review: SessionGuidedReview): Promise<string[] | null> => {
    const flagged = review.files.filter((f) => f.isEdited && f.kind !== "deleted").map((f) => f.path);
    if (!review.isLaunched) return flagged;
    const { paths, isSent } = await launched.edits(id);
    if (isSent) return flagged;
    return paths.length === 0 ? null : flagged.filter((path) => paths.includes(path));
  };
  const editedLines = (edited: readonly string[]) =>
    edited.length === 0 ? [] : [`The person edited these files, already on disk: ${edited.join(", ")}. Keep their edits as they are, never rewritten.`];

  return {
    // sessions-live FR-225, FR-226: readable while the session works on the comments too.
    async file(id: string, path: string): Promise<GuidedReviewFile> {
      const s = await sessions.one(id);
      if (s.guidedReview === null) throw new ConflictError("guided_not_open", "The session has no guided review under way");
      const file = listed(s.guidedReview, path);
      const source = await sourceOf(s);
      const { hash, content, unreadable } = await currentOf(id, source, file);
      const commit = s.guidedReview.base;
      const base = commit === null || file.kind === "new" ? null : await git.textAt(source.root, commit, `./${slash(file.from ?? file.path)}`, GUIDED_FILE_MAX);
      const read = await readings.find(id, file.path);
      return { path: file.path, kind: file.kind, content, unreadable, hash, base, seen: read === undefined || read.hash === hash ? null : read.content };
    },

    // `session` BR-97, BR-98: the person's edits written, the validation kept, nothing sent.
    async validate(id: string, { runId, file }: { runId: string; file: GuidedFileBody }): Promise<void> {
      return write(id, runId, async ({ s, review }) => {
        const { path, disk } = await checkedFile(s, review, file);
        if (file.content !== undefined && file.content !== disk.content && disk.real !== null) {
          // Written beside it then renamed: a crash never leaves the person's file half written.
          const tmp = `${disk.real}.${String(process.pid)}.tmp`;
          writeFileSync(tmp, file.content, "utf8");
          renameSync(tmp, disk.real);
        }
        const hash = file.content === undefined ? disk.hash : sha256(file.content);
        await readings.validate({ sessionId: id, path, hash, content: file.content ?? disk.content, isEdited: hash !== file.hash });
      });
    },

    // `session` BR-97, BR-98: kept with the pending edits as a diff, the file left unwritten.
    async keepComment(id: string, { runId, text, file }: { runId: string; text: string; file: GuidedFileBody }): Promise<void> {
      return write(id, runId, async ({ s, review }) => {
        const { path, disk } = await checkedFile(s, review, file);
        const commentEdits = file.content === undefined || disk.content === null || file.content === disk.content ? null : editsDiff(path, disk.content, file.content);
        // Refused now, while the person has it in hand, rather than when every comment is sent.
        commentsPrompt([{ path, comment: text, commentEdits }], review.isLaunched);
        await readings.keepComment({ sessionId: id, path, hash: disk.hash, content: disk.content, comment: text, commentEdits });
      });
    },

    async dropComment(id: string, path: string): Promise<void> {
      return write(id, undefined, async () => {
        if (!(await readings.dropComments(id, slash(path)))) throw new NotFoundError("Comment", path);
      });
    },

    // `session` BR-99: every comment waiting, in the review's order.
    async sendComments(id: string, runId: string): Promise<void> {
      await send(id, runId, async ({ s, review }) => {
        const kept = new Map((await readings.keptComments(id)).map((r) => [r.path, r]));
        const comments = review.files.flatMap((f) => kept.get(f.path) ?? []);
        if (comments.length === 0) throw new ConflictError("guided_no_comment", "No comment waits");
        const source = await sourceOf(s);
        for (const c of comments) {
          if (c.commentEdits !== null && (await currentOf(id, source, listed(review, c.path))).hash !== c.hash) throw new ConflictError("guided_file_changed", `${c.path} changed on disk since its comment`);
        }
        const prompt = commentsPrompt(comments, review.isLaunched);
        // Before the reply: the session may mark its review again while the reply is still returning.
        const sentAt = clock.now();
        await deliver(s, review, prompt, sentAt, comments.map((c) => c.path));
      });
    },

    // `session` BR-98, BR-100: « Terminer la relecture ».
    async finish(id: string, runId: string): Promise<void> {
      await send(id, runId, async ({ s, review }) => {
        if (review.files.some((f) => f.state !== "validated")) throw new ConflictError("guided_unfinished", "Files are left to read, or comments to send");
        const edited = await editedOf(id, review);
        if (edited === null) return launched.end(id);
        const format = edited.length > 0 && (await isFormatOn()) ? ["Format those files alone with the project's own formatter; leave them as they are when the project has none."] : [];
        const message = [`${GUIDED_REPLY_TITLE} finished, every file is validated.`, ...editedLines(edited), ...format, "Test again what the review changed, mark done, then go on to the commit as the lane does."].join(" ");
        await deliver(s, review, message, clock.now(), []);
      });
    },

    // `session` BR-100: « Finir sans moi ».
    async finishAlone(id: string, runId: string): Promise<void> {
      await send(id, runId, async ({ s, review }) => {
        const edited = await editedOf(id, review);
        if (edited === null) return launched.end(id);
        const message = [`${GUIDED_REPLY_TITLE} finish without me. The files left are not read, the comments not sent are dropped.`, ...editedLines(edited), "Mark done, test again what the review changed, then go on to the commit as the lane does."].join(" ");
        await deliver(s, review, message, clock.now(), null);
      });
    },
  };
}

export type GuidedReviewService = ReturnType<typeof createGuidedReviewService>;
