import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import type { components } from "../../../api/schema.d.ts";
import { bugsKeys } from "./bugsKeys.ts";
import { BugsFailure } from "./useBugsQuery.ts";

// bugs FR-06, `bug-monitor` BR-09: a bug's status set by hand; a failed write keeps it, its code worded by the page.
export function useSetBugStatusMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, status }: { id: string; status: components["schemas"]["Bug"]["status"] }) => {
      const { data, error } = await api.PATCH("/v1/bugs/{id}", { params: { path: { id } }, body: { status } });
      if (error !== undefined) throw new BugsFailure(error.code ?? null, error.detail ?? null, problemMessage(error));
      return data;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: bugsKeys.list() }),
  });
}
