import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../api/client.ts";
import { actionFailureOf } from "./actionFailure.ts";
import { sessionsKeys } from "./sessionsKeys.ts";

// sessions-live FR-249, `ticket` BR-31: the session's « File de test », its ticket's too; pending until the list is read
// again, so that the switch never goes back in between.
export function useTestChoiceMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, isTested }: { id: string; isTested: boolean }) => {
      const { error } = await api.PUT("/v1/sessions/{id}/test-choice", { params: { path: { id } }, body: { isTested } });
      if (error !== undefined) throw actionFailureOf(error);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: sessionsKeys.list() }),
  });
}
