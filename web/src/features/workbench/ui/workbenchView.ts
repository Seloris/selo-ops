import type { components } from "../../../api/schema.d.ts";
import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";

export type LandingEntry = components["schemas"]["LandingEntry"];
export type Idea = components["schemas"]["Idea"];
export type QueueTask = components["schemas"]["QueueTask"];
export type Queue = components["schemas"]["QueueResponse"];
export type Tab = "queue" | "landings" | "ideas";
export type EntryStatus = "ready" | "landing" | "failed" | "orphan";
export type SeloMode = "manual" | "supervised" | "auto";

// `workbench` FR-01: « File » on opening, and for an address naming no known segment (a former `?tab=changelog` too).
export const tabOf = (value: string | null): Tab => (value === "ideas" || value === "landings" ? value : "queue");

// `workbench` FR-13: each state in a token of the Atelier (web CLAUDE.md, Design), in its tag and its dot.
const TASK_COLORS: Record<QueueTask["state"], string> = { queued: "--land-orphan", running: "--land-landing", "to-land": "--land-ready", "to-check": "--land-failed", landed: "--hue-changelog" };
export const taskColor = (state: QueueTask["state"]) => `var(${TASK_COLORS[state]})`;
export const taskStateLabel = (state: QueueTask["state"]) => t(`workbench.task.state.${state}` as MessageKey);
// « Idée », « Bug », none when typed.
export const originLabel = (origin: QueueTask["origin"]) => (origin === "typed" || origin === "launch" ? null : t(`workbench.task.origin.${origin}` as MessageKey));
// `workbench` FR-13: who asked for the task: « Toi », « Agent dev », else the orchestrator's name.
export const launcherText = (task: Pick<QueueTask, "launcher" | "launcherName">) =>
  task.launcher === "person" ? t("workbench.task.launcher.person") : task.launcher === "dev-agent" ? t("workbench.task.launcher.devAgent") : (task.launcherName ?? t("workbench.task.launcher.orchestrator"));
// `workbench` FR-13: a request's first line, trimmed.
export const firstLineOf = (request: string) => request.trim().split(/\r?\n/)[0] ?? "";
// `task-queue` BR-02: why a task reads « À voir », a failed start by its problem's code.
export const reasonText = (task: Pick<QueueTask, "reason" | "error">) =>
  task.reason === null ? null : task.reason === "failed" ? t("workbench.task.reason.failed", { reason: errorText(task.error) }) : t(`workbench.task.reason.${task.reason}` as MessageKey);

// `workbench` FR-13: « En cours » and « À merger » first, then « En file » in their order, then « À voir » and « Mergée »;
// the API gives them in that order already.
// workbench FR-14, FR-16: a task or an idea goes to the project's dev agent: none recorded, both buttons wait for one
// (a queue not read yet blocks nothing).
export const handOffBlock = (queue: Pick<Queue, "devAgentId"> | undefined): string | null => (queue?.devAgentId === null ? t("workbench.queue.noDevAgent") : null);

export const isStarted = (task: Pick<QueueTask, "state">) => task.state !== "queued";

// `workbench` FR-13: « En pause », then 1 to 5.
export const PARALLELISM_CHOICES = [0, 1, 2, 3, 4, 5] as const;
export const parallelismLabel = (n: number) => (n === 0 ? t("workbench.queue.paused") : String(n));

// `workbench` FR-01, FR-03: the address parameters that open a project's Atelier, on a segment or on an entry.
// sessions-live FR-113: on « File », `entry` is the task picked.
export const workbenchParams = (projectId: string, tab: Tab, entry?: string): Record<string, string> => ({ atelier: projectId, tab, ...(entry === undefined ? {} : tab === "queue" ? { task: entry } : { entry }) });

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

// `workbench` FR-04: « Demandé à l'agent dev » on a « Prêt » entry whose « Merger » was sent.
export const isAsked = (e: Pick<LandingEntry, "status" | "isOrphan" | "isRequested">) => e.isRequested && statusOf(e) === "ready";

const TITLE_MAX = 80;

// `workbench` FR-08: its title, else its text cut.
export const ideaTitle = (idea: Pick<Idea, "title" | "text">) =>
  idea.title ?? (idea.text.length > TITLE_MAX ? `${idea.text.slice(0, TITLE_MAX - 1)}…` : idea.text);

// `workbench` FR-03, FR-08: an idea's id in the address, from its date and words, so that a line added or removed above it
// keeps it picked.
export function ideaKey(idea: Pick<Idea, "date" | "scope" | "title" | "text">): string {
  let hash = 5381;
  for (const char of `${idea.scope ?? ""}|${idea.title ?? ""}|${idea.text}`) hash = ((hash * 33) ^ char.charCodeAt(0)) >>> 0;
  return `${idea.date}-${hash.toString(36)}`;
}

// `workbench` FR-09: the request « Lancer » puts in the « Nouvelle session » window.
export const ideaRequest = (idea: Pick<Idea, "title" | "text">) => (idea.title === null ? idea.text : `${idea.title} : ${idea.text}`);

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
  already_queued: "workbench.error.alreadyQueued",
  task_started: "workbench.error.taskStarted",
  task_not_to_check: "workbench.error.taskNotToCheck",
  bug_not_open: "workbench.error.bugNotOpen",
  bug_fix_elsewhere: "workbench.error.bugElsewhere",
};

export const errorText = (code: string | null) => t(REFUSALS[code ?? ""] ?? "workbench.error.unknown");
