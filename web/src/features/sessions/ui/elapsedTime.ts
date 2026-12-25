import { t } from "../../../shared/lib/i18n/index.ts";
import type { Session } from "../data/sessionView.ts";
import { age } from "./sessionText.ts";
import { hoursText, workedText } from "./workedTime.ts";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

// Rounded down, 5 characters at most: « <1m », « 59m », « 9h59 », « 47h », « 2j ».
function shortText(ms: number): string {
  if (ms < MIN) return t("sessions.elapsed.underMinute");
  if (ms < HOUR) return t("sessions.elapsed.minutes", { count: Math.floor(ms / MIN) });
  const hours = Math.floor(ms / HOUR);
  if (hours < 10) return t("sessions.elapsed.hoursMinutes", { hours, minutes: String(Math.floor((ms % HOUR) / MIN)).padStart(2, "0") });
  return hours < 48 ? t("sessions.elapsed.hours", { count: hours }) : t("sessions.elapsed.days", { count: Math.floor(ms / DAY) });
}

// sessions-live FR-237: the time elapsed since the session's creation, until now or until it settled, and its whole
// sentence with Claude's working time (`session` BR-103); null while the creation time is unknown.
export function elapsedOf(s: Pick<Session, "createdAt" | "settledAt" | "workedMs" | "workingSince">, now: number): { text: string; title: string } | null {
  const ms = Math.max(0, (s.settledAt === null ? now : Date.parse(s.settledAt)) - Date.parse(s.createdAt));
  if (Number.isNaN(ms)) return null;
  const time = ms >= DAY && ms < 2 * DAY ? hoursText(ms) : age(ms);
  const worked = workedText(s, now);
  const title = t(s.settledAt === null ? "sessions.elapsed.since" : "sessions.elapsed.lasted", { time });
  return { text: shortText(ms), title: worked === null ? title : `${title} · ${t("sessions.elapsed.worked", { time: worked })}` };
}
