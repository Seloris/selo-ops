import { useQuery } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import { sessionsKeys } from "./sessionsKeys.ts";
import { REFRESH_MS } from "./useSessionsQuery.ts";

// `session` BR-64: the session whole (its runs, trail and subagents) while its detail shows, read again with the list
// (sessions-live FR-02).
export function useSessionQuery(id: string) {
  return useQuery({
    queryKey: sessionsKeys.session(id),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/sessions/{id}", { params: { path: { id } } });
      if (error !== undefined) throw new Error(problemMessage(error));
      return data;
    },
    enabled: id !== "",
    refetchInterval: REFRESH_MS,
  });
}
