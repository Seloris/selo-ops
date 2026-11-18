import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../api/client.ts";
import type { components } from "../../../api/schema.d.ts";
import { actionFailureOf } from "./actionFailure.ts";
import type { Agent } from "./sessionView.ts";
import { sessionsKeys } from "./sessionsKeys.ts";

type AgentModel = components["schemas"]["AgentModel"];

// sessions-live FR-103: an agent switched off or on (`isEnabled`), its model saved (`model`, `settings` BR-12), or reset
// (neither); the list refreshed after.
export function useAgentMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ agent, isEnabled, model }: { agent: Agent; isEnabled?: boolean; model?: AgentModel }) => {
      const path = { id: agent.targetId, kind: agent.kind };
      const { error } =
        isEnabled === undefined && model === undefined
          ? await api.POST("/v1/projects/{id}/agents/{kind}/reset", { params: { path } })
          : await api.PUT("/v1/projects/{id}/agents/{kind}", { params: { path }, body: { ...(isEnabled === undefined ? {} : { isEnabled }), ...(model === undefined ? {} : { model }) } });
      if (error !== undefined) throw actionFailureOf(error);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: sessionsKeys.list() }),
  });
}
