import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { api, problemMessage } from "../../../api/client.ts";
import { joinMessages, type Conversation } from "./conversation.ts";
import { sessionsKeys } from "./sessionsKeys.ts";
import { REFRESH_MS } from "./useSessionsQuery.ts";

async function readConversation(id: string, query: { before?: string; from?: string }): Promise<Conversation> {
  const { data, error } = await api.GET("/v1/sessions/{id}/conversation", { params: { path: { id }, query } });
  if (error !== undefined) throw new Error(problemMessage(error));
  return data;
}

// sessions-live FR-68, `session` BR-27: the latest 200 messages, read again every 5 s while the section is unfolded (never
// folded), `from` the oldest of the first read, so the thread grows below and never leaves a hole under an older page;
// each older page its own query, read once (`useInfiniteQuery` would read every page again).
export function useConversationQuery(id: string, isEnabled: boolean) {
  const client = useQueryClient();
  // Each session's anchor, the `before` of its first read (0: the transcript's start), kept across a failed or
  // unavailable read, so the next one never starts a new page above a hole.
  const anchors = useRef(new Map<string, number>());
  const live = useQuery({
    queryKey: sessionsKeys.conversation(id),
    queryFn: async () => {
      const cached = client.getQueryData<Conversation>(sessionsKeys.conversation(id));
      const from = anchors.current.get(id) ?? (cached?.isAvailable ? (cached.before ?? 0) : undefined);
      const data = await readConversation(id, from === undefined ? {} : { from: String(from) });
      if (data.isAvailable) anchors.current.set(id, from ?? data.before ?? 0);
      return data;
    },
    enabled: isEnabled && id !== "",
    refetchInterval: REFRESH_MS,
  });
  // The offsets « Plus anciens » asked for, newest first, for this session only.
  const [older, setOlder] = useState<{ id: string; befores: number[] }>({ id, befores: [] });
  const befores = older.id === id ? older.befores : [];
  const pages = useQueries({
    queries: befores.map((before) => ({
      queryKey: sessionsKeys.conversationPage(id, before),
      queryFn: () => readConversation(id, { before: String(before) }),
      staleTime: Infinity,
    })),
  });
  // The oldest page read: the live one until « Plus anciens »; one still loading or failed keeps the button.
  const oldestPage = befores.length === 0 ? live : pages[pages.length - 1];
  const isLoadingOlder = pages.some((p) => p.isFetching);
  const olderBefore = oldestPage?.data?.before ?? null;
  return {
    messages: joinMessages([...pages.map((p) => p.data?.messages), live.data?.messages]),
    isAvailable: live.data?.isAvailable ?? true,
    isLoading: live.isPending,
    error: live.isError ? live.error.message : null,
    hasOlder: olderBefore !== null || (befores.length > 0 && oldestPage?.data === undefined),
    isLoadingOlder,
    loadOlder: () => {
      if (isLoadingOlder) return;
      // A page that failed is read again; its staleTime never would.
      if (befores.length > 0 && oldestPage?.isError) void oldestPage.refetch();
      else if (olderBefore !== null) setOlder({ id, befores: [...befores, olderBefore] });
    },
  };
}

export type ConversationThread = ReturnType<typeof useConversationQuery>;
