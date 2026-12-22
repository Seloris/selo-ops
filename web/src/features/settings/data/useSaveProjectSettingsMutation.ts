import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import type { components } from "../../../api/schema.d.ts";
import { settingsKeys } from "./settingsKeys.ts";

export type ProjectSettingChanges = components["schemas"]["ProjectSeloSettingChanges"];

// `settings` BR-41: the problem's code tells why « File de test » is refused.
export class ProjectSettingsFailure extends Error {
  readonly code: string | null;

  constructor(code: string | null, message: string) {
    super(message);
    this.code = code;
    this.name = "ProjectSettingsFailure";
  }
}

// projects FR-26: the keys changed, each a value or null for « Hérité » (`settings` BR-08), or the « Revue » choice (BR-34).
export function useSaveProjectSettingsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ projectId, changes }: { projectId: string; changes: ProjectSettingChanges }) => {
      const { data, error } = await api.PUT("/v1/projects/{id}/settings", { params: { path: { id: projectId } }, body: changes });
      if (error !== undefined) throw new ProjectSettingsFailure(error.code ?? null, problemMessage(error));
      return data;
    },
    onSuccess: (data, { projectId }) => queryClient.setQueryData(settingsKeys.project(projectId), data),
  });
}
