import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../api/client.ts";
import { ActionFailure, actionFailureOf } from "./actionFailure.ts";
import { sessionsKeys } from "./sessionsKeys.ts";

export interface BulkArchiveResult {
  done: string[];
  failed: { id: string; error: Error }[];
}

// sessions-live FR-79: each session archived as on its own (a CLI one stopped first, FR-65), all at once since a stop
// takes up to 30 s; one failing leaves the others archived.
export function useArchiveSessionsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (ids: string[]): Promise<BulkArchiveResult> => {
      const results = await Promise.allSettled(
        ids.map(async (id) => {
          const { error } = await api.PUT("/v1/sessions/{id}/archive", { params: { path: { id } } });
          if (error !== undefined) throw actionFailureOf(error);
        }),
      );
      const result: BulkArchiveResult = { done: [], failed: [] };
      results.forEach((r, i) => {
        const id = ids[i] ?? "";
        if (r.status === "fulfilled") result.done.push(id);
        else result.failed.push({ id, error: r.reason instanceof Error ? r.reason : new ActionFailure(null, String(r.reason)) });
      });
      return result;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: sessionsKeys.list() }),
  });
}
