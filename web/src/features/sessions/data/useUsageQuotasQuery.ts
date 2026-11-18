import { useQuery } from "@tanstack/react-query";
import { api } from "../../../api/client.ts";
import { sessionsKeys } from "./sessionsKeys.ts";

// sessions-live FR-104: the API asks Claude at most once a minute, so reading more often would show nothing new. A failed
// read is no error to show: the quotas just stay hidden.
const USAGE_REFRESH_MS = 60_000;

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
