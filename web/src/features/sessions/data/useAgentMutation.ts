import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../api/client.ts";
import { actionFailureOf } from "./actionFailure.ts";
import type { Agent } from "./sessionView.ts";
import { sessionsKeys } from "./sessionsKeys.ts";

// sessions-live FR-103: an agent switched off or on (`isEnabled`), or reset (no `isEnabled`); the list refreshed after.
export function useAgentMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ agent, isEnabled }: { agent: Agent; isEnabled?: boolean }) => {
      const path = { id: agent.targetId, kind: agent.kind };
      const { error } =
        isEnabled === undefined
          ? await api.POST("/v1/projects/{id}/agents/{kind}/reset", { params: { path } })
          : await api.PUT("/v1/projects/{id}/agents/{kind}", { params: { path }, body: { isEnabled } });
      if (error !== undefined) throw actionFailureOf(error);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: sessionsKeys.list() }),
  });
}
