import { integer, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import type { LaunchSession } from "../launches/launches.schema.js";

// `task-queue` BR-01: a project's tasks in their order, Selo Ops' own data; their state is derived at each read (BR-02).
export const queueTasks = pgTable("queue_tasks", {
  id: text().primaryKey(),
  projectId: text().notNull(),
  position: integer().notNull(),
  title: text().notNull(),
  request: text().notNull(),
  origin: text({ enum: ["typed", "idea", "bug", "launch"] }).notNull(),
  // The idea's key in the Atelier's address, or the bug's id; null for a typed task or a launch.
  originKey: text(),
  // `task-queue` BR-04: a launch's settings as it was asked for, `model` kept absent or null as given (`session` BR-50);
  // null for a typed task, an idea's or a bug's, whose settings are derived at its start (BR-03).
  launch: jsonb().$type<LaunchSession>(),
  // `task-queue` BR-01: "person", or the session id of the orchestrator that asked for it; null when that one is unknown.
  launcher: text().default("person"),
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
