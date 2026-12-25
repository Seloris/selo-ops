import { boolean, integer, jsonb, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";
import type { AttachedFile } from "../attachments/attachments.schema.js";

// `project` BR-42: a listed project's « Bloc-notes »; no row until the person writes in it.
export const projectScratchpads = pgTable("project_scratchpads", {
  // The project's id, its base checkout's folder as the export names it.
  projectId: text().primaryKey(),
  text: text().notNull(),
});

// `project` BR-58, BR-60: the states of a branch taken for its test.
export const TEST_STATES = ["updating", "testing", "correcting", "retest", "merging", "merge-failed"] as const;

// Why the last update or merge of a branch stopped: a refusal's code, `landing_failed` with the landing's own reason or
// `landing_ended`; the message in English, null when there is none.
export interface TestFailure {
  code: string;
  message: string | null;
}

// `project` BR-56, BR-58: what Selo Ops keeps of a finished branch of a project whose « File de test » is on, one row per
// branch, from the person's first action on it until its entry is gone. The checkout's own HEAD says whether it is still
// under test (`createUnderTest`): a branch switched by hand is not.
export const projectTestBranches = pgTable(
  "project_test_branches",
  {
    projectId: text().notNull(),
    branch: text().notNull(),
    // Null while it was not taken. « Validé » (BR-60) puts the checkout back on the base: `merging` and `merge-failed` hold
    // without the HEAD, as `updating` does while the checkout takes the branch.
    state: text({ enum: TEST_STATES }),
    since: timestamp({ withTimezone: true }).notNull(),
    // The tests it had, the one under way included.
    passes: integer().notNull().default(0),
    // BR-78: the pass under way counts once the instance is the branch's, waited for or lent until then.
    isPassDue: boolean().notNull().default(false),
    // `ticket` BR-31: the choice of a branch no known session made; null while the person chose nothing.
    isTested: boolean(),
    // The person's yes to the merge of a branch that skips its test, given while the checkout could not take it.
    isMergeAsked: boolean().notNull().default(false),
    // The session at work on it in the checkout: its update's conflict (BR-59), its correction (BR-61), its merge.
    sessionId: text(),
    // BR-59: the files in conflict of an update not finished.
    conflicts: jsonb().$type<string[]>().notNull().default([]),
    failure: jsonb().$type<TestFailure>(),
    // BR-61: the person's text of the last problem sent, kept until the next test starts.
    problem: text(),
    problemFiles: jsonb().$type<AttachedFile[]>().notNull().default([]),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.branch] })],
);

export type ProjectTestBranch = typeof projectTestBranches.$inferSelect;

// `project` BR-63: the migrations a branch abandoned after its test may have left in the database, until « C'est fait ».
export const projectAbandonedMigrations = pgTable(
  "project_abandoned_migrations",
  {
    projectId: text().notNull(),
    branch: text().notNull(),
    // Its worktree's name, which the reminder shows.
    worktree: text().notNull(),
    migrations: jsonb().$type<string[]>().notNull(),
    abandonedAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.branch] })],
);

export type AbandonedMigrations = typeof projectAbandonedMigrations.$inferSelect;
