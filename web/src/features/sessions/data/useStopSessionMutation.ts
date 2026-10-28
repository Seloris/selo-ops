import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../api/client.ts";
import { actionFailureOf } from "./actionFailure.ts";
import { sessionsKeys } from "./sessionsKeys.ts";

// sessions-live FR-64, `session` BR-26: a CLI session stopped through Claude Code; it reads « Arrêtée » until a new run.
export function useStopSessionMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await api.POST("/v1/sessions/{id}/stop", { params: { path: { id } } });
      if (error !== undefined) throw actionFailureOf(error);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: sessionsKeys.list() }),
  });
}
