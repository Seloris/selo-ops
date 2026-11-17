import { useQuery } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";

const remoteKey = ["remote"] as const;

// app FR-17: the phone mode, machine-wide, read again every 5 s so that a change made on another device shows here.
export function useRemoteQuery() {
  return useQuery({
    queryKey: remoteKey,
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/remote");
      if (error !== undefined) throw new Error(problemMessage(error));
      return data;
    },
    refetchInterval: 5000,
  });
}
