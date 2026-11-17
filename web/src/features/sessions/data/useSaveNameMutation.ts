import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import { sessionsKeys } from "./sessionsKeys.ts";

// An empty text clears the name (`session` BR-37).
export function useSaveNameMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, text }: { id: string; text: string }) => {
      const { error } = await api.PUT("/v1/sessions/{id}/name", { params: { path: { id } }, body: { text } });
      if (error !== undefined) throw new Error(problemMessage(error));
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: sessionsKeys.list() }),
  });
}
