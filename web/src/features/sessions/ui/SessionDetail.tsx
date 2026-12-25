import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { CommandBox } from "../../../shared/ui/CommandBox.tsx";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { SearchInput } from "../../../shared/ui/SearchInput.tsx";
import { Segmented } from "../../../shared/ui/Segmented.tsx";
import { Switch } from "../../../shared/ui/Switch.tsx";
import { Fragment, useEffect, useId, useRef, useState, useSyncExternalStore, type ComponentProps, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { ArchiveIcon, BackIcon, BugIcon, CheckIcon, CopyIcon, MoreIcon, PinIcon, RenameIcon, BranchIcon, ChatIcon, ChevronDownIcon, ChevronRightIcon, CloseIcon, CodeIcon, CollapseIcon, CommitIcon, DoorIcon, ExpandIcon, EyeIcon, FolderIcon, GaugeIcon, HourglassIcon, NoteIcon, PanelIcon, TrailIcon, HistoryIcon, OpenIcon, PlayIcon, PlusIcon, PopOutIcon, PromptIcon, RobotIcon, SearchIcon, SheetIcon, SlidersIcon, StopIcon, TrashIcon, TreeIcon, UnarchiveIcon, WarningIcon } from "../../../shared/ui/icons.tsx";
import { StatusDot, type DotTone } from "../../../shared/ui/StatusDot.tsx";
import { Tag } from "../../../shared/ui/Tag.tsx";
import { ageMs, baseCheckoutBranchOf, isAlwaysPinned, isGuidedStep, isInstanceWaiting, isLaunch, isQuotaWaiting, isTodo, worktreeOf, type FullSession, type LandingLine, type Session } from "../data/sessionView.ts";
import { detailActionsOf, dockKindOf, isEndOfThread, panelTabsOf, shownPanelTab, waitKeyOf, wholeQuestion, type DetailSection, type LineAction, type MoreAction, type NarrowTab, type PanelTab } from "./detailSections.ts";
import { LandingProgress, LandingProgressBody, LandingTimeline, MergeHint } from "./LandingWorks.tsx";
import { isLandingEnded, landingTimelineOf, mergedCount, type WorkView } from "./landingWorks.ts";
import { filterPaths } from "./fileTree.ts";
import { condenseMessages } from "./conversationText.ts";
import type { FileSummary } from "../data/useFileSummaryQuery.ts";
import type { ConversationThread as Thread } from "../data/useConversationQuery.ts";
import { ConversationThread, QueuedList, type BugFixes, type BugTickets, type QueuedReplies } from "./ConversationThread.tsx";
import { fileTotals } from "./fileTotals.ts";
import { FileTree, LineCounts } from "./FileTree.tsx";
import { bareStep, currentRunPrompt, currentRunSince, earlierRuns, hasTrail, lineColor, skillColor, trailChapters, trailLines, trailPath, type Chapter, type TrailLine, type TrailRun } from "./trail.ts";
import { formatTokens, runRequestText, runTimeText, totalTokens, usageSummary } from "./usage.ts";
import { workedText } from "./workedTime.ts";
import { TokenCount, UsageDashboard } from "./UsageParts.tsx";
import { VersionCompare } from "../../../shared/ui/VersionCompare.tsx";
import { versionCompareOf } from "../../../shared/lib/versions.ts";
import { InstanceHandOver, type HandOverState } from "./InstanceHandOver.tsx";
import { handOverOf, instanceLeadText, placeText } from "./instanceText.ts";
import { AwaitedIcon, BaseCheckoutTag, BugCountChip, ContextGauge, ModelTag, NoteText, OriginTag, StateLabel, WorktreeStateTag } from "./SessionBits.tsx";
import type { SessionActions } from "./SessionList.tsx";
import { NotifySwitch } from "./PinControls.tsx";
import { DevNextButton, LaunchButton, LaunchedMark } from "./NextAction.tsx";
import { DevLaunchButton } from "../../workbench/ui/DevLaunchButton.tsx";
import { SubSessionList } from "./SubSessions.tsx";
import { isDevCommand, launchedNextOf } from "./nextLaunched.ts";
import { launchChoiceOf } from "./launchChoice.ts";
import { Dropdown, DropdownItem, DropdownSeparator } from "../../../shared/ui/Dropdown.tsx";
import { ReplyForm } from "./ReplyForm.tsx";
import { hasFeedback } from "./feedback.ts";
import { AttentionRead } from "./AttentionRead.tsx";
import { Dock } from "./Dock.tsx";
import { WaitList, type WaitAnswers } from "./WaitList.tsx";
import { answerSetOf, answersByWaitOf, composerAnswersOf, isAnswerComplete, type AnswerDraft } from "./waits.ts";
import { noReviewReasonOf } from "./reviewView.ts";
import { GuidedFinishDialog, GuidedLaunchButton } from "./GuidedReviewPanel.tsx";
import { guidedBlockText, isLaunchOffered } from "./guidedView.ts";
import { atRef } from "./sessionRefs.ts";
import { age, ageDisplay, awaitedOf, blockerHint, blockerLabel, blockerTone, calmText, closeText, createdText, fullTitleOf, laneColor, nextCommands, requestLineOf, resumeCommand, stageText, toneOf, workLabel, shownBlockers, stateLabel, type PluginLine } from "./sessionText.ts";
import styles from "./SessionDetail.module.css";
import extras from "./NextAction.module.css";

// sessions-live FR-142: Claude Code's deep review in the cloud, sent as the session's reply.
const CODE_REVIEW_COMMAND = "/code-review ultra";

// FR-19, FR-75: the dock's phone, narrower than the page's one column.
const SMALL = "(max-width: 639px)";
const subscribeSmall = (onChange: () => void) => {
  const media = window.matchMedia(SMALL);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
};
const isSmallNow = () => window.matchMedia(SMALL).matches;
export const useIsSmall = () => useSyncExternalStore(subscribeSmall, isSmallNow);

export interface DockHeights {
  reply: number | null;
  content: number | null;
}

// sessions-live FR-19 to FR-23: everything the export knows of one session, and its actions. A session outside selo
// (sessions-live FR-30) shows no recap, commits, subagents, files modified nor blueprint: only the export gives them.
// From 1024 px, the centre (FR-19: its compact head, its thread and its dock), then `between` (the page's grip), then
// the panel and its tabs, or its rail while folded (FR-83), as three cells of the page's grid; below, one column whose
// tabs put « Fil » before the panel's (FR-84).
export function SessionDetail({
  layout,
  panelTab,
  isPanelOpen,
  onPanel,
  narrowTab,
  onNarrowTab,
  isDockFolded,
  onDockFolded,
  dockHeights,
  onDockHeight,
  between,
  session: s,
  projectName,
  newSessionModel,
  now,
  pluginLines,
  foldedSections,
  actions,
  isFullscreen,
  fileSummary,
  earlierTrails,
  conversation,
  bugFixes,
  bugTickets,
  queued,
  quotaCancel,
  instanceHandOver,
  reply,
  waitAnswers,
  onClose,
  onToggleFullscreen,
  onToggleSection,
  onOpenFiles,
  nextRun,
  subSessions,
  follower,
  parent,
  landing,
  landingWorks,
  archiveMerge,
  recapCard,
  reviewPanel = null,
  guidedPanel = null,
  guidedFinish = null,
  guidedFollowUp = null,
  ticket,
  ticketChip,
  ticketStep,
  ticketSteps,
  testChoice,
  notedBugs,
  newSessionOff,
  onOrchestrateFrom,
  onAddSubSession,
  bugReportOff,
  onReportBug,
  onFeedback,
  sheetMore = [],
}: {
  layout: "columns" | "tabs";
  // FR-83: the tab chosen and whether the panel is open, remembered by the page; the tab shown only when the session
  // has it. `onPanel` opens the panel on a tab, or folds it into its rail with null.
  panelTab: PanelTab;
  isPanelOpen: boolean;
  onPanel: (tab: PanelTab | null) => void;
  // FR-84: the tab shown below 1024 px, « Fil » at each opening.
  narrowTab: NarrowTab;
  onNarrowTab: (tab: NarrowTab) => void;
  // FR-19: the dock folded to its head, remembered by the page; unfolded again by a new wait.
  isDockFolded: boolean;
  onDockFolded: (isFolded: boolean) => void;
  // FR-19: its heights chosen with its grip, with the reply field open and without it; null: automatic.
  dockHeights: DockHeights;
  onDockHeight: (kind: keyof DockHeights, height: number | null) => void;
  between: ReactNode;
  session: FullSession;
  projectName: string;
  // FR-66: the model a new session takes, « Modèle des sessions » (`settings` BR-11), worded.
  newSessionModel: string;
  now: number;
  // sessions-live FR-233: one line per selo plugin, the version the session uses against the developed one.
  pluginLines: PluginLine[];
  foldedSections: readonly DetailSection[];
  actions: SessionActions;
  isFullscreen: boolean;
  // Each touched file's status and lines, once git is read (sessions-live FR-54).
  fileSummary: FileSummary | undefined;
  // The earlier prompts' history, once read (sessions-live FR-41).
  earlierTrails: readonly TrailRun[] | undefined;
  // The session's transcript as messages, read while its tab shows (sessions-live FR-67, FR-68).
  conversation: Thread;
  // sessions-live FR-107: the bugs its thread noted and their direct fix, for the bug monitor and an analysis session only.
  bugFixes?: BugFixes;
  // sessions-live FR-152: a research's bug tickets, each under the message holding its report.
  bugTickets?: BugTickets;
  // sessions-live FR-151: the messages queued until its turn ends, under the thread.
  queued?: QueuedReplies;
  // sessions-live FR-254: « Ne pas reprendre », while the session waits for the quota's reset.
  quotaCancel: { isPending: boolean; onCancel: () => void };
  // sessions-live FR-257: « Tu peux prendre la main », null while the session waits for no instance.
  instanceHandOver: HandOverState | null;
  // sessions-live FR-71: « Répondre », null when the session takes no reply or the CLI mode is off.
  // `canAnswerWait`: FR-177's answer to a hook-held question set may take it (no switched-off dev agent).
  reply: (Omit<ComponentProps<typeof ReplyForm>, "onUse" | "onIdle"> & { canAnswerWait?: boolean }) | null;
  // sessions-live FR-75: the answers to the session's waits « en attente ».
  waitAnswers: WaitAnswers;
  onClose: () => void;
  onToggleFullscreen: () => void;
  onToggleSection: (section: DetailSection) => void;
  // Opens the « Fichiers modifiés » window on this file, or on the first one (sessions-live FR-55).
  onOpenFiles: (file: string | null) => void;
  // sessions-live FR-66: the « Action suivante » launched from this session, while it runs or once it failed.
  nextRun: { command: string; isPending: boolean; error: string | null } | null;
  // sessions-live FR-92: the session's children, oldest first, and its parent, null when it is not listed.
  subSessions: Session[];
  parent: Session | null;
  // sessions-live FR-160: the research that follows this one, null when none is listed.
  follower: Session | null;
  // sessions-live FR-105: the landing line, and what opens the project's Dashboard Projet on the entry (null while the
  // project is not known).
  landing: { line: LandingLine; entryTo: (() => void) | null };
  // sessions-live FR-158: a landing session's worktrees, for its progress and its timeline; empty for any other.
  landingWorks: WorkView[];
  // sessions-live FR-144: « Archiver le merge ({n}) » of a landing session, null when {n} is 0.
  archiveMerge: { count: number; isPending: boolean; onArchive: () => void } | null;
  // sessions-live FR-116: the « Récap » card of the work it developed or lands, at the top of the centre; null when none.
  recapCard: ReactNode;
  // sessions-live FR-216: its review in « Ce qui est attendu », while it waits; null otherwise.
  reviewPanel?: ReactNode;
  // sessions-live FR-224 to FR-229: its guided review, in the thread's place (« Fil » a click away); null when none.
  guidedPanel?: ReactNode;
  // FR-228: « Finir sans moi » in « Plus d'actions » while its guided review waits; null otherwise.
  guidedFinish?: { isPending: boolean; block: string | null; title: string; message: string; onFinish: () => void } | null;
  // FR-247: the session its launched review goes on in, its work merged; null otherwise.
  guidedFollowUp?: { id: string; title: string } | null;
  // sessions-live FR-145: « Ticket #{n} » of the ticket it is linked to, under the « Récap » card; null when none.
  ticket: ReactNode;
  // sessions-live FR-214: « #{n} · {statut} » among its infos, for a ticket whose step the head does not show; null when none.
  ticketChip: ReactNode;
  // sessions-live FR-215: its work's current step in the head and its four steps among its infos, a development session's
  // alone; null when none.
  ticketStep: ReactNode;
  ticketSteps: ReactNode;
  // sessions-live FR-249: « File de test », where the finished branch goes on hover; null without a choice.
  testChoice: { isTested: boolean; isDisabled: boolean; hint: string; onChange: (isTested: boolean) => void } | null;
  // sessions-live FR-150: the bugs a research noted, under its ticket; null when none.
  notedBugs: ReactNode;
  // sessions-live FR-60: why a new session cannot start, null when it can.
  newSessionOff: string | null;
  // sessions-live FR-96: « Orchestrer la suite », only for a free session of a project the export holds.
  onOrchestrateFrom: ((session: Session) => void) | undefined;
  // sessions-live FR-102: « Ajouter une sous-session », only for an orchestrator not archived.
  onAddSubSession: ((session: Session) => void) | undefined;
  // sessions-live FR-99: why « Faire un retour de bug » is disabled, null when it is not ("" with no reason), and its dialog.
  bugReportOff: string | null;
  onReportBug: (session: Session) => void;
  // sessions-live FR-147: « Faire un autre retour »'s dialog, disabled as « Nouvelle session » is (`newSessionOff`).
  onFeedback: (session: Session) => void;
  // sessions-live FR-166: the question sheet's lines in « Plus d'actions ».
  sheetMore?: { label: string; hint: string | null; disabled: boolean; onSelect: () => void }[];
}) {
  // sessions-live FR-88: « Plus d'actions » open.
  const [isMoreOpen, setMoreOpen] = useState(false);
  // sessions-live FR-235: folded at each opening of a session.
  const [areInfosOpen, setInfosOpen] = useState(false);
  const infosId = useId();
  // FR-228: « Finir sans moi » asks first; a review gone takes its question away for good.
  const [isFinishAsked, setFinishAsked] = useState(false);
  if (isFinishAsked && guidedFinish === null) setFinishAsked(false);
  // sessions-live FR-41: the chapters the person folded or unfolded, by their start; a chapter not chosen is open
  // while it is the last one of its prompt, so a new chapter folds the one before it.
  const [chapterChoices, setChapterChoices] = useState<ReadonlyMap<string, boolean>>(new Map());
  const toggleChapter = (at: string, isOpen: boolean) => setChapterChoices((choices) => new Map(choices).set(at, !isOpen));
  // The earlier prompts the person unfolded, by their start: folded until then.
  const [runChoices, setRunChoices] = useState<ReadonlyMap<string, boolean>>(new Map());
  const toggleRun = (id: string, isOpen: boolean) => setRunChoices((choices) => new Map(choices).set(id, !isOpen));
  // sessions-live FR-54: the text the files are filtered on.
  const [fileFilter, setFileFilter] = useState("");
  // sessions-live FR-224: the thread shown in the guided review's place, by « Fil ».
  const [isThreadShown, setThreadShown] = useState(false);
  // FR-245: a review launched here opens on « Relecture », whatever showed before.
  const launchedAt = s.launchedReview?.at ?? null;
  const [seenLaunchedAt, setSeenLaunchedAt] = useState(launchedAt);
  if (launchedAt !== seenLaunchedAt) {
    setSeenLaunchedAt(launchedAt);
    setThreadShown(false);
  }
  // sessions-live FR-19: under « Action suivante », a landing's end or a wait it cannot go to, the reply on one line until the
  // person opens it; a field they are in never folds under them, one sent does.
  // Opened by its line, until a text is sent; or in use, until the person leaves it empty.
  const [replyHeld, setReplyHeld] = useState<"opened" | "used" | null>(null);
  const isSmall = useIsSmall();
  // sessions-live FR-19: a new wait unfolds the dock the person folded.
  // Compared with the key seen first, so that opening a session already waiting keeps the fold the person chose.
  const waitKey = waitKeyOf(s);
  const seenWaitKey = useRef(waitKey);
  useEffect(() => {
    if (waitKey === seenWaitKey.current) return;
    seenWaitKey.current = waitKey;
    if (waitKey !== "") onDockFolded(false);
  }, [waitKey, onDockFolded]);
  // sessions-live FR-125: « Reprendre » sends « Continue. » to any session « Arrêtée » Selo Ops can resume, a dev agent
  // or another orchestrator included, while « Répondre » takes a reply, so that a dev agent switched off stays off.
  const canResume = s.state === "stopped" && reply !== null && reply.reason === null;
  const isSending = reply?.isPending === true;
  const sendHere = (prompt: string) => actions.onQuickReply(s, prompt);
  const resume = () => sendHere(t("sessions.reply.resumeText"));
  // sessions-live FR-142: the code review, on a session that does project work.
  const canReview = reply !== null && reply.reason === null && !(s.isDevAgent || s.isOrchestrator);
  const panelId = useId();
  const more = (action: () => void) => () => {
    setMoreOpen(false);
    action();
  };
  const awaited = awaitedOf(s, actions.titleOf);
  const blockers = shownBlockers(s);
  const tag = ageDisplay(s, now);
  const unknown = t("sessions.facts.unknown");
  // An empty section says it all in its heading: it neither folds nor unfolds.
  const fold = (section: DetailSection, isEmpty = false) => ({ isEmpty, isFolded: foldedSections.includes(section), onToggle: () => onToggleSection(section) });
  // sessions-live FR-19: what the session waits on, once, whole in the dock's band while it is open: a question, a commit's
  // subject (its body under the band unless the thread ends on it, nor while the thread loads, so that the dock does not
  // jump), a single permission's tool; the other waits show in full under it (FR-73). Folded, one cut line.
  const onlyWait = s.waits.length === 1 ? s.waits[0] : undefined;
  const awaitedText = awaited && (isDockFolded || s.waits.length === 0 ? (awaited.kind === "question" ? wholeQuestion(awaited.full, conversation.messages) : awaited.text) : onlyWait?.kind === "permission" ? onlyWait.toolName : null);
  const isCommitInThread = (!isLaunch(s) && conversation.isLoading) || (conversation.error === null && isEndOfThread(awaited?.full ?? "", conversation.messages));
  const commitBody = awaited?.kind === "commit" && s.waits.length === 0 && !isCommitInThread && s.pendingCommit?.body;
  // sessions-live FR-21, FR-48: the resume prompt, then the next steps of the done footer; FR-66: each with its launch
  // button while the CLI mode is on, else « Copier » alone and why.
  const next = nextCommands(s);
  const choice = launchChoiceOf(s, actions.onStartNext !== undefined, actions.parentOf(s));
  const worktree = worktreeOf(s.folder);
  const landingSession = landing.line !== null && landing.line.kind !== "entry" ? landing.line.session : null;
  const newFolder = worktree !== null ? t("sessions.launch.newHintWorktree", { name: worktree, model: newSessionModel }) : t("sessions.launch.newHint", { folder: projectName, model: newSessionModel });
  const nextBody = next.length > 0 && (
      <ul className={styles.nextSteps}>
        {next.map(({ summary, command }) => {
          const launched = launchedNextOf(s, command);
          return (
            <li key={command}>
              {summary && <p className={styles.muted}>{summary}</p>}
              <CommandBox command={command} copyLabel={t("sessions.actions.copy")} onCopy={() => actions.onCopyNext(s, command)}>
                {choice && isDevCommand(command) && (
                  <DevNextButton
                    command={command}
                    choice={choice}
                    folder={newFolder}
                    defaults={actions.launchDefaults}
                    isPending={nextRun?.isPending === true}
                    onLaunch={(place, launch) => actions.onStartNext?.(s, command, place, launch)}
                  />
                )}
                {choice && !isDevCommand(command) && (
                  <LaunchButton
                    choice={choice}
                    folder={newFolder}
                    isPending={nextRun?.isPending === true}
                    onLaunch={(place) => actions.onStartNext?.(s, command, place)}
                    onCopy={() => actions.onCopyNext(s, command)}
                  />
                )}
              </CommandBox>
              {!choice && <p className={extras.under}>{t("sessions.launch.off")}</p>}
              {launched && <LaunchedMark launch={launched} now={now} />}
              {nextRun?.command === command && nextRun.error && <p className={`${extras.under} ${extras.failed}`}>{nextRun.error}</p>}
            </li>
          );
        })}
      </ul>
  );
  // sessions-live FR-92: « Sous-sessions », each child's badge, title and age, a click opening it.
  const childrenSection = subSessions.length > 0 && (
    <Section icon={<RobotIcon />} hue="muted" count={subSessions.length} title={t("sessions.detail.subSessions")} {...fold("children")}>
      <SubSessionList sessions={subSessions} now={now} isBadge onOpen={actions.onOpen} onYes={actions.onYesCommit} busyId={actions.replyingId} reply={actions.inlineReply} />
    </Section>
  );
  const closeSection = (
    <Section icon={<DoorIcon />} hue="close" title={t("sessions.detail.canClose")} summary={closeText(s)} {...fold(s.isLanding ? "mergeClose" : "close", s.isOutsideSelo || blockers.length === 0)}>
      {blockers.length > 0 && (
        <>
          <div className={`${styles.verdict} ${styles.neutral}`}>
            <WarningIcon />
            <b>{t("sessions.close.notYet")}</b>
            <span className={styles.muted}>{tn("sessions.close.count", blockers.length)}</span>
          </div>
          <ul className={styles.blockers}>
            {blockers.map((b) => (
              <li key={b}>
                <StatusDot tone={blockerTone(b)} />
                <div>
                  <b>{blockerLabel(b)}</b>
                  <p className={styles.muted}>{blockerHint(b)}</p>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </Section>
  );
  const recapSection = !s.isOutsideSelo && (s.recap || s.commits.length > 0) && (
    <Section icon={<CommitIcon />} hue="recap" count={s.commits.length} title={t("sessions.detail.recap")} summary={s.recap} {...fold("recap")}>
      {s.recap && <p>{s.recap}</p>}
      {s.commits.length > 0 && (
        <ul className={styles.lines}>
          {s.commits.map((c) => (
            <li key={c.sha}>
              <span className={styles.hash}>{c.sha}</span>
              <span className={styles.line}>{c.subject}</span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
  // sessions-live FR-41: absent outside selo and when the current run has no history. A past wait reads as open; past work is
  // muted; the last line keeps the session's closed or archived state, so it never pulses then.
  const isSessionOver = s.isClosed || s.isArchived;
  // An earlier prompt's run is over: its last line keeps its own state, never the session's closed or archived one.
  const toned = (lines: TrailLine[], isCurrentRun: boolean) =>
    lines.map((l, i, all) => {
      const isLast = isCurrentRun && i === all.length - 1;
      const tone: DotTone = l.isPastWork ? "idle" : toneOf({ ...s, quotaWait: null, instanceWait: null, state: l.entry.phase, isClosed: isLast && s.isClosed, isArchived: isLast && s.isArchived });
      return { ...l, tone };
    });
  const trail = toned(trailLines(s.trail, s.mode), true);
  const { chapters, isRunning, durationText: runDuration, waitingText: runWaiting } = trailChapters(trail, s.subagents, now, isSessionOver);
  const earlier = earlierRuns(s, earlierTrails).map((run) => ({ run, ...trailChapters(toned(trailLines(run.trail, run.mode), false), run.subagents, now, true) }));
  const path = trailPath(chapters, s);
  const bare = bareStep(s);
  const lastChapter = chapters[chapters.length - 1];
  const lastLine = trail[trail.length - 1];
  const timeOf = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR");
  // The time to the second; narrow, the minute alone and the second on hover.
  const when = (iso: string) => {
    const full = timeOf(iso);
    return (
      <span className={styles.when} title={full}>
        {full.slice(0, 5)}
        <span className={styles.sec}>{full.slice(5)}</span>
      </span>
    );
  };
  const stateWords = (state: Session["state"]) => stateLabel({ ...s, quotaWait: null, instanceWait: null, state, isBugMonitor: false, isDevAgent: false }).toLowerCase();
  // Oldest first, the newest near the present: a chapter's line, then, unfolded, its passages and subagents; the state's
  // badge on the current run's last chapter only.
  const chapterItems = (list: Chapter<(typeof trail)[number]>[], isCurrentRun: boolean) =>
    list.map((c, ci) => {
          const last = c.lines[c.lines.length - 1] as (typeof trail)[number];
          const isLast = ci === list.length - 1;
          const canOpen = c.items.length > 1;
          const isOpen = canOpen && (chapterChoices.get(c.at) ?? isLast);
          const extras = [c.agents.length > 0 && tn("sessions.trail.agents", c.agents.length), c.roundTrips > 0 && tn("sessions.trail.roundTrips", c.roundTrips)].filter(Boolean).join(" · ");
          const row = (
            <>
              {when(c.at)}
              <span className={styles.what}>
                {c.isFree ? <span className={styles.free}>{bare.label}</span> : <span className={styles.skill}>{last.entry.skill}</span>}
                {last.stepText && <span className={styles.step}>{last.stepText}</span>}
                {extras && <span className={styles.extras}>{extras}</span>}
                {isLast && isCurrentRun && <StateLabel session={{ ...s, quotaWait: null, instanceWait: null, state: last.entry.phase }} />}
              </span>
              <span className={`${styles.how} ${c.isLive ? styles.live : ""}`}>
                <span>{c.durationText}</span>
                {c.waitingText && <span className={styles.warnText}>{` · ${t("sessions.trail.waitingIn", { text: c.waitingText })}`}</span>}
              </span>
              <span className={styles.foldc} aria-hidden="true">
                {canOpen && (isOpen ? <ChevronDownIcon /> : <ChevronRightIcon />)}
              </span>
            </>
          );
          return (
            <li key={c.at} className={`${styles.chapter} ${c.isLive ? styles.now : ""}`} style={{ "--lane": c.isFree ? bare.color : lineColor(last) } as CSSProperties}>
              {canOpen ? (
                <button type="button" className={styles.chapterRow} aria-expanded={isOpen} onClick={() => toggleChapter(c.at, isOpen)}>
                  {row}
                </button>
              ) : (
                <div className={styles.chapterRow}>{row}</div>
              )}
              {isOpen && (
                <ol className={styles.passages}>
                  {c.items.map((item, i) => {
                    if (item.kind === "passage") {
                      const isWait = item.line.tone === "warn" || item.line.tone === "danger";
                      return (
                        <li key={`${i}|${item.at}`} className={`${styles.passage} ${isWait ? `${styles.wait} ${styles[`tone-${item.line.tone}`]}` : ""}`}>
                          {when(item.at)}
                          <span className={styles.what}>{item.line.entry.phase === "working" ? (item.line.entry.substep ?? stateWords("working")) : stateWords(item.line.entry.phase)}</span>
                          <span className={styles.how}>
                            <span>{item.durationText}</span>
                          </span>
                        </li>
                      );
                    }
                    const { agent, parts, label, durationText } = item.agent;
                    const isLive = agent.state === "working" && !isSessionOver;
                    const end = agent.state === "job-done" || agent.state === "turn-ended" ? t("sessions.trail.ended") : stateWords(agent.state);
                    return (
                      <li key={`${i}|${item.at}`} className={styles.passage}>
                        {when(item.at)}
                        <span className={styles.what}>
                          <span aria-hidden="true">{"↳ "}</span>
                          {parts ? (
                            <>
                              <b>{parts.lead.replace(/\s*·\s*$/, "")}</b>
                              {" · "}
                              <span style={{ color: skillColor(parts.skill) }}>{parts.skill}</span>
                              {parts.rest}
                            </>
                          ) : (
                            <b>{label}</b>
                          )}
                        </span>
                        <span className={`${styles.how} ${isLive ? styles.live : ""}`}>
                          <span>{durationText}</span>
                          {!isLive && <span>{` · ${end}`}</span>}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              )}
            </li>
          );
    });
  // sessions-live FR-158: a landing's progress and its timeline, oldest first.
  const landingEvents = landingWorks.length === 0 ? [] : landingTimelineOf(s, landingWorks);
  const landingSections = landingWorks.length > 0 && (
    <>
      <Section icon={<TreeIcon />} hue="landing" title={t("sessions.detail.landingProgress")} summary={t("sessions.landingWork.progress", { merged: mergedCount(landingWorks), total: landingWorks.length })} {...fold("landing")}>
        <LandingProgressBody landing={s} works={landingWorks} now={now} onOpen={actions.onOpen} />
      </Section>
      <Section icon={<HistoryIcon />} hue="trail" title={t("sessions.detail.landingTrail")} summary={tn("sessions.detail.landingTrailSummary", landingEvents.length)} {...fold("landingTrail")}>
        <LandingTimeline events={landingEvents} isTrain={landingWorks.length > 1} />
      </Section>
    </>
  );
  const trailSection = hasTrail(s) && lastChapter && lastLine && (
    <Section
      icon={<TrailIcon />}
      hue="trail"
      count={[chapters, ...earlier.map((r) => r.chapters)].flat().reduce((n, c) => n + 1 + c.agents.length, 0)}
      title={t("sessions.detail.trail")}
      aside={
        <>
          {runDuration}
          {runWaiting && <span className={styles.warnText}>{` · ${runWaiting}`}</span>}
        </>
      }
      summary={
        <span className={styles.path}>
          {path.map((p, i) =>
            i < path.length - 1 ? (
              <Fragment key={i}>
                <span className={styles.pathSkill} style={{ color: p.color }}>
                  {p.label}
                </span>
                <span className={styles.sep} aria-hidden="true">
                  ›
                </span>
              </Fragment>
            ) : (
              <span key={i} className={`${styles.cur} ${styles[`tone-${lastLine.tone}`]}`}>
                {p.label}
                {stageText(lastLine.entry) && ` · ${stageText(lastLine.entry)}`}
              </span>
            ),
          )}
        </span>
      }
      {...fold("trail")}
    >
      <ol className={styles.chapters}>
        {earlier.map(({ run, chapters: runChapters, durationText }) => {
          const isOpen = runChoices.get(run.since) ?? false;
          return (
            <li key={run.since} className={styles.prompt}>
              <button type="button" className={styles.promptRow} aria-expanded={isOpen} onClick={() => toggleRun(run.since, isOpen)}>
                <span className={styles.when}>{runTimeText(run.since, now)}</span>
                <span className={styles.promptText} title={runRequestText(run)}>
                  {runRequestText(run)}
                </span>
                <span className={styles.how}>
                  <span>{durationText}</span>
                </span>
                <span className={styles.foldc} aria-hidden="true">
                  {isOpen ? <ChevronDownIcon /> : <ChevronRightIcon />}
                </span>
              </button>
              {isOpen && (
                <ol className={styles.chapters}>
                  {run.isTrailCut && <li className={styles.cut}>{t("sessions.trail.cut")}</li>}
                  {chapterItems(runChapters, false)}
                </ol>
              )}
            </li>
          );
        })}
        {earlier.length > 0 && (
          <li className={styles.prompt}>
            <div className={styles.promptRow}>
              <span className={styles.when}>{runTimeText(currentRunSince(s) ?? lastChapter.at, now)}</span>
              <span className={styles.promptText} title={runRequestText(currentRunPrompt(s))}>
                {runRequestText(currentRunPrompt(s))}
              </span>
              <span className={styles.how}>
                <span>{t("sessions.trail.currentPrompt")}</span>
              </span>
              <span className={styles.foldc} />
            </div>
          </li>
        )}
        {s.isTrailCut && <li className={styles.cut}>{t("sessions.trail.cut")}</li>}
        {chapterItems(chapters, true)}
        {isRunning && (
          <li className={styles.nowLine}>
            <StatusDot tone={lastLine.tone} />
            {t("sessions.trail.now")}
            <span className={styles.nowTime}>{` · ${timeOf(new Date(now).toISOString())}`}</span>
          </li>
        )}
      </ol>
    </Section>
  );
  const agentsSection = !s.isOutsideSelo && !isLaunch(s) && (
    <Section icon={<RobotIcon />} hue="agents" count={s.subagents.length} title={t("sessions.detail.subagents")} summary={s.subagents.length ? [...new Set(s.subagents.map((a) => a.type))].join(" · ") : t("sessions.detail.none")} {...fold("agents", s.subagents.length === 0)}>
      <ul className={styles.lines}>
        {s.subagents.map((a, i) => (
          <li key={i}>
            <span className={styles.hash}>{a.type}</span>
            <span className={styles.line}>{a.task ?? ""}</span>
            <span className={styles.status}>
              {stateLabel({ ...s, quotaWait: null, instanceWait: null, state: a.state, isBugMonitor: false, isDevAgent: false })} · {a.model ?? unknown} ·{" "}
              {a.usage ? <TokenCount count={totalTokens(a.usage.tokens)} /> : unknown}
            </span>
          </li>
        ))}
      </ul>
    </Section>
  );
  const usageSection = (
    <Section icon={<GaugeIcon />} hue="usage" title={t("sessions.detail.usage")} summary={s.usage ? usageSummary(s.usage) : unknown} {...fold("usage")}>
      {s.usage || s.runs.length > 0 || s.runUsage ? (
        <UsageDashboard usage={s.usage} runs={s.runs} isRunListCut={s.isRunListCut} runUsage={s.runUsage} now={now} />
      ) : (
        <p className={styles.muted}>{unknown}</p>
      )}
    </Section>
  );
  // sessions-live FR-54: the « Fichiers » tab, its totals, « Explorer » and the filter above the tree.
  const fileStats = fileSummary?.isAvailable ? fileSummary.files : null;
  const totals = fileStats ? fileTotals(fileStats) : null;
  const shownFiles = filterPaths(s.touchedFiles, fileFilter);
  // FR-245: « Lancer une relecture guidée », where it is offered.
  const isGuidedOffered = isLaunchOffered(s);
  const guidedOff = isGuidedOffered ? guidedBlockText(s.guidedLaunch?.block ?? null) : null;
  const isGuidedLaunching = actions.guidedLaunchingId === s.id;
  const filesTab =
    s.touchedFiles.length === 0 ? (
      <p className={styles.muted}>{t("sessions.detail.none")}</p>
    ) : (
      <>
        <div className={styles.filesHead}>
          <span className={styles.totals}>
            {totals && (
              <>
                <LineCounts added={totals.added} removed={totals.removed} />
                {" · "}
              </>
            )}
            {tn("sessions.files.count", s.touchedFiles.length)}
            {totals && totals.uncommitted > 0 && ` · ${tn("sessions.files.uncommitted", totals.uncommitted)}`}
          </span>
          <span className={styles.filesActions}>
            {isGuidedOffered && <GuidedLaunchButton reason={guidedOff} isPending={isGuidedLaunching} onLaunch={() => actions.onGuidedReview(s)} />}
            <Button size="sm" onClick={() => onOpenFiles(null)}>
              <PopOutIcon />
              {t("sessions.files.explore")}
            </Button>
          </span>
        </div>
        {guidedOff !== null && <p className={styles.muted}>{t("sessions.guidedLaunch.off", { reason: guidedOff })}</p>}
        <SearchInput placeholder={t("sessions.files.filter")} aria-label={t("sessions.files.filter")} value={fileFilter} onChange={(e) => setFileFilter(e.target.value)} />
        {shownFiles.length > 0 ? (
          <FileTree paths={shownFiles} selected={null} onSelect={(file) => onOpenFiles(file)} stats={fileStats ? new Map(fileStats.map((f) => [f.file, f])) : undefined} />
        ) : (
          <p className={styles.muted}>{t("sessions.files.noMatch")}</p>
        )}
      </>
    );
  const settingsSection = (
    <Section icon={<SlidersIcon />} hue="muted" title={t("sessions.detail.settings")} summary={[s.model, s.effort, s.permissionMode].filter(Boolean).join(" · ") || unknown} {...fold("settings")}>
      <div className={styles.kv}>
        <span className={styles.key}>{t("sessions.detail.model")}</span>
        <span>{s.model ?? unknown}</span>
        <span className={styles.key}>{t("sessions.detail.effort")}</span>
        <span>{s.effort ?? unknown}</span>
        <span className={styles.key}>{t("sessions.detail.permissions")}</span>
        <span>{s.permissionMode ?? unknown}</span>
        {!s.isOutsideSelo && !isLaunch(s) && (
          <>
            <span className={styles.key}>{t("sessions.detail.blueprint")}</span>
            <span className={styles.mono}>{s.blueprint ?? unknown}</span>
          </>
        )}
        <span className={styles.key}>{t("sessions.detail.folder")}</span>
        <span className={styles.mono}>{s.folder}</span>
        <span className={styles.key}>{t("sessions.detail.session")}</span>
        <span className={styles.mono}>{s.id}</span>
        {pluginLines.map((p) => (
          <Fragment key={p.name}>
            <span className={styles.key}>{p.name}</span>
            <span>
              <VersionCompare {...versionCompareOf(p.version, p.developed)} />
            </span>
          </Fragment>
        ))}
      </div>
    </Section>
  );
  const isColumns = layout === "columns";
  const isPhone = !isColumns;
  // sessions-live FR-19, FR-88: the first line's actions and « Plus d'actions », as the session allows them.
  const { line, more: moreGroups } = detailActionsOf(
    { ...s, isLaunch: isLaunch(s) },
    { resume: canResume, review: canReview, feedback: hasFeedback(s), orchestrate: onOrchestrateFrom !== undefined, addSubSession: onAddSubSession !== undefined, pin: !isAlwaysPinned(s), isPhone },
  );
  const busy = actions.isBusy(s.id);
  // sessions-live FR-231: « Lancer un dev » on a research answered, and once sent, since when.
  const research = s.researchQuestion;
  const isDeveloping = research !== null && actions.developingId === research.id;
  const developBlock = research !== null && (
    <div className={styles.develop}>
      {research.developedAt !== null ? (
        <p className={styles.developed}>{t("projects.questions.developed", { project: projectName, age: age(now - Date.parse(research.developedAt)) })}</p>
      ) : (
        <DevLaunchButton
          label={t("projects.questions.develop")}
          variant="primary"
          align="start"
          disabled={isDeveloping}
          defaults={actions.launchDefaults}
          summary={t("workbench.devLaunch.toDev", { project: projectName, subject: s.title })}
          onLaunch={(launch) => actions.onDevelop(s, launch)}
        />
      )}
    </div>
  );
  // FR-19: « Arrêter », « Reprendre » and « Archiver » keep their name on hover and for assistive tech when a narrow
  // centre shows their icon alone.
  const labelled = (label: string) => ({ title: label, "aria-label": label });
  const lineButton = (action: LineAction): ReactNode => {
    switch (action) {
      case "stop":
        return isPhone ? (
          <IconButton key={action} label={t("sessions.actions.stop")} disabled={busy} onClick={() => actions.onStop(s)}>
            <StopIcon />
          </IconButton>
        ) : (
          <Button key={action} size="sm" disabled={busy} {...labelled(t("sessions.actions.stop"))} onClick={() => actions.onStop(s)}>
            <StopIcon />
            <span className={styles.label}>{t("sessions.actions.stop")}</span>
          </Button>
        );
      case "resume":
        return isPhone ? (
          <IconButton key={action} label={t("sessions.actions.resume")} disabled={isSending} onClick={resume}>
            <PlayIcon />
          </IconButton>
        ) : (
          <Button key={action} size="sm" disabled={isSending} {...labelled(t("sessions.actions.resume"))} onClick={resume}>
            <PlayIcon />
            <span className={styles.label}>{t("sessions.actions.resume")}</span>
          </Button>
        );
      case "archive":
        return (
          <span key={action} className={extras.archive}>
            <Button size="sm" disabled={busy} {...labelled(t("sessions.actions.archive"))} onClick={() => actions.onArchive(s)}>
              <ArchiveIcon />
              <span className={styles.label}>{t("sessions.actions.archive")}</span>
            </Button>
          </span>
        );
      case "unarchive":
        return (
          <span key={action} className={extras.archive}>
            <Button size="sm" {...labelled(t("sessions.actions.unarchive"))} onClick={() => actions.onUnarchive(s.id)}>
              <UnarchiveIcon />
              <span className={styles.label}>{t("sessions.actions.unarchive")}</span>
            </Button>
          </span>
        );
    }
  };
  const isPinned = actions.flags.isFlagged(s.id);
  const moreItem = (action: MoreAction): ReactNode => {
    switch (action) {
      case "develop":
        // FR-231: the dev agent's own launch choices, as the button's main part.
        return <DropdownItem key={action} icon={<CodeIcon />} label={t("projects.questions.develop")} disabled={isDeveloping} onSelect={more(() => actions.onDevelop(s))} />;
      case "open":
        return <DropdownItem key={action} icon={<OpenIcon />} label={t("sessions.actions.open")} onSelect={more(() => actions.onResume(s))} />;
      case "pin":
        return <DropdownItem key={action} icon={<PinIcon isFilled={isPinned} />} label={t(isPinned ? "sessions.actions.unpin" : "sessions.actions.pin")} onSelect={more(() => actions.flags.toggleFlag(s.id))} />;
      case "rename":
        return <DropdownItem key={action} icon={<RenameIcon />} label={t("sessions.actions.rename")} onSelect={more(() => actions.onRename(s))} />;
      case "note":
        return <DropdownItem key={action} icon={<NoteIcon />} label={t(s.note ? "sessions.note.edit" : "sessions.note.add")} onSelect={more(() => actions.onNote(s))} />;
      case "clearNote":
        return <DropdownItem key={action} icon={<TrashIcon />} label={t("sessions.note.clearLong")} onSelect={more(() => actions.onClearNote(s))} />;
      case "archive":
        return <DropdownItem key={action} icon={<ArchiveIcon />} label={t("sessions.actions.archive")} disabled={busy} onSelect={more(() => actions.onArchive(s))} />;
      case "unarchive":
        return <DropdownItem key={action} icon={<UnarchiveIcon />} label={t("sessions.actions.unarchive")} onSelect={more(() => actions.onUnarchive(s.id))} />;
      case "reportBug":
        return <DropdownItem key={action} icon={<BugIcon />} label={t("sessions.actions.reportBug")} hint={bugReportOff || null} disabled={bugReportOff !== null} onSelect={more(() => onReportBug(s))} />;
      case "feedback":
        return <DropdownItem key={action} icon={<ChatIcon />} label={t("sessions.more.feedback")} hint={newSessionOff} disabled={newSessionOff !== null} onSelect={more(() => onFeedback(s))} />;
      case "orchestrate":
        return <DropdownItem key={action} icon={<TreeIcon />} label={t("sessions.actions.orchestrateNext")} hint={newSessionOff} disabled={newSessionOff !== null} onSelect={more(() => onOrchestrateFrom?.(s))} />;
      case "codeReview":
        return <DropdownItem key={action} icon={<SearchIcon />} label={t("sessions.actions.codeReview")} hint={CODE_REVIEW_COMMAND} disabled={isSending} onSelect={more(() => sendHere(CODE_REVIEW_COMMAND))} />;
      case "guidedReview":
        return <DropdownItem key={action} icon={<EyeIcon />} label={t("sessions.actions.guidedReview")} hint={guidedOff} disabled={guidedOff !== null || isGuidedLaunching} onSelect={more(() => actions.onGuidedReview(s))} />;
      case "addSubSession":
        return <DropdownItem key={action} icon={<PlusIcon />} label={t("sessions.actions.addSubSession")} hint={newSessionOff} disabled={newSessionOff !== null} onSelect={more(() => onAddSubSession?.(s))} />;
      case "copyId":
        return <DropdownItem key={action} icon={<CopyIcon />} label={t("sessions.actions.copyId")} hint={atRef(s.id)} onSelect={more(() => actions.onCopyId(s))} />;
      case "copyResume":
        return <DropdownItem key={action} icon={<CopyIcon />} label={t("sessions.more.copyResume")} hint={resumeCommand(s)} onSelect={more(() => actions.onCopyResume(s))} />;
      case "stop":
        return <DropdownItem key={action} icon={<StopIcon />} label={t("sessions.actions.stop")} disabled={busy} onSelect={more(() => actions.onStop(s))} />;
      case "stopArchive":
        return <DropdownItem key={action} icon={<ArchiveIcon />} label={t("sessions.more.stopArchive")} tone="danger" onSelect={more(() => actions.onArchive(s))} />;
    }
  };
  const [developGroup, otherGroups] = moreGroups[0]?.[0] === "develop" ? [moreGroups[0], moreGroups.slice(1)] : [[], moreGroups];
  const moreMenu = moreGroups.length > 0 && (
    <Dropdown
      trigger={<MoreIcon />}
      triggerLabel={t("sessions.actions.more")}
      size="sm"
      align="end"
      isFloating
      hasChevron={false}
      isOpen={isMoreOpen}
      onToggle={() => setMoreOpen((open) => !open)}
      onClose={() => setMoreOpen(false)}
      closeLabel={t("sessions.more.close")}
      panelLabel={t("sessions.actions.more")}
    >
      {/* FR-231: « Lancer un dev » first, alone. */}
      {developGroup.map(moreItem)}
      {otherGroups.map((group, i) => (
        <Fragment key={group[0]}>
          {(i > 0 || developGroup.length > 0) && <DropdownSeparator />}
          {group.map(moreItem)}
          {/* FR-166, FR-228: the question sheet, then « Finir sans moi », close the first group. */}
          {i === 0 && sheetMore.map((item) => <DropdownItem key={item.label} icon={<SheetIcon />} label={item.label} hint={item.hint} disabled={item.disabled} onSelect={more(item.onSelect)} />)}
          {i === 0 && guidedFinish && <DropdownItem icon={<PlayIcon />} label={t("sessions.guided.alone")} hint={guidedFinish.block} disabled={guidedFinish.isPending || guidedFinish.block !== null} onSelect={more(() => setFinishAsked(true))} />}
        </Fragment>
      ))}
    </Dropdown>
  );
  const headButtons = isColumns && (
    <span className={styles.headButtons}>
      <IconButton label={isFullscreen ? t("sessions.detail.exitFullscreenHint") : t("sessions.detail.fullscreenHint")} aria-pressed={isFullscreen} onClick={onToggleFullscreen}>
        {isFullscreen ? <CollapseIcon /> : <ExpandIcon />}
      </IconButton>
      <IconButton label={t("sessions.detail.closeHint")} onClick={onClose}>
        <CloseIcon />
      </IconButton>
    </span>
  );
  const mergeHint = actions.mergeHintOf(s);
  const worked = workedText(s, now);
  const modelText = [s.model, s.effort].filter(Boolean).join(" · ");
  // FR-86: the request when it differs from the title.
  const requestLine = requestLineOf(s);
  // FR-219: a « Terminé » says why it asked no review.
  const noReview = noReviewReasonOf(s);
  const landingLine = landing.line;
  const landingEntry = landingLine?.kind === "entry" && landing.entryTo !== null ? { isFailed: landingLine.status === "failed", isAwaitingTest: landingLine.isAwaitingTest, onOpen: landing.entryTo } : null;
  // FR-235: a failed merge folded away leaves its dot on « Plus d'infos ».
  const isAlertShown = !areInfosOpen && landingEntry?.isFailed === true;
  const infosText = t(areInfosOpen ? "sessions.detail.infos.less" : "sessions.detail.infos.more");
  const infosLabel = isAlertShown ? `${infosText} · ${t("sessions.detail.landing.failed")}` : infosText;
  const testSwitch = testChoice && (
    <span className={styles.testSwitch}>
      <Switch label={t("sessions.testChoice.label")} size="sm" checked={testChoice.isTested} disabled={testChoice.isDisabled} title={testChoice.hint} onChange={testChoice.onChange} />
    </span>
  );
  // FR-235: what the three lines leave out, « État », « Branche » and « Modèle » where a phone cuts them.
  const infos = areInfosOpen && (
    <div id={infosId} className={styles.infos} role="group" aria-label={t("sessions.detail.infos.label")}>
      <Info label={t("sessions.detail.infos.state")} isWide narrowClass={isSmall ? undefined : styles.narrowOnly}>
        {stateLabel(s)}
      </Info>
      {/* Among them while they show, so that both share one height. */}
      {s.note && (
        <Info label={t("sessions.note.label")} isWide>
          <NoteText note={s.note} />
        </Info>
      )}
      {requestLine !== null && (
        <Info label={t("sessions.detail.infos.request")} isWide>
          {requestLine}
        </Info>
      )}
      {noReview !== null && (
        <Info label={t("sessions.detail.infos.review")} isWide>
          {t("sessions.review.whyNone", { reason: noReview })}
        </Info>
      )}
      {ticketSteps && (
        <Info label={t("sessions.detail.infos.steps")} isWide>
          {ticketSteps}
        </Info>
      )}
      {ticketChip && <Info label={t("sessions.detail.infos.ticket")}>{ticketChip}</Info>}
      {isSmall && s.branch && (
        <Info label={t("sessions.worktree.branch")}>
          <span className={styles.mono}>{s.branch}</span>
        </Info>
      )}
      {isSmall && modelText !== "" && (
        <Info label={t("sessions.detail.model")}>
          <span className={styles.mono}>{modelText}</span>
        </Info>
      )}
      {(s.origin !== null || (isGuidedStep(s) && !ticketSteps) || s.isBugMonitor) && (
        <Info label={t("sessions.detail.infos.origin")}>
          <OriginTag session={s} />
          {/* FR-224: a guided review's step, when no ticket's steps say it. */}
          {isGuidedStep(s) && !ticketSteps && t("sessions.guided.phase")}
          <BugCountChip session={s} monitorBugs={actions.monitorBugs} />
        </Info>
      )}
      {worktree !== null && (
        <Info label={t("sessions.detail.infos.worktree")}>
          <span className={styles.branch} title={t("sessions.worktree.name", { name: worktree })}>
            <TreeIcon />
            {/* sessions-live FR-159: its name with whether it is still there. */}
            {s.worktreeState === null ? worktree : <WorktreeStateTag session={s} />}
          </span>
        </Info>
      )}
      {/* FR-249: where the third line lacks its room. */}
      {testSwitch && (
        <Info label={t("sessions.detail.infos.test")} narrowClass={styles.testInfo}>
          {testSwitch}
        </Info>
      )}
      {(mergeHint || landingSession || landingEntry || s.landingVersion) && (
        <Info label={t("sessions.detail.infos.merge")}>
          {/* sessions-live FR-157: a session being landed keeps its « merge n/N ». */}
          {mergeHint && <MergeHint hint={mergeHint} onOpen={actions.onOpen} />}
          {landingLine !== null && landingLine.kind !== "entry" && (
            <button type="button" className={styles.launchedBy} onClick={() => actions.onOpen(landingLine.session.id)}>
              {t(`sessions.detail.landing.${landingLine.kind}`, { title: landingLine.session.title })}
            </button>
          )}
          {landingEntry && (
            <button type="button" className={`${styles.launchedBy} ${landingEntry.isFailed ? styles.mergeFailed : ""}`} onClick={landingEntry.onOpen}>
              {t(landingEntry.isFailed ? "sessions.detail.landing.failed" : landingEntry.isAwaitingTest ? "sessions.detail.landing.test" : "sessions.detail.landing.ready")}
            </button>
          )}
          {s.landingVersion !== null && (
            <span className={styles.mono}>{t(s.landingVersion.isPlanned ? "sessions.detail.landing.versionPlanned" : "sessions.detail.landing.version", { version: s.landingVersion.version })}</span>
          )}
        </Info>
      )}
      <Info label={t("sessions.detail.infos.dates")}>
        {createdText(s.createdAt, now)} · {t("sessions.detail.updated", { age: age(ageMs({ ...s, isArchived: false }, now)) })}
      </Info>
      {worked !== null && (
        <Info label={t("sessions.facts.worked")}>
          <span className={styles.worked} title={t("sessions.worked.title", { time: worked })}>
            {worked}
          </span>
        </Info>
      )}
      {(parent || follower) && (
        <Info label={t("sessions.detail.infos.related")}>
          {parent && (
            <button type="button" className={styles.launchedBy} onClick={() => actions.onOpen(parent.id)}>
              {t(s.researchFollows === parent.id ? "sessions.detail.follows" : "sessions.detail.launchedBy", { title: parent.title })}
            </button>
          )}
          {follower && (
            <button type="button" className={styles.launchedBy} onClick={() => actions.onOpen(follower.id)}>
              {t("sessions.detail.followedBy", { title: follower.title })}
            </button>
          )}
        </Info>
      )}
    </div>
  );
  // FR-19, FR-84: three lines, the state, the title and the actions useful now; the project, the branch and the context;
  // the type of work, the model and the ticket's step. A phone's says the state by its dot and the model by its family.
  const head = (
    <div className={`${styles.head} ${isPhone ? styles.phoneHead : ""}`}>
      <div className={styles.row}>
        {isPhone && (
          <IconButton label={t("sessions.detail.back")} onClick={onClose}>
            <BackIcon />
          </IconButton>
        )}
        <span className={styles.state}>
          {!isSmall && (
            <span className={styles.stateWords}>
              <StateLabel session={s} />
            </span>
          )}
          <span className={isSmall ? undefined : styles.stateDot}>
            <StateLabel session={s} isDotOnly />
          </span>
          {tag.isTag && <Tag>{tag.text}</Tag>}
        </span>
        <h2 className={styles.title} title={fullTitleOf(s) ?? s.title}>
          {s.title}
        </h2>
        <span className={styles.actions}>
          {line.map(lineButton)}
          {moreMenu}
        </span>
        {headButtons}
      </div>
      <div className={styles.meta}>
        <span className={styles.project} title={projectName}>
          {projectName}
        </span>
        {(baseCheckoutBranchOf(s) !== null || s.branch) && (
          <span className={styles.where}>
            {/* sessions-live FR-155: a session in the project's checkout works straight on its branch: said in its own colour. */}
            {baseCheckoutBranchOf(s) !== null ? (
              <BaseCheckoutTag session={s} />
            ) : (
              <span className={styles.branch} title={s.branch ?? undefined}>
                <BranchIcon />
                <span className={`${styles.mono} ${styles.oneLine}`}>{s.branch}</span>
              </span>
            )}
          </span>
        )}
        {s.contextTokens !== null && <ContextGauge session={s} label={isSmall ? undefined : t("sessions.context.short", { tokens: formatTokens(s.contextTokens) })} />}
        <button type="button" className={styles.infosToggle} title={infosLabel} aria-label={infosLabel} aria-expanded={areInfosOpen} aria-controls={areInfosOpen ? infosId : undefined} onClick={() => setInfosOpen((open) => !open)}>
          {isAlertShown && <span className={styles.alert} />}
          {!isSmall && <span className={styles.label}>{infosText}</span>}
          <ChevronDownIcon />
        </button>
      </div>
      <div className={styles.meta}>
        <span className={`${styles.lane} ${styles.oneLine}`} style={{ color: laneColor(s) }} title={workLabel(s)}>
          {workLabel(s)}
        </span>
        {isSmall ? (
          <ModelTag session={s} />
        ) : (
          modelText !== "" && (
            <span className={`${styles.mono} ${styles.model}`} title={modelText}>
              {modelText}
            </span>
          )
        )}
        {ticketStep}
        {testSwitch}
      </div>
      {s.note && !areInfosOpen && (
        <div className={styles.note} role="group" aria-label={t("sessions.note.label")} tabIndex={0}>
          <NoteText note={s.note} />
        </div>
      )}
      {infos}
      {guidedFinish && (
        <GuidedFinishDialog
          isOpen={isFinishAsked}
          title={guidedFinish.title}
          message={guidedFinish.message}
          isPending={guidedFinish.isPending}
          onConfirm={() => {
            setFinishAsked(false);
            guidedFinish.onFinish();
          }}
          onCancel={() => setFinishAsked(false)}
        />
      )}
    </div>
  );
  // sessions-live FR-158: a landing's merge strip, under the head: its segments, its version, the worktree it is on.
  const currentWork = landingWorks.find((w) => w.step === "merging" || w.step === "conflict") ?? (isLandingEnded(s) ? landingWorks.findLast((w) => w.step === "merged") : landingWorks.find((w) => w.step === "waiting"));
  const stripVersion = s.landingRelease?.version ?? s.landingVersion?.version;
  const isVersionPlanned = !s.landingRelease && s.landingVersion?.isPlanned === true;
  const mergeStrip = landingWorks.length > 0 && (
    <div className={styles.mergeStrip}>
      <LandingProgress works={landingWorks} />
      {stripVersion && (
        <span className={styles.version}>{t(isVersionPlanned ? "sessions.detail.landing.versionShortPlanned" : "sessions.detail.landing.versionShort", { version: stripVersion })}</span>
      )}
      {currentWork && (
        <span className={styles.now}>
          <b>{t(`sessions.landingWork.step.${currentWork.step}`)}</b>
          {" · "}
          {currentWork.step === "merged" && currentWork.commit ? (
            <>
              <span className={styles.mono}>{currentWork.commit.sha.slice(0, 7)}</span> {currentWork.commit.subject}
            </>
          ) : (
            currentWork.title
          )}
        </span>
      )}
      <span className={styles.spacer} />
      <Button size="sm" variant="ghost" onClick={() => (isColumns ? onPanel("session") : onNarrowTab("session"))}>
        {t("sessions.detail.landing.progressLink")}
        <ChevronRightIcon />
      </Button>
    </div>
  );
  // FR-19, FR-28: « Peut se fermer » or « Pas encore » in the dock, a click showing the panel's « Session ».
  const showSession = () => (isColumns ? onPanel("session") : onNarrowTab("session"));
  const closeChip = !s.isOutsideSelo && !isLaunch(s) && (
    <button type="button" className={`${styles.closeChip} ${blockers.length === 0 ? styles.closeYes : ""}`} title={closeText(s)} onClick={showSession}>
      {blockers.length === 0 ? <CheckIcon /> : <WarningIcon />}
      {t(blockers.length === 0 ? "sessions.dock.canClose" : "sessions.close.notYet")}
    </button>
  );
  // sessions-live FR-19: the dock under the thread: what the session waits on, a landing's end or « Action suivante »,
  // then « Répondre »; folded to its head with its chevron.
  // FR-216: a held entry's review leads the dock too, whatever the session's state.
  const dockKind = dockKindOf(s, { isAwaited: awaited !== null || Boolean(reviewPanel), hasNext: next.length > 0 && !isQuotaWaiting(s) });
  const instanceWait = isInstanceWaiting(s) ? s.instanceWait : null;
  const dockHead = {
    instance: {
      icon: <HourglassIcon />,
      hue: isTodo(s) ? styles.dockWarn : styles.dockCalm,
      title: instanceWait === null ? "" : instanceLeadText(instanceWait, projectName, actions.titleOf, now),
      aside: (instanceWait && placeText(instanceWait)) ?? undefined,
    },
    awaited: { icon: awaited && <AwaitedIcon kind={awaited.kind} isMuted={!isTodo(s)} />, hue: !isTodo(s) ? styles.dockCalm : awaited?.kind === "error" ? styles.dockDanger : styles.dockWarn, title: t("sessions.detail.awaited"), aside: awaited?.label },
    mergeDone: { icon: <CheckIcon />, hue: styles.dockLanding, title: t("sessions.dock.mergeDone"), aside: undefined },
    next: { icon: <PromptIcon />, hue: styles.dockNext, title: t("sessions.actions.next"), aside: undefined },
    reply: { icon: <ChatIcon />, hue: styles.dockCalm, title: calmText(s), aside: undefined },
  }[dockKind];
  // sessions-live FR-177: while the session's only wait is an open question set, « Répondre » answers what the carousel
  // left unanswered with its text, the options picked kept, through the carousel's own sends.
  const [answerDraft, setAnswerDraft] = useState<AnswerDraft>({});
  // The hook's set takes it whatever the CLI mode, a dev agent switched off aside (FR-71).
  const answerSet =
    reply?.canAnswerWait === true && (s.replyBlock === "waiting" || s.replyBlock === "cli_off") ? answerSetOf(s.waits, now, (stamp) => waitAnswers.outcomeOf(stamp) !== null) : null;
  const setQuestions = answerSet?.flatMap((w) => w.questions ?? []) ?? [];
  // Every question already answered in the carousel: the text would go nowhere, so « Envoyer » waits with its reason.
  const isSetAnswered = answerSet !== null && isAnswerComplete(setQuestions, answerDraft);
  const shownReply: typeof reply =
    reply === null || answerSet === null
      ? reply
      : {
          ...reply,
          reason: isSetAnswered ? t("sessions.reply.answerComplete") : null,
          isQueue: false,
          isAnswer: !isSetAnswered,
          isPending: waitAnswers.isBusy,
          error: null,
          onSend: (text, _attachments, onSent) => waitAnswers.onSend(answersByWaitOf(answerSet, { answers: composerAnswersOf(setQuestions, answerDraft, text) }), onSent),
        };
  const waitReason = s.waits.length > 0 ? (shownReply?.reason ?? null) : null;
  // A review folds « Répondre » to its line, so that its answers keep the dock's room on a phone (FR-216).
  const isReplyFolded = reply !== null && (dockKind === "next" || dockKind === "mergeDone" || dockKind === "instance" || waitReason !== null || Boolean(reviewPanel)) && replyHeld === null;
  const replyLineText = waitReason === null ? t("sessions.dock.replyLine") : t("sessions.reply.inlineOff", { reason: waitReason });
  const replyLine = isReplyFolded && (
    <button type="button" className={styles.replyLine} title={waitReason ?? undefined} onClick={() => setReplyHeld("opened")}>
      {replyLineText}
    </button>
  );
  // On a phone, under a single wait, it scrolls with the options.
  const isLineInWait = isSmall && onlyWait !== undefined && dockKind === "awaited";
  const handOver = instanceWait && handOverOf(instanceWait);
  // What leads the dock scrolls on its own, so that « Répondre » stays in sight under it.
  const dockBody = (
    <>
      <div className={styles.dockMain} data-give={48}>
        {instanceWait !== null && instanceHandOver !== null && handOver !== null && (
          <div className={styles.handOver}>
            <InstanceHandOver wait={instanceWait} state={instanceHandOver} />
            {handOver.hint !== null && <span className={styles.handOverHint}>{handOver.hint}</span>}
            {instanceHandOver.error !== null && <ErrorMessage>{instanceHandOver.error}</ErrorMessage>}
          </div>
        )}
        {dockKind === "awaited" && s.waits.length > 0 && (
          <WaitList waits={s.waits} now={now} answers={waitAnswers} isPhone={isSmall} end={isLineInWait && replyLine} onDraft={setAnswerDraft} />
        )}
        {dockKind === "awaited" && commitBody && <pre className={styles.commitBody}>{commitBody}</pre>}
        {dockKind === "awaited" && reviewPanel}
        {dockKind === "next" && nextBody}
        {dockKind === "mergeDone" && archiveMerge !== null && (
          <div className={styles.mergeDone}>
            <Button size="sm" disabled={archiveMerge.isPending} onClick={archiveMerge.onArchive}>
              <ArchiveIcon />
              {t("sessions.detail.landing.archive", { count: archiveMerge.count })}
            </Button>
          </div>
        )}
        {/* sessions-live FR-151: a launch has no conversation yet, so its queued messages show above « Répondre ». */}
        {queued && isLaunch(s) && <QueuedList queued={queued} />}
      </div>
      {shownReply &&
        (isReplyFolded ? (
          !isLineInWait && replyLine
        ) : (
          <div className={styles.reply}>
            <ReplyForm
              {...shownReply}
              onUse={() => setReplyHeld((held) => held ?? "used")}
              onIdle={(isSent) => setReplyHeld((held) => (isSent || held === "used" ? null : held))}
            />
          </div>
        ))}
    </>
  );
  const dockId = useId();
  const isFieldOpen = reply !== null && !isReplyFolded;
  // An archived session with nothing to lead and no reply has no dock.
  const dock = (dockKind !== "reply" || reply !== null || (queued && isLaunch(s))) && (
    <Dock
      label={dockHead.title}
      tone={dockHead.hue}
      isAwaited={dockKind === "awaited" || dockKind === "instance"}
      isTall={Boolean(reviewPanel)}
      isFolded={isDockFolded}
      isExact={isFieldOpen}
      height={isFieldOpen ? dockHeights.reply : dockHeights.content}
      onHeight={(height) => onDockHeight(isFieldOpen ? "reply" : "content", height)}
    >
      <div className={styles.dockHead} data-hold>
        <span className={styles.dockIcon}>{dockHead.icon}</span>
        <span className={`${styles.dockSay} ${isDockFolded ? styles.cut : ""}`} data-give={33}>
          <span className={styles.dockName}>
            <b className={styles.dockTitle}>{dockHead.title}</b>
            {dockHead.aside && <span className={styles.dockAside}>{dockHead.aside}</span>}
          </span>
          {dockKind === "awaited" && awaitedText && (
            <span className={`${styles.dockText} ${awaited.isCode ? styles.mono : ""}`} title={isDockFolded ? awaitedText : undefined} data-give={33}>
              {awaitedText}
            </span>
          )}
        </span>
        {/* sessions-live FR-153: « J'ai lu » on what the session asks, not read yet. */}
        {(dockKind === "awaited" || dockKind === "instance") && isTodo(s) && s.attention?.isRead === false && <AttentionRead isPending={waitAnswers.isReadingAttention} onRead={waitAnswers.onReadAttention} />}
        {isQuotaWaiting(s) && (
          <Button size="sm" disabled={quotaCancel.isPending} title={t("sessions.quotaWait.cancelHint")} onClick={quotaCancel.onCancel}>
            {t(quotaCancel.isPending ? "sessions.quotaWait.cancelling" : "sessions.quotaWait.cancel")}
          </Button>
        )}
        {(dockKind === "next" || dockKind === "mergeDone") && closeChip}
        <IconButton label={t(isDockFolded ? "sessions.dock.unfold" : "sessions.dock.fold")} aria-expanded={!isDockFolded} aria-controls={dockId} onClick={() => onDockFolded(!isDockFolded)}>
          {isDockFolded ? <ChevronRightIcon /> : <ChevronDownIcon />}
        </IconButton>
      </div>
      <div id={dockId} className={styles.dockBody} hidden={isDockFolded}>
        {dockBody}
      </div>
    </Dock>
  );
  // sessions-live FR-67: the thread, the centre's main surface; a launch the export has not seen yet has none (FR-80).
  const threadBody = (
    <>
      {mergeStrip}
      {guidedFollowUp && (
        <div className={styles.followUp}>
          <button type="button" className={styles.launchedBy} onClick={() => actions.onOpen(guidedFollowUp.id)}>
            {t("sessions.guidedLaunch.followUp", { session: guidedFollowUp.title })}
          </button>
        </div>
      )}
      {guidedPanel && (
        <div className={styles.guidedSwitch}>
          <Segmented
            label={t("sessions.guided.label")}
            value={isThreadShown ? "thread" : "review"}
            onChange={(shown) => setThreadShown(shown === "thread")}
            options={[
              { value: "review", label: t("sessions.guided.showReview") },
              { value: "thread", label: t("sessions.guided.showThread") },
            ]}
          />
        </div>
      )}
      {guidedPanel && !isThreadShown ? (
        <div className={styles.thread}>{guidedPanel}</div>
      ) : (
        <div className={styles.thread}>{!isLaunch(s) && <ConversationThread thread={conversation} now={now} bugFixes={bugFixes} bugTickets={bugTickets} queued={queued} isOrchestrator={s.isOrchestrator} />}</div>
      )}
      {/* FR-229: below 640 px, a guided review waiting gives the editor the room; its own buttons answer it, « Fil » shows the dock. */}
      {!(isSmall && guidedPanel && !isThreadShown && s.guidedReview?.isWaiting === true) && dock}
    </>
  );
  // sessions-live FR-83: the panel's « Session »: the work's « Récap » card, its ticket and noted bugs, a landing's
  // progress, then whether it can close, its recap, its sub-sessions and how it ran.
  const sessionTab = (
    <div className={styles.scroll}>
      <div className={styles.sections}>
        {!isLaunch(s) && <div className={styles.notify}><NotifySwitch session={s} flags={actions.flags} /></div>}
        {(recapCard || ticket || notedBugs || developBlock) && (
          <div className={`${styles.recapStack} ${styles.panelTop}`}>
            {developBlock}
            {recapCard}
            {ticket}
            {notedBugs}
          </div>
        )}
        {landingSections}
        {closeSection}
        {recapSection}
        {childrenSection}
        {trailSection}
      </div>
    </div>
  );
  const tabs = panelTabsOf({ isOutsideSelo: s.isOutsideSelo, isLaunch: isLaunch(s) });
  const tab = shownPanelTab(tabs, panelTab);
  // Below 1024 px, a panel tab the session lacks shows « Fil ».
  const narrowShown: NarrowTab = narrowTab !== "thread" && tabs.includes(narrowTab) ? narrowTab : "thread";
  const panelOf = (shown: PanelTab) =>
    shown === "session" ? (
      sessionTab
    ) : (
      <div className={styles.scroll}>
        <div className={styles.sections}>
          {shown === "files" ? (
            <div className={styles.files}>{filesTab}</div>
          ) : (
            <>
              {!isLaunch(s) && usageSection}
              {agentsSection}
              {settingsSection}
            </>
          )}
        </div>
      </div>
    );
  const counts = { files: s.touchedFiles.length, thread: condenseMessages(conversation.messages).length };
  if (isColumns) {
    return (
      <>
        <section className={`${styles.column} ${styles.centre}`} aria-label={t("sessions.detail.label")}>
          {head}
          {threadBody}
        </section>
        {between}
        {isPanelOpen ? (
          <section className={`${styles.column} ${styles.panel}`} aria-label={t("sessions.detail.panel")}>
            <div className={styles.panelHead}>
              <PanelTabs tabs={tabs} shown={tab} counts={counts} onShow={(next) => onPanel(next as PanelTab)} panelId={panelId} />
              <IconButton label={t("sessions.detail.foldPanel")} onClick={() => onPanel(null)}>
                <ChevronRightIcon />
              </IconButton>
            </div>
            <div id={panelId} role="tabpanel" className={styles.tabBody}>
              {panelOf(tab)}
            </div>
          </section>
        ) : (
          // FR-83: folded, a rail of the tabs' icons, a click opening the panel on one.
          <nav className={`${styles.column} ${styles.rail}`} aria-label={t("sessions.detail.panel")}>
            {tabs.map((each) => (
              <button key={each} type="button" className={styles.railTab} aria-label={t(`sessions.detail.tab.${each}`)} title={t(`sessions.detail.tab.${each}`)} onClick={() => onPanel(each)}>
                {TAB_ICONS[each]}
                {each === "files" && counts.files > 0 && <span className={styles.railCount}>{counts.files}</span>}
                <span className={styles.railLabel} aria-hidden="true">
                  {t(`sessions.detail.tab.${each}`)}
                </span>
              </button>
            ))}
            <span className={styles.railSep} />
            <IconButton label={t("sessions.detail.openPanel")} onClick={() => onPanel(tab)}>
              <PanelIcon />
            </IconButton>
          </nav>
        )}
      </>
    );
  }
  return (
    <section className={`${styles.column} ${styles.single}`} data-guided={(Boolean(guidedPanel) && !isThreadShown && narrowShown === "thread") || undefined} aria-label={t("sessions.detail.label")}>
      {head}
      <PanelTabs tabs={["thread", ...tabs]} shown={narrowShown} counts={counts} onShow={onNarrowTab} panelId={panelId} />
      <div id={panelId} role="tabpanel" className={styles.tabBody}>
        {narrowShown === "thread" ? threadBody : panelOf(narrowShown)}
      </div>
    </section>
  );
}

// sessions-live FR-235: one line of the infos, its name then what it holds; `isWide`: over both columns;
// `narrowClass`: shown only while a narrow centre leaves it out of the head.
function Info({ label, isWide = false, narrowClass = "", children }: { label: string; isWide?: boolean; narrowClass?: string | undefined; children: ReactNode }) {
  return (
    <div className={`${styles.info} ${isWide ? styles.wide : ""} ${narrowClass}`}>
      <span className={styles.key}>{label}</span>
      <div className={styles.infoValue}>{children}</div>
    </div>
  );
}

const TAB_ICONS: Record<NarrowTab, ReactNode> = { thread: <ChatIcon />, session: <DoorIcon />, details: <SlidersIcon />, files: <FolderIcon /> };

// sessions-live FR-83, FR-84: the tabs, each with its count; ← and → move between them once one is focused.
function PanelTabs({
  tabs,
  shown,
  counts,
  onShow,
  panelId,
}: {
  tabs: NarrowTab[];
  shown: NarrowTab;
  counts: Partial<Record<NarrowTab, number>>;
  onShow: (tab: NarrowTab) => void;
  panelId: string;
}) {
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const next = tabs[(tabs.indexOf(shown) + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
    if (next === undefined) return;
    onShow(next);
    e.currentTarget.querySelector<HTMLButtonElement>(`[data-tab="${next}"]`)?.focus();
  };
  return (
    <div className={styles.tabs} role="tablist" onKeyDown={onKeyDown}>
      {tabs.map((tab) => (
        <button
          key={tab}
          type="button"
          role="tab"
          data-tab={tab}
          className={`${styles.tab} ${styles[`tab-${tab}`] ?? ""}`}
          aria-selected={tab === shown}
          aria-controls={panelId}
          tabIndex={tab === shown ? 0 : -1}
          title={t(`sessions.detail.tab.${tab}`)}
          onClick={() => onShow(tab)}
        >
          {TAB_ICONS[tab]}
          <span className={styles.tabLabel}>{t(`sessions.detail.tab.${tab}`)}</span>
          {counts[tab] ? <span className={styles.tabCount}>{counts[tab]}</span> : null}
        </button>
      ))}
    </div>
  );
}

const HUES = {
  muted: styles.hueMuted,
  warn: styles.hueWarn,
  danger: styles.hueDanger,
  close: styles.hueClose,
  recap: styles.hueRecap,
  agents: styles.hueAgents,
  usage: styles.hueUsage,
  trail: styles.hueTrail,
  landing: styles.hueLanding,
};

// A section: its heading (the icon in the section's own hue, the title and, for a list, how many it holds)
// folds and unfolds it (sessions-live FR-31).
function Section({
  icon,
  hue,
  title,
  count,
  summary,
  aside,
  isEmpty,
  isFolded,
  onToggle,
  children,
}: {
  icon: ReactNode;
  hue: keyof typeof HUES;
  title: string;
  count?: number;
  // What the heading keeps showing while the section is folded.
  summary?: ReactNode;
  // What the heading shows folded or not, after the summary.
  aside?: ReactNode;
  // Nothing more than the summary to show: the heading alone, with no chevron.
  isEmpty: boolean;
  isFolded: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const bodyId = useId();
  if (isEmpty) {
    return (
      <section className={styles.section}>
        <h3 className={styles.sectionTitle}>
          <span className={`${styles.sectionToggle} ${styles.still}`}>
            <span className={`${styles.chip} ${HUES[hue]}`}>{icon}</span>
            {title}
            {summary ? <span className={styles.summary}>{summary}</span> : null}
          </span>
        </h3>
      </section>
    );
  }
  return (
    <section className={styles.section}>
      <h3 className={styles.sectionTitle}>
        <button type="button" className={styles.sectionToggle} aria-expanded={!isFolded} aria-controls={bodyId} onClick={onToggle}>
          <span className={`${styles.chip} ${HUES[hue]}`}>{icon}</span>
          {title}
          {count ? <span className={styles.count}>{count}</span> : null}
          {isFolded && summary ? <span className={styles.summary}>{summary}</span> : null}
          {aside ? (
            <span className={styles.aside}>
              {isFolded && summary ? " · " : null}
              {aside}
            </span>
          ) : null}
          <span className={styles.fold}>{isFolded ? <ChevronRightIcon /> : <ChevronDownIcon />}</span>
        </button>
      </h3>
      <div id={bodyId} className={styles.sectionBody} hidden={isFolded}>
        {children}
      </div>
    </section>
  );
}
