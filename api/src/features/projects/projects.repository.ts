import { and, asc, eq } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { projectAbandonedMigrations, projectScratchpads, projectTestBranches, type AbandonedMigrations, type ProjectTestBranch } from "./projects.table.js";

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

// `project` BR-56, BR-58: the finished branches the person acted on.
export interface ProjectTestBranchRepository {
  list(projectId: string): Promise<ProjectTestBranch[]>;
  // The row made on the first change, a branch not taken; `at`: `since`, moved with its state.
  save(projectId: string, branch: string, changes: Partial<Omit<ProjectTestBranch, "projectId" | "branch" | "since">>, at: Date): Promise<void>;
  remove(projectId: string, branch: string): Promise<void>;
}

export function createProjectTestBranchRepository(db: Database): ProjectTestBranchRepository {
  return {
    list: (projectId) => db.select().from(projectTestBranches).where(eq(projectTestBranches.projectId, projectId)),
    save: async (projectId, branch, changes, at) => {
      const set = { ...changes, ...(changes.state === undefined ? {} : { since: at }) };
      await db.insert(projectTestBranches).values({ since: at, ...set, projectId, branch }).onConflictDoUpdate({ target: [projectTestBranches.projectId, projectTestBranches.branch], set });
    },
    remove: async (projectId, branch) => {
      await db.delete(projectTestBranches).where(and(eq(projectTestBranches.projectId, projectId), eq(projectTestBranches.branch, branch)));
    },
  };
}

// `project` BR-63: the reminders « Base à remettre en ordre », oldest first.
export interface AbandonedMigrationRepository {
  list(projectId: string): Promise<AbandonedMigrations[]>;
  // A branch abandoned again adds to its reminder.
  add(row: AbandonedMigrations): Promise<void>;
  remove(projectId: string, branch: string): Promise<void>;
}

export function createAbandonedMigrationRepository(db: Database): AbandonedMigrationRepository {
  const table = projectAbandonedMigrations;
  const list = (projectId: string) => db.select().from(table).where(eq(table.projectId, projectId)).orderBy(asc(table.abandonedAt));
  return {
    list,
    add: async (row) => {
      const known = (await list(row.projectId)).find((r) => r.branch === row.branch)?.migrations ?? [];
      const migrations = [...new Set([...known, ...row.migrations])];
      await db.insert(table).values({ ...row, migrations }).onConflictDoUpdate({ target: [table.projectId, table.branch], set: { migrations, abandonedAt: row.abandonedAt } });
    },
    remove: async (projectId, branch) => {
      await db.delete(table).where(and(eq(table.projectId, projectId), eq(table.branch, branch)));
    },
  };
}
