import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { HOME_DIR, homePrefix, isPlanningInProject, seloPath } from "../projects/projects.home.js";
import { baseBranchOf, MANIFEST_FILE } from "../projects/projects.manifest.js";
import { z } from "zod";
import { AppError, ConflictError, NotFoundError, ValidationError } from "../../shared/errors.js";
import type { Clock } from "../../shared/clock.js";
import type { SharedReads } from "../../shared/reads.js";
import type { AttachmentService } from "../attachments/attachments.service.js";
import { LaunchError, type SessionLauncher } from "../launches/launches.launcher.js";
import type { AppSettingsRepository } from "../settings/settings.repository.js";
import { ARCHIVED_DAYS_KEY, archivedDaysOf } from "../settings/settings.models.js";
import { BACKGROUND_KIND, jobIdOf, linkOf, toDesktopLink, toRemoteControlLink, type SeenLink, type SessionLinkReader } from "./sessions.links.js";
import { nextTurn, type ExportRun, type ExportUsage, type OpsExportReader, type PendingFile, type ProjectFile, type SessionFile } from "./sessions.export.js";
import type { WorkedTime } from "./sessions.transcript.js";
import { bugMonitorIdOf, bugMonitorIdsOf, NO_RUN_YET } from "./sessions.bugmonitor.js";
import { devAgentIdsOf } from "./sessions.devagents.js";
import { isSeloOpsPrompt } from "./sessions.bugmonitor.js";
import type { InstanceWaits } from "./sessions.instance.js";
import type { QuotaWaits } from "./sessions.quotawait.js";
import { isSheetPrompt } from "../question-sheets/question-sheets.prompt.js";
import { isHandoverPrompt } from "../launches/launches.prompt.js";
import { EVENTS_TITLE, RELAYED_STATES, RELAYS_KEY, relaysSchema, storeOf } from "./sessions.orchestrators.js";
import type { ConversationReader, ExchangeMarks } from "./sessions.conversation.js";
import type { FileStat, GitDiffReader } from "./sessions.git.js";
import type { InstalledPluginReader } from "./sessions.plugins.js";
import { autoCompactWindowsOf } from "./sessions.compact.js";
import type { SettingsFile } from "../settings/settings.file.js";
import { isPidAlive, resumeFolderOf, type GitPlace, type OutsideSession, type OutsideSessionReader, type PermissionWait } from "./sessions.outside.js";
import type { SlotReader, SlotRun } from "../projects/projects.slots.js";
import { createPendingWorks, REGISTERED_WORKS_KEY, registeredWorksSchema, withEntries, withMerged, type RegisteredWorks } from "./sessions.works.js";
import { landedCommitsOf, landingWorksOf } from "./sessions.landings.js";
import { BRANCH, type LandedReader } from "../projects/projects.landed.js";
import { entryKeyOf, isEntryHeld, landedSessionOf, landingVersionOf, pathKey, readLandingBase, sameCommit, type LandingBase, type LandingEntryFile, type LandingReader } from "../projects/projects.landings.js";
import type { OnBaseReader } from "../projects/projects.onbase.js";
import type { TestQueueService } from "../projects/projects.testqueue.js";
import { editsNoCode, runKeyOf, type ReviewStore } from "./sessions.review.js";
import { TURN_STOP } from "./sessions.repository.js";
import type { SessionArchiveRepository, SessionConsultationRepository, SessionFileReadingRepository, FileReadingState, SessionLandingRepository, LaunchedReviewState, SessionLaunchedReviewRepository, SessionLaunchRepository, SessionLinkRepository, SessionNameRepository, SessionNextLaunchRepository, SessionNoteRepository, SessionOrchestratorRepository, SessionParentRepository, SessionStopRepository } from "./sessions.repository.js";
import { landingTitleOf, titleOf } from "./sessions.title.js";
import type { TicketLinkReader } from "../tickets/tickets.service.js";
import { isFramingSkill } from "../tickets/tickets.steps.js";
import { StopError, type SessionStopper } from "./sessions.stopper.js";
import type { SessionArchive, SessionLanding, SessionLaunch, SessionLink, SessionNextLaunch, SessionStop } from "./sessions.table.js";
import type { WaitAnswer, WaitFiles } from "./sessions.waits.js";
import { attentionKeysOf, attentionOf, stateOfWait, type AttentionReads, type AttentionStore } from "./sessions.attention.js";
import { createGuidedReviewReader, isGuidedPrompt } from "./sessions.guided.js";
import { isCorrected, isGuidedPlugin, isSameWork } from "./sessions.launched.js";
import { createReviewablePaths } from "./sessions.reviewfiles.js";
import { ANSWER_MAX, closeBlockerSchema, isLive, isReviewPending, SESSION_DETAIL_ONLY, type CloseBlocker, type ReplyBlock, type Conversation, type ConversationMessage, type ConversationQuery, type FileDiff, type FileSummary, type GuidedLaunchBlock, type LandingWork, type Project, type ReplyBody, type Session, type SessionRow, type SessionsList, type SessionsResponse, type SessionTrails, type SessionWait, type Usage, type WaitAnswerBody } from "./sessions.schema.js";

// The plugin cuts a run's request at this length.
const REQUEST_LIMIT = 200;

// Wrapper tags the harness puts around a prompt: a pasted block is the request itself, any other
// leading block (a view context, a reminder) is not part of it (`session` BR-10).
const UNWRAP = new Set(["pasted_content"]);

export function cleanRequest(raw: string): { text: string; isCut: boolean } {
  const isCut = raw.length >= REQUEST_LIMIT;
  let text = raw.trimStart();
  for (;;) {
    const open = /^<([a-zA-Z][\w-]*)(?:\s[^>]*)?>/.exec(text);
    const name = open?.[1];
    if (!open || name === undefined) break;
    const rest = text.slice(open[0].length);
    if (UNWRAP.has(name)) {
      text = rest.replace(new RegExp(`</${name}>`), "").trimStart();
      continue;
    }
    const close = rest.indexOf(`</${name}>`);
    // A context block the export cut before its end leaves nothing of the request.
    text = close < 0 ? "" : rest.slice(close + name.length + 3).trimStart();
  }
  return { text: text.trimEnd(), isCut };
}

const norm = (path: string) => path.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
const lastSegment = (path: string) => path.replace(/\\/g, "/").replace(/\/+$/, "").split("/").pop() ?? path;
// A repository is named by its git common dir (`{main checkout}/.git`).
const mainRootOf = (repo: string) => repo.replace(/\/\.git\/?$/i, "");

// `project` BR-15: the base branch the base checkout's manifest names; null when it cannot be read.
const manifestBranchOf = (root: string) => {
  try {
    return baseBranchOf(readFileSync(seloPath(root, MANIFEST_FILE), "utf8"));
  } catch {
    return null;
  }
};

// A session file may lack its repository (its first hook was not a SessionStart, or git timed out): its
// folder's project file names it then, so a worktree never shows as a project of its own (`session` BR-05).
export const projectIdOf = (file: SessionFile, projectFiles: ProjectFile[]) =>
  file.repo ?? projectFiles.find((p) => norm(p.root) === norm(file.root))?.repo ?? file.root;

// `outsideGit`: the repository read from the folder of the sessions outside selo, by project id; a project only they show
// takes its branch from there and has no count of uncommitted files.
function projectsOf(ids: string[], projectFiles: ProjectFile[], outsideGit: Map<string, GitPlace | null>): Project[] {
  return [...new Set(ids)].map((id) => {
    const files = projectFiles.filter((p) => (p.repo ?? p.root) === id);
    const main = files.find((p) => norm(p.root) === norm(mainRootOf(id))) ?? files[0];
    const name = main?.manifest?.name ?? lastSegment(mainRootOf(id));
    if (main === undefined && outsideGit.has(id)) return { id, name, branch: outsideGit.get(id)?.mainBranch ?? null, changedCount: null };
    return { id, name, branch: main?.branch ?? null, changedCount: main?.changedCount ?? 0 };
  });
}

// sessions-live FR-97: a worktree's root is the folder's prefix up to `.claude/worktrees/{name}`; the session may work in a subfolder.
export const WORKTREE_ROOT = /^.*?\/\.claude\/worktrees\/[^/]+/i;

// `ticket` BR-18: the worktree a session's folder lies in, as a `pathKey`, null elsewhere.
export const worktreeKeyOf = (folder: string): string | null => {
  const root = WORKTREE_ROOT.exec(folder.replace(/\\/g, "/"))?.[0];
  return root === undefined ? null : pathKey(root);
};

// `project` BR-55: the worktrees (`pathKey`) whose session has a launched guided review, from the click until it ends, a
// failed one (« Réessayer », « Fermer ») included; a session gone from the export holds nothing.
// `session` BR-111: a merged work's hold ends once its corrections are sent; the worktree made for them is held until the
// new session is in it, or ended, so that « Nettoyer » never takes it before.
export function guidedHoldsOf(launched: Iterable<Pick<LaunchedReviewState, "sessionId" | "state" | "commitRead" | "worktree" | "followUpId">>, files: readonly Pick<SessionFile, "sessionId" | "root" | "status">[]): Set<string> {
  const fileOf = new Map(files.map((f) => [f.sessionId, f]));
  return new Set(
    [...launched].flatMap((r) => {
      const isCarriedOn = isReviewCarriedOn(r);
      const file = fileOf.get(r.sessionId);
      const own = isCarriedOn || file === undefined ? null : worktreeKeyOf(file.root);
      const made = r.worktree === null ? null : worktreeKeyOf(r.worktree);
      const followUp = r.followUpId === null ? undefined : fileOf.get(r.followUpId);
      const isEntered = isCarriedOn && (r.followUpId === null || (followUp !== undefined && (followUp.status === "ended" || worktreeKeyOf(followUp.root) === made)));
      return [own, isEntered ? null : made].filter((key) => key !== null);
    }),
  );
}
// `session` BR-111: a merged work's review, gone on in the session that took its corrections: the reviewed one is as before.
const isReviewCarriedOn = (r: Pick<LaunchedReviewState, "state" | "commitRead">) => r.state === "sent" && r.commitRead !== null;

// The lowest slot a live run of the session's worktree holds; `runsOf` reads a repository's slots.
function slotOf(folder: string, projectId: string, runsOf: (repo: string) => SlotRun[]): number | null {
  const root = WORKTREE_ROOT.exec(folder.replace(/\\/g, "/"))?.[0];
  if (root === undefined) return null;
  const slots = runsOf(projectId).filter((r) => r.isRunning && norm(r.root) === norm(root)).map((r) => r.slot);
  return slots.length === 0 ? null : Math.min(...slots);
}

// sessions-live FR-159: a worktree's folder still on disk and still in git's record of the repository's worktrees.
function worktreeStateOf(folder: string, recorded: Set<string>): Session["worktreeState"] {
  const root = WORKTREE_ROOT.exec(folder.replace(/\\/g, "/"))?.[0];
  if (root === undefined) return null;
  return existsSync(root) && recorded.has(pathKey(root)) ? "present" : "removed";
}

// `session` BR-47, sessions-live FR-105: filled by the list, from the landing links and entries.
type FollowFields = "researchFollows" | "researchFollowedBy" | "isIterating";

// `session` BR-22: a fastlane in its iterate mode runs its loop until its end's first mark past `code` (`tests` first).
const LOOP_SUBSTEPS: ReadonlySet<string | null> = new Set([null, "code"]);
const isIterating = (s: Pick<Session, "mode" | "substep" | "trail">) => s.mode === "iterate" && LOOP_SUBSTEPS.has(s.substep) && s.trail.every((e) => LOOP_SUBSTEPS.has(e.substep));

// `session` BR-64: what the list sends of a session, its detail's fields left out.
export const rowOf = (session: Session): SessionRow => Object.fromEntries(Object.entries(session).filter(([key]) => !(key in SESSION_DETAIL_ONLY))) as SessionRow;
type LandingFields = "isLanding" | "landingOf" | "landedBy" | "landingEntry" | "landingVersion" | "landingWorks" | "landingRelease";

// The export keeps a session's latest 100 runs, subagents included.
const EXPORT_MAX_RUNS = 100;

// A recorded sha as git prints it; anything else never reaches git.
const SHA = /^[0-9a-f]{4,40}$/i;
const GIT_PARALLEL = 4;
// The commits one log of `commitPaths` reads.
const PATHS_BATCH = 50;

// `session` BR-82: where git reads the files of a session's commits: a worktree's in its base checkout, which holds them
// before and after the worktree is removed, for the session's subfolder of it; any other session's in its folder; null once
// that place is gone.
interface CommitsPlace {
  cwd: string;
  within: string;
}
function commitsPlaceOf({ root, repo }: SessionFile): CommitsPlace | null {
  const folder = root.replace(/\\/g, "/");
  const worktree = WORKTREE_ROOT.exec(folder)?.[0];
  if (worktree === undefined) return existsSync(root) ? { cwd: root, within: "" } : null;
  const base = mainRootOf(repo ?? worktree.replace(/\.claude\/worktrees\/[^/]+$/i, ".git"));
  return existsSync(join(base, ".git")) ? { cwd: base, within: folder.slice(worktree.length).replace(/^\/+|\/+$/g, "") } : null;
}

// The commits the export recorded for the session's runs, oldest run first, each sha once: only a hex sha reaches git.
// `since`: when its run started, the commit made after it.
// shortcut: a detached project's companion commits (`project` BR-21) are left out, git reading the session's folder,
// which lacks them; their selo files show from `touchedFiles`, without their diff.
function recordedCommits(session: SessionFile): Map<string, { subject: string; since: string }> {
  const commits = new Map<string, { subject: string; since: string }>();
  // Filtered before the sort: every refresh asks for every session's.
  const runs = [...session.runs, ...(session.current ? [session.current] : [])].filter((r) => r.commits?.length).sort((a, b) => Date.parse(a.since) - Date.parse(b.since));
  for (const run of runs) for (const c of run.commits ?? []) if (SHA.test(c.sha) && c.companion !== true && !commits.has(c.sha)) commits.set(c.sha, { subject: c.subject, since: run.since });
  return commits;
}

// `session` BR-110: what a launched guided review reads a work from.
export interface ReviewWork {
  // The session's folder, and its project's base checkout.
  folder: string;
  baseRoot: string;
  // The base branch, a full ref or HEAD, read in the base checkout.
  baseRef: string;
  isInWorktree: boolean;
  // The commits the export recorded, oldest first.
  commits: { sha: string; subject: string; since: string }[];
  // Its landing's commit on the base branch, when Selo Ops landed it.
  landedSha: string | null;
  // The session's files (BR-82), from its folder.
  files: string[];
  recap: string | null;
}

const STATUS = { A: "added", M: "modified", D: "deleted" } as const;

// One file over its parts, oldest first: deleted when the last part removes it, added when the first creates it.
function summarize(file: string, parts: FileStat[][], uncommitted: FileStat[]): FileSummary["files"][number] {
  const stats = parts.flatMap((part) => part.filter((s) => s.file === file));
  const first = stats[0];
  const last = stats[stats.length - 1];
  const sum = (key: "added" | "removed") => stats.reduce<number | null>((total, s) => (total === null || s[key] === null ? null : total + s[key]), 0);
  return {
    file,
    status: !first || !last ? null : last.status === "D" ? STATUS.D : STATUS[first.status === "A" ? "A" : "M"],
    added: sum("added"),
    removed: sum("removed"),
    isUncommitted: uncommitted.some((s) => s.file === file),
  };
}

const BLOCKERS = new Set<string>(closeBlockerSchema.options);

// The `Usage` part of a run's usage: a subagent's tools, skills and prompts stay off the 5 s poll.
const usageOf = (usage: ExportUsage | null | undefined): Usage | null =>
  usage ? { calls: usage.calls, tokens: usage.tokens, byModel: usage.byModel } : null;

const topModelOf = (run: ExportRun) => run.usage?.byModel[0]?.model ?? null;

// `session` BR-20: the export's model is null before its first Stop; the latest main run that has usage then tells it,
// never a subagent's, which may run on another model.
export function modelOf(file: SessionFile): string | null {
  if (file.model) return file.model;
  const latest = file.runs
    .filter((r) => !r.agentId && topModelOf(r) !== null)
    .sort((a, b) => Date.parse(b.since) - Date.parse(a.since))[0];
  return latest ? topModelOf(latest) : null;
}
// The main runs, oldest first, the current one from the export's freshest copy, listed even when `runs` does not hold it yet.
const mainRunsOf = (file: SessionFile, current: ExportRun) =>
  [...file.runs.filter((r) => !r.agentId && r.id !== current.id), ...(current.agentId ? [] : [current])].sort((a, b) => Date.parse(a.since) - Date.parse(b.since));

// The replies of « Dev pas à pas », gone, which the export of its sessions still holds.
const OLD_STEP_REPLY_TITLE = "Step-by-step:";

// `session` BR-10: Selo Ops' events prompt, an orchestrator's (BR-42) or the bug monitor's (`bug-monitor` BR-04), or a
// question sheet's request or answers (`question-sheet` BR-02, BR-08), or a handover's request (BR-80), or the person's word on a guided review (BR-97, BR-111), is never the
// session's request: the latest main run whose request is not one gives it, the current run when every run the export keeps is one.
const isEventsRun = (r: ExportRun) => {
  const text = cleanRequest(r.request ?? "").text;
  return isSeloOpsPrompt(text) || isSheetPrompt(text) || isHandoverPrompt(text) || isGuidedPrompt(text) || text.startsWith(OLD_STEP_REPLY_TITLE);
};

// `session` BR-96, BR-97: the newest main run's guided review (a reply's run carries none until the session marks again).
const guidedMarkOf = (file: SessionFile, current: ExportRun) => mainRunsOf(file, current).filter((r) => r.guidedReview != null).at(-1)?.guidedReview ?? null;

// `session` BR-75: the first main run the export keeps whose request is not one of Selo Ops' own prompts, else its first.
const firstRequestRunOf = (file: SessionFile, current: ExportRun) => {
  const mains = mainRunsOf(file, current);
  return mains.find((r) => !isEventsRun(r)) ?? mains[0] ?? current;
};

const toSubagent = (r: ExportRun) => ({
  // An older export without `agentType`: a request a selo skill overwrote is no type.
  type: r.agentType ?? (r.skill ? "" : r.request) ?? "",
  task: r.task ?? null,
  state: r.phase,
  since: r.since,
  updatedAt: r.updatedAt,
  model: topModelOf(r),
  usage: usageOf(r.usage),
});

// `session` BR-26: a stop covers the run it was made on, as an archive.
const isStoppedOn = (stop: SessionStop | undefined, runId: string) => stop !== undefined && stop.runId === runId;
// `session` BR-26: a stop its landing made leaves the session in the state it had, never « Arrêtée ».
const LANDING_STOP = "landing";
// `session` BR-102: a stop that only cut the turn leaves the session « Tour terminé », waiting for the person's message.
type StopReason = typeof LANDING_STOP | typeof TURN_STOP | null;
const isShownStoppedOn = (stop: SessionStop | undefined, runId: string) => isStoppedOn(stop, runId) && stop?.reason !== LANDING_STOP && stop?.reason !== TURN_STOP;
// `session` BR-26: a stop stored with no reason (a build from before migration 0040) on a session since landed, made after
// its landing started and once its run had ended, was its landing's.
const landedStopOf = (stop: SessionStop | undefined, landedAt: Date | undefined, phase: ExportRun["phase"]): SessionStop | undefined =>
  stop !== undefined && stop.reason === null && !stop.isBeforeReply && landedAt !== undefined && stop.stoppedAt >= landedAt && (phase === "job-done" || phase === "turn-ended")
    ? { ...stop, reason: LANDING_STOP }
    : stop;

// `session` BR-28: the states whose turn ended, or that Selo Ops or an interruption stopped.
const REPLY_STATES = new Set<Session["state"]>(["awaiting-commit", "turn-ended", "job-done", "stopped"]);
export const worktreeNameOf = (folder: string) => {
  const root = WORKTREE_ROOT.exec(folder.replace(/\\/g, "/"))?.[0];
  return root === undefined ? null : lastSegment(root);
};
// `session` BR-109: a session's work as its landing merged it (BR-63), null while its entry waits again.
const landedWorkOf = (s: Session, byId: ReadonlyMap<string, Session>): LandingWork | null => {
  if (s.landedBy === null || s.landingEntry !== null) return null;
  const name = worktreeNameOf(s.folder);
  return byId.get(s.landedBy)?.landingWorks.find((w) => w.step === "merged" && (w.sessionId === s.id || w.worktree === name)) ?? null;
};
const WORKING_STATES = new Set<Session["state"]>(["working", "starting", "start-blocked"]);
const WAITING_STATES = new Set<Session["state"]>(["awaiting-answer", "awaiting-permission"]);
// `session` BR-28: how long a reply holds its run while the export shows neither its prompt nor a new run.
const REPLY_LANDING_MS = 2 * 60_000;
// `session` BR-28: the run each session's last reply went to, kept in Selo Ops' data so that a restart neither loses nor
// freezes it: session id → its run, when the reply went (ms) and whether Claude Code started a copy.
const REPLIED_RUNS_KEY = "repliedRuns";
const repliedRunsSchema = z.record(z.string(), z.object({ runId: z.string(), at: z.number(), isCopy: z.boolean() }));
type RepliedRuns = z.infer<typeof repliedRunsSchema>;
// `session` BR-40: each session's run Selo Ops never archives on its own, the person having unarchived it or its stop
// having failed, kept across a restart: session id → run id; `isSeeded` once those from before this store are in.
// shortcut: never pruned, one entry per session at most; prune against the export if the list outgrows a tick.
const LEFT_LISTED_KEY = "leftListedRuns";
const leftListedSchema = z.object({ isSeeded: z.boolean(), runs: z.record(z.string(), z.string()) });
type LeftListed = z.infer<typeof leftListedSchema>;
const leaveListed = (runs: LeftListed["runs"]) => (left: LeftListed): LeftListed => ({ ...left, runs: { ...left.runs, ...runs } });
const STOP_FAILURES = new Set(["claude_not_found", "stop_timeout", "stop_failed"]);

// `session` BR-28: a live process holds the session outside the background (the desktop app, a terminal), or a reply
// already went to its current run.
interface ReplyHold {
  isHeld: boolean;
  isReplied: boolean;
}

// `session` BR-54: the first reason that holds, the CLI mode aside (the list adds it); `canResume` asked last, since it may
// test the folder.
function replyBlockOf(isArchived: boolean, state: Session["state"], hold: ReplyHold, canResume: () => boolean): ReplyBlock | null {
  if (isArchived) return "archived";
  if (WORKING_STATES.has(state)) return "working";
  if (WAITING_STATES.has(state)) return "waiting";
  if (hold.isHeld) return "held";
  if (hold.isReplied) return "replied";
  return REPLY_STATES.has(state) && canResume() ? null : "gone";
}

// `session` BR-30: « en attente » while its hook waits and its deadline, by the API's clock, is still ahead.
const isHeld = (wait: PendingFile, now: number) => wait.waiting && wait.waitUntil != null && Date.parse(wait.waitUntil) > now;

// `session` BR-30: a main run's wait the session went past (a prompt typed instead of the dialog's answer, a turn's end) is
// gone, though its hook's file still says it waits; a subagent's is left as it is, a background one may still wait.
const isPassed = (wait: PendingFile, file: SessionFile | undefined) => {
  const at = Date.parse(wait.at);
  const later = (iso: string | null | undefined) => iso != null && Date.parse(iso) > at;
  return !wait.agentId && file !== undefined && [...file.runs, ...(file.current ? [file.current] : [])].some((r) => !r.agentId
    && (later(r.since) || (r.usage?.prompts ?? []).some((p) => later(p.at)) || r.trail.some((t) => t.phase !== "working" && later(t.at))));
};

// `session` BR-30: every live process of the session started after the wait: the one whose hook waited is gone (killed, the
// PC shut down), its file left as it was, and the plugin writes the prompt that resumed it only at the turn's end.
// shortcut: with no live process the dead wait holds the session again, its answer accepted; upgrade if one is ever seen.
const isHookGone = (wait: PendingFile, processStartedAt: number | undefined) => processStartedAt !== undefined && processStartedAt > Date.parse(wait.at);

const toWait = (wait: PendingFile, now: number): SessionWait => ({
  stamp: wait.stamp,
  kind: wait.kind,
  agentId: wait.agentId ?? null,
  at: wait.at,
  isWaiting: isHeld(wait, now),
  waitUntil: wait.waitUntil ?? null,
  questions:
    wait.kind === "question"
      ? (wait.questions ?? []).map((q) => ({
          question: q.question,
          header: q.header ?? null,
          options: q.options.map((o) => ({ label: o.label, description: o.description ?? null })),
          multiSelect: q.multiSelect ?? false,
        }))
      : null,
  toolName: wait.toolName ?? null,
  summary: wait.summary ?? null,
  description: wait.description ?? null,
});

// `session` BR-33: the answer fits the wait it goes to, else a 400 naming the question at fault.
function answerOf(wait: PendingFile, body: WaitAnswerBody): WaitAnswer {
  if ("release" in body) return { stamp: wait.stamp, release: true };
  if ("behavior" in body) {
    if (wait.kind !== "permission") throw new ValidationError({ body: ["A question's wait takes answers, not a behavior"] });
    return body.behavior === "deny" && body.message ? { stamp: wait.stamp, behavior: "deny", message: body.message } : { stamp: wait.stamp, behavior: body.behavior };
  }
  if (wait.kind !== "question") throw new ValidationError({ body: ["A permission's wait takes a behavior, not answers"] });
  const questions = wait.questions ?? [];
  const errors: Record<string, string[]> = {};
  for (const text of Object.keys(body.answers)) if (!questions.some((q) => q.question === text)) errors[`body.answers.${text}`] = ["No question of the wait"];
  for (const q of questions) {
    const answer = body.answers[q.question];
    const field = `body.answers.${q.question}`;
    if (answer === undefined) errors[field] = ["Every question takes an answer"];
    else if (Array.isArray(answer) && !q.multiSelect) errors[field] = ["A single-select question takes one answer"];
    else if (Array.isArray(answer) && answer.some((label) => !q.options.some((o) => o.label === label))) errors[field] = ["Each label is one of the question's options"];
  }
  if (Object.keys(errors).length > 0) throw new ValidationError(errors);
  return { stamp: wait.stamp, answers: body.answers };
}

// `session` BR-95: what Selo Ops answers an orchestrator's relayed wait once its children were answered elsewhere, each
// child's latest answer when Selo Ops sent it; the free text of every question, at most ANSWER_MAX characters as the person's.
function relayAnswerOf(wait: PendingFile, childAnswers: [string, [string, string | string[]][]][]): WaitAnswer {
  const known = childAnswers.flatMap(([childId, answers]) => answers.map(([question, answer]) => `child ${childId}: « ${question} » → « ${Array.isArray(answer) ? answer.join(", ") : answer} »`));
  const text = [
    "Selo Ops: no answer needed here. The question you relayed was answered in the child itself (by the person, in Selo Ops or in Claude Code), so Selo Ops lifted this wait: never ask it again, and go on.",
    known.length === 0 ? "Selo Ops does not know the child's answer: read the child's state if you need it." : `The child's answer: ${known.join("; ")}.`,
    "If your question was about something else, ask it again.",
  ].join(" ");
  const answer = text.length > ANSWER_MAX ? `${text.slice(0, ANSWER_MAX - 1)}…` : text;
  return { stamp: wait.stamp, answers: Object.fromEntries((wait.questions ?? []).map((q) => [q.question, answer])) };
}

// A session of the export, else a running one outside selo: its current run, and what its status file gave it.
interface FoundSession {
  runId: string;
  isClosed: boolean;
  link: Pick<SessionLink, "origin" | "jobId"> | null;
  // `session` BR-36: a launch the export has not seen yet.
  isLaunch?: boolean;
}

// Why a session cannot be stopped (`session` BR-26), null when it can.
const stopRefusalOf = (session: FoundSession, stop: SessionStop | undefined) =>
  session.isClosed ? "session_closed" : session.link?.origin !== "cli" ? "not_cli_session" : isStoppedOn(stop, session.runId) ? "already_stopped" : session.link.jobId === null ? "no_job_id" : null;

// `session` BR-61: what the person marked read (« J'ai lu »), oldest first, one store per kind of key (sessions.attention.ts):
// the waits by stamp, the research proposals by `{question id}:{index}`, the runs (a question in the text alone, a commit,
// a permission with no wait) by `[{kind}:]{session id}:{run id}`; the keys kept their names from before the one rule.
const READ_KEYS: Record<AttentionStore, string> = { stamps: "readWaits", proposals: "readProposals", runs: "readQuestionRuns" };
const READ_WAITS_MAX = 500;
const readWaitsSchema = z.array(z.string());

// `session` BR-23: how long an open run reads « En cours » with no live process and no write to its export file.
export const DEAD_RUN_MS = 10 * 60_000;
// `session` BR-03: how long an ended CLI session whose close was refused stays open after its last activity.
const REFUSED_CLOSE_OPEN_MS = 7 * 24 * 60 * 60_000;

// What the export, a status file or a launch gives of a session; the list adds the rest.
type ListedSession = Omit<Session, "note" | "name" | "title" | "parentId" | "isOrchestrator" | "isBugMonitor" | "isDevAgent" | "isResearch" | "isRecette" | "pendingProposals" | "researchQuestion" | "attention" | "slot" | "worktreeState" | "autoCompactWindow" | "review" | "guidedReview" | "guidedLaunch" | "launchedReview" | "quotaWait" | "instanceWait" | "hasEnded" | LandingFields | FollowFields>;

// `session` BR-103: `since` counts only while the session's turn runs, whatever its transcript lacks (a process killed).
const workedFields = (worked: WorkedTime | null | undefined, isTurnRunning: boolean): Pick<Session, "workedMs" | "workingSince"> => ({
  workedMs: worked?.ms ?? null,
  workingSince: isTurnRunning && worked?.since != null ? new Date(worked.since).toISOString() : null,
});

// sessions-live FR-237: whether the time elapsed since the session's creation stands still, by the state the list shows.
const isSettled = (s: Pick<Session, "state" | "isClosed" | "isArchived" | "pendingWork">) => s.state === "job-done" || s.state === "stopped" || !isLive(s);

// `session` BR-02: the subagents that can hold the session « En cours » past its run's end.
const holdingSubagentsOf = (file: SessionFile, current: ExportRun) => {
  const since = Date.parse(current.since);
  const runningTaskIds = new Set((file.backgroundTasks ?? []).filter((t) => t.type === "subagent" && t.status === "running").map((t) => t.id));
  return file.runs.filter((r) => r.agentId && (Date.parse(r.since) >= since || runningTaskIds.has(r.agentId)));
};
// When the run's work ended, that of the subagents holding it included.
const workEndOf = (file: SessionFile, current: ExportRun) => Math.max(...[current, ...holdingSubagentsOf(file, current)].map((r) => Date.parse(r.updatedAt)));

function toSession(
  file: SessionFile,
  current: ExportRun,
  archive: SessionArchive | undefined,
  stop: SessionStop | undefined,
  link: SeenLink | undefined,
  projectFiles: ProjectFile[],
  transcriptStart: number | undefined,
  contextTokens: number | undefined,
  worked: WorkedTime | undefined,
  permissionWait: PermissionWait | undefined,
  isAnswerWait: boolean,
  idleSince: number | undefined,
  imageRequestRunIds: Set<string>,
  hold: ReplyHold,
  // `session` BR-30: the session's waits, oldest first, and the API's time.
  pending: PendingFile[],
  now: number,
  // A live background process runs the session (`session` BR-34).
  isInBackground: boolean,
  // sessions-live FR-89: the « Action suivante » launched from the session, every run's.
  nextLaunches: SessionNextLaunch[],
  // `session` BR-28, `bug-monitor` BR-04, `dev-agent` BR-04: the bug monitor and the dev agents are resumed open or closed.
  isClosedResumable: boolean,
  // `session` BR-44: when the last of the children that hold the session ended its work, null without one.
  childrenEnd: number | null,
  // `session` BR-48: every child its events turn asked the person about has had its answer.
  isRelayAnswered = false,
  // `session` BR-28: the folder of a closed session exists, asked only when nothing else refuses the reply.
  isFolderPresent: () => boolean = () => false,
  // `session` BR-117: its work waits for its merge.
  isWorkPending = false,
): ListedSession {
  // An archive covers the run it was made on: a new run brings the session back (`session` BR-09).
  const isArchived = archive !== undefined && archive.runId === current.id;
  const ownProject = projectFiles.find((p) => norm(p.root) === norm(file.root));
  const mainRuns = mainRunsOf(file, current);
  const requestRun = isEventsRun(current) ? (mainRuns.filter((r) => !isEventsRun(r)).pop() ?? current) : current;
  const { text, isCut } = cleanRequest(requestRun.request ?? "");
  const since = Date.parse(current.since);
  const subagents = file.runs.filter((r) => r.agentId && Date.parse(r.since) >= since);
  // The process ended: its hook, its dialog and its stop are gone, whatever `isClosed` says.
  const isEnded = file.status === "ended";
  // `session` BR-03: an end whose close the export refused (blockers left) is a process gone mid-work, still open, for a
  // CLI session whose job Selo Ops recorded, active within the last 7 days only.
  // `session` BR-102: a turn the person cut leaves its session open the same way, whatever its close says.
  const isTurnCut = isStoppedOn(stop, current.id) && stop?.reason === TURN_STOP;
  const isCloseRefused = file.close?.ok === false && file.close.blockers.length > 0;
  const isRefusedOpen = isEnded && (isTurnCut || isCloseRefused) && link?.origin === "cli" && !!link.jobId && now - Date.parse(file.writtenAt) <= REFUSED_CLOSE_OPEN_MS;
  const isOpen = !isEnded || isRefusedOpen || isWorkPending;
  // A stop hook that timed out never wrote the turn's end: a process idle since after the run's last update tells it
  // (`session` BR-23).
  const isMissedEnd = !isEnded && current.phase === "working" && idleSince !== undefined && idleSince > Date.parse(current.updatedAt);
  // A process that died without its end hook leaves no live status file and its export file still: neither its run nor its
  // subagents work any more. A session BR-03 or BR-117 keeps open is an open one here too (BR-23).
  // One open for its work alone ended for sure: no delay.
  const isWorkOnly = isWorkPending && isEnded && !isRefusedOpen;
  const isProcessGone = isOpen && !isInBackground && !hold.isHeld && (isWorkOnly || now - Date.parse(file.writtenAt) >= DEAD_RUN_MS);
  // A turn that ended by itself just before its cut keeps its own end.
  const cutAt = isTurnCut && (current.phase === "working" || current.phase === "stopped") ? stop?.stoppedAt.getTime() : undefined;
  const endedAt = cutAt !== undefined ? cutAt : isMissedEnd ? idleSince : isProcessGone && current.phase === "working" ? Date.parse(file.writtenAt) : undefined;
  // `session` BR-48: the relayed question is the run's own, or one the export missed (BR-17).
  const isDialogWait = !permissionWait && isAnswerWait;
  const isRelayAsking = current.phase === "awaiting-answer" || (isDialogWait && current.phase === "working");
  const isRelayDone = isRelayAnswered && isRelayAsking && cleanRequest(current.request ?? "").text.startsWith(EVENTS_TITLE);
  const runPhase = endedAt !== undefined || isRelayDone ? "turn-ended" : current.phase;
  // The trail ends where the turn did, so the detail stops its clock there.
  const lastEntry = current.trail[current.trail.length - 1];
  const trail = endedAt !== undefined
    ? [...(cutAt !== undefined && lastEntry?.phase === "stopped" ? current.trail.slice(0, -1) : current.trail), { at: new Date(endedAt).toISOString(), skill: lastEntry?.skill ?? null, step: lastEntry?.step ?? null, substep: lastEntry?.substep ?? null, phase: runPhase }]
    : current.trail;
  // A turn that ends with subagents in the background has not finished its work (`session` BR-02), even one an
  // earlier turn launched: the person's messages to it open short turns of their own. The task list is a snapshot of
  // the last stop, so its run, fresher, must still be working too.
  const isCalm = runPhase === "turn-ended" || runPhase === "job-done";
  const isSubagentWorking = holdingSubagentsOf(file, current).some((r) => r.phase === "working");
  const phase = !isEnded && isCalm && isSubagentWorking && !isProcessGone && !isTurnCut ? "working" : runPhase;
  // A permission dialog holds the run whatever its phase (`session` BR-16); a question the export missed holds a
  // working one (`session` BR-17).
  const isMissedQuestion = !isRelayDone && isDialogWait && phase === "working";
  // A session Selo Ops stopped is « Arrêtée » whatever its run's phase, until a new run, but one its landing stopped (`session` BR-26).
  const isStopped = isShownStoppedOn(stop, current.id);
  const canStop = stopRefusalOf({ runId: current.id, isClosed: isEnded, link: link ?? null }, stop) === null;
  // `session` BR-31: Claude Code shows no dialog while a hook waits, so its wait holds the session whatever else says; a
  // read-only one shows only while Claude Code says the session waits on it. A stopped or closed session's hook is gone.
  const held = isEnded || isStoppedOn(stop, current.id) ? undefined : pending.find((w) => isHeld(w, now));
  const waits = isEnded || isStoppedOn(stop, current.id) ? [] : pending.filter((w) => isHeld(w, now) || (w.kind === "question" ? isMissedQuestion : permissionWait !== undefined));
  const waitState = held && (held.kind === "question" ? "awaiting-answer" : "awaiting-permission");
  // A stop of Selo Ops, its landing's included, ended the process that showed the dialog (BR-16).
  const isDialogShown = permissionWait !== undefined && !isStoppedOn(stop, current.id);
  const state = isStopped ? "stopped" : (waitState ?? (isDialogShown ? "awaiting-permission" : isMissedQuestion ? "awaiting-answer" : phase));
  // `session` BR-28: a turn ended on a question in its text takes a reply as a turn ended does; a question its hook or
  // Claude Code's dialog holds (BR-31, BR-17) does not.
  const replyState = state === "awaiting-answer" && held === undefined && !isDialogWait ? "turn-ended" : state;
  const waitQuestion = waits.find((w) => w.kind === "question")?.questions?.[0]?.question;
  const waitSummary = waits.find((w) => w.kind === "permission")?.summary;
  // The session file holds no text for a question asked through the dialog, the wait does (sessions-live FR-15); a
  // question it kept is an earlier one's. Only a session that awaits an answer shows one: a run answered in place, or
  // stopped, keeps its question in the export.
  const question = state !== "awaiting-answer" ? null : (waitQuestion ?? (isMissedQuestion || isRelayDone ? null : (current.question ?? null)));
  // `session` BR-06: the export computes its blockers only at a stop, so a question answered or a commit approved since
  // stays there until the next one; they hold only while the session still waits on them.
  const blockers = (file.close?.blockers ?? []).filter((b): b is CloseBlocker => BLOCKERS.has(b)
    && (b !== "question" || state === "awaiting-answer" || waits.some((w) => w.kind === "question"))
    && (b !== "pending-commit" || current.pendingCommit != null));
  // The export keeps the latest runs only: a long session's first run may be gone, its transcript is not.
  const createdAt = transcriptStart ?? Math.min(...file.runs.map((r) => Date.parse(r.since)), since);
  // Closed, or open for its work alone (`session` BR-117): nothing runs there any more.
  const isOver = isEnded && !isRefusedOpen;
  // sessions-live FR-237: the first of what ended the session's work, so that a later stop, archive or close moves nothing;
  // the list drops it while the session still counts (`isSettled`).
  const settledAt = Math.min(
    runPhase === "job-done" ? Math.max(workEndOf(file, current), childrenEnd ?? 0) : runPhase === "stopped" ? Date.parse(current.updatedAt) : Infinity,
    isStopped && stop ? stop.stoppedAt.getTime() : Infinity,
    isArchived ? archive.archivedAt.getTime() : Infinity,
    isOver ? Date.parse(file.writtenAt) : Infinity,
  );
  // `session` BR-28: a closed session is resumed while its folder is there (the bug monitor and a dev agent whatever it), so
  // that one its reply's own stop closed (BR-29) takes the next reply.
  const replyBlock = replyBlockOf(isArchived, replyState, hold, () => !isEnded || isClosedResumable || isFolderPresent());
  return {
    id: file.sessionId,
    projectId: projectIdOf(file, projectFiles),
    branch: ownProject?.branch ?? null,
    folder: file.root,
    // `session` BR-22: a run with no flow is a free one.
    flow: current.flow ?? "free",
    skill: current.skill ?? null,
    mode: current.mode ?? null,
    trail,
    isTrailCut: current.trailCut ?? false,
    request: text,
    isRequestCut: isCut,
    isRequestImage: imageRequestRunIds.has(requestRun.id),
    // `project` BR-21, BR-28: as the export names a detached checkout's files, from the checkout (`.selo/{folder}/…`); at
    // the root under `planning: project` (BR-41).
    blueprint: current.blueprint ? `${ownProject?.detached === true && !isPlanningInProject(file.root) ? homePrefix(file.root) || `${HOME_DIR}/` : ""}.planning/blueprints/${current.blueprint}.md` : null,
    step: current.step ?? null,
    substep: current.substep ?? null,
    state,
    isClosed: !isOpen,
    pendingWork: !isWorkPending ? null : isWorkOnly ? "ended" : "open",
    isArchived,
    archivedAt: isArchived ? archive.archivedAt.toISOString() : null,
    canArchive: !isArchived,
    question,
    permissionTool: waitSummary ?? permissionWait?.tool ?? null,
    waits: waits.map((w) => toWait(w, now)),
    pendingCommit: current.pendingCommit ? { subject: current.pendingCommit.subject, body: current.pendingCommit.body ?? "" } : null,
    error: current.error ?? null,
    recap: current.recap?.text ?? null,
    commits: (current.commits ?? []).map(({ sha, subject }) => ({ sha, subject })),
    nextAction: current.resumePrompt ?? current.next[0]?.prompt ?? null,
    nextSteps: current.next.map(({ text, prompt }) => ({ summary: text, command: prompt })),
    nextLaunches: nextLaunches.filter((l) => l.runId === current.id).map(({ command, place, launchedAt }) => ({ command, place, launchedAt: launchedAt.toISOString() })),
    model: modelOf(file),
    effort: file.effort ?? null,
    permissionMode: file.permissionMode ?? null,
    blockers,
    subagents: subagents.map(toSubagent),
    usage: usageOf(file.usage),
    runUsage: current.usage ?? null,
    contextTokens: contextTokens ?? null,
    // The run's own turn only: a background subagent (BR-02) or a wait never counts.
    ...workedFields(worked, !isEnded && runPhase === "working" && state === "working"),
    runs: mainRuns.map((r) => {
      const request = cleanRequest(r.request ?? "");
      return {
        since: r.since,
        request: request.text,
        isRequestCut: request.isCut,
        isRequestImage: imageRequestRunIds.has(r.id),
        usage: r.usage ?? null,
      };
    }),
    isRunListCut: file.runs.length >= EXPORT_MAX_RUNS,
    touchedFiles: file.touchedFiles ?? [],
    desktopLink: toDesktopLink(link?.desktopSessionId),
    origin: link?.origin ?? null,
    remoteControlLink: toRemoteControlLink(link?.bridgeSessionId),
    isStopped,
    canStop,
    isInBackground: canStop && isInBackground,
    runId: current.id,
    canReply: replyBlock === null,
    replyBlock,
    isOutsideSelo: false,
    writtenBy: file.writtenBy ?? null,
    plugins: file.plugins ?? null,
    createdAt: new Date(createdAt).toISOString(),
    settledAt: Number.isFinite(settledAt) ? new Date(settledAt).toISOString() : null,
    updatedAt: new Date(file.writtenAt).toISOString(),
  };
}

// A session outside selo is known only by its project's id, its run and its state: the export's fields stay empty.
const projectIdOfOutside = (outside: OutsideSession) => outside.git?.repo ?? outside.folder;
// `session` BR-09: the last person prompt starts a run; before any, the process's start does.
const runIdOf = (outside: OutsideSession) => outside.transcript?.runKey ?? `started:${outside.status.startedAt}`;

function toOutsideSession(outside: OutsideSession, archive: SessionArchive | undefined, stop: SessionStop | undefined, isReplied: boolean): ListedSession {
  const { status, transcript } = outside;
  const isArchived = archive !== undefined && archive.runId === runIdOf(outside);
  const isStopped = isShownStoppedOn(stop, runIdOf(outside));
  // Computed from the status file on each read, never stored: the link table keeps the export's sessions only.
  const link = linkOf(status);
  const canStop = stopRefusalOf({ runId: runIdOf(outside), isClosed: false, link }, stop) === null;
  // `statusUpdatedAt` moves only when the status changes: the transcript tells a turn that keeps working.
  const statusAt = status.statusUpdatedAt ?? status.updatedAt ?? status.startedAt;
  const updatedAt = Math.max(statusAt, transcript?.modifiedAt ?? 0);
  // With no readable prompt, the name Claude Code gave the session.
  const prompt = transcript?.request == null ? "" : cleanRequest(transcript.request).text;
  const isRequestCut = prompt !== "" && (transcript?.isRequestCut ?? false);
  const state = isStopped ? "stopped" : outside.permissionWait ? "awaiting-permission" : outside.state;
  // `session` BR-28: a background one is resumed, its process stopped first; any other holds the session (a terminal).
  const replyBlock = replyBlockOf(isArchived, state, { isHeld: status.kind !== BACKGROUND_KIND, isReplied }, () => true);
  return {
    id: status.sessionId,
    projectId: projectIdOfOutside(outside),
    branch: outside.git?.branch ?? null,
    folder: outside.folder,
    flow: "free",
    skill: null,
    mode: null,
    trail: [],
    isTrailCut: false,
    request: prompt || (status.name ?? "").trim(),
    isRequestCut,
    isRequestImage: false,
    blueprint: null,
    step: null,
    substep: null,
    state,
    isClosed: false,
    pendingWork: null,
    isArchived,
    archivedAt: isArchived ? archive.archivedAt.toISOString() : null,
    canArchive: !isArchived,
    question: null,
    permissionTool: outside.permissionWait?.tool ?? null,
    // `session` BR-30: the plugin that writes the waits writes the export too.
    waits: [],
    pendingCommit: null,
    error: null,
    recap: null,
    commits: [],
    nextAction: null,
    nextSteps: [],
    nextLaunches: [],
    model: transcript?.model ?? null,
    effort: null,
    permissionMode: null,
    blockers: [],
    subagents: [],
    // `session` BR-18: only the export gives usage.
    usage: null,
    runUsage: null,
    contextTokens: transcript?.contextTokens ?? null,
    ...workedFields(outside.worked, state === "working"),
    runs: [],
    isRunListCut: false,
    touchedFiles: [],
    desktopLink: toDesktopLink(link.desktopSessionId),
    origin: link.origin,
    remoteControlLink: toRemoteControlLink(link.bridgeSessionId),
    isStopped,
    canStop,
    // Its process runs, and a CLI one is a background one (`session` BR-34).
    isInBackground: canStop,
    runId: runIdOf(outside),
    canReply: replyBlock === null,
    replyBlock,
    isOutsideSelo: true,
    writtenBy: null,
    plugins: null,
    createdAt: new Date(transcript?.startedAt ?? status.startedAt).toISOString(),
    settledAt: (isStopped ? stop?.stoppedAt : isArchived ? archive.archivedAt : undefined)?.toISOString() ?? null,
    updatedAt: new Date(updatedAt).toISOString(),
  };
}

// `session` BR-35: a background session starts in about 10 s; a launch nothing ever names goes after an hour.
const START_BLOCKED_MS = 30_000;
const LAUNCH_TTL_MS = 60 * 60_000;
const launchRunIdOf = (launch: SessionLaunch) => `launch:${launch.launchedAt.toISOString()}`;
const isLaunchLive = (launch: SessionLaunch, now: number) => now - launch.launchedAt.getTime() < LAUNCH_TTL_MS;

// `session` BR-36: its launch's project, folder, request and origin, nothing the export gives; it runs in
// the background and is stopped through its launch's job id.
function toLaunchedSession(launch: SessionLaunch, projectFiles: ProjectFile[], now: number): ListedSession {
  const project = projectFiles.find((p) => norm(p.root) === norm(launch.folder));
  const launchedAt = launch.launchedAt.toISOString();
  return {
    id: launch.sessionId,
    projectId: project?.repo ?? launch.folder,
    branch: project?.branch ?? null,
    folder: launch.folder,
    flow: "launch",
    skill: null,
    mode: null,
    trail: [],
    isTrailCut: false,
    request: launch.request,
    isRequestCut: false,
    isRequestImage: false,
    blueprint: null,
    step: null,
    substep: null,
    state: now - launch.launchedAt.getTime() < START_BLOCKED_MS ? "starting" : "start-blocked",
    isClosed: false,
    pendingWork: null,
    isArchived: false,
    archivedAt: null,
    canArchive: false,
    question: null,
    permissionTool: null,
    waits: [],
    pendingCommit: null,
    error: null,
    recap: null,
    commits: [],
    nextAction: null,
    nextSteps: [],
    nextLaunches: [],
    model: null,
    effort: null,
    permissionMode: null,
    blockers: [],
    subagents: [],
    usage: null,
    runUsage: null,
    contextTokens: null,
    ...workedFields(null, false),
    runs: [],
    isRunListCut: false,
    touchedFiles: [],
    desktopLink: null,
    origin: "cli",
    remoteControlLink: null,
    isStopped: false,
    canStop: true,
    isInBackground: true,
    runId: launchRunIdOf(launch),
    canReply: false,
    replyBlock: "working",
    isOutsideSelo: false,
    writtenBy: null,
    plugins: null,
    createdAt: launchedAt,
    settledAt: null,
    updatedAt: launchedAt,
  };
}

const LINK_FIELDS = ["origin", "jobId", "bridgeSessionId", "desktopSessionId"] as const;

const STOP_REFUSALS = {
  session_closed: "The session ended in Claude Code",
  not_cli_session: "Not a CLI session",
  already_stopped: "The session is already stopped",
  no_job_id: "The session's job id is unknown",
  no_turn: "The session has no turn in progress in the background",
};

const REPLY_REFUSALS = {
  cli_launch_off: "« Lancer les sessions en CLI » is off",
  run_changed: "The session's current run is not the one shown",
  not_resumable: "The session can no longer be resumed",
  no_job_id: "The session's job id is unknown",
  reply_in_progress: "A reply to the session's current run is under way or was sent",
  held_elsewhere: "A process outside the background holds the session (the desktop app, a terminal)",
};

// `session` BR-29: after Claude Code's stop, its process takes a moment to end: checked every 100 ms, 20 s at most.
// `settleMs`: the wait once it has ended, `intervalMs` when absent; shortened, a resume makes a copy.
export interface StopPoll {
  intervalMs: number;
  attempts: number;
  settleMs?: number;
}
const REPLY_STOP_POLL: StopPoll = { intervalMs: 100, attempts: 200, settleMs: 500 };
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// The detail is Claude Code's own words alone: the page gives the cause in its own language.
const toReplyAppError = (error: unknown) => {
  if (error instanceof LaunchError && error.code === "missing-binary") return new AppError(502, "claude_not_found", error.detail ?? "");
  if (error instanceof LaunchError && error.code === "timeout") return new AppError(504, "reply_timeout", "");
  return new AppError(502, "reply_failed", error instanceof LaunchError ? (error.detail ?? "") : error instanceof Error ? error.message : String(error));
};

// The detail is Claude Code's own words alone: the page gives the cause in its own language.
const toStopAppError = (error: unknown) => {
  if (error instanceof StopError && error.code === "missing-binary") return new AppError(502, "claude_not_found", error.detail ?? "");
  if (error instanceof StopError && error.code === "timeout") return new AppError(504, "stop_timeout", "");
  return new AppError(502, "stop_failed", error instanceof StopError ? (error.detail ?? "") : error instanceof Error ? error.message : String(error));
};

export function createSessionService({
  opsExport,
  sharedReads,
  outsideSessions,
  archives,
  consultations,
  notes,
  names,
  stops,
  stopper,
  linkReader,
  links,
  launches,
  nextLaunches,
  parents,
  orchestrators,
  installedPlugins,
  claudeSettings,
  git,
  conversations,
  attachments,
  questionRuns,
  launcher,
  appSettings,
  waitFiles,
  slots,
  landingReader,
  landingLinks,
  testQueue,
  landed,
  onBase,
  mergedSteps,
  ticketLinks,
  reviews,
  fileReadings,
  launchedReviews,
  guidedPlugin,
  onArchived,
  assertArchivable,
  quotaWaits,
  instanceWaits,
  tasks = () => Promise.resolve({ research: new Set<string>(), recette: new Set<string>(), proposals: new Map<string, string[]>() }),
  discussionFilter = () => Promise.resolve(() => false),
  replyStopPoll = REPLY_STOP_POLL,
  isProcessAlive = isPidAlive,
  clock,
}: {
  opsExport: OpsExportReader;
  sharedReads: Pick<SharedReads, "read">;
  outsideSessions: OutsideSessionReader;
  archives: SessionArchiveRepository;
  // `session` BR-40: the person's consultation of a child's « Job done », read by its archive.
  consultations: SessionConsultationRepository;
  notes: SessionNoteRepository;
  names: SessionNameRepository;
  stops: SessionStopRepository;
  stopper: SessionStopper;
  linkReader: SessionLinkReader;
  links: SessionLinkRepository;
  // `session` BR-35: the sessions Selo Ops launched, kept until the export sees them.
  launches: SessionLaunchRepository;
  // sessions-live FR-89: the « Action suivante » launched, listed with their run and recorded by a marked reply.
  nextLaunches: SessionNextLaunchRepository;
  // `session` BR-38, BR-40: the parent links, listed with each session and read by the archive of a child done.
  parents: SessionParentRepository;
  // `session` BR-41: the orchestrators, listed with each session.
  orchestrators: Pick<SessionOrchestratorRepository, "list">;
  installedPlugins: InstalledPluginReader;
  claudeSettings: Pick<SettingsFile, "read">;
  git: GitDiffReader;
  conversations: ConversationReader;
  // `session` BR-55: the references of a reply's attached files.
  attachments: Pick<AttachmentService, "referencesOf">;
  // The runs answering questions, never listed (`session` BR-12).
  questionRuns: { runSessionIds(): Promise<Set<string>> };
  // Resumes a CLI session with a reply (`session` BR-29).
  launcher: Pick<SessionLauncher, "resume">;
  appSettings: Pick<AppSettingsRepository, "isCliLaunch" | "read" | "write">;
  // `session` BR-33: the waits' pending files read at answer time, and the answers written.
  waitFiles: WaitFiles;
  // sessions-live FR-97: the repositories' run slots, read-only (`project` BR-05).
  slots: SlotReader;
  // sessions-live FR-105: the repositories' landing entries, read-only (`project` BR-07), and the landing links (`session` BR-47).
  // sessions-live FR-159: git's record of the repositories' worktrees, read by plain fs.
  landingReader: Pick<LandingReader, "read" | "worktrees">;
  landingLinks: Pick<SessionLandingRepository, "list" | "setLanded">;
  // `project` BR-56, BR-57: the worktrees whose work waits for its test, and a session's own freed one made again.
  testQueue: Pick<TestQueueService, "entryTests" | "restoreFor" | "assertCheckoutFree">;
  // `project` BR-64.
  landed: Pick<LandedReader, "refOf" | "landingBase">;
  // `session` BR-117: whether a work is on the base branch, and which sessions' step was read « Mergé » (BR-91).
  onBase: Pick<OnBaseReader, "isWorkOnBase">;
  mergedSteps: (sessionIds: string[]) => Promise<ReadonlySet<string>>;
  // `session` BR-75, `ticket` BR-11: each session's ticket, read from the given base checkouts' tickets files.
  ticketLinks: TicketLinkReader;
  // `session` BR-93, `project` BR-20: the reviews validated and their passes.
  reviews: Pick<ReviewStore, "read" | "carry">;
  // `session` BR-97 to BR-99: what the person read of the guided reviews' files.
  fileReadings: Pick<SessionFileReadingRepository, "states" | "removeMany">;
  // `session` BR-110: the guided reviews Selo Ops launched.
  launchedReviews: Pick<SessionLaunchedReviewRepository, "states" | "openLists">;
  // `session` BR-109: the selo-flow version a session started in the checkout loads; null when none is known.
  guidedPlugin: (root: string) => string | null;
  // `session` BR-110: the person's archive ends the review launched on the session.
  onArchived: (id: string) => Promise<void>;
  // `project` BR-55: refuses an archive that would lose what the person did in a launched guided review; nothing stopped then.
  assertArchivable: (id: string) => Promise<void>;
  // `session` BR-116: the sessions waiting for the quota's reset.
  quotaWaits: Pick<QuotaWaits, "reader" | "seen" | "isWaiting">;
  // `session` BR-118: the sessions waiting for their project's one instance of the app, a reply leaving their place.
  instanceWaits: Pick<InstanceWaits, "reader" | "seen" | "leave">;
  // `session` BR-22: the research and recette sessions, and each research's proposals waiting (`researcher` BR-05), keyed
  // `{question id}:{index}`.
  // `ticket` BR-10: each research started as a gone one's successor, mapped to it.
  tasks?: () => Promise<{ research: Set<string>; follows?: Map<string, string>; recette: Set<string>; proposals: Map<string, string[]>; answered?: Map<string, { id: string; developedAt: Date | null }> }>;
  // `question-sheet` BR-13: which sessions are a question sheet's discussion.
  discussionFilter?: () => Promise<(session: Pick<Session, "id" | "request">) => boolean>;
  replyStopPoll?: StopPoll;
  // Whether a stopped session's process still exists: the system's in the server, a fake in the tests.
  isProcessAlive?: (pid: number) => boolean;
  clock: Clock;
}) {
  const guidedReviews = createGuidedReviewReader();
  const isReviewable = createReviewablePaths();
  // `session` BR-11, BR-25: what a status file names is kept, the file goes when the process ends; a field it lacks
  // keeps what was stored (a launch's origin). Only the export's sessions are kept: one outside selo never reaches the table.
  const linksOf = async (exported: Set<string>): Promise<Map<string, SessionLink>> => {
    const stored = new Map((await links.list()).map((l) => [l.sessionId, l]));
    const changed: SessionLink[] = [];
    for (const [sessionId, seen] of linkReader.read()) {
      if (!exported.has(sessionId)) continue;
      const before = stored.get(sessionId);
      const merged: SessionLink = {
        sessionId,
        origin: seen.origin ?? before?.origin ?? null,
        jobId: seen.jobId ?? before?.jobId ?? null,
        bridgeSessionId: seen.bridgeSessionId ?? before?.bridgeSessionId ?? null,
        desktopSessionId: seen.desktopSessionId ?? before?.desktopSessionId ?? null,
      };
      if (before !== undefined && LINK_FIELDS.every((field) => merged[field] === before[field])) continue;
      changed.push(merged);
      stored.set(sessionId, merged);
    }
    await links.saveMany(changed);
    return stored;
  };

  // A rebase of a worktree's branch rewrites the commits a session recorded: each one gone from the branch is replaced by the
  // branch's commit of the same subject. Git failing keeps what was recorded. shortcut: cached 30 s, one entry per folder, a
  // rewrite shows within that; only a worktree's folder is read, the base branch's commits are never rewritten.
  const followed = new Map<string, { key: string; at: number; moved: Map<string, string> }>();
  const FOLLOW_MS = 30_000;
  const followRewrite = async <C extends { sha: string; subject: string }>(root: string, commits: C[]): Promise<C[]> => {
    if (commits.length === 0 || !WORKTREE_ROOT.test(root.replace(/\\/g, "/"))) return commits;
    const key = commits.map((c) => c.sha).join(",");
    const now = clock.now().getTime();
    let hit = followed.get(root);
    if (hit === undefined || hit.key !== key || now - hit.at > FOLLOW_MS) {
      try {
        hit = { key, at: now, moved: (await git.isCheckout(root)) ? await git.followRewrite(root, commits) : new Map() };
      } catch {
        hit = { key, at: now, moved: new Map() };
      }
      followed.set(root, hit);
    }
    const moved = hit.moved;
    return moved.size === 0 ? commits : commits.map((c) => ({ ...c, sha: moved.get(c.sha) ?? c.sha }));
  };

  // `session` BR-82: the recorded commits' files, by the place they are read in (`commitsPlaceOf`) then sha. A commit never
  // changes: each is read once, by one git log per place and batch, so that the refresh runs git for a new commit only.
  const commitPaths = new Map<string, Map<string, string[]>>();
  const pathsFailedAt = new Map<string, number>();
  const pendingPaths = new Map<string, Promise<void>>();
  const readPlace = async (key: string, { cwd, within }: CommitsPlace, shas: Set<string>, isAsked: boolean) => {
    const known = commitPaths.get(key) ?? new Map<string, string[]>();
    commitPaths.set(key, known);
    // One read per place at a time: another caller waits for it, then reads what it left.
    for (let pending = pendingPaths.get(key); pending !== undefined; pending = pendingPaths.get(key)) await pending.catch(() => undefined);
    const missing = [...shas].filter((sha) => !known.has(sha));
    const now = clock.now().getTime();
    if (missing.length === 0 || (!isAsked && now - (pathsFailedAt.get(key) ?? -Infinity) <= FOLLOW_MS)) return;
    const read = (async () => {
      for (let i = 0; i < missing.length; i += PATHS_BATCH) {
        for (const [sha, paths] of await git.commitPaths(cwd, missing.slice(i, i + PATHS_BATCH), within)) known.set(sha, paths);
      }
    })();
    pendingPaths.set(key, read);
    try {
      await read;
      pathsFailedAt.delete(key);
    } catch (error) {
      pathsFailedAt.set(key, now);
      if (isAsked) throw error;
    } finally {
      pendingPaths.delete(key);
    }
  };
  // The one set the list, the summary and the diff share, as `filesOf` a session. `isAsked`: the person asked for the files,
  // so git is tried whenever it last failed, and its failure is theirs to see; the refresh tries again after 30 s, never fails.
  const sessionFiles = async (files: SessionFile[], isAsked = false) => {
    const places = new Map<string, { key: string; place: CommitsPlace } | null>();
    const wanted = new Map<string, { place: CommitsPlace; shas: Set<string> }>();
    for (const file of files) {
      const shas = [...recordedCommits(file).keys()];
      if (shas.length === 0) continue;
      if (!places.has(file.root)) {
        const place = commitsPlaceOf(file);
        places.set(file.root, place && { key: `${place.cwd}\n${place.within}`, place });
      }
      const at = places.get(file.root);
      if (!at || shas.every((sha) => commitPaths.get(at.key)?.has(sha))) continue;
      const entry = wanted.get(at.key) ?? { place: at.place, shas: new Set() };
      for (const sha of shas) entry.shas.add(sha);
      wanted.set(at.key, entry);
    }
    const reads = [...wanted];
    for (let i = 0; i < reads.length; i += GIT_PARALLEL) {
      await Promise.all(reads.slice(i, i + GIT_PARALLEL).map(([key, { place, shas }]) => readPlace(key, place, shas, isAsked)));
    }
    return (file: SessionFile) => {
      const read = commitPaths.get(places.get(file.root)?.key ?? "");
      return [...new Set([...(file.touchedFiles ?? []), ...[...recordedCommits(file).keys()].flatMap((sha) => read?.get(sha) ?? [])])];
    };
  };

  // `session` BR-56: a project's base branch log, read for its landings' commits, git failing reading as none. shortcut:
  // cached 30 s per checkout and branch, the latest 500 commits; a landing older than that keeps the commits recorded.
  const baseLogs = new Map<string, { at: number; log: Promise<{ sha: string; subject: string; at: string }[]> }>();
  // `session` BR-63: read again once the landing wrote after it (`writtenAt`), so that a landing just ended never reads its
  // commit as missing.
  const baseLogOf = (root: string, ref: string, writtenAt = 0) => {
    const key = `${root}\n${ref}`;
    const now = clock.now().getTime();
    const hit = baseLogs.get(key);
    if (hit !== undefined && now - hit.at <= FOLLOW_MS && hit.at >= writtenAt) return hit.log;
    const log = git.firstParentLog(root, ref).catch(() => []);
    baseLogs.set(key, { at: now, log });
    return log;
  };

  // `project` BR-15: a project's base branch as git reads it, the manifest's first, the export's copy when it cannot be read.
  const baseRefOf = (root: string, projectFiles: ProjectFile[]) => {
    const baseBranch = manifestBranchOf(root) ?? projectFiles.find((p) => norm(p.root) === norm(root))?.baseBranch ?? null;
    return baseBranch !== null && BRANCH.test(baseBranch) ? `refs/heads/${baseBranch}` : "HEAD";
  };

  // `project` BR-20: a landing session's phases once it no longer works.
  const TURN_OVER_PHASES: ReadonlySet<string> = new Set(["job-done", "turn-ended", "stopped"]);
  const currentOf = (file: SessionFile) => file.current ?? file.runs.find((r) => !r.agentId) ?? null;

  // A session deleted in Claude Code is still the export's: never shown as outside selo (`session` BR-12, BR-14); nor is
  // a question's run (`question` BR-01).
  const exportedIds = async (files: SessionFile[], deleted: Set<string>) =>
    new Set([...files.map((s) => s.sessionId), ...deleted, ...(await questionRuns.runSessionIds())]);

  // A session of the export, else a running session outside selo; gone from both: 404.
  const findSession = async (id: string): Promise<FoundSession> => {
    const { sessions: files, deletedSessionIds } = opsExport.read();
    const file = files.find((s) => s.sessionId === id);
    const current = file && currentOf(file);
    if (file && current) return { runId: current.id, isClosed: file.status === "ended", link: (await linksOf(new Set([id]))).get(id) ?? null };
    const { outside: running } = outsideSessions.read({ exported: await exportedIds(files, deletedSessionIds), now: clock.now().getTime() });
    const outside = running.find((o) => o.status.sessionId === id);
    if (outside) return { runId: runIdOf(outside), isClosed: false, link: linkOf(outside.status) };
    const launch = (await launches.list()).find((l) => l.sessionId === id && isLaunchLive(l, clock.now().getTime()));
    if (launch) return { runId: launchRunIdOf(launch), isClosed: false, link: { origin: "cli", jobId: launch.jobId }, isLaunch: true };
    throw new NotFoundError("Session", id);
  };

  // `session` BR-26: through Claude Code's own stop; the stop is kept only once it succeeded. One stop at a time per
  // session: a second click while Claude Code works never runs `claude stop` twice.
  const stopping = new Set<string>();
  const stopNow = async (id: string, runId: string, jobId: string, isBeforeReply = false, reason: StopReason = null) => {
    if (stopping.has(id)) throw new ConflictError("already_stopped", STOP_REFUSALS.already_stopped);
    stopping.add(id);
    try {
      try {
        await stopper.stop(jobId);
      } catch (error) {
        throw toStopAppError(error);
      }
      await stops.save({ sessionId: id, runId, stoppedAt: clock.now(), isBeforeReply, reason });
    } finally {
      stopping.delete(id);
    }
  };

  // `session` BR-29, BR-102: a stop and its process's end. Claude Code removes the status file before its process ends, and
  // its daemon holds the session a moment after the process: a resume sent meanwhile starts a copy. Both awaited, then
  // `settleMs` more.
  const stopAndWait = async (id: string, runId: string, jobId: string, isBeforeReply: boolean, reason: StopReason = null) => {
    const pids = outsideSessions.liveStatusesOf(id).map((status) => status.pid);
    await stopNow(id, runId, jobId, isBeforeReply, reason);
    let attempts = 0;
    while (outsideSessions.liveStatusesOf(id).length > 0 || pids.some((pid) => isProcessAlive(pid))) {
      if (attempts === replyStopPoll.attempts) throw new AppError(504, "stop_not_landed", "");
      attempts += 1;
      await sleep(replyStopPoll.intervalMs);
    }
    await sleep(replyStopPoll.settleMs ?? replyStopPoll.intervalMs);
  };

  // `session` BR-28: one reply at a time per session, as one stop, and one per run: a second one would stop the process
  // the first one resumed, the export still showing the run it answered until the new one starts.
  const replying = new Set<string>();
  // `session` BR-70: the replies between their stop and their resume, read as the run's guard meanwhile; in memory as
  // `replying`, a restart ends the request with it.
  const resuming = new Map<string, RepliedRuns[string]>();
  // `session` BR-70: the sessions outside selo last listed: one a reply stops has no status file until its resume writes one.
  let outsideSeen: OutsideSession[] = [];
  // `session` BR-30: each session's question waits as last read in its current run, so that one whose file its hook removed
  // at its deadline still shows, read-only, while Claude Code's dialog asks it (BR-17); `isShown` once shown so, dropped
  // when the session no longer shows it. In memory: a restart forgets them.
  let lastQuestions = new Map<string, { runId: string; waits: PendingFile[]; isShown: boolean }>();
  // `session` BR-95: each session's latest question answer Selo Ops sent, so that the orchestrator relaying it is told it.
  // shortcut: in memory, a restart forgets them (the orchestrator is then told its child's answer is not known).
  const sentAnswers = new Map<string, { at: number; answers: [string, string | string[]][] }>();
  // `session` BR-95: the orchestrators' own question waits seen held while a child they relayed still waited. In memory: a
  // restart leaves the waits it held to the person.
  const relayingStamps = new Set<string>();
  const readRepliedRuns = async (): Promise<RepliedRuns> => repliedRunsSchema.safeParse(await appSettings.read(REPLIED_RUNS_KEY)).data ?? {};
  // A guard whose hold lapsed is dropped at each write; a copy's stays, it holds its run for good.
  const updateRepliedRuns = storeOf<RepliedRuns>(appSettings, REPLIED_RUNS_KEY, repliedRunsSchema, {});
  // An answer to a turn ended on a question goes on in the run it answered: its prompt, once the export shows it, lifts
  // the run's reply. A reply whose run never shows (its job ended at once or never took the prompt) lifts after
  // REPLY_LANDING_MS, so that the session takes a reply again; a copy's never (BR-29).
  const isRepliedTo = (replied: RepliedRuns[string] | undefined, runId: string, prompts: readonly { at: string | null }[] = []) =>
    replied?.runId === runId && (replied.isCopy || clock.now().getTime() - replied.at < REPLY_LANDING_MS) && !prompts.some((p) => p.at !== null && Date.parse(p.at) > replied.at);
  const updateLeftListed = storeOf<LeftListed>(appSettings, LEFT_LISTED_KEY, leftListedSchema, { isSeeded: false, runs: {} });

  // A session's transcript and folder: undefined when the session is neither the export's nor running outside selo.
  const transcriptOf = async (id: string): Promise<{ path: string | null; folder: string } | undefined> => {
    const { sessions: files, deletedSessionIds } = opsExport.read();
    const file = files.find((s) => s.sessionId === id);
    if (file) return { path: file.transcriptPath ?? outsideSessions.exportTranscript(file), folder: file.root };
    const { outside } = outsideSessions.read({ exported: await exportedIds(files, deletedSessionIds), now: clock.now().getTime() });
    const running = outside.find((o) => o.status.sessionId === id);
    return running && { path: running.transcriptPath, folder: running.folder };
  };

  // sessions-live FR-162: each sender's id as the one session Selo Ops knows behind it: the desktop app's own id
  // (`local_{uuid}`), else Claude Code's. One several sessions share (a `/clear` keeps the desktop app's) names none.
  const withSenders = async (messages: ConversationMessage[]): Promise<ConversationMessage[]> => {
    const senders = new Set(messages.flatMap((m) => m.received?.sessionId ?? []));
    if (senders.size === 0) return messages;
    const stored = await links.list();
    const { sessions: files, deletedSessionIds } = opsExport.read();
    const { outside } = outsideSessions.read({ exported: await exportedIds(files, deletedSessionIds), now: clock.now().getTime() });
    const knownIds = new Set([...files.map((s) => s.sessionId), ...outside.map((o) => o.status.sessionId)]);
    const sessionOf = new Map<string, string>();
    for (const sender of senders) {
      const [only, ...others] = [sender, ...stored.filter((l) => l.desktopSessionId === sender).map((l) => l.sessionId)].filter((id) => knownIds.has(id));
      if (only !== undefined && others.length === 0) sessionOf.set(sender, only);
    }
    return messages.map((m) => (m.received?.sessionId == null ? m : { ...m, received: { ...m.received, sessionId: sessionOf.get(m.received.sessionId) ?? null } }));
  };

  const updateWorks = storeOf(appSettings, REGISTERED_WORKS_KEY, registeredWorksSchema, {});
  // As last computed: a write that fails costs the record, never the list.
  let lastWorks: RegisteredWorks = {};
  const saveWorks = (change: (kept: RegisteredWorks) => RegisteredWorks): Promise<RegisteredWorks> =>
    updateWorks((kept) => (lastWorks = change(kept))).catch((error: unknown) => {
      console.error("registered works not recorded:", error instanceof Error ? error.message : error);
      return lastWorks;
    });

  const readStores: Record<AttentionStore, ReturnType<typeof storeOf<string[]>>> = {
    stamps: storeOf(appSettings, READ_KEYS.stamps, readWaitsSchema, []),
    proposals: storeOf(appSettings, READ_KEYS.proposals, readWaitsSchema, []),
    runs: storeOf(appSettings, READ_KEYS.runs, readWaitsSchema, []),
  };
  const readSetOf = async (store: AttentionStore) => new Set(readWaitsSchema.safeParse(await appSettings.read(READ_KEYS[store])).data ?? []);

  // `session` BR-64: archived before the last « Archivées récentes » days (`settings` BR-18).
  const olderThan = async () => {
    const cutoff = clock.now().getTime() - archivedDaysOf(await appSettings.read(ARCHIVED_DAYS_KEY)) * 86_400_000;
    return (s: Pick<Session, "isArchived" | "archivedAt">) => s.isArchived && s.archivedAt !== null && Date.parse(s.archivedAt) < cutoff;
  };

  // `session` BR-40, BR-119: the sessions a launch named a parent for, and those with one of these not archived yet.
  const namedChildrenOf = async (list: Session[]) => {
    const named = (await parents.list()).filter((p) => p.how === "named");
    // A named child holds the session whose launch named it (`session_parents`), not the one it shows under.
    const notArchived = new Set(list.filter((c) => !c.isArchived).map((c) => c.id));
    return { namedIds: new Set(named.map((p) => p.sessionId)), openParents: new Set(named.filter((p) => notArchived.has(p.sessionId)).map((p) => p.parentId)) };
  };
  // `session` BR-40, BR-119: the sessions of the tick's list `eligibleOf` gives, archived by Selo Ops itself one by one, a
  // failure logged, the others going on. `isMessaged`: a message queued for the session or on its way, lost by an archive.
  const archiveByItself = async (list: Session[], eligibleOf: (list: Session[]) => Promise<Session[]>, isMessaged: (id: string) => Promise<boolean>): Promise<void> => {
    for (const s of await eligibleOf(list)) await archiveOneByItself(s, async () => (await eligibleOf((await service.list()).sessions)).some((e) => e.id === s.id && e.runId === s.runId), isMessaged);
  };
  const archiveOneByItself = async (s: Session, isStillEligible: () => Promise<boolean>, isMessaged: (id: string) => Promise<boolean>): Promise<void> => {
    try {
      // The list's own turn still holds the export it read (`oncePerTurn`): the checks below need it as it is now.
      await nextTurn();
      // A stop hides the run's phase: one stopped before its « Job done » stays.
      if (s.isStopped && !opsExport.read().sessions.some((f) => f.sessionId === s.id && currentOf(f)?.phase === "job-done")) return;
      // The earlier archives take time: a session at work again, pinned, unarchived or on a new run since the list is left.
      if (!(await isStillEligible())) return;
      // Asked last: the queue sends its messages without the tick waiting for them.
      if ((await isMessaged(s.id)) || replying.has(s.id)) return;
      await service.archive(s.id);
    } catch (error) {
      console.error(`session ${s.id} not archived:`, error instanceof AppError ? `${error.code} ${error.message}` : error);
      // Any other failure (another stop of it in flight, a file locked for a moment) is tried again at the next tick.
      if (error instanceof AppError && STOP_FAILURES.has(error.code)) await updateLeftListed(leaveListed({ [s.id]: s.runId }));
    }
  };

  const service = {
    // `question-sheet` BR-13: the list, the sheets' discussions left out: what everything but their own sheet and their
    // messages reads.
    async list(): Promise<SessionsResponse> {
      return (await service.both()).list;
    },

    // The list, and every session with the discussions, in one read.
    async both(): Promise<{ list: SessionsResponse; all: SessionsResponse }> {
      const all = await service.all();
      const isDiscussion = await discussionFilter();
      return { list: { ...all, sessions: all.sessions.filter((s) => !isDiscussion(s)) }, all };
    },

    // One for the polls sent together (`shared/reads.ts`): no caller changes what it gives.
    all: (): Promise<SessionsResponse> => sharedReads.read("sessions", service.build),

    async build(): Promise<SessionsResponse> {
      const { sessions, projects: presentProjects, goneProjects, deletedSessionIds, transcriptStarts, contextTokens, workedTimes, imageRequestRunIds, pending } = opsExport.read();
      const filesOf = await sessionFiles(sessions);
      // `project` BR-10: a session in a removed folder keeps the project, branch and repository its project file names.
      const projects = [...presentProjects, ...goneProjects];
      const now = clock.now().getTime();
      const reads: AttentionReads = { stamps: await readSetOf("stamps"), proposals: await readSetOf("proposals"), runs: await readSetOf("runs") };
      // Taken before the guards are read: a reply whose resume just went is in one or the other.
      const resumingNow = new Map(resuming);
      const repliedRuns = { ...(await readRepliedRuns()), ...Object.fromEntries(resumingNow) };
      const pendingOf = new Map<string, PendingFile[]>();
      for (const wait of [...pending].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) pendingOf.set(wait.sessionId, [...(pendingOf.get(wait.sessionId) ?? []), wait]);
      // A session with no run yet holds no request: nothing to show.
      const withRun = sessions.flatMap((file) => {
        const current = currentOf(file);
        return current ? [{ file, current }] : [];
      });
      // Every file of the export, run or not, keeps its session out of those outside selo (`session` BR-12).
      const open = withRun.filter(({ file }) => file.status !== "ended").map(({ file: { sessionId, root, rootKey } }) => ({ sessionId, root, rootKey }));
      const closedAt = new Map(withRun.filter(({ file }) => file.status === "ended").map(({ file }) => [file.sessionId, Date.parse(file.writtenAt)]));
      const exported = await exportedIds(sessions, deletedSessionIds);
      const { outside: running, permissionWaits, answerWaits, idleSince, heldElsewhere, inBackground, processStartedAt } = outsideSessions.read({ exported, open, closedAt, now: clock.now().getTime() });
      const isResumingOutside = ({ status: { sessionId } }: OutsideSession, runId: string) =>
        !exported.has(sessionId) && !running.some((o) => o.status.sessionId === sessionId) && repliedRuns[sessionId]?.isCopy === false && isRepliedTo(repliedRuns[sessionId], runId);
      const outside = [...running, ...outsideSeen.filter((o) => isResumingOutside(o, runIdOf(o)))];
      outsideSeen = outside;
      const byId = new Map((await archives.list()).map((a) => [a.sessionId, a]));
      // `session` BR-97: what the person read goes with the review, over or its session archived.
      const readingsOf = new Map<string, FileReadingState[]>();
      for (const r of await fileReadings.states()) readingsOf.set(r.sessionId, [...(readingsOf.get(r.sessionId) ?? []), r]);
      // `session` BR-110: a launched review keeps its own, whatever an earlier review's mark says.
      const launchedOf = new Map((await launchedReviews.states()).map((r) => [r.sessionId, r]));
      const launchedLists = [...launchedOf.values()].some((r) => r.state === "ready" || r.state === "sent") ? await launchedReviews.openLists() : new Map<string, never>();
      const guidedHolds = guidedHoldsOf(launchedOf.values(), sessions);
      const readOver = withRun.filter(({ file, current }) => readingsOf.has(file.sessionId) && !launchedOf.has(file.sessionId) && (guidedMarkOf(file, current)?.step === "done" || byId.get(file.sessionId)?.runId === current.id)).map(({ file }) => file.sessionId);
      await fileReadings.removeMany(readOver).catch((error: unknown) => console.error("guided review not cleared:", error instanceof Error ? error.message : error));
      const stopOf = new Map((await stops.list()).map((s) => [s.sessionId, s]));
      const noteOf = new Map((await notes.list()).map((n) => [n.sessionId, n.text]));
      const nameOf = new Map((await names.list()).map((n) => [n.sessionId, n.name]));
      const reviewState = await reviews.read();
      const validated = new Set(reviewState.validated);
      const launchedNextOf = new Map<string, SessionNextLaunch[]>();
      for (const l of await nextLaunches.list()) launchedNextOf.set(l.sessionId, [...(launchedNextOf.get(l.sessionId) ?? []), l]);
      const parentLinks = await parents.list();
      const parentOf = new Map(parentLinks.map((p) => [p.sessionId, p.parentId]));
      const orchestratorRequestOf = new Map((await orchestrators.list()).map((o) => [o.sessionId, o.request]));
      const bugMonitorId = await bugMonitorIdOf(appSettings);
      const monitorIds = await bugMonitorIdsOf(appSettings);
      const devAgentIds = await devAgentIdsOf(appSettings);
      const taskIds = await tasks();
      const follows = taskIds.follows ?? new Map<string, string>();
      const followedBy = new Map([...follows].map(([next, earlier]) => [earlier, next]));
      const researchQuestionOf = (q: { id: string; developedAt: Date | null } | undefined) => (q === undefined ? null : { id: q.id, developedAt: q.developedAt?.toISOString() ?? null });
      const autoCompactWindows = autoCompactWindowsOf(claudeSettings);
      // Each repository's slot files read once per list.
      const runsByRepo = new Map<string, SlotRun[]>();
      const runsOf = (repo: string) => runsByRepo.get(repo) ?? runsByRepo.set(repo, slots.read(repo)).get(repo) ?? [];
      // Each repository's worktrees read once per list.
      const worktreesByRepo = new Map<string, Set<string>>();
      const worktreesOf = (repo: string) => worktreesByRepo.get(repo) ?? worktreesByRepo.set(repo, landingReader.worktrees(repo)).get(repo) ?? new Set<string>();
      // `session` BR-10: an orchestrator's request is its launch's, so that a short reply never renames it; one recorded
      // before Selo Ops kept it (null) keeps its runs'.
      const launchRequestOf = (id: string) => {
        const request = orchestratorRequestOf.get(id);
        return request == null ? {} : { request, isRequestCut: false, isRequestImage: false };
      };
      // `session` BR-47: a session landed not known yet looked up in the export, kept once found.
      const landingLinksNow = await Promise.all(
        (await landingLinks.list()).map(async (l) => {
          if (l.landedSessionId !== null) return l;
          const found = landedSessionOf(sessions, l.worktreePath, l.sha);
          if (found !== null) await landingLinks.setLanded(l.sessionId, l.worktreePath, found).catch((error: unknown) => console.error("landed session not recorded:", error instanceof Error ? error.message : error));
          return { ...l, landedSessionId: found };
        }),
      );
      const landingOfId = new Map(landingLinksNow.map((l) => [l.sessionId, l.landedSessionId]));
      // `project` BR-20: an entry registered again while the landing its validation started runs (its own resync after a
      // conflict) carries that validation on, kept for good; any other new commit is held again.
      const fileById = new Map(sessions.map((f) => [f.sessionId, f]));
      const isLandingAtWork = (id: string) => {
        const file = fileById.get(id);
        const phase = file === undefined ? undefined : currentOf(file)?.phase;
        return quotaWaits.isWaiting(id) || (file !== undefined && file.status !== "ended" && phase !== undefined && !TURN_OVER_PHASES.has(phase));
      };
      const carriedKeys: string[] = [];
      const heldOf = (entry: LandingEntryFile) => {
        if (!isEntryHeld(entry, validated)) return false;
        const isCarriedOn = landingLinksNow.some((l) => pathKey(l.worktreePath) === pathKey(entry.path) && validated.has(entryKeyOf(l.worktreePath, l.sha)) && Date.parse(entry.readyAt) >= l.linkedAt.getTime() && isLandingAtWork(l.sessionId));
        if (!isCarriedOn) return true;
        const key = entryKeyOf(entry.path, entry.sha);
        validated.add(key);
        carriedKeys.push(key);
        return false;
      };
      const landedById = new Map<string, string>();
      for (const l of [...landingLinksNow].sort((a, b) => a.linkedAt.getTime() - b.linkedAt.getTime())) if (l.landedSessionId !== null) landedById.set(l.landedSessionId, l.sessionId);
      const readsByRepo = new Map<string, { entries: LandingEntryFile[]; skippedFiles: string[] }>();
      const readOf = (repo: string) => readsByRepo.get(repo) ?? readsByRepo.set(repo, landingReader.read(repo)).get(repo) ?? { entries: [], skippedFiles: [] };
      const entriesOf = (repo: string) => readOf(repo).entries;
      // sessions-live FR-105: the « Prêt » or « Échec » entry of the session's worktree, by its name.
      const worktreeEntryOf = (folder: string, projectId: string) => {
        const root = WORKTREE_ROOT.exec(folder.replace(/\\/g, "/"))?.[0];
        return root === undefined ? undefined : entriesOf(projectId).find((e) => e.worktree === lastSegment(root));
      };
      // `session` BR-75: the tickets of every base checkout, read once per list.
      const ticketOf = ticketLinks(projects.map((p) => mainRootOf(p.repo ?? p.root)));
      // `session` BR-117: the sessions whose work is not merged yet, an agent aside, open whatever its work (`dev-agent` BR-13).
      const allEntries = [...new Set(withRun.map(({ file }) => projectIdOf(file, projects)))].flatMap(entriesOf);
      const works = await saveWorks((kept) => withEntries(kept, allEntries, sessions, (id) => landingOfId.has(id), (id) => ticketOf.get(id)?.sessionId === id));
      const pendingWorks = createPendingWorks({
        files: fileById,
        entries: allEntries,
        works,
        tickets: ticketOf,
        mergedIds: await mergedSteps([...ticketOf.keys()]),
        isOnBase: (file, commits) => {
          const root = mainRootOf(projectIdOf(file, projects));
          const ref = baseRefOf(root, projects);
          return onBase.isWorkOnBase(root, ref === "HEAD" ? "main" : ref.slice("refs/heads/".length), file.sessionId, commits);
        },
        isInWorktree: (file) => worktreeNameOf(file.root) !== null,
        isJobDone: (file) => currentOf(file)?.phase === "job-done",
        isAtWork: isLandingAtWork,
      });
      const pendingIds = new Set<string>();
      const followable = withRun.filter(({ file: { sessionId }, current }) => byId.get(sessionId)?.runId !== current.id && sessionId !== bugMonitorId && !devAgentIds.has(sessionId));
      for (let i = 0; i < followable.length; i += GIT_PARALLEL) {
        await Promise.all(
          followable.slice(i, i + GIT_PARALLEL).map(async ({ file, current }) => {
            const stop = stopOf.get(file.sessionId);
            if (await pendingWorks.isPending(file, stop !== undefined && isStoppedOn(stop, current.id) && stop.reason === null && !stop.isBeforeReply)) pendingIds.add(file.sessionId);
          }),
        );
      }
      const readyPaths = [...new Set(sessions.flatMap((f) => { const e = worktreeEntryOf(f.root, projectIdOf(f, projects)); return e?.status === "ready" ? [e.path] : []; }))];
      const entryTests = await testQueue.entryTests(readyPaths);
      // Launched for its merge, its entry « Prêt » until that landing reaches it.
      const isBeingLanded = (entry: LandingEntryFile) => landingLinksNow.some((l) => pathKey(l.worktreePath) === pathKey(entry.path) && sameCommit(l.sha, entry.sha) && isLandingAtWork(l.sessionId));
      const landingEntryOf = (folder: string, projectId: string): Session["landingEntry"] => {
        const entry = worktreeEntryOf(folder, projectId);
        if (entry === undefined || entry.status === "landing") return null;
        const test = entryTests.get(pathKey(entry.path));
        return { worktree: entry.worktree, status: entry.status, isHeld: heldOf(entry), sha: entry.sha, review: entry.review, isReviewUnreadable: entry.isReviewUnreadable, isInGuidedReview: guidedHolds.has(pathKey(entry.path)), isAwaitingTest: test?.isAwaiting === true && !isBeingLanded(entry), untestedMigrations: test?.untestedMigrations ?? [] };
      };
      // `session` BR-93: the review of the run « Job done » shows, its points its worktree's entry's (`project` BR-20).
      const reviewOf = (session: Pick<Session, "id" | "runId" | "state" | "folder" | "projectId">): Session["review"] => {
        if (session.state !== "job-done") return null;
        const file = fileOf.get(session.id);
        const run = file === undefined ? undefined : [...(file.current ? [file.current] : []), ...file.runs].find((r) => r.id === session.runId);
        if (run?.review == null) return null;
        const pass = reviewState.passes[session.id];
        return {
          kind: run.review.kind,
          reason: run.review.reason,
          points: worktreeEntryOf(session.folder, session.projectId)?.review?.points ?? [],
          isValidated: validated.has(runKeyOf(session.id, session.runId)),
          pass: 1 + (pass?.count ?? 0),
          reviewedSha: pass?.reviewedSha ?? null,
        };
      };
      const guidedReviewOf = (session: Pick<Session, "id" | "state" | "isArchived" | "folder" | "runs">): Session["guidedReview"] => {
        const file = fileOf.get(session.id);
        const current = file === undefined ? null : currentOf(file);
        if (file === undefined || current === null || session.isArchived) return null;
        const mark = guidedMarkOf(file, current);
        const readings = readingsOf.get(session.id) ?? [];
        // `session` BR-110, BR-111: a launched review stands in for the marks made before it, or before its corrections were
        // sent, never for one its session came to since, whose list starts at the same checkout.
        const row = launchedOf.get(session.id);
        const isMarkedSince = mark !== null && (row === undefined || Date.parse(mark.at) > (row.sentAt ?? row.launchedAt).getTime());
        const ownRoot = row?.commitRead === null && row.root !== null ? row.root : session.folder;
        if (mark?.step === "open" && isMarkedSince) return guidedReviews.viewOf(mark, ownRoot, session.state === "turn-ended", readings);
        const list = launchedLists.get(session.id);
        if (row === undefined || list === undefined || (row.state === "sent" && (isMarkedSince || isCorrected(session, row)))) return null;
        // It waits whatever way the turn ended, on any later run too (a message the person sent meanwhile).
        // Nor while its corrections are on their way, or may be.
        const isTurnOver = row.attempt?.isPending !== true && session.state !== "awaiting-commit" && REPLY_STATES.has(session.state);
        return guidedReviews.viewOf({ list, at: row.launchedAt.toISOString() }, row.commitRead === null ? row.root : null, isTurnOver, readings, true);
      };
      const baseByRoot = new Map<string, LandingBase>();
      // `project` BR-64: read apart, through git, for the checkouts on a branch under test.
      for (const root of new Set(landingLinksNow.length === 0 ? [] : projects.map((p) => mainRootOf(p.repo ?? p.root)))) if (landed.refOf(root, root) !== null) baseByRoot.set(root, await landed.landingBase(root));
      const linkOfLanding = new Map(landingLinksNow.map((l) => [l.sessionId, l]));
      // `session` BR-56: a session a release train landed takes its own entry's row, not the train's first.
      const linkOfLanded = new Map([...landingLinksNow].sort((a, b) => a.linkedAt.getTime() - b.linkedAt.getTime()).flatMap((l) => (l.landedSessionId === null ? [] : [[l.landedSessionId, l] as const])));
      const landingVersionOfSession = (session: { id: string; projectId: string }): Session["landingVersion"] => {
        const link = landingOfId.has(session.id) ? linkOfLanding.get(session.id) : linkOfLanded.get(session.id);
        if (link === undefined) return null;
        const root = mainRootOf(session.projectId);
        const base = baseByRoot.get(root) ?? baseByRoot.set(root, readLandingBase(root)).get(root);
        const isLive = entriesOf(session.projectId).some((e) => e.worktree === link.worktree && e.status !== "failed");
        return base === undefined ? null : landingVersionOf(base, link.changelog, isLive);
      };
      // sessions-live FR-156, FR-158: a landing's worktrees and release, from its rows, the project's entries and every
      // run's commits of the landing session; a row recorded before its subject takes the commit of the session landed.
      const fileOf = new Map(sessions.map((f) => [f.sessionId, f]));
      const commitsOfFile = (id: string | null) => {
        const f = id === null ? undefined : fileOf.get(id);
        return f === undefined ? [] : [...f.runs, ...(f.current ? [f.current] : [])].flatMap((r) => r.commits ?? []);
      };
      const rowsBySession = new Map<string, SessionLanding[]>();
      for (const l of [...landingLinksNow].sort((a, b) => a.linkedAt.getTime() - b.linkedAt.getTime())) rowsBySession.set(l.sessionId, [...(rowsBySession.get(l.sessionId) ?? []), l]);
      const rowsOfLanding = (id: string) => rowsBySession.get(id) ?? [];
      const subjectOf = (row: SessionLanding) => commitsOfFile(row.landedSessionId).find((c) => sameCommit(c.sha, row.sha))?.subject ?? null;
      // `session` BR-56: each landing session's commits on its project's base branch, read from git, the export recording
      // only some of a train's.
      const landedCommits = new Map<string, { sha: string; subject: string; at: string }[]>();
      // `session` BR-63: each landing's base branch commits, so that a work's own commit there reads it merged.
      const baseShasOf = new Map<string, string[]>();
      const landings = [...rowsBySession].flatMap(([id, rows]) => {
        const file = fileOf.get(id);
        const first = rows[0];
        return file === undefined || first === undefined ? [] : [{ id, rows, file, projectId: projectIdOf(file, projects), start: first.linkedAt }];
      });
      await Promise.all(
        landings.map(async ({ id, rows, file, projectId, start }) => {
          const root = mainRootOf(projectId);
          const ref = baseRefOf(root, projects);
          const { entries } = readOf(projectId);
          const subjects = rows.map((row) => entries.find((e) => e.worktree === row.worktree)?.subject ?? row.subject ?? subjectOf(row));
          // The window ends at the session's last write, or at the project's next landing (a landing resumed later).
          const next = landings.filter((l) => l.projectId === projectId && l.start > start).reduce<number>((min, l) => Math.min(min, l.start.getTime()), Infinity);
          const end = new Date(Math.min(Date.parse(file.writtenAt), next - 1));
          const log = await baseLogOf(root, ref, Date.parse(file.writtenAt));
          baseShasOf.set(id, log.map((c) => c.sha));
          landedCommits.set(id, landedCommitsOf(subjects, log, start, end));
        }),
      );
      // The landed commits, oldest first, then the recorded ones they do not hold, nor stand for (a squash reset and redone).
      const withLanded = <C extends { sha: string; subject: string }>(id: string, recorded: C[]) => {
        const landed = landedCommits.get(id) ?? [];
        return [...landed, ...recorded.filter((r) => !landed.some((c) => sameCommit(r.sha, c.sha) || c.subject === r.subject))];
      };
      const landingOf = (session: Pick<Session, "id" | "projectId" | "isArchived" | "isClosed" | "pendingWork" | "state" | "commits">): Pick<Session, "landingWorks" | "landingRelease" | "commits"> => {
        const rows = rowsOfLanding(session.id);
        if (rows.length === 0) return { landingWorks: [], landingRelease: null, commits: session.commits };
        const isRunning = isLive(session) && session.state !== "job-done" && session.state !== "stopped" && session.state !== "turn-ended";
        const { entries, skippedFiles } = readOf(session.projectId);
        const { works, release } = landingWorksOf(rows, entries, withLanded(session.id, commitsOfFile(session.id)), { isRunning, isAwaitingAnswer: session.state === "awaiting-answer", isOnBase: (sha) => (baseShasOf.get(session.id) ?? []).some((b) => sameCommit(b, sha)) }, subjectOf, skippedFiles);
        return { landingWorks: works, landingRelease: release, commits: withLanded(session.id, session.commits).map(({ sha, subject }) => ({ sha, subject })) };
      };
      const titleOfSession = (session: ListedSession): string => {
        const file = fileOf.get(session.id);
        const current = file === undefined ? null : currentOf(file);
        const firstRun = file === undefined || current === null ? undefined : firstRequestRunOf(file, current);
        const launchRequest = orchestratorRequestOf.get(session.id) ?? null;
        const request =
          launchRequest !== null ? { text: launchRequest, isImage: false }
          : firstRun !== undefined ? { text: cleanRequest(firstRun.request ?? "").text, isImage: imageRequestRunIds.has(firstRun.id) }
          : { text: session.request, isImage: session.isRequestImage };
        const blueprintName = file === undefined || current === null ? undefined : mainRunsOf(file, current).find((r) => r.blueprint)?.blueprint;
        const blueprint = blueprintName == null ? null : (projects.filter((p) => (p.repo ?? p.root) === session.projectId).flatMap((p) => p.blueprints).find((b) => b.name === blueprintName)?.title ?? null);
        return titleOf({
          name: nameOf.get(session.id) ?? null,
          ticket: ticketOf.get(session.id) ?? null,
          landing: landingOfId.has(session.id) ? (landingTitleOf(request.text) ?? landingTitleOf(session.request)) : null,
          blueprint,
          request,
        });
      };
      const isCliOn = await appSettings.isCliLaunch();
      // `dev-agent` BR-13: an agent's `claude --bg` process ends between turns; its session stays open until archived.
      const isClosedOf = (session: Pick<Session, "id" | "isClosed" | "isArchived">) => session.isClosed && (session.isArchived || (session.id !== bugMonitorId && !devAgentIds.has(session.id)));
      // `session` BR-70: the own state of each session shown as resuming, which its parent's still follows (BR-44, BR-48).
      const resumingStates = new Map<string, Session["state"]>();
      const ownStateOf = (s: Session) => resumingStates.get(s.id) ?? s.state;
      // `session` BR-70: a session a reply stops and resumes is open and « En cours » until its run moves on; not one archived,
      // held elsewhere or waiting on the person (`replyBlock`), stopped by a later stop, nor one whose run the export wrote
      // since the resume. A reply's copy is a failed reply.
      const shownResuming = (session: ListedSession, run?: ExportRun): ListedSession => {
        const replied = repliedRuns[session.id];
        const stop = stopOf.get(session.id);
        if (replied === undefined || replied.isCopy || !isRepliedTo(replied, session.runId, run?.usage?.prompts)) return session;
        if (session.replyBlock !== "replied" && session.replyBlock !== "working") return session;
        if (stop !== undefined && isStoppedOn(stop, session.runId) && !stop.isBeforeReply && stop.stoppedAt.getTime() > replied.at) return session;
        if (!resumingNow.has(session.id) && run !== undefined && Date.parse(run.updatedAt) > replied.at) return session;
        resumingStates.set(session.id, session.state);
        return { ...session, state: "working", isClosed: false, pendingWork: session.pendingWork === null ? null : "open", isStopped: false, question: null, pendingCommit: null, blockers: session.blockers.filter((b) => b !== "question" && b !== "pending-commit") };
      };
      const quotaWaitOf = await quotaWaits.reader();
      // The ticket of a branch under test, by the sessions of its worktree, one not landed first (as « File de test » finds it).
      const instanceWaitOf = instanceWaits.reader((repo, branch) => {
        const entry = entriesOf(repo).find((e) => e.branch === branch);
        if (entry === undefined) return null;
        const tickets = [...ticketOf].flatMap(([id, link]) => (worktreeKeyOf(fileOf.get(id)?.root ?? "") === pathKey(entry.path) ? [link] : []));
        return (tickets.find((t) => !t.isLanded) ?? tickets[0])?.id ?? null;
      });
      // `session` BR-54: the CLI mode comes right after the archive; a reply under way keeps its own reason (BR-70).
      const replyBlockNow = (session: ListedSession) => (isCliOn || session.replyBlock === "archived" || resumingStates.has(session.id) ? session.replyBlock : "cli_off");
      const withNote = (read: ListedSession, run?: ExportRun): Session => {
        // `session` BR-116: at work until its reset, for all that follows from its state.
        const quotaWait = run === undefined ? null : quotaWaitOf({ ...read, isClosed: isClosedOf(read), replyBlock: replyBlockNow(read) }, run.updatedAt);
        // `session` BR-118: at work, or asking the person, while it waits for the instance.
        const instanceWait = instanceWaitOf({ ...read, isClosed: isClosedOf(read) });
        const session: ListedSession = quotaWait !== null ? { ...read, state: "working" } : instanceWait !== null ? { ...read, state: stateOfWait(instanceWait) } : read;
        const guidedReview = guidedReviewOf(session);
        return {
          ...session,
          guidedReview,
          // Filled once every session's state is known (`offered`).
          guidedLaunch: null,
          launchedReview: null,
          hasEnded: false,
          isClosed: isClosedOf(session),
          quotaWait,
          instanceWait,
          replyBlock: replyBlockNow(session),
          ...launchRequestOf(session.id),
          slot: slotOf(session.folder, session.projectId, runsOf),
          worktreeState: worktreeStateOf(session.folder, worktreesOf(session.projectId)),
          note: noteOf.get(session.id) ?? null,
          name: nameOf.get(session.id) ?? null,
          title: titleOfSession(session),
          // `session` BR-38: a monitor, past or current, has no parent, a link recorded before `dev-agent` BR-08's fix (under the dev agent) ignored.
          // sessions-live FR-156: a landing shows under its parent only when that is a dev agent, else a root of the list, its
          // launcher's link (`session_parents`) still routing its events (BR-41).
          // sessions-live FR-160: a research with no parent of its own shows under the earlier research it follows.
          parentId: monitorIds.has(session.id) || (landingOfId.has(session.id) && !devAgentIds.has(parentOf.get(session.id) ?? "")) ? null : (parentOf.get(session.id) ?? follows.get(session.id) ?? null),
          isOrchestrator: orchestratorRequestOf.has(session.id),
          isBugMonitor: session.id === bugMonitorId,
          isDevAgent: devAgentIds.has(session.id),
          isResearch: taskIds.research.has(session.id),
          isRecette: taskIds.recette.has(session.id),
          isIterating: isIterating(session),
          researchFollows: follows.get(session.id) ?? null,
          researchFollowedBy: followedBy.get(session.id) ?? null,
          pendingProposals: taskIds.proposals.get(session.id)?.length ?? 0,
          researchQuestion: researchQuestionOf(taskIds.answered?.get(session.id)),
          // `session` BR-61: read while every key it holds is marked read, so that a later wait, run or proposal is unread.
          attention: attentionOf(attentionKeysOf({ ...session, guidedReview, isClosed: isClosedOf(session), isResearch: taskIds.research.has(session.id) }, taskIds.proposals.get(session.id) ?? []), reads),
          autoCompactWindow: autoCompactWindows.get(session.model ?? "") ?? null,
          isLanding: landingOfId.has(session.id),
          landingOf: landingOfId.get(session.id) ?? null,
          landedBy: landedById.get(session.id) ?? null,
          landingEntry: landingEntryOf(session.folder, session.projectId),
          review: reviewOf(session),
          landingVersion: landingVersionOfSession(session),
          ...landingOf(session),
        };
      };
      const linkOfId = await linksOf(new Set(withRun.map(({ file }) => file.sessionId)));
      // `session` BR-35: a launch leaves once the export or a running process names its session, or after an hour.
      const named = new Set([...withRun.map(({ file }) => file.sessionId), ...outside.map((o) => o.status.sessionId)]);
      const allLaunches = await launches.list();
      const isGone = (l: SessionLaunch) => named.has(l.sessionId) || !isLaunchLive(l, now);
      await launches.removeMany(allLaunches.filter(isGone).map((l) => l.sessionId));
      const launched = allLaunches.filter((l) => !isGone(l)).map((l) => toLaunchedSession(l, projects, now));
      const exportIds = withRun.map(({ file }) => projectIdOf(file, projects));
      const exportProjects = new Set(exportIds);
      const outsideGit = new Map(outside.filter((o) => !exportProjects.has(projectIdOfOutside(o))).map((o) => [projectIdOfOutside(o), o.git]));
      // `session` BR-30, BR-33: a wait Selo Ops answered no longer waits, though its hook has not swept it yet.
      const isOver = (w: PendingFile, file: SessionFile) => isPassed(w, file) || isHookGone(w, processStartedAt.get(file.sessionId)) || waitFiles.hasAnswer(w.stamp);
      const liveOf = new Map(withRun.map(({ file }) => [file.sessionId, (pendingOf.get(file.sessionId) ?? []).filter((w) => !isOver(w, file))]));
      const isQuestion = (w: PendingFile) => w.kind === "question";
      // A question wait last read in this run whose file is gone, its deadline passed, Selo Ops never answering it: its hook gave up.
      const isGivenUp = (w: PendingFile, file: SessionFile, onFile: Set<string>) =>
        !onFile.has(w.stamp) && w.waiting && w.waitUntil != null && Date.parse(w.waitUntil) <= now && !isOver(w, file);
      // Beside the waits on file, those their hook gave up on, read-only.
      const waitsOf = (file: SessionFile, current: ExportRun) => {
        const live = liveOf.get(file.sessionId) ?? [];
        const kept = lastQuestions.get(file.sessionId);
        if (kept?.runId !== current.id) return live;
        const onFile = new Set(live.map((w) => w.stamp));
        const givenUp = kept.waits.filter((w) => isGivenUp(w, file, onFile)).map((w) => ({ ...w, waiting: false }));
        return [...givenUp, ...live].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
      };
      // `session` BR-44: a child archived at work holds its parent no more.
      const childrenEnds = new Map<string, number>();
      for (const { file, current } of withRun) {
        const link = parentLinks.find((p) => p.sessionId === file.sessionId);
        if (link?.how !== "named" || monitorIds.has(file.sessionId)) continue;
        const archive = byId.get(file.sessionId);
        const end = Math.min(workEndOf(file, current), archive?.runId === current.id ? archive.archivedAt.getTime() : Infinity);
        childrenEnds.set(link.parentId, Math.max(end, childrenEnds.get(link.parentId) ?? 0));
      }
      const exportSession = ({ file, current }: (typeof withRun)[number], isRelayAnswered = false) =>
        withNote(shownResuming(toSession(
            { ...file, touchedFiles: filesOf(file) },
            current,
            byId.get(file.sessionId),
            landedStopOf(stopOf.get(file.sessionId), linkOfLanded.get(file.sessionId)?.linkedAt, current.phase),
            linkOfId.get(file.sessionId),
            projects,
            transcriptStarts.get(file.sessionId),
            contextTokens.get(file.sessionId),
            workedTimes.get(file.sessionId),
            permissionWaits.get(file.sessionId),
            answerWaits.has(file.sessionId),
            idleSince.get(file.sessionId),
            imageRequestRunIds,
            {
              isHeld: heldElsewhere.has(file.sessionId),
              // A reply kept as the run's « Action suivante » holds the run too (sessions-live FR-89).
              isReplied: isRepliedTo(repliedRuns[file.sessionId], current.id, current.usage?.prompts) || (launchedNextOf.get(file.sessionId) ?? []).some((l) => l.runId === current.id && l.place === "here"),
            },
            waitsOf(file, current),
            now,
            inBackground.has(file.sessionId),
            launchedNextOf.get(file.sessionId) ?? [],
            file.sessionId === bugMonitorId || devAgentIds.has(file.sessionId),
            childrenEnds.get(file.sessionId) ?? null,
            isRelayAnswered,
            // `project` BR-57: a worktree freed for a test is made again by the reply.
            () => existsSync(file.root) || worktreeEntryOf(file.root, projectIdOf(file, projects))?.freedAt != null,
            pendingIds.has(file.sessionId),
          ), current), current);
      const firstListed: Session[] = [
        ...withRun.map((r) => exportSession(r)),
        ...outside.map((o) => withNote(shownResuming(toOutsideSession(o, byId.get(o.status.sessionId), stopOf.get(o.status.sessionId), isRepliedTo(repliedRuns[o.status.sessionId], runIdOf(o)))))),
        ...launched.map((l) => withNote(l)),
      ];
      // `session` BR-48: an orchestrator asking about its children's waits, each of them answered since, ends its turn.
      const relays = relaysSchema.safeParse(await appSettings.read(RELAYS_KEY)).data ?? {};
      const waitingIds = new Set(firstListed.filter((s) => isLive(s) && RELAYED_STATES.has(ownStateOf(s))).map((s) => s.id));
      const isAnswered = (id: string) => {
        const children = relays[id] ?? [];
        return children.length > 0 && !children.some((child) => waitingIds.has(child));
      };
      // `session` BR-95: the question wait an orchestrator's events turn holds itself (BR-31), seen held while a child it
      // relayed still waited, is answered by Selo Ops once every one of them is answered elsewhere, so that the person never
      // answers it a second time; a subagent's, or one asked after its children were answered, is left.
      const liveStamps = new Set<string>();
      for (const { file, current } of withRun) {
        const live = liveOf.get(file.sessionId) ?? [];
        live.forEach((w) => liveStamps.add(w.stamp));
        if ((relays[file.sessionId] ?? []).length === 0 || !cleanRequest(current.request ?? "").text.startsWith(EVENTS_TITLE)) continue;
        const since = Date.parse(current.since);
        const ownWaits = live.filter((w) => w.kind === "question" && !w.agentId && isHeld(w, now) && Date.parse(w.at) >= since);
        if (!isAnswered(file.sessionId)) {
          ownWaits.forEach((w) => relayingStamps.add(w.stamp));
          continue;
        }
        const relayedWaits = ownWaits.filter((w) => relayingStamps.has(w.stamp) || waitFiles.hasAnswer(w.stamp));
        if (relayedWaits.length === 0) continue;
        const childAnswers = (relays[file.sessionId] ?? []).flatMap((child): [string, [string, string | string[]][]][] => {
          const sent = sentAnswers.get(child);
          return sent !== undefined && sent.at >= since ? [[child, sent.answers]] : [];
        });
        // Checked and written with no await between them: the person's answer, or another read's, is never overwritten.
        for (const w of relayedWaits) {
          relayingStamps.delete(w.stamp);
          if (!waitFiles.hasAnswer(w.stamp)) waitFiles.write(relayAnswerOf(w, childAnswers));
        }
        liveOf.set(file.sessionId, live.filter((w) => !relayedWaits.includes(w)));
      }
      // A stamp no longer live (answered, gone, given up) is forgotten.
      for (const stamp of relayingStamps) if (!liveStamps.has(stamp)) relayingStamps.delete(stamp);
      const listed = firstListed.map((s, i) => (i < withRun.length && s.state === "awaiting-answer" && isAnswered(s.id) ? exportSession(withRun[i]!, true) : s));
      // `session` BR-30: the question waits on file join those kept in the run (two parallel calls' hooks give up apart);
      // with none on file, the kept ones go once shown and then no longer shown. Read again after the awaits above, so that
      // a stamp answered meanwhile (answerWait) is not written back.
      const nextQuestions: typeof lastQuestions = new Map();
      withRun.forEach(({ file, current }, i) => {
        const live = (liveOf.get(file.sessionId) ?? []).filter(isQuestion);
        const kept = lastQuestions.get(file.sessionId);
        const keptWaits = kept?.runId === current.id ? kept.waits.filter((w) => !waitFiles.hasAnswer(w.stamp)) : [];
        if (live.length > 0) {
          const byStamp = new Map([...keptWaits, ...live].map((w) => [w.stamp, w]));
          nextQuestions.set(file.sessionId, { runId: current.id, waits: [...byStamp.values()], isShown: false });
        } else if (kept !== undefined && keptWaits.length > 0) {
          const isShown = listed[i]!.waits.some((w) => w.kind === "question");
          if (isShown || !kept.isShown) nextQuestions.set(file.sessionId, { runId: current.id, waits: keptWaits, isShown: kept.isShown || isShown });
        }
      });
      lastQuestions = nextQuestions;
      // `session` BR-44: a parent whose named child still works reads « En cours »; only its state, `canReply` keeps its
      // own run's (BR-28) so that its children's events still reach it.
      const namedChildren = new Set(parentLinks.filter((p) => p.how === "named").map((p) => p.sessionId));
      // A landing holds the session whose launch named it, not the one it shows under (BR-47).
      const heldBy = new Set(listed.filter((s) => namedChildren.has(s.id) && isLive(s) && (ownStateOf(s) === "working" || ownStateOf(s) === "starting")).map((s) => (monitorIds.has(s.id) ? null : parentOf.get(s.id))));
      const isCarried = (s: Session) => !s.isClosed && (s.state === "turn-ended" || s.state === "job-done") && heldBy.has(s.id);
      // A session carried « En cours » asks nothing meanwhile (`session` BR-61).
      const carried = listed
        .map((s) => (isCarried(s) ? { ...s, state: "working" as const, attention: null } : s))
        .map((s) => (isSettled(s) ? s : { ...s, settledAt: null }));
      const followedSessions: Session[] = [];
      for (let i = 0; i < carried.length; i += GIT_PARALLEL) {
        followedSessions.push(...(await Promise.all(carried.slice(i, i + GIT_PARALLEL).map(async (s) => (s.isClosed || s.isArchived ? s : { ...s, commits: await followRewrite(s.folder, s.commits) })))));
      }
      // `session` BR-109: from the states as shown, a parent held « En cours » by its child included.
      const landedNow = new Map(followedSessions.map((s) => [s.id, s]));
      const basesOf = new Map<string, { ref: string; plugin: string | null; isThere: boolean }>();
      const baseOf = (root: string) => basesOf.get(root) ?? basesOf.set(root, { ref: baseRefOf(root, projects), plugin: guidedPlugin(root), isThere: existsSync(root) }).get(root)!;
      const offered = async (s: Session): Promise<Pick<Session, "guidedLaunch" | "launchedReview">> => {
        const file = fileOf.get(s.id);
        const run = file === undefined ? null : currentOf(file);
        const row = launchedOf.get(s.id);
        if (file === undefined || run === null) return { guidedLaunch: null, launchedReview: null };
        const mains = mainRunsOf(file, run);
        const root = mainRootOf(s.projectId);
        const base = baseOf(root);
        const isOnBase = s.worktreeState === null && (s.branch === null || base.ref === `refs/heads/${s.branch}` || (base.ref === "HEAD" && norm(s.folder) === norm(root)));
        const isJobDone = mains.some((r) => r.phase === "job-done");
        // BR-91: committed on the base branch by a run that builds, its job done; else landed.
        const isMergedWork = async () => (isOnBase ? isJobDone && [...file.runs, run].some((r) => (r.commits ?? []).length > 0 && !isFramingSkill(r.skill)) : await isLandedWork(s, file));
        const launchedReview: Session["launchedReview"] =
          row === undefined ? null : { state: row.state, failure: row.failure, detail: row.detail, fileCount: row.fileCount, isMerged: row.commitRead !== null || (await isMergedWork()), followUpId: row.followUpId, at: row.launchedAt.toISOString() };
        const none = { guidedLaunch: null, launchedReview };
        if (row !== undefined && row.state !== "failed" && !isReviewCarriedOn(row)) return none;
        if (s.isLanding || s.isDevAgent || monitorIds.has(s.id) || s.isResearch || s.isRecette || s.guidedReview !== null) return none;
        if (WORKING_STATES.has(s.state) || WAITING_STATES.has(s.state) || s.state === "awaiting-commit") return none;
        if (run.phase === "job-done" && run.review?.kind === "plan" && !validated.has(runKeyOf(s.id, run.id))) return none;
        if (recordedCommits(file).size === 0 || !s.touchedFiles.some((path) => isReviewable(path, [s.folder, root]))) return none;
        const isMerged = await isMergedWork();
        // « Arrêtée » counts as finished only over a turn that had ended.
        if (s.state === "stopped" && !isMerged && !(s.isStopped && (run.phase === "job-done" || run.phase === "turn-ended"))) return none;
        // A merged work's corrections go to a new session (BR-111): its own reply's reasons do not hold.
        // Its worktree freed for a test is made again at the launch (`project` BR-57).
        const test = entryTests.get(worktreeKeyOf(s.folder) ?? "");
        const isFreed = test?.isFreed === true;
        const replyBlock = isMerged || isOnBase ? (base.isThere ? null : "gone") : s.isArchived ? (isFreed || existsSync(s.folder) ? null : "gone") : s.replyBlock;
        const block: GuidedLaunchBlock | null =
          !isCliOn ? "cli_off"
          : !isMerged && s.worktreeState === "removed" && !isFreed ? "worktree_gone"
          : isLandingNow(s) ? "landing"
          : test?.isUnderTest === true ? "testing"
          : replyBlock === "held" || replyBlock === "replied" || replyBlock === "gone" ? replyBlock
          : !isGuidedPlugin(base.plugin) ? "plugin_old"
          : null;
        return { guidedLaunch: { block }, launchedReview };
      };
      // A landing of its worktree under way: its entry `landing`, or one of the works a landing session has yet to land.
      const isLandingNow = (s: Session) => {
        const worktree = worktreeNameOf(s.folder);
        if (worktree === null) return false;
        return entriesOf(s.projectId).some((e) => e.worktree === worktree && e.status === "landing")
          || followedSessions.some((l) => l.projectId === s.projectId && l.landingWorks.some((w) => w.worktree === worktree && (w.step === "waiting" || w.step === "merging" || w.step === "conflict")));
      };
      // Landed by Selo Ops, or, its worktree gone, by a landing it did not start: its last commit's subject on the base branch.
      const isLandedWork = async (s: Session, file: SessionFile) => {
        if (landedWorkOf(s, landedNow) !== null) return true;
        if (s.worktreeState !== "removed" || s.landingEntry !== null) return false;
        const last = [...recordedCommits(file)].pop();
        const root = mainRootOf(s.projectId);
        return last !== undefined && existsSync(join(root, ".git")) && (await baseLogOf(root, baseOf(root).ref)).some((c) => isSameWork(c, { sha: last[0], ...last[1] }));
      };
      const shownSessions: Session[] = [];
      // `session` BR-117: merged too as its landing session reads it (BR-63), of that same work.
      const isLandingMerged = (s: Session) => {
        const work = s.pendingWork === null ? null : landedWorkOf(s, landedNow);
        return work !== null && (works[s.id] === undefined || work.commit?.subject === works[s.id]?.subject);
      };
      for (const s of followedSessions) {
        const isMerged = isLandingMerged(s);
        if (isMerged) pendingWorks.newlyMerged.push(s.id);
        const file = fileOf.get(s.id);
        const phase = s.isStopped && file !== undefined ? currentOf(file)?.phase : s.state;
        shownSessions.push({ ...s, ...(isMerged ? { pendingWork: null, isClosed: s.pendingWork === "ended" } : {}), hasEnded: phase === "job-done" || phase === "turn-ended", ...(await offered(s)) });
      }
      if (pendingWorks.newlyMerged.length > 0) await saveWorks((kept) => withMerged(kept, pendingWorks.newlyMerged));
      quotaWaits.seen(shownSessions);
      instanceWaits.seen(shownSessions);
      if (carriedKeys.length > 0) await reviews.carry(carriedKeys).catch((error: unknown) => console.error("review validation not carried:", error instanceof Error ? error.message : error));
      return {
        sessions: shownSessions,
        projects: projectsOf([...exportIds, ...outside.map(projectIdOfOutside), ...launched.map((l) => l.projectId)], projects, outsideGit),
        plugins: installedPlugins.read(),
      };
    },

    // `session` BR-64: what `GET /v1/sessions` sends of the list: the open sessions and those archived within
    // « Archivées récentes » (`settings` BR-18), as rows, the older archived ones counted per project.
    async shown(list: SessionsResponse): Promise<SessionsList> {
      const isOlder = await olderThan();
      const olderCount = new Map<string, number>();
      for (const s of list.sessions) if (isOlder(s)) olderCount.set(s.projectId, (olderCount.get(s.projectId) ?? 0) + 1);
      return {
        ...list,
        sessions: list.sessions.filter((s) => !isOlder(s)).map(rowOf),
        olderArchived: [...olderCount].map(([projectId, count]) => ({ projectId, count })),
      };
    },

    // `session` BR-64: the archived sessions `shown` leaves out, read when « Archivées » is unfolded.
    async olderArchived(): Promise<SessionRow[]> {
      const isOlder = await olderThan();
      return (await service.list()).sessions.filter(isOlder).map(rowOf);
    },

    // `session` BR-64: one session whole, read while its detail shows.
    // shortcut: read from the whole list, the polls' shared one (`shared/reads.ts`).
    async one(id: string): Promise<Session> {
      const session = (await service.all()).sessions.find((s) => s.id === id);
      if (session === undefined) throw new NotFoundError("Session", id);
      return session;
    },

    // sessions-live FR-65: an open CLI session not stopped yet is stopped first; a failed stop archives nothing. A landing
    // session is never archived with the work it lands (FR-156).
    async archive(id: string): Promise<void> {
      const session = await findSession(id);
      // `session` BR-36: nothing to archive until the export holds the session.
      if (session.isLaunch === true) throw new ConflictError("launch_not_seen", "The export has not seen the launched session yet");
      await assertArchivable(id);
      const jobId = session.link?.jobId;
      if (stopRefusalOf(session, await stops.find(id)) === null && jobId != null) await stopNow(id, session.runId, jobId);
      await archives.save({ sessionId: id, runId: session.runId, archivedAt: clock.now(), archivedWith: null });
      await onArchived(id);
    },

    // sessions-live FR-71, `session` BR-28, BR-29: checked once, before its own stop turns the session « Arrêtée » until the resume goes.
    // `isInterrupt`: the queued messages sent now (sessions-live FR-151, `session` BR-59) also take a session at work in the
    // background, its job stopped first. `isResume`: Selo Ops' own message making it go on (BR-116, BR-118).
    async reply(id: string, { prompt, runId, isNextAction, attachments: attached = [] }: ReplyBody, { isInterrupt = false, isResume = false }: { isInterrupt?: boolean; isResume?: boolean } = {}): Promise<void> {
      // `session` BR-55: checked before anything stops the session.
      const references = attachments.referencesOf(attached);
      const resumePrompt = references.length === 0 ? prompt : `${prompt}\n\n${references.join(" ")}`;
      if (!(await appSettings.isCliLaunch())) throw new ConflictError("cli_launch_off", REPLY_REFUSALS.cli_launch_off);
      // `session` BR-26, BR-102: a stop under way is recorded only once Claude Code answers, while the export may already say
      // the session ended: a reply sent meanwhile would resume what the person stops.
      const refuseStopping = () => {
        if (stopping.has(id)) throw new ConflictError("already_stopped", STOP_REFUSALS.already_stopped);
      };
      refuseStopping();
      if (replying.has(id)) throw new ConflictError("reply_in_progress", REPLY_REFUSALS.reply_in_progress);
      replying.add(id);
      try {
        // A tick replies in the turn that read its list: the run checked below is the one of now.
        await nextTurn();
        const listed = (await service.all()).sessions.find((s) => s.id === id);
        // The list lifts the run's reply once its prompt shows (`isRepliedTo`): only then does a second one go.
        // A kept agent's successor with no run yet is not listed: its own reply's hold read directly.
        // A working run hides its reply's hold: an interrupt reads it from the reply's own time alone (shortcut: a reply
        // that went on in the same run holds it 2 minutes even once its prompt shows; read the run's prompts if it bites).
        const isWorking = isInterrupt && listed?.replyBlock === "working";
        const replied = (await readRepliedRuns())[id];
        if (replied?.runId === runId && (listed === undefined || isWorking ? isRepliedTo(replied, runId) : listed.replyBlock !== null)) throw new ConflictError("reply_in_progress", REPLY_REFUSALS.reply_in_progress);
        // `bug-monitor` BR-11, `dev-agent` BR-05: the monitor or a dev agent Claude Code went on in after a `/clear` gets its
        // events before its first run.
        const isKept =
          listed === undefined &&
          (id === (await bugMonitorIdOf(appSettings)) || (await devAgentIdsOf(appSettings)).has(id));
        const runlessRoot = isKept ? service.runlessRootOf(id) : null;
        const session = listed ?? (runlessRoot === null ? undefined : { runId: NO_RUN_YET, canReply: true, folder: runlessRoot });
        if (session === undefined) throw new NotFoundError("Session", id);
        if (session.runId !== runId) throw new ConflictError("run_changed", REPLY_REFUSALS.run_changed);
        // Read afresh: a session opened in the desktop app or a terminal since the list is refused, never stopped.
        // A status file started before the export's close is that close's leftover (as the list reads it).
        const file = opsExport.read().sessions.find((s) => s.sessionId === id);
        const closedAt = file?.status === "ended" ? Date.parse(file.writtenAt) : -Infinity;
        const live = outsideSessions.liveStatusesOf(id);
        if (live.some((status) => status.kind !== BACKGROUND_KIND && status.startedAt > closedAt)) throw new ConflictError("held_elsewhere", REPLY_REFUSALS.held_elsewhere);
        const running = live.find((status) => status.kind === BACKGROUND_KIND);
        if (!session.canReply && !(isWorking && running !== undefined)) throw new ConflictError("not_resumable", REPLY_REFUSALS.not_resumable);
        // `session` BR-113: before anything stops the session.
        if (!isKept && (listed === undefined || (!editsNoCode(listed) && !(await discussionFilter())(listed)))) await testQueue.assertCheckoutFree(session.folder, id);
        refuseStopping();
        resuming.set(id, { runId, at: clock.now().getTime(), isCopy: false });
        // A process still running would make Claude Code start a copy: Claude Code's own stop first, then its end awaited.
        if (running !== undefined) {
          // A monitor with no run yet is no session `findSession` finds: its link, written when it was followed (`bug-monitor` BR-11).
          const jobId = jobIdOf(running.jobId) ?? (listed === undefined ? (await links.list()).find((l) => l.sessionId === id)?.jobId : (await findSession(id)).link?.jobId) ?? null;
          if (jobId === null) throw new ConflictError("no_job_id", REPLY_REFUSALS.no_job_id);
          await stopAndWait(id, runId, jobId, true);
        }
        await testQueue.restoreFor(session.folder);
        let resumed;
        const repliedAt = clock.now().getTime();
        try {
          const cwd = file === undefined ? session.folder : resumeFolderOf(file.root, file.transcriptPath ?? outsideSessions.exportTranscript(file));
          resumed = await launcher.resume({ cwd, sessionId: id, prompt: resumePrompt });
        } catch (error) {
          throw toReplyAppError(error);
        }
        // An unknown session id (its job's state file unread) is no copy: the status file gives the new job id once seen.
        // A copy ends the run's replies and drops the reply's stop, so that a session is never resumed into copies again (BR-29).
        const isCopy = resumed.sessionId !== null && resumed.sessionId !== id;
        // The reply went whatever the record does: a failed write only lifts the guard early.
        await updateRepliedRuns((runs) => ({
          ...Object.fromEntries(Object.entries(runs).filter(([, r]) => r.isCopy || clock.now().getTime() - r.at < REPLY_LANDING_MS)),
          [id]: { runId, at: repliedAt, isCopy },
        })).catch((error: unknown) => console.error("reply guard not recorded:", error instanceof Error ? error.message : error));
        if (resumed.sessionId !== null && isCopy) {
          await stops.removeBeforeReply(id);
          throw new AppError(502, "reply_copy", resumed.sessionId);
        }
        // `session` BR-26, BR-102: the resume went, so a reply's stop, this one's or a failed one's, or the cut of its turn no
        // longer holds the session, even when the export goes on with the same run.
        await stops.removeBeforeReply(id);
        if (resumed.sessionId === id) await links.saveMany([{ sessionId: id, origin: "cli", jobId: jobIdOf(resumed.id), bridgeSessionId: null, desktopSessionId: null }]);
        // `session` BR-118: any other message leaves its place in the instance's queue; the reply went whatever the plugin says.
        if (!isResume && listed !== undefined) await instanceWaits.leave(listed).catch((error: unknown) => console.error(`session ${id}'s place on the instance not left:`, error instanceof Error ? error.message : error));
        // sessions-live FR-89: the run's « Action suivante » launched here; the reply went whatever the record does.
        if (isNextAction === true) {
          try {
            await nextLaunches.save({ sessionId: id, runId, command: prompt, place: "here", launchedAt: clock.now() });
          } catch (error) {
            console.error("next action reply not recorded:", error instanceof Error ? error.message : error);
          }
        }
      } finally {
        resuming.delete(id);
        replying.delete(id);
      }
    },

    // `bug-monitor` BR-10: the folder of a session whose export file holds no run yet, else null.
    runlessRootOf(id: string): string | null {
      const file = opsExport.read().sessions.find((s) => s.sessionId === id);
      return file !== undefined && currentOf(file) === null ? file.root : null;
    },

    // sessions-live FR-75, `session` BR-33: checked against the pending file as it is now, never the listed copy. Read,
    // checked and written with no await between them, so a second answer sent meanwhile finds the first one's file.
    answerWait(id: string, stamp: string, body: WaitAnswerBody): void {
      const wait = waitFiles.pending(stamp);
      if (wait === null || wait.stamp !== stamp || wait.sessionId !== id || !isHeld(wait, clock.now().getTime()) || waitFiles.hasAnswer(stamp)
        || isPassed(wait, opsExport.read().sessions.find((s) => s.sessionId === id))
        || isHookGone(wait, outsideSessions.liveStatusesOf(id).map((s) => s.startedAt).sort((a, b) => a - b)[0])) {
        throw new ConflictError("wait_resolved", "The wait is answered, gone, not held by its hook or past its deadline");
      }
      waitFiles.write(answerOf(wait, body));
      if ("answers" in body) sentAnswers.set(id, { at: clock.now().getTime(), answers: Object.entries(body.answers) });
      // Answered or released here: never shown again as a question its hook gave up on (`session` BR-30).
      const kept = lastQuestions.get(id);
      if (kept) lastQuestions.set(id, { ...kept, waits: kept.waits.filter((w) => w.stamp !== stamp) });
    },

    // sessions-live FR-153, `session` BR-61: « J'ai lu » on what the session asks of the person, kept by the keys it holds
    // now (sessions.attention.ts), of its waits only those the person saw (`seenStamps`), so that one come since stays
    // unread; nothing sent to the session nor written to the export, so that it still takes its answer.
    async readAttention(id: string, runId: string, seenStamps: readonly string[]): Promise<void> {
      const session = (await service.list()).sessions.find((s) => s.id === id);
      if (session === undefined) throw new NotFoundError("Session", id);
      if (session.runId !== runId) throw new ConflictError("run_changed", REPLY_REFUSALS.run_changed);
      const found = attentionKeysOf(session, (await tasks()).proposals.get(id) ?? []);
      if (found === null) throw new ConflictError("no_attention", "The session asks nothing of the person");
      // shortcut: a proposal come between the last refresh and the click is marked unseen, as before the one rule.
      const attention = found.store === "stamps" ? { ...found, keys: found.keys.filter((k) => seenStamps.includes(k)) } : found;
      if (attention.keys.length === 0) throw new ConflictError("attention_changed", "None of the session's waits is one shown");
      // shortcut: the latest READ_WAITS_MAX keys of each store kept, never pruned against the export; enough while what a
      // session asks gets answered within hours.
      await readStores[attention.store]((read) => [...read, ...attention.keys.filter((k) => !read.includes(k))].slice(-READ_WAITS_MAX));
    },

    async unarchive(id: string): Promise<void> {
      await findSession(id);
      // `session` BR-40: kept before the archive goes, so that no tick archives the run again in between.
      const unarchived = (await archives.list()).filter((a) => a.sessionId === id || a.archivedWith === id);
      await updateLeftListed(leaveListed(Object.fromEntries(unarchived.map((a) => [a.sessionId, a.runId]))));
      await archives.remove(id);
      // Migration path: the landings archived with it before they became roots (sessions-live FR-156) come back with it.
      await archives.removeArchivedWith(id);
    },

    // `session` BR-40: on the watch's tick, a child its parent named that is in « Job done », in a worktree, is archived as
    // « Archiver » does, stopped first, once the person consulted that run (sessions-live FR-111) and once its landing entry
    // went (« landing » reads as gone). Read from the list, never from what the watch saw, so that a restart loses none. A
    // run left listed is never archived: unarchived by the person, or its stop failed, logged, the tick going on with the
    // other children. An orchestrator, the only session with events queued (BR-41, BR-42), waits on its children: never
    // archived here, so that its queue is kept and sent; a child with named children not archived waits for them (an
    // « Action suivante » or embedded one, never archived here, holds none).
    async archiveDoneChildren(list: Session[], isMessaged: (id: string) => Promise<boolean>): Promise<void> {
      // Migration path: before this store an unarchive left no trace, so a child shown stopped may be one unarchived, stopped
      // by its archive: it stays listed. One whose archive stopped nothing (its process ended, or its landing had stopped it)
      // reads as one stuck by a restart, and is archived once more.
      await updateLeftListed((left) =>
        left.isSeeded ? left : { isSeeded: true, runs: { ...Object.fromEntries(list.filter((s) => s.isStopped && !s.isArchived && s.parentId !== null).map((s) => [s.id, s.runId])), ...left.runs } },
      );
      const eligibleOf = async (now: Session[]) => {
        // A child Selo Ops stopped (BR-26) left « Job done » for « Arrêtée » on that same run: it waits on as in « Job done ».
        // One whose review waits (BR-93) stays, so that the person still validates it; one outside a worktree (on the base
        // branch, or any checkout not a worktree) stays until « Archiver », its work landed by no entry whose end would say so.
        const { runs: leftListed } = await updateLeftListed((left) => left);
        const done = now.filter((s) => (s.state === "job-done" || (s.state === "stopped" && s.isStopped)) && !s.isArchived && s.parentId !== null && !s.isOrchestrator && s.worktreeState !== null && s.landingEntry === null && s.pendingWork === null && !isReviewPending(s) && (s.launchedReview === null || (s.launchedReview.state === "sent" && s.launchedReview.isMerged)) && leftListed[s.id] !== s.runId);
        if (done.length === 0) return [];
        const consulted = new Map((await consultations.list()).map((c) => [c.sessionId, c.runId]));
        const waiting = done.filter((s) => consulted.get(s.id) === s.runId);
        if (waiting.length === 0) return [];
        const { namedIds, openParents } = await namedChildrenOf(now);
        return waiting.filter((s) => namedIds.has(s.id) && !openParents.has(s.id));
      };
      await archiveByItself(list, eligibleOf, isMessaged);
    },

    // `session` BR-119: on the watch's tick, after the children done, the merged sessions `mergedOf` gives of a list; a run
    // left listed never, as BR-40.
    async archiveMerged(list: Session[], mergedOf: (list: Session[]) => Promise<Session[]>, isMessaged: (id: string) => Promise<boolean>): Promise<void> {
      const eligibleOf = async (now: Session[]) => {
        const merged = await mergedOf(now);
        if (merged.length === 0) return [];
        const { runs: leftListed } = await updateLeftListed((left) => left);
        const { openParents } = await namedChildrenOf(now);
        return merged.filter((s) => leftListed[s.id] !== s.runId && !openParents.has(s.id));
      };
      await archiveByItself(list, eligibleOf, isMessaged);
    },

    // sessions-live FR-111, `session` BR-40: the person left the detail of a session that showed this run in « Job done ».
    async consult(id: string, runId: string): Promise<void> {
      await findSession(id);
      await consultations.save({ sessionId: id, runId, consultedAt: clock.now() });
    },

    // sessions-live FR-64, `session` BR-26: a CLI session, open, not stopped yet, whose job id is known.
    async stop(id: string, reason: typeof LANDING_STOP | null = null): Promise<void> {
      // A tick or a landing stops in the turn that read its list: checked on the session as it is now.
      await nextTurn();
      const session = await findSession(id);
      const refusal = stopRefusalOf(session, await stops.find(id));
      const jobId = session.link?.jobId;
      if (refusal !== null || jobId == null) throw new ConflictError(refusal ?? "no_job_id", STOP_REFUSALS[refusal ?? "no_job_id"]);
      await stopNow(id, session.runId, jobId, false, reason);
      // `session` BR-35: a launch stopped leaves the list.
      if (session.isLaunch === true) await launches.removeMany([id]);
    },

    // sessions-live FR-236, `session` BR-102: the turn of a session of the export at work in the background cut, the
    // session left waiting for the person's message; a launch or a session outside selo would leave the list with its process.
    async stopTurn(id: string): Promise<void> {
      const listed = (await service.all()).sessions.find((s) => s.id === id);
      if (listed === undefined) throw new NotFoundError("Session", id);
      // Checked again right before the stop: a reply may start while the list and the job are read.
      const refuseReplying = () => {
        if (replying.has(id)) throw new ConflictError("reply_in_progress", REPLY_REFUSALS.reply_in_progress);
      };
      refuseReplying();
      if (listed.flow === "launch" || listed.isOutsideSelo || listed.replyBlock !== "working" || !listed.isInBackground) throw new ConflictError("no_turn", STOP_REFUSALS.no_turn);
      const jobId = (await findSession(id)).link?.jobId;
      if (jobId == null) throw new ConflictError("no_job_id", STOP_REFUSALS.no_job_id);
      refuseReplying();
      // No reply before the process ended: it would start a copy.
      replying.add(id);
      try {
        await stopAndWait(id, listed.runId, jobId, false, TURN_STOP);
      } finally {
        replying.delete(id);
      }
    },

    // `session` BR-26: a landing launched (BR-47, BR-56) stops the CLI sessions of its worktrees whose turn ended, so that
    // no process of theirs still holds a worktree when the landing removes it; a session at work or waiting is left as it
    // is, and a failed stop is logged, never failing the landing.
    async stopInWorktrees(paths: string[]): Promise<void> {
      const roots = new Set(paths.map(pathKey));
      for (const s of (await service.all()).sessions) {
        const root = WORKTREE_ROOT.exec(s.folder.replace(/\\/g, "/"))?.[0];
        if (root === undefined || !roots.has(pathKey(root)) || !s.canStop || (s.state !== "job-done" && s.state !== "turn-ended")) continue;
        await service.stop(s.id, LANDING_STOP).catch((error: unknown) => console.error(`session ${s.id} not stopped for its landing:`, error instanceof AppError ? `${error.code} ${error.message}` : error));
      }
    },

    // sessions-live FR-41: the earlier main runs' history, each with the subagents started before the next main run.
    async trails(id: string): Promise<SessionTrails> {
      const { sessions, imageRequestRunIds } = opsExport.read();
      const file = sessions.find((s) => s.sessionId === id);
      const current = file && currentOf(file);
      if (!file || !current) throw new NotFoundError("Session", id);
      const mainRuns = mainRunsOf(file, current);
      return {
        runs: mainRuns.flatMap((r, i) => {
          if (r === current) return [];
          const request = cleanRequest(r.request ?? "");
          const from = Date.parse(r.since);
          const next = mainRuns[i + 1];
          const until = next ? Date.parse(next.since) : Infinity;
          return [
            {
              since: r.since,
              request: request.text,
              isRequestCut: request.isCut,
              isRequestImage: imageRequestRunIds.has(r.id),
              mode: r.mode ?? null,
              trail: r.trail,
              isTrailCut: r.trailCut ?? false,
              subagents: file.runs.filter((a) => a.agentId && Date.parse(a.since) >= from && Date.parse(a.since) < until).map(toSubagent),
            },
          ];
        }),
      };
    },

    // `session` BR-01: each of the session's files' (BR-82) status and lines, over its recorded commits, then its uncommitted part.
    // sessions-live FR-217: `since`, the commit the person reviewed: its tree against the working tree, since each pass
    // re-squashes a worktree's branch (the commits after it would hold the whole work); a commit not recorded or gone
    // reads unavailable, so that no « depuis ta review » shows.
    async fileSummary(id: string, since?: string): Promise<FileSummary> {
      const session = opsExport.read().sessions.find((s) => s.sessionId === id);
      if (!session) throw new NotFoundError("Session", id);
      if (!(await git.isCheckout(session.root))) return { isAvailable: false, files: [] };
      const touched = (await sessionFiles([session], true))(session);
      const shas = [...recordedCommits(session).keys()];
      if (since !== undefined) {
        const reviewed = shas.find((sha) => sameCommit(sha, since));
        if (reviewed === undefined || (await git.commitStats(session.root, reviewed, touched)) === null) return { isAvailable: false, files: [] };
        const changed = await git.uncommittedStats(session.root, touched, reviewed);
        return { isAvailable: true, files: touched.map((file) => summarize(file, [changed], [])) };
      }
      const parts: FileStat[][] = [];
      for (let i = 0; i < shas.length; i += GIT_PARALLEL) {
        const read = await Promise.all(shas.slice(i, i + GIT_PARALLEL).map((sha) => git.commitStats(session.root, sha, touched)));
        for (const stats of read) if (stats) parts.push(stats);
      }
      const uncommitted = await git.uncommittedStats(session.root, touched);
      return { isAvailable: true, files: touched.map((file) => summarize(file, [...parts, uncommitted], uncommitted)) };
    },

    // `session` BR-01: only one of the session's files (BR-82), only commits the export recorded, so nothing the caller
    // sends reaches git but a path and a sha it already holds.
    async fileDiff(id: string, file: string): Promise<FileDiff> {
      const session = opsExport.read().sessions.find((s) => s.sessionId === id);
      if (!session) throw new NotFoundError("Session", id);
      if (!(await git.isCheckout(session.root))) return { file, isAvailable: false, commits: [], uncommitted: null };
      if (!(await sessionFiles([session], true))(session).includes(file)) throw new NotFoundError("Session file", file);
      const commits = recordedCommits(session);
      // A few git processes at once: a long session's commits neither queue for minutes nor flood the machine.
      const entries = [...commits];
      const texts: Awaited<ReturnType<GitDiffReader["commitDiff"]>>[] = [];
      for (let i = 0; i < entries.length; i += GIT_PARALLEL) {
        texts.push(...(await Promise.all(entries.slice(i, i + GIT_PARALLEL).map(([sha]) => git.commitDiff(session.root, sha, file)))));
      }
      const parts = entries.flatMap(([sha, { subject }], i): FileDiff["commits"] => {
        const text = texts[i];
        if (text === null || text === undefined) return [{ sha, subject, diff: null, isCut: false }];
        return text.diff === "" ? [] : [{ sha, subject, ...text }];
      });
      return { file, isAvailable: true, commits: parts, uncommitted: await git.uncommittedDiff(session.root, file) };
    },

    // `session` BR-111: the session that took a launched review's corrections: one whose run asks for the list file since, or
    // that works in the worktree made for them; null when none shows.
    correctingSession({ file, since, worktree, reviewedId }: { file: string; since: string; worktree: string | null; reviewedId: string }): string | null {
      // The export cuts the request at 200 characters.
      const asked = `guided ${file}:`.slice(0, 190);
      const key = worktree === null ? null : worktreeKeyOf(worktree);
      const isAsked = (run: ExportRun) => Date.parse(run.since) >= Date.parse(since) && run.request?.includes(asked) === true;
      const found = opsExport.read().sessions.find((s) => {
        if (key === null) return s.sessionId === reviewedId && [...s.runs, ...(s.current ? [s.current] : [])].some(isAsked);
        return s.sessionId !== reviewedId && (worktreeKeyOf(s.root) === key || [...s.runs, ...(s.current ? [s.current] : [])].some(isAsked));
      });
      return found?.sessionId ?? null;
    },

    // `session` BR-110: read once, when its launched review is prepared.
    async reviewWork(id: string): Promise<ReviewWork> {
      const { sessions: listed } = await service.all();
      const s = listed.find((x) => x.id === id);
      const { sessions: files, projects, goneProjects } = opsExport.read();
      const file = files.find((x) => x.sessionId === id);
      if (s === undefined || file === undefined) throw new NotFoundError("Session", id);
      const baseRoot = mainRootOf(s.projectId);
      return {
        folder: s.folder,
        baseRoot,
        baseRef: baseRefOf(baseRoot, [...projects, ...goneProjects]),
        isInWorktree: s.worktreeState !== null,
        commits: [...recordedCommits(file)].map(([sha, c]) => ({ sha, ...c })),
        landedSha: landedWorkOf(s, new Map(listed.map((x) => [x.id, x])))?.commit?.sha ?? null,
        files: s.touchedFiles,
        recap: s.recap,
      };
    },

    // `session` BR-27: the transcript of a session the server knows (the export's, else Claude Code's for its id under its
    // folder; outside selo, the one its process writes), never a path the caller names.
    async conversation(id: string, query: ConversationQuery): Promise<Conversation> {
      const transcript = await transcriptOf(id);
      if (transcript === undefined) throw new NotFoundError("Session", id);
      const page = transcript.path === null ? null : conversations.read(transcript.path, query);
      return page ? { isAvailable: true, ...page, messages: await withSenders(page.messages) } : { isAvailable: false, messages: [], before: null };
    },

    // `session` BR-43: a session's folder and the newest page of its conversation, null when its transcript is unreadable.
    async lastExchange(id: string): Promise<{ folder: string; page: Omit<Conversation, "isAvailable"> | null }> {
      const transcript = await transcriptOf(id);
      if (transcript === undefined) throw new NotFoundError("Session", id);
      return { folder: transcript.folder, page: transcript.path === null ? null : conversations.read(transcript.path, {}) };
    },

    // `dev-agent` BR-15: the newest page of a dev agent's conversation with its marks, null when its transcript is unreadable.
    async markedExchange(id: string): Promise<{ messages: ConversationMessage[]; marks: ExchangeMarks } | null> {
      const transcript = await transcriptOf(id);
      const page = transcript?.path == null ? null : conversations.read(transcript.path, {});
      const marks = transcript?.path == null || page === null ? null : conversations.marks(transcript.path, page.messages[0]?.offset ?? 0);
      return page === null || marks === null ? null : { messages: page.messages, marks };
    },

    // sessions-live FR-182: the first message of a session's transcript (`ConversationReader.firstPrompt`).
    async firstPrompt(id: string): Promise<{ text: string | null } | null> {
      const transcript = await transcriptOf(id);
      return transcript?.path == null ? null : conversations.firstPrompt(transcript.path);
    },

    // `session` BR-21: one note per session, kept across runs; an empty text removes it.
    async saveNote(id: string, text: string): Promise<void> {
      await findSession(id);
      if (text === "") await notes.remove(id);
      else await notes.save({ sessionId: id, text, updatedAt: clock.now() });
    },

    // `session` BR-37: one name per session, kept across runs, Selo Ops' alone; an empty text clears it.
    async saveName(id: string, name: string): Promise<void> {
      await findSession(id);
      if (name === "") await names.remove(id);
      else await names.save({ sessionId: id, name, updatedAt: clock.now() });
    },
  };
  return service;
}

export type SessionService = ReturnType<typeof createSessionService>;
