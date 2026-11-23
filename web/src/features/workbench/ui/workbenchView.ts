import type { components } from "../../../api/schema.d.ts";
import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";

export type LandingEntry = components["schemas"]["LandingEntry"];
export type RunningLanding = components["schemas"]["LandingsResponse"]["runningLanding"];
export type Tab = "landings" | "todos" | "ideas" | "qa" | "bugs";
export type EntryStatus = "ready" | "landing" | "failed" | "orphan";
export type SeloMode = "manual" | "supervised" | "auto";

// `workbench` FR-01: « Tableau » on opening and for any address but « Recette » (the former segments' names included,
// their links opening the board).
export type Segment = "board" | "qa";
export const segmentOf = (value: string | null): Segment => (value === "qa" ? "qa" : "board");

// `workbench` FR-01, FR-03: the address parameters that open a project's Dashboard Projet, on a segment or on an entry.
export const workbenchParams = (projectId: string, tab: Tab, entry?: string): Record<string, string> => ({ atelier: projectId, tab, ...(entry === undefined ? {} : { entry }) });

// `project` BR-07: an orphan entry reads « Orphelin », whatever selo wrote.
export const statusOf = (e: Pick<LandingEntry, "status" | "isOrphan">): EntryStatus => (e.isOrphan ? "orphan" : e.status);

export const statusLabel = (status: EntryStatus) => t(`workbench.status.${status}` as MessageKey);

// Each status in its own token (web CLAUDE.md, Design), in its tag and its dot.
export const statusColor = (status: EntryStatus) => `var(--land-${status})`;

// `workbench` FR-04: « Merger » for a « Prêt » entry not orphan while the mode is not « Auto », or whose last event was
// `ask` (`dev-agent` BR-07), and not launched from the page (FR-11); disabled while no dev agent is recorded, and once asked; switched off, its yes kept; hidden
// while the mode is not known yet.
export type LandAvailability = "hidden" | "noAgent" | "agentOff" | "requested" | "ready";

export function landAvailability(
  e: Pick<LandingEntry, "status" | "isOrphan" | "isRequested" | "lastSent" | "isLaunched">,
  mode: SeloMode | null,
  agent: { sessionId: string | null; isEnabled: boolean } | undefined,
): LandAvailability {
  if (statusOf(e) !== "ready" || e.isLaunched || mode === null || (mode === "auto" && e.lastSent !== "ask")) return "hidden";
  if (agent?.sessionId == null) return "noAgent";
  // Switched off, its note says the yes is kept, asked or not.
  if (!agent.isEnabled) return "agentOff";
  return e.isRequested ? "requested" : "ready";
}

// `workbench` FR-11: « Lancer le merge » for a « Prêt » entry not orphan, whatever the mode and the dev agent; disabled
// once a landing session was launched for its commit, or while another landing session of the project runs (`session` BR-49).
export type LaunchAvailability = "hidden" | "launched" | "running" | "ready";

export const launchAvailability = (e: Pick<LandingEntry, "status" | "isOrphan" | "isLaunched">, isLandingRunning = false): LaunchAvailability =>
  statusOf(e) !== "ready" ? "hidden" : e.isLaunched ? "launched" : isLandingRunning ? "running" : "ready";

// `workbench` FR-25: the « Prêt » entries not orphan whose landing session was not launched, oldest first.
export const waitingOf = <E extends Pick<LandingEntry, "status" | "isOrphan" | "isLaunched" | "readyAt">>(entries: E[]): E[] =>
  entries.filter((e) => statusOf(e) === "ready" && !e.isLaunched).sort((a, b) => Date.parse(a.readyAt) - Date.parse(b.readyAt));

// `workbench` FR-35: the release train « Tout merger » or « Merger la sélection » starts: the checked entries still waiting
// once two are, else every waiting one, in the queue's order.
export function trainOf<E extends Pick<LandingEntry, "worktree">>(waiting: E[], checked: ReadonlySet<string>): string[] {
  const picked = waiting.filter((e) => checked.has(e.worktree)).map((e) => e.worktree);
  return picked.length >= 2 ? picked : waiting.map((e) => e.worktree);
}

// `workbench` FR-25: the indicator's count, the worktrees landing now and the entries waiting.
export const queueCount = (running: RunningLanding, waiting: readonly unknown[]) => (running?.worktrees.length ?? 0) + waiting.length;

// `workbench` FR-34: « Relancer l'agent dev » while an entry waits, disabled with its reason while a landing runs or the dev
// agent is missing or switched off; hidden while nothing waits.
export type RelaunchAvailability = "hidden" | "running" | "noAgent" | "agentOff" | "ready";

export function relaunchAvailability(waiting: number, isLandingRunning: boolean, agent: { sessionId: string | null; isEnabled: boolean } | undefined): RelaunchAvailability {
  if (waiting === 0) return "hidden";
  if (isLandingRunning) return "running";
  if (agent?.sessionId == null) return "noAgent";
  return agent.isEnabled ? "ready" : "agentOff";
}

// `workbench` FR-04: « Demandé à l'agent dev » on a « Prêt » entry whose « Merger » was sent.
export const isAsked = (e: Pick<LandingEntry, "status" | "isOrphan" | "isRequested">) => e.isRequested && statusOf(e) === "ready";

// `workbench` FR-10: every failure in the page's own words, by the problem's code.
const REFUSALS: Record<string, MessageKey> = {
  not_found: "workbench.error.notFound",
  validation_failed: "workbench.error.invalid",
  landing_not_ready: "workbench.error.notReady",
  landing_orphan: "workbench.error.orphan",
  worktree_not_recorded: "workbench.error.notRecorded",
  landing_mode_auto: "workbench.error.modeAuto",
  no_dev_agent: "workbench.error.noAgent",
  landing_remove_failed: "workbench.error.removeFailed",
  worktree_folder_missing: "workbench.error.folderMissing",
  worktree_open_failed: "workbench.error.openFailed",
  landing_launched: "workbench.error.launched",
  cli_launch_off: "workbench.error.cliOff",
  claude_not_found: "workbench.error.claudeNotFound",
  launch_failed: "workbench.error.launchFailed",
  launch_timeout: "workbench.error.launchTimeout",
  landing_running: "workbench.error.landingRunning",
  nothing_waiting: "workbench.error.nothingWaiting",
  agent_disabled: "workbench.error.agentOff",
  already_queued: "workbench.error.alreadyQueued",
  bug_not_open: "workbench.error.bugNotOpen",
  bug_fix_elsewhere: "workbench.error.bugElsewhere",
  already_launched: "workbench.error.alreadyLaunched",
  todos_unreadable: "workbench.error.todosUnreadable",
  ideas_unreadable: "workbench.error.ideasUnreadable",
  todo_write_failed: "workbench.error.todoWriteFailed",
  idea_remove_failed: "workbench.error.ideaRemoveFailed",
  idea_write_failed: "workbench.error.ideaWriteFailed",
  qa_unrecorded: "workbench.error.qaUnrecorded",
  qa_check_not_failed: "workbench.error.qaNotFailed",
  already_handed: "workbench.error.alreadyHanded",
  agent_unnamed: "workbench.error.agentUnnamed",
  qa_running: "workbench.error.qaRunning",
  agent_busy: "workbench.error.agentBusy",
  tickets_unreadable: "workbench.error.ticketsUnreadable",
  tickets_write_failed: "workbench.error.ticketsWriteFailed",
  idea_not_accepted: "workbench.error.ideaNotAccepted",
  suggest_failed: "workbench.error.suggestFailed",
  suggest_timeout: "workbench.error.suggestTimeout",
};

export const errorText = (code: string | null) => t(REFUSALS[code ?? ""] ?? "workbench.error.unknown");
