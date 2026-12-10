import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

// The devices registered for web push (app FR-15, FR-16), one per push subscription, keyed by its endpoint.
export const pushDevices = pgTable("push_devices", {
  endpoint: text().primaryKey(),
  p256dh: text().notNull(),
  auth: text().notNull(),
});

// app FR-35: the notifications raised, the last 50 kept, written as raised so that one whose session left the export
// still reads.
export const notifications = pgTable("notifications", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  sessionId: text().notNull(),
  projectId: text().notNull(),
  projectName: text().notNull(),
  // The state it shows (`researcher` BR-05's « Proposition à valider », `dev-agent` BR-09's included).
  state: text().notNull(),
  // `session` BR-75: its title as read when raised; the column keeps its first name.
  title: text("request").notNull(),
  createdAt: timestamp({ withTimezone: true }).notNull(),
  // Null while unread.
  readAt: timestamp({ withTimezone: true }),
});
