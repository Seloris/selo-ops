import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../api/client.ts";
import { actionFailureOf } from "./actionFailure.ts";
import { sessionsKeys } from "./sessionsKeys.ts";

// sessions-live FR-99, `researcher` BR-07: a bug reported from a session, with the person's text; its bug research starts,
// listed at once.
export function useBugReportMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, text }: { id: string; text: string }) => {
      const { error } = await api.POST("/v1/sessions/{id}/bug-report", { params: { path: { id } }, body: { text } });
      if (error !== undefined) throw actionFailureOf(error);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: sessionsKeys.list() }),
  });
}
