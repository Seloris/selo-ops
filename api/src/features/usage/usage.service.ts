import type { Clock } from "../../shared/clock.js";
import type { UsageReader } from "./usage.reader.js";
import type { UsageQuotas } from "./usage.schema.js";

// sessions-live FR-104: Claude is asked at most once a minute, whatever the number of pages polling, so that it never
// answers « too many requests »; an unavailable answer is kept as long, and concurrent reads share the call in flight.
export const USAGE_CACHE_MS = 60_000;

export function createUsageService({ reader, clock }: { reader: UsageReader; clock: Clock }) {
  let cached: { at: number; quotas: Promise<UsageQuotas> } | null = null;
  return {
    quotas(): Promise<UsageQuotas> {
      const now = clock.now().getTime();
      // A clock set back (the tests) makes the entry stale too.
      if (cached === null || now - cached.at >= USAGE_CACHE_MS || now < cached.at) cached = { at: now, quotas: reader.read() };
      return cached.quotas;
    },
  };
}

export type UsageService = ReturnType<typeof createUsageService>;
