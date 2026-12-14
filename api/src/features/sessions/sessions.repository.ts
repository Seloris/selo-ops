import { and, eq, inArray, sql } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { sessionArchives, sessionConsultations, sessionLandings, sessionLaunches, sessionLinks, sessionNames, sessionNextLaunches, sessionNotes, sessionOrchestrators, sessionParents, sessionStops, type SessionArchive, type SessionConsultation, type SessionLanding, type SessionLaunch, type SessionLink, type SessionName, type SessionNextLaunch, type SessionNote, type SessionOrchestrator, type SessionParent, type SessionStop } from "./sessions.table.js";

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
  // A reply's own stop only (`session` BR-26): a person's stays.
  removeBeforeReply(sessionId: string): Promise<void>;
}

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
      await db.delete(sessionStops).where(and(eq(sessionStops.sessionId, sessionId), eq(sessionStops.isBeforeReply, true)));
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
  // `baseBranch` left out: a landing recorded with no branch, read as the base.
  save(landing: Omit<SessionLanding, "baseBranch"> & { baseBranch?: string | null }): Promise<void>;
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
