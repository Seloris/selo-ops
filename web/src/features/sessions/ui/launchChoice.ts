import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import type { Session } from "../data/sessionView.ts";

export type LaunchPlace = "here" | "new";

// sessions-live FR-66: where an « Action suivante » launches by default, and why « Dans cette session » is not offered;
// null while « Lancer les sessions en CLI » is off. `canReply` is the API's word on a resume (`session` BR-28); the
// reason is read from what the page shows.
export function launchChoiceOf(s: Pick<Session, "canReply" | "state" | "origin">, isCliOn: boolean): { place: LaunchPlace; hereReason: string | null } | null {
  if (!isCliOn) return null;
  if (s.canReply) return { place: "here", hereReason: null };
  const reason =
    s.origin !== "cli"
      ? "elsewhere"
      : s.state === "awaiting-answer" || s.state === "awaiting-permission"
        ? "waiting"
        : s.state === "working" || s.state === "starting" || s.state === "start-blocked"
          ? "working"
          : "elsewhere";
  return { place: "new", hereReason: t(`sessions.launch.unavailable.${reason}` as MessageKey) };
}
