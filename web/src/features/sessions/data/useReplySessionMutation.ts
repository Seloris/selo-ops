import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../api/client.ts";
import { actionFailureOf } from "./actionFailure.ts";
import { sessionsKeys } from "./sessionsKeys.ts";

// sessions-live FR-71, `session` BR-28: a reply resumes an idle CLI session; the run id it was written for guards a
// stale page.
export function useReplySessionMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, prompt, runId }: { id: string; prompt: string; runId: string }) => {
      const { error } = await api.POST("/v1/sessions/{id}/reply", { params: { path: { id } }, body: { prompt, runId } });
      if (error !== undefined) throw actionFailureOf(error);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: sessionsKeys.list() }),
  });
}
