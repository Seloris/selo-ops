import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";

export const deliveriesKeys = { all: ["deliveries"] as const };

// deliveries FR-01, FR-05: every project's landed entries. git blames each project's changelog behind it, so read once a
// minute, as the Journal's links (`projects` FR-18), never on a 5 s refresh; the last read stays while the next one runs.
export function useDeliveriesQuery() {
  return useQuery({
    queryKey: deliveriesKeys.all,
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/deliveries");
      if (data === undefined) throw new Error(problemMessage(error));
      return data.projects;
    },
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
    refetchOnWindowFocus: false,
  });
}
