import { and, asc, eq, ne } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { sheetDiscussions, type SheetDiscussion } from "./question-sheets.discussions.table.js";
import { questionSheets, sheetPoints, type QuestionSheet, type SheetPoint } from "./question-sheets.table.js";

export type PointState = Pick<SheetPoint, "sessionId" | "number" | "presence" | "text" | "isAgreed" | "isReopened" | "discussionId">;

export interface QuestionSheetRepository {
  list(): Promise<QuestionSheet[]>;
  find(sessionId: string): Promise<QuestionSheet | undefined>;
  insert(sheet: QuestionSheet): Promise<void>;
  patch(sessionId: string, fields: Partial<Omit<QuestionSheet, "sessionId">>): Promise<void>;
  // The sheet alone: only one with no point yet is ever removed.
  remove(sessionId: string): Promise<void>;
  // In the session's order, every number ever used.
  points(sessionId: string): Promise<SheetPoint[]>;
  // What every sheet's counts need.
  pointStates(): Promise<PointState[]>;
  // The points with an answer waiting in a session's queue.
  pendingPoints(): Promise<Pick<SheetPoint, "sessionId" | "pending">[]>;
  savePoint(sessionId: string, number: string, fields: Partial<Pick<SheetPoint, "text" | "isAgreed" | "isReopened" | "discussionId">>): Promise<void>;
  // Every point read and written back in one transaction, with the sheet's own fields.
  change(sessionId: string, change: (points: SheetPoint[]) => SheetPoint[], fields?: (points: SheetPoint[]) => Partial<Omit<QuestionSheet, "sessionId">>): Promise<void>;
  // A sheet's discussions, or every sheet's, oldest first.
  discussions(sheetSessionId?: string): Promise<SheetDiscussion[]>;
  insertDiscussion(discussion: SheetDiscussion): Promise<void>;
  // Read and written back in one transaction.
  changeDiscussion(id: string, change: (discussion: SheetDiscussion) => Partial<Omit<SheetDiscussion, "id">>): Promise<void>;
}

export function createQuestionSheetRepository(db: Database): QuestionSheetRepository {
  return {
    list: () => db.select().from(questionSheets),
    find: async (sessionId) => (await db.select().from(questionSheets).where(eq(questionSheets.sessionId, sessionId)))[0],
    insert: async (sheet) => {
      await db.insert(questionSheets).values(sheet);
    },
    patch: async (sessionId, fields) => {
      await db.update(questionSheets).set(fields).where(eq(questionSheets.sessionId, sessionId));
    },
    remove: async (sessionId) => {
      await db.delete(questionSheets).where(eq(questionSheets.sessionId, sessionId));
    },
    points: (sessionId) => db.select().from(sheetPoints).where(eq(sheetPoints.sessionId, sessionId)).orderBy(asc(sheetPoints.position)),
    pointStates: () =>
      db
        .select({ sessionId: sheetPoints.sessionId, number: sheetPoints.number, presence: sheetPoints.presence, text: sheetPoints.text, isAgreed: sheetPoints.isAgreed, isReopened: sheetPoints.isReopened, discussionId: sheetPoints.discussionId })
        .from(sheetPoints)
        .where(eq(sheetPoints.presence, "active")),
    pendingPoints: () => db.select({ sessionId: sheetPoints.sessionId, pending: sheetPoints.pending }).from(sheetPoints).where(ne(sheetPoints.pending, [])),
    savePoint: async (sessionId, number, fields) => {
      await db.update(sheetPoints).set(fields).where(and(eq(sheetPoints.sessionId, sessionId), eq(sheetPoints.number, number)));
    },
    change: async (sessionId, change, fields) => {
      await db.transaction(async (tx) => {
        const before = await tx.select().from(sheetPoints).where(eq(sheetPoints.sessionId, sessionId)).orderBy(asc(sheetPoints.position)).for("update");
        const after = change(before);
        await tx.delete(sheetPoints).where(eq(sheetPoints.sessionId, sessionId));
        if (after.length > 0) await tx.insert(sheetPoints).values(after);
        const patch = fields?.(after) ?? {};
        if (Object.keys(patch).length > 0) await tx.update(questionSheets).set(patch).where(eq(questionSheets.sessionId, sessionId));
      });
    },
    discussions: (sheetSessionId) =>
      db
        .select()
        .from(sheetDiscussions)
        .where(sheetSessionId === undefined ? undefined : eq(sheetDiscussions.sheetSessionId, sheetSessionId))
        .orderBy(asc(sheetDiscussions.startedAt)),
    insertDiscussion: async (discussion) => {
      await db.insert(sheetDiscussions).values(discussion);
    },
    changeDiscussion: async (id, change) => {
      await db.transaction(async (tx) => {
        const [before] = await tx.select().from(sheetDiscussions).where(eq(sheetDiscussions.id, id)).for("update");
        const fields = before === undefined ? {} : change(before);
        if (Object.keys(fields).length > 0) await tx.update(sheetDiscussions).set(fields).where(eq(sheetDiscussions.id, id));
      });
    },
  };
}
