import type { components } from "../../../api/schema.d.ts";
import { dayTime } from "../../../shared/lib/dayTime.ts";
import { t } from "../../../shared/lib/i18n/index.ts";
import { age } from "../../sessions/ui/sessionText.ts";

// app FR-35: the centre's list, its days and its ages. Pure: no React.

export type Notification = components["schemas"]["Notification"];

const DAY_MS = 86_400_000;
const isYesterday = (iso: string, now: number) => new Date(iso).toDateString() === new Date(now - DAY_MS).toDateString();

// « Aujourd'hui », « Hier », else its day (« 22 oct. »).
function dayLabel(iso: string, now: number): string {
  const { day, isToday } = dayTime(iso, now);
  if (isToday) return t("app.notify.today");
  return isYesterday(iso, now) ? t("app.notify.yesterday") : day;
}

// « il y a 2 min » today, else « hier à 18:42 » or « 22 oct. à 18:42 ».
export function ageText(iso: string, now: number): string {
  const { day, time, isToday } = dayTime(iso, now);
  if (isToday) return t("app.notify.ago", { age: age(now - Date.parse(iso)) });
  return t("app.notify.at", { day: isYesterday(iso, now) ? t("app.notify.yesterdayLower") : day, time });
}

// Newest first, as the API gives them: one group per day, in that order.
export function byDay(notifications: Notification[], now: number): { label: string; items: Notification[] }[] {
  const groups: { label: string; items: Notification[] }[] = [];
  for (const n of notifications) {
    const label = dayLabel(n.createdAt, now);
    const last = groups.at(-1);
    if (last?.label === label) last.items.push(n);
    else groups.push({ label, items: [n] });
  }
  return groups;
}

export const unreadCount = (notifications: Notification[]) => notifications.filter((n) => !n.isRead).length;
