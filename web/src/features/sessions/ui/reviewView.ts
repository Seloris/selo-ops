import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { isOpen, isReviewWaiting, sortSessions, type Session } from "../data/sessionView.ts";

// sessions-live FR-188 to FR-192, `session` BR-83: what a session's review shows. Pure: no React.

type Review = NonNullable<Session["review"]>;
export type ReviewTab = "changes" | "code";

// FR-190: the session names its blueprint by its path (`.planning/blueprints/{name}.md`), the project by its name and file.
const stemOf = (path: string) => (path.split("/").pop() ?? path).replace(/\.md$/, "");
export const isBlueprintOf = (b: { name: string; file: string }, path: string) => b.name === stemOf(path) || stemOf(b.file) === stemOf(path);

// FR-188: « Ce qui change » always, « Le code » when the kind holds `code`; FR-190: a plan has its own view, no tab.
export const reviewTabsOf = (kind: Review["kind"]): ReviewTab[] | null => (kind === "plan" ? null : kind.includes("code") ? ["changes", "code"] : ["changes"]);

// FR-188: « {i} sur {n} » among the open sessions in review, in the list's order, « Suivante » to the one after it, the
// first after the last; null when it is the only one.
export function reviewPositionOf(sessions: readonly Session[], id: string): { index: number; count: number; nextId: string } | null {
  const inReview = sortSessions(sessions.filter((s) => isOpen(s) && isReviewWaiting(s)));
  const at = inReview.findIndex((s) => s.id === id);
  if (at < 0 || inReview.length < 2) return null;
  return { index: at + 1, count: inReview.length, nextId: (inReview[(at + 1) % inReview.length] as Session).id };
}

// FR-192: a parent's sub-sessions whose review waits.
export const childReviewCount = (children: readonly Session[]) => children.filter((c) => isOpen(c) && isReviewWaiting(c)).length;

// FR-191: « Pourquoi pas de review : {raison} », a « Terminé » whose footer said none, and why; null otherwise.
export const noReviewReasonOf = (s: Pick<Session, "state" | "review">): string | null => (s.state === "job-done" && s.review?.kind === "none" ? s.review.reason : null);

// FR-189: « +{a} −{b} depuis ta review ».
export const lineTotals = (files: readonly { added: number | null; removed: number | null }[]) =>
  files.reduce<{ added: number; removed: number }>((sum, f) => ({ added: sum.added + (f.added ?? 0), removed: sum.removed + (f.removed ?? 0) }), { added: 0, removed: 0 });

// `session` BR-84: a validation or corrections refused, in the page's words by the problem's code, else the API's.
const REVIEW_REFUSALS: Record<string, MessageKey> = {
  run_changed: "sessions.review.error.runChanged",
  review_not_pending: "sessions.review.error.notPending",
  corrections_empty: "sessions.review.error.empty",
  entry_changed: "sessions.review.error.entryChanged",
};
export const reviewErrorText = (code: string | null, message: string) => {
  const key = code === null ? undefined : REVIEW_REFUSALS[code];
  return key === undefined ? message : t(key);
};
