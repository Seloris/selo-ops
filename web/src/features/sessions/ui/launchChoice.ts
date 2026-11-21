import type { Session } from "../data/sessionView.ts";
import { replyBlockText } from "./reply.ts";

export type LaunchPlace = "here" | "new";

// sessions-live FR-66: where an « Action suivante » launches by default, and why « Dans cette session » is not offered
// (FR-127); null while « Lancer les sessions en CLI » is off. `replyBlock` is the API's word on a resume (`session`
// BR-28, BR-54), never `canReply`, which leaves the CLI mode aside.
export function launchChoiceOf(s: Pick<Session, "replyBlock">, isCliOn: boolean): { place: LaunchPlace; hereReason: string | null } | null {
  if (!isCliOn) return null;
  const reason = replyBlockText(s.replyBlock);
  return { place: reason === null ? "here" : "new", hereReason: reason };
}
