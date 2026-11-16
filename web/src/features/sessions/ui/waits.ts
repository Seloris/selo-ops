import { t } from "../../../shared/lib/i18n/index.ts";
import type { SessionWait } from "../data/sessionView.ts";

type Question = NonNullable<SessionWait["questions"]>[number];

// sessions-live FR-74: the time left until the wait's deadline by the browser's clock, null once read-only (the hook did
// not wait, or its deadline passed: the countdown at zero turns it so at once; the API's clock decides an answer).
export function timeLeft(wait: SessionWait, now: number): number | null {
  if (!wait.isWaiting || wait.waitUntil === null) return null;
  const left = Date.parse(wait.waitUntil) - now;
  return left > 0 ? left : null;
}

// « Encore 8 min 12 », « Encore 42 s » under a minute.
export function countdownText(ms: number): string {
  const seconds = Math.ceil(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  if (minutes === 0) return t("sessions.wait.leftSeconds", { seconds });
  return t("sessions.wait.left", { minutes, seconds: String(seconds % 60).padStart(2, "0") });
}

// sessions-live FR-74: why a wait takes no answer here, null while it does.
export function readOnlyReason(wait: SessionWait, now: number): string | null {
  if (timeLeft(wait, now) !== null) return null;
  return wait.waitUntil === null ? t("sessions.wait.phoneOff") : t("sessions.wait.deadline");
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
