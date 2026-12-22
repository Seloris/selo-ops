import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { replyErrorText } from "./reply.ts";
import { isOpen, isReviewWaiting, shownReviewOf, sortSessions, type Session } from "../data/sessionView.ts";

// sessions-live FR-216 to FR-220, `session` BR-93: what a session's review shows. Pure: no React.

type Review = NonNullable<Session["review"]>;
export type ReviewTab = "changes" | "code";

// FR-218: the session names its blueprint by its path (`.planning/blueprints/{name}.md`), the project by its name and file.
const stemOf = (path: string) => (path.split("/").pop() ?? path).replace(/\.md$/, "");
export const isBlueprintOf = (b: { name: string; file: string }, path: string) => b.name === stemOf(path) || stemOf(b.file) === stemOf(path);

// FR-216: « Ce qui change » always, « Le code » when the kind holds `code`; FR-218: a plan has its own view, no tab.
// FR-221: a project whose « Relecture du code » is « Non » (« Fonctionnel », `settings` BR-34) never shows « Le code ».
export const reviewTabsOf = (kind: Review["kind"], isCodeHidden = false): ReviewTab[] | null =>
  kind === "plan" ? null : kind.includes("code") && !isCodeHidden ? ["changes", "code"] : ["changes"];

// FR-221: under « Fonctionnel », a review holding `code` says what it touches in a red alert, in place of the code.
export const isCodeAlertOf = (kind: Review["kind"], isCodeHidden: boolean) => isCodeHidden && kind.includes("code");

// FR-221: the alert already says what it is: a reason opening on the kind's own label (« Code à relire : … ») loses it;
// nothing left, none.
export function codeAlertReasonOf(reason: string | null): string | null {
  if (reason === null) return null;
  const label = t("sessions.review.kind.code").toLowerCase();
  const text = reason.trim();
  const rest = text.toLowerCase().startsWith(label) ? text.slice(label.length).replace(/^\s*[:—–-]\s*/, "").trim() : text;
  return rest === "" ? null : rest;
}

// `project` BR-63: what « Valider et merger » asks first, the branch merging untested with a migration; null otherwise.
export function untestedMergeOf(s: Pick<Session, "landingEntry">): { worktree: string; migrations: string[] } | null {
  const entry = s.landingEntry;
  if (entry?.status !== "ready" || entry.isAwaitingTest || entry.untestedMigrations.length === 0) return null;
  return { worktree: entry.worktree, migrations: entry.untestedMigrations };
}

// FR-216: « {i} sur {n} » among the open sessions whose review shows (a review waiting, or an entry held once its turn is
// over, `project` BR-20), in the list's order, « Suivante » to the one after it, the first after the last; null when it is
// the only one.
export function reviewPositionOf(sessions: readonly Session[], id: string): { index: number; count: number; nextId: string } | null {
  const inReview = sortSessions(sessions.filter((s) => isOpen(s) && shownReviewOf(s) !== null));
  const at = inReview.findIndex((s) => s.id === id);
  if (at < 0 || inReview.length < 2) return null;
  return { index: at + 1, count: inReview.length, nextId: (inReview[(at + 1) % inReview.length] as Session).id };
}

// FR-216, `session` BR-94: what « Valider » leaves unsent, named in its confirmation: each point checked, each line comment
// by its file and line.
export const unsentAsksOf = (points: readonly { text: string }[], comments: readonly { file: string; line: number; text: string }[]): string[] => [
  ...points.map((p) => p.text),
  ...comments.map((c) => `${c.file}:${String(c.line)} — ${c.text}`),
];

// FR-220: a parent's sub-sessions whose review waits.
export const childReviewCount = (children: readonly Session[]) => children.filter((c) => isOpen(c) && isReviewWaiting(c)).length;

// FR-219: « Pourquoi pas de review : {raison} », a « Terminé » whose footer said none, and why; null otherwise.
export const noReviewReasonOf = (s: Pick<Session, "state" | "review">): string | null => (s.state === "job-done" && s.review?.kind === "none" ? s.review.reason : null);

// FR-217: « +{a} −{b} depuis ta review ».
export const lineTotals = (files: readonly { added: number | null; removed: number | null }[]) =>
  files.reduce<{ added: number; removed: number }>((sum, f) => ({ added: sum.added + (f.added ?? 0), removed: sum.removed + (f.removed ?? 0) }), { added: 0, removed: 0 });

// `session` BR-94, `project` BR-56: what a validation started: the landing, now or once the test under way ends, a plan's
// build, or nothing, the branch waiting for its test in « File de test ».
export const validatedHint = (landing: "started" | "queued" | "none", kind: Review["kind"], isAwaitingTest: boolean): string =>
  t(landing === "started" ? "sessions.review.landingStarted" : landing === "queued" ? "sessions.review.landingQueued" : kind === "plan" ? "sessions.review.buildStarted" : isAwaitingTest ? "sessions.review.validatedForTest" : "sessions.review.validatedHint");

// `session` BR-94: a validation or corrections refused, in the page's words by the problem's code, else the API's.
const REVIEW_REFUSALS: Record<string, MessageKey> = {
  run_changed: "sessions.review.error.runChanged",
  review_not_pending: "sessions.review.error.notPending",
  corrections_empty: "sessions.review.error.empty",
  entry_changed: "sessions.review.error.entryChanged",
  cli_launch_off: "sessions.review.error.cliOff",
  landing_guided_review: "sessions.review.error.guidedReview",
};
// The reply's own refusals (the corrections go as a reply, `session` BR-28) in its words, never the API's English.
export const reviewErrorText = (code: string | null, message: string) => {
  const key = code === null ? undefined : REVIEW_REFUSALS[code];
  return key === undefined ? replyErrorText(code, message) : t(key);
};
