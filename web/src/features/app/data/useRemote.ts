import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";

const remoteKey = ["remote"] as const;

// app FR-17: the phone mode, machine-wide, read again every 5 s so that a switch turned on another device shows here.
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

export function useSaveRemoteMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (phone: boolean) => {
      const { data, error } = await api.PUT("/v1/remote", { body: { phone } });
      if (error !== undefined) throw new Error(problemMessage(error));
      return data;
    },
    onSuccess: (data) => queryClient.setQueryData(remoteKey, data),
  });
}
