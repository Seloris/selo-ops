import type { components } from "../../../api/schema.d.ts";
import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { localDay } from "../../projects/ui/changelog.ts";
import type { TicketFields } from "./board.ts";

type Ticket = components["schemas"]["Ticket"];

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

// `ticket` BR-20: the source a ticket created from a recette's check records, its index in the report standing for its id.
export const checkSourceOf = (runId: string, index: number) => ({ kind: "recette" as const, key: `${runId}:${String(index)}` });

type GenType = "bug" | "dev";
// `workbench` FR-61: one line of « Générer les tickets »; `taken`, the check already a ticket, or its fix already handed.
export interface GenLine {
  key: string;
  verdict: QaVerdict;
  type: GenType;
  title: string;
  fields: Record<GenType, TicketFields>;
  isChecked: boolean;
  taken: { kind: "ticket"; id: number } | { kind: "handed"; date: string } | null;
}

// A dev's description: the check's texts under their labels, then the recette's session.
const devTextOf = (check: QaCheck, sessionId: string) =>
  [
    [t("workbench.qa.steps"), check.steps.map((step, i) => `${String(i + 1)}. ${step}`).join("\n")],
    [t("workbench.qa.expected"), check.expected],
    [t("workbench.qa.observed"), check.observed],
    [t("workbench.qa.evidence"), check.evidence],
  ]
    .flatMap(([label, text]) => (text?.trim() ? [`${label ?? ""} :\n${text.trim()}`] : []))
    .concat(t("workbench.qa.gen.session", { id: sessionId }))
    .join("\n\n")
    .slice(0, 4000);

// `workbench` FR-61: the report alone, no AI: each « KO » a Bug checked, each « Bloqué » a Bug unchecked, « OK » nothing
// (the report holds no improvement, so no Dev but by switching a line); a check a ticket records, or handed, is taken.
export function generationOf(run: Pick<QaRunDetail, "id" | "sessionId" | "report">, tickets: readonly Pick<Ticket, "id" | "source">[]): GenLine[] {
  const byKey = new Map(tickets.flatMap((tk) => (tk.source?.kind === "recette" ? [[tk.source.key, tk.id] as const] : [])));
  return sortedChecks(run.report?.checks ?? []).flatMap(({ check, index }) => {
    if (check.verdict === "passed") return [];
    const { key } = checkSourceOf(run.id, index);
    const ticketId = byKey.get(key);
    const taken = ticketId !== undefined ? { kind: "ticket" as const, id: ticketId } : check.handedAt !== null ? { kind: "handed" as const, date: localDay(Date.parse(check.handedAt)) } : null;
    const draft = bugDraftOf(check);
    return [{ key, verdict: check.verdict, type: "bug" as const, title: draft.title, fields: { bug: draft.fields, dev: { description: devTextOf(check, run.sessionId) } }, isChecked: taken === null && check.verdict === "failed", taken }];
  });
}

const isPicked = (line: GenLine) => line.isChecked && line.taken === null;
export const pickedCount = (lines: readonly GenLine[]) => lines.filter(isPicked).length;
// « Créer » waits for a title on every line picked, so that one bad title never refuses the whole batch.
export const isGenerationValid = (lines: readonly GenLine[]) => pickedCount(lines) > 0 && lines.filter(isPicked).every((l) => l.title.trim() !== "" && l.title.trim().length <= 200);

// `ticket` BR-20: the lines picked as tickets, each with its type's fiche, its check and the recette's session.
export const batchOf = (lines: readonly GenLine[], sessionId: string) =>
  lines.filter(isPicked).map((l) => ({ type: l.type, title: l.title.trim(), fields: l.fields[l.type], source: { kind: "recette" as const, key: l.key }, reportedSessionId: sessionId }));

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
