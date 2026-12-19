import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

// `session` BR-91, BR-92: the step a development session's work reached and its returns from « Review », kept by Selo Ops
// since the export forgets a landed or replaced landing entry. `runId`: the run that reached « Review », so that a new run
// tells the session works again; `since`: when the step was reached, so that the entry waiting before a return is not
// read as the one its session registers again.
export const sessionSteps = pgTable("session_steps", {
  sessionId: text().primaryKey(),
  step: text().notNull(),
  returns: integer().notNull(),
  runId: text(),
  since: timestamp({ withTimezone: true }).notNull(),
});

export type SessionStepRow = typeof sessionSteps.$inferSelect;
