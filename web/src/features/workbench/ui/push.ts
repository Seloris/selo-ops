import type { components } from "../../../api/schema.d.ts";
import { t, tn, type MessageKey } from "../../../shared/lib/i18n/index.ts";

export type PushState = components["schemas"]["PushState"];
export type PushPreview = components["schemas"]["PushPreview"];

const reasonText = ({ reason, branch, detail }: PushState): string | undefined => {
  if (reason === null) return undefined;
  if (reason === "git_failed" && detail !== null) return t("workbench.push.reason.git_failed_detail", { detail });
  return t(`workbench.push.reason.${reason}`, { branch, name: detail ?? "" });
};

// `workbench` FR-86: « Push ({n}) », or « Push » disabled with its reason on hover; a push running wins over any reason.
// `state` undefined until read; a failed refresh keeps the last one.
export function pushButtonOf(state: PushState | undefined, isUnread: boolean): { label: string; title: string | undefined; isEnabled: boolean } {
  if (state === undefined) return { label: t("workbench.push.open"), title: isUnread ? t("workbench.push.unread") : undefined, isEnabled: false };
  if (state.isRunning) return { label: t("workbench.push.running"), title: undefined, isEnabled: false };
  if (state.reason !== null) return { label: t("workbench.push.open"), title: reasonText(state), isEnabled: false };
  return { label: t("workbench.push.openCount", { count: state.count ?? 0 }), title: undefined, isEnabled: true };
}

// `project` BR-82: each refusal said for itself.
const REFUSALS = new Map<string, MessageKey>([
  ["push_changed", "workbench.push.error.changed"],
  ["remote_ahead", "workbench.push.error.ahead"],
  ["push_running", "workbench.push.error.running"],
  ["landing_running", "workbench.push.error.landing"],
  ["push_unavailable", "workbench.push.error.unavailable"],
  ["no_remote", "workbench.push.error.noRemote"],
  ["branch_missing", "workbench.push.error.branchMissing"],
  ["upstream_other_name", "workbench.push.error.otherName"],
  ["nothing_to_push", "workbench.push.error.nothing"],
  ["credentials_refused", "workbench.push.error.credentials"],
  ["remote_unreachable", "workbench.push.error.unreachable"],
  ["branch_protected", "workbench.push.error.protected"],
  ["push_rejected", "workbench.push.error.rejected"],
  ["push_unconfirmed", "workbench.push.error.unconfirmed"],
  ["hook_refused", "workbench.push.error.hook"],
  ["git_failed", "workbench.push.error.git"],
  ["push_timeout", "workbench.push.error.timeout"],
  ["not_found", "workbench.push.error.notFound"],
]);

// `code` null: no answer came; `isSent`, the push itself was asked, which may then have gone through.
export function pushErrorText(code: string | null, branch: string, isSent: boolean): string {
  if (code === null) return t(isSent ? "workbench.push.error.noAnswerSent" : "workbench.push.error.noAnswer");
  return t(REFUSALS.get(code) ?? "workbench.push.error.unknown", { branch });
}

// `workbench` FR-87: the commits past the newest 200.
export const hiddenCountOf = ({ count, commits }: Pick<PushPreview, "count" | "commits">): number => count - commits.length;

export const pushToastOf = ({ branch, remote, count }: components["schemas"]["PushResult"]): string => tn("workbench.push.done", count, { remote, branch });
