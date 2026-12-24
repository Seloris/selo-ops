import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../api/client.ts";
import type { components } from "../../../api/schema.d.ts";
import { TRUST_STEP_HEADERS } from "../../trust/data/useTrust.ts";
import { useTrustStep } from "../../trust/pages/TrustStep.tsx";
import { sendAskingTrust } from "../../trust/ui/trustStep.ts";
import { actionFailureOf } from "./actionFailure.ts";
import type { Agent } from "./sessionView.ts";
import { sessionsKeys } from "./sessionsKeys.ts";

type AgentModel = components["schemas"]["AgentModel"];

// sessions-live FR-103: an agent switched off or on (`isEnabled`), its model saved (`model`, `settings` BR-12), or reset
// (neither); the list refreshed after. FR-255: a start refused for trust opens its step, then goes.
export function useAgentMutation() {
  const queryClient = useQueryClient();
  const { ask } = useTrustStep();
  return useMutation({
    mutationFn: async ({ agent, isEnabled, model }: { agent: Agent; isEnabled?: boolean; model?: AgentModel }) => {
      const path = { id: agent.targetId, kind: agent.kind };
      const send = async () =>
        isEnabled === undefined && model === undefined
          ? await api.POST("/v1/projects/{id}/agents/{kind}/reset", { params: { path }, headers: TRUST_STEP_HEADERS })
          : await api.PUT("/v1/projects/{id}/agents/{kind}", { params: { path }, headers: TRUST_STEP_HEADERS, body: { ...(isEnabled === undefined ? {} : { isEnabled }), ...(model === undefined ? {} : { model }) } });
      const { error } = await sendAskingTrust(send, ask);
      if (error !== undefined) throw actionFailureOf(error);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: sessionsKeys.list() }),
  });
}
