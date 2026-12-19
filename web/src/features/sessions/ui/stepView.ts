import { t, tn, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import type { Session } from "../data/sessionView.ts";
import { replyErrorText } from "./reply.ts";

// sessions-live FR-224 to FR-229, `session` BR-96 to BR-99: what a step-by-step session's view shows. Pure: no React.

export type StepPlan = NonNullable<Session["stepByStep"]>;
export type StepPlanFile = StepPlan["files"][number];

// FR-224: « Tests » first, then each component in the order its first file comes in the plan.
export function planGroupsOf(files: readonly StepPlanFile[]): { label: string; files: StepPlanFile[] }[] {
  const groups = new Map<string, StepPlanFile[]>();
  const tests = files.filter((f) => f.isTest);
  if (tests.length > 0) groups.set(t("sessions.stepView.tests"), tests);
  for (const f of files.filter((f) => !f.isTest)) {
    const label = f.component ?? t("sessions.stepView.others");
    groups.set(label, [...(groups.get(label) ?? []), f]);
  }
  return [...groups].map(([label, group]) => ({ label, files: group }));
}

// FR-225: « {v} validés · {w} à valider · {a} à venir ».
export const progressOf = (files: readonly StepPlanFile[]) => ({
  validated: files.filter((f) => f.state === "validated").length,
  current: files.filter((f) => f.state === "current").length,
  upcoming: files.filter((f) => f.state === "upcoming").length,
});

// FR-225: a file's state on the rail: « Validé », « · {n} retour(s) », « · modifié par toi », « À valider », « À venir ».
export function railText(f: StepPlanFile): string {
  if (f.state === "current") return t("sessions.stepView.rail.current");
  if (f.state === "upcoming") return t("sessions.stepView.rail.upcoming");
  return [t("sessions.stepView.rail.validated"), ...(f.feedbacks > 0 ? [tn("sessions.stepView.rail.feedbacks", f.feedbacks)] : []), ...(f.isEdited ? [t("sessions.stepView.rail.edited")] : [])].join(" · ");
}

// FR-224: the step beside « Construction »: « plan », « fichier {n} sur {N} » (a plan change asked before its file too),
// « vérification ».
export function phaseText(step: Pick<StepPlan, "step" | "current" | "files">): string {
  if (step.step === "done") return t("sessions.stepView.phase.done");
  if (step.step !== "plan" && step.current !== null) return t("sessions.stepView.phase.file", { n: step.current, total: step.files.length });
  return t("sessions.stepView.phase.plan");
}

// FR-228: « {N} fichiers validés · {m} modifiés par toi · {k} retours · {j} ajoutés en route ».
export const endSummaryOf = (files: readonly StepPlanFile[]) => ({
  count: files.length,
  edited: files.filter((f) => f.isEdited).length,
  feedbacks: files.reduce((sum, f) => sum + f.feedbacks, 0),
  added: files.filter((f) => f.isAdded).length,
});

const linesOf = (text: string) => (text === "" ? [] : text.split("\n"));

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

// FR-225: the person's pending edits, kept in this browser until validated or cancelled; those made on another file, or on
// a version the session has since rewritten, no longer apply.
export const pendingKey = (sessionId: string) => `selo-ops.stepEdits.${sessionId}`;
export interface PendingEdits {
  path: string;
  hash: string;
  content: string;
}
export function pendingEditsOf(stored: unknown, shown: { path: string; hash: string }): string | null {
  if (typeof stored !== "object" || stored === null) return null;
  const { path, hash, content } = stored as Partial<Record<keyof PendingEdits, unknown>>;
  return path === shown.path && hash === shown.hash && typeof content === "string" ? content : null;
}

// FR-226: « Depuis ta lecture » once a version was shown before, « Ce qui change » for a file that existed, « Fichier
// entier » always; the first one opens.
export type FileView = "since" | "changes" | "whole";
export function fileViewsOf(file: { base: string | null; seen: { version: number; content: string } | null }): { views: FileView[]; first: FileView } {
  const views: FileView[] = [...(file.seen !== null ? ["since" as const] : []), ...(file.base !== null ? ["changes" as const] : []), "whole"];
  return { views, first: views[0] ?? "whole" };
}

// A step refused, in the page's words by the problem's code, else the reply's own (`session` BR-28).
const STEP_REFUSALS: Record<string, MessageKey> = {
  step_not_waiting: "sessions.stepView.error.notWaiting",
  step_file_not_current: "sessions.stepView.error.notCurrent",
  step_file_changed: "sessions.stepView.error.changed",
  step_file_missing: "sessions.stepView.error.missing",
  step_file_outside: "sessions.stepView.error.outside",
  step_file_too_large: "sessions.stepView.error.tooLarge",
  step_edits_too_large: "sessions.stepView.error.editsTooLarge",
};
export const stepErrorText = (code: string | null, message: string) => {
  const key = code === null ? undefined : STEP_REFUSALS[code];
  return key === undefined ? replyErrorText(code, message) : t(key);
};
