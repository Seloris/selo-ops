import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

// `task-queue` BR-01: a project's tasks in their order, Selo Ops' own data; their state is derived at each read (BR-02).
export const queueTasks = pgTable("queue_tasks", {
  id: text().primaryKey(),
  projectId: text().notNull(),
  position: integer().notNull(),
  title: text().notNull(),
  request: text().notNull(),
  origin: text({ enum: ["typed", "idea", "bug"] }).notNull(),
  // The idea's key in the Atelier's address, or the bug's id; null for a typed task.
  originKey: text(),
  // Set before the launch, so that a launch whose session id stays unknown holds its place and is never started twice.
  startedAt: timestamp({ withTimezone: true }),
  sessionId: text(),
  // Why its start was refused or failed.
  error: text(),
  createdAt: timestamp({ withTimezone: true }).notNull(),
});

export type QueueTask = typeof queueTasks.$inferSelect;

// `task-queue` BR-01: a project's « Tâches en parallèle », 2 while never set.
export const queueParallelism = pgTable("queue_parallelism", {
  projectId: text().primaryKey(),
  parallelism: integer().notNull(),
});
