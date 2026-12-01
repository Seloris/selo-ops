import { and, desc, eq, inArray, isNull, ne, notInArray, or } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import type { PushTarget } from "./push.pusher.js";
import { notifications, pushDevices } from "./push.table.js";

export interface PushDeviceRepository {
  // A device registered again keeps one row, its keys updated.
  save(device: PushTarget): Promise<void>;
  list(): Promise<PushTarget[]>;
  remove(endpoint: string): Promise<void>;
}

export function createPushDeviceRepository(db: Database): PushDeviceRepository {
  return {
    save: async ({ endpoint, keys: { p256dh, auth } }) => {
      await db.insert(pushDevices).values({ endpoint, p256dh, auth }).onConflictDoUpdate({ target: pushDevices.endpoint, set: { p256dh, auth } });
    },
    list: async () => (await db.select().from(pushDevices)).map(({ endpoint, p256dh, auth }) => ({ endpoint, keys: { p256dh, auth } })),
    remove: async (endpoint) => {
      await db.delete(pushDevices).where(eq(pushDevices.endpoint, endpoint));
    },
  };
}

// app FR-35: the last 50 notifications are kept.
export const NOTIFICATIONS_KEPT = 50;

export type NotificationRow = typeof notifications.$inferSelect;
export type NewNotification = Omit<typeof notifications.$inferInsert, "id" | "readAt">;

export interface NotificationRepository {
  // The older ones beyond the last 50 are deleted.
  add(rows: NewNotification[]): Promise<void>;
  // Newest first.
  list(): Promise<NotificationRow[]>;
  // An unknown or already read id changes nothing.
  markRead(id: number, at: Date): Promise<void>;
  markAllRead(at: Date): Promise<void>;
  // app FR-35, `session` BR-61: the unread ones in one of `states` of each session given, but those in its `keep` state.
  markReadOf(sessions: { sessionId: string; keep: string | null }[], states: readonly string[], at: Date): Promise<void>;
}

export function createNotificationRepository(db: Database): NotificationRepository {
  return {
    add: async (rows) => {
      if (rows.length === 0) return;
      await db.transaction(async (tx) => {
        await tx.insert(notifications).values(rows);
        const kept = tx.select({ id: notifications.id }).from(notifications).orderBy(desc(notifications.id)).limit(NOTIFICATIONS_KEPT);
        await tx.delete(notifications).where(notInArray(notifications.id, kept));
      });
    },
    list: () => db.select().from(notifications).orderBy(desc(notifications.id)).limit(NOTIFICATIONS_KEPT),
    markRead: async (id, at) => {
      await db.update(notifications).set({ readAt: at }).where(and(eq(notifications.id, id), isNull(notifications.readAt)));
    },
    markAllRead: async (at) => {
      await db.update(notifications).set({ readAt: at }).where(isNull(notifications.readAt));
    },
    markReadOf: async (sessions, states, at) => {
      if (sessions.length === 0) return;
      const ofSession = sessions.map(({ sessionId, keep }) => and(eq(notifications.sessionId, sessionId), keep === null ? undefined : ne(notifications.state, keep)));
      await db.update(notifications).set({ readAt: at }).where(and(isNull(notifications.readAt), inArray(notifications.state, [...states]), or(...ofSession)));
    },
  };
}
