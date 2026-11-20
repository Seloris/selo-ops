import { t } from "../../../shared/lib/i18n/index.ts";
import type { Session } from "../../sessions/data/sessionView.ts";
import { launchChoiceOf } from "../../sessions/ui/launchChoice.ts";
import { replyErrorText } from "../../sessions/ui/reply.ts";
import { errorText } from "./workbenchView.ts";

// `project` BR-09: the five actions of the multi-action input, « Dev maintenant » first.
export type MultiAction = "dev" | "idea" | "bug" | "todo" | "qa";
export const MULTI_ACTIONS: readonly MultiAction[] = ["dev", "idea", "bug", "todo", "qa"];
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
}: {
  where: "detail" | "workbench";
  target: Pick<Session, "canReply" | "state" | "origin"> | null;
  hasDevAgent: boolean;
  isCliOff: boolean;
  isAgentOff: boolean;
}): Record<MultiAction, ActionState> {
  const noAgent: ActionState = { isOff: true, reason: t(where === "workbench" ? "workbench.multi.noDevAgentTalk" : "workbench.multi.noDevAgent") };
  // A dev agent recorded but its session not listed: no one to talk to, yet « Bug » can hand it a work.
  const noTarget: ActionState = hasDevAgent ? { isOff: true, reason: t("workbench.multi.noDevSession") } : noAgent;
  const devReason =
    target === null ? null : isCliOff ? t("sessions.launch.off") : isAgentOff ? t("workbench.multi.agentOff") : target.canReply ? null : (launchChoiceOf(target, true)?.hereReason ?? null);
  return {
    dev: target === null ? noTarget : { isOff: false, reason: devReason },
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

// `project` BR-09: the choice after a success: kept on « Dev maintenant », back to the opening one (null) otherwise.
export const chosenAfter = (action: MultiAction): MultiAction | null => (action === "dev" ? "dev" : null);

// `project` BR-09: why an action was refused or failed, a reply worded as « Répondre » does (sessions-live FR-72), the
// rest by its code (`workbench` FR-10).
export const multiErrorText = (action: MultiAction, code: string | null, message: string) => (action === "dev" ? replyErrorText(code, message) : errorText(code));
