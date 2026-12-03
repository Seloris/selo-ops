import { boolean, integer, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

// What the person wrote in a discussion; its id is in the prompt that carried it and names its queued message (`session` BR-59).
export interface SheetMessage {
  id: string;
  text: string;
  // The points it carries.
  numbers: string[];
  at: string;
  isQueued: boolean;
  // Its prompt showed in the session's transcript, its turn ended.
  isSeen: boolean;
  // The points it moved to this discussion, with the one each was in, given back when it is cancelled.
  moved: { number: string; from: string | null }[];
}

// `question-sheet` BR-11: `dropped` by « D'accord », the discussion's end or its point opened apart.
export interface SheetConclusion {
  id: string;
  number: string;
  text: string;
  at: string;
  // The message of the session's transcript that proposed it.
  offset: number;
  state: "waiting" | "accepted" | "refused" | "replaced" | "dropped";
  settledAt: string | null;
}

// `question-sheet` BR-10: a discussion of a session's sheet; its own session is never listed (BR-13) nor linked as a child.
export const sheetDiscussions = pgTable("sheet_discussions", {
  id: text().primaryKey(),
  // The sheet's session.
  sheetSessionId: text().notNull(),
  // « Fiche », one per sheet; else one opened apart.
  isMain: boolean().notNull(),
  sessionId: text().notNull(),
  startedAt: timestamp({ withTimezone: true }).notNull(),
  endedAt: timestamp({ withTimezone: true }),
  // The last message of the transcript already read, as the sheet's own.
  readOffset: integer().notNull().default(0),
  messages: jsonb().$type<SheetMessage[]>().notNull(),
  conclusions: jsonb().$type<SheetConclusion[]>().notNull(),
  // The messages of the transcript whose conclusion could not be read.
  unreadable: jsonb().$type<{ offset: number; reason: string }[]>().notNull(),
  // Each point as the session was last told of it (`signatureOf`), by number.
  told: jsonb().$type<Record<string, string>>().notNull(),
});

export type SheetDiscussion = typeof sheetDiscussions.$inferSelect;
