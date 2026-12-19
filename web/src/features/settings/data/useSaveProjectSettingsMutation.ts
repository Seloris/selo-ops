import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import type { components } from "../../../api/schema.d.ts";
import { settingsKeys } from "./settingsKeys.ts";

export type ProjectSettingChanges = components["schemas"]["ProjectSeloSettingChanges"];

// projects FR-26: the keys changed, each a value or null for « Hérité » (`settings` BR-08), or the « Revue » choice (BR-34).
export function useSaveProjectSettingsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ projectId, changes }: { projectId: string; changes: ProjectSettingChanges }) => {
      const { data, error } = await api.PUT("/v1/projects/{id}/settings", { params: { path: { id: projectId } }, body: changes });
      if (error !== undefined) throw new Error(problemMessage(error));
      return data;
    },
    onSuccess: (data, { projectId }) => queryClient.setQueryData(settingsKeys.project(projectId), data),
  });
}
