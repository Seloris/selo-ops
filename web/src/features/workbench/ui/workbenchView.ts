import type { components } from "../../../api/schema.d.ts";
import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";

export type LandingEntry = components["schemas"]["LandingEntry"];
export type RunningLanding = components["schemas"]["LandingsResponse"]["runningLanding"];
export type Tab = "landings" | "todos" | "ideas" | "qa" | "bugs";
export type EntryStatus = "ready" | "landing" | "failed" | "orphan" | "interrupted" | "on_base";

// `workbench` FR-01: « Tableau » on opening and for any address but « Recette » (the former segments' names included,
// their links opening the board).
export type Segment = "board" | "qa";
export const segmentOf = (value: string | null): Segment => (value === "qa" ? "qa" : "board");

// `workbench` FR-01, FR-03: the address parameters that open a project's Dashboard Projet, on a segment or on an entry.
export const workbenchParams = (projectId: string, tab: Tab, entry?: string): Record<string, string> => ({ atelier: projectId, tab, ...(entry === undefined ? {} : { entry }) });

// `project` BR-07, BR-17: an orphan entry reads « Orphelin », whatever selo wrote; a stalled one « Merge interrompu », or
// « Déjà mergé » once its work is on the base branch.
export const statusOf = (e: Pick<LandingEntry, "status" | "isOrphan" | "stall">): EntryStatus => (e.isOrphan ? "orphan" : (e.stall ?? e.status));
const isLandable = (e: Pick<LandingEntry, "status" | "isOrphan" | "stall">) => ["ready", "interrupted"].includes(statusOf(e));

export const statusLabel = (status: EntryStatus) => t(`workbench.status.${status}` as MessageKey);

// Each status in its own token (web CLAUDE.md, Design), in its tag and its dot.
export const statusColor = (status: EntryStatus) => `var(--land-${status.replace("_", "-")})`;

// `workbench` FR-11: « Lancer le merge » for a « Prêt » or interrupted entry not orphan, whatever the mode and the dev agent; disabled
// once a landing session was launched for its commit, or while another landing session of the project runs (`session` BR-49).
export type LaunchAvailability = "hidden" | "launched" | "running" | "ready";

// FR-75: the session whose review « Relire » opens: the entry's own, else (an entry registered again after a conflict, by
// the landing session) the newest session whose landing entry is this worktree's; `isCorrecting` while that session works
// (its corrections pass, `session` BR-94): the entry stays held, with nothing to review until its next footer.
const TURN_OVER = new Set(["job-done", "turn-ended", "stopped"]);
type KnownSession = { id: string; updatedAt: string; state: string; landingEntry: { worktree: string } | null; launchedReview: { state: string } | null };
export function reviewSessionOf(
  e: Pick<LandingEntry, "worktree" | "sessionId" | "isInGuidedReview">,
  sessions: readonly KnownSession[] = [],
): { id: string; isCorrecting: boolean } | null {
  const own = sessions.filter((s) => s.landingEntry?.worktree === e.worktree).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  // `project` BR-55: a launched guided review opens on the session it was launched on, whatever it does.
  const reviewed = e.isInGuidedReview ? own.find((s) => s.launchedReview !== null) : undefined;
  if (reviewed !== undefined) return { id: reviewed.id, isCorrecting: false };
  const id = e.sessionId ?? own[0]?.id ?? null;
  if (id === null) return null;
  const session = sessions.find((s) => s.id === id);
  return { id, isCorrecting: !e.isInGuidedReview && session !== undefined && !TURN_OVER.has(session.state) };
}

// FR-75: held by its review (`project` BR-20) or by a launched guided review (BR-55).
export const isRetained = (e: Pick<LandingEntry, "isHeld" | "isInGuidedReview">) => e.isHeld || e.isInGuidedReview;
// « Retenu : {raison} », the guided review first: « Relire » opens it.
export function heldTextOf(e: Pick<LandingEntry, "review" | "isReviewUnreadable" | "isInGuidedReview">, isCorrecting: boolean): string {
  const own = e.review?.reason ?? t(e.isReviewUnreadable ? "workbench.queue.heldUnreadable" : "workbench.queue.heldNoReason");
  const reason = e.isInGuidedReview ? t("workbench.queue.heldGuidedReview") : isCorrecting ? t("workbench.queue.heldCorrecting") : own;
  return t("workbench.queue.held", { reason });
}

// `project` BR-20: a held entry is never landed from here (its review validates it, sessions-live FR-216).
export const launchAvailability = (e: Pick<LandingEntry, "status" | "isOrphan" | "stall" | "isLaunched" | "isHeld" | "isInGuidedReview">, isLandingRunning = false): LaunchAvailability =>
  !isLandable(e) || isRetained(e) ? "hidden" : e.isLaunched ? "launched" : isLandingRunning ? "running" : "ready";

// `workbench` FR-25: the « Prêt » and interrupted entries not orphan whose landing session was not launched, oldest first.
export const waitingOf = <E extends Pick<LandingEntry, "status" | "isOrphan" | "stall" | "isLaunched" | "readyAt">>(entries: E[]): E[] =>
  entries.filter((e) => isLandable(e) && !e.isLaunched).sort((a, b) => Date.parse(a.readyAt) - Date.parse(b.readyAt));

// `workbench` FR-35: what « Tout merger » or « Merger la sélection » lands: the checked entries still waiting once two are,
// else every waiting one, in the queue's order; a single one is landed on its own (FR-11); a held one never (`project` BR-20).
export function trainOf<E extends Pick<LandingEntry, "worktree" | "isHeld" | "isInGuidedReview">>(waiting: E[], checked: ReadonlySet<string>): string[] {
  const free = waiting.filter((e) => !isRetained(e));
  const picked = free.filter((e) => checked.has(e.worktree)).map((e) => e.worktree);
  return picked.length >= 2 ? picked : free.map((e) => e.worktree);
}

// `workbench` FR-25: the indicator's count, the worktrees landing now and the entries waiting.
export const queueCount = (running: RunningLanding, waiting: readonly unknown[]) => (running?.worktrees.length ?? 0) + waiting.length;

// `workbench` FR-10: every failure in the page's own words, by the problem's code.
const REFUSALS: Record<string, MessageKey> = {
  not_found: "workbench.error.notFound",
  validation_failed: "workbench.error.invalid",
  landing_not_ready: "workbench.error.notReady",
  landing_orphan: "workbench.error.orphan",
  landing_on_base: "workbench.error.onBase",
  worktree_not_recorded: "workbench.error.notRecorded",
  no_dev_agent: "workbench.error.noAgent",
  landing_remove_failed: "workbench.error.removeFailed",
  worktree_folder_missing: "workbench.error.folderMissing",
  worktree_open_failed: "workbench.error.openFailed",
  landing_launched: "workbench.error.launched",
  landing_held: "workbench.error.held",
  landing_guided_review: "workbench.error.guidedReview",
  cli_launch_off: "workbench.error.cliOff",
  claude_not_found: "workbench.error.claudeNotFound",
  launch_failed: "workbench.error.launchFailed",
  launch_timeout: "workbench.error.launchTimeout",
  landing_running: "workbench.error.landingRunning",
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
  // `dev-agent` BR-14: the dev agent a bug's fix of another project starts.
  dev_agent_unnamed: "workbench.error.agentUnnamed",
  qa_running: "workbench.error.qaRunning",
  agent_busy: "workbench.error.agentBusy",
  tickets_unreadable: "workbench.error.ticketsUnreadable",
  tickets_write_failed: "workbench.error.ticketsWriteFailed",
  suggest_failed: "workbench.error.suggestFailed",
  suggest_timeout: "workbench.error.suggestTimeout",
  // `ticket` BR-10: a deepening refused by the earlier research's reply (`session` BR-54).
  not_resumable: "workbench.error.researchBusy",
  held_elsewhere: "workbench.error.researchHeld",
  reply_in_progress: "workbench.error.researchReplying",
  run_changed: "workbench.error.researchRunChanged",
  stop_not_landed: "workbench.error.researchNotStopped",
  no_job_id: "workbench.error.researchNoJob",
  git_failed: "workbench.error.gitFailed",
  // `session` BR-68: a start held by the quota.
  quota_near: "workbench.error.quotaNear",
  // `ticket` BR-29, BR-30: a move or an attach refused.
  move_needs_choice: "workbench.error.moveNeedsChoice",
  ready_follows_queue: "workbench.error.readyFollowsQueue",
  step_follows_session: "workbench.error.stepFollowsSession",
  status_retired: "workbench.error.statusRetired",
  move_refused: "workbench.error.moveRefused",
  not_stoppable: "workbench.error.notStoppable",
  not_a_candidate: "workbench.error.notACandidate",
};

export const errorText = (code: string | null) => t(REFUSALS[code ?? ""] ?? "workbench.error.unknown");
// `ticket` BR-29: a move's « not_resumable » is its session's, never a research's (BR-10).
export const moveErrorText = (code: string | null) => (code === "not_resumable" ? t("workbench.error.sessionNotResumable") : errorText(code));
