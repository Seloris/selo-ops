import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../../../api/client.ts";
import type { components, paths } from "../../../api/schema.d.ts";
import { readStored, writeStored } from "../../../shared/lib/storage.ts";
import { commentsToKeepAgain, editsAfter, firstToReadOf, keptCommentsOf, nextToReadOf, parsePending, pendingKey, shownEditsOf, withPending, type PendingMap } from "../ui/guidedView.ts";
import { actionFailureOf } from "./actionFailure.ts";
import { sessionsKeys } from "./sessionsKeys.ts";
import type { Session } from "./sessionView.ts";

export type GuidedReviewFile = components["schemas"]["GuidedReviewFile"];
type CommentBody = NonNullable<paths["/v1/sessions/{id}/guided-review/comment"]["put"]["requestBody"]>["content"]["application/json"];

const fileKey = (id: string, path: string) => [...sessionsKeys.all, "guidedFile", id, path] as const;
const readPending = (id: string) => parsePending(readStored(pendingKey(id)));

// sessions-live FR-224 to FR-229, `session` BR-97 to BR-100: what a session's guided review reads and does: the file shown,
// the person's pending edits kept in this browser, their validations and comments kept by Selo Ops, then the replies.
export function useGuidedReview(session: Session | null) {
  const queryClient = useQueryClient();
  const id = session?.id ?? "";
  const runId = session?.runId ?? "";
  const review = session?.guidedReview ?? null;
  const files = review?.files ?? [];

  // FR-224: the first file to read, until the person picks one; again once the session is back from their comments.
  const [picked, setPicked] = useState<{ id: string; path: string; isResuming: boolean } | null>(null);
  const isResuming = review?.isResuming === true;
  const isPickedValid = picked !== null && picked.id === id && files.some((f) => f.path === picked.path) && !(picked.isResuming && !isResuming);
  const path = isPickedValid ? picked.path : firstToReadOf(files);
  if (path !== null && (!isPickedValid || picked.isResuming !== isResuming)) setPicked({ id, path, isResuming });
  const onPick = (next: string) => setPicked({ id, path: next, isResuming });
  const listed = files.find((f) => f.path === path) ?? null;

  const [pending, setPending] = useState<{ id: string; map: PendingMap }>({ id: "", map: {} });
  if (pending.id !== id) setPending({ id, map: readPending(id) });
  const map = pending.id === id ? pending.map : {};
  // Kept in the state too: a blocked storage never loses what is typed.
  const changePending = (of: string, change: (map: PendingMap) => PendingMap) => {
    const next = change(readPending(of));
    writeStored(pendingKey(of), Object.keys(next).length === 0 ? null : next);
    setPending((current) => (current.id === of ? { id: of, map: change(current.map) } : current));
  };
  // The comments being written, by session and file, until kept.
  const [drafts, setDrafts] = useState<Readonly<Record<string, string>>>({});
  const draftKey = (of: string) => `${id}:${of}`;
  const setDraft = (key: string, text: string | null) =>
    setDrafts((all) => {
      const others = Object.fromEntries(Object.entries(all).filter(([k]) => k !== key));
      return text === null ? others : { ...others, [key]: text };
    });

  const readFile = async (of: string): Promise<GuidedReviewFile> => {
    const { data, error } = await api.GET("/v1/sessions/{id}/guided-review/file", { params: { path: { id }, query: { path: of } } });
    if (error !== undefined) throw actionFailureOf(error);
    // Edits the file holds since, validated on another device, wait no more.
    const entry = readPending(id)[of];
    if (entry !== undefined && entry.content === data.content && entry.hash !== data.hash) changePending(id, (m) => withPending(m, of, null));
    return data;
  };
  const file = useQuery({
    // Read again when the session comes back on its review, and when the list says the file changed.
    queryKey: [...fileKey(id, path ?? ""), review?.at ?? "", listed?.state === "changed"],
    queryFn: () => readFile(path ?? ""),
    enabled: review !== null && path !== null,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const shown = file.data ?? null;
  const { edits, isStale } = path === null || shown === null ? { edits: null, isStale: false } : shownEditsOf(map[path], shown);
  const hasKeptEdits = listed?.comment?.state === "kept" && listed.comment.hasEdits;
  const onEdit = (content: string) => {
    if (path === null || shown === null || isStale) return;
    const next = editsAfter(content, edits, shown, hasKeptEdits);
    if (next !== undefined) changePending(id, (m) => withPending(m, path, next));
  };

  const readAgain = () => Promise.all([queryClient.invalidateQueries({ queryKey: sessionsKeys.list() }), queryClient.invalidateQueries({ queryKey: [...sessionsKeys.all, "guidedFile", id] })]);
  const putComment = async (body: Omit<CommentBody, "runId">) => {
    const { error } = await api.PUT("/v1/sessions/{id}/guided-review/comment", { params: { path: { id } }, body: { runId, ...body } });
    if (error !== undefined) throw actionFailureOf(error);
  };

  const validate = useMutation({
    mutationFn: async (of: { path: string; hash: string; content: string | null; comment: string | null }) => {
      const { error } = await api.POST("/v1/sessions/{id}/guided-review/validate", {
        params: { path: { id } },
        body: { runId, file: { path: of.path, hash: of.hash, ...(of.content === null ? {} : { content: of.content }) } },
      });
      if (error !== undefined) throw actionFailureOf(error);
      // `session` BR-98: once on disk, the edits are the file's.
      changePending(id, (m) => withPending(m, of.path, null));
      if (of.content !== null) queryClient.setQueriesData<GuidedReviewFile>({ queryKey: fileKey(id, of.path) }, (data) => data && { ...data, content: of.content });
      // A comment written and not kept yet is kept with the validation, never lost by it.
      if (of.comment !== null) {
        const { hash } = await readFile(of.path);
        await putComment({ text: of.comment, file: { path: of.path, hash } });
        setDraft(draftKey(of.path), null);
      }
    },
    onSuccess: (_data, of) => {
      const next = nextToReadOf(files, of.path);
      if (next !== null) onPick(next);
    },
    onSettled: readAgain,
  });
  const keep = useMutation({
    mutationFn: putComment,
    onSuccess: (_data, { file: of }) => {
      setDraft(draftKey(of.path), null);
      changePending(id, (m) => {
        const entry = m[of.path];
        return entry === undefined ? m : withPending(m, of.path, entry.content === of.content ? { ...entry, isKept: true } : entry);
      });
    },
    onSettled: readAgain,
  });
  const drop = useMutation({
    mutationFn: async (of: string) => {
      const { error } = await api.DELETE("/v1/sessions/{id}/guided-review/comment", { params: { path: { id }, query: { path: of } } });
      if (error !== undefined) throw actionFailureOf(error);
    },
    onSuccess: (_data, of) => {
      setDraft(draftKey(of), null);
      // The edits stay, on their own again; none when they were taken back by hand.
      const entry = map[of];
      if (entry !== undefined) changePending(id, (m) => withPending(m, of, of === path && entry.content === shown?.content ? null : { ...entry, isKept: false }));
    },
    onSettled: readAgain,
  });
  // A launched review's session as the list gives it once its word went; a review of the session's own may still carry an
  // earlier launched one's row.
  const readAfter = async () => {
    await readAgain();
    if (review?.isLaunched !== true) return undefined;
    return queryClient.getQueryData<{ sessions: Session[] }>(sessionsKeys.list())?.sessions.find((s) => s.id === id);
  };
  const send = useMutation({
    mutationFn: async () => {
      // `session` BR-98: each comment goes with the edits as they are now.
      for (const body of commentsToKeepAgain(files, map)) await putComment(body);
      const { error } = await api.POST("/v1/sessions/{id}/guided-review/comments/send", { params: { path: { id } }, body: { runId } });
      if (error !== undefined) throw actionFailureOf(error);
      changePending(id, (m) => keptCommentsOf(files).reduce((left, f) => withPending(left, f.path, null), m));
      const after = await readAfter();
      const followUpId = after?.launchedReview?.followUpId ?? null;
      if (followUpId !== null) {
        // `session` BR-111: the review goes on there, with what is written here and not sent.
        const left = readPending(id);
        if (Object.keys(left).length > 0) writeStored(pendingKey(followUpId), left);
        changePending(id, () => ({}));
        setDrafts((all) => Object.fromEntries(Object.entries(all).map(([key, text]) => [key.startsWith(`${id}:`) ? `${followUpId}${key.slice(id.length)}` : key, text])));
      }
      return after;
    },
    onError: readAgain,
  });
  const finish = useMutation({
    mutationFn: async (isAlone: boolean) => {
      const { error } = await api.POST(isAlone ? "/v1/sessions/{id}/guided-review/finish-alone" : "/v1/sessions/{id}/guided-review/finish", { params: { path: { id } }, body: { runId } });
      if (error !== undefined) throw actionFailureOf(error);
      changePending(id, () => ({}));
      return readAfter();
    },
    onError: readAgain,
  });

  const keptText = listed?.comment?.state === "kept" ? listed.comment.text : null;
  const draft = path === null ? undefined : drafts[draftKey(path)];
  const comment = draft ?? keptText ?? "";
  // Whether the comment as written, with the edits as they are, is not what Selo Ops keeps.
  const isCommentUnkept = comment.trim() !== "" && (comment.trim() !== keptText || (path !== null && map[path] !== undefined && !map[path].isKept));
  const isDraftUnkept = (of: string) => {
    const text = drafts[draftKey(of)]?.trim() ?? "";
    const known = files.find((f) => f.path === of)?.comment;
    return text !== "" && !(known?.state === "kept" && known.text === text);
  };
  return {
    path,
    onPick,
    file: { data: shown ?? undefined, error: file.isError ? file.error : null, onRetry: () => void file.refetch() },
    pending: map,
    edits,
    isStale,
    onEdit,
    // `session` BR-98: the edits given up; a comment kept with them is kept again without.
    onCancelEdits: (onError: (error: Error) => void) => {
      if (path === null || shown === null) return;
      changePending(id, (m) => withPending(m, path, null));
      if (hasKeptEdits && keptText !== null) keep.mutate({ text: keptText, file: { path, hash: shown.hash } }, { onError });
    },
    // Edits made on a version the session has since rewritten, put over the file as it is now.
    onTakeEdits: () => {
      const entry = path === null ? undefined : map[path];
      if (path !== null && shown !== null && entry !== undefined) changePending(id, (m) => withPending(m, path, { hash: shown.hash, content: entry.content, isKept: false }));
    },
    comment,
    isCommentUnkept,
    onComment: (text: string) => path !== null && setDraft(draftKey(path), text),
    // The first file whose comment is written and not kept, the shown one included.
    unkeptPath: files.find((f) => isDraftUnkept(f.path))?.path ?? null,
    onKeep: (onError: (error: Error) => void) => {
      if (path !== null && shown !== null) keep.mutate({ text: comment.trim(), file: { path, hash: shown.hash, ...(edits === null ? {} : { content: edits }) } }, { onError });
    },
    onDrop: (onError: (error: Error) => void) => path !== null && drop.mutate(path, { onError }),
    onValidate: (onError: (error: Error) => void) => {
      if (path !== null && shown !== null) validate.mutate({ path, hash: shown.hash, content: edits, comment: isDraftUnkept(path) ? comment.trim() : null }, { onError });
    },
    send,
    finish,
    isPending: validate.isPending || keep.isPending || drop.isPending || send.isPending || finish.isPending,
  };
}

export type GuidedReviewState = ReturnType<typeof useGuidedReview>;
