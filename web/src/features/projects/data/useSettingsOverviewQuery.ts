import { useQuery } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import { projectsKeys } from "./projectsKeys.ts";

// projects FR-31, `project` BR-32: read each time the window opens, never polled.
export function useSettingsOverviewQuery(projectId: string | null) {
  return useQuery({
    queryKey: projectsKeys.settingsOverview(projectId ?? ""),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/projects/{id}/settings-overview", { params: { path: { id: projectId ?? "" } } });
      if (error !== undefined) throw new Error(problemMessage(error));
      return data;
    },
    enabled: projectId !== null,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
    retry: false,
  });
}
