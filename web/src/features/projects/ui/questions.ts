import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { exactTokens, formatTokens, TOKEN_KINDS, totalTokens } from "../../sessions/ui/usage.ts";
import type { Proposal, ProposalKind, Question } from "../data/useQuestions.ts";

// `question` BR-03.
export const QUESTION_TEXT_MAX = 2000;

// projects FR-22: what « Envoyer » checks, on the trimmed text the API keeps.
export function textCheck(text: string): { count: number; isSendable: boolean; isTooLong: boolean } {
  const count = text.trim().length;
  return { count, isSendable: count > 0 && count <= QUESTION_TEXT_MAX, isTooLong: count > QUESTION_TEXT_MAX };
}

const PRESET_KEYS: Record<NonNullable<Question["preset"]>, MessageKey> = {
  explain: "projects.questions.preset.explain",
};

// projects FR-21: its preset's name, else its text.
export const questionTitle = (q: Question) => (q.preset === null ? (q.text ?? "") : t(PRESET_KEYS[q.preset]));

export const presetLabel = (preset: NonNullable<Question["preset"]>) => t(PRESET_KEYS[preset]);

const ERROR_KEYS: Record<NonNullable<Question["error"]>, MessageKey> = {
  interrupted: "projects.questions.error.interrupted",
  timeout: "projects.questions.error.timeout",
  "missing-binary": "projects.questions.error.missingBinary",
  "run-failed": "projects.questions.error.runFailed",
  "agent-stopped": "projects.questions.error.agentStopped",
  "agent-failed": "projects.questions.error.agentFailed",
  "folder-not-trusted": "projects.questions.error.folderNotTrusted",
  malformed: "projects.questions.error.malformed",
};

// `question` BR-04: « En file », « En cours » with the time elapsed, « Répondu », « Échec ».
export function stateText(q: Question, now: number, age: (ms: number) => string): string {
  if (q.state === "running") return t("projects.questions.state.running", { elapsed: age(now - Date.parse(q.startedAt ?? q.askedAt)) });
  if (q.state === "queued") return t("projects.questions.state.queued");
  return t(q.state === "answered" ? "projects.questions.state.answered" : "projects.questions.state.failed");
}

const KIND_LABELS: Record<ProposalKind, MessageKey> = {
  development: "projects.proposals.kind.development",
  idea: "projects.proposals.kind.idea",
  bug: "projects.proposals.kind.bug",
};

export const proposalKindLabel = (kind: ProposalKind) => t(KIND_LABELS[kind]);

// sessions-live FR-131: each kind's « Oui », `project` the project's name.
export function acceptLabel(kind: ProposalKind, project: string): string {
  if (kind === "development") return t("projects.proposals.acceptDev", { project });
  return t(kind === "idea" ? "projects.proposals.acceptIdea" : "projects.proposals.acceptBug");
}

// sessions-live FR-131: a settled proposal's one line.
export function settledText(p: Proposal, project: string, now: number, age: (ms: number) => string): string {
  if (p.status === "refused") return t("projects.proposals.refused");
  if (p.kind === "idea") return t("projects.proposals.settledIdea");
  if (p.kind === "bug") return t("projects.proposals.settledBug", { id: p.bugId ?? "" });
  return t("projects.proposals.settledDev", { project, age: age(now - Date.parse(p.settledAt ?? new Date(now).toISOString())) });
}

// sessions-live FR-131: the proposal being settled, `{question id}:{index}`.
export const settlingKey = (questionId: string, index: number) => `${questionId}:${index}`;

// sessions-live FR-131: why a « Oui » was refused (`researcher` BR-04); `code` null when Selo Ops did not answer.
export function settleErrorText(code: string | null, project: string): string {
  if (code === "folder_not_trusted") return t("trust.refused");
  if (code === "no_dev_agent") return t("projects.proposals.error.noDevAgent", { project });
  if (code === "proposal_settled") return t("projects.proposals.error.settled");
  if (code === "bug_elsewhere") return t("projects.proposals.error.bugElsewhere");
  if (code === "research_developed") return t("projects.proposals.error.developed", { project });
  return t("projects.questions.sendErrorUnknown");
}

// The reason of a failed question, with Claude Code's own words when it gave some.
export function failureText(q: Question): string {
  const reason = t(ERROR_KEYS[q.error ?? "run-failed"]);
  return q.errorDetail ? t("projects.questions.error.withDetail", { reason, detail: q.errorDetail }) : reason;
}

// projects FR-22: why a question was not sent; `status` null when Selo Ops did not answer; `session` BR-68: the quota's hold.
export function askErrorText(status: number | null, code: string | null = null): string {
  if (code === "quota_near") return t("projects.questions.refused.quotaNear");
  if (status === 409) return t("projects.questions.refused.cliOff");
  if (status === 404) return t("projects.questions.refused.gone");
  if (status === 400) return t("projects.questions.refused.invalid");
  return t("projects.questions.sendErrorUnknown");
}

const KIND_KEYS: Record<(typeof TOKEN_KINDS)[number], MessageKey> = {
  input: "sessions.usage.kind.input",
  cacheRead: "sessions.usage.kind.cacheRead",
  cacheWrite: "sessions.usage.kind.cacheWrite",
  output: "sessions.usage.kind.output",
};

// projects FR-21: an answer's total tokens, abbreviated as sessions-live FR-35, and each kind's exact count for its
// tooltip; null when the answer kept none (`question` BR-04).
export function tokensText(q: Question): { label: string; hint: string } | null {
  if (q.tokens === null) return null;
  const tokens = q.tokens;
  const total = totalTokens(tokens);
  const kinds = TOKEN_KINDS.map((kind) => `${t(KIND_KEYS[kind])} ${exactTokens(tokens[kind])}`).join(" · ");
  return {
    label: t("projects.questions.tokens", { count: formatTokens(total) }),
    hint: t("projects.questions.tokensHint", { total: exactTokens(total), kinds }),
  };
}

// An answer's model and duration.
export function answerMeta(q: Question, age: (ms: number) => string): string {
  return [q.model, q.durationMs === null ? null : age(q.durationMs)].filter((x): x is string => x !== null).join(" · ");
}
