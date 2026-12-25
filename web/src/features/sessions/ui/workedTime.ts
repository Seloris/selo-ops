import { t } from "../../../shared/lib/i18n/index.ts";
import type { Session } from "../data/sessionView.ts";
import { spanText } from "./trail.ts";

const HOUR = 3_600_000;

// In hours however long: « 26 h 05 ».
export const hoursText = (ms: number) => `${Math.floor(ms / HOUR)} ${t("app.age.h")} ${String(Math.floor((ms % HOUR) / 60_000)).padStart(2, "0")}`;

// sessions-live FR-237: the time Claude worked in the session (`session` BR-103), its turn under way counted until now;
// null while unknown. A day of work and more stays in hours (« 26 h 05 »).
export function workedText(s: Pick<Session, "workedMs" | "workingSince">, now: number): string | null {
  if (s.workedMs === null) return null;
  const ms = s.workedMs + (s.workingSince === null ? 0 : Math.max(0, now - Date.parse(s.workingSince)));
  return ms < 24 * HOUR ? spanText(ms) : hoursText(ms);
}
