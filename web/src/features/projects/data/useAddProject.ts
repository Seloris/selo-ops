import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import type { components } from "../../../api/schema.d.ts";
import { sessionsKeys } from "../../sessions/data/sessionsKeys.ts";
import { useQuotaConfirm } from "../../sessions/ui/QuotaConfirm.tsx";
import { sendAskingQuota } from "../../sessions/ui/usageQuotas.ts";
import { projectsKeys } from "./projectsKeys.ts";

export type AddProject = Omit<components["schemas"]["AddProject"], "isQuotaOverride">;

// projects FR-29: a refusal or a failure, by the problem's code, worded by the window.
export class AddProjectFailure extends Error {
  readonly code: string | null;
  constructor(code: string | null, message: string) {
    super(message);
    this.code = code;
    this.name = "AddProjectFailure";
  }
}

// projects FR-28: what a folder is, read for « Dossier existant » once its path is typed; never polled.
export function useFolderCheckQuery(path: string | null) {
  return useQuery({
    queryKey: projectsKeys.folder(path ?? ""),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/projects/folder", { params: { query: { path: path ?? "" } } });
      if (error !== undefined) throw new AddProjectFailure(error.code ?? null, problemMessage(error));
      return data;
    },
    enabled: path !== null,
    staleTime: 0,
    refetchOnWindowFocus: false,
    retry: false,
  });
}

// `project` BR-30, BR-31: a project added, then its setup session started or the project rescanned; a setup the quota
// holds asks the person first (`session` BR-68).
export function useAddProjectMutation() {
  const queryClient = useQueryClient();
  const askQuota = useQuotaConfirm();
  return useMutation({
    mutationFn: async (body: AddProject) => {
      const { data, error } = await sendAskingQuota((isQuotaOverride) => api.POST("/v1/projects", { body: isQuotaOverride ? { ...body, isQuotaOverride } : body }), askQuota);
      if (error !== undefined) throw new AddProjectFailure(error.code ?? null, problemMessage(error));
      return data;
    },
    onSuccess: (data) =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: projectsKeys.list() }),
        data.outcome === "setup" ? queryClient.invalidateQueries({ queryKey: sessionsKeys.list() }) : undefined,
      ]),
  });
}
