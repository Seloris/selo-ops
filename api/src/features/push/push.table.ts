import { pgTable, text } from "drizzle-orm/pg-core";

// The devices registered for web push (app FR-15, FR-16), one per push subscription, keyed by its endpoint.
export const pushDevices = pgTable("push_devices", {
  endpoint: text().primaryKey(),
  p256dh: text().notNull(),
  auth: text().notNull(),
});
