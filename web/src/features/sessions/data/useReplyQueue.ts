import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import { actionFailureOf } from "./actionFailure.ts";
import { sessionsKeys } from "./sessionsKeys.ts";
import { REFRESH_MS } from "./useSessionsQuery.ts";

// Module-level: a queue not read yet keeps its identity from one render to the next.
const NONE: never[] = [];

// sessions-live FR-151, `session` BR-59: the messages queued for the open session, read again every 5 s so that one sent
// at its turn's end leaves; queued and cancelled through the API, which keeps them.
export function useReplyQueue(id: string) {
  const client = useQueryClient();
  const key = sessionsKeys.queue(id);
  const query = useQuery({
    queryKey: key,
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/sessions/{id}/queue", { params: { path: { id } } });
      if (error !== undefined) throw new Error(problemMessage(error));
      return data.items;
    },
    enabled: id !== "",
    refetchInterval: REFRESH_MS,
  });
  const queue = useMutation({
    // `sessionId`: the session it was sent for, so that its refusal never shows on another one.
    mutationFn: async ({ sessionId, prompt, attachments }: { sessionId: string; prompt: string; attachments: string[] }) => {
      const { error } = await api.POST("/v1/sessions/{id}/queue", { params: { path: { id: sessionId } }, body: { prompt, attachments } });
      if (error !== undefined) throw actionFailureOf(error);
    },
    onSettled: (_data, _error, { sessionId }) => client.invalidateQueries({ queryKey: sessionsKeys.queue(sessionId) }),
  });
  const cancel = useMutation({
    mutationFn: async (itemId: string) => {
      const { error } = await api.DELETE("/v1/sessions/{id}/queue/{itemId}", { params: { path: { id, itemId } } });
      if (error !== undefined) throw actionFailureOf(error);
    },
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  });
  // FR-151: « Envoyer maintenant », the turn in progress interrupted; `typed`: the message being typed, sent after them.
  const sendNow = useMutation({
    mutationFn: async (typed: { sessionId: string; prompt: string; attachments: string[] } | undefined) => {
      const { error } = await api.POST("/v1/sessions/{id}/queue/send", {
        params: { path: { id: typed?.sessionId ?? id } },
        ...(typed === undefined ? {} : { body: { prompt: typed.prompt, attachments: typed.attachments } }),
      });
      if (error !== undefined) throw actionFailureOf(error);
    },
    onSettled: (_data, _error, typed) => Promise.all([client.invalidateQueries({ queryKey: sessionsKeys.queue(typed?.sessionId ?? id) }), client.invalidateQueries({ queryKey: sessionsKeys.list() })]),
  });
  return { items: query.data ?? NONE, isError: query.isError, queue, cancel, sendNow };
}
