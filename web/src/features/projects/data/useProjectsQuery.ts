import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import { projectsKeys } from "./projectsKeys.ts";

// projects FR-01: the export is read again every 5 s.
export const REFRESH_MS = 5000;

const projectsQuery = {
  queryKey: projectsKeys.list(),
  queryFn: async () => {
    const { data, error } = await api.GET("/v1/projects");
    if (error !== undefined) throw new Error(problemMessage(error));
    return data;
  },
};

// `enabled`: sessions-live reads it only while its « Nouvelle session » window is open (FR-44).
export function useProjectsQuery({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({ ...projectsQuery, enabled, refetchInterval: REFRESH_MS });
}

// sessions-live FR-66: the projects read once, when an « Action suivante » starts a new session, from the cache when fresh.
export function useFetchProjects() {
  const queryClient = useQueryClient();
  return () => queryClient.fetchQuery({ ...projectsQuery, staleTime: REFRESH_MS });
}
