import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../api/client.ts";
import type { paths } from "../../../api/schema.d.ts";
import { actionFailureOf } from "./actionFailure.ts";
import { sessionsKeys } from "./sessionsKeys.ts";

export type WaitAnswerBody = NonNullable<paths["/v1/sessions/{id}/waits/{stamp}/answer"]["post"]["requestBody"]>["content"]["application/json"];

// sessions-live FR-75, `session` BR-33: the answer to a question or a permission a session's hook waits on.
export function useAnswerWaitMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, stamp, body }: { id: string; stamp: string; body: WaitAnswerBody }) => {
      const { error } = await api.POST("/v1/sessions/{id}/waits/{stamp}/answer", { params: { path: { id, stamp } }, body });
      if (error !== undefined) throw actionFailureOf(error);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: sessionsKeys.list() }),
  });
}
