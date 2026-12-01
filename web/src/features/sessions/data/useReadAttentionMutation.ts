import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../api/client.ts";
import { actionFailureOf } from "./actionFailure.ts";
import { sessionsKeys } from "./sessionsKeys.ts";

// sessions-live FR-153, `session` BR-61: « J'ai lu » on what the session asks of the person, kept by Selo Ops.
export function useReadAttentionMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, runId, stamps }: { id: string; runId: string; stamps: string[] }) => {
      const { error } = await api.POST("/v1/sessions/{id}/attention/read", { params: { path: { id } }, body: { runId, stamps } });
      if (error !== undefined) throw actionFailureOf(error);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: sessionsKeys.list() }),
  });
}
