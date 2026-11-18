import { useQuery } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";

const healthKey = ["health"] as const;

// app FR-03: the version the running API reports, read again every 5 s so that a restart of the API shows here.
export function useHealthQuery() {
  return useQuery({
    queryKey: healthKey,
    queryFn: async () => {
      const { data, error } = await api.GET("/health");
      if (error !== undefined) throw new Error(problemMessage(error));
      return data;
    },
    refetchInterval: 5000,
  });
}
