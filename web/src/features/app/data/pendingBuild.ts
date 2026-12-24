import type { components } from "../../../api/schema";
import { t } from "../../../shared/lib/i18n/index.ts";
import { dayTime } from "../../../shared/lib/dayTime.ts";

export type PendingBuild = components["schemas"]["PendingBuild"];

// `app` FR-22: an install alone triggers nothing until the next commit, so the rebuild is named after it; run from the root.
// The same script updates the selo plugins, which have no install of their own.
export function unblockCommand({ target, reason }: Pick<PendingBuild, "target" | "reason">): string {
  return reason === "install" && target !== "plugins" ? `cd ${target} && npm install --no-save && cd .. && node scripts/rebuild-dist.mjs` : "node scripts/rebuild-dist.mjs";
}

// Its line: what is left behind; the selo plugins are no build (`project` BR-43).
export function pendingTitle({ target, reason, since }: PendingBuild, now: number): string {
  if (target === "plugins") return t("app.build.pluginsFailed");
  return t(reason === "install" ? "app.build.skipped" : "app.build.failed", { target, since: sinceLabel(since, now) });
}

// « Dernier échec 12:41 · code 1 »; the code left out when no command ran, or when 0 would read as a success (a plugin
// update whose version did not move).
export function lastFailureText({ at, exitCode }: Pick<NonNullable<PendingBuild["failure"]>, "at" | "exitCode">, now: number): string {
  return t(exitCode === null || exitCode === 0 ? "app.build.lastFailure" : "app.build.lastFailureCode", { at: sinceLabel(at, now), code: String(exitCode) });
}

// « 12:41 » today, « 15 nov. 12:41 » before.
export function sinceLabel(since: string, now: number): string {
  const { day, time, isToday } = dayTime(since, now);
  return isToday ? time : `${day} ${time}`;
}
