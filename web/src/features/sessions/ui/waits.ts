import { t } from "../../../shared/lib/i18n/index.ts";
import type { SessionWait } from "../data/sessionView.ts";
import type { WaitAnswerBody } from "../data/useAnswerWaitMutation.ts";

type Question = NonNullable<SessionWait["questions"]>[number];

// sessions-live FR-74: whether the wait takes an answer here, by the browser's clock: false once read-only (the hook did
// not wait, or it stopped holding the wait at its `waitUntil`; the API's clock decides an answer). No countdown shows.
export function isOpenWait(wait: SessionWait, now: number): boolean {
  return wait.isWaiting && wait.waitUntil !== null && Date.parse(wait.waitUntil) > now;
}

// sessions-live FR-74: why a wait takes no answer here, null while it does.
export function readOnlyReason(wait: SessionWait, now: number): string | null {
  if (isOpenWait(wait, now)) return null;
  return wait.waitUntil === null ? t("sessions.wait.phoneOff") : t("sessions.wait.deadline");
}

// sessions-live FR-75: the waits as the detail shows them, oldest first: the question waits « en attente » of one asker
// (the main run, or one subagent) form one group, placed at the first one, their questions in order; any other is its own.
export function waitGroupsOf(waits: readonly SessionWait[], now: number): SessionWait[][] {
  const groups: SessionWait[][] = [];
  const open = new Map<string, SessionWait[]>();
  for (const wait of waits) {
    const key = wait.agentId ?? "";
    const group = wait.kind === "question" && isOpenWait(wait, now) ? open.get(key) : undefined;
    if (group) group.push(wait);
    else {
      groups.push([wait]);
      if (wait.kind === "question" && isOpenWait(wait, now)) open.set(key, groups[groups.length - 1]!);
    }
  }
  return groups;
}

// One wait holding a group's questions, the first wait's then the next's: the form answers the group as one set.
// shortcut: two waits asking the same question text share one answer, the form keying by text; upgrade if that happens.
export const mergedWaitOf = (group: readonly SessionWait[]): SessionWait =>
  group.length === 1 ? group[0]! : { ...group[0]!, questions: group.flatMap((w) => w.questions ?? []) };

// Each wait of a group takes the answers to its own questions, to its own answer file; a release goes to each.
export function answersByWaitOf(group: readonly SessionWait[], body: WaitAnswerBody): { stamp: string; body: WaitAnswerBody }[] {
  if (!("answers" in body)) return group.map((w) => ({ stamp: w.stamp, body }));
  return group.map((w) => ({ stamp: w.stamp, body: { answers: Object.fromEntries((w.questions ?? []).filter((q) => q.question in body.answers).map((q) => [q.question, body.answers[q.question]!])) } }));
}

// Each question's options picked and its text typed, by its text.
export type AnswerDraft = Readonly<Record<string, { picked: readonly string[]; text: string }>>;

// sessions-live FR-75: a single question with one choice sends the option tapped.
export const isOneTap = (questions: readonly Question[]) => questions.length === 1 && questions[0]?.multiSelect === false;

const textOf = (draft: AnswerDraft, q: Question) => (draft[q.question]?.text ?? "").trim();

// A question with an option picked or a text typed: its slide's tab is ticked.
export const isAnswered = (q: Question, draft: AnswerDraft) => textOf(draft, q) !== "" || (draft[q.question]?.picked.length ?? 0) > 0;

// « Envoyer » once every question has an option or a text.
export const isAnswerComplete = (questions: readonly Question[], draft: AnswerDraft) => questions.every((q) => isAnswered(q, draft));

// sessions-live FR-75: « Autre réponse » confirmed with Entrée acts as an option tapped: the set sends once complete, else
// shows its next question left unanswered (after this one, then from the first); a blank text does nothing.
export function otherConfirmOf(questions: readonly Question[], draft: AnswerDraft, index: number): number | "send" | null {
  const current = questions[index];
  if (current === undefined || textOf(draft, current) === "") return null;
  if (isAnswerComplete(questions, draft)) return "send";
  const keys = [...questions.keys()];
  return [...keys.slice(index + 1), ...keys.slice(0, index)].find((i) => !isAnswered(questions[i]!, draft)) ?? null;
}

// sessions-live FR-75: options with no description sit side by side, as plain buttons.
export const isLabelsOnly = (q: Question) => q.options.every((o) => !o.description);

// The text typed wins over the options picked; a single-select question sends one option, a multi-select its labels.
export function answersOf(questions: readonly Question[], draft: AnswerDraft): Record<string, string | string[]> {
  return Object.fromEntries(
    questions.map((q) => {
      const text = textOf(draft, q);
      const picked = draft[q.question]?.picked ?? [];
      return [q.question, text !== "" ? text : q.multiSelect ? [...picked] : (picked[0] ?? "")];
    }),
  );
}

// sessions-live FR-177: the waits « Répondre » answers, those of the set not sent yet, while the session's only wait is one
// open question set; null otherwise (a permission, a read-only wait, several waits), « Répondre » then keeping its reason.
export function answerSetOf(waits: readonly SessionWait[], now: number, isSent: (stamp: string) => boolean): SessionWait[] | null {
  const groups = waitGroupsOf(waits, now);
  const group = groups.length === 1 ? groups[0]! : [];
  const unsent = group.filter((w) => !isSent(w.stamp));
  const isSet = group[0]?.kind === "question" && isOpenWait(group[0], now) && unsent.some((w) => (w.questions ?? []).length > 0);
  return isSet ? unsent : null;
}

// sessions-live FR-177: « Répondre »'s text is the free answer of each question the carousel left unanswered, its picks kept.
export const composerAnswersOf = (questions: readonly Question[], draft: AnswerDraft, text: string) =>
  answersOf(questions, Object.fromEntries(questions.map((q) => [q.question, isAnswered(q, draft) ? draft[q.question]! : { picked: [], text }])));

// A deny's message, trimmed, only when there is one: the hook then sends its own.
export const permissionAnswerOf = (behavior: "allow" | "deny", message: string) => {
  const text = message.trim();
  return behavior === "deny" && text !== "" ? { behavior, message: text } : { behavior };
};

// sessions-live FR-75: a wait released to Claude Code's dialog (`session` BR-33), else answered.
export type WaitOutcome = "sent" | "released" | "resolved";
export const sentOutcomeOf = (body: object): WaitOutcome => ("release" in body ? "released" : "sent");

// sessions-live FR-75: a wait answered, gone or past its deadline meanwhile.
export const isResolvedCode = (code: string | null) => code === "wait_resolved";
