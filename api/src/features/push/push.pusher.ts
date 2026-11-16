import { sendNotification } from "web-push";

export interface PushTarget {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface VapidKeys {
  publicKey: string;
  privateKey: string;
}

// Sends one push (app FR-15): web-push in the server, a fake in the tests and the demo. Rejects with the push
// service's `statusCode` when it answered one.
export interface Pusher {
  send(target: PushTarget, payload: string, keys: VapidKeys): Promise<void>;
}

// A fixed, generic contact: the push services ask for one, never the person's address.
export const VAPID_SUBJECT = "mailto:selo-ops@example.com";
const TIMEOUT_MS = 10_000;
// A notification the device could not get within the hour is stale: the push service drops it.
const TTL_SECONDS = 3600;

export function createWebPusher(): Pusher {
  return {
    send: async (target, payload, keys) => {
      await sendNotification(target, payload, { vapidDetails: { subject: VAPID_SUBJECT, ...keys }, timeout: TIMEOUT_MS, TTL: TTL_SECONDS });
    },
  };
}

export const statusCodeOf = (error: unknown): number | null =>
  typeof error === "object" && error !== null && "statusCode" in error && typeof error.statusCode === "number" ? error.statusCode : null;
