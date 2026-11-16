import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import type { Session } from "../data/sessionView.ts";

// sessions-live FR-71: what a reply holds at most (`session` BR-29).
export const REPLY_MAX = 2000;

// sessions-live FR-71: the usual replies of a session that takes one (`canReply`), each sent as its own label: « Oui,
// commit » on « Commit à valider » only.
export const replyOptions = (s: Pick<Session, "state">): string[] => [...(s.state === "awaiting-commit" ? [t("sessions.reply.yesCommit")] : []), t("sessions.reply.continue")];

export const canSendReply = (text: string) => text.trim() !== "" && text.length <= REPLY_MAX;

// The codes a reply answers with; several say the same to the person.
const REPLY_ERRORS: Record<string, MessageKey> = {
  validation_failed: "sessions.reply.error.invalid",
  cli_launch_off: "sessions.recap.error.off",
  run_changed: "sessions.reply.error.changed",
  not_resumable: "sessions.reply.error.changed",
  no_job_id: "sessions.stopError.no_job_id",
  already_stopped: "sessions.stopError.already_stopped",
  reply_in_progress: "sessions.reply.error.inProgress",
  claude_not_found: "sessions.stopError.claude_not_found",
  stop_failed: "sessions.stopError.stop_failed",
  stop_timeout: "sessions.reply.error.stopTimeout",
  stop_not_landed: "sessions.reply.error.stopNotLanded",
  reply_copy: "sessions.reply.error.copy",
  reply_timeout: "sessions.reply.error.timeout",
  reply_failed: "sessions.reply.error.failed",
};

// sessions-live FR-72: why a reply was refused or failed, in the page's words, Claude Code's own as the detail.
export function replyErrorText(code: string | null, detail: string): string {
  const key = REPLY_ERRORS[code ?? ""];
  if (key !== undefined) return t(key, { detail });
  return detail || t("sessions.toast.failedUnknown");
}
