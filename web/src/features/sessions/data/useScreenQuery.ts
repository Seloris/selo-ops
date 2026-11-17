import { useQuery } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import { sessionsKeys } from "./sessionsKeys.ts";
import { REFRESH_MS } from "./useSessionsQuery.ts";

// sessions-live FR-76, `session` BR-34: read while the « Écran » tab of a session that has one shows, then every 5 s; never
// retried, since a retried timeout would hold `claude` processes 20 s per tick: a failed read waits for the next one.
export function useScreenQuery(id: string, isEnabled: boolean) {
  return useQuery({
    queryKey: sessionsKeys.screen(id),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/sessions/{id}/screen", { params: { path: { id } } });
      if (error !== undefined) throw new Error(problemMessage(error));
      return data;
    },
    enabled: isEnabled && id !== "",
    refetchInterval: REFRESH_MS,
    retry: false,
  });
}
