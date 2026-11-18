import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import { bugsKeys } from "./bugsKeys.ts";
import { BugsFailure } from "./useBugsQuery.ts";

// bugs FR-09, `bug-monitor` BR-09: a bug deleted for good; a failed deletion keeps it, its code worded by the page.
export function useDeleteBugMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await api.DELETE("/v1/bugs/{id}", { params: { path: { id } } });
      if (error !== undefined) throw new BugsFailure(error.code ?? null, error.detail ?? null, problemMessage(error));
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: bugsKeys.list() }),
  });
}
