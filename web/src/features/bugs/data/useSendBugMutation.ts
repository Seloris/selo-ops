import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import { bugsKeys } from "./bugsKeys.ts";

// bugs FR-03, `bug-monitor` BR-07: a bug sent to the monitor turns « lancé »; a refusal's message says why.
export function useSendBugMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await api.POST("/v1/bugs/{id}/send", { params: { path: { id } } });
      // The problem's code, which the page words itself (`sendErrorText`); its detail when it has none.
      if (error !== undefined) throw new Error(error.code ?? problemMessage(error));
      return data;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: bugsKeys.list() }),
  });
}
