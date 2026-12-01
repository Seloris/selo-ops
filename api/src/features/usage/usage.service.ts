import type { Clock } from "../../shared/clock.js";
import { ConflictError, type ProblemDetails } from "../../shared/errors.js";
import type { UsageReader } from "./usage.reader.js";
import type { QuotaHold, UsageQuota, UsageQuotas } from "./usage.schema.js";

// sessions-live FR-104: Claude is asked at most once every 5 minutes, whatever the number of pages polling, since it
// answers « too many requests » to more; an answer is kept as long, and concurrent reads share the call in flight.
export const USAGE_CACHE_MS = 300_000;

// `session` BR-68: the window whose used share is at or above the threshold, its reset time not passed; the one resetting
// last when both are (no reset time counting as last), since starts resume only once both are below. None while neither
// window is known.
export function quotaHoldOf(quotas: UsageQuotas, threshold: number, now: number): QuotaHold | null {
  const held = (["fiveHour", "sevenDay"] as const).flatMap((window) => {
    const quota = quotas[window];
    if (quota === null || quota.utilization < threshold || (quota.resetsAt !== null && Date.parse(quota.resetsAt) <= now)) return [];
    return [{ window, utilization: quota.utilization, resetsAt: quota.resetsAt }];
  });
  const resetOf = (hold: QuotaHold) => (hold.resetsAt === null ? Infinity : Date.parse(hold.resetsAt));
  return held.reduce<QuotaHold | null>((last, hold) => (last === null || resetOf(hold) > resetOf(last) ? hold : last), null);
}

// `session` BR-68: a start Selo Ops holds, the window that holds it in the problem.
export class QuotaNearError extends ConflictError {
  constructor(readonly hold: QuotaHold) {
    super("quota_near", `The ${hold.window === "fiveHour" ? "5-hour" : "weekly"} quota is at ${String(Math.round(hold.utilization))} %`);
  }

  override toProblemDetails(): ProblemDetails {
    return { ...super.toProblemDetails(), quota: this.hold };
  }
}

export function createUsageService({ reader, clock, threshold }: { reader: UsageReader; clock: Clock; threshold: () => Promise<number> }) {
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
  const quotas = (): Promise<UsageQuotas> => {
    const now = clock.now().getTime();
    // A clock set back (the tests) makes the entry stale too.
    if (cached === null || now - cached.at >= USAGE_CACHE_MS || now < cached.at) cached = { at: now, quotas: read() };
    return cached.quotas;
  };
  // `session` BR-68: whether Selo Ops' own starts are held now, from the quotas as last read.
  const hold = async (): Promise<QuotaHold | null> => quotaHoldOf(await quotas(), await threshold(), clock.now().getTime());
  return {
    quotas,
    hold,
    // `session` BR-68: a start refused while held.
    async assertBelow(): Promise<void> {
      const held = await hold();
      if (held !== null) throw new QuotaNearError(held);
    },
  };
}

export type UsageService = ReturnType<typeof createUsageService>;
