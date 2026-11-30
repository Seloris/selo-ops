import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../api/client.ts";
import { actionFailureOf } from "./actionFailure.ts";
import { sessionsKeys } from "./sessionsKeys.ts";

// sessions-live FR-153, `session` BR-61: « J'ai lu » on a question asked in the session's text alone, kept by its run.
export function useReadQuestionMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, runId }: { id: string; runId: string }) => {
      const { error } = await api.POST("/v1/sessions/{id}/question/read", { params: { path: { id } }, body: { runId } });
      if (error !== undefined) throw actionFailureOf(error);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: sessionsKeys.list() }),
  });
}
