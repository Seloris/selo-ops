import { eq } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { projectScratchpads } from "./projects.table.js";

export interface ProjectScratchpadRepository {
  // Null while the person never wrote in it.
  find(projectId: string): Promise<string | null>;
  save(projectId: string, text: string): Promise<void>;
}

export function createProjectScratchpadRepository(db: Database): ProjectScratchpadRepository {
  return {
    find: async (projectId) => (await db.select({ text: projectScratchpads.text }).from(projectScratchpads).where(eq(projectScratchpads.projectId, projectId)))[0]?.text ?? null,
    save: async (projectId, text) => {
      await db.insert(projectScratchpads).values({ projectId, text }).onConflictDoUpdate({ target: projectScratchpads.projectId, set: { text } });
    },
  };
}
