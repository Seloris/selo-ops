import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { isLaunch, type Session } from "../data/sessionView.ts";

// sessions-live FR-71: what a reply holds at most (`session` BR-29).
export const REPLY_MAX = 2000;

// sessions-live FR-71: the usual replies of « Répondre », each sent as its own label: « Oui,
// commit » on « Commit à valider » only.
export const replyOptions = (s: Pick<Session, "state">): string[] => [...(s.state === "awaiting-commit" ? [t("sessions.reply.yesCommit")] : []), t("sessions.reply.continue")];

export const canSendReply = (text: string) => text.trim() !== "" && text.length <= REPLY_MAX;

// sessions-live FR-71, FR-75: the count shows on the last tenth of the limit only.
export const isNearLimit = (text: string) => text.length >= REPLY_MAX * 0.9;

// sessions-live FR-151, `session` BR-59: a CLI session at work in the background takes a message, queued until its turn ends.
export const isQueueable = (s: Pick<Session, "replyBlock" | "isInBackground">) => s.replyBlock === "working" && s.isInBackground;

// sessions-live FR-236, `session` BR-102: a turn is cut only where the session stays listed once its process is gone.
export const isInterruptible = (s: Pick<Session, "replyBlock" | "isInBackground" | "flow" | "isOutsideSelo">) => isQueueable(s) && !isLaunch(s) && !s.isOutsideSelo;

// sessions-live FR-127: why a session takes no reply (`session` BR-54), null while it takes one.
const REPLY_BLOCKS: Record<NonNullable<Session["replyBlock"]>, MessageKey> = {
  archived: "sessions.reply.block.archived",
  cli_off: "sessions.launch.off",
  working: "sessions.launch.unavailable.working",
  waiting: "sessions.launch.unavailable.waiting",
  held: "sessions.launch.unavailable.elsewhere",
  replied: "sessions.reply.block.replied",
  gone: "sessions.reply.block.gone",
};

export const replyBlockText = (block: Session["replyBlock"]): string | null => (block === null ? null : t(REPLY_BLOCKS[block]));

// The codes a reply answers with; several say the same to the person.
const REPLY_ERRORS: Record<string, MessageKey> = {
  validation_failed: "sessions.reply.error.invalid",
  cli_launch_off: "sessions.recap.error.off",
  run_changed: "sessions.reply.error.changed",
  not_resumable: "sessions.reply.error.changed",
  held_elsewhere: "sessions.reply.error.held",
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
  attachment_unknown: "sessions.attach.unknown",
  not_queueable: "sessions.reply.error.notQueueable",
  queue_full: "sessions.reply.error.queueFull",
  queue_sending: "sessions.reply.error.queueSending",
  // `project` BR-65: a validation or a launch worded as a reply.
  folder_not_trusted: "trust.refused",
  // `session` BR-113.
  checkout_under_test: "sessions.recap.error.checkoutUnderTest",
};

// sessions-live FR-72: why a reply was refused or failed, in the page's words, Claude Code's own as the detail.
export function replyErrorText(code: string | null, detail: string): string {
  const key = REPLY_ERRORS[code ?? ""];
  if (key !== undefined) return t(key, { detail, branch: detail });
  return detail || t("sessions.toast.failedUnknown");
}
