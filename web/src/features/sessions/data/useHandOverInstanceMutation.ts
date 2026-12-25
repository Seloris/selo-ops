import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../api/client.ts";
import { InstanceFailure, type InstanceProgram } from "./actionFailure.ts";
import { sessionsKeys } from "./sessionsKeys.ts";

// sessions-live FR-257, `server` BR-14: « Tu peux prendre la main », or « Passer en premier »; `programs`: those confirmed.
export function useHandOverInstanceMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, programs }: { id: string; programs?: InstanceProgram[] }) => {
      const { data, error } = await api.POST("/v1/sessions/{id}/instance", {
        params: { path: { id } },
        body: programs === undefined ? {} : { programs: programs.map(({ port, pid }) => ({ port, pid })) },
      });
      if (error !== undefined) throw new InstanceFailure(error);
      return data.action;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: sessionsKeys.list() }),
  });
}
