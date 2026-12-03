import { boolean, integer, jsonb, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";

// `question-sheet` BR-02: the request the session has not answered yet. `id` is in its prompt, so that the turn it opened is
// found; `queueItemId` while it waits in the session's queue (`session` BR-59); `sentAt` (ISO) once it went.
export interface SheetRequest {
  id: string;
  askedAt: string;
  queueItemId: string | null;
  sentAt: string | null;
}

// `question-sheet` BR-01: a session's « Fiche de questions », kept for good, its session archived included.
export const questionSheets = pgTable("question_sheets", {
  sessionId: text().primaryKey(),
  // The id the session's shape names.
  id: text().notNull(),
  createdAt: timestamp({ withTimezone: true }).notNull(),
  // When the last shape was kept; null until the first one.
  preparedAt: timestamp({ withTimezone: true }),
  closedAt: timestamp({ withTimezone: true }),
  // Its last request gathered the sub-sessions' questions.
  isWithSubSessions: boolean().notNull().default(false),
  request: jsonb().$type<SheetRequest>(),
  // `question-sheet` BR-03: why the last request gave no shape, and its raw text.
  unreadable: jsonb().$type<{ reason: string; raw: string; at: string }>(),
  // The last message of the transcript already read (its byte offset), so that a turn is read once.
  readOffset: integer().notNull().default(0),
  // sessions-live FR-173: the last answers that went.
  lastSend: jsonb().$type<{ count: number; openCount: number; at: string }>(),
});

export type QuestionSheet = typeof questionSheets.$inferSelect;

// The person's answer as a message carries it.
export interface PointAnswer {
  isAgreed: boolean;
  text: string;
}

// `question-sheet` BR-05 to BR-09: a point of a sheet; its status is computed, never stored.
export const sheetPoints = pgTable(
  "sheet_points",
  {
    sessionId: text().notNull(),
    // « D{n} » or « Q{n} ».
    number: text().notNull(),
    // Its place in the session's shape.
    position: integer().notNull(),
    // `withdrawn`: « Retiré par la session », kept for what the person did on it; `removed`: its number alone still counts (BR-07).
    presence: text({ enum: ["active", "withdrawn", "removed"] }).notNull(),
    title: text().notNull(),
    context: text().notNull(),
    // The decision or the recommendation; null on a question without one.
    proposal: text(),
    // The sub-session it comes from; null for the sheet's own session.
    sourceSessionId: text(),
    sourceSessionName: text(),
    // « Modifié »: what the person had treated before the session changed it.
    previous: jsonb().$type<{ title: string; context: string; proposal: string | null; at: string; status: "validated" | "answered" }>(),
    isNew: boolean().notNull(),
    text: text().notNull(),
    isAgreed: boolean().notNull(),
    // Changed by the session since the person treated it: « à traiter » again, their text kept, until they act on it.
    isReopened: boolean().notNull(),
    // `question-sheet` BR-05: the discussion it is « En discussion » in, its text and its validation kept underneath.
    discussionId: text(),
    sent: jsonb().$type<PointAnswer & { at: string }>(),
    // The answers waiting in the session's queue, oldest first.
    pending: jsonb().$type<(PointAnswer & { itemId: string })[]>().notNull(),
  },
  (t) => [primaryKey({ columns: [t.sessionId, t.number] })],
);

export type SheetPoint = typeof sheetPoints.$inferSelect;
