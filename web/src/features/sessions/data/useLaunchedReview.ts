import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../api/client.ts";
import { writeStored } from "../../../shared/lib/storage.ts";
import { pendingKey } from "../ui/guidedView.ts";
import { actionFailureOf } from "./actionFailure.ts";
import { sessionsKeys } from "./sessionsKeys.ts";

// sessions-live FR-245, FR-246, `session` BR-109, BR-110: a guided review launched on a finished session, « Réessayer » the
// same way, and « Annuler » or « Fermer » before anything is sent.
export async function launchReview({ id, runId }: { id: string; runId: string }): Promise<void> {
  const { error } = await api.PUT("/v1/sessions/{id}/launched-review", { params: { path: { id } }, body: { runId } });
  if (error !== undefined) throw actionFailureOf(error);
  // The edits a former review left pending here were made on its own list: `merged` says them lost.
  writeStored(pendingKey(id), null);
}

export function useLaunchedReview() {
  const queryClient = useQueryClient();
  const readAgain = () => queryClient.invalidateQueries({ queryKey: sessionsKeys.list() });
  const launch = useMutation({
    mutationFn: launchReview,
    onSettled: readAgain,
  });
  const cancel = useMutation({
    mutationFn: async (id: string) => {
      const { error, response } = await api.DELETE("/v1/sessions/{id}/launched-review", { params: { path: { id } } });
      // Gone already: closed on another device.
      if (error !== undefined && response.status !== 404) throw actionFailureOf(error);
      // The edits of a review that failed on the way go with it.
      writeStored(pendingKey(id), null);
    },
    onSettled: readAgain,
  });
  return { launch, cancel };
}
