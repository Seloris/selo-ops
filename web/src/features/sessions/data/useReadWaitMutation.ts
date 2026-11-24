import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../api/client.ts";
import { actionFailureOf } from "./actionFailure.ts";
import { sessionsKeys } from "./sessionsKeys.ts";

// sessions-live FR-152, `session` BR-61: « J'ai lu » on a question a session's wait holds; nothing answered.
export function useReadWaitMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, stamp }: { id: string; stamp: string }) => {
      const { error } = await api.POST("/v1/sessions/{id}/waits/{stamp}/read", { params: { path: { id, stamp } } });
      if (error !== undefined) throw actionFailureOf(error);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: sessionsKeys.list() }),
  });
}
