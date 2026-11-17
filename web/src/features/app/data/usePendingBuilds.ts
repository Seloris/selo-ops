import { useQuery } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";

const pendingBuildsKey = ["builds", "pending"] as const;

// `app` FR-22: the rebuilds on landing left behind, read again every 5 s so that the banner goes once the target builds.
export function usePendingBuildsQuery() {
  return useQuery({
    queryKey: pendingBuildsKey,
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/builds/pending");
      if (error !== undefined) throw new Error(problemMessage(error));
      return data.pending;
    },
    refetchInterval: 5000,
  });
}
