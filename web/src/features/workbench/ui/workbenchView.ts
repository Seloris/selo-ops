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
// A « Échec » one but where its work goes through « File de test », whose « Relancer le merge » lands it (FR-78).
const isLandable = (e: Pick<LandingEntry, "status" | "isOrphan" | "stall"> & TestPlace) => ["ready", "interrupted"].includes(statusOf(e)) || (statusOf(e) === "failed" && e.test?.isTested !== true);

export const statusLabel = (status: EntryStatus) => t(`workbench.status.${status}` as MessageKey);

// Each status in its own token (web CLAUDE.md, Design), in its tag and its dot.
export const statusColor = (status: EntryStatus) => `var(--land-${status.replace("_", "-")})`;

// `workbench` FR-11: « Lancer le merge » for a « Prêt », « Échec » or interrupted entry not orphan, whatever the mode and the dev agent; disabled
// once a landing session was launched for its commit, while another landing session of the project runs (`session` BR-49),
// or while a branch is under test in the checkout (FR-83).
export type LaunchAvailability = "hidden" | "launched" | "running" | "testing" | "ready";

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

export type ReviewSession = ReturnType<typeof reviewSessionOf>;

// `project` BR-56: an entry waiting for its test, or under it.
type TestPlace = Partial<Pick<LandingEntry, "test">>;
export const isInTestQueue = ({ test }: TestPlace) => test != null && (test.isAwaiting || test.underTest !== null);

// `project` BR-20: a held entry is never landed from here (its review validates it, sessions-live FR-216).
export const launchAvailability = (e: Pick<LandingEntry, "status" | "isOrphan" | "stall" | "isLaunched" | "isHeld" | "isInGuidedReview"> & TestPlace, isLandingRunning = false, isTesting = false): LaunchAvailability =>
  !isLandable(e) || isRetained(e) || isInTestQueue(e) ? "hidden" : e.isLaunched ? "launched" : isLandingRunning ? "running" : isTesting ? "testing" : "ready";

// `workbench` FR-25: the « Prêt », « Échec » and interrupted entries neither orphan nor in « File de test » whose landing session was
// not launched, oldest first.
export const waitingOf = <E extends Pick<LandingEntry, "status" | "isOrphan" | "stall" | "isLaunched" | "readyAt"> & TestPlace>(entries: E[]): E[] =>
  entries.filter((e) => isLandable(e) && !e.isLaunched && !isInTestQueue(e)).sort((a, b) => Date.parse(a.readyAt) - Date.parse(b.readyAt));

// `workbench` FR-35: what « Tout merger » or « Merger la sélection » lands: the checked entries still waiting once two are,
// else every waiting one, in the queue's order; a single one is landed on its own (FR-11); a held one never (`project` BR-20),
// nor a « Échec » one, which lands alone.
type Trainable = Pick<LandingEntry, "isHeld" | "isInGuidedReview"> & Partial<Pick<LandingEntry, "status">>;
export const isTrainable = (e: Trainable) => !isRetained(e) && e.status !== "failed";
export function trainOf<E extends Trainable & Pick<LandingEntry, "worktree">>(waiting: E[], checked: ReadonlySet<string>): string[] {
  const free = waiting.filter(isTrainable);
  const picked = free.filter((e) => checked.has(e.worktree)).map((e) => e.worktree);
  return picked.length >= 2 ? picked : free.map((e) => e.worktree);
}

// `workbench` FR-25: « File de merge »'s count, the worktrees landing now and the entries waiting.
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
  // `session` BR-113, the branch in the detail; `ticket` BR-31: a choice that is fixed, or that the work has not.
  checkout_under_test: "workbench.error.checkoutUnderTest",
  branch_under_test: "workbench.error.branchUnderTest",
  merge_started: "workbench.error.mergeStarted",
  no_test_choice: "workbench.error.noTestChoice",
  // `project` BR-56 to BR-62: « File de test ».
  landing_awaiting_test: "workbench.error.awaitingTest",
  test_queue_unreadable: "workbench.error.testQueueUnreadable",
  test_queue_off: "workbench.error.testQueueOff",
  test_not_ready: "workbench.error.testNotReady",
  test_failed: "workbench.error.testFailed",
  // `project` BR-78.
  instance_waited: "workbench.error.instanceWaited",
  instance_lent: "workbench.error.instanceLent",
  test_action_running: "workbench.error.testActionRunning",
  merge_pending: "workbench.error.mergePending",
  checkout_session_working: "workbench.error.checkoutSessionWorking",
  session_working: "workbench.error.sessionWorking",
  checkout_other_branch: "workbench.error.checkoutOtherBranch",
  checkout_dirty: "workbench.error.checkoutDirty",
  branch_not_waiting: "workbench.error.branchNotWaiting",
  branch_not_under_test: "workbench.error.branchNotUnderTest",
  worktree_not_freed: "workbench.error.worktreeNotFreed",
  worktree_not_restored: "workbench.error.worktreeNotRestored",
  // `session` BR-55.
  attachment_unknown: "workbench.error.attachmentUnknown",
  landing_ended: "workbench.error.landingEnded",
  landing_failed: "workbench.error.landingFailed",
  plugin_missing: "workbench.error.pluginMissing",
  plugin_too_old: "workbench.error.pluginTooOld",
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
  // `project` BR-65.
  folder_not_trusted: "workbench.error.folderNotTrusted",
  // `ticket` BR-29, BR-30: a move or an attach refused.
  move_needs_choice: "workbench.error.moveNeedsChoice",
  ready_follows_queue: "workbench.error.readyFollowsQueue",
  step_follows_session: "workbench.error.stepFollowsSession",
  status_retired: "workbench.error.statusRetired",
  move_refused: "workbench.error.moveRefused",
  not_stoppable: "workbench.error.notStoppable",
  not_a_candidate: "workbench.error.notACandidate",
};

// `detail`: the problem's, which names the branch under test, or the session at work.
export const errorText = (code: string | null, detail = "") => t(REFUSALS[code ?? ""] ?? "workbench.error.unknown", { branch: detail || t("workbench.error.aBranch"), session: detail || t("workbench.error.aSession") });
// `project` BR-56: a merge or a test refused by another branch's test, which the detail names.
export const queueErrorText = (code: string | null, detail = "") => (code === "branch_under_test" ? t("workbench.error.otherUnderTest", { branch: detail || t("workbench.error.aBranch") }) : errorText(code, detail));
// `ticket` BR-29: a move's « not_resumable » is its session's, never a research's (BR-10).
export const moveErrorText = (code: string | null) => (code === "not_resumable" ? t("workbench.error.sessionNotResumable") : errorText(code));
