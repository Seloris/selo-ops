import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Clock } from "../../shared/clock.js";
import { AppError, BusinessRuleError, ConflictError, NotFoundError } from "../../shared/errors.js";
import type { LandService } from "../projects/projects.land.js";
import { entryKeyOf } from "../projects/projects.landings.js";
import type { ProjectService } from "../projects/projects.service.js";
import type { AppSettingsRepository } from "../settings/settings.repository.js";
import { isReviewPending, type CorrectionPoint, type ReplyBody, type ReviewComment, type Session } from "./sessions.schema.js";

// `session` BR-93, BR-94, `project` BR-20, app FR-41: Selo Ops' own data of the reviews, one row of `app_settings`.
const KEY = "reviews";
// shortcut: the validations and reminders kept are the newest 500 of each; a review older than that reads unvalidated again.
const KEPT = 500;

// A comment stored before its side was kept reads `new`.
const commentSchema = z.object({ id: z.string(), file: z.string(), side: z.enum(["old", "new"]).catch("new"), line: z.number().int(), text: z.string(), createdAt: z.string() });
type CommentInput = Pick<ReviewComment, "file" | "side" | "line" | "text">;
const storeSchema = z.object({
  // A run's key (`runKeyOf`) and an entry's commit (`entryKeyOf`), validated.
  validated: z.array(z.string()).catch([]),
  // sessions-live FR-217: the corrections sent per session and its last commit then.
  passes: z.record(z.string(), z.object({ count: z.number().int(), reviewedSha: z.string().nullable() })).catch({}),
  comments: z.record(z.string(), z.array(commentSchema)).catch({}),
  // app FR-41: the runs whose reminder was raised.
  reminded: z.array(z.string()).catch([]),
});
export type ReviewState = z.infer<typeof storeSchema>;
const EMPTY: ReviewState = { validated: [], passes: {}, comments: {}, reminded: [] };

export const runKeyOf = (sessionId: string, runId: string) => `${sessionId}:${runId}`;
const kept = (keys: string[]) => [...new Set(keys)].slice(-KEPT);

export function createReviewStore({ appSettings, clock }: { appSettings: Pick<AppSettingsRepository, "read" | "write">; clock: Clock }) {
  // The last state read or written, for the readers that cannot wait (the tickets' steps, `session` BR-91).
  let last: ReviewState = EMPTY;
  const read = async (): Promise<ReviewState> => (last = storeSchema.safeParse(await appSettings.read(KEY)).data ?? EMPTY);
  // One change at a time, so that two clicks never lose each other's write.
  let chain: Promise<unknown> = Promise.resolve();
  const change = <T>(fn: (s: ReviewState) => { next: ReviewState; result: T }): Promise<T> => {
    const run = chain.then(async () => {
      const { next, result } = fn(await read());
      if (next !== last) await appSettings.write(KEY, next);
      last = next;
      return result;
    });
    chain = run.catch(() => undefined);
    return run;
  };
  const commentOf = (s: ReviewState, sessionId: string, commentId: string) => {
    const found = (s.comments[sessionId] ?? []).find((c) => c.id === commentId);
    if (found === undefined) throw new NotFoundError("Comment", commentId);
    return found;
  };
  return {
    read,
    snapshot: (): ReviewState => last,
    // `project` BR-20: the entries' new commits a validated landing registered again (its own resync), validated too.
    carry: (keys: string[]) => change((s) => (keys.every((k) => s.validated.includes(k)) ? { next: s, result: undefined } : { next: { ...s, validated: kept([...s.validated, ...keys]) }, result: undefined })),
    // Its passes and its line comments end with it, so that a later work of the session starts at its first, none carried.
    validate: (sessionId: string, keys: string[]) =>
      change((s) => {
        const passes = { ...s.passes };
        delete passes[sessionId];
        const comments = { ...s.comments };
        delete comments[sessionId];
        return { next: { ...s, passes, comments, validated: kept([...s.validated, ...keys]) }, result: undefined };
      }),
    // sessions-live FR-217: one more pass, its comments sent.
    corrected: (sessionId: string, reviewedSha: string | null) =>
      change((s) => {
        const comments = { ...s.comments };
        delete comments[sessionId];
        return { next: { ...s, comments, passes: { ...s.passes, [sessionId]: { count: (s.passes[sessionId]?.count ?? 0) + 1, reviewedSha } } }, result: undefined };
      }),
    comments: async (sessionId: string): Promise<ReviewComment[]> => (await read()).comments[sessionId] ?? [],
    addComment: (sessionId: string, input: CommentInput) =>
      change((s) => {
        const comment: ReviewComment = { id: randomUUID(), ...input, createdAt: clock.now().toISOString() };
        return { next: { ...s, comments: { ...s.comments, [sessionId]: [...(s.comments[sessionId] ?? []), comment] } }, result: comment };
      }),
    editComment: (sessionId: string, commentId: string, text: string) =>
      change((s) => {
        const comment = { ...commentOf(s, sessionId, commentId), text };
        return { next: { ...s, comments: { ...s.comments, [sessionId]: (s.comments[sessionId] ?? []).map((c) => (c.id === commentId ? comment : c)) } }, result: comment };
      }),
    removeComment: (sessionId: string, commentId: string) =>
      change((s) => {
        commentOf(s, sessionId, commentId);
        return { next: { ...s, comments: { ...s.comments, [sessionId]: (s.comments[sessionId] ?? []).filter((c) => c.id !== commentId) } }, result: undefined };
      }),
    // app FR-41: true the first time only.
    remind: (key: string) => change((s) => (s.reminded.includes(key) ? { next: s, result: false } : { next: { ...s, reminded: kept([...s.reminded, key]) }, result: true })),
  };
}

export type ReviewStore = ReturnType<typeof createReviewStore>;

export const TURN_OVER: ReadonlySet<Session["state"]> = new Set(["job-done", "turn-ended", "stopped"]);
// `session` BR-113: the agents that edit no code go on while a branch is under test in their checkout.
export const editsNoCode = (s: Session) => s.isDevAgent || s.isOrchestrator || s.isBugMonitor || s.isResearch || s.isRecette;
const WORKTREE = /\/\.claude\/worktrees\/([^/]+)/i;
const worktreeOf = (folder: string) => WORKTREE.exec(folder.replace(/\\/g, "/"))?.[1] ?? null;

// `session` BR-94: « Valider et merger », « Demander des corrections », and a plan's « Valider et lancer le build » and
// « Corriger le plan », each on the run the review was shown on.
export function createReviewService({
  store,
  sessions,
  reply,
  land,
  askMerge,
  projects,
}: {
  store: ReviewStore;
  sessions: { one: (id: string) => Promise<Session> };
  reply: (id: string, body: ReplyBody) => Promise<void>;
  land: Pick<LandService, "launchLanding">;
  // `project` BR-60: the merge of a branch that skips its test, done once the branch under test leaves the checkout.
  askMerge: (projectId: string, worktree: string) => Promise<void>;
  projects: Pick<ProjectService, "projectIdsHolding" | "landingEntry">;
}) {
  // A held entry (`project` BR-20) takes its review whatever the session's run says (the person replied after the
  // footer, a later footer with no Review line, a stopped session, a resync holding it again), so that no entry stays
  // « Retenu » with no way out; else the review of the run shown. Never while the session works (a corrections pass
  // re-squashes the branch under it).
  const pendingOf = async (id: string, runId: string) => {
    const s = await sessions.one(id);
    const isHeld = s.landingEntry?.isHeld === true && TURN_OVER.has(s.state);
    if (!isHeld && s.runId !== runId) throw new ConflictError("run_changed", "The session moved on to another run");
    if (!isHeld && !isReviewPending(s)) throw new ConflictError("review_not_pending", "No review waits on this run");
    const worktree = worktreeOf(s.folder);
    return {
      s,
      isPlan: !isHeld && s.review?.kind === "plan",
      // A held entry's reply goes on the session's current run (`session` BR-28).
      replyRunId: isHeld ? s.runId : runId,
      options: `${worktree === null ? "" : ` --worktree ${worktree}`} --questions none`,
    };
  };
  const blueprintOf = (s: Session) => {
    if (s.blueprint === null) throw new ConflictError("review_not_pending", "A plan's review names no blueprint");
    return s.blueprint;
  };
  return {
    // `sha`: the entry's commit the page showed, so that a re-squash meanwhile is never validated unseen.
    async validate(id: string, runId: string, sha?: string): Promise<{ landing: "started" | "queued" | "refused" | "none"; refusal: string | null }> {
      const { s, isPlan, replyRunId, options } = await pendingOf(id, runId);
      if (isPlan) {
        await reply(id, { prompt: `/selo-flow:pilot ${blueprintOf(s)}${options}`, runId: replyRunId });
        await store.validate(id, [runKeyOf(id, runId)]);
        return { landing: "none", refusal: null };
      }
      const projectId = projects.projectIdsHolding([s.folder])[0] ?? null;
      const entry = s.landingEntry === null || projectId === null ? null : projects.landingEntry(projectId, s.landingEntry.worktree);
      if (entry !== null && sha !== undefined && entry.sha !== sha) throw new ConflictError("entry_changed", "The entry was registered again since the review shown");
      // `project` BR-55: neither validated nor merged until the guided review ends.
      if (s.landingEntry?.isInGuidedReview === true) throw new ConflictError("landing_guided_review", "The work is in a guided review");
      // The run shown, and the current one when its own review waits: the person validated the work.
      const runs = [runKeyOf(id, runId), ...(isReviewPending(s) ? [runKeyOf(id, s.runId)] : [])];
      await store.validate(id, [...runs, ...(entry === null ? [] : [entryKeyOf(entry.path, entry.sha)])]);
      // `project` BR-56: a work waiting for its test, or under it, is validated alone.
      if (entry === null || projectId === null || entry.status !== "ready" || s.landingEntry?.isAwaitingTest === true) return { landing: "none", refusal: null };
      try {
        await land.launchLanding(projectId, entry.worktree);
        return { landing: "started", refusal: null };
      } catch (error) {
        if (error instanceof ConflictError && error.code === "branch_under_test") {
          await askMerge(projectId, entry.worktree);
          return { landing: "queued", refusal: null };
        }
        // Validated whatever the launch says: the entry is no longer held, « Merger » or Selo Ops' own landing takes it.
        if (error instanceof AppError) return { landing: "refused", refusal: error.code };
        throw error;
      }
    },
    // `ticket` BR-29: `withComments` false, the text alone, as a ticket's « Envoyer la correction » sends it.
    async corrections(id: string, { runId, points, text }: { runId: string; points: CorrectionPoint[]; text: string }, withComments = true): Promise<void> {
      const { s, isPlan, replyRunId, options } = await pendingOf(id, runId);
      let prompt: string;
      if (isPlan) {
        if (text === "") throw new BusinessRuleError("corrections_empty", "A plan's correction needs its text");
        prompt = `/selo-flow:blueprint revise ${blueprintOf(s)}: ${text}`;
      } else {
        const comments = withComments ? await store.comments(id) : [];
        // sessions-live FR-216: a point with what the person wants « Plutôt… ».
        const items = [...points.map((p) => (p.instead === "" ? p.text : `${p.text} — instead: ${p.instead}`)), ...comments.map((c) => `${c.file}:${String(c.line)}${c.side === "old" ? " (removed line)" : ""} — ${c.text}`), ...(text === "" ? [] : [text])];
        if (items.length === 0) throw new BusinessRuleError("corrections_empty", "No point checked, no comment, no text");
        // ` --review`: the corrections pass is reviewed again (selo-flow's triage), never landed unseen.
        prompt = `/selo-flow:pilot fix ${items.join("; ")} --review${options}`;
      }
      await reply(id, { prompt, runId: replyRunId });
      await store.corrected(id, s.commits.at(-1)?.sha ?? null);
    },
    comments: (id: string) => store.comments(id),
    async addComment(id: string, input: CommentInput) {
      await sessions.one(id);
      return store.addComment(id, input);
    },
    editComment: (id: string, commentId: string, text: string) => store.editComment(id, commentId, text),
    removeComment: (id: string, commentId: string) => store.removeComment(id, commentId),
  };
}

export type ReviewService = ReturnType<typeof createReviewService>;
