import { useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import type { components } from "../../../api/schema.d.ts";
import { actionFailureOf } from "./actionFailure.ts";
import { sessionsKeys } from "./sessionsKeys.ts";

export type Reflection = components["schemas"]["Reflection"];
export type ReflectionSummary = components["schemas"]["ReflectionSummary"];
export type ReflectionProposal = components["schemas"]["ReflectionProposal"];

// sessions-live FR-212, `reflection` BR-05: a session's reflection, read once it ran, and a proposal's « Oui » or « Non ».
export function useReflection(sessionId: string | null, hasRun: boolean) {
  const queryClient = useQueryClient();
  const id = sessionId ?? "";
  // A second « Oui » or « Non » clicked before the first rendered its pending state is dropped, never sent.
  const isSending = useRef(false);
  const query = useQuery({
    queryKey: sessionsKeys.reflection(id),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/sessions/{id}/reflection", { params: { path: { id } } });
      if (error !== undefined) throw new Error(problemMessage(error));
      return data;
    },
    enabled: sessionId !== null && hasRun,
  });
  const settle = useMutation({
    mutationFn: async ({ index, isAccepted }: { index: number; isAccepted: boolean }) => {
      const { data, error } = await api.POST("/v1/sessions/{id}/reflection/proposals/{index}", { params: { path: { id, index } }, body: { isAccepted } });
      if (error !== undefined) throw actionFailureOf(error);
      return data;
    },
    onSuccess: (reflection) => queryClient.setQueryData(sessionsKeys.reflection(id), reflection),
    // The reflection (a proposal settled meanwhile, `proposal_settled`), the list's counts (FR-213) and a twin's settled with
    // it, read again; the ticket a plugin's « Oui » created too.
    onSettled: () => {
      isSending.current = false;
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: sessionsKeys.reflection(id) }),
        queryClient.invalidateQueries({ queryKey: sessionsKeys.list() }),
        queryClient.invalidateQueries({ queryKey: ["workbench"] }),
      ]);
    },
  });
  const settleOnce: typeof settle.mutate = (variables, options) => {
    if (isSending.current) return;
    isSending.current = true;
    settle.mutate(variables, options);
  };
  return { query, settle, settleOnce };
}
