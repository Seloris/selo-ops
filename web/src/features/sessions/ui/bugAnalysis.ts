import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { newSessionBlock, type SeloSettings } from "../../settings/ui/settingsForm.ts";
import { isLaunch, type Session } from "../data/sessionView.ts";

// sessions-live FR-99, `bug-monitor` BR-08: what the person's text holds at most.
export const BUG_ANALYSIS_MAX = 2000;

// sessions-live FR-99: on every session of the export but the bug monitor; neither a launch not seen yet (FR-80) nor a
// session outside selo has it.
export const hasBugAnalysis = (s: Pick<Session, "isBugMonitor" | "isOutsideSelo" | "flow">) => !s.isBugMonitor && !s.isOutsideSelo && !isLaunch(s);

export type BugAnalysisBlock = "apiDown" | "cliOff" | "monitorOff";

// sessions-live FR-99: why « Analyser le bug » is disabled, null while it is not: FR-60's reasons first (the settings
// unread, then the CLI mode, which « Moniteur de bugs » needs, `settings` BR-05), then the monitor's switch.
export function bugAnalysisBlock(settings: SeloSettings | undefined, hasReadFailed: boolean): BugAnalysisBlock | null {
  return newSessionBlock(settings, hasReadFailed) ?? (settings?.seloOps.bugMonitor === true ? null : "monitorOff");
}

const BLOCKS: Record<BugAnalysisBlock, MessageKey> = {
  apiDown: "sessions.new.apiDown",
  cliOff: "sessions.new.cliOff",
  monitorOff: "sessions.bugAnalysis.monitorOff",
};
export const bugAnalysisBlockText = (block: BugAnalysisBlock) => t(BLOCKS[block]);

// The codes a send answers with (`bug-monitor` BR-08).
const ERRORS: Record<string, MessageKey> = {
  validation_failed: "sessions.bugAnalysis.error.invalid",
  not_found: "sessions.bugAnalysis.error.notFound",
  is_bug_monitor: "sessions.bugAnalysis.error.isMonitor",
  bug_monitor_off: "sessions.bugAnalysis.monitorOff",
  cli_launch_off: "sessions.new.cliOff",
};

// sessions-live FR-99: why a send was refused or failed, in the page's words; any other failure with its own.
export function bugAnalysisErrorText(code: string | null, detail: string): string {
  const key = ERRORS[code ?? ""];
  if (key !== undefined) return t(key);
  return detail || t("sessions.toast.failedUnknown");
}
