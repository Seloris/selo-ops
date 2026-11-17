import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import type { SeloSettings } from "../../settings/ui/settingsForm.ts";
import { isLaunch, type Session } from "../data/sessionView.ts";
import { launchErrorKey } from "./newSession.ts";
import { titleText } from "./sessionText.ts";

// sessions-live FR-99, `bug-monitor` BR-08: what the person's text holds at most.
export const BUG_ANALYSIS_MAX = 2000;

// sessions-live FR-99: on every session of the export but the bug monitor; neither a launch not seen yet (FR-80) nor a
// session outside selo has it.
export const hasBugAnalysis = (s: Pick<Session, "isBugMonitor" | "isOutsideSelo" | "flow">) => !s.isBugMonitor && !s.isOutsideSelo && !isLaunch(s);

// sessions-live FR-99: « Bug » waits on « Moniteur de bugs » (`settings` BR-05); « Autre » does not.
export const isBugMonitorOff = (settings: SeloSettings | undefined) => settings?.seloOps.bugMonitor !== true;

// sessions-live FR-99, `session` BR-24: « Autre »'s first prompt, the origin session named first so that a text
// starting with a dash never reads as an option of Claude Code.
export const feedbackCommand = (s: Session, text: string) => `${t("sessions.bugAnalysis.reference", { id: s.id, title: titleText(s) })}\n\n${text}`;

// The codes a send answers with (`bug-monitor` BR-08).
const ERRORS: Record<string, MessageKey> = {
  validation_failed: "sessions.bugAnalysis.error.invalid",
  not_found: "sessions.bugAnalysis.error.notFound",
  is_bug_monitor: "sessions.bugAnalysis.error.isMonitor",
  bug_monitor_off: "sessions.bugAnalysis.monitorOff",
  cli_launch_off: "sessions.new.cliOff",
  bug_monitor_not_started: "sessions.bugAnalysis.error.notStarted",
  checkout_not_found: "sessions.bugAnalysis.error.noCheckout",
};
// The analysis session's launch failing (`bug-monitor` BR-08): said as « Autre »'s launch says it, Claude Code's words after.
const LAUNCH_FAILURES = new Set(["claude_not_found", "launch_failed", "launch_timeout"]);

// sessions-live FR-99: why a send was refused or failed, in the page's words; any other failure with its own.
export function bugAnalysisErrorText(code: string | null, detail: string): string {
  const key = ERRORS[code ?? ""];
  if (key !== undefined) return t(key);
  if (LAUNCH_FAILURES.has(code ?? "")) return [t(launchErrorKey(code)), detail].filter(Boolean).join(" ");
  return detail || t("sessions.toast.failedUnknown");
}
