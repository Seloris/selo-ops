import { and, asc, eq, inArray, isNull, max } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { queueParallelism, queueTasks, type QueueTask } from "./queue.table.js";

export const DEFAULT_PARALLELISM = 2;

export interface QueueRepository {
  // In their order.
  list(projectId: string): Promise<QueueTask[]>;
  // The projects holding a task not started yet.
  projectsWithQueued(): Promise<string[]>;
  // At the end of the project's order.
  add(task: Omit<QueueTask, "position" | "startedAt" | "sessionId" | "error">): Promise<QueueTask>;
  swap(a: QueueTask, b: QueueTask): Promise<void>;
  // True when this call took the task: a task already taken is never started twice.
  claim(id: string, at: Date): Promise<boolean>;
  started(id: string, result: { sessionId: string | null; error: string | null }): Promise<void>;
  // At the end of the order, never started.
  requeue(task: QueueTask): Promise<void>;
  remove(ids: string[]): Promise<void>;
  parallelism(projectId: string): Promise<number>;
  setParallelism(projectId: string, parallelism: number): Promise<void>;
}

export function createQueueRepository(db: Database): QueueRepository {
  const nextPosition = async (projectId: string) => {
    const [row] = await db.select({ last: max(queueTasks.position) }).from(queueTasks).where(eq(queueTasks.projectId, projectId));
    return (row?.last ?? 0) + 1;
  };
  return {
    list: (projectId) => db.select().from(queueTasks).where(eq(queueTasks.projectId, projectId)).orderBy(asc(queueTasks.position)),
    projectsWithQueued: async () => (await db.selectDistinct({ projectId: queueTasks.projectId }).from(queueTasks).where(isNull(queueTasks.startedAt))).map((r) => r.projectId),
    add: async (task) => {
      const [row] = await db
        .insert(queueTasks)
        .values({ ...task, position: await nextPosition(task.projectId) })
        .returning();
      return row!;
    },
    swap: async (a, b) => {
      await db.transaction(async (tx) => {
        await tx.update(queueTasks).set({ position: b.position }).where(eq(queueTasks.id, a.id));
        await tx.update(queueTasks).set({ position: a.position }).where(eq(queueTasks.id, b.id));
      });
    },
    claim: async (id, at) => (await db.update(queueTasks).set({ startedAt: at }).where(and(eq(queueTasks.id, id), isNull(queueTasks.startedAt))).returning({ id: queueTasks.id })).length === 1,
    started: async (id, { sessionId, error }) => {
      await db.update(queueTasks).set({ sessionId, error }).where(eq(queueTasks.id, id));
    },
    requeue: async (task) => {
      await db
        .update(queueTasks)
        .set({ position: await nextPosition(task.projectId), startedAt: null, sessionId: null, error: null })
        .where(eq(queueTasks.id, task.id));
    },
    remove: async (ids) => {
      if (ids.length > 0) await db.delete(queueTasks).where(inArray(queueTasks.id, ids));
    },
    parallelism: async (projectId) => {
      const [row] = await db.select({ parallelism: queueParallelism.parallelism }).from(queueParallelism).where(eq(queueParallelism.projectId, projectId));
      return row?.parallelism ?? DEFAULT_PARALLELISM;
    },
    setParallelism: async (projectId, parallelism) => {
      await db.insert(queueParallelism).values({ projectId, parallelism }).onConflictDoUpdate({ target: queueParallelism.projectId, set: { parallelism } });
    },
  };
}
