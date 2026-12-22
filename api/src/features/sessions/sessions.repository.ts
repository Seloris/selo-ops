import { and, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import type { ExportGuidedReview } from "./sessions.export.js";
import { sessionArchives, sessionConsultations, sessionFileReadings, sessionLandings, sessionLaunchedReviews, sessionLaunches, sessionLinks, sessionNames, sessionNextLaunches, sessionNotes, sessionOrchestrators, sessionParents, sessionStops, sessionTestChoices, type SessionArchive, type SessionConsultation, type SessionFileReading, type SessionLanding, type SessionLaunch, type SessionLaunchedReview, type SessionLink, type SessionName, type SessionNextLaunch, type SessionNote, type SessionOrchestrator, type SessionParent, type SessionStop, type SessionTestChoice } from "./sessions.table.js";

export interface SessionArchiveRepository {
  list(): Promise<SessionArchive[]>;
  save(archive: typeof sessionArchives.$inferInsert): Promise<void>;
  remove(sessionId: string): Promise<void>;
  removeArchivedWith(parentId: string): Promise<void>;
}

export function createSessionArchiveRepository(db: Database): SessionArchiveRepository {
  return {
    list: () => db.select().from(sessionArchives),
    save: async (archive) => {
      await db
        .insert(sessionArchives)
        .values(archive)
        .onConflictDoUpdate({ target: sessionArchives.sessionId, set: { runId: archive.runId, archivedAt: archive.archivedAt, archivedWith: archive.archivedWith ?? null } });
    },
    remove: async (sessionId) => {
      await db.delete(sessionArchives).where(eq(sessionArchives.sessionId, sessionId));
    },
    removeArchivedWith: async (parentId) => {
      await db.delete(sessionArchives).where(eq(sessionArchives.archivedWith, parentId));
    },
  };
}

// `session` BR-40: the person's consultation of a child's « Job done », one per session, its latest run.
export interface SessionConsultationRepository {
  list(): Promise<SessionConsultation[]>;
  save(consultation: SessionConsultation): Promise<void>;
}

export function createSessionConsultationRepository(db: Database): SessionConsultationRepository {
  return {
    list: () => db.select().from(sessionConsultations),
    save: async (consultation) => {
      await db
        .insert(sessionConsultations)
        .values(consultation)
        .onConflictDoUpdate({ target: sessionConsultations.sessionId, set: { runId: consultation.runId, consultedAt: consultation.consultedAt } });
    },
  };
}

export interface SessionLinkRepository {
  list(): Promise<SessionLink[]>;
  // A null field keeps what is stored: a launch records the origin before the status file gives the rest.
  saveMany(links: SessionLink[]): Promise<void>;
}

export function createSessionLinkRepository(db: Database): SessionLinkRepository {
  return {
    list: () => db.select().from(sessionLinks),
    saveMany: async (links) => {
      if (links.length === 0) return;
      await db
        .insert(sessionLinks)
        .values(links)
        .onConflictDoUpdate({
          target: sessionLinks.sessionId,
          set: {
            origin: sql`coalesce(excluded.origin, ${sessionLinks.origin})`,
            jobId: sql`coalesce(excluded.job_id, ${sessionLinks.jobId})`,
            bridgeSessionId: sql`coalesce(excluded.bridge_session_id, ${sessionLinks.bridgeSessionId})`,
            desktopSessionId: sql`coalesce(excluded.desktop_session_id, ${sessionLinks.desktopSessionId})`,
          },
        });
    },
  };
}

export interface SessionStopRepository {
  list(): Promise<SessionStop[]>;
  find(sessionId: string): Promise<SessionStop | undefined>;
  save(stop: SessionStop): Promise<void>;
  // A reply's own stop (`session` BR-26) or the cut of a turn (BR-102): the person's stop of the session stays.
  removeBeforeReply(sessionId: string): Promise<void>;
}

// `session` BR-102: the reason of a stop that only cut the turn, and the run each session was so cut on.
export const TURN_STOP = "turn";
export const turnCutsOf = async (stops: Pick<SessionStopRepository, "list">): Promise<Map<string, string>> =>
  new Map((await stops.list()).filter((s) => s.reason === TURN_STOP).map((s) => [s.sessionId, s.runId]));

export function createSessionStopRepository(db: Database): SessionStopRepository {
  return {
    list: () => db.select().from(sessionStops),
    find: async (sessionId) => (await db.select().from(sessionStops).where(eq(sessionStops.sessionId, sessionId)))[0],
    save: async (stop) => {
      await db
        .insert(sessionStops)
        .values(stop)
        .onConflictDoUpdate({ target: sessionStops.sessionId, set: { runId: stop.runId, stoppedAt: stop.stoppedAt, isBeforeReply: stop.isBeforeReply, reason: stop.reason } });
    },
    removeBeforeReply: async (sessionId) => {
      await db.delete(sessionStops).where(and(eq(sessionStops.sessionId, sessionId), or(eq(sessionStops.isBeforeReply, true), eq(sessionStops.reason, TURN_STOP))));
    },
  };
}

export interface SessionNoteRepository {
  list(): Promise<SessionNote[]>;
  save(note: SessionNote): Promise<void>;
  remove(sessionId: string): Promise<void>;
}

export function createSessionNoteRepository(db: Database): SessionNoteRepository {
  return {
    list: () => db.select().from(sessionNotes),
    save: async (note) => {
      await db
        .insert(sessionNotes)
        .values(note)
        .onConflictDoUpdate({ target: sessionNotes.sessionId, set: { text: note.text, updatedAt: note.updatedAt } });
    },
    remove: async (sessionId) => {
      await db.delete(sessionNotes).where(eq(sessionNotes.sessionId, sessionId));
    },
  };
}

export interface SessionNameRepository {
  list(): Promise<SessionName[]>;
  save(name: SessionName): Promise<void>;
  remove(sessionId: string): Promise<void>;
}

export function createSessionNameRepository(db: Database): SessionNameRepository {
  return {
    list: () => db.select().from(sessionNames),
    save: async (name) => {
      await db
        .insert(sessionNames)
        .values(name)
        .onConflictDoUpdate({ target: sessionNames.sessionId, set: { name: name.name, updatedAt: name.updatedAt } });
    },
    remove: async (sessionId) => {
      await db.delete(sessionNames).where(eq(sessionNames.sessionId, sessionId));
    },
  };
}

export interface SessionLaunchRepository {
  list(): Promise<SessionLaunch[]>;
  save(launch: SessionLaunch): Promise<void>;
  removeMany(sessionIds: string[]): Promise<void>;
}

export function createSessionLaunchRepository(db: Database): SessionLaunchRepository {
  return {
    list: () => db.select().from(sessionLaunches),
    save: async (launch) => {
      await db.insert(sessionLaunches).values(launch).onConflictDoNothing();
    },
    removeMany: async (sessionIds) => {
      if (sessionIds.length === 0) return;
      await db.delete(sessionLaunches).where(inArray(sessionLaunches.sessionId, sessionIds));
    },
  };
}

export interface SessionNextLaunchRepository {
  list(): Promise<SessionNextLaunch[]>;
  // A command launched again on the same run keeps one row, with its latest place and time.
  save(launch: SessionNextLaunch): Promise<void>;
}

export function createSessionNextLaunchRepository(db: Database): SessionNextLaunchRepository {
  return {
    list: () => db.select().from(sessionNextLaunches),
    save: async (launch) => {
      await db
        .insert(sessionNextLaunches)
        .values(launch)
        .onConflictDoUpdate({ target: [sessionNextLaunches.sessionId, sessionNextLaunches.runId, sessionNextLaunches.command], set: { place: launch.place, launchedAt: launch.launchedAt } });
    },
  };
}

export interface SessionParentRepository {
  list(): Promise<SessionParent[]>;
  // `session` BR-38: kept for good, the first link of a session stays.
  save(parent: SessionParent): Promise<void>;
  // `bug-monitor` BR-11: the children of a session Claude Code went on from after a `/clear` follow its successor.
  moveChildren(fromId: string, toId: string): Promise<void>;
}

export function createSessionParentRepository(db: Database): SessionParentRepository {
  return {
    list: () => db.select().from(sessionParents),
    save: async (parent) => {
      await db.insert(sessionParents).values(parent).onConflictDoNothing();
    },
    moveChildren: async (fromId, toId) => {
      await db.update(sessionParents).set({ parentId: toId }).where(eq(sessionParents.parentId, fromId));
    },
  };
}

export interface SessionOrchestratorRepository {
  list(): Promise<SessionOrchestrator[]>;
  // `session` BR-41: kept for good.
  save(orchestrator: SessionOrchestrator): Promise<void>;
}

export function createSessionOrchestratorRepository(db: Database): SessionOrchestratorRepository {
  return {
    list: () => db.select().from(sessionOrchestrators),
    save: async (orchestrator) => {
      await db.insert(sessionOrchestrators).values(orchestrator).onConflictDoNothing();
    },
  };
}

export interface SessionLandingRepository {
  list(): Promise<SessionLanding[]>;
  // `session` BR-47: kept for good, the first link of a session stays.
  save(landing: SessionLanding): Promise<void>;
  // `session` BR-47: the session landed, once the export shows it.
  setLanded(sessionId: string, worktreePath: string, landedSessionId: string): Promise<void>;
}

export function createSessionLandingRepository(db: Database): SessionLandingRepository {
  return {
    list: () => db.select().from(sessionLandings).orderBy(sessionLandings.linkedAt),
    save: async (landing) => {
      await db.insert(sessionLandings).values(landing).onConflictDoNothing();
    },
    setLanded: async (sessionId, worktreePath, landedSessionId) => {
      await db.update(sessionLandings).set({ landedSessionId }).where(and(eq(sessionLandings.sessionId, sessionId), eq(sessionLandings.worktreePath, worktreePath)));
    },
  };
}

// `ticket` BR-31: the choice of a session no ticket holds.
export interface SessionTestChoiceRepository {
  list(): Promise<SessionTestChoice[]>;
  save(choice: SessionTestChoice): Promise<void>;
}

export function createSessionTestChoiceRepository(db: Database): SessionTestChoiceRepository {
  return {
    list: () => db.select().from(sessionTestChoices),
    save: async (choice) => {
      await db.insert(sessionTestChoices).values(choice).onConflictDoUpdate({ target: sessionTestChoices.sessionId, set: { isTested: choice.isTested } });
    },
  };
}

// `session` BR-97 to BR-99: what the person read of a guided review's files.
export type FileReadingState = Pick<SessionFileReading, "sessionId" | "path" | "hash" | "isValidated" | "isEdited" | "comment" | "commentSentAt"> & { hasEdits: boolean };
type ReadFile = Pick<SessionFileReading, "sessionId" | "path" | "hash" | "content">;
export interface SessionFileReadingRepository {
  // Every row without its contents: the sessions list reads them on each poll.
  states(): Promise<FileReadingState[]>;
  find(sessionId: string, path: string): Promise<SessionFileReading | undefined>;
  // The comments not sent yet.
  keptComments(sessionId: string): Promise<SessionFileReading[]>;
  // A comment waiting stays, without its pending edits: written or cancelled by then; one already sent goes.
  validate(file: ReadFile & { isEdited: boolean }): Promise<void>;
  // The file stays validated when it is still the content validated.
  keepComment(file: ReadFile & { comment: string; commentEdits: string | null }): Promise<void>;
  // The comments not sent yet, of one file or of all; false when there was none.
  dropComments(sessionId: string, path?: string): Promise<boolean>;
  markSent(sessionId: string, paths: string[], sentAt: Date): Promise<void>;
  removeMany(sessionIds: string[]): Promise<void>;
  // `session` BR-110: the review's files read anew: only the comments not sent stay, without their pending edits.
  restart(sessionId: string): Promise<void>;
  // The files whose content the person edited (`session` BR-98), as they left it.
  edited(sessionId: string): Promise<{ path: string; content: string | null }[]>;
  // `session` BR-111: the files given go on in the session `to`, with their content there; the others go.
  carry(sessionId: string, to: string, files: readonly Pick<SessionFileReading, "path" | "hash" | "content">[]): Promise<void>;
}

export function createSessionFileReadingRepository(db: Database): SessionFileReadingRepository {
  const t = sessionFileReadings;
  const keptOf = (sessionId: string) => and(eq(t.sessionId, sessionId), isNotNull(t.comment), isNull(t.commentSentAt));
  return {
    states: () =>
      db
        .select({ sessionId: t.sessionId, path: t.path, hash: t.hash, isValidated: t.isValidated, isEdited: t.isEdited, comment: t.comment, commentSentAt: t.commentSentAt, hasEdits: sql<boolean>`${t.commentEdits} is not null` })
        .from(t),
    find: async (sessionId, path) => (await db.select().from(t).where(and(eq(t.sessionId, sessionId), eq(t.path, path))))[0],
    keptComments: (sessionId) => db.select().from(t).where(keptOf(sessionId)),
    validate: async (file) => {
      await db
        .insert(t)
        .values({ ...file, isValidated: true })
        .onConflictDoUpdate({
          target: [t.sessionId, t.path],
          set: {
            hash: file.hash,
            content: file.content,
            isValidated: true,
            isEdited: sql`${t.isEdited} or excluded.is_edited`,
            comment: sql`case when ${t.commentSentAt} is null then ${t.comment} end`,
            commentEdits: null,
            commentSentAt: null,
          },
        });
    },
    keepComment: async (file) => {
      await db
        .insert(t)
        .values(file)
        .onConflictDoUpdate({
          target: [t.sessionId, t.path],
          set: { hash: file.hash, content: file.content, isValidated: sql`${t.isValidated} and ${t.hash} = excluded.hash`, comment: file.comment, commentEdits: file.commentEdits, commentSentAt: null },
        });
    },
    dropComments: async (sessionId, path) => {
      const dropped = await db
        .update(t)
        .set({ comment: null, commentEdits: null })
        .where(path === undefined ? keptOf(sessionId) : and(keptOf(sessionId), eq(t.path, path)))
        .returning({ path: t.path });
      return dropped.length > 0;
    },
    markSent: async (sessionId, paths, sentAt) => {
      await db.update(t).set({ commentSentAt: sentAt }).where(and(keptOf(sessionId), inArray(t.path, paths)));
    },
    removeMany: async (sessionIds) => {
      if (sessionIds.length === 0) return;
      await db.delete(t).where(inArray(t.sessionId, sessionIds));
    },
    restart: async (sessionId) => {
      await db.transaction(async (tx) => {
        await tx.delete(t).where(and(eq(t.sessionId, sessionId), or(isNull(t.comment), isNotNull(t.commentSentAt))));
        await tx.update(t).set({ content: null, isValidated: false, isEdited: false, commentEdits: null }).where(eq(t.sessionId, sessionId));
      });
    },
    edited: (sessionId) => db.select({ path: t.path, content: t.content }).from(t).where(and(eq(t.sessionId, sessionId), eq(t.isEdited, true))),
    carry: async (sessionId, to, files) => {
      await db.transaction(async (tx) => {
        for (const { path, hash, content } of files) await tx.update(t).set({ sessionId: to, hash, content }).where(and(eq(t.sessionId, sessionId), eq(t.path, path)));
        await tx.delete(t).where(eq(t.sessionId, sessionId));
      });
    },
  };
}

// `session` BR-110: the guided reviews Selo Ops launched, one per session at most.
export type LaunchedReviewState = Omit<SessionLaunchedReview, "list">;
export interface SessionLaunchedReviewRepository {
  // Every row without its list: the sessions list reads them on each poll.
  states(): Promise<LaunchedReviewState[]>;
  // The lists of those read in their own session, by session: ready, or sent to it (a merged work's go on in another one).
  openLists(): Promise<Map<string, ExportGuidedReview["list"]>>;
  find(sessionId: string): Promise<LaunchedReviewState | undefined>;
  list(sessionId: string): Promise<ExportGuidedReview["list"] | null>;
  // A session's first launch, or one after a failed one or one gone on in another session; false when one is under way.
  start(review: Pick<SessionLaunchedReview, "sessionId" | "runId" | "fileCount" | "archivedAt" | "launchedAt">): Promise<boolean>;
  update(sessionId: string, change: Partial<Pick<SessionLaunchedReview, "state" | "failure" | "detail" | "fileCount" | "list" | "commitRead" | "root" | "worktree" | "sentAt" | "followUpId" | "attempt">>): Promise<void>;
  // The row removed, undefined when there was none.
  remove(sessionId: string): Promise<LaunchedReviewState | undefined>;
}

export function createSessionLaunchedReviewRepository(db: Database): SessionLaunchedReviewRepository {
  const t = sessionLaunchedReviews;
  const columns = { sessionId: t.sessionId, runId: t.runId, state: t.state, failure: t.failure, detail: t.detail, fileCount: t.fileCount, commitRead: t.commitRead, root: t.root, worktree: t.worktree, sentAt: t.sentAt, followUpId: t.followUpId, attempt: t.attempt, archivedAt: t.archivedAt, launchedAt: t.launchedAt };
  return {
    states: () => db.select(columns).from(t),
    openLists: async () => new Map((await db.select({ sessionId: t.sessionId, list: t.list }).from(t).where(or(eq(t.state, "ready"), and(eq(t.state, "sent"), isNull(t.commitRead))))).flatMap((r) => (r.list === null ? [] : [[r.sessionId, r.list] as const]))),
    find: async (sessionId) => (await db.select(columns).from(t).where(eq(t.sessionId, sessionId)))[0],
    list: async (sessionId) => (await db.select({ list: t.list }).from(t).where(eq(t.sessionId, sessionId)))[0]?.list ?? null,
    start: async ({ sessionId, runId, fileCount, archivedAt, launchedAt }) => {
      const started = await db
        .insert(t)
        .values({ sessionId, runId, fileCount, archivedAt, launchedAt, state: "preparing" })
        // The first launch's archive stays the one to put back while the session is on the run it covered.
        .onConflictDoUpdate({ target: t.sessionId, set: { runId, fileCount, archivedAt: sql`coalesce(excluded.archived_at, case when ${t.runId} = excluded.run_id then ${t.archivedAt} end)`, launchedAt, state: "preparing", failure: null, detail: null, list: null, commitRead: null, root: null, worktree: null, sentAt: null, followUpId: null, attempt: null }, setWhere: sql`${t.state} = 'failed' or (${t.state} = 'sent' and ${t.commitRead} is not null)` })
        .returning({ sessionId: t.sessionId });
      return started.length > 0;
    },
    update: async (sessionId, change) => {
      await db.update(t).set(change).where(eq(t.sessionId, sessionId));
    },
    remove: async (sessionId) => (await db.delete(t).where(eq(t.sessionId, sessionId)).returning(columns))[0],
  };
}
