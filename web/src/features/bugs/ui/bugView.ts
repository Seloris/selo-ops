import type { components } from "../../../api/schema.d.ts";
import { dayTime } from "../../../shared/lib/dayTime.ts";
import { formatAge } from "../../../shared/lib/formatAge.ts";
import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import type { ConversationMessage } from "../../sessions/data/conversation.ts";
import type { NewSessionForm } from "../../sessions/ui/newSession.ts";

export type Bug = components["schemas"]["BugEntry"];
type BugStatus = Bug["status"];
type BugsResponse = components["schemas"]["BugsResponse"];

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

// bugs FR-05: « Lancer la correction » on an open bug only; disabled with sessions-live FR-60's reason, else while the
// export holds no project for Selo Ops' checkout.
export type FixAvailability = "hidden" | "ready" | "cliOff" | "apiDown" | "noProject";

export function fixAvailability(bug: Bug, seloOpsProject: BugsResponse["seloOpsProject"], newSessionBlock: "cliOff" | "apiDown" | null): FixAvailability {
  if (bug.status !== "open") return "hidden";
  if (newSessionBlock !== null) return newSessionBlock;
  return seloOpsProject === null ? "noProject" : "ready";
}

// bugs FR-10: « Mettre en file » on an open bug, disabled while a task made from it is not done, else as « Lancer la
// correction » is.
export type QueueAvailability = FixAvailability | "queued";
export const queueAvailability = (fix: FixAvailability, isQueued: boolean): QueueAvailability => (fix === "hidden" ? "hidden" : isQueued ? "queued" : fix);

export const fixBlockText = (block: Exclude<FixAvailability, "hidden" | "ready">) => (block === "noProject" ? t("bugs.fix.noProject") : t(`sessions.new.${block}`));

// bugs FR-05: the request the window opens with; its « Confier à l'agent » choice adds `/selo-flow:pilot` itself.
export const fixRequestOf = (fixPrompt: string) => fixPrompt.trim().replace(/^\/selo-flow:pilot\s+/, "");

// bugs FR-05, sessions-live FR-107: what the fix is asked, the session it was found in to read first.
export const fixTextOf = (bug: Bug) =>
  `${fixRequestOf(bug.fixPrompt)} Read the session ${bug.sessionId} it was found in through Selo Ops (its entry and its conversation), reproduce the bug first, then fix it.`;

// bugs FR-05: the window opens on « Avancé », « Confier à l'agent » in a new worktree: pilot picks the lane, autonomously,
// under the bug monitor, which « Agent » keeps (sessions-live FR-108).
export const fixPresetOf = (bug: Bug): Partial<NewSessionForm> => ({
  mode: "advanced",
  skill: "autonomous",
  lane: "agent",
  fromBlueprint: false,
  newWorktree: true,
  request: fixTextOf(bug),
  agent: "bugMonitor",
  isAgentLocked: true,
});

// sessions-live FR-107: the conversation's « Lancer la correction » starts at once, as an analysis' « Oui » does
// (`bug-monitor` BR-08): the pilot in fastlane, in a new worktree, with no question, in Selo Ops' checkout, auto mode on,
// the bug named so that it turns « lancé » and its fix shows under the monitor (BR-07, BR-09). The same command as the
// API's `fixProposalOf` (sessions.bugmonitor.ts): a change of one goes to the other.
export const directFixOf = (bug: Bug, project: { id: string; folder: string }) => ({
  projectId: project.id,
  body: {
    folder: project.folder,
    command: `/selo-flow:pilot ${fixTextOf(bug)} --fastlane --worktree --questions none`,
    title: bug.title,
    isAutoMode: true,
    bugId: bug.id,
  },
});

const BUG_ID = /\b\d{8}-\d{6}-\d+\b/g;

// sessions-live FR-107: each « ouvert » or « lancé » bug of the list under the first reply of Claude whose text names its
// id, the message that noted it; keyed by the message's offset.
export function bugsNotedIn(messages: readonly ConversationMessage[], bugs: readonly Bug[]): Map<number, Bug[]> {
  const left = new Map(bugs.filter((b) => b.status === "open" || b.status === "launched").map((b) => [b.id, b]));
  const noted = new Map<number, Bug[]>();
  for (const message of messages) {
    if (message.role !== "claude") continue;
    for (const part of message.parts) {
      if (part.kind !== "text") continue;
      for (const [id] of part.text.matchAll(BUG_ID)) {
        const bug = left.get(id);
        if (bug === undefined) continue;
        left.delete(id);
        noted.set(message.offset, [...(noted.get(message.offset) ?? []), bug]);
      }
    }
  }
  return noted;
}

// bugs FR-07: every failure in the page's own words, by the problem's code, never the API's English detail.
const STATUS_REFUSALS: Record<string, "bugs.status.notFound" | "bugs.status.invalid" | "bugs.page.folderUnreadable"> = {
  not_found: "bugs.status.notFound",
  validation_failed: "bugs.status.invalid",
  bugs_unreadable: "bugs.page.folderUnreadable",
};

const FOLDER_REFUSALS: Record<string, "bugs.folder.missing" | "bugs.folder.openFailed"> = {
  bugs_folder_missing: "bugs.folder.missing",
  bugs_folder_open_failed: "bugs.folder.openFailed",
};

const reasonOf = (refusals: Record<string, MessageKey>, code: string | null) => t(code !== null && Object.hasOwn(refusals, code) ? refusals[code]! : "bugs.status.unknown");

export const statusErrorText = (code: string | null) => t("bugs.status.failed", { message: reasonOf(STATUS_REFUSALS, code) });

// bugs FR-09: a deletion refused, in the status' words for the same codes.
export const deleteErrorText = (code: string | null) => t("bugs.delete.failed", { message: reasonOf(STATUS_REFUSALS, code) });

// bugs FR-08: the folder missing or the explorer not started.
export const folderErrorText = (code: string | null) => t("bugs.folder.failed", { message: reasonOf(FOLDER_REFUSALS, code) });

// bugs FR-01: the first read's failure, the folder named when it cannot be read.
export const readErrorText = (code: string | null, detail: string | null) =>
  code === "bugs_unreadable" ? t("bugs.page.unreadable", { folder: detail ?? "" }) : t("bugs.page.error", { message: t("bugs.page.errorUnknown") });

// bugs FR-01: a failed refresh, the list kept as last read.
export const staleText = (code: string | null) => t("bugs.page.stale", { message: t(code === "bugs_unreadable" ? "bugs.page.folderUnreadable" : "bugs.page.errorUnknown") });
