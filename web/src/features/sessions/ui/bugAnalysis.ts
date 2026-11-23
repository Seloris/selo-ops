import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { isLaunch, type Agent, type Session } from "../data/sessionView.ts";
import { agentName } from "./agentsStrip.ts";
import { titleText } from "./sessionText.ts";

// sessions-live FR-99: what the person's text holds at most.
export const BUG_ANALYSIS_MAX = 2000;

// sessions-live FR-99: on every session of the export but the bug monitor; neither a launch not seen yet (FR-80) nor a
// session outside selo has it.
export const hasBugAnalysis = (s: Pick<Session, "isBugMonitor" | "isOutsideSelo" | "flow">) => !s.isBugMonitor && !s.isOutsideSelo && !isLaunch(s);

// sessions-live FR-99: « Bug » waits on Selo Ops' own project's dev agent (`dev-agent` BR-10), « Autre » does not: its row
// while no session is recorded; Selo Ops' project or its row unknown blocks nothing, the API's refusal says why.
export const missingDevAgentOf = (seloOpsId: string | null, agents: readonly Agent[]) =>
  agents.find((a) => a.kind === "devAgent" && a.targetId === seloOpsId && a.sessionId === null) ?? null;
export const noDevAgentText = (projectName: string) => t("sessions.bugAnalysis.noDevAgent", { agent: agentName(projectName, "devAgent") });

// sessions-live FR-99, `session` BR-24: « Autre »'s first prompt, the origin session named first so that a text
// starting with a dash never reads as an option of Claude Code.
export const feedbackCommand = (s: Session, text: string) => `${t("sessions.bugAnalysis.reference", { id: s.id, title: titleText(s) })}\n\n${text}`;

// The codes a « Bug » send answers with.
const ERRORS: Record<string, MessageKey> = {
  validation_failed: "sessions.bugAnalysis.error.invalid",
  not_found: "sessions.bugAnalysis.error.notFound",
  is_bug_monitor: "sessions.bugAnalysis.error.isMonitor",
  checkout_not_found: "sessions.bugAnalysis.error.noCheckout",
};

// sessions-live FR-99: why a send was refused or failed, in the page's words (`noDevAgent`: the disabled reason's own);
// any other failure with its own.
export function bugAnalysisErrorText(code: string | null, detail: string, noDevAgent: string): string {
  if (code === "no_dev_agent") return noDevAgent;
  const key = ERRORS[code ?? ""];
  return key === undefined ? detail || t("sessions.toast.failedUnknown") : t(key);
}
