import { useQuery } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import { bugsKeys } from "./bugsKeys.ts";

// sessions-live FR-100, FR-107, FR-150: the list read again every 5 s; a failed refresh keeps the last one read.
export function useBugsQuery() {
  return useQuery({
    queryKey: bugsKeys.list(),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/bugs");
      if (error !== undefined) throw new Error(problemMessage(error));
      return data;
    },
    refetchInterval: 5_000,
  });
}
