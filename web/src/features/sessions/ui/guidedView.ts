import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import type { Session } from "../data/sessionView.ts";
import { replyBlockText, replyErrorText } from "./reply.ts";

// sessions-live FR-224 to FR-229, `session` BR-96 to BR-100: what a session's guided review shows. Pure: no React.

export type GuidedReview = NonNullable<Session["guidedReview"]>;
export type GuidedFile = GuidedReview["files"][number];

// FR-225: the rail, a group per component in the review's order.
export function guidedGroupsOf(files: readonly GuidedFile[]): { label: string; files: GuidedFile[] }[] {
  const groups = new Map<string, GuidedFile[]>();
  for (const f of files) {
    const label = f.component ?? t("sessions.guided.others");
    groups.set(label, [...(groups.get(label) ?? []), f]);
  }
  return [...groups].map(([label, group]) => ({ label, files: group }));
}

// FR-225: « {v} validés · {c} commentés · {r} à relire », a file changed since its reading among the last.
export const progressOf = (files: readonly GuidedFile[]) => ({
  validated: files.filter((f) => f.state === "validated").length,
  commented: files.filter((f) => f.state === "commented").length,
  toRead: files.filter(isToRead).length,
});
const isToRead = (f: GuidedFile) => f.state === "to-read" || f.state === "changed";

// FR-225: « Validé », « · modifié par toi », « Commenté », « À relire », « Changé depuis ta lecture ».
export const railText = (f: GuidedFile): string => [t(`sessions.guided.state.${f.state}`), ...(f.isEdited ? [t("sessions.guided.edited")] : [])].join(" · ");

// FR-224: the file the review opens on, the first one to read, else the first one.
export const firstToReadOf = (files: readonly GuidedFile[]): string | null => (files.find(isToRead) ?? files[0])?.path ?? null;

// FR-225: « Valider et passer au suivant »: the next file to read after this one, back at the top past the last; null when
// none is left.
export function nextToReadOf(files: readonly GuidedFile[], path: string): string | null {
  const at = files.findIndex((f) => f.path === path);
  return [...files.slice(at + 1), ...files.slice(0, Math.max(at, 0))].find(isToRead)?.path ?? null;
}

// FR-228: the comments « Envoyer {n} retours » sends.
export const keptCommentsOf = (files: readonly GuidedFile[]) => files.filter((f) => f.comment?.state === "kept");

// A commit's LF and a disk's CRLF read alike.
const linesOf = (text: string) => (text === "" ? [] : text.split(/\r?\n/));

// The lines between the common head and tail of two texts.
function middleOf(before: string, after: string) {
  const a = linesOf(before);
  const b = linesOf(after);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  return { head, removed: a.slice(head, a.length - tail), added: b.slice(head, b.length - tail) };
}

// Past this many cells, the middle counts whole: a file of 512 KB at most stays quick.
const LCS_MAX = 4_000_000;

// The middle's edits, line by line, by their longest common lines: `keep`, `add` (a line of `after`) or `remove`; past
// LCS_MAX cells, the middle reads as removed then added whole.
type LineOp = "keep" | "add" | "remove";
function opsOf(removed: readonly string[], added: readonly string[]): LineOp[] {
  const n = removed.length;
  const m = added.length;
  if (n === 0 || m === 0 || n * m > LCS_MAX) return [...Array<LineOp>(n).fill("remove"), ...Array<LineOp>(m).fill("add")];
  // lengths[i * (m + 1) + j]: the longest common lines of removed[i..] and added[j..].
  const lengths = new Uint32Array((n + 1) * (m + 1));
  const at = (i: number, j: number) => lengths[i * (m + 1) + j] ?? 0;
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) lengths[i * (m + 1) + j] = removed[i] === added[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
  const ops: LineOp[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (removed[i] === added[j]) {
      ops.push("keep");
      i++;
      j++;
    } else if (at(i + 1, j) >= at(i, j + 1)) {
      ops.push("remove");
      i++;
    } else {
      ops.push("add");
      j++;
    }
  }
  return [...ops, ...Array<LineOp>(n - i).fill("remove"), ...Array<LineOp>(m - j).fill("add")];
}

// FR-226: « +{a} −{r} »: the lines added and removed between two versions, by their longest common lines.
export function lineChanges(before: string, after: string): { added: number; removed: number } {
  const { removed, added } = middleOf(before, after);
  const ops = opsOf(removed, added);
  return { added: ops.filter((op) => op === "add").length, removed: ops.filter((op) => op === "remove").length };
}

// FR-225: the lines the person changed, each on its own, numbered in their text; a removal marks the line where it was.
export function editedLinesOf(session: string, edited: string): number[] {
  if (session === edited) return [];
  const { head, removed, added } = middleOf(session, edited);
  const count = Math.max(1, linesOf(edited).length);
  const lines = new Set<number>();
  let line = head + 1;
  for (const op of opsOf(removed, added)) {
    if (op === "remove") lines.add(Math.min(line, count));
    else {
      if (op === "add") lines.add(line);
      line++;
    }
  }
  return [...lines].sort((x, y) => x - y);
}

// FR-225: the person's pending edits by file, kept in this browser until validated, sent or cancelled. `isKept`: the file's
// comment holds these very edits (`session` BR-98).
export const pendingKey = (sessionId: string) => `selo-ops.guidedEdits.${sessionId}`;
export interface PendingEdits {
  hash: string;
  content: string;
  isKept: boolean;
}
export type PendingMap = Readonly<Record<string, PendingEdits>>;
export function parsePending(stored: unknown): PendingMap {
  if (typeof stored !== "object" || stored === null) return {};
  return Object.fromEntries(
    Object.entries(stored as Record<string, unknown>).flatMap(([path, value]): [string, PendingEdits][] => {
      if (typeof value !== "object" || value === null) return [];
      const { hash, content, isKept } = value as Partial<Record<keyof PendingEdits, unknown>>;
      return typeof hash === "string" && typeof content === "string" ? [[path, { hash, content, isKept: isKept === true }]] : [];
    }),
  );
}
export const withPending = (map: PendingMap, path: string, edits: PendingEdits | null): PendingMap => {
  const others = Object.fromEntries(Object.entries(map).filter(([p]) => p !== path));
  return edits === null ? others : { ...others, [path]: edits };
};

// The edits as the file shown takes them: made on it, or `stale`, on a version the session has since rewritten: never
// dropped, the person takes them up again or gives them up.
export function shownEditsOf(entry: PendingEdits | undefined, shown: { hash: string; content: string | null }): { edits: string | null; isStale: boolean } {
  if (entry === undefined || entry.content === shown.content) return { edits: null, isStale: false };
  return entry.hash === shown.hash && shown.content !== null ? { edits: entry.content, isStale: false } : { edits: null, isStale: true };
}

// What the editor's content makes of the edits: undefined when it is what it shows already (edits just cleared put the file
// back in the editor, which is no edit of the person's); null when back to the file as it is, unless the comment kept still
// holds edits, to keep again without them.
export function editsAfter(content: string, edits: string | null, shown: { hash: string; content: string | null }, hasKeptEdits: boolean): PendingEdits | null | undefined {
  if (content === (edits ?? shown.content)) return undefined;
  return content === shown.content && !hasKeptEdits ? null : { hash: shown.hash, content, isKept: false };
}

// `session` BR-98: the kept comments whose edits changed in this browser since: kept again before they are sent.
export const commentsToKeepAgain = (files: readonly GuidedFile[], map: PendingMap) =>
  keptCommentsOf(files).flatMap((f) => {
    const entry = map[f.path];
    return entry === undefined || entry.isKept ? [] : [{ text: f.comment?.text ?? "", file: { path: f.path, hash: entry.hash, content: entry.content } }];
  });

// FR-228: why « Terminer la relecture » waits: a file not validated, a comment not sent or not kept (`unkeptPath`, its
// file), or edits of this browser not validated, which it would leave out; null once it can go.
export function finishBlockOf(files: readonly GuidedFile[], map: PendingMap, unkeptPath: string | null): string | null {
  if (keptCommentsOf(files).length > 0) return t("sessions.guided.finishBlock.comments");
  if (files.some((f) => f.state !== "validated")) return t("sessions.guided.finishBlock.files");
  if (unkeptPath !== null) return t("sessions.guided.unkept", { name: nameOf(unkeptPath) });
  const edited = files.find((f) => map[f.path] !== undefined);
  return edited === undefined ? null : t("sessions.guided.finishBlock.edits", { name: nameOf(edited.path) });
}

export const nameOf = (path: string) => path.split("/").pop() ?? path;

// FR-226: « Depuis ta lecture » for a file changed since the person validated or commented it, « Ce qui change » for a file
// that existed, « Fichier entier » always; the first one opens.
export type FileView = "since" | "changes" | "whole";
export function fileViewsOf(file: { base: string | null; seen: string | null }): { views: FileView[]; first: FileView } {
  const views: FileView[] = [...(file.seen !== null ? ["since" as const] : []), ...(file.base !== null ? ["changes" as const] : []), "whole"];
  return { views, first: views[0] ?? "whole" };
}

// sessions-live FR-245: why « Lancer une relecture guidée » is disabled (`session` BR-109), null when it is not.
// The API's own `GUIDED_PLUGIN_MIN`: the two change together.
const GUIDED_PLUGIN_MIN = "3.27.0";
type LaunchBlock = NonNullable<Session["guidedLaunch"]>["block"];
export function guidedBlockText(block: LaunchBlock): string | null {
  if (block === "worktree_gone" || block === "landing" || block === "testing" || block === "plugin_old") return t(`sessions.guidedLaunch.block.${block}`, { version: GUIDED_PLUGIN_MIN });
  return replyBlockText(block);
}

// sessions-live FR-246: why « Réessayer » cannot go now: its own reason, or the session no longer at rest.
export const retryBlockText = (s: Pick<Session, "guidedLaunch">) => (s.guidedLaunch === null ? t("sessions.guidedLaunch.error.notOffered") : guidedBlockText(s.guidedLaunch.block));

// sessions-live FR-246: a launched review shows its own preparation or failure until its list is there.
export type LaunchedReview = NonNullable<Session["launchedReview"]>;
export const preparationOf = (s: Pick<Session, "guidedReview" | "launchedReview">): LaunchedReview | null =>
  s.guidedReview === null && (s.launchedReview?.state === "preparing" || s.launchedReview?.state === "failed") ? s.launchedReview : null;

// `session` BR-111, BR-112: a launched review nothing was sent of yet.
type Reviewed = Pick<Session, "guidedReview" | "launchedReview" | "replyBlock">;
export const isUnsentLaunched = (s: Pick<Reviewed, "guidedReview" | "launchedReview">) => s.guidedReview?.isLaunched === true && s.launchedReview?.state === "ready";
const isMergedUnsent = (s: Pick<Reviewed, "guidedReview" | "launchedReview">) => isUnsentLaunched(s) && s.launchedReview?.isMerged === true;
const hasEdits = (s: Pick<Reviewed, "guidedReview">) => s.guidedReview?.files.some((f) => f.isEdited) === true;

// Why its comments cannot go now, then why it cannot end: a merged work's corrections go to a new session, which only the
// CLI mode off refuses; an end with no edit sends nothing.
export const sendBlockText = (s: Reviewed): string | null => (isMergedUnsent(s) && s.replyBlock !== "cli_off" ? null : replyBlockText(s.replyBlock));
export const endBlockText = (s: Reviewed): string | null => (isUnsentLaunched(s) && !hasEdits(s) ? null : sendBlockText(s));

// sessions-live FR-247: said over a launched review of a merged work.
export const mergedNoteOf = (s: Reviewed): string | null => (isMergedUnsent(s) ? t("sessions.guidedLaunch.merged") : null);

// FR-228, FR-247: the question « Finir sans moi » asks first, by what it would send.
export function aloneTextOf(s: Reviewed): { title: string; message: string } {
  if (!isUnsentLaunched(s)) return { title: t("sessions.guided.aloneTitle"), message: t("sessions.guided.aloneMessage") };
  const message = !hasEdits(s) ? "sessions.guidedLaunch.aloneNothing" : isMergedUnsent(s) ? "sessions.guidedLaunch.aloneMerged" : "sessions.guidedLaunch.aloneEdits";
  return { title: t("sessions.guidedLaunch.aloneTitle"), message: t(message) };
}

// The toasts of a review's comments sent, and of its end, told from the session as read again after it (undefined: not
// read): a launched one may have sent nothing, or started a new session.
export interface GuidedToast {
  title: string;
  hint?: string;
}
type After = Pick<Session, "launchedReview"> | undefined;
const isToNewSession = (after: After) => after?.launchedReview?.state === "sent" && after.launchedReview.followUpId !== null;
export const sentToastOf = (after: After): GuidedToast => ({ title: t("sessions.guided.toast.sent"), hint: t(isToNewSession(after) ? "sessions.guidedLaunch.toast.sentHint" : "sessions.guided.toast.sentHint") });
export function endToastOf({ isAlone, isLaunched, after }: { isAlone: boolean; isLaunched: boolean; after: After }): GuidedToast {
  if (isLaunched) {
    if (after?.launchedReview === null) return { title: t("sessions.guidedLaunch.toast.nothing") };
    if (after?.launchedReview.state !== "sent") return { title: t("sessions.guided.toast.finished") };
    if (isToNewSession(after)) return { title: t("sessions.guided.toast.finished"), hint: t("sessions.guidedLaunch.toast.finishedHint") };
  }
  return isAlone ? { title: t("sessions.guided.toast.alone") } : { title: t("sessions.guided.toast.finished"), hint: t("sessions.guided.toast.finishedHint") };
}

// FR-247: the session a merged work's review goes on in, its title once it is listed.
export function followUpOf(s: Pick<Session, "launchedReview">, sessions: readonly Pick<Session, "id" | "title">[]): { id: string; title: string } | null {
  const id = s.launchedReview?.state === "sent" ? s.launchedReview.followUpId : null;
  return id === null ? null : { id, title: sessions.find((o) => o.id === id)?.title ?? t("sessions.guidedLaunch.followUpUnlisted") };
}

// FR-245: the « Fichiers » tab and window offer it, « Réessayer » of a failed one aside.
export const isLaunchOffered = (s: Pick<Session, "guidedLaunch" | "launchedReview">) => s.guidedLaunch !== null && s.launchedReview?.state !== "failed";

// A refusal in the page's words by the problem's code, else the reply's own (`session` BR-28).
const GUIDED_REFUSALS: Record<string, MessageKey> = {
  guided_not_open: "sessions.guided.error.notOpen",
  guided_not_waiting: "sessions.guided.error.notWaiting",
  guided_file_unknown: "sessions.guided.error.unknown",
  guided_file_changed: "sessions.guided.error.changed",
  guided_file_missing: "sessions.guided.error.missing",
  guided_file_outside: "sessions.guided.error.outside",
  guided_file_read_only: "sessions.guided.error.readOnly",
  guided_file_too_large: "sessions.guided.error.tooLarge",
  guided_no_comment: "sessions.guided.error.noComment",
  guided_comments_too_large: "sessions.guided.error.commentsTooLarge",
  guided_unfinished: "sessions.guided.error.unfinished",
  guided_not_offered: "sessions.guidedLaunch.error.notOffered",
  guided_edited: "sessions.guidedLaunch.error.edited",
  guided_sent: "sessions.guidedLaunch.error.sent",
  guided_no_checkout: "sessions.guidedLaunch.error.noCheckout",
  launch_failed: "sessions.guidedLaunch.error.launchFailed",
  guided_sending: "sessions.guidedLaunch.error.sending",
  launch_timeout: "sessions.guidedLaunch.error.launchTimeout",
  git_failed: "sessions.guidedLaunch.error.gitFailed",
};
const LAUNCH_BLOCKS: readonly string[] = ["cli_off", "held", "replied", "gone", "worktree_gone", "landing", "testing", "plugin_old"] satisfies LaunchBlock[];
// `isLaunched`: a launched review's word given no answer in time may have gone, which Selo Ops then checks.
export const guidedErrorText = (code: string | null, message: string, isLaunched = false) => {
  if (code === "reply_timeout" && isLaunched) return t("sessions.guidedLaunch.error.launchTimeout");
  // The block is the problem's detail.
  if (code === "guided_launch_blocked" && LAUNCH_BLOCKS.includes(message)) return guidedBlockText(message as LaunchBlock) ?? message;
  const key = code === null ? undefined : GUIDED_REFUSALS[code];
  return key === undefined ? replyErrorText(code, message) : t(key);
};
