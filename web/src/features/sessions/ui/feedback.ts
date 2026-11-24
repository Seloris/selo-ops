import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { isLaunch, type Session } from "../data/sessionView.ts";
import { launchErrorKey } from "./newSession.ts";
import { titleText } from "./sessionText.ts";

// sessions-live FR-99, FR-147: what the person's text holds at most.
export const FEEDBACK_MAX = 2000;

// sessions-live FR-99, FR-147: on every session of the export but the bug monitor; neither a launch not seen yet (FR-80)
// nor a session outside selo has them.
export const hasFeedback = (s: Pick<Session, "isBugMonitor" | "isOutsideSelo" | "flow">) => !s.isBugMonitor && !s.isOutsideSelo && !isLaunch(s);

// sessions-live FR-99: why « Faire un retour de bug » is disabled, null while it is not: the CLI mode's or the settings'
// reason (FR-60) first, then a session no project holds (`project` null). Projects not read yet (`undefined`): disabled
// with no reason, so that it never reads « hors projet » for a moment.
export function bugReportBlock(off: string | null, project: { name: string } | null | undefined): string | null {
  if (off !== null) return off;
  if (project === undefined) return "";
  return project === null ? t("sessions.feedback.bug.outsideProject") : null;
}

// sessions-live FR-99: the toast of a bug research started, naming the board its ticket goes to: Selo Ops' own (`ticket` BR-12).
export const bugReportToast = () => t("sessions.feedback.bug.sent");

// sessions-live FR-147, `session` BR-24: « Faire un autre retour »'s first prompt, the origin session named first so that a
// text starting with a dash never reads as an option of Claude Code.
export const feedbackCommand = (s: Session, text: string) => `${t("sessions.feedback.reference", { id: s.id, title: titleText(s) })}\n\n${text}`;

// The codes a bug report answers with (`researcher` BR-07).
const ERRORS: Record<string, MessageKey> = {
  validation_failed: "sessions.feedback.error.invalid",
  not_found: "sessions.feedback.error.notFound",
  is_bug_monitor: "sessions.feedback.error.isMonitor",
  cli_launch_off: "sessions.new.cliOff",
  session_outside_project: "sessions.feedback.bug.outsideProject",
  agent_unnamed: "sessions.feedback.error.unnamed",
  selo_ops_unknown: "sessions.feedback.error.seloOpsUnknown",
};
// The research's launch failing: said as a launch says it, Claude Code's words after.
const LAUNCH_FAILURES = new Set(["claude_not_found", "launch_failed", "launch_timeout"]);

// sessions-live FR-99: why a bug report was refused or failed, in the page's words; any other failure with its own.
export function bugReportErrorText(code: string | null, detail: string): string {
  const key = ERRORS[code ?? ""];
  if (key !== undefined) return t(key);
  if (LAUNCH_FAILURES.has(code ?? "")) return [t(launchErrorKey(code)), detail].filter(Boolean).join(" ");
  return detail || t("sessions.toast.failedUnknown");
}
