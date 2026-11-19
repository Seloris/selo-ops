import { useState } from "react";
import { ActionFailure } from "../../sessions/data/actionFailure.ts";
import { useReplySessionMutation } from "../../sessions/data/useReplySessionMutation.ts";
import { bugRequestOf, cutTitle, todoOfText, type MultiAction } from "../ui/multiAction.ts";
import { useAddIdeaMutation, useAddTodoMutation, useHandOffMutation, WorkbenchFailure } from "./useWorkbench.ts";

// `project` BR-09: the multi-action input's four writes on a project (its `/v1/projects` id, null while unknown): a
// reply to `target` (`session` BR-28), an idea, a bug handed to the dev agent, a to-do item; the last refusal kept
// with its code until the next send; `targetId`, the session of the last send, lets a page that shows one session at a
// time show that send's pending state and refusal on that session alone.
export function useMultiAction(projectId: string | null) {
  const reply = useReplySessionMutation();
  const addIdea = useAddIdeaMutation(projectId);
  const handOff = useHandOffMutation(projectId);
  const addTodo = useAddTodoMutation(projectId ?? "");
  const [failure, setFailure] = useState<{ action: MultiAction; code: string | null; message: string } | null>(null);
  const [targetId, setTargetId] = useState<string | null>(null);
  const send = (action: MultiAction, text: string, target: { id: string; runId: string } | null, onSent: () => void) => {
    setFailure(null);
    setTargetId(target?.id ?? null);
    const callbacks = {
      onSuccess: onSent,
      onError: (error: Error) => setFailure({ action, code: error instanceof ActionFailure || error instanceof WorkbenchFailure ? error.code : null, message: error.message }),
    };
    if (action === "dev") {
      if (target !== null) reply.mutate({ id: target.id, prompt: text, runId: target.runId }, callbacks);
    } else if (action === "idea") addIdea.mutate(text, callbacks);
    else if (action === "bug") handOff.mutate({ title: cutTitle(text), request: bugRequestOf(text) }, callbacks);
    else addTodo.mutate(todoOfText(text), callbacks);
  };
  return { isPending: reply.isPending || addIdea.isPending || handOff.isPending || addTodo.isPending, failure, targetId, send };
}
