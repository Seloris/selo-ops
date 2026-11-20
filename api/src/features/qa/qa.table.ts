import { integer, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";

// `qa` BR-01: a recette Selo Ops started, kept for good; its report is read from its session, never stored.
export const qaRuns = pgTable("qa_runs", {
  sessionId: text().primaryKey(),
  projectId: text().notNull(),
  // `qa` BR-02: « Ciblée » (`targeted`) or « Libre » (`free`).
  mode: text({ enum: ["targeted", "free"] }).notNull(),
  // The person's text of a targeted recette; null for a free one.
  request: text(),
  launchedAt: timestamp({ withTimezone: true }).notNull(),
});

export type QaRun = typeof qaRuns.$inferSelect;

// `workbench` FR-32: a « KO » check handed to the dev agent, once; `checkIndex`: its place in the report as written.
export const qaHandoffs = pgTable(
  "qa_handoffs",
  {
    sessionId: text().notNull(),
    checkIndex: integer().notNull(),
    handedAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.sessionId, t.checkIndex] })],
);

export type QaHandoff = typeof qaHandoffs.$inferSelect;
