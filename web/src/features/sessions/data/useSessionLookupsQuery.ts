import { useQueries } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import { sessionsKeys } from "./sessionsKeys.ts";

// Module-level, so that the sessions found keep their identity from one render to the next.
const found = <T,>(results: { data?: T }[]): T[] => results.flatMap((r) => (r.data === undefined ? [] : [r.data]));

// sessions-live FR-161: the sessions a conversation names by their full id and the list does not hold (an old archive,
// `session` BR-64), each read once; an id that names no session fails and stays plain text.
export function useSessionLookupsQuery(ids: readonly string[]) {
  return useQueries({
    queries: ids.map((id) => ({
      queryKey: sessionsKeys.lookup(id),
      queryFn: async () => {
        const { data, error } = await api.GET("/v1/sessions/{id}", { params: { path: { id } } });
        if (error !== undefined) throw new Error(problemMessage(error));
        return data;
      },
      // Once: an id that names no session has no data, so TanStack would read it again on each focus or mount.
      staleTime: Infinity,
      retry: false,
      refetchOnWindowFocus: false,
      refetchOnMount: false,
      refetchOnReconnect: false,
    })),
    combine: found,
  });
}
