import { t } from "../../../shared/lib/i18n/index.ts";
import type { Session } from "../../sessions/data/sessionView.ts";
import { launchChoiceOf } from "../../sessions/ui/launchChoice.ts";
import { replyErrorText } from "../../sessions/ui/reply.ts";
import { errorText } from "./workbenchView.ts";

// `project` BR-09: the six actions of the multi-action input, « Dev maintenant » first, « Libre » beside it.
export type MultiAction = "dev" | "free" | "idea" | "bug" | "todo" | "qa";
export const MULTI_ACTIONS: readonly MultiAction[] = ["dev", "free", "idea", "bug", "todo", "qa"];
export const MULTI_MAX = 2000;
const TITLE_CUT = 80;

// `project` BR-09, `todo` BR-05: a text of more than 80 characters cut at a word before them, as the API cuts an idea's title.
export function cutTitle(text: string): string {
  if (text.length <= TITLE_CUT) return text;
  const cut = text.slice(0, TITLE_CUT - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > TITLE_CUT / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

// `project` BR-09: « À faire » takes the cut text as title, its whole text as description when cut.
export const todoOfText = (text: string): { title: string; description?: string } => {
  const title = cutTitle(text);
  return title === text ? { title } : { title, description: text };
};

// `project` BR-09, `dev-agent` BR-10: « Bug » hands the dev agent a work fixing the bug described.
export const bugRequestOf = (text: string) => `Fix this bug: ${text}`;

// `project` BR-09: « Libre » talks to the agent: it answers itself, its rule of a child per new subject set aside.
const FREE_PREFIX = "Just talk with me about this, as a conversation: answer it yourself, start no child session and launch no work, unless I ask you to in a later message. ";
export const freeRequestOf = (text: string) => `${FREE_PREFIX}${text}`;

// `project` BR-09: the text's limit; « Libre » leaves room for its prefix, the reply staying within its 2000 characters.
export const maxOf = (action: MultiAction) => (action === "free" ? MULTI_MAX - FREE_PREFIX.length : MULTI_MAX);

// `isOff`: the action cannot be chosen, `reason` on hover; else `reason` disables « Envoyer » and shows why.
export interface ActionState {
  isOff: boolean;
  reason: string | null;
}

const open: ActionState = { isOff: false, reason: null };

// `project` BR-09, `sessions-live` FR-115, `workbench` FR-24: each action's state. `target` is the session « Dev
// maintenant » replies to (null in the Dashboard Projet while the project has no dev agent).
export function multiActionStates({
  where,
  target,
  hasDevAgent,
  isCliOff,
  isAgentOff,
  project,
}: {
  where: "detail" | "workbench";
  target: Pick<Session, "replyBlock"> | null;
  hasDevAgent: boolean;
  isCliOff: boolean;
  isAgentOff: boolean;
  // The project's name: its dev agent is « {projet}/dev » (sessions-live FR-103).
  project: string;
}): Record<MultiAction, ActionState> {
  const noAgent: ActionState = { isOff: true, reason: t(where === "workbench" ? "workbench.multi.noDevAgentTalk" : "workbench.multi.noDevAgent", { project }) };
  // A dev agent recorded but its session not listed: no one to talk to, yet « Bug » can hand it a work.
  const noTarget: ActionState = hasDevAgent ? { isOff: true, reason: t("workbench.multi.noDevSession", { project }) } : noAgent;
  const devReason =
    target === null ? null : isCliOff ? t("sessions.launch.off") : isAgentOff ? t("workbench.multi.agentOff", { project }) : (launchChoiceOf(target, true)?.hereReason ?? null);
  const dev: ActionState = target === null ? noTarget : { isOff: false, reason: devReason };
  return {
    dev,
    free: dev,
    idea: open,
    bug: hasDevAgent ? open : noAgent,
    todo: open,
    // `project` BR-09: « Recette » refused while the CLI mode is off, said above « Envoyer ».
    qa: isCliOff ? { isOff: false, reason: t("sessions.launch.off") } : open,
  };
}

// `workbench` FR-24: the choice opens, and goes back after a non-Dev success, on « Dev maintenant », else on « Idée ».
export const openingAction = (states: Record<MultiAction, ActionState>): MultiAction => (states.dev.isOff ? "idea" : "dev");

// The action shown: the person's choice (null: none yet), a choice greyed meanwhile (the dev agent gone) falling back to the opening one.
export const actionOf = (chosen: MultiAction | null, states: Record<MultiAction, ActionState>): MultiAction =>
  chosen === null || states[chosen].isOff ? openingAction(states) : chosen;

// `project` BR-09: the choice after a success: kept on a reply (« Dev maintenant », « Libre »), back to the opening one (null) otherwise.
export const isReply = (action: MultiAction) => action === "dev" || action === "free";
export const chosenAfter = (action: MultiAction): MultiAction | null => (isReply(action) ? action : null);

// `project` BR-09: why an action was refused or failed, a reply worded as « Répondre » does (sessions-live FR-72), the
// rest by its code (`workbench` FR-10).
export const multiErrorText = (action: MultiAction, code: string | null, message: string) => (isReply(action) ? replyErrorText(code, message) : errorText(code));
