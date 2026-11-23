import { useState } from "react";
import type { DevLaunch } from "../ui/devLaunch.ts";
import { ActionFailure } from "../../sessions/data/actionFailure.ts";
import { useReplySessionMutation } from "../../sessions/data/useReplySessionMutation.ts";
import { bugRequestOf, cutTitle, freeRequestOf, isReply, todoOfText, type MultiAction } from "../ui/multiAction.ts";
import { useAddIdeaMutation, useAddTodoMutation, useHandOffMutation, useLaunchQaMutation, WorkbenchFailure } from "./useWorkbench.ts";

// `project` BR-09: the multi-action input's six writes on a project (its `/v1/projects` id, null while unknown): a
// reply to `target` (`session` BR-28), as is or « Libre », an idea, a bug handed to the dev agent, a to-do item, a targeted recette; the last refusal kept
// with its code until the next send; `targetId`, the session of the last send, lets a page that shows one session at a
// time show that send's pending state and refusal on that session alone.
export function useMultiAction(projectId: string | null) {
  const reply = useReplySessionMutation();
  const addIdea = useAddIdeaMutation(projectId);
  const handOff = useHandOffMutation(projectId);
  const addTodo = useAddTodoMutation(projectId ?? "");
  const launchQa = useLaunchQaMutation();
  const [failure, setFailure] = useState<{ action: MultiAction; code: string | null; message: string } | null>(null);
  const [targetId, setTargetId] = useState<string | null>(null);
  // `attachments`: a reply's attached files (sessions-live FR-133); the other actions take none. `launch`: the person's
  // launch choices of « Dev maintenant » or « Bug » (`dev-agent` BR-12).
  const send = (action: MultiAction, text: string, attachments: string[], target: { id: string; runId: string } | null, onSent: () => void, launch?: DevLaunch) => {
    setFailure(null);
    setTargetId(target?.id ?? null);
    const callbacks = {
      onSuccess: onSent,
      onError: (error: Error) => setFailure({ action, code: error instanceof ActionFailure || error instanceof WorkbenchFailure ? error.code : null, message: error.message }),
    };
    if (isReply(action)) {
      if (target !== null) reply.mutate({ id: target.id, prompt: action === "free" ? freeRequestOf(text) : text, runId: target.runId, attachments, launch: action === "dev" ? launch : undefined }, callbacks);
    } else if (action === "idea") addIdea.mutate(text, callbacks);
    else if (action === "bug") handOff.mutate({ title: cutTitle(text), request: bugRequestOf(text), ...(launch === undefined ? {} : { launch }) }, callbacks);
    else if (action === "qa") launchQa.mutate({ projectId: projectId ?? "", body: { mode: "targeted", request: text } }, callbacks);
    else addTodo.mutate(todoOfText(text), callbacks);
  };
  return { isPending: reply.isPending || addIdea.isPending || handOff.isPending || addTodo.isPending || launchQa.isPending, failure, targetId, send };
}
