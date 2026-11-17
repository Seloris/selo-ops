import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import { bugsKeys } from "./bugsKeys.ts";
import { BugsFailure } from "./useBugsQuery.ts";

// bugs FR-03, `bug-monitor` BR-07: a bug sent to the monitor turns « lancé »; a refusal's message says why.
export function useSendBugMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await api.POST("/v1/bugs/{id}/send", { params: { path: { id } } });
      if (error !== undefined) throw new BugsFailure(error.code ?? null, error.detail ?? null, problemMessage(error));
      return data;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: bugsKeys.list() }),
  });
}
