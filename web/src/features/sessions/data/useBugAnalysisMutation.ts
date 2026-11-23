import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../api/client.ts";
import { actionFailureOf } from "./actionFailure.ts";
import { sessionsKeys } from "./sessionsKeys.ts";

// sessions-live FR-99: a session's bug, with the person's text (empty: none), handed to Selo Ops' own project's dev agent
// as a work (`dev-agent` BR-10), which finds and fixes it.
export function useBugAnalysisMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, text }: { id: string; text: string }) => {
      const { error } = await api.POST("/v1/sessions/{id}/bug-analysis", { params: { path: { id } }, body: { text } });
      if (error !== undefined) throw actionFailureOf(error);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: sessionsKeys.list() }),
  });
}
