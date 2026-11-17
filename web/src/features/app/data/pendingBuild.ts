import type { components } from "../../../api/schema";
import { dayTime } from "../../../shared/lib/dayTime.ts";

export type PendingBuild = components["schemas"]["PendingBuild"];

// `app` FR-22: an install alone triggers nothing until the next commit, so the rebuild is named after it; run from the root.
export function unblockCommand({ target, reason }: Pick<PendingBuild, "target" | "reason">): string {
  return reason === "install" ? `cd ${target} && npm ci && cd .. && node scripts/rebuild-dist.mjs` : "node scripts/rebuild-dist.mjs";
}

// « 12:41 » today, « 15 nov. 12:41 » before.
export function sinceLabel(since: string, now: number): string {
  const { day, time, isToday } = dayTime(since, now);
  return isToday ? time : `${day} ${time}`;
}
