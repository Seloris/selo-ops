import { useQuery } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import { sessionsKeys } from "./sessionsKeys.ts";

// sessions-live FR-02: the export is read again every 5 s.
export const REFRESH_MS = 5000;

// `enabled`: the app shell reads the list only for the desktop app; `inBackground`: it reads on while its window is
// hidden, which drives the badge and the notifications (`desktop` FR-05, FR-06).
export function useSessionsQuery({ enabled = true, inBackground = false }: { enabled?: boolean; inBackground?: boolean } = {}) {
  return useQuery({
    enabled,
    refetchIntervalInBackground: inBackground,
    queryKey: sessionsKeys.list(),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/sessions");
      if (error !== undefined) throw new Error(problemMessage(error));
      return data;
    },
    refetchInterval: REFRESH_MS,
  });
}
