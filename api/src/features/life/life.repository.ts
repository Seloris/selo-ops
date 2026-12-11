import { asc, eq, isNotNull } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { lifeAreas, lifeFavourites, lifeProjects, lifeTodos, type LifeAreaRow, type LifeFavouriteRow, type LifeProjectRow, type LifeTodoRow } from "./life.table.js";

type Insert<T extends { $inferInsert: unknown }> = Omit<T["$inferInsert"], "id">;
type Patch<T extends { $inferInsert: unknown }> = Partial<Insert<T>>;

export function createLifeRepository(db: Database) {
  const first = <T>(rows: T[]): T | null => rows[0] ?? null;
  return {
    areas: () => db.select().from(lifeAreas).orderBy(asc(lifeAreas.id)),
    area: async (id: number): Promise<LifeAreaRow | null> => first(await db.select().from(lifeAreas).where(eq(lifeAreas.id, id))),
    addArea: async (row: Insert<typeof lifeAreas>): Promise<LifeAreaRow> => first(await db.insert(lifeAreas).values(row).returning()) as LifeAreaRow,
    updateArea: async (id: number, patch: Patch<typeof lifeAreas>): Promise<LifeAreaRow> => first(await db.update(lifeAreas).set(patch).where(eq(lifeAreas.id, id)).returning()) as LifeAreaRow,
    // Its to-dos and favourites go with it (foreign keys).
    removeArea: async (id: number) => {
      await db.delete(lifeAreas).where(eq(lifeAreas.id, id));
    },

    projects: () => db.select().from(lifeProjects).orderBy(asc(lifeProjects.id)),
    project: async (id: number): Promise<LifeProjectRow | null> => first(await db.select().from(lifeProjects).where(eq(lifeProjects.id, id))),
    addProject: async (row: Insert<typeof lifeProjects>): Promise<LifeProjectRow> => first(await db.insert(lifeProjects).values(row).returning()) as LifeProjectRow,
    updateProject: async (id: number, patch: Patch<typeof lifeProjects>): Promise<LifeProjectRow> => first(await db.update(lifeProjects).set(patch).where(eq(lifeProjects.id, id)).returning()) as LifeProjectRow,
    removeProject: async (id: number) => {
      await db.delete(lifeProjects).where(eq(lifeProjects.id, id));
    },

    todos: () => db.select().from(lifeTodos).orderBy(asc(lifeTodos.id)),
    todo: async (id: number): Promise<LifeTodoRow | null> => first(await db.select().from(lifeTodos).where(eq(lifeTodos.id, id))),
    addTodo: async (row: Insert<typeof lifeTodos>): Promise<LifeTodoRow> => first(await db.insert(lifeTodos).values(row).returning()) as LifeTodoRow,
    updateTodo: async (id: number, patch: Patch<typeof lifeTodos>): Promise<LifeTodoRow> => first(await db.update(lifeTodos).set(patch).where(eq(lifeTodos.id, id)).returning()) as LifeTodoRow,
    removeTodo: async (id: number) => {
      await db.delete(lifeTodos).where(eq(lifeTodos.id, id));
    },
    removeDoneTodos: async () => {
      await db.delete(lifeTodos).where(isNotNull(lifeTodos.doneOn));
    },

    favourites: () => db.select().from(lifeFavourites).orderBy(asc(lifeFavourites.id)),
    addFavourite: async (row: Insert<typeof lifeFavourites>): Promise<LifeFavouriteRow> => first(await db.insert(lifeFavourites).values(row).returning()) as LifeFavouriteRow,
    updateFavourite: async (id: number, patch: Patch<typeof lifeFavourites>): Promise<LifeFavouriteRow | null> => first(await db.update(lifeFavourites).set(patch).where(eq(lifeFavourites.id, id)).returning()),
    removeFavourite: async (id: number): Promise<boolean> => (await db.delete(lifeFavourites).where(eq(lifeFavourites.id, id)).returning({ id: lifeFavourites.id })).length > 0,
  };
}

export type LifeRepository = ReturnType<typeof createLifeRepository>;
