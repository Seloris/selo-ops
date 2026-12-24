import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import { TRUST_STEP_HEADERS } from "../../trust/data/useTrust.ts";
import { useTrustStep } from "../../trust/pages/TrustStep.tsx";
import { sendAskingTrust } from "../../trust/ui/trustStep.ts";
import { sessionsKeys } from "./sessionsKeys.ts";
import { LaunchFailure } from "./useLaunchSessionMutation.ts";

// sessions-live FR-101, `dev-agent` BR-02: the project's recorded dev agent, else one just started; the list refreshed
// first, so that the detail opens on a listed session.
// FR-255: refused for trust, its step opens, then it starts.
export function useDevAgentMutation() {
  const queryClient = useQueryClient();
  const { ask } = useTrustStep();
  return useMutation({
    mutationFn: async (projectId: string) => {
      const { data, error } = await sendAskingTrust(() => api.POST("/v1/projects/{id}/dev-agent", { params: { path: { id: projectId } }, headers: TRUST_STEP_HEADERS }), ask);
      if (error !== undefined) throw new LaunchFailure(error.code ?? null, problemMessage(error));
      await queryClient.invalidateQueries({ queryKey: sessionsKeys.list() });
      return data;
    },
  });
}
