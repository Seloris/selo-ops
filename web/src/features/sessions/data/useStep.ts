import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../../../api/client.ts";
import type { components } from "../../../api/schema.d.ts";
import { readStored, writeStored } from "../../../shared/lib/storage.ts";
import { pendingEditsOf, pendingKey, type PendingEdits } from "../ui/stepView.ts";
import { actionFailureOf } from "./actionFailure.ts";
import { sessionsKeys } from "./sessionsKeys.ts";
import type { Session } from "./sessionView.ts";

export type StepFile = components["schemas"]["StepFile"];

const fileKey = (id: string, runId: string, current: number | null, version: number) => [...sessionsKeys.all, "stepFile", id, runId, current ?? 0, version] as const;
// FR-226: the feedback the person sent last, shown while the session rewrites its file.
const feedbackKey = (id: string) => `selo-ops.stepFeedback.${id}`;

// sessions-live FR-224 to FR-227, `session` BR-97 to BR-100: what a step-by-step session's view reads and does: the file
// it waits on (read once per version shown, so that the API records it for « Depuis ta lecture »), the person's pending
// edits kept in this browser, and the replies.
export function useStep(session: Session | null) {
  const queryClient = useQueryClient();
  const id = session?.id ?? "";
  const runId = session?.runId ?? "";
  const step = session?.stepByStep ?? null;
  const file = useQuery({
    queryKey: fileKey(id, runId, step?.current ?? null, step?.version ?? 0),
    queryFn: async (): Promise<StepFile> => {
      const { data, error } = await api.GET("/v1/sessions/{id}/step/file", { params: { path: { id } } });
      if (error !== undefined) throw actionFailureOf(error);
      return data;
    },
    enabled: step?.wait === "file",
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: false,
  });
  // A re-render after each keystroke: the stored edits read back through this state, written through on each change.
  const [, setTick] = useState(0);
  const shown = file.data && step?.wait === "file" ? file.data : null;
  const edits = shown === null ? null : pendingEditsOf(readStored(pendingKey(id)), shown);
  const setEdits = (content: string | null) => {
    if (shown === null) return;
    writeStored(pendingKey(id), content === null || content === shown.content ? null : ({ path: shown.path, hash: shown.hash, content } satisfies PendingEdits));
    setTick((n) => n + 1);
  };
  const lastFeedback = ((): { n: number | null; text: string } | null => {
    const stored = readStored(feedbackKey(id));
    if (typeof stored !== "object" || stored === null) return null;
    const { n, text } = stored as { n?: unknown; text?: unknown };
    return typeof text === "string" ? { n: typeof n === "number" ? n : null, text } : null;
  })();

  const readAgain = () => queryClient.invalidateQueries({ queryKey: sessionsKeys.list() });
  const fileBody = (isWithEdits: boolean) => (shown === null ? undefined : { path: shown.path, hash: shown.hash, ...(isWithEdits && edits !== null ? { content: edits } : {}) });
  const validate = useMutation({
    mutationFn: async () => {
      const { error } = await api.POST("/v1/sessions/{id}/step/validate", { params: { path: { id } }, body: { runId, file: fileBody(true) } });
      if (error !== undefined) throw actionFailureOf(error);
    },
    // `session` BR-98: once on disk, the edits are the file's.
    onSuccess: () => setEdits(null),
    onSettled: readAgain,
  });
  const feedback = useMutation({
    mutationFn: async (text: string) => {
      const { error } = await api.POST("/v1/sessions/{id}/step/feedback", { params: { path: { id } }, body: { runId, text, file: fileBody(true) } });
      if (error !== undefined) throw actionFailureOf(error);
    },
    // `session` BR-98: the edits went with the feedback, as a diff the session keeps.
    onSuccess: (_data, text) => {
      writeStored(feedbackKey(id), { n: shown?.n ?? null, text });
      setEdits(null);
    },
    onSettled: readAgain,
  });
  const change = useMutation({
    mutationFn: async (isAccepted: boolean) => {
      const { error } = await api.POST("/v1/sessions/{id}/step/change", { params: { path: { id } }, body: { runId, isAccepted } });
      if (error !== undefined) throw actionFailureOf(error);
    },
    onSettled: readAgain,
  });
  const finish = useMutation({
    mutationFn: async () => {
      const { error } = await api.POST("/v1/sessions/{id}/step/finish", { params: { path: { id } }, body: { runId } });
      if (error !== undefined) throw actionFailureOf(error);
    },
    onSettled: readAgain,
  });
  return {
    file: { data: shown ?? undefined, isLoading: file.isFetching, error: file.isError ? file.error : null, onRetry: () => void file.refetch() },
    edits,
    onEdit: (content: string) => setEdits(content),
    onCancelEdits: () => setEdits(null),
    lastFeedback,
    validate,
    feedback,
    change,
    finish,
    isPending: validate.isPending || feedback.isPending || change.isPending || finish.isPending,
  };
}

export type StepState = ReturnType<typeof useStep>;
