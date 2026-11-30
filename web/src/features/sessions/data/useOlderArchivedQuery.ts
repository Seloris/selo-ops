import { useQuery } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import { sessionsKeys } from "./sessionsKeys.ts";

// sessions-live FR-17, `session` BR-64: the archived sessions older than « Archivées récentes », read while « Archivées »
// is unfolded, never on the 5 s refresh.
export function useOlderArchivedQuery(isEnabled: boolean) {
  return useQuery({
    queryKey: sessionsKeys.olderArchived(),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/sessions/archived");
      if (error !== undefined) throw new Error(problemMessage(error));
      return data.sessions;
    },
    enabled: isEnabled,
  });
}
