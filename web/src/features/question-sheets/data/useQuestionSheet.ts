import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import { actionFailureOf } from "../../sessions/data/actionFailure.ts";
import { sessionsKeys } from "../../sessions/data/sessionsKeys.ts";
import { REFRESH_MS } from "../../sessions/data/useSessionsQuery.ts";
import { useQuotaConfirm } from "../../sessions/ui/QuotaConfirm.tsx";
import { sendAskingQuota } from "../../sessions/ui/usageQuotas.ts";
import type { QuestionSheet } from "../ui/sheetView.ts";

export const questionSheetsKeys = {
  all: ["question-sheets"] as const,
  sheet: (sessionId: string) => [...questionSheetsKeys.all, sessionId] as const,
  thread: (sessionId: string, discussionId: string) => [...questionSheetsKeys.sheet(sessionId), "thread", discussionId] as const,
};

// sessions-live FR-167: a session's sheet, read again every 5 s while it shows; null while the session has none.
export function useQuestionSheetQuery(sessionId: string) {
  return useQuery({
    queryKey: questionSheetsKeys.sheet(sessionId),
    queryFn: async () => {
      const { data, error, response } = await api.GET("/v1/sessions/{id}/question-sheet", { params: { path: { id: sessionId } } });
      if (response.status === 404) return null;
      if (error !== undefined) throw new Error(problemMessage(error));
      return data;
    },
    refetchInterval: REFRESH_MS,
  });
}

// Each change gives the sheet back: kept as the query's data; the list's counts and the session's queue read again.
function useSheetMutation<V>(run: (sessionId: string, vars: V) => Promise<QuestionSheet>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ sessionId, ...vars }: { sessionId: string } & V) => run(sessionId, vars as V),
    onSuccess: (sheet, { sessionId }) => client.setQueryData(questionSheetsKeys.sheet(sessionId), sheet),
    onSettled: (_sheet, _error, { sessionId }) =>
      Promise.all([client.invalidateQueries({ queryKey: sessionsKeys.list() }), client.invalidateQueries({ queryKey: sessionsKeys.queue(sessionId) })]),
  });
}

const path = (id: string) => ({ params: { path: { id } } });

// sessions-live FR-166, FR-169, `question-sheet` BR-02: ask the session for its sheet, or for an update.
export const useAskSheetMutation = () =>
  useSheetMutation<{ isWithSubSessions: boolean }>(async (id, body) => {
    const { data, error } = await api.POST("/v1/sessions/{id}/question-sheet/ask", { ...path(id), body });
    if (error !== undefined) throw actionFailureOf(error);
    return data;
  });

// The other changes of a shown sheet, for its session.
export function useSheetActions(sessionId: string) {
  // `question-sheet` BR-05, BR-06: one point's text or « D'accord », the last write winning.
  const answer = useSheetMutation<{ number: string; text?: string; isAgreed?: boolean }>(async (id, { number, ...body }) => {
    const { data, error } = await api.PUT("/v1/sessions/{id}/question-sheet/points/{number}", { params: { path: { id, number } }, body });
    if (error !== undefined) throw actionFailureOf(error);
    return data;
  });
  // sessions-live FR-173, `question-sheet` BR-08: the points picked.
  const send = useSheetMutation<{ numbers: string[] }>(async (id, body) => {
    const { data, error } = await api.POST("/v1/sessions/{id}/question-sheet/send", { ...path(id), body });
    if (error !== undefined) throw actionFailureOf(error);
    return data;
  });
  // `question-sheet` BR-14.
  const close = useSheetMutation<{ isSending: boolean }>(async (id, body) => {
    const { data, error } = await api.POST("/v1/sessions/{id}/question-sheet/close", { ...path(id), body });
    if (error !== undefined) throw actionFailureOf(error);
    return data;
  });
  const reopen = useSheetMutation<Record<never, never>>(async (id) => {
    const { data, error } = await api.POST("/v1/sessions/{id}/question-sheet/reopen", path(id));
    if (error !== undefined) throw actionFailureOf(error);
    return data;
  });
  // « Voir le message »: the very text a send of these points gives; nothing is sent.
  const preview = useMutation({
    mutationFn: async (numbers: string[]) => {
      const { data, error } = await api.POST("/v1/sessions/{id}/question-sheet/preview", { ...path(sessionId), body: { numbers } });
      if (error !== undefined) throw actionFailureOf(error);
      return data;
    },
  });
  // sessions-live FR-171, `question-sheet` BR-10: a message to « Fiche », to one opened apart, or opening one for its points;
  // a first one at the quota's threshold asks the person first (`session` BR-68).
  const askQuota = useQuotaConfirm();
  const discuss = useSheetMutation<{ discussion: string; text: string; numbers: string[] }>(async (id, body) => {
    const { data, error } = await sendAskingQuota((isQuotaOverride) => api.POST("/v1/sessions/{id}/question-sheet/discussions/messages", { ...path(id), body: { ...body, isQuotaOverride } }), askQuota);
    if (error !== undefined) throw actionFailureOf(error);
    return data;
  });
  // FR-172: « Fermer cette discussion ».
  const closeDiscussion = useSheetMutation<{ discussionId: string }>(async (id, { discussionId }) => {
    const { data, error } = await api.POST("/v1/sessions/{id}/question-sheet/discussions/{discussionId}/close", { params: { path: { id, discussionId } } });
    if (error !== undefined) throw actionFailureOf(error);
    return data;
  });
  // `question-sheet` BR-11: « Accepter », « Remplacer ma réponse », « Non ».
  const settle = useSheetMutation<{ discussionId: string; conclusionId: string; action: "accept" | "replace" | "refuse" }>(async (id, { discussionId, conclusionId, action }) => {
    const { data, error } = await api.POST("/v1/sessions/{id}/question-sheet/discussions/{discussionId}/conclusions/{conclusionId}", { params: { path: { id, discussionId, conclusionId } }, body: { action } });
    if (error !== undefined) throw actionFailureOf(error);
    return data;
  });
  return { answer, send, close, reopen, preview, discuss, closeDiscussion, settle };
}

// sessions-live FR-171: a discussion's thread, Selo Ops' frame left out, read again every 5 s, in the shape the sessions'
// thread reads. shortcut: its latest 200 messages only, no « Plus anciens »; add older pages if discussions grow longer.
export function useDiscussionThreadQuery(sessionId: string, discussionId: string) {
  const query = useQuery({
    queryKey: questionSheetsKeys.thread(sessionId, discussionId),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/sessions/{id}/question-sheet/discussions/{discussionId}/conversation", { params: { path: { id: sessionId, discussionId } } });
      if (error !== undefined) throw new Error(problemMessage(error));
      return data;
    },
    enabled: discussionId !== "",
    refetchInterval: REFRESH_MS,
  });
  return {
    messages: query.data?.messages ?? [],
    isAvailable: query.data?.isAvailable ?? true,
    isLoading: query.isPending && discussionId !== "",
    error: query.isError ? query.error.message : null,
    hasOlder: false,
    isLoadingOlder: false,
    loadOlder: () => undefined,
  };
}
