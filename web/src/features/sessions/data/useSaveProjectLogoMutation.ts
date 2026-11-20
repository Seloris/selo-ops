import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import type { components } from "../../../api/schema.d.ts";
import { sessionsKeys } from "./sessionsKeys.ts";

// sessions-live FR-119: null removes the logo, the default one drawn again.
export function useSaveProjectLogoMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ projectId, logo }: { projectId: string; logo: components["schemas"]["ProjectLogo"] | null }) => {
      const { data, error } = await api.PUT("/v1/project-logos", { body: { projectId, logo } });
      if (error !== undefined) throw new Error(problemMessage(error));
      return data.logos;
    },
    onSuccess: (logos) => queryClient.setQueryData(sessionsKeys.logos(), logos),
  });
}
