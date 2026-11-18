import type { Clock } from "../../shared/clock.js";
import type { UsageReader } from "./usage.reader.js";
import type { UsageQuota, UsageQuotas } from "./usage.schema.js";

// sessions-live FR-104: Claude is asked at most once every 5 minutes, whatever the number of pages polling, since it
// answers « too many requests » to more; an answer is kept as long, and concurrent reads share the call in flight.
export const USAGE_CACHE_MS = 300_000;

export function createUsageService({ reader, clock }: { reader: UsageReader; clock: Clock }) {
  let cached: { at: number; quotas: Promise<UsageQuotas> } | null = null;
  // The last read with a window, given again while Claude's answer is unavailable (a 429 among others), less each window
  // whose reset time has passed: its share no longer holds.
  let lastRead: UsageQuotas | null = null;
  const current = (quota: UsageQuota | null) => (quota?.resetsAt != null && Date.parse(quota.resetsAt) <= clock.now().getTime() ? null : quota);
  const read = async (): Promise<UsageQuotas> => {
    const quotas = await reader.read();
    if (quotas.fiveHour === null && quotas.sevenDay === null) return lastRead === null ? quotas : { fiveHour: current(lastRead.fiveHour), sevenDay: current(lastRead.sevenDay) };
    lastRead = quotas;
    return quotas;
  };
  return {
    quotas(): Promise<UsageQuotas> {
      const now = clock.now().getTime();
      // A clock set back (the tests) makes the entry stale too.
      if (cached === null || now - cached.at >= USAGE_CACHE_MS || now < cached.at) cached = { at: now, quotas: read() };
      return cached.quotas;
    },
  };
}

export type UsageService = ReturnType<typeof createUsageService>;
