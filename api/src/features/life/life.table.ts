import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

// `life` BR-01: an Area, its name unique (case ignored: it names a vault folder, BR-04), one of four identity colours.
export const lifeAreas = pgTable("life_areas", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  name: text().notNull(),
  color: text({ enum: ["id-1", "id-2", "id-3", "id-4"] }).notNull(),
  createdAt: timestamp({ withTimezone: true }).notNull(),
});

// `life` BR-01: a LifeOS project, in one Area, its name unique in it (case ignored); an Area holding one is never deleted.
export const lifeProjects = pgTable("life_projects", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  areaId: integer()
    .notNull()
    .references(() => lifeAreas.id, { onDelete: "restrict" }),
  name: text().notNull(),
  description: text().notNull(),
  // A local day, `YYYY-MM-DD`.
  dueDate: text(),
  // `life` BR-09: its « Bloc-notes », in the database, never in the vault.
  scratchpad: text().notNull().default(""),
  createdAt: timestamp({ withTimezone: true }).notNull(),
});

// `life` BR-02: a to-do, filed under an Area or a project (at most one), deleted with it.
export const lifeTodos = pgTable("life_todos", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  title: text().notNull(),
  areaId: integer().references(() => lifeAreas.id, { onDelete: "cascade" }),
  projectId: integer().references(() => lifeProjects.id, { onDelete: "cascade" }),
  // Local day `YYYY-MM-DD` and local time `HH:MM`.
  dueDate: text(),
  reminderTime: text(),
  repeat: text({ enum: ["none", "daily", "weekly", "monthly"] }).notNull(),
  // A monthly one's day of the month, so that one on the 31st comes back on the 31st after a shorter month.
  anchorDay: integer(),
  // The local day it was checked; null while open.
  doneOn: text(),
  // `life` BR-03: the occurrence (`{dueDate}T{reminderTime}`) whose reminder was raised, so that it raises once.
  remindedFor: text(),
  createdAt: timestamp({ withTimezone: true }).notNull(),
});

// `life` BR-08: a favourite, global or filed under an Area or a project, deleted with it.
export const lifeFavourites = pgTable("life_favourites", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  label: text().notNull(),
  url: text().notNull(),
  areaId: integer().references(() => lifeAreas.id, { onDelete: "cascade" }),
  projectId: integer().references(() => lifeProjects.id, { onDelete: "cascade" }),
  createdAt: timestamp({ withTimezone: true }).notNull(),
});

export type LifeAreaRow = typeof lifeAreas.$inferSelect;
export type LifeProjectRow = typeof lifeProjects.$inferSelect;
export type LifeTodoRow = typeof lifeTodos.$inferSelect;
export type LifeFavouriteRow = typeof lifeFavourites.$inferSelect;
