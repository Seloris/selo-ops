import type { components } from "../../../api/schema.d.ts";
import { dayTime } from "../../../shared/lib/dayTime.ts";
import { formatAge } from "../../../shared/lib/formatAge.ts";
import { t } from "../../../shared/lib/i18n/index.ts";

export type Bug = components["schemas"]["Bug"];
type BugStatus = Bug["status"];
type Switches = Pick<components["schemas"]["BugsResponse"], "isBugMonitorOn" | "isCliLaunchOn">;

// bugs FR-01: each status in its own colour, never a state colour.
const STATUS_COLORS: Record<BugStatus, string> = {
  open: "var(--bug-open)",
  launched: "var(--bug-launched)",
  fixed: "var(--bug-fixed)",
  dismissed: "var(--bug-dismissed)",
};

// bugs FR-01: how long ago the monitor noted it.
export const ageText = (iso: string, now: number) => formatAge(now - Date.parse(iso), { s: t("app.age.s"), min: t("app.age.min"), h: t("app.age.h"), d: t("app.age.d") });

// bugs FR-02: a date of the detail, « 17 nov. à 10:15 ».
export function dateText(iso: string, now: number): string {
  const { day, time } = dayTime(iso, now);
  return t("bugs.detail.at", { day, time });
}

export const statusLabel = (status: BugStatus) => t(`bugs.status.${status}`);
export const statusColor = (status: BugStatus) => STATUS_COLORS[status];

// bugs FR-03: « Envoyer au moniteur » on an open bug only; ready, or disabled with the first reason that holds.
export type SendAvailability = "hidden" | "ready" | "noProject" | "monitorOff" | "cliOff";

export function sendAvailability(bug: Bug, { isBugMonitorOn, isCliLaunchOn }: Switches): SendAvailability {
  if (bug.status !== "open") return "hidden";
  if (bug.project === null) return "noProject";
  if (!isBugMonitorOn) return "monitorOff";
  if (!isCliLaunchOn) return "cliOff";
  return "ready";
}

export const blockText = (block: Exclude<SendAvailability, "hidden" | "ready">) => t(`bugs.send.${block}`);

// A refused send in the page's own words, by the problem's code; any other failure with its message.
const REFUSALS: Record<string, Exclude<SendAvailability, "hidden" | "ready"> | "notOpen" | "notFound"> = {
  bug_no_project: "noProject",
  bug_monitor_off: "monitorOff",
  cli_launch_off: "cliOff",
  bug_not_open: "notOpen",
  not_found: "notFound",
};

export function sendErrorText(message: string): string {
  const refusal = REFUSALS[message];
  return refusal === undefined ? t("bugs.send.failed", { message: message || t("bugs.send.unknown") }) : t(`bugs.send.${refusal}`);
}
