import type { components } from "../../../api/schema.d.ts";
import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";

export type LandingEntry = components["schemas"]["LandingEntry"];
export type Idea = components["schemas"]["Idea"];
export type Tab = "landings" | "ideas" | "changelog";
export type EntryStatus = "ready" | "landing" | "failed" | "orphan";
export type SeloMode = "manual" | "supervised" | "auto";

// `workbench` FR-01: « À lander » on opening, and for an address naming no known segment.
export const tabOf = (value: string | null): Tab => (value === "ideas" || value === "changelog" ? value : "landings");

// `workbench` FR-01, FR-03: the address parameters that open a project's Atelier, on a segment or on an entry.
export const workbenchParams = (projectId: string, tab: Tab, entry?: string): Record<string, string> => ({ atelier: projectId, tab, ...(entry === undefined ? {} : { entry }) });

// `project` BR-07: an orphan entry reads « Orphelin », whatever selo wrote.
export const statusOf = (e: Pick<LandingEntry, "status" | "isOrphan">): EntryStatus => (e.isOrphan ? "orphan" : e.status);

export const statusLabel = (status: EntryStatus) => t(`workbench.status.${status}` as MessageKey);

// Each status in its own token (web CLAUDE.md, Design), in its tag and its dot.
export const statusColor = (status: EntryStatus) => `var(--land-${status})`;

// `workbench` FR-04: « Lander » for a « Prêt » entry not orphan while the mode is not « Auto », or whose last event was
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

// `workbench` FR-11: « Lancer le landing » for a « Prêt » entry not orphan, whatever the mode and the dev agent; disabled
// once a landing session was launched for its commit (`session` BR-49).
export type LaunchAvailability = "hidden" | "launched" | "ready";

export const launchAvailability = (e: Pick<LandingEntry, "status" | "isOrphan" | "isLaunched">): LaunchAvailability =>
  statusOf(e) !== "ready" ? "hidden" : e.isLaunched ? "launched" : "ready";

// `workbench` FR-04: « Demandé à l'agent dev » on a « Prêt » entry whose « Lander » was sent.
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
};

export const errorText = (code: string | null) => t(REFUSALS[code ?? ""] ?? "workbench.error.unknown");
