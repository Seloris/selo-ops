import { and, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { qaHandoffs, qaRuns, type QaHandoff, type QaRun } from "./qa.table.js";

export interface QaRunRepository {
  save(run: QaRun): Promise<void>;
  // Newest first.
  listByProject(projectId: string): Promise<QaRun[]>;
  find(projectId: string, sessionId: string): Promise<QaRun | null>;
  // `qa` BR-06: the qa-testers' recettes not settled yet, and all of theirs newest first.
  listUnsettled(): Promise<QaRun[]>;
  listOfAgents(): Promise<QaRun[]>;
  settle(sessionId: string, outcome: Pick<QaRun, "outcome" | "isMalformed" | "report">): Promise<void>;
}

export interface QaHandoffRepository {
  listBySessions(sessionIds: string[]): Promise<QaHandoff[]>;
  // False when the check was handed already: checked and recorded in one statement, so that a double click hands it once.
  claim(handoff: QaHandoff): Promise<boolean>;
  release(sessionId: string, checkIndex: number): Promise<void>;
}

export function createQaRunRepository(db: Database): QaRunRepository {
  return {
    save: async (run) => {
      await db.insert(qaRuns).values(run).onConflictDoNothing();
    },
    listByProject: (projectId) => db.select().from(qaRuns).where(eq(qaRuns.projectId, projectId)).orderBy(desc(qaRuns.launchedAt)),
    find: async (projectId, sessionId) => (await db.select().from(qaRuns).where(and(eq(qaRuns.projectId, projectId), eq(qaRuns.sessionId, sessionId))))[0] ?? null,
    listUnsettled: () => db.select().from(qaRuns).where(and(isNotNull(qaRuns.agentSessionId), isNull(qaRuns.outcome))),
    listOfAgents: () => db.select().from(qaRuns).where(isNotNull(qaRuns.agentSessionId)).orderBy(desc(qaRuns.launchedAt)),
    settle: async (sessionId, outcome) => {
      await db
        .update(qaRuns)
        .set(outcome)
        .where(and(eq(qaRuns.sessionId, sessionId), isNull(qaRuns.outcome)));
    },
  };
}

export function createQaHandoffRepository(db: Database): QaHandoffRepository {
  return {
    listBySessions: async (sessionIds) => (sessionIds.length === 0 ? [] : db.select().from(qaHandoffs).where(inArray(qaHandoffs.sessionId, sessionIds))),
    claim: async (handoff) => (await db.insert(qaHandoffs).values(handoff).onConflictDoNothing().returning({ sessionId: qaHandoffs.sessionId })).length > 0,
    release: async (sessionId, checkIndex) => {
      await db.delete(qaHandoffs).where(and(eq(qaHandoffs.sessionId, sessionId), eq(qaHandoffs.checkIndex, checkIndex)));
    },
  };
}
