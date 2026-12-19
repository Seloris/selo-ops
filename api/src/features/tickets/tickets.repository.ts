import { inArray } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { sessionSteps, type SessionStepRow } from "./tickets.table.js";

export interface SessionStepRepository {
  list(sessionIds: string[]): Promise<SessionStepRow[]>;
  save(rows: SessionStepRow[]): Promise<void>;
}

export function createSessionStepRepository(db: Database): SessionStepRepository {
  return {
    list: async (sessionIds) => (sessionIds.length === 0 ? [] : db.select().from(sessionSteps).where(inArray(sessionSteps.sessionId, sessionIds))),
    save: async (rows) => {
      for (const row of rows) {
        await db
          .insert(sessionSteps)
          .values(row)
          .onConflictDoUpdate({ target: sessionSteps.sessionId, set: { step: row.step, returns: row.returns, runId: row.runId, since: row.since } });
      }
    },
  };
}
