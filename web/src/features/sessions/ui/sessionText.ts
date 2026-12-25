import { dayTime } from "../../../shared/lib/dayTime.ts";
import { formatAge } from "../../../shared/lib/formatAge.ts";
import { t, tn, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import type { DotTone } from "../../../shared/ui/StatusDot.tsx";
import { versionStateOf, type VersionState } from "../../../shared/lib/versions.ts";
import { ageMs, bucketOf, isAttentionRead, isFinished, isInstanceWaiting, isLaunch, isOpen, isQuotaWaiting, isTodo, stateOf, type InstalledPlugin, type Project, type Session } from "../data/sessionView.ts";
import { progressOf } from "./guidedView.ts";
import { instanceWaitText, type TitleOf } from "./instanceText.ts";
import type { SessionRef } from "./sessionRefs.ts";
import { formatTokens, totalTokens } from "./usage.ts";
import { ActionFailure } from "../data/actionFailure.ts";
import type { BulkArchiveResult } from "../data/useArchiveSessionsMutation.ts";

// The words and tones a session shows, shared by its row, its card and its detail.

const units = () => ({ s: t("app.age.s"), min: t("app.age.min"), h: t("app.age.h"), d: t("app.age.d") });

export const age = (ms: number) => formatAge(ms, units());

// sessions-live FR-19: the day and time the session was created, with its year only when it is not the current one.
export function createdText(iso: string, now: number): string {
  const { day, time } = dayTime(iso, now);
  return t("sessions.detail.created", { day, time });
}

export const stateLabel = (s: Session): string =>
  isQuotaWaiting(s) ? t("sessions.quotaWait.state") : isInstanceWaiting(s) ? t("sessions.instance.state") : t(`sessions.state.${stateOf(s)}` as MessageKey);

// sessions-live FR-254: « Quota atteint · reprise vers {heure} », its day first when it is not today; no time while the reset
// is not known yet. Null for a session that waits for none.
export function quotaWaitText(s: Pick<Session, "quotaWait" | "state">, now = Date.now()): string | null {
  if (!isQuotaWaiting(s)) return null;
  if (s.quotaWait.resetsAt === null) return t("sessions.quotaWait.unknown");
  const { day, time, isToday } = dayTime(s.quotaWait.resetsAt, now);
  return t("sessions.quotaWait.until", { until: isToday ? time : `${day} ${time}` });
}

// sessions-live FR-228: « Relecture · {v}/{N} » in the list, with « reprend tes retours » while the session works on the
// comments; FR-246: « Relecture en préparation » while a launched one's list is rebuilt; null without a guided review.
export function guidedChipOf(s: Session): { label: string; detail: string | null } | null {
  const review = s.guidedReview;
  if (review === null) return s.launchedReview?.state === "preparing" ? { label: t("sessions.guidedLaunch.chip"), detail: null } : null;
  const label = t("sessions.guided.chip", { n: review.files.filter((f) => f.state === "validated").length, total: review.files.length });
  return { label, detail: review.isResuming ? t("sessions.guided.chipResuming") : null };
}

// `session` BR-22: an autonomous pilot reads « pilot autonome », an orchestrator (BR-39) « orchestrateur » whatever its flow,
// a project's dev agent and the bug monitor's free run « agent », a research « recherche », a recette « recette ».
function flowLabel(s: Pick<Session, "flow" | "mode" | "isOrchestrator" | "isBugMonitor" | "isDevAgent" | "isResearch" | "isRecette" | "isLanding">): string {
  if (s.isDevAgent) return t("sessions.lane.agent");
  if (s.isResearch) return t("sessions.lane.research");
  if (s.isRecette) return t("sessions.lane.recette");
  if (s.isOrchestrator) return t("sessions.lane.orchestrator");
  if (s.isLanding) return t("sessions.lane.landing");
  if (s.flow === "free") return t(s.isBugMonitor ? "sessions.lane.agent" : "sessions.lane.free");
  if (s.flow === "launch") return t("sessions.lane.launch");
  return s.flow === "pilot" && s.mode === "autonomous" ? t("sessions.lane.pilotAutonomous") : s.flow;
}

// `session` BR-22: a fastlane in its iterate mode runs its loop until its end's first mark past `code` (`tests` first).
// The list's rows hold no trail (`session` BR-64): the API says whether the session is in its loop (`isIterating`).
export const LOOP_SUBSTEPS: ReadonlySet<string | null> = new Set([null, "code"]);

type WorkOf = Pick<Session, "isOutsideSelo" | "isOrchestrator" | "isBugMonitor" | "isDevAgent" | "isResearch" | "isRecette" | "isLanding" | "flow" | "skill" | "mode" | "substep" | "isIterating">;

// `session` BR-22: the run's flow, then the skill running when it is another, or « itération » in a fastlane's loop;
// a session outside selo (`session` BR-12) reads « hors selo ».
export function workLabel(s: WorkOf): string {
  if (s.isOutsideSelo) return t("sessions.lane.outside");
  const flow = flowLabel(s);
  if (s.isIterating) return `${flow} › ${t("sessions.lane.iterate")}`;
  return s.skill && s.skill !== s.flow ? `${flow} › ${s.skill}` : flow;
}

// sessions-live FR-63, `session` BR-25: « CLI » for a background session, « App » for the desktop app's; nothing when unknown.
export const originLabel = (s: Pick<Session, "origin">): string | null => (s.origin === null ? null : t(`sessions.origin.${s.origin}` as MessageKey));

const LANES: ReadonlySet<string> = new Set(["free", "fastlane", "blueprint", "pilot"]);

// sessions-live FR-29: the type of work in its lane's colour, the help's, a mockup or a fastlane's loop in its flow's, an
// orchestrator in the launch picker's, a dev agent's « agent » in the free lane's, a landing in cyan, a research and a recette
// in their own colours; neutral outside selo or for an unknown flow.
export function laneColor(s: WorkOf): string | undefined {
  if (s.isOutsideSelo) return undefined;
  if (s.isDevAgent) return "var(--lane-free)";
  if (s.isResearch) return "var(--researcher)";
  if (s.isRecette) return "var(--qa-agent)";
  if (s.isOrchestrator) return "var(--lane-pilot)";
  if (s.isLanding) return "var(--lane-landing)";
  if (s.isIterating) return "var(--lane-iterate)";
  if (s.skill === "mockup") return "var(--lane-mockup)";
  return LANES.has(s.flow) ? `var(--lane-${s.flow})` : undefined;
}

export interface NextCommand {
  summary: string | null;
  command: string;
}

// sessions-live FR-48: the resume prompt, then each next step of the done footer; a command once, with the summary a
// next step gives it; a next step on the resume prompt's blueprint takes its place; nothing for an archived session (FR-21).
export function nextCommands(s: Pick<Session, "isArchived" | "nextAction" | "nextSteps">): NextCommand[] {
  if (s.isArchived || !s.nextAction) return [];
  const resume: NextCommand = { summary: null, command: s.nextAction };
  const shown = [resume];
  const byCommand = new Map<string, NextCommand>([[s.nextAction, resume]]);
  const resumeBlueprint = blueprintOf(s.nextAction);
  let isResumeReplaced = false;
  for (const { summary, command } of s.nextSteps) {
    const known = byCommand.get(command);
    if (known) known.summary ??= summary;
    else if (!isResumeReplaced && resumeBlueprint && blueprintOf(command) === resumeBlueprint) {
      Object.assign(resume, { summary, command });
      byCommand.set(command, resume);
      isResumeReplaced = true;
    } else {
      const step = { summary, command };
      shown.push(step);
      byCommand.set(command, step);
    }
  }
  return shown;
}

// The blueprint a selo command runs on (`/selo-flow:build .planning/blueprints/x.md` → its path), else null.
function blueprintOf(command: string): string | null {
  const match = /^\/\S+\s+(\.planning\/blueprints\/\S+\.md)(?:\s|$)/.exec(command.trim());
  return match?.[1] ?? null;
}

// sessions-live FR-21: the one « Action suivante » of a session, the first of its next steps, in the list, the card and the detail.
export const nextCommand = (s: Pick<Session, "isArchived" | "nextAction" | "nextSteps">): string | null => nextCommands(s)[0]?.command ?? null;

export const blockerLabel = (b: Session["blockers"][number]) => t(`sessions.blocker.${b}` as MessageKey);

// sessions-live FR-28: what clears a blocker; amber only for those that wait on the person.
export const blockerHint = (b: Session["blockers"][number]) => t(`sessions.blocker.hint.${b}` as MessageKey);

// sessions-live FR-28: a pending commit already says the work is not done and its files are not committed.
const IMPLIED_BY_COMMIT: ReadonlySet<Session["blockers"][number]> = new Set(["not-done", "dirty-files"]);

export function shownBlockers(s: Session): Session["blockers"] {
  // `session` BR-61: a question marked read is no « Question ouverte ».
  const blockers = isAttentionRead(s) ? s.blockers.filter((b) => b !== "question") : s.blockers;
  return blockers.includes("pending-commit") ? blockers.filter((b) => !IMPLIED_BY_COMMIT.has(b)) : blockers;
}

export function blockerTone(b: Session["blockers"][number]): DotTone {
  if (b === "question" || b === "pending-commit") return "warn";
  if (b === "background-tasks" || b === "subagents") return "pulse";
  return "idle";
}

// sessions-live FR-10: one colour per meaning; a closed or archived session waits on nobody, whatever its state.
export function toneOf(s: Session): DotTone {
  // A closed research whose proposal waits is « à traiter » too (`researcher` BR-05).
  if (isTodo(s)) return s.state === "stopped" && stateOf(s) === "stopped" ? "danger" : "warn";
  if (!isOpen(s)) return "off";
  if (isQuotaWaiting(s) || isInstanceWaiting(s)) return "idle";
  const state = stateOf(s);
  if (state === "working" || state === "starting") return "pulse";
  if (state === "turn-ended") return "turn";
  return state === "job-done" ? "done" : "idle";
}

// sessions-live FR-161: a session as a reference's pill shows it.
export const sessionPillOf = (s: Session): SessionRef => ({ id: s.id, title: s.title, state: { text: stateLabel(s), tone: toneOf(s) } });

export type AwaitedKind = "question" | "permission" | "commit" | "start" | "error" | "review" | "instance";

export interface Awaited {
  kind: AwaitedKind;
  // The label of the card and the detail.
  label: string;
  text: string;
  // The whole text: a commit with its body.
  full: string;
  isCode: boolean;
}

const noTitle: TitleOf = () => null;

// sessions-live FR-15: only the states that wait on the person have something awaited. `titleOf`: the other sessions'
// titles, for the one testing on the instance (FR-256).
export function awaitedOf(s: Session, titleOf = noTitle): Awaited | null {
  const shown = stateOf(s);
  if (bucketOf(shown) !== "todo") return null;
  // `researcher` BR-05: its proposals wait for the person's yes.
  if (shown === "to-validate") {
    const text = tn("sessions.agent.proposalsWaiting", s.pendingProposals);
    return { kind: "question", label: t("sessions.awaited.proposals"), text, full: text, isCode: false };
  }
  // `session` BR-93: the review says why it stops the person.
  if (shown === "awaiting-review" && s.review !== null) {
    const text = s.review.reason ?? t(`sessions.review.kind.${s.review.kind}` as MessageKey);
    return { kind: "review", label: t("sessions.state.awaiting-review"), text, full: text, isCode: false };
  }
  // `session` BR-97: the files left to read, else the review to end.
  if (shown === "awaiting-guided-review" && s.guidedReview !== null) {
    const { toRead } = progressOf(s.guidedReview.files);
    const text = toRead > 0 ? tn("sessions.guided.awaited", toRead) : t("sessions.guided.awaitedEnd");
    return { kind: "review", label: stateLabel(s), text, full: text, isCode: false };
  }
  // sessions-live FR-256: the person alone can free the instance (`session` BR-118).
  if (isInstanceWaiting(s)) {
    const text = instanceWaitText(s.instanceWait, titleOf);
    return { kind: "instance", label: stateLabel(s), text, full: text, isCode: false };
  }
  if (s.state === "awaiting-answer") {
    // A session outside selo, or a question the export missed, gives no text: Claude Code only says it awaits an answer.
    const text = s.question ?? t("sessions.awaited.outsideQuestion");
    return { kind: "question", label: t("sessions.awaited.question"), text, full: text, isCode: false };
  }
  if (s.state === "awaiting-permission") {
    // The transcript names no tool when it is a subagent's, or when its call left the tail.
    const tool = s.permissionTool;
    const text = tool === null ? t("sessions.awaited.permissionUnknown") : t("sessions.awaited.permissionTool", { tool });
    return { kind: "permission", label: t("sessions.awaited.permission"), text, full: text, isCode: tool !== null };
  }
  // sessions-live FR-80: a launch stuck on a dialog of Claude Code's start, which only its terminal shows.
  if (s.state === "start-blocked") {
    const text = t("sessions.awaited.startBlockedHint");
    return { kind: "start", label: t("sessions.awaited.startBlocked"), text, full: text, isCode: false };
  }
  if (s.state === "awaiting-commit") {
    const subject = s.pendingCommit?.subject ?? "";
    const body = s.pendingCommit?.body ?? "";
    return { kind: "commit", label: t("sessions.awaited.commit"), text: subject, full: body ? `${subject}\n\n${body}` : subject, isCode: true };
  }
  // `session` BR-26: a stop from Selo Ops, unless the export holds the run's own error.
  // sessions-live FR-254: Claude Code's own word for the usage limit, its resume cancelled or never planned.
  if (s.error === "rate_limit") {
    const text = t("sessions.awaited.usageLimit");
    return { kind: "error", label: t("sessions.awaited.error"), text, full: text, isCode: false };
  }
  const text = s.error ?? t(s.isStopped ? "sessions.awaited.stoppedByOps" : "sessions.awaited.interrupted");
  return { kind: "error", label: t("sessions.awaited.error"), text, full: text, isCode: s.error !== null };
}

// The stage alone (« Étape 2 »), null without one.
export function stageText(s: Pick<Session, "step">): string | null {
  const stage = /^stage:(\d+)$/.exec(s.step ?? "")?.[1];
  return stage ? t("sessions.step.stage", { number: stage }) : null;
}

export function stepText(s: Pick<Session, "step" | "substep">): string | null {
  const step = stageText(s);
  if (step && s.substep) return `${step} · ${s.substep}`;
  return step ?? s.substep;
}

export type RowContext = { kind: "awaited"; awaited: Awaited } | { kind: "step"; text: string } | { kind: "next"; command: string } | { kind: "none" };

// sessions-live FR-11: the second line of a row says what is awaited, else the quota's reset (FR-254), who holds the instance (FR-256) or the step at work, else the next action.
export function rowContext(s: Session, titleOf = noTitle): RowContext {
  const awaited = isTodo(s) ? awaitedOf(s, titleOf) : null;
  if (awaited) return { kind: "awaited", awaited };
  const quota = quotaWaitText(s);
  if (quota !== null) return { kind: "step", text: quota };
  if (isInstanceWaiting(s)) return { kind: "step", text: instanceWaitText(s.instanceWait, titleOf) };
  const step = s.state === "working" && isOpen(s) ? stepText(s) : null;
  if (step) return { kind: "step", text: step };
  const next = nextCommand(s);
  if (next) return { kind: "next", command: next };
  return { kind: "none" };
}

// sessions-live FR-178: a sub-session's « Job done » under its card, Selo Ops showing it in place of its orchestrator's turn:
// « en file de merge » (« en file de test » for its test, `project` BR-56) once its work waits for its landing and its last commit's short sha first, which a cut line keeps, then
// its recap's first line and that commit's subject; null without a recap.
// Same parts as the API's `endingOf` (push.service.ts), which stores the notification's text: change both together.
export function endingText(s: Pick<Session, "state" | "recap" | "commits" | "landingEntry">): string | null {
  const recap = s.recap?.split("\n")[0]?.trim();
  if (s.state !== "job-done" || !recap) return null;
  const commit = s.commits.at(-1);
  return [...(s.landingEntry?.status === "ready" ? [t(s.landingEntry.isAwaitingTest ? "sessions.tree.ending.testQueued" : "sessions.tree.ending.queued")] : []), ...(commit === undefined ? [recap] : [commit.sha.slice(0, 8), recap, commit.subject])].join(" · ");
}

// What a session does when nothing is awaited from the person.

export function calmText(s: Session, titleOf = noTitle): string {
  const quota = quotaWaitText(s);
  if (quota !== null) return quota;
  if (isInstanceWaiting(s)) return instanceWaitText(s.instanceWait, titleOf);
  if (s.state === "working") {
    const step = stepText(s);
    return step ? t("sessions.calm.workingStep", { step }) : t("sessions.calm.working");
  }
  if (s.state === "starting") return t("sessions.calm.starting");
  const state = stateOf(s);
  if (state === "waiting") return t("sessions.calm.waiting");
  if (state === "paused") return t("sessions.calm.paused");
  if (state === "turn-ended") return t("sessions.calm.turnEnded");
  if (s.state === "job-done") return t("sessions.calm.jobDone");
  return t("sessions.calm.none");
}

export interface AgeDisplay {
  text: string;
  // A tag replaces the plain age (closed, archived).
  isTag: boolean;
}

// sessions-live FR-14.
export function ageDisplay(s: Session, now: number): AgeDisplay {
  const text = age(ageMs(s, now));
  if (s.isArchived) return { text: t("sessions.age.archived", { age: text }), isTag: true };
  if (s.isClosed) return { text: t("sessions.age.closed", { age: text }), isTag: true };
  if (s.state === "job-done" || s.state === "turn-ended") return { text: t("sessions.age.finished", { age: text }), isTag: false };
  return { text, isTag: false };
}

// `session` BR-10: « … » when the export cut the request; an image with no text says so.
export function requestText(s: Session): string {
  if (!s.request) return t(s.isRequestImage ? "sessions.request.image" : "sessions.request.empty");
  // sessions-live FR-24, `session` BR-55: an attached file's reference never shows, one cut by the export included.
  const request = s.request.replace(/\s*\[attached: [^\]]*(\]|$)/g, "");
  return s.isRequestCut ? `${request}…` : request;
}

// sessions-live FR-86: the request under the title in the card and the centre, only when the two differ.
export function requestLineOf(s: Session): string | null {
  const request = requestText(s);
  return request === s.title ? null : request;
}

// sessions-live FR-86, `session` BR-75: a cut title gives on hover its name whole (BR-37 allows 80 characters), else its request.
export const fullTitleOf = (s: Session): string | null => (s.title.endsWith("…") ? (s.name ?? requestText(s)) : null);

export const resumeCommand = (s: Session) => `claude --resume ${s.id}`;

// The page navigates to no other address from the api than this exact shape, the desktop app's link of a session
// (sessions-live FR-20): anything else (a `javascript:` URL, another host, an extra path) is dropped.
const DESKTOP_LINK = /^claude:\/\/claude\.ai\/epitaxy\/local_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const desktopLinkOf = (s: Pick<Session, "desktopLink">): string | null => (s.desktopLink && DESKTOP_LINK.test(s.desktopLink) ? s.desktopLink : null);

// The Remote Control link of a session (`session` BR-25), checked the same way.
const REMOTE_CONTROL_LINK = /^claude:\/\/claude\.ai\/code\/session_[A-Za-z0-9]{1,64}$/;

// sessions-live FR-20: an App session's own link first, then Remote Control; null: the resume command is copied.
export const openLinkOf = (s: Pick<Session, "desktopLink" | "remoteControlLink">): string | null =>
  desktopLinkOf(s) ?? (s.remoteControlLink && REMOTE_CONTROL_LINK.test(s.remoteControlLink) ? s.remoteControlLink : null);

export interface Confirm {
  title: string;
  message: string;
  confirmLabel: string;
}

// sessions-live FR-64: a session that works or waits on the person is stopped after a confirmation naming its state;
// a finished one at once (null).
export function stopConfirmOf(s: Session): Confirm | null {
  // sessions-live FR-80: a launch the export has not seen yet has done nothing to lose.
  if (isFinished(s) || isLaunch(s)) return null;
  return {
    title: t("sessions.stopConfirm.title"),
    message: [t("sessions.stopConfirm.notDone", { state: stateLabel(s) }), t("sessions.stopConfirm.after")].join(" "),
    confirmLabel: t("sessions.stopConfirm.confirm"),
  };
}

// sessions-live FR-22, FR-65: a finished session with no note nor pin archives at once (null); any other asks first, naming
// why; a CLI session to stop (FR-64) is stopped first, so its confirmation reads « Arrêter et archiver ? ».
export function archiveConfirmOf(s: Session, isPinned: boolean): Confirm | null {
  const reasons = [
    isPinned && t("sessions.archiveConfirm.pinned"),
    !isFinished(s) && t("sessions.archiveConfirm.notDone", { state: stateLabel(s) }),
    s.note && t("sessions.archiveConfirm.hasNote"),
  ].filter((line): line is string => typeof line === "string");
  if (reasons.length === 0) return null;
  const isStop = s.canStop;
  return {
    title: t(isStop ? "sessions.archiveConfirm.stopTitle" : "sessions.archiveConfirm.title"),
    message: [...(isStop ? [t("sessions.archiveConfirm.willStop")] : []), ...reasons, t("sessions.archiveConfirm.after")].join(" "),
    confirmLabel: t(isStop ? "sessions.archiveConfirm.stopConfirm" : "sessions.archiveConfirm.confirm"),
  };
}

// sessions-live FR-79: one confirmation for a selection, summing what each session's own would say (FR-22, FR-65);
// none when no session of it would ask; a selection of one asks that session's own.
export function bulkArchiveConfirmOf(sessions: Session[], isPinned: (s: Session) => boolean): Confirm | null {
  const [only] = sessions;
  if (sessions.length === 1 && only) return archiveConfirmOf(only, isPinned(only));
  if (sessions.every((s) => archiveConfirmOf(s, isPinned(s)) === null)) return null;
  const notDone = sessions.filter((s) => !isFinished(s));
  const flagged = sessions.filter(isPinned).length;
  const noted = sessions.filter((s) => s.note).length;
  const toStop = sessions.filter((s) => s.canStop).length;
  const states = [...new Set(notDone.map(stateLabel))].map((label) => `« ${label} »`).join(", ");
  const lines = [
    toStop > 0 && tn("sessions.bulkArchive.willStop", toStop),
    flagged > 0 && tn("sessions.bulkArchive.pinned", flagged),
    notDone.length > 0 && tn("sessions.bulkArchive.notDone", notDone.length, { states }),
    noted > 0 && tn("sessions.bulkArchive.hasNote", noted),
    t("sessions.bulkArchive.after"),
  ].filter((line): line is string => typeof line === "string");
  const count = sessions.length;
  return {
    title: toStop > 0 ? t("sessions.bulkArchive.stopTitle", { count }) : t("sessions.bulkArchive.title", { count }),
    message: lines.join(" "),
    confirmLabel: t(toStop > 0 ? "sessions.archiveConfirm.stopConfirm" : "sessions.archiveConfirm.confirm"),
  };
}

// sessions-live FR-79, FR-144, workbench FR-51: the toasts of an archive of several sessions; a failure's hint is the
// first failure's reason alone.
export function mergeArchiveToastOf({ done, failed }: BulkArchiveResult): { title: string; hint: string; isFailed: boolean } {
  const [first] = failed;
  if (!first) return { title: tn("sessions.toast.bulkArchived", done.length), hint: t(done.length === 1 ? "sessions.toast.archivedHint" : "sessions.toast.bulkArchivedHint"), isFailed: false };
  return { title: t("sessions.toast.bulkPartial", { done: done.length, failed: failed.length }), hint: archiveErrorText(first.error), isFailed: true };
}

// The codes a stop, or an archive that stops, answers with (`session` BR-26); any other code keeps the problem's detail.
const ACTION_ERRORS: ReadonlySet<string> = new Set(["stop_timeout", "claude_not_found", "stop_failed", "not_cli_session", "already_stopped", "no_job_id", "session_closed", "no_turn", "reply_in_progress", "stop_not_landed"]);

// `project` BR-55: an archive its launched guided review refuses.
const GUIDED_ARCHIVE_ERRORS: Record<string, MessageKey> = { guided_edited: "sessions.guidedLaunch.error.archiveEdited", guided_sending: "sessions.guidedLaunch.error.sending" };

// sessions-live FR-64, FR-65: why a stop failed, in the page's words, Claude Code's own as the detail.
export function actionErrorText(code: string | null, detail: string): string {
  if (code !== null && ACTION_ERRORS.has(code)) return t(`sessions.stopError.${code}` as MessageKey, { detail });
  // sessions-live FR-255: an agent's start.
  if (code === "folder_not_trusted") return t("trust.refused");
  const guided = code === null ? undefined : GUIDED_ARCHIVE_ERRORS[code];
  if (guided !== undefined) return t(guided);
  return detail || t("sessions.toast.failedUnknown");
}

// sessions-live FR-64, FR-65: why an action failed, from any error.
export const archiveErrorText = (error: Error) => (error instanceof ActionFailure ? actionErrorText(error.code, error.message) : error.message || t("sessions.toast.failedUnknown"));

// sessions-live FR-02: the selo plugins Claude Code lists as installed, every version of one installed at several.
export function pluginsText(plugins: InstalledPlugin[]): string | null {
  if (!plugins.length) return null;
  return plugins.map((p) => `${p.name} ${p.versions.join(" / ")}`).join(" · ");
}

// A plugin of the « selo » marketplace, in its order, with its developed version (`project` BR-38), null when unknown.
export type DevelopedPlugin = { name: string; developed: string | null };
export type PluginLine = { name: string; version: string | null; developed: string | null; state: VersionState };
export type PluginMark = { kind: "behind"; plugins: [PluginLine, ...PluginLine[]] } | { kind: "unknown" };

// sessions-live FR-233: one line per plugin of the marketplace, the version the session uses (`session` BR-101) against
// the developed one (`project` BR-39).
export const pluginLinesOf = (s: Pick<Session, "plugins">, plugins: DevelopedPlugin[]): PluginLine[] =>
  plugins.map((p) => {
    const version = s.plugins?.[p.name] ?? null;
    return { name: p.name, version, developed: p.developed, state: versionStateOf(version, p.developed) };
  });

// sessions-live FR-39: a session not archived using a plugin « En retard » is marked with them; an open selo session whose
// versions are all « Inconnue » is marked unknown (a closed one too would fill « Fermées » with the sessions opened before
// selo-feed recorded them); nothing while no developed version is known.
export function pluginMarkOf(s: Session, plugins: DevelopedPlugin[]): PluginMark | null {
  if (s.isArchived || s.isOutsideSelo || isLaunch(s)) return null;
  const lines = pluginLinesOf(s, plugins.filter((p) => p.developed !== null));
  if (lines.length === 0) return null;
  const [first, ...more] = lines.filter((l) => l.state === "behind");
  if (first !== undefined) return { kind: "behind", plugins: [first, ...more] };
  return isOpen(s) && lines.every((l) => l.state === "unknown") ? { kind: "unknown" } : null;
}

export function pluginMarksOf(sessions: Session[], plugins: DevelopedPlugin[]): Map<string, PluginMark> {
  const marks = new Map<string, PluginMark>();
  for (const s of sessions) {
    const mark = pluginMarkOf(s, plugins);
    if (mark !== null) marks.set(s.id, mark);
  }
  return marks;
}

// sessions-live FR-39: the badge names the first plugin behind; its hover each one with its developed version.
export function pluginMarkText(mark: PluginMark): { label: string; hint: string } {
  if (mark.kind === "unknown") return { label: t("sessions.plugins.unknown"), hint: t("sessions.plugins.unknownHint") };
  const [first] = mark.plugins;
  return {
    label: t("sessions.plugins.badge", { name: first.name, version: first.version ?? "" }),
    hint: `${mark.plugins.map((p) => `${t("sessions.plugins.behindHint", { name: p.name, version: p.version ?? "" })}\n${t("sessions.plugins.developedHint", { developed: p.developed ?? "" })}`).join("\n")} ${t("sessions.plugins.restart")}`,
  };
}

// sessions-live FR-13: the model with the session's total tokens (`session` BR-18, « — » with no usage), then the effort.
export function modelText(s: Session): string {
  const tokens = s.usage ? formatTokens(totalTokens(s.usage.tokens)) : t("sessions.facts.unknown");
  const model = t("sessions.facts.modelTokens", { model: s.model ?? t("sessions.facts.unknown"), tokens });
  // sessions-live FR-30, FR-77: only the export gives the effort.
  const effort = s.effort ?? (s.isOutsideSelo || isLaunch(s) ? t("sessions.facts.unknown") : null);
  return effort ? t("sessions.facts.modelEffort", { model, effort }) : model;
}

// sessions-live FR-19: whether a session outside selo can be closed is unknown, its empty blockers say nothing.
export function closeText(s: Session): string {
  if (s.isOutsideSelo) return t("sessions.close.outside");
  // sessions-live FR-77: nor before the export sees a launched session.
  if (isLaunch(s)) return t("sessions.close.launch");
  const blockers = shownBlockers(s);
  return blockers.length ? t("sessions.close.short", { reasons: blockers.map(blockerLabel).join(" · ") }) : t("sessions.close.yes");
}

// sessions-live FR-12: a project only sessions outside selo show has no count of uncommitted files.
export function changedText(project: Project): string | null {
  if (project.changedCount === null) return null;
  return project.changedCount ? tn("sessions.group.changed", project.changedCount) : t("sessions.group.clean");
}
