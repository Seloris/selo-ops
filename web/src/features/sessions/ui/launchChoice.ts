import type { components } from "../../../api/schema.d.ts";
import type { Session } from "../data/sessionView.ts";
import type { DevLaunch } from "../../workbench/ui/devLaunch.ts";
import type { LaunchRequest } from "./newSession.ts";
import { replyBlockText } from "./reply.ts";

// sessions-live FR-183: besides FR-66's two places, handed to the project's dev agent or started as an orchestrator.
export type LaunchPlace = "here" | "new" | "devAgent" | "orchestrator";

// sessions-live FR-66: where an « Action suivante » launches by default, and why « Dans cette session » is not offered
// (FR-127); null while « Lancer les sessions en CLI » is off. `replyBlock` is the API's word on a resume (`session`
// BR-28, BR-54), never `canReply`, which leaves the CLI mode aside. FR-183: a child of the dev agent or of an orchestrator
// (`parent`, undefined when the list does not hold it) goes back to that kind of session by default.
export function launchChoiceOf(
  s: Pick<Session, "replyBlock">,
  isCliOn: boolean,
  parent?: Pick<Session, "isDevAgent" | "isOrchestrator">,
): { place: LaunchPlace; hereReason: string | null } | null {
  if (!isCliOn) return null;
  const reason = replyBlockText(s.replyBlock);
  // A dev agent is an orchestrator too: checked first.
  const place = parent?.isDevAgent ? "devAgent" : parent?.isOrchestrator ? "orchestrator" : reason === null ? "here" : "new";
  return { place, hereReason: reason };
}

// sessions-live FR-89, FR-183: handed to the dev agent or started as an orchestrator, it reads as launched in a new session.
export const launchedPlaceOf = (place: LaunchPlace): "here" | "new" => (place === "here" ? "here" : "new");

export type NextTarget = { kind: "devAgent"; work: components["schemas"]["DevAgentWork"] } | { kind: "session"; body: components["schemas"]["LaunchSession"] };

// sessions-live FR-66, FR-183: what an « Action suivante » sends outside its own session: the command as it goes, the
// source's run (FR-89), the model and the effort chosen; to the dev agent as a work going on in the source's checkout (`dev-agent` BR-10),
// else a new session, an orchestrator for « Dans un orchestrateur » (`session` BR-39).
export function nextTargetOf(
  place: Exclude<LaunchPlace, "here">,
  request: Pick<LaunchRequest, "folder" | "command" | "title" | "isAutoMode">,
  source: { sessionId: string; runId: string },
  launch: DevLaunch | undefined,
): NextTarget {
  const chosen = { ...(launch?.model === undefined ? {} : { model: launch.model }), ...(launch?.effort === undefined ? {} : { effort: launch.effort }) };
  if (place === "devAgent") return { kind: "devAgent", work: { request: request.command, source, folder: request.folder, ...(Object.keys(chosen).length === 0 ? {} : { launch: chosen }) } };
  const { folder, command, title, isAutoMode } = request;
  return { kind: "session", body: { folder, command, title, isAutoMode, source, ...chosen, ...(place === "orchestrator" ? { isOrchestrator: true } : {}) } };
}
