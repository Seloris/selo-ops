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
export const GUIDED_REPLY_TITLE = "Guided review:";

// The one reply's bound (`session` BR-29); comments past it are refused, never cut.
const PROMPT_MAX = 20_000;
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

interface Snapshot {
  // Null for a deleted file.
  real: string | null;
  hash: string;
  content: string | null;
  unreadable: GuidedReviewFile["unreadable"];
}
function snapshotOf(folder: string, file: Pick<ExportGuidedFile, "path" | "kind">): Snapshot {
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
    viewOf(mark: ExportGuidedReview, folder: string, isTurnOver: boolean, readings: readonly FileReadingState[]): SessionGuidedReview {
      const readingOf = new Map(readings.map((r) => [r.path, r]));
      const files = mark.list.files.map((f): SessionGuidedReview["files"][number] => {
        const path = slash(f.path);
        const read = readingOf.get(path);
        const comment =
          read?.comment == null
            ? null
            : { text: read.comment, hasEdits: read.hasEdits, state: read.commentSentAt === null ? ("kept" as const) : read.commentSentAt.getTime() > Date.parse(mark.at) ? ("sent" as const) : ("answered" as const) };
        // `session` BR-99: validated only as the person read it.
        const isAsRead = read !== undefined && read.hash === hashOf(folder, f);
        const state = comment !== null && comment.state !== "answered" ? "commented" : read === undefined ? "to-read" : !isAsRead ? "changed" : read.isValidated ? "validated" : "to-read";
        return { path, from: f.from ?? null, component: f.component ?? null, isTest: f.test, kind: f.kind, line: f.line, answer: f.answer ?? null, state, isEdited: read?.isEdited ?? false, comment };
      });
      return {
        isWaiting: isTurnOver,
        isResuming: !isTurnOver && files.some((f) => f.comment?.state === "sent"),
        lane: mark.list.lane ?? null,
        base: mark.list.base ?? null,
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

function commentsPrompt(comments: readonly { path: string; comment: string | null; commentEdits: string | null }[]): string {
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
  if (prompt.length > PROMPT_MAX) throw new BusinessRuleError("guided_comments_too_large", "The comments are too long for a reply");
  return prompt;
}

const notWaiting = () => new ConflictError("guided_not_waiting", "The session waits on no guided review");

export function createGuidedReviewService({
  sessions,
  readings,
  reply,
  git,
  isFormatOn,
  clock,
}: {
  sessions: { one: (id: string) => Promise<Session> };
  readings: Omit<SessionFileReadingRepository, "states" | "removeMany">;
  reply: (id: string, body: ReplyBody) => Promise<void>;
  git: Pick<GitDiffReader, "textAt">;
  // `settings` BR-36: « Formater à la validation ».
  isFormatOn: () => Promise<boolean>;
  clock: Clock;
}) {
  // The sessions a reply is being sent to: nothing is validated, commented nor sent meanwhile, so that no comment is marked
  // sent that the reply did not carry.
  const sending = new Set<string>();

  // `session` BR-97: the review waits, on the run the page showed.
  const waitingOf = async (id: string, runId?: string) => {
    const s = await sessions.one(id);
    if (runId !== undefined && s.runId !== runId) throw new ConflictError("run_changed", "The session moved on to another run");
    if (s.guidedReview?.isWaiting !== true || sending.has(id)) throw notWaiting();
    return { s, review: s.guidedReview };
  };
  const send = async (id: string, act: () => Promise<void>) => {
    if (sending.has(id)) throw notWaiting();
    sending.add(id);
    try {
      await act();
    } finally {
      sending.delete(id);
    }
  };
  const listed = (review: SessionGuidedReview, path: string) => {
    const file = review.files.find((f) => f.path === slash(path));
    if (file === undefined) throw new ConflictError("guided_file_unknown", "The file is not one of the review");
    return file;
  };
  // The file the person read, unchanged on disk since, else the content they send is already there (a validation sent twice).
  const checkedFile = (s: Session, review: SessionGuidedReview, file: GuidedFileBody) => {
    const { path, kind } = listed(review, file.path);
    if (file.content !== undefined && Buffer.byteLength(file.content, "utf8") > GUIDED_FILE_MAX) throw new BusinessRuleError("guided_file_too_large", "The content is over 512 KB");
    const disk = snapshotOf(s.folder, { path, kind });
    if (file.content !== undefined && disk.content === null) throw new ConflictError("guided_file_read_only", "The file takes no edit");
    if ((file.content === undefined || file.content !== disk.content) && disk.hash !== file.hash) throw new ConflictError("guided_file_changed", "The file changed on disk since it was shown");
    return { path, disk };
  };
  const editedLines = (review: SessionGuidedReview) => {
    const edited = review.files.filter((f) => f.isEdited && f.kind !== "deleted").map((f) => f.path);
    return edited.length === 0 ? [] : [`The person edited these files, already on disk: ${edited.join(", ")}. Keep their edits as they are, never rewritten.`];
  };

  return {
    // sessions-live FR-225, FR-226: readable while the session works on the comments too.
    async file(id: string, path: string): Promise<GuidedReviewFile> {
      const s = await sessions.one(id);
      if (s.guidedReview === null) throw new ConflictError("guided_not_open", "The session has no guided review under way");
      const file = listed(s.guidedReview, path);
      const { hash, content, unreadable } = snapshotOf(s.folder, file);
      const commit = s.guidedReview.base;
      const base = commit === null || file.kind === "new" ? null : await git.textAt(s.folder, commit, `./${slash(file.from ?? file.path)}`, GUIDED_FILE_MAX);
      const read = await readings.find(id, file.path);
      return { path: file.path, kind: file.kind, content, unreadable, hash, base, seen: read === undefined || read.hash === hash ? null : read.content };
    },

    // `session` BR-97, BR-98: the person's edits written, the validation kept, nothing sent.
    async validate(id: string, { runId, file }: { runId: string; file: GuidedFileBody }): Promise<void> {
      const { s, review } = await waitingOf(id, runId);
      const { path, disk } = checkedFile(s, review, file);
      if (file.content !== undefined && file.content !== disk.content && disk.real !== null) {
        // Written beside it then renamed: a crash never leaves the person's file half written.
        const tmp = `${disk.real}.${String(process.pid)}.tmp`;
        writeFileSync(tmp, file.content, "utf8");
        renameSync(tmp, disk.real);
      }
      const hash = file.content === undefined ? disk.hash : sha256(file.content);
      await readings.validate({ sessionId: id, path, hash, content: file.content ?? disk.content, isEdited: hash !== file.hash });
    },

    // `session` BR-97, BR-98: kept with the pending edits as a diff, the file left unwritten.
    async keepComment(id: string, { runId, text, file }: { runId: string; text: string; file: GuidedFileBody }): Promise<void> {
      const { s, review } = await waitingOf(id, runId);
      const { path, disk } = checkedFile(s, review, file);
      const commentEdits = file.content === undefined || disk.content === null || file.content === disk.content ? null : editsDiff(path, disk.content, file.content);
      // Refused now, while the person has it in hand, rather than when every comment is sent.
      commentsPrompt([{ path, comment: text, commentEdits }]);
      await readings.keepComment({ sessionId: id, path, hash: disk.hash, content: disk.content, comment: text, commentEdits });
    },

    async dropComment(id: string, path: string): Promise<void> {
      await waitingOf(id);
      if (!(await readings.dropComments(id, slash(path)))) throw new NotFoundError("Comment", path);
    },

    // `session` BR-99: every comment waiting, in the review's order.
    async sendComments(id: string, runId: string): Promise<void> {
      const { s, review } = await waitingOf(id, runId);
      await send(id, async () => {
        const kept = new Map((await readings.keptComments(id)).map((r) => [r.path, r]));
        const comments = review.files.flatMap((f) => kept.get(f.path) ?? []);
        if (comments.length === 0) throw new ConflictError("guided_no_comment", "No comment waits");
        for (const c of comments) {
          if (c.commentEdits !== null && snapshotOf(s.folder, listed(review, c.path)).hash !== c.hash) throw new ConflictError("guided_file_changed", `${c.path} changed on disk since its comment`);
        }
        const prompt = commentsPrompt(comments);
        // Before the reply: the session may mark its review again while the reply is still returning.
        const sentAt = clock.now();
        await reply(id, { runId, prompt });
        await readings.markSent(id, comments.map((c) => c.path), sentAt);
      });
    },

    // `session` BR-98, BR-100: « Terminer la relecture ».
    async finish(id: string, runId: string): Promise<void> {
      const { review } = await waitingOf(id, runId);
      if (review.files.some((f) => f.state !== "validated")) throw new ConflictError("guided_unfinished", "Files are left to read, or comments to send");
      await send(id, async () => {
        const edited = editedLines(review);
        const format = edited.length > 0 && (await isFormatOn()) ? ["Format those files alone with the project's own formatter; leave them as they are when the project has none."] : [];
        await reply(id, { runId, prompt: [`${GUIDED_REPLY_TITLE} finished, every file is validated.`, ...edited, ...format, "Test again what the review changed, mark done, then go on to the commit as the lane does."].join(" ") });
      });
    },

    // `session` BR-100: « Finir sans moi ».
    async finishAlone(id: string, runId: string): Promise<void> {
      const { review } = await waitingOf(id, runId);
      await send(id, async () => {
        await reply(id, { runId, prompt: [`${GUIDED_REPLY_TITLE} finish without me. The files left are not read, the comments not sent are dropped.`, ...editedLines(review), "Mark done, test again what the review changed, then go on to the commit as the lane does."].join(" ") });
        await readings.dropComments(id);
      });
    },
  };
}

export type GuidedReviewService = ReturnType<typeof createGuidedReviewService>;
