import type { components } from "../../../api/schema.d.ts";
import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { localDay } from "../../projects/ui/changelog.ts";

export type QaRun = components["schemas"]["QaRun"];
export type QaRunDetail = components["schemas"]["QaRunDetail"];
export type QaCheck = NonNullable<QaRunDetail["report"]>["checks"][number];
export type QaVerdict = QaCheck["verdict"];

// `qa` BR-02, BR-05: the mode and the state in the page's words.
export const qaModeLabel = (mode: QaRun["mode"]) => t(mode === "free" ? "workbench.qa.mode.free" : "workbench.qa.mode.targeted");
export const qaStateLabel = (state: QaRun["state"]) => t(`workbench.qa.state.${state}` as MessageKey);
export const verdictLabel = (verdict: QaVerdict) => t(`workbench.qa.verdict.${verdict}` as MessageKey);
export const severityLabel = (severity: NonNullable<QaCheck["severity"]>) => t(`workbench.qa.severity.${severity}` as MessageKey);

// Each verdict in its own token (web CLAUDE.md, Design).
export const verdictColor = (verdict: QaVerdict) => `var(--qa-${verdict})`;

// `workbench` FR-29: « {n} OK · {n} KO · {n} bloqué(s) », once reported.
export const countsText = (counts: NonNullable<QaRun["counts"]>) =>
  t("workbench.qa.counts", { passed: counts.passed, failed: counts.failed, blocked: counts.blocked });

const REQUEST_CUT = 80;

// `workbench` FR-29: a targeted recette's text cut, a free one named as such.
export const qaRunTitle = (run: Pick<QaRun, "request">) =>
  run.request === null ? t("workbench.qa.free") : run.request.length > REQUEST_CUT ? `${run.request.slice(0, REQUEST_CUT - 1)}…` : run.request;

const RANK: Record<NonNullable<QaCheck["severity"]>, number> = { blocker: 0, major: 1, minor: 2 };

// `workbench` FR-31: the checks with their index in the report (their id for the hand-off), « KO » first by severity, the
// others after in the report's order.
export function sortedChecks(checks: readonly QaCheck[]): { check: QaCheck; index: number }[] {
  const rank = (c: QaCheck) => (c.verdict === "failed" ? RANK[c.severity ?? "minor"] : 3);
  return checks.map((check, index) => ({ check, index })).sort((a, b) => rank(a.check) - rank(b.check) || a.index - b.index);
}

// `workbench` FR-32: « Confier la correction » on a « KO » only; handed once, else blocked while the project has no dev agent
// (undefined while the sessions are not read yet, which blocks nothing).
export type QaHandOff = { kind: "hidden" } | { kind: "handed"; date: string } | { kind: "noAgent" } | { kind: "ready" };

export function qaHandOff(check: Pick<QaCheck, "verdict" | "handedAt">, devAgentId: string | null | undefined): QaHandOff {
  if (check.verdict !== "failed") return { kind: "hidden" };
  if (check.handedAt !== null) return { kind: "handed", date: localDay(Date.parse(check.handedAt)) };
  return devAgentId === null ? { kind: "noAgent" } : { kind: "ready" };
}

// `workbench` FR-30, `sessions-live` FR-60: why « Recette libre (30 min) » cannot start.
export const freeQaBlock = (block: "cliOff" | "apiDown" | null) => (block === null ? null : t(block === "cliOff" ? "sessions.new.cliOff" : "sessions.new.apiDown"));

// `workbench` FR-32: a « KO » check as a Bug ticket's fiche, its title cut to one line.
export const bugDraftOf = (check: QaCheck) => ({
  type: "bug" as const,
  title: check.title.replace(/\s+/g, " ").trim().slice(0, 200),
  fields: {
    steps: check.steps.map((step, i) => `${String(i + 1)}. ${step}`).join("\n").slice(0, 4000),
    expected: check.expected.slice(0, 2000),
    observed: check.observed.slice(0, 2000),
    evidence: check.evidence.slice(0, 8000),
  },
});
