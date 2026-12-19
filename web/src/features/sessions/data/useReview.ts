import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api, problemMessage } from "../../../api/client.ts";
import type { components } from "../../../api/schema.d.ts";
import { actionFailureOf } from "./actionFailure.ts";
import { sessionsKeys } from "./sessionsKeys.ts";
import { useFileDiffQuery } from "./useFileDiffQuery.ts";
import { shownReviewOf, type Session } from "./sessionView.ts";

export type ReviewComment = components["schemas"]["ReviewComment"];
export type ReviewValidated = components["schemas"]["ReviewValidated"];

const commentsKey = (id: string) => [...sessionsKeys.all, "reviewComments", id] as const;
const sinceKey = (id: string, sha: string) => [...sessionsKeys.all, "files", id, "since", sha] as const;

// sessions-live FR-216, FR-217, `session` BR-94: what a session « Review attendue » reads and does: its line comments, the
// diff of the file its « Le code » shows, « +a −b depuis ta review » on a later pass, its validation and its corrections.
// Read only while its review waits; « Le code » shows the file picked, else `firstFile`.
export function useReview(session: Session | null, firstFile: string | null) {
  const queryClient = useQueryClient();
  const id = session?.id ?? "";
  const review = session === null ? null : shownReviewOf(session);
  const hasCode = review !== null && review.kind.includes("code");
  const [file, setFile] = useState<{ sessionId: string; path: string } | null>(null);
  const shownFile = file !== null && file.sessionId === id ? file.path : firstFile;
  const comments = useQuery({
    queryKey: commentsKey(id),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/sessions/{id}/review/comments", { params: { path: { id } } });
      if (error !== undefined) throw new Error(problemMessage(error));
      return data.comments;
    },
    enabled: hasCode,
  });
  const diff = useFileDiffQuery(id, hasCode ? shownFile : null);
  // FR-217: the lines changed since the commit the person reviewed, on a second pass and after.
  const reviewedSha = review !== null && review.pass > 1 ? review.reviewedSha : null;
  const since = useQuery({
    queryKey: sinceKey(id, reviewedSha ?? ""),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/sessions/{id}/files", { params: { path: { id }, query: { since: reviewedSha ?? "" } } });
      if (error !== undefined) throw new Error(problemMessage(error));
      return data;
    },
    enabled: hasCode && reviewedSha !== null,
    retry: false,
  });
  const readAgain = () => queryClient.invalidateQueries({ queryKey: sessionsKeys.list() });
  const validate = useMutation({
    mutationFn: async (): Promise<ReviewValidated> => {
      const { data, error } = await api.POST("/v1/sessions/{id}/review/validate", { params: { path: { id } }, body: { runId: session?.runId ?? "", sha: session?.landingEntry?.sha } });
      if (error !== undefined) throw actionFailureOf(error);
      return data;
    },
    // The landing it starts shows in the Dashboard Projet's queue too.
    onSettled: () => Promise.all([readAgain(), queryClient.invalidateQueries({ queryKey: ["workbench"] })]),
  });
  const corrections = useMutation({
    mutationFn: async ({ points, text }: { points: { text: string; instead: string }[]; text: string }) => {
      const { error } = await api.POST("/v1/sessions/{id}/review/corrections", { params: { path: { id } }, body: { runId: session?.runId ?? "", points, text } });
      if (error !== undefined) throw actionFailureOf(error);
    },
    // The next pass's files read again, its own and those since the review.
    onSettled: () => Promise.all([readAgain(), queryClient.invalidateQueries({ queryKey: commentsKey(id) }), queryClient.invalidateQueries({ queryKey: sessionsKeys.files(id) })]),
  });
  const readComments = () => queryClient.invalidateQueries({ queryKey: commentsKey(id) });
  const addComment = useMutation({
    mutationFn: async (body: Pick<ReviewComment, "file" | "side" | "line" | "text">) => {
      const { error } = await api.POST("/v1/sessions/{id}/review/comments", { params: { path: { id } }, body });
      if (error !== undefined) throw new Error(problemMessage(error));
    },
    onSettled: readComments,
  });
  const editComment = useMutation({
    mutationFn: async ({ commentId, text }: { commentId: string; text: string }) => {
      const { error } = await api.PATCH("/v1/sessions/{id}/review/comments/{commentId}", { params: { path: { id, commentId } }, body: { text } });
      if (error !== undefined) throw new Error(problemMessage(error));
    },
    onSettled: readComments,
  });
  const removeComment = useMutation({
    mutationFn: async (commentId: string) => {
      const { error } = await api.DELETE("/v1/sessions/{id}/review/comments/{commentId}", { params: { path: { id, commentId } } });
      if (error !== undefined) throw new Error(problemMessage(error));
    },
    onSettled: readComments,
  });
  return {
    file: shownFile,
    onFile: (path: string) => setFile({ sessionId: id, path }),
    diff,
    comments: comments.data ?? [],
    since: since.data?.isAvailable ? since.data.files : null,
    validate,
    corrections,
    addComment,
    editComment,
    removeComment,
  };
}

export type ReviewState = ReturnType<typeof useReview>;
