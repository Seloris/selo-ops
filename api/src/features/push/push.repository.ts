import { eq } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import type { PushTarget } from "./push.pusher.js";
import { pushDevices } from "./push.table.js";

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
