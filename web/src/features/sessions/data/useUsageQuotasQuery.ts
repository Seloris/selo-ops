import { useQuery } from "@tanstack/react-query";
import { api } from "../../../api/client.ts";
import { sessionsKeys } from "./sessionsKeys.ts";

// sessions-live FR-104: the API asks Claude at most once every 5 minutes, so reading more often would show nothing new.
// The API keeps the quotas last read while Claude's answer is unavailable; a failed request is no error to show.
const USAGE_REFRESH_MS = 300_000;

export function useUsageQuotasQuery() {
  return useQuery({
    queryKey: sessionsKeys.usage(),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/usage");
      if (error !== undefined) throw new Error("usage unavailable");
      return data;
    },
    refetchInterval: USAGE_REFRESH_MS,
    retry: false,
  });
}
