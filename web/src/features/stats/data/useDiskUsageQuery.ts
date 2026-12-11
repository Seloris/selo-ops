import { useQuery } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import { statsKeys } from "./statsKeys.ts";

// stats FR-12: measured each time the page opens, apart from the stats, so that the walk never holds them up; no
// refresh while it stays open.
export function useDiskUsageQuery() {
  return useQuery({
    queryKey: statsKeys.disk(),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/stats/disk");
      if (error !== undefined) throw new Error(problemMessage(error));
      return data;
    },
    // Back on the page, the loading text again, never the sizes measured last time.
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}
