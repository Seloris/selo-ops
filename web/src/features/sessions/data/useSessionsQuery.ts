import { useQuery } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import { withProposals } from "./sessionView.ts";
import { sessionsKeys } from "./sessionsKeys.ts";

// sessions-live FR-02: the export is read again every 5 s.
export const REFRESH_MS = 5000;

// `inBackground`: the app shell reads the list on every page and on while its window is hidden, for the icon's look
// (app FR-24, FR-25) and the desktop bridge's badge and notifications (`desktop` FR-05, FR-06).
export function useSessionsQuery({ inBackground = false }: { inBackground?: boolean } = {}) {
  return useQuery({
    refetchIntervalInBackground: inBackground,
    queryKey: sessionsKeys.list(),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/sessions");
      if (error !== undefined) throw new Error(problemMessage(error));
      return withProposals(data);
    },
    refetchInterval: REFRESH_MS,
  });
}
