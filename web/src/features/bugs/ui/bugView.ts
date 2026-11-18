import type { components } from "../../../api/schema.d.ts";
import { dayTime } from "../../../shared/lib/dayTime.ts";
import { formatAge } from "../../../shared/lib/formatAge.ts";
import { t } from "../../../shared/lib/i18n/index.ts";
import type { NewSessionForm } from "../../sessions/ui/newSession.ts";

export type Bug = components["schemas"]["BugEntry"];
type BugStatus = Bug["status"];
type BugsResponse = components["schemas"]["BugsResponse"];
type Switches = Pick<BugsResponse, "isBugMonitorOn" | "isCliLaunchOn">;

export const STATUSES: BugStatus[] = ["open", "launched", "fixed", "dismissed"];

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

// bugs FR-04: the status filters, « Ouverts » first and chosen on opening.
export type BugFilter = BugStatus | "all";
export const FILTERS: BugFilter[] = [...STATUSES, "all"];

export function filterCounts(bugs: Bug[]): Record<BugFilter, number> {
  const counts = { open: 0, launched: 0, fixed: 0, dismissed: 0, all: bugs.length };
  for (const b of bugs) counts[b.status] += 1;
  return counts;
}

const folded = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

// bugs FR-04: the bugs of the filter whose id, title, description or evidence holds the search, case and accents aside.
export function filterBugs(bugs: Bug[], filter: BugFilter, query: string): Bug[] {
  const q = folded(query.trim());
  return bugs.filter((b) => (filter === "all" || b.status === filter) && (q === "" || [b.id, b.title, b.description, b.evidence].some((field) => folded(field).includes(q))));
}

export const openCount = (bugs: Bug[]) => bugs.filter((b) => b.status === "open").length;

// sessions-live FR-100: the counts the monitor's session shows, null at 0 open bugs.
export interface MonitorBugs {
  open: number;
  total: number;
}

export function monitorCount(data: Pick<BugsResponse, "bugs"> | undefined): MonitorBugs | null {
  const open = data ? openCount(data.bugs) : 0;
  return data && open > 0 ? { open, total: data.bugs.length } : null;
}

// bugs FR-03: « Envoyer au moniteur » on an open bug only; ready, or disabled with the first reason that holds.
export type SendAvailability = "hidden" | "ready" | "monitorOff" | "cliOff";

export function sendAvailability(bug: Bug, { isBugMonitorOn, isCliLaunchOn }: Switches): SendAvailability {
  if (bug.status !== "open") return "hidden";
  if (!isBugMonitorOn) return "monitorOff";
  if (!isCliLaunchOn) return "cliOff";
  return "ready";
}

export const blockText = (block: Exclude<SendAvailability, "hidden" | "ready">) => t(`bugs.send.${block}`);

// bugs FR-05: « Lancer la correction » on an open bug only; disabled with sessions-live FR-60's reason, else while the
// export holds no project for Selo Ops' checkout.
export type FixAvailability = "hidden" | "ready" | "cliOff" | "apiDown" | "noProject";

export function fixAvailability(bug: Bug, seloOpsProject: BugsResponse["seloOpsProject"], newSessionBlock: "cliOff" | "apiDown" | null): FixAvailability {
  if (bug.status !== "open") return "hidden";
  if (newSessionBlock !== null) return newSessionBlock;
  return seloOpsProject === null ? "noProject" : "ready";
}

export const fixBlockText = (block: Exclude<FixAvailability, "hidden" | "ready">) => (block === "noProject" ? t("bugs.fix.noProject") : t(`sessions.new.${block}`));

// bugs FR-05: the request the window opens with; its « Confier à l'agent » choice adds `/selo-flow:pilot` itself.
export const fixRequestOf = (fixPrompt: string) => fixPrompt.trim().replace(/^\/selo-flow:pilot\s+/, "");

// bugs FR-05: the window opens on « Avancé », « Confier à l'agent » in a new worktree: pilot picks the lane, autonomously.
export const fixPresetOf = (fixPrompt: string): Partial<NewSessionForm> => ({ mode: "advanced", skill: "autonomous", lane: "agent", fromBlueprint: false, newWorktree: true, request: fixRequestOf(fixPrompt) });

// bugs FR-07: every failure in the page's own words, by the problem's code, never the API's English detail.
const REFUSALS: Record<string, Exclude<SendAvailability, "hidden" | "ready"> | "notOpen" | "notFound"> = {
  bug_monitor_off: "monitorOff",
  cli_launch_off: "cliOff",
  bug_not_open: "notOpen",
  not_found: "notFound",
};

export function sendErrorText(code: string | null): string {
  const refusal = code !== null && Object.hasOwn(REFUSALS, code) ? REFUSALS[code] : undefined;
  return refusal === undefined ? t("bugs.send.failed", { message: t(code === "bugs_unreadable" ? "bugs.page.folderUnreadable" : "bugs.send.unknown") }) : t(`bugs.send.${refusal}`);
}

const STATUS_REFUSALS: Record<string, "bugs.status.notFound" | "bugs.status.invalid" | "bugs.page.folderUnreadable"> = {
  not_found: "bugs.status.notFound",
  validation_failed: "bugs.status.invalid",
  bugs_unreadable: "bugs.page.folderUnreadable",
};

export function statusErrorText(code: string | null): string {
  const reason = code !== null && Object.hasOwn(STATUS_REFUSALS, code) ? STATUS_REFUSALS[code] : undefined;
  return t("bugs.status.failed", { message: t(reason ?? "bugs.send.unknown") });
}

// bugs FR-01: the first read's failure, the folder named when it cannot be read.
export const readErrorText = (code: string | null, detail: string | null) =>
  code === "bugs_unreadable" ? t("bugs.page.unreadable", { folder: detail ?? "" }) : t("bugs.page.error", { message: t("bugs.page.errorUnknown") });

// bugs FR-01: a failed refresh, the list kept as last read.
export const staleText = (code: string | null) => t("bugs.page.stale", { message: t(code === "bugs_unreadable" ? "bugs.page.folderUnreadable" : "bugs.page.errorUnknown") });
