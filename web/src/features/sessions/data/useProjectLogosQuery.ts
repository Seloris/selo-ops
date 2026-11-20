import { useQuery } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import { sessionsKeys } from "./sessionsKeys.ts";

// sessions-live FR-118: the logos the person customised, by the sessions list's project id.
export function useProjectLogosQuery() {
  return useQuery({
    queryKey: sessionsKeys.logos(),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/project-logos");
      if (error !== undefined) throw new Error(problemMessage(error));
      return data.logos;
    },
  });
}
