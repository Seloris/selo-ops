import { boolean, integer, jsonb, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";
import type { QaCheck } from "./qa.schema.js";

// `qa` BR-01, BR-06: a recette Selo Ops started, kept for good.
export const qaRuns = pgTable("qa_runs", {
  // The recette's key: its own session's id for a recette of the old « {project}/qa » sessions, a fresh id since
  // (`agentSessionId` then holds its session).
  sessionId: text().primaryKey(),
  projectId: text().notNull(),
  // `qa` BR-02: « Ciblée » (`targeted`) or « Libre » (`free`).
  mode: text({ enum: ["targeted", "free"] }).notNull(),
  // The person's text of a targeted recette; null for a free one.
  request: text(),
  launchedAt: timestamp({ withTimezone: true }).notNull(),
  // `qa` BR-01: its own session (the qa-tester's for a recette from before) and the run it was at before, null for its own
  // session (its reply is the next run's); null for an old recette, whose report is read from its own session.
  agentSessionId: text(),
  sentFromRunId: text(),
  // `qa` BR-05: once settled, `reported` or `no-report`, its report kept; null while running and for an old recette.
  outcome: text({ enum: ["reported", "no-report"] }),
  isMalformed: boolean().notNull().default(false),
  report: jsonb().$type<{ summary: string; checks: QaCheck[] }>(),
  // `qa` BR-03: the worktree it tests in, one of `QA_WORKTREES`; null for a recette from before, read as « qa ».
  worktree: text(),
});

export type QaRun = typeof qaRuns.$inferSelect;

// `workbench` FR-32: a « KO » check handed to the dev agent, once; `checkIndex`: its place in the report as written;
// `sessionId`: the recette's key (`qaRuns.sessionId`).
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
