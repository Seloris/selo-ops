import type { components } from "../../../api/schema.d.ts";
import { dayTime } from "../../../shared/lib/dayTime.ts";
import { t } from "../../../shared/lib/i18n/index.ts";
import { percentText } from "./usage.ts";

// sessions-live FR-104: what the head of the list shows of one usage window. Pure: no React.

export type UsageQuotas = components["schemas"]["UsageAnswer"];
// `session` BR-68: the window holding Selo Ops' own starts, as the usage and a quota_near refusal give it.
export type QuotaHold = NonNullable<components["schemas"]["ProblemDetails"]["quota"]>;
export type UsageQuota = NonNullable<UsageQuotas["fiveHour"]>;

export interface QuotaView {
  // « 42 % », a narrow no-break space before the sign.
  percent: string;
  // The ring's arc, 0 to 1.
  ratio: number;
  // The ring's state colour: green under 70 %, amber from 70 %, rose from 90 %.
  level: "ok" | "warn" | "danger";
  // « 13:00 », with its day (« 21 nov. ») when it is not today; null when Claude gives no reset time.
  reset: { time: string; day: string | null } | null;
}

export function quotaView(quota: UsageQuota, now: number): QuotaView {
  const percent = percentText(quota.utilization / 100);
  const ratio = Math.min(Math.max(quota.utilization / 100, 0), 1);
  // On the share shown, rounded: « 70 % » is never green.
  const shown = Math.round(quota.utilization);
  const level = shown >= 90 ? "danger" : shown >= 70 ? "warn" : "ok";
  if (quota.resetsAt === null) return { percent, ratio, level, reset: null };
  const { day, time, isToday } = dayTime(quota.resetsAt, now);
  return { percent, ratio, level, reset: { time, day: isToday ? null : day } };
}

// `session` BR-68: « Quota 5 h à 93 % », the window and its share rounded, as the hand launch's question and the header's hover say it.
export const quotaHoldName = (hold: QuotaHold): string =>
  t("sessions.quotaHold.name", { window: t(hold.window === "fiveHour" ? "sessions.quotaHold.fiveHour" : "sessions.quotaHold.sevenDay"), percent: percentText(Math.round(hold.utilization) / 100) });

// `session` BR-68: a hand launch sent, and sent again with the override once the person said yes to the quota's question;
// a no keeps the refusal.
export async function sendAskingQuota<R extends { error?: { code?: string; quota?: QuotaHold } }>(send: (isQuotaOverride: boolean) => Promise<R>, ask: (hold: QuotaHold) => Promise<boolean>): Promise<R> {
  const first = await send(false);
  const hold = first.error?.code === "quota_near" ? first.error.quota : undefined;
  return hold !== undefined && (await ask(hold)) ? send(true) : first;
}

// The same for one launch sent again after another question (app FR-47): the person's yes holds, never asked twice.
export function rememberingQuota(ask: (hold: QuotaHold) => Promise<boolean>) {
  let isOverride = false;
  return <R extends { error?: { code?: string; quota?: QuotaHold } }>(send: (isQuotaOverride: boolean) => Promise<R>): Promise<R> =>
    isOverride ? send(true) : sendAskingQuota(send, async (hold) => (isOverride = await ask(hold)));
}

// app FR-37: the header's « Quota proche : lancements en pause jusqu'à {heure} », the day before the time when it is not today.
export function quotaHoldText(hold: QuotaHold, now: number): string {
  if (hold.resetsAt === null) return t("app.quotaHold.paused");
  const { day, time, isToday } = dayTime(hold.resetsAt, now);
  return t("app.quotaHold.until", { until: isToday ? time : `${day} ${time}` });
}

// Nothing shows while neither window is known.
export const hasQuotas = (quotas: UsageQuotas | undefined): quotas is UsageQuotas => quotas !== undefined && (quotas.fiveHour !== null || quotas.sevenDay !== null);
