import type { components } from "../../../api/schema.d.ts";
import { dayTime } from "../../../shared/lib/dayTime.ts";
import { percentText } from "./usage.ts";

// sessions-live FR-104: what the head of the list shows of one usage window. Pure: no React.

export type UsageQuotas = components["schemas"]["UsageQuotas"];
export type UsageQuota = NonNullable<UsageQuotas["fiveHour"]>;

export interface QuotaView {
  // « 42 % », a narrow no-break space before the sign.
  percent: string;
  // The bar's fill, 0 to 1.
  ratio: number;
  // « 13:00 », with its day (« 21 nov. ») when it is not today; null when Claude gives no reset time.
  reset: { time: string; day: string | null } | null;
}

export function quotaView(quota: UsageQuota, now: number): QuotaView {
  const percent = percentText(quota.utilization / 100);
  const ratio = Math.min(Math.max(quota.utilization / 100, 0), 1);
  if (quota.resetsAt === null) return { percent, ratio, reset: null };
  const { day, time, isToday } = dayTime(quota.resetsAt, now);
  return { percent, ratio, reset: { time, day: isToday ? null : day } };
}

// « 13:00 » today, « 21 nov. 08:00 » another day.
export const resetText = ({ time, day }: { time: string; day: string | null }) => (day === null ? time : `${day} ${time}`);

// Nothing shows while neither window is known.
export const hasQuotas = (quotas: UsageQuotas | undefined): quotas is UsageQuotas => quotas !== undefined && (quotas.fiveHour !== null || quotas.sevenDay !== null);
