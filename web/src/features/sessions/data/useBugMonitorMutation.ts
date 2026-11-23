import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import { sessionsKeys } from "./sessionsKeys.ts";
import { LaunchFailure } from "./useLaunchSessionMutation.ts";

// sessions-live FR-103, `bug-monitor` BR-02: Selo Ops' recorded bug monitor, else one just started, as the dev agent's.
export function useBugMonitorMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (projectId: string) => {
      const { data, error } = await api.POST("/v1/projects/{id}/bug-monitor", { params: { path: { id: projectId } } });
      if (error !== undefined) throw new LaunchFailure(error.code ?? null, problemMessage(error));
      await queryClient.invalidateQueries({ queryKey: sessionsKeys.list() });
      return data;
    },
  });
}
