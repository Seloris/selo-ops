import { pgTable, text } from "drizzle-orm/pg-core";

// `project` BR-42: a listed project's « Bloc-notes »; no row until the person writes in it.
export const projectScratchpads = pgTable("project_scratchpads", {
  // The project's id, its base checkout's folder as the export names it.
  projectId: text().primaryKey(),
  text: text().notNull(),
});
