import { formatAge } from "../../../shared/lib/formatAge.ts";
import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { InstanceFailure } from "../data/actionFailure.ts";
import type { InstanceWait } from "../data/sessionView.ts";

// sessions-live FR-256, FR-257, `server` BR-12 to BR-14: a session waiting for the one instance of its project's app, in the
// page's words. Pure: no React.

export type TitleOf = (sessionId: string) => string | null;
type Holder = NonNullable<InstanceWait["holder"]>;

// `inLead`: inside « est prise par … ».
function holderText({ kind, sessionId, branch, ticketId }: Holder, titleOf: TitleOf, inLead = false): string {
  if (kind === "foreign") return t("sessions.instance.holder.foreign");
  if (kind === "app") return branch === null ? t("sessions.instance.holder.appUnknown") : t("sessions.instance.holder.app", { branch });
  if (kind === "branch") return t("sessions.instance.holder.branch", { branch: [ticketId === null ? null : `#${String(ticketId)}`, branch ?? "?"].filter(Boolean).join(" ") });
  const session = sessionId === null ? null : titleOf(sessionId);
  if (session === null) return t(inLead ? "sessions.instance.holder.theUnknownTest" : "sessions.instance.holder.unknownTest");
  return t(inLead ? "sessions.instance.holder.theTest" : "sessions.instance.holder.test", { session });
}

// FR-256: its place, said from the second one on.
export const placeText = ({ rank }: Pick<InstanceWait, "rank">): string | null => (rank > 1 ? t("sessions.instance.place", { n: rank }) : null);

// FR-256: who holds it, then its place. Nobody known holds it: its turn is on its way.
export const instanceWaitText = (wait: InstanceWait, titleOf: TitleOf): string =>
  [wait.holder === null ? t("sessions.instance.soon") : holderText(wait.holder, titleOf), placeText(wait)].filter(Boolean).join(" · ");

// FR-257: the dock's lead; no « depuis » while the api does not know since when.
export function instanceLeadText({ holder }: InstanceWait, project: string, titleOf: TitleOf, now: number): string {
  if (holder === null) return t("sessions.instance.leadFree", { project });
  const who = holderText(holder, titleOf, true);
  if (holder.since === null) return t("sessions.instance.leadNoAge", { project, who });
  const age = formatAge(Math.max(0, now - Date.parse(holder.since)), { s: t("app.age.s"), min: t("app.age.min"), h: t("app.age.h"), d: t("app.age.d") });
  return t("sessions.instance.lead", { project, who, age });
}

export interface HandOver {
  label: string;
  // What the click does to the app that holds the instance; none behind a browser test, which is never cut.
  hint: string | null;
  // Why it waits: already the next one.
  blocked: string | null;
}
// FR-257: « Tu peux prendre la main », or « Passer en premier » behind a browser test; null while nobody holds the instance.
export function handOverOf({ holder, rank }: InstanceWait): HandOver | null {
  if (holder === null) return null;
  if (holder.kind !== "session") return { label: t("sessions.instance.give"), hint: t("sessions.instance.giveHint"), blocked: null };
  return { label: t("sessions.instance.goFirst"), hint: null, blocked: rank === 1 ? t("sessions.instance.alreadyFirst") : null };
}

const REFUSALS: Record<string, MessageKey> = {
  pid_changed: "sessions.instance.error.pidChanged",
  not_waiting: "sessions.instance.error.notWaiting",
  not_found: "sessions.instance.error.notWaiting",
  session_not_resumable: "sessions.instance.error.notResumable",
  cli_launch_off: "sessions.instance.error.cliOff",
  quota_near: "sessions.instance.error.quotaNear",
  instance_not_given_here: "sessions.instance.error.notHere",
  instance_not_lent: "sessions.instance.error.notLent",
};
// FR-257: a refusal in the page's words, nothing stopped.
export function handOverErrorText(error: Error): string {
  if (!(error instanceof InstanceFailure)) return error.message || t("sessions.toast.failedUnknown");
  if (error.code === "port_held" && error.held) return t("sessions.instance.error.portHeld", { port: error.held.port, program: error.held.program ?? "?", pid: error.held.pid ?? "?" });
  const key = REFUSALS[error.code ?? ""];
  return key === undefined ? error.message || t("sessions.toast.failedUnknown") : t(key, { reason: error.message });
}
