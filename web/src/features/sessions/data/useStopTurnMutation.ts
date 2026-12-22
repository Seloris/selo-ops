import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../api/client.ts";
import { actionFailureOf } from "./actionFailure.ts";
import { sessionsKeys } from "./sessionsKeys.ts";

// sessions-live FR-236, `session` BR-102: the turn in progress cut, the session left waiting for the next message.
export function useStopTurnMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await api.POST("/v1/sessions/{id}/turn/stop", { params: { path: { id } } });
      if (error !== undefined) throw actionFailureOf(error);
    },
    // Awaited, so that the button waits until « Répondre » takes the next message.
    onSettled: () => queryClient.invalidateQueries({ queryKey: sessionsKeys.list() }),
  });
}
