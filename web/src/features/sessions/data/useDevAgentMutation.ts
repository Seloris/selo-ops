import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import { sessionsKeys } from "./sessionsKeys.ts";
import { LaunchFailure } from "./useLaunchSessionMutation.ts";

// sessions-live FR-101, `dev-agent` BR-02: the project's recorded dev agent, else one just started; the list refreshed
// first, so that the detail opens on a listed session.
export function useDevAgentMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (projectId: string) => {
      const { data, error } = await api.POST("/v1/projects/{id}/dev-agent", { params: { path: { id: projectId } } });
      if (error !== undefined) throw new LaunchFailure(error.code ?? null, problemMessage(error));
      await queryClient.invalidateQueries({ queryKey: sessionsKeys.list() });
      return data;
    },
  });
}
