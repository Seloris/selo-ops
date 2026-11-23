import type { components } from "../../../api/schema.d.ts";
import { t, tn, type MessageKey } from "../../../shared/lib/i18n/index.ts";

export type LandingEntry = components["schemas"]["LandingEntry"];
export type Idea = components["schemas"]["Idea"];
export type RunningLanding = components["schemas"]["LandingsResponse"]["runningLanding"];
export type Tab = "landings" | "todos" | "ideas" | "qa" | "bugs";
export type EntryStatus = "ready" | "landing" | "failed" | "orphan";
export type SeloMode = "manual" | "supervised" | "auto";

// `workbench` FR-01: « PR » on opening, and for an address naming no known segment (a former `?tab=queue` or
// `?tab=changelog` too), or « Bugs » outside Selo Ops' own project (`hasBugs`, FR-17).
export const tabOf = (value: string | null, hasBugs: boolean): Tab => (value === "todos" || value === "ideas" || value === "qa" || (value === "bugs" && hasBugs) ? value : "landings");

// `workbench` FR-16: an idea goes to the project's dev agent (its session id, undefined while the sessions are not read
// yet, which blocks nothing): none recorded, the button waits for one.
export const handOffBlock = (devAgentId: string | null | undefined, project: string): string | null => (devAgentId === null ? t("workbench.handOff.noDevAgent", { project }) : null);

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

// `workbench` FR-16: the idea handed to the dev agent names its title once, in `title` (none for an untitled idea), its
// text alone in `request`.
export const ideaHandOff = (idea: Pick<Idea, "date" | "scope" | "title" | "text">): components["schemas"]["DevAgentWork"] => ({
  ...(idea.title === null ? {} : { title: idea.title.slice(0, TITLE_MAX) }),
  request: idea.text,
  origin: { kind: "idea", key: ideaKey(idea) },
});

// `workbench` FR-16, FR-22, FR-32, `dev-agent` BR-10: the work goes at once, or is kept by a dev agent switched off or
// « En pause » until it is resumed.
const HANDED = {
  idea: ["workbench.handOff.toast", "workbench.handOff.held"],
  todo: ["workbench.todo.launchToast", "workbench.todo.launchHeld"],
  check: ["workbench.qa.handToast", "workbench.qa.handHeld"],
} as const satisfies Record<string, readonly [MessageKey, MessageKey]>;

export const handedToast = (kind: keyof typeof HANDED, isHeld: boolean) => t(HANDED[kind][isHeld ? 1 : 0]);

// `workbench` FR-34: merges a question tool holds are never counted as sent; else how many went, and the session resumed.
export function relaunchToast({ count, isResumed, isHeldByQuestion }: components["schemas"]["RelaunchResponse"]): { title: string; hint?: string } {
  if (isHeldByQuestion) return { title: tn("workbench.relaunch.heldByQuestion", count) };
  if (count === 0) return { title: t("workbench.relaunch.alreadyQueued") };
  return { title: tn("workbench.relaunch.toast", count), ...(isResumed ? { hint: t("workbench.relaunch.resumed") } : {}) };
}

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
};

// `workbench` FR-16: an idea's second hand-off is worded for the idea, `already_queued` otherwise speaking of a bug's fix.
export const errorText = (code: string | null, kind?: "idea") =>
  t(kind === "idea" && code === "already_queued" ? "workbench.error.ideaQueued" : (REFUSALS[code ?? ""] ?? "workbench.error.unknown"));
