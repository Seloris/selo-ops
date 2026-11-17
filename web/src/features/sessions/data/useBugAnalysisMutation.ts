import { useMutation } from "@tanstack/react-query";
import { api } from "../../../api/client.ts";
import { actionFailureOf } from "./actionFailure.ts";

// sessions-live FR-99, `bug-monitor` BR-08: a session sent to the bug monitor, with the person's text (empty: none).
// Queued for the monitor only: no query of the page changes.
export function useBugAnalysisMutation() {
  return useMutation({
    mutationFn: async ({ id, text }: { id: string; text: string }) => {
      const { error } = await api.POST("/v1/sessions/{id}/bug-analysis", { params: { path: { id } }, body: { text } });
      if (error !== undefined) throw actionFailureOf(error);
    },
  });
}
