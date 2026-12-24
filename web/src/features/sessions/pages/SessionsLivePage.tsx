import { Fragment, lazy, Suspense, useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "react-router";
import { useBugsQuery } from "../../bugs/data/useBugsQuery.ts";
import { useCloseWorkbench, useOpenWorkbench } from "../../workbench/data/useOpenWorkbench.ts";
import { useServersQuery } from "../../servers/data/useServers.ts";
import { projectSummaryText, projectToneOf } from "../../servers/ui/servers.ts";
import { fixBlockOf, fixBlockText, fixProjectOf, fixTextOf, monitorCount, type Bug } from "../../bugs/ui/bugView.ts";
import { devLaunchDefaultsOf, type DevLaunch } from "../../workbench/ui/devLaunch.ts";
import { useHandOffMutation, useLaunchQaMutation, useStartResearchMutation, WorkbenchFailure } from "../../workbench/data/useWorkbench.ts";
import { sessionTestHint } from "../../workbench/ui/testChoice.ts";
import { errorText as handOffErrorText } from "../../workbench/ui/workbenchView.ts";
import { useSessionRecap } from "../../workbench/data/useSessionRecap.ts";
import { TestDialogs, type TestAsk } from "../../workbench/ui/TestDialogs.tsx";
import { RecapCard } from "../../workbench/ui/RecapCard.tsx";
import { useArchivedTicketsQueries, useTicketsQueries, useTicketsQuery } from "../../workbench/data/useTickets.ts";
import { hiddenWorksOf, mergeHintOf, withoutHidden, workViewsOf } from "../ui/landingWorks.ts";
import { SessionBug, SessionTicket, TicketStatusChip, TicketStep, TicketSteps } from "../../workbench/ui/TicketParts.tsx";
import { sessionStepOf } from "../../workbench/ui/ticketMove.ts";
import { ticketPillOf } from "../../workbench/ui/ticketPill.ts";
import { ticketOfSession } from "../../workbench/ui/ticketSessions.ts";
import { freePresetOf } from "../../workbench/ui/launcher.ts";
import { ProjectTicketDialog } from "../../workbench/pages/ProjectTicketDialog.tsx";
import { useAppHeaderSlots, useHiddenAppHeader } from "../../../shared/lib/appHeader.ts";
import { useSessionFlags } from "../data/useSessionFlags.ts";
import { copyText } from "../../../shared/lib/clipboard.ts";
import { t } from "../../../shared/lib/i18n/index.ts";
import { readStored, writeStored } from "../../../shared/lib/storage.ts";
import { useNow } from "../../../shared/lib/useNow.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog.tsx";
import { EmptyState } from "../../../shared/ui/EmptyState.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { Grip } from "../../../shared/ui/Grip.tsx";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { FocusIcon, OpenIcon } from "../../../shared/ui/icons.tsx";
import { Toast, type ToastTone } from "../../../shared/ui/Toast.tsx";
import {
  archivedSessions,
  fullOf,
  olderArchivedCount,
  withOlderArchived,
  closedSessions,
  countsOf,
  groupSessions,
  agentsMissingFrom,
  agentKindOfSession,
  isClosedToValidate,
  agentKeyOf,
  isLaunch,
  isOpen,
  shownReviewOf,
  landingLineOf,
  mergeArchiveBatchesOf,
  matches,
  mergedSessionsOf,
  openCountByProject,
  todoCountByProject,
  PROJECTS_FOLDED_KEY,
  SUB_SESSIONS_FOLDED_KEY,
  unfoldedSessions,
  withoutArchivedChildren,
  type Block,
  type Bucket,
  type Filters,
  type Grouping,
  type Nested,
  type Project,
  type Session,
  isGuidedStep,
} from "../data/sessionView.ts";
import { useArchiveSessionMutation } from "../data/useArchiveSessionMutation.ts";
import { useReview } from "../data/useReview.ts";
import { useGuidedReview } from "../data/useGuidedReview.ts";
import { useLaunchedReview } from "../data/useLaunchedReview.ts";
import { GuidedLaunchButton, GuidedReviewPanel, LaunchedReviewPanel } from "../ui/GuidedReviewPanel.tsx";
import { aloneTextOf, endBlockText, endToastOf, followUpOf, guidedBlockText, guidedErrorText, isLaunchOffered, isUnsentLaunched, mergedNoteOf, preparationOf, retryBlockText, sendBlockText, sentToastOf } from "../ui/guidedView.ts";
import { DEFAULT_EDITOR } from "../../../shared/lib/codeEditor.ts";
import { ReviewPanel } from "../ui/ReviewPanel.tsx";
import { isBlueprintOf, lineTotals, reviewErrorText, reviewPositionOf, untestedMergeOf, validatedHint } from "../ui/reviewView.ts";
import { useRecreateSessionMutation } from "../data/useRecreateSessionMutation.ts";
import { useConsultOnLeave } from "../data/useConsultOnLeave.ts";
import { useUsageQuotasQuery } from "../data/useUsageQuotasQuery.ts";
import { useArchiveSessionsMutation } from "../data/useArchiveSessionsMutation.ts";
import { useProjectLogosQuery } from "../data/useProjectLogosQuery.ts";
import { useSaveProjectLogoMutation } from "../data/useSaveProjectLogoMutation.ts";
import { useOlderArchivedQuery } from "../data/useOlderArchivedQuery.ts";
import { useSessionQuery } from "../data/useSessionQuery.ts";
import { useSessionLookupsQuery } from "../data/useSessionLookupsQuery.ts";
import { SessionRefsContext, type SessionRefs } from "../ui/SessionRefText.tsx";
import { atRef, fullIdsIn, resolveRef } from "../ui/sessionRefs.ts";
import { refListsOf } from "../ui/refLists.tsx";
import { useSessionsQuery } from "../data/useSessionsQuery.ts";
import { useTestChoiceMutation } from "../data/useTestChoiceMutation.ts";
import { useFileDiffQuery } from "../data/useFileDiffQuery.ts";
import { useConversationQuery } from "../data/useConversationQuery.ts";
import { useFileSummaryQuery } from "../data/useFileSummaryQuery.ts";
import { useSessionTrailsQuery } from "../data/useSessionTrailsQuery.ts";
import { FilesWindow } from "../ui/FilesWindow.tsx";
import { useSaveNoteMutation } from "../data/useSaveNoteMutation.ts";
import { useBugReportMutation } from "../data/useBugReportMutation.ts";
import { FeedbackDialog, type FeedbackKind } from "../ui/FeedbackDialog.tsx";
import { bugReportBlock, bugReportErrorText, bugReportToast, feedbackCommand } from "../ui/feedback.ts";
import { useStopSessionMutation } from "../data/useStopSessionMutation.ts";
import { useCancelQuotaWaitMutation } from "../data/useCancelQuotaWaitMutation.ts";
import { useStopTurnMutation } from "../data/useStopTurnMutation.ts";
import { useReplyQueue } from "../data/useReplyQueue.ts";
import { useReplySessionMutation } from "../data/useReplySessionMutation.ts";
import { useAnswerWaitMutation, type WaitAnswerBody } from "../data/useAnswerWaitMutation.ts";
import { useReadAttentionMutation } from "../data/useReadAttentionMutation.ts";
import { isResolvedCode, sentOutcomeOf, type WaitOutcome } from "../ui/waits.ts";
import type { WaitAnswers } from "../ui/WaitList.tsx";
import { isInterruptible, isQueueable, replyBlockText, replyErrorText, replyOptions } from "../ui/reply.ts";
import { uploadAttachment } from "../data/uploadAttachment.ts";
import type { InlineReply } from "../ui/InlineReply.tsx";
import { useUnarchiveSessionMutation } from "../data/useUnarchiveSessionMutation.ts";
import { useBlueprintDetails } from "../../projects/data/useBlueprintDetails.ts";
import { useFetchProjects, useProjectsQuery } from "../../projects/data/useProjectsQuery.ts";
import { BlockedCommand } from "../ui/BlockedCommand.tsx";
import { NewSessionDialog, type AgentPicker } from "../ui/NewSessionDialog.tsx";
import { LaunchFailure, useLaunchSessionMutation } from "../data/useLaunchSessionMutation.ts";
import { useBugMonitorMutation } from "../data/useBugMonitorMutation.ts";
import { useDevAgentMutation } from "../data/useDevAgentMutation.ts";
import { useAgentMutation } from "../data/useAgentMutation.ts";
import { isSameAgent, type AgentActions } from "../ui/AgentControls.tsx";
import { useCliLaunchQuery } from "../../settings/data/useCliLaunchQuery.ts";
import { usePluginVersionsQuery } from "../../settings/data/usePluginVersionsQuery.ts";
import { launchModelsOf, modelLabel, modelOptions, optionOf, type LaunchModel } from "../../settings/ui/launchModels.ts";
import { AskError, SettleError, useDevelopResearchMutation, useQuestions } from "../../projects/data/useQuestions.ts";
import { AskForm } from "../../projects/ui/AskForm.tsx";
import { QuestionList } from "../../projects/ui/QuestionList.tsx";
import { askErrorText, settleErrorText, settlingKey } from "../../projects/ui/questions.ts";
import { AgentsLine } from "../ui/AgentsLine.tsx";
import { agentEntriesOf, agentName, autoUnfoldOf, FOLDED_KEY, parseFolded, toggleFolded } from "../ui/agentsStrip.ts";
import { ResearcherPanel } from "../ui/ResearcherPanel.tsx";
import { CategoryLine } from "../ui/CategoryLine.tsx";
import { CATEGORY_AGENT, categoryAutoText, categoryBadges, categoryCalmText, categoryCount, categoryKey, isRecetteFull, splitCategories, underLine, UNFOLDED_KEY, type CategoryGroup } from "../ui/categories.ts";
import { useProjectSettingsQuery, useShownProjectQuestions } from "../../settings/data/useProjectSettingsQuery.ts";
import { newSessionBlock } from "../../settings/ui/settingsForm.ts";
import { PREFS_KEY, canOrchestrateFrom, launchFailureText, nextLaunchOf, orchestratePresetOf, subSessionPresetOf, canAddSubSession, parsePrefs, projectOfFolder, type LaunchRequest, type NewSessionForm } from "../ui/newSession.ts";
import { launchChoiceOf, launchedPlaceOf, nextTargetOf, type LaunchPlace } from "../ui/launchChoice.ts";
import { launchedNextOf, nextWithOptions, relaunchConfirmOf, withLocalNextLaunches, type LocalNextLaunch } from "../ui/nextLaunched.ts";
import { SessionCards } from "../ui/SessionCards.tsx";
import { panelTabsOf, parseFoldedSections, parsePanelTab, shownPanelTab, toggleSection, type FoldedSections, type NarrowTab, type PanelTab } from "../ui/detailSections.ts";
import type { BugFixes } from "../ui/ConversationThread.tsx";
import { SessionDetail, useIsSmall, type DockHeights } from "../ui/SessionDetail.tsx";
import { NoteDialog } from "../ui/NoteDialog.tsx";
import { RenameDialog } from "../ui/RenameDialog.tsx";
import { useSaveNameMutation } from "../data/useSaveNameMutation.ts";
import { QuestionSheetView } from "../../question-sheets/pages/QuestionSheetView.tsx";
import { useSheetEntry } from "../../question-sheets/pages/useSheetEntry.tsx";
import { SheetChips } from "../../question-sheets/ui/SheetEntry.tsx";
import { NoteText } from "../ui/SessionBits.tsx";
import { LogoEditor, LogoTile } from "../ui/ProjectLogo.tsx";
import { logoOf } from "../ui/projectLogo.ts";
import { ProjectTabs } from "../ui/ProjectTabs.tsx";
import { ArchivedToggle, ClosedHeader, ProjectHeader, SessionGroup, StatusHeader } from "../ui/SessionGroup.tsx";
import { SessionList, type SessionActions } from "../ui/SessionList.tsx";
import { SessionMenu } from "../ui/SessionMenu.tsx";
import { sessionMenuOf } from "../ui/sessionMenu.ts";
import { useRowMenu, type RowMenu } from "../ui/useRowMenu.ts";
import { SelectionBar } from "../ui/SelectionBar.tsx";
import { SessionsHeader } from "../ui/SessionsHeader.tsx";
import { SettingsBar, type View } from "../ui/SettingsBar.tsx";
import { changedSettingsCount } from "../ui/listSettings.ts";
import { SESSIONS_SETTINGS_KEY, hiddenProjectsOf, hidingOf, movedTo, orderedBy, projectOrderOf, projectTabOf, shownTabOf } from "../ui/projectOrder.ts";
import { DEFAULT_LIST_COLUMN, DEFAULT_SIDE_COLUMN, MIN_CENTRE_COLUMN, MIN_LIST_COLUMN, MIN_SIDE_COLUMN, GRIP_COLUMN, PANEL_WIDTH_STEP, clampColumns, parsePanelWidth } from "../ui/panelWidth.ts";
import { age, archiveConfirmOf, archiveErrorText, bulkArchiveConfirmOf, mergeArchiveToastOf, nextCommand, nextCommands, openLinkOf, pluginLinesOf, pluginMarksOf, pluginsText, requestText, resumeCommand, sessionPillOf, stopConfirmOf, toneOf, workLabel, type Confirm, type NextCommand } from "../ui/sessionText.ts";
import { DetailSwitch } from "../ui/DetailSwitch.tsx";
import { frontOf, type Front } from "../ui/detailSwitch.ts";
import { comboOf, shortcutOf, shortcutParts } from "../../settings/ui/shortcut.ts";
import { ActionFailure } from "../data/actionFailure.ts";
import { buildFileTree, orderedFiles } from "../ui/fileTree.ts";
import styles from "./SessionsLivePage.module.css";

// sessions-live FR-08, FR-19, FR-27, FR-31, FR-58 and FR-83: the view, the grouping, the columns' widths, the dock's heights, the panel's tab, the
// folded sections and the zen mode are remembered in the browser.
interface Settings {
  view: View;
  grouping: Grouping;
  // The list's and the panel's widths chosen with their grips; null: their default.
  listWidth: number | null;
  sideWidth: number | null;
  panelTab: PanelTab;
  // sessions-live FR-83: the panel open on its tab, else folded into its rail (the default); FR-19: the dock folded.
  isSideOpen: boolean;
  isDockFolded: boolean;
  // FR-19: the dock's heights set with its grip, null: automatic.
  dockHeights: DockHeights;
  foldedSections: FoldedSections;
  // The unchecked projects, not the checked ones: a project that appears later shows by default.
  hiddenProjectIds: string[];
  // sessions-live FR-05: the projects' order the person set, empty until they move one.
  projectOrder: string[];
  // sessions-live FR-238: the project whose tab shows it alone; null: « Tous ».
  projectTab: string | null;
  isZen: boolean;
  // sessions-live FR-140: « Ranger recherches et recettes », on by default.
  areCategoriesShown: boolean;
}

function readSettings(): Settings {
  const raw = readStored(SESSIONS_SETTINGS_KEY);
  const o = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const dock = typeof o.dockHeights === "object" && o.dockHeights !== null ? (o.dockHeights as Record<string, unknown>) : {};
  return {
    view: o.view === "cards" ? "cards" : "list",
    grouping: o.grouping === "status" || o.grouping === "none" ? o.grouping : "project",
    listWidth: parsePanelWidth(o.listWidth),
    sideWidth: parsePanelWidth(o.sideWidth),
    panelTab: parsePanelTab(o.panelTab),
    isSideOpen: o.isSideOpen === true,
    isDockFolded: o.isDockFolded === true,
    dockHeights: { reply: parsePanelWidth(dock.reply), content: parsePanelWidth(dock.content) },
    foldedSections: parseFoldedSections(o.foldedSections),
    hiddenProjectIds: hiddenProjectsOf(o),
    projectOrder: projectOrderOf(o),
    projectTab: projectTabOf(o),
    isZen: o.isZen === true,
    areCategoriesShown: o.areCategoriesShown !== false,
  };
}

interface ToastState {
  // A new id per message: the toast restarts its entrance and its timer.
  id: number;
  title: string;
  tone?: ToastTone;
  // The desktop app opened the session: the open icon instead of the check.
  isOpened?: boolean;
  hint?: string;
  // A command the browser refused to copy: shown selected, to copy by hand.
  blockedCommand?: string;
}

// sessions-live FR-27, FR-84: three columns from 1024 px, one below.
const NARROW = "(max-width: 1023px)";
const WorkbenchModal = lazy(async () => ({ default: (await import("../../workbench/pages/WorkbenchModal.tsx")).WorkbenchModal }));
const ServerModal = lazy(async () => ({ default: (await import("../../servers/pages/ServerModal.tsx")).ServerModal }));
const ProjectSettingsWindow = lazy(async () => ({ default: (await import("../../projects/pages/ProjectSettingsWindow.tsx")).ProjectSettingsWindow }));
const ProjectScratchpadWindow = lazy(async () => ({ default: (await import("../../projects/pages/ProjectScratchpadWindow.tsx")).ProjectScratchpadWindow }));
const subscribeNarrow = (onChange: () => void) => {
  const media = window.matchMedia(NARROW);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
};
const isNarrowNow = () => window.matchMedia(NARROW).matches;

// A key typed outside a text field and with no window open (sessions-live FR-07, FR-58); a code editor is a text field
// (FR-225: Monaco types through an edit context that is neither an input nor content editable).
const isFreeKey = (e: KeyboardEvent) => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || document.querySelector("dialog[open]")) return false;
  const target = e.target;
  return !(target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select, .monaco-editor")));
};

// sessions-live FR-58: Z outside a text field, or Ctrl+F11 from one too, with no window open.
const isZenKey = (e: KeyboardEvent) =>
  e.key === "F11" ? e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && !e.repeat && !document.querySelector("dialog[open]") : (e.key === "z" || e.key === "Z") && isFreeKey(e);

// sessions-live FR-20: a link click, not a page navigation, so a browser with no handler for `claude://`
// keeps the dashboard.
function openLink(link: string) {
  const anchor = document.createElement("a");
  anchor.href = link;
  anchor.click();
}

export function SessionsLivePage() {
  const query = useSessionsQuery();
  // sessions-live FR-39, FR-233: the developed selo plugins (`project` BR-38), the same cache as « Réglages ».
  const pluginVersions = usePluginVersionsQuery();
  const flags = useSessionFlags();
  const archive = useArchiveSessionMutation();
  const archiveMany = useArchiveSessionsMutation();
  const stop = useStopSessionMutation();
  const stopTurn = useStopTurnMutation();
  const cancelQuotaWait = useCancelQuotaWaitMutation();
  const reply = useReplySessionMutation();
  // sessions-live FR-126: the one « Répondre » field unfolded on the page, folded once its reply is sent.
  const [inlineReplyKey, setInlineReplyKey] = useState<string | null>(null);
  const [rowMenu, setRowMenu] = useState<RowMenu | null>(null);
  const answerWait = useAnswerWaitMutation();
  const readAttention = useReadAttentionMutation();
  // sessions-live FR-75: what became of each wait answered here, by its stamp, until it goes.
  const [waitOutcomes, setWaitOutcomes] = useState<ReadonlyMap<string, WaitOutcome>>(new Map());
  const unarchive = useUnarchiveSessionMutation();
  const recreate = useRecreateSessionMutation();
  const saveNote = useSaveNoteMutation();
  const bugReport = useBugReportMutation();
  const saveName = useSaveNameMutation();
  // sessions-live FR-66: an « Action suivante » launched, apart from « Répondre » and the « Nouvelle session » window.
  const nextReply = useReplySessionMutation();
  const nextLaunch = useLaunchSessionMutation();
  // sessions-live FR-183: its own instance, so that a bug's fix button keeps its own pending state.
  const nextHandOff = useHandOffMutation(null);
  const fetchProjects = useFetchProjects();
  const now = useNow(1000);
  const usageQuotas = useUsageQuotasQuery();
  const [params, setParams] = useSearchParams();
  const selectedId = params.get("session");
  // `workbench` FR-01: the project whose Dashboard Projet is open, in the zone of a session's detail.
  const workbenchId = params.get("atelier");
  const closeWorkbench = useCloseWorkbench();
  // sessions-live FR-179: or the project whose « Serveur » window holds that zone, the last one opened replacing the other.
  const serverId = workbenchId === null ? params.get("serveur") : null;
  const zoneId = workbenchId ?? serverId;
  const openServer = (projectId: string) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      for (const key of ["atelier", "tab", "entry", "pr", "ticket", "todo", "idea", "bug", "front"]) next.delete(key);
      next.set("serveur", projectId);
      return next;
    });
  const closeServer = () =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      next.delete("serveur");
      next.delete("front");
      return next;
    });
  const closeZone = workbenchId !== null ? closeWorkbench : closeServer;
  // sessions-live FR-232: the project whose « Réglages du projet » is open over the page, the list as it was behind.
  const settingsId = params.get("settings");
  const setSettingsId = (projectId: string | null) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      if (projectId === null) next.delete("settings");
      else next.set("settings", projectId);
      return next;
    });

  const [settings, setSettings] = useState(readSettings);
  const [isFiltersOpen, setFiltersOpen] = useState(false);
  const [showClosed, setShowClosed] = useState(false);
  const [search, setSearch] = useState("");
  const [isArchivedOpen, setArchivedOpen] = useState(false);
  // sessions-live FR-91: the parents whose sub-sessions (or a landing's worktrees, FR-156) the person folded, remembered in this browser.
  const [foldedIds, setFoldedIds] = useState<ReadonlySet<string>>(() => new Set(parseFolded(readStored(SUB_SESSIONS_FOLDED_KEY))));
  useEffect(() => writeStored(SUB_SESSIONS_FOLDED_KEY, [...foldedIds]), [foldedIds]);
  // sessions-live FR-91: the parents whose archived children show under them, none at first.
  const [archivedShownIds, setArchivedShownIds] = useState<ReadonlySet<string>>(() => new Set());
  const [nextShown, setNextShown] = useState<Set<string>>(() => new Set());
  const isNarrow = useSyncExternalStore(subscribeNarrow, isNarrowNow);
  // sessions-live FR-84: « Fil » at each opening of a session.
  const [narrowTab, setNarrowTab] = useState<NarrowTab>("thread");
  const [narrowFor, setNarrowFor] = useState(selectedId);
  if (narrowFor !== selectedId) {
    setNarrowFor(selectedId);
    setNarrowTab("thread");
  }
  const searchRef = useRef<HTMLInputElement>(null);
  const slots = useAppHeaderSlots();
  // sessions-live FR-100, FR-107, FR-150: the bug list, for the monitor's chip, its thread's fixes and a research's bugs.
  const bugs = useBugsQuery();
  const openWorkbench = useOpenWorkbench();
  const [toast, setToast] = useState<ToastState | null>(null);
  // sessions-live FR-22, FR-64, FR-65: the session whose archive or stop waits for the person's confirmation, with its words.
  // sessions-live FR-89: or the « Action suivante » already launched that waits for « Lancer quand même ».
  const [asked, setAsked] = useState<
    { kind: "archive" | "stop"; session: Session; confirm: Confirm } | { kind: "next"; session: Session; confirm: Confirm; step: NextCommand; place: LaunchPlace; launch: DevLaunch | undefined } | null
  >(null);
  // sessions-live FR-78: the sessions picked in selection mode; null out of it.
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  // sessions-live FR-79: the selection whose archive waits for its confirmation, as it was when asked.
  const [bulkAsked, setBulkAsked] = useState<{ confirm: Confirm; sessions: Session[] } | null>(null);
  // sessions-live FR-99, FR-147: the session whose « Faire un retour de bug » or « Faire un autre retour » is open, and its
  // send while it runs or once it failed.
  const [feedbackFor, setFeedbackFor] = useState<{ session: Session; kind: FeedbackKind } | null>(null);
  // Tied to its session: a send that ends after its dialog was closed (a repeated Échap) touches no other one.
  const [feedbackSend, setFeedbackSend] = useState<{ sessionId: string; isPending: boolean; error: string | null } | null>(null);
  const feedbackLaunch = useLaunchSessionMutation();
  // sessions-live FR-43: the « Nouvelle session » window, open on the project holding this folder (null: the first).
  // FR-96: with the form « Orchestrer la suite » opens it on.
  const [newSession, setNewSession] = useState<{ folder: string | null; preset?: Partial<NewSessionForm> } | null>(null);
  // sessions-live FR-12: the project whose « Nouveau ticket » window a block's « + » opened, and the folder « Session libre… » opens on.
  const [ticketFor, setTicketFor] = useState<{ projectId: string; folder: string } | null>(null);
  // sessions-live FR-234: the project whose « Bloc-notes » is open over the page.
  const [scratchpadFor, setScratchpadFor] = useState<{ id: string; name: string } | null>(null);
  // sessions-live FR-87: the session being renamed.
  const [renameFor, setRenameFor] = useState<Session | null>(null);
  // sessions-live FR-253: the session whose note is being written.
  const [noteFor, setNoteFor] = useState<Session | null>(null);
  // sessions-live FR-66: the « Action suivante » launched, while it runs or once it failed (its error under its command).
  const [nextRun, setNextRun] = useState<{ sessionId: string; runId: string; command: string; isPending: boolean; error: string | null } | null>(null);
  // sessions-live FR-89: the « Action suivante » launched here, marked at once, before the list carries them.
  const [localLaunches, setLocalLaunches] = useState<LocalNextLaunch[]>([]);
  // sessions-live FR-60: the « Nouvelle session » buttons wait on « Lancer les sessions en CLI »; a failed read counts
  // from its first try, before the retries end.
  const cliLaunch = useCliLaunchQuery();
  const newSessionOff = newSessionBlock(cliLaunch.data, cliLaunch.isError || cliLaunch.failureCount > 0);
  // `settings` BR-11, BR-12: the launch models, for the recap, « Faire un retour », the agent rows and « Action suivante ».
  const launchModels = launchModelsOf(cliLaunch.data);
  const newSessionModel = launchModels ? modelLabel(launchModels.sessionModel, launchModels.claudeCodeModel) : t("sessions.facts.unknown");
  const isNewSessionOff = newSessionOff !== null;
  const newSessionOffText = newSessionOff && t(`sessions.new.${newSessionOff}`);
  const launch = useLaunchSessionMutation();
  // `dev-agent` BR-02: started by a click on its row while it has none (sessions-live FR-103).
  const devAgent = useDevAgentMutation();
  const bugMonitor = useBugMonitorMutation();
  const agentMutation = useAgentMutation();
  const startResearch = useStartResearchMutation();
  const startRecette = useLaunchQaMutation();
  // sessions-live FR-55: the « Fichiers modifiés » window, open on a session, and the file it shows (null: none).
  // sessions-live FR-216: the session whose review « Plus tard » folded, the only one waiting; unfolded by its chevron.
  const [laterReviewId, setLaterReviewId] = useState<string | null>(null);
  const [mergeAsk, setMergeAsk] = useState<TestAsk | null>(null);
  const [filesOpen, setFilesOpen] = useState<{ sessionId: string; file: string | null; isFromExplorer: boolean } | null>(null);

  // sessions-live FR-37: the session alone on the screen, the header's line and the list hidden, the browser in full
  // screen when it allows it; not remembered.
  const [isFullscreen, setFullscreen] = useState(false);
  // sessions-live FR-175: a question sheet's « Plein écran », the list hidden, the header kept; not remembered.
  const [isSheetWide, setSheetWide] = useState(false);

  const updateSettings = (patch: Partial<Settings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    writeStored(SESSIONS_SETTINGS_KEY, next);
  };

  // sessions-live FR-58: the zen mode hides the header's line; FR-37: so does the full screen.
  const toggleZen = () => {
    setFiltersOpen(false);
    updateSettings({ isZen: !settings.isZen });
  };

  // sessions-live FR-27: while a grip moves, the width goes straight to the page's style (no re-render of the list per
  // pixel); once it stops, it becomes a setting, stored. A double click goes back to the default.
  const appRef = useRef<HTMLDivElement>(null);
  const workRef = useRef<HTMLDivElement>(null);
  const listWidth = settings.listWidth ?? DEFAULT_LIST_COLUMN;
  const sideWidth = settings.sideWidth ?? DEFAULT_SIDE_COLUMN;
  // The grid's width, its padding left out.
  const workWidth = () => {
    const work = workRef.current;
    if (!work) return window.innerWidth;
    const style = getComputedStyle(work);
    return work.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  };
  // In full screen there is no list nor its grip: the room they would take is given back to the clamp.
  const clampedList = (width: number) => clampColumns(width, sideWidth, workWidth()).list;
  const clampedSide = (width: number) => (isFullscreen ? clampColumns(MIN_LIST_COLUMN, width, workWidth() + MIN_LIST_COLUMN + GRIP_COLUMN) : clampColumns(listWidth, width, workWidth())).side;

  // sessions-live FR-17, `session` BR-64: the older archived sessions join the list while « Archivées » is unfolded.
  const olderArchived = useOlderArchivedQuery(isArchivedOpen);
  const olderShown = isArchivedOpen ? olderArchived.data : undefined;
  const sessions = useMemo(() => withLocalNextLaunches(withOlderArchived(query.data?.sessions ?? [], olderShown ?? []), localLaunches), [query.data, olderShown, localLaunches]);
  const projects = useMemo(() => query.data?.projects ?? [], [query.data]);
  const projectsById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const projectName = useCallback((id: string) => projectsById.get(id)?.name ?? id, [projectsById]);
  // sessions-live FR-118 to FR-120: each project's logo, the saved one else its default.
  const logosQuery = useProjectLogosQuery();
  const saveLogo = useSaveProjectLogoMutation();
  const logos = logosQuery.data;
  const projectLogo = useCallback((id: string) => <LogoTile logo={logoOf(projectName(id), logos?.[id])} size="xs" name={projectName(id)} />, [logos, projectName]);
  // `session` BR-64: the selected session whole, its runs, trail and subagents read apart from the list; an older archived
  // one, opened from a link while « Archivées » is folded, from that read alone.
  const wholeSelected = useSessionQuery(selectedId ?? "");
  const selected = sessions.find((s) => s.id === selectedId) ?? wholeSelected.data ?? null;
  const selectedFull = selected === null ? null : fullOf(selected, wholeSelected.data);
  // sessions-live FR-144, `session` BR-58: what « Archiver le merge » takes, for a landing session.
  const mergedOfSelected = selected?.isLanding ? mergedSessionsOf(sessions, flags.isPinned, selected) : [];
  // sessions-live FR-130: the researcher whose panel shows in the detail's place, while no session does.
  const researcherId = params.get("researcher");
  const researcherAgent = selected === null && researcherId !== null ? query.data?.agents.find((a) => a.kind === "researcher" && a.targetId === researcherId) : undefined;
  const researcherQuestions = useQuestions(researcherAgent?.targetId ?? null, { kind: "all" });
  // sessions-live FR-231: « Lancer un dev » from a research's own detail and menus.
  const developResearch = useDevelopResearchMutation();
  // sessions-live FR-128: the projects whose « Agents » line the person folded, remembered in this browser.
  const [foldedAgents, setFoldedAgents] = useState<string[]>(() => parseFolded(readStored(FOLDED_KEY)));
  // sessions-live FR-139: the categories the person unfolded, as « {project}:{category} », remembered in this browser.
  const [unfoldedCategories, setUnfoldedCategories] = useState<string[]>(() => parseFolded(readStored(UNFOLDED_KEY)));
  // sessions-live FR-176: the project blocks the person folded, remembered in this browser.
  const [foldedProjects, setFoldedProjects] = useState<string[]>(() => parseFolded(readStored(PROJECTS_FOLDED_KEY)));
  // sessions-live FR-123: a session and the Dashboard Projet both open share the zone, one shown at a time.
  const front = frontOf(selected !== null, zoneId !== null, params.get("front"));
  const isSwitching = selected !== null && zoneId !== null;
  const isWorkbenchShown = front === "workbench";
  // sessions-live FR-96: the projects are read too while a free session shows, for its « Orchestrer la suite ».
  // sessions-live FR-106: and for each project block's « Dashboard Projet », the list compact or not; FR-105: and for a
  // session's landing entry, opened in its project's Dashboard Projet; FR-232: and for « Réglages du projet », shown
  // only once its project is listed.
  const projectsQuery = useProjectsQuery();
  const settingsProject = settingsId === null ? undefined : projectsQuery.data?.projects.find((p) => p.id === settingsId);
  // The Dashboard Projet's window (`workbench` FR-01) and « Réglages du projet » hold the keys while they show.
  const isDialogOpen = isWorkbenchShown || settingsProject !== undefined || scratchpadFor !== null || feedbackFor !== null || renameFor !== null || noteFor !== null || asked !== null || bulkAsked !== null || newSession !== null || ticketFor !== null || (filesOpen !== null && filesOpen.sessionId === selectedId);
  useConsultOnLeave(selectedId, selected);
  // sessions-live FR-45: « Questions » preset with the project the window shows.
  const shownQuestions = useShownProjectQuestions(newSession !== null);
  const saveTestChoice = useTestChoiceMutation();
  // sessions-live FR-179: each project block's « Serveur » dot, every 30 s as the shell's tab count (`app` FR-03), the same cache.
  const serversQuery = useServersQuery(30_000);
  const canOrchestrateSelected = selected !== null && canOrchestrateFrom(selected, projectsQuery.data?.projects ?? []);
  // sessions-live FR-71: the selected session's project's dev agent, whose switch holds its « Répondre » while off.
  const selectedDevAgent = selected === null ? undefined : query.data?.agents.find((a) => a.kind === "devAgent" && a.projectId === selected.projectId);
  // sessions-live FR-116: the « Récap » card of the work the session developed or lands, on the project holding its folder.
  const recapProjectId = selected !== null && projectsQuery.data ? (projectOfFolder(selected.folder, projectsQuery.data.projects)?.id ?? null) : null;
  const recap = useSessionRecap(selected, sessions, recapProjectId);
  // sessions-live FR-221: the project's effective « Relecture du code » now, read once (cached), while a review shows.
  const reviewSettings = useProjectSettingsQuery(selected !== null && shownReviewOf(selected) !== null ? recapProjectId : null);
  // null while it is read: neither the code nor the alert, so that « Fonctionnel » never flashes code; unreadable, shown.
  const isReviewCodeHidden = reviewSettings.isLoading ? null : reviewSettings.data?.effective.SELO_CODE_REVIEW === "no";
  // sessions-live FR-145: the ticket the session is linked to (`ticket` BR-11), from its project's tickets, the Dashboard
  // Projet's cache; none while they cannot be read.
  const projectTickets = useTicketsQuery(recapProjectId);
  // `ticket` BR-26: its archived ones too.
  const archivedTickets = useArchivedTicketsQueries(recapProjectId === null ? [] : [recapProjectId])[0]?.data;
  const sessionTickets = [...(projectTickets.data?.tickets ?? []), ...(archivedTickets?.tickets ?? [])];
  const selectedTicket = selected === null ? null : ticketOfSession(sessionTickets, selected.id);
  // sessions-live FR-152: the bug tickets a research's reports created (`ticket` BR-12), opened as its ticket is.
  const researchBugs = selected?.isResearch ? sessionTickets.filter((t) => t.type === "bug" && t.researchSessionId === selected.id) : [];
  const bugTickets = recapProjectId === null || researchBugs.length === 0 ? undefined : { tickets: researchBugs, onOpen: (id: number) => openWorkbench(recapProjectId, "landings", undefined, undefined, id) };
  // sessions-live FR-156: the listed landings' works, their tickets read from their projects' tickets (the same cache);
  // FR-157: the running landing of a work's row.
  const landingProjectIds = [...new Set(sessions.filter((s) => s.isLanding && !s.isArchived).flatMap((s) => projectOfFolder(s.folder, projectsQuery.data?.projects ?? [])?.id ?? []))];
  const landingTickets = [...useTicketsQueries(landingProjectIds), ...useArchivedTicketsQueries(landingProjectIds)].flatMap((q) => q.data?.tickets ?? []);
  const landingWorksOf = (s: Session) => workViewsOf(s, sessions, (id) => ticketOfSession(landingTickets, id));
  const selectedWorks = selected?.isLanding ? landingWorksOf(selected) : [];
  // sessions-live FR-150: the bugs a research noted (`researcher` BR-04), found in its session; a monitor's entry names
  // the session it watched, so only a research's are read.
  const notedBugs = selected?.isResearch ? (bugs.data?.bugs ?? []).filter((b) => b.sessionId === selected.id) : [];
  useHiddenAppHeader(settings.isZen || (isFullscreen && selected !== null));
  // sessions-live FR-83, FR-84: the panel's tab that shows, if any; the queries below read only what shows.
  const tabs = selected ? panelTabsOf({ isOutsideSelo: selected.isOutsideSelo, isLaunch: isLaunch(selected) }) : [];
  const shownTab: PanelTab | null = !selected ? null : isNarrow ? (narrowTab !== "thread" && tabs.includes(narrowTab) ? narrowTab : null) : settings.isSideOpen ? shownPanelTab(tabs, settings.panelTab) : null;
  const folded = settings.foldedSections[isFullscreen ? "fullscreen" : "panel"];
  // sessions-live FR-54, FR-55: git is read for the files once their tab shows or their window opens (`session` BR-01);
  // FR-51: the diff of the file the window shows.
  const filesWindow = filesOpen !== null && filesOpen.sessionId === selected?.id ? filesOpen : null;
  // Another session shown, or none: the window closed with the one it was open on, never shown again on Forward.
  if (filesOpen !== null && filesOpen.sessionId !== selectedId) setFilesOpen(null);
  const fileSummary = useFileSummaryQuery(
    selected?.id ?? "",
    // sessions-live FR-216: and for « Le code » of a review.
    selected !== null && !selected.isOutsideSelo && selected.touchedFiles.length > 0 && (shownTab === "files" || filesWindow !== null || (shownReviewOf(selected)?.kind.includes("code") === true && isReviewCodeHidden === false)),
  );
  // sessions-live FR-41: the earlier prompts' history, read while « Déroulé de la session » is unfolded.
  const isTrailUnfolded = !folded.includes("trail");
  const latestRun = selectedFull?.runs[selectedFull.runs.length - 1]?.since ?? "";
  const trails = useSessionTrailsQuery(selected?.id ?? "", latestRun, selectedFull !== null && !selectedFull.isOutsideSelo && selectedFull.runs.length > 1 && isTrailUnfolded && shownTab === "session");
  const fileDiff = useFileDiffQuery(selected?.id ?? "", filesWindow?.file ?? null);
  // sessions-live FR-216, FR-217: the review of the selected session, while it waits.
  const review = useReview(selected, fileSummary.data?.isAvailable ? (fileSummary.data.files[0]?.file ?? null) : null);
  // sessions-live FR-224 to FR-229: the guided review's file, pending edits, comments and replies.
  const guided = useGuidedReview(selected !== null && selected.guidedReview !== null ? selected : null);
  // sessions-live FR-245, FR-246: the review launched on a finished session.
  const launchedReview = useLaunchedReview();
  const isSmall = useIsSmall();
  // sessions-live FR-68: the transcript is read while the centre shows it, « Fil » on a phone (a launch not yet seen by the
  // export has none, FR-80).
  const conversation = useConversationQuery(selected?.id ?? "", selected !== null && !isLaunch(selected) && (!isNarrow || narrowTab === "thread"));
  // sessions-live FR-151: the messages queued for the open session.
  const replyQueue = useReplyQueue(selected?.id ?? "");
  // sessions-live FR-250: the sessions' full ids of the reply being written, joined.
  const [draftIds, setDraftIds] = useState("");
  // sessions-live FR-161: the sessions the conversation, the queued messages and the reply being written name, from the list (with « Archivées »
  // once unfolded), the open one, and those their full ids name, each read once.
  const lookupIds = useMemo(() => {
    const known = new Set([...sessions.map((s) => s.id), ...(wholeSelected.data ? [wholeSelected.data.id] : [])]);
    const ids = conversation.messages.flatMap((m) => [...m.parts, ...(m.received?.typed ?? [])].flatMap((p) => (p.kind === "text" ? fullIdsIn(p.text) : p.kind === "tool" && p.target ? fullIdsIn(p.target) : [])));
    return [...new Set([...ids, ...replyQueue.items.flatMap((item) => fullIdsIn(item.prompt)), ...fullIdsIn(draftIds)])].filter((id) => !known.has(id));
  }, [conversation.messages, replyQueue.items, draftIds, sessions, wholeSelected.data]);
  const lookedUp = useSessionLookupsQuery(lookupIds);
  const openRef = useRef<(id: string) => void>(() => {});
  // `openWorkbench` is a new function each render: read through a ref, so that the memo below holds.
  const openTicketRef = useRef<(id: number) => void>(() => {});
  useEffect(() => {
    openTicketRef.current = (id) => {
      if (recapProjectId !== null) openWorkbench(recapProjectId, "landings", undefined, undefined, id);
    };
  });
  const sessionRefs = useMemo<SessionRefs>(() => {
    // The list last: its state is the one just read.
    const byId = new Map([...lookedUp, ...(wholeSelected.data ? [wholeSelected.data] : []), ...sessions].map((s) => [s.id, sessionPillOf(s)]));
    const refs = [...byId.values()];
    // sessions-live FR-181: a « #n » names a ticket of the open session's project, opened as its ticket at the top is (FR-145).
    // None while they cannot be read; `ticket` BR-26: its archived ones too.
    const readTickets = projectTickets.data === undefined ? [] : [...projectTickets.data.tickets, ...(archivedTickets?.tickets ?? [])];
    const tickets = new Map(readTickets.map((t) => [t.id, ticketPillOf(t)]));
    return {
      resolve: (ref) => resolveRef(ref, refs),
      onOpen: (id) => openRef.current(id),
      resolveTicket: (id) => tickets.get(id) ?? null,
      onOpenTicket: (id) => openTicketRef.current(id),
      resolveProject: (id) => projectsQuery.data?.projects.find((p) => p.id === id)?.name ?? null,
    };
  }, [sessions, wholeSelected.data, lookedUp, projectTickets.data, archivedTickets, projectsQuery.data]);
  const openFiles = (file: string | null) => {
    if (!selected) return;
    setFilesOpen({ sessionId: selected.id, file: file ?? orderedFiles(buildFileTree(selected.touchedFiles))[0] ?? null, isFromExplorer: file === null });
    // A fresh read each time the window opens.
    if (fileSummary.data) void fileSummary.refetch();
  };

  const closeDetail = useCallback(() => {
    setFullscreen(false);
    setSheetWide(false);
    setParams((p) => {
      const next = new URLSearchParams(p);
      next.delete("session");
      next.delete("front");
      next.delete("researcher");
      next.delete("fiche");
      return next;
    });
  }, [setParams]);

  // sessions-live FR-123: the other one of the two brought to the front, in the address with no history entry.
  const showFront = (shown: Front) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (shown === "session") next.set("front", "session");
        else next.delete("front");
        return next;
      },
      { replace: true },
    );
  // sessions-live FR-124: the swap's combination, anywhere on the page, text fields included, but under a window.
  const switchShortcut = shortcutOf(cliLaunch.data?.seloOps.switchShortcut);
  const onSwitchKey = useEffectEvent(() => showFront(isWorkbenchShown ? "session" : "workbench"));
  useEffect(() => {
    if (!isSwitching) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || comboOf(e) !== switchShortcut || document.querySelector("dialog:modal")) return;
      e.preventDefault();
      e.stopPropagation();
      onSwitchKey();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [isSwitching, switchShortcut]);

  // The browser's own Échap leaves its full screen: the page follows. And the other way round.
  useEffect(() => {
    const onChange = () => {
      if (!document.fullscreenElement) setFullscreen(false);
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  useEffect(() => {
    if (!isFullscreen && document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  }, [isFullscreen]);
  const toggleFullscreen = () => {
    if (isFullscreen) return setFullscreen(false);
    setFullscreen(true);
    // Refused (or unsupported): the page still hides its header and settings.
    void appRef.current?.requestFullscreen?.().catch(() => undefined);
  };

  // Échap closes « Affichage et filtres » first, then leaves the full screen, then closes the session, then leaves
  // selection mode; an open dialog takes it for itself.
  // `workbench` FR-01: Échap closes the Dashboard Projet first, beside the list; a window over it (a confirmation, a form) takes it for itself.
  const onWorkbenchEscape = useEffectEvent(() => {
    if (!document.querySelector("dialog:modal")) closeZone();
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // A code editor's own Échap (its search, its cursors, Vim's normal mode) never closes the detail (FR-225).
      if (e.target instanceof HTMLElement && e.target.closest(".monaco-editor")) return;
      if (isWorkbenchShown) return onWorkbenchEscape();
      // A dialog outside the page's state (the quota's confirm, `session` BR-68).
      if (isDialogOpen || document.querySelector("dialog:modal")) return;
      if (isFiltersOpen) setFiltersOpen(false);
      else if (isFullscreen) setFullscreen(false);
      else if (isSheetWide) setSheetWide(false);
      else if (selectedId) closeDetail();
      else if (!archiveMany.isPending) setPicked(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isFiltersOpen, isFullscreen, isSheetWide, selectedId, closeDetail, isDialogOpen, archiveMany.isPending, isWorkbenchShown]);

  // sessions-live FR-58: Z and Ctrl+F11 switch the zen mode; FR-07: « / » focuses the search, while the list shows.
  const onZenKey = useEffectEvent(toggleZen);
  const isListHidden = selectedId !== null && (isFullscreen || isNarrow);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isDialogOpen) return;
      // Not in the full screen, where nothing would show the change.
      if (isZenKey(e) && !isFullscreen) {
        e.preventDefault();
        onZenKey();
      } else if (e.key === "/" && !isListHidden && isFreeKey(e)) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isDialogOpen, isFullscreen, isListHidden]);

  const toastId = useRef(0);
  const showToast = useCallback((next: Omit<ToastState, "id">) => {
    toastId.current += 1;
    setToast({ ...next, id: toastId.current });
  }, []);

  const copy = async (command: string, title: string, hint: string) => {
    const isCopied = await copyText(command);
    showToast(isCopied ? { title, hint } : { title: t("sessions.toast.copyBlocked"), hint, tone: "warn", blockedCommand: command });
  };

  // A stop refused or failed says why in the page's words (sessions-live FR-64, FR-65).
  const errorText = archiveErrorText;
  const failed = (error: Error) => showToast({ title: t("sessions.toast.failed"), hint: errorText(error), tone: "danger" });

  const archiveNow = (id: string) =>
    archive.mutate(id, {
      onSuccess: () => {
        setAsked(null);
        showToast({ title: t("sessions.toast.archived"), hint: t("sessions.toast.archivedHint") });
      },
      onError: failed,
    });

  // sessions-live FR-64: the session stays listed, « Arrêtée », a launch not yet seen by the export leaves it (FR-77);
  // a failed stop shows its error.
  const stopNow = (session: Session) =>
    stop.mutate(session.id, {
      onSuccess: () => {
        setAsked(null);
        showToast({ title: t("sessions.toast.stopped"), hint: t(isLaunch(session) ? "sessions.toast.stoppedLaunchHint" : "sessions.toast.stoppedHint") });
      },
      onError: (error) => showToast({ title: t("sessions.toast.stopFailed"), hint: errorText(error), tone: "danger" }),
    });
  const pending = asked?.kind === "stop" ? stop : archive;
  // A dialog opens on a clean slate: a failure toasted earlier never shows in it.
  const ask = (next: NonNullable<typeof asked>) => {
    stop.reset();
    archive.reset();
    setAsked(next);
  };
  // FR-182, FR-184: every session being recreated, a continuation's wait lasting up to 5 minutes while others start.
  const [recreatingIds, setRecreatingIds] = useState<ReadonlySet<string>>(new Set());
  const isBusy = (id: string) => (stop.isPending && stop.variables === id) || (archive.isPending && archive.variables === id) || recreatingIds.has(id);

  // sessions-live FR-71, FR-72: « Répondre » on every session not archived, disabled with its reason (FR-127) while the
  // API says it takes no reply (`replyBlock`, the CLI mode included); one reply at a time on the page, so each sent one
  // gets its toast; FR-126's fields share it.
  const replyErrorOf = (id: string) =>
    reply.isError && reply.variables?.id === id ? (reply.error instanceof ActionFailure ? replyErrorText(reply.error.code, reply.error.message) : errorText(reply.error)) : null;
  const sendReply = (s: Session, prompt: string, attachments: string[], onSent: () => void) =>
    reply.mutate(
      { id: s.id, prompt, runId: s.runId, attachments },
      {
        onSuccess: () => {
          onSent();
          showToast({ title: t("sessions.toast.replied"), hint: t("sessions.toast.repliedHint") });
        },
      },
    );
  // A reply sent in one click, outside « Répondre »: its outcome in a toast, as no field shows it.
  const quickReply = (s: Session, prompt: string) =>
    reply.mutate(
      { id: s.id, prompt, runId: s.runId },
      {
        onSuccess: () => showToast({ title: t("sessions.toast.replied"), hint: t("sessions.toast.repliedHint") }),
        onError: (error) => showToast({ title: t("sessions.toast.replyFailed"), hint: error instanceof ActionFailure ? replyErrorText(error.code, error.message) : errorText(error), tone: "danger" }),
      },
    );
  // sessions-live FR-151: the message typed sent now; its failure stays under « Répondre » whatever the session reads since.
  const { queue, sendNow } = replyQueue;
  const isSendingTyped = (s: Session) => sendNow.isPending && sendNow.variables?.sessionId === s.id;
  const sendNowErrorOf = (s: Session) =>
    sendNow.isError && sendNow.variables?.sessionId === s.id ? (sendNow.error instanceof ActionFailure ? replyErrorText(sendNow.error.code, sendNow.error.message) : errorText(sendNow.error)) : null;
  // sessions-live FR-236: the turn cut, the messages queued kept for the person.
  const interruptTurn = (s: Session) =>
    stopTurn.mutate(s.id, {
      onSuccess: () => showToast({ title: t("sessions.toast.interrupted"), hint: t(replyQueue.items.length > 0 ? "sessions.toast.interruptedQueuedHint" : "sessions.toast.interruptedHint") }),
      onError: (error) => showToast({ title: t("sessions.toast.interruptFailed"), hint: errorText(error), tone: "danger" }),
    });
  // sessions-live FR-254: « Ne pas reprendre »; its two refusals in their own words, the session's state read again anyway.
  const quotaCancelOf = (s: Session) => ({
    isPending: cancelQuotaWait.isPending && cancelQuotaWait.variables === s.id,
    onCancel: () =>
      cancelQuotaWait.mutate(s.id, {
        onError: (error) => {
          const code = error instanceof ActionFailure ? error.code : null;
          const hint = code === "not_found" ? t("sessions.quotaWait.gone") : code === "queue_sending" ? t("sessions.quotaWait.sending") : errorText(error);
          showToast({ title: t("sessions.quotaWait.cancelFailed"), hint, tone: "danger" });
        },
      }),
  });
  const replyOf = (s: Session) => {
    if (s.isArchived) return null;
    const refLists = refListsOf({ self: s, sessions, tickets: projectTickets.data?.tickets, projectName, now });
    // sessions-live FR-71, `dev-agent` BR-06: a dev agent switched off takes no reply, so that a reply never resumes it.
    const agentOff = s.isDevAgent && selectedDevAgent?.isEnabled === false ? t("sessions.reply.agentOff", { project: projectName(s.projectId) }) : null;
    // sessions-live FR-151: a session at work in the background queues the text until its turn ends.
    if (agentOff === null && isQueueable(s)) {
      return {
        options: replyOptions(s),
        isPending: queue.isPending || sendNow.isPending,
        isSendingNow: sendNow.isPending,
        reason: null,
        isQueue: true,
        error: queue.isError && queue.variables.sessionId === s.id ? (queue.error instanceof ActionFailure ? replyErrorText(queue.error.code, queue.error.message) : errorText(queue.error)) : sendNowErrorOf(s),
        interrupt: isInterruptible(s) ? { isPending: stopTurn.isPending, onInterrupt: () => interruptTurn(s) } : null,
        sendNow: isLaunch(s)
          ? null
          : {
              isPending: isSendingTyped(s),
              onSend: (prompt: string, attachments: string[], onSent: () => void) => {
                queue.reset();
                if (!reply.isPending) reply.reset();
                sendNow.mutate(
                  { sessionId: s.id, prompt, attachments },
                  {
                    onSuccess: () => {
                      onSent();
                      showToast({ title: t("sessions.toast.sentNow"), hint: t("sessions.toast.sentNowHint") });
                    },
                  },
                );
              },
            },
        onSend: (prompt: string, attachments: string[], onSent: () => void) => {
          sendNow.reset();
          queue.mutate(
            { sessionId: s.id, prompt, attachments },
            {
              onSuccess: () => {
                onSent();
                showToast({ title: t("sessions.toast.queued"), hint: t("sessions.toast.queuedHint") });
              },
            },
          );
        },
        onUpload: uploadAttachment,
        onDraftIds: (ids: string[]) => setDraftIds(ids.join(" ")),
        refLists,
      };
    }
    return {
      options: replyOptions(s),
      isPending: reply.isPending || isSendingTyped(s),
      reason: agentOff ?? replyBlockText(s.replyBlock),
      isQueue: false,
      // sessions-live FR-177: a question set held by the hook may take « Répondre » as its answer, a switched-off dev agent aside.
      canAnswerWait: agentOff === null,
      error: replyErrorOf(s.id) ?? sendNowErrorOf(s),
      onSend: (prompt: string, attachments: string[], onSent: () => void) => {
        if (!sendNow.isPending) sendNow.reset();
        sendReply(s, prompt, attachments, onSent);
      },
      onUpload: uploadAttachment,
      onDraftIds: (ids: string[]) => setDraftIds(ids.join(" ")),
      refLists,
    };
  };
  const queuedOf = {
    items: replyQueue.items,
    cancellingId: replyQueue.cancel.isPending ? (replyQueue.cancel.variables ?? null) : null,
    isError: replyQueue.isError,
    onCancel: (itemId: string) =>
      replyQueue.cancel.mutate(itemId, {
        // A refusal of the queue no longer holds once a message left it.
        onSuccess: () => replyQueue.queue.reset(),
        onError: (error) => showToast({ title: t("sessions.queue.cancelFailed"), hint: error instanceof ActionFailure ? replyErrorText(error.code, error.message) : errorText(error), tone: "danger" }),
      }),
    isSending: replyQueue.sendNow.isPending,
    isInterrupting: stopTurn.isPending,
    onSendNow: () =>
      replyQueue.sendNow.mutate(undefined, {
        onSuccess: () => {
          replyQueue.queue.reset();
          showToast({ title: t("sessions.queue.sent"), hint: t("sessions.queue.sentHint") });
        },
        onError: (error) => showToast({ title: t("sessions.queue.sendFailed"), hint: error instanceof ActionFailure ? replyErrorText(error.code, error.message) : errorText(error), tone: "danger" }),
      }),
  };
  // sessions-live FR-166 to FR-168: each session's question sheet, its entry, and the sheet shown at `?fiche={session}`.
  const sheetSummaries = new Map((query.data?.questionSheets ?? []).map((sheet) => [sheet.sessionId, sheet]));
  const isSheetShown = selected !== null && params.get("fiche") === selected.id;
  const isSheetWideShown = isSheetShown && isSheetWide && !isNarrow;
  const showSheet = (id: string, isShown = true) => {
    setSheetWide(false);
    setParams((p) => {
      const next = new URLSearchParams(p);
      if (!isShown) {
        next.delete("fiche");
        return next;
      }
      // From a row or a card (FR-168), the session opens with it.
      next.set("session", id);
      next.set("front", "session");
      next.delete("researcher");
      next.set("fiche", id);
      return next;
    });
  };
  // Asking and sending go as a reply or a queued message: refused as « Répondre » is (FR-71, FR-127, FR-151).
  const sheetAgentOff = selected?.isDevAgent && selectedDevAgent?.isEnabled === false ? t("sessions.reply.agentOff", { project: projectName(selected.projectId) }) : null;
  const isSheetQueue = selected !== null && sheetAgentOff === null && isQueueable(selected);
  const sheetBlock = selected === null ? null : selected.isArchived ? t("sessions.reply.block.archived") : (sheetAgentOff ?? (isSheetQueue ? null : replyBlockText(selected.replyBlock)));
  const isSheetAgent = selected !== null && (selected.isOrchestrator || selected.isDevAgent);
  const sheetEntry = useSheetEntry({
    session: selected,
    summary: selected === null ? undefined : sheetSummaries.get(selected.id),
    subSessionCount: isSheetAgent ? sessions.filter((c) => c.parentId === selected.id && !c.isArchived).length : 0,
    reason: sheetBlock,
    onShow: (id) => showSheet(id),
    onFailed: (title, hint) => showToast({ title, hint, tone: "danger" }),
  });
  const inlineReply: InlineReply = {
    openKey: inlineReplyKey,
    onToggle: (key) => {
      // A field opens on a clean slate, never on another session's refusal.
      if (!reply.isPending) reply.reset();
      setInlineReplyKey((open) => (open === key ? null : key));
    },
    pendingId: reply.isPending ? (reply.variables?.id ?? null) : null,
    errorOf: replyErrorOf,
    onSend: (key, s, prompt, onSent) =>
      sendReply(s, prompt, [], () => {
        onSent();
        setInlineReplyKey((open) => (open === key ? null : open));
      }),
  };

  // sessions-live FR-75: one answer at a time on the page; a wait resolved meanwhile reads « Déjà résolue », another
  // failure shows its reason above the buttons.
  const waitAnswersOf = (s: Session): WaitAnswers => {
    const failure = answerWait.error;
    return {
      pendingStamp: answerWait.isPending ? answerWait.variables.stamp : null,
      isBusy: answerWait.isPending,
      errorOf: (stamp) =>
        answerWait.isError && answerWait.variables.stamp === stamp && failure !== null
          ? failure instanceof ActionFailure && failure.code === "validation_failed"
            ? t("sessions.wait.error.invalid")
            : errorText(failure)
          : null,
      outcomeOf: (stamp) => waitOutcomes.get(stamp) ?? null,
      // A set of questions (FR-75) sends each wait its answers in turn: one answer at a time, the toast once all went.
      onSend: (sends: readonly { stamp: string; body: WaitAnswerBody }[], onSent?: () => void) => {
        const settle = (stamp: string, outcome: WaitOutcome) => setWaitOutcomes((outcomes) => new Map(outcomes).set(stamp, outcome));
        void (async () => {
          for (const { stamp, body } of sends) {
            try {
              await answerWait.mutateAsync({ id: s.id, stamp, body });
            } catch (error) {
              if (error instanceof ActionFailure && isResolvedCode(error.code)) settle(stamp, "resolved");
              return;
            }
            settle(stamp, sentOutcomeOf(body));
          }
          onSent?.();
          const first = sends[0];
          if (first === undefined) return;
          showToast(
            sentOutcomeOf(first.body) === "released"
              ? { title: t("sessions.toast.released"), hint: t("sessions.toast.releasedHint") }
              : { title: t("sessions.toast.replied"), hint: t("sessions.toast.repliedHint") },
          );
        })();
      },
      // sessions-live FR-153: « J'ai lu » on what the session asks, a failure shown as a toast.
      isReadingAttention: readAttention.isPending && readAttention.variables.id === s.id,
      onReadAttention: () => readAttention.mutate({ id: s.id, runId: s.runId, stamps: s.waits.map((w) => w.stamp) }, { onError: failed }),
    };
  };

  const togglePicked = (id: string) =>
    setPicked((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  // sessions-live FR-66: « Dans cette session » sends the command as the session's reply (`session` BR-28), « Dans une
  // nouvelle session » starts one in the checkout holding its folder, in the « Mode auto » FR-61 last remembered. FR-149:
  // a dev command's launch choices added to it, its model and its effort given to the new session; recorded as listed.
  // sessions-live FR-183: a session's parent, when the list holds it.
  const parentOf = (s: Session) => (s.parentId === null ? undefined : sessions.find((p) => p.id === s.parentId));
  const launchNext = (s: Session, step: NextCommand, place: LaunchPlace, launch?: DevLaunch) => {
    const command = nextWithOptions(step.command, launch);
    setNextRun({ sessionId: s.id, runId: s.runId, command: step.command, isPending: true, error: null });
    const done = (toast: Omit<ToastState, "id">) => {
      setNextRun(null);
      setLocalLaunches((launches) => [...launches, { sessionId: s.id, runId: s.runId, command: step.command.trim(), place: launchedPlaceOf(place), launchedAt: new Date().toISOString() }]);
      showToast(toast);
    };
    // Under its command in the detail, and in a toast: a row, a card or another tab shows no command.
    const fail = (error: string) => {
      setNextRun({ sessionId: s.id, runId: s.runId, command: step.command, isPending: false, error });
      showToast({ title: t("sessions.toast.failed"), hint: error, tone: "danger" });
    };
    if (place === "here") {
      nextReply.mutate(
        { id: s.id, prompt: command, runId: s.runId, isNextAction: true },
        {
          onSuccess: () => done({ title: t("sessions.toast.replied"), hint: t("sessions.toast.repliedHint") }),
          onError: (error) => fail(error instanceof ActionFailure ? replyErrorText(error.code, error.message) : errorText(error)),
        },
      );
      return;
    }
    fetchProjects().then(
      (data) => {
        const request = nextLaunchOf(s.folder, { ...step, command }, data.projects, parsePrefs(readStored(PREFS_KEY)));
        if (!request) return fail(t("sessions.launch.noProject"));
        const { project } = request;
        const target = nextTargetOf(place, request, { sessionId: s.id, runId: s.runId }, launch);
        // sessions-live FR-183: handed to the project's dev agent (`dev-agent` BR-10).
        if (target.kind === "devAgent") {
          nextHandOff.mutate(
            { projectId: project.id, ...target.work },
            {
              onSuccess: () => done({ title: t("sessions.toast.handedToDevAgent", { project: project.name }), hint: t("sessions.toast.launchedHint") }),
              onError: (error) => fail(handOffErrorText(error instanceof WorkbenchFailure ? error.code : null, error.message)),
            },
          );
          return;
        }
        nextLaunch.mutate(
          { projectId: project.id, body: target.body },
          {
            onSuccess: () => done({ title: t("sessions.toast.launched", { project: project.name }), hint: t("sessions.toast.launchedHint") }),
            onError: (error) => fail(launchFailureText(error instanceof LaunchFailure ? error.code : null, error.message)),
          },
        );
      },
      (error: Error) => fail(error.message || t("sessions.toast.failedUnknown")),
    );
  };

  // sessions-live FR-99: « Faire un retour de bug » starts a bug research on the session (`researcher` BR-07); FR-147:
  // « Faire un autre retour » starts a new session in the checkout holding its folder, the person's text after the
  // session's reference, in the « Mode auto » FR-61 last remembered (`session` BR-24). A refused or failed send keeps the
  // dialog, its reason under the button.
  const sendFeedback = (s: Session, kind: FeedbackKind, text: string, model?: LaunchModel) => {
    setFeedbackSend({ sessionId: s.id, isPending: true, error: null });
    const fail = (error: string) => setFeedbackSend((cur) => (cur?.sessionId === s.id ? { sessionId: s.id, isPending: false, error } : cur));
    const sent = (toast: Omit<ToastState, "id">) => {
      setFeedbackSend((cur) => (cur?.sessionId === s.id ? null : cur));
      setFeedbackFor((cur) => (cur?.session.id === s.id ? null : cur));
      showToast(toast);
    };
    if (kind === "bug") {
      bugReport.mutate(
        { id: s.id, text },
        {
          onSuccess: () => sent({ title: bugReportToast() }),
          onError: (error) => fail(error instanceof ActionFailure ? bugReportErrorText(error.code, error.message) : errorText(error)),
        },
      );
      return;
    }
    fetchProjects().then(
      (data) => {
        const request = nextLaunchOf(s.folder, { summary: text, command: feedbackCommand(s, text) }, data.projects, parsePrefs(readStored(PREFS_KEY)));
        if (!request) return fail(t("sessions.feedback.noProject"));
        const { project, folder, command, title, isAutoMode } = request;
        feedbackLaunch.mutate(
          { projectId: project.id, body: { folder, command, title, isAutoMode, ...(model === undefined ? {} : { model }) } },
          {
            onSuccess: () => sent({ title: t("sessions.toast.launched", { project: project.name }), hint: t("sessions.toast.launchedHint") }),
            onError: (error) => fail(launchFailureText(error instanceof LaunchFailure ? error.code : null, error.message)),
          },
        );
      },
      (error: Error) => fail(error.message || t("sessions.toast.failedUnknown")),
    );
  };

  const openSession = (sessionId: string) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      next.set("session", sessionId);
      // sessions-live FR-123: a session opened beside the Dashboard Projet comes to the front.
      next.set("front", "session");
      next.delete("researcher");
      return next;
    });
  const launchFailed = (error: Error) =>
    showToast({ title: t("sessions.toast.failed"), hint: launchFailureText(error instanceof LaunchFailure ? error.code : null, error.message), tone: "danger" });
  // sessions-live FR-107: in the bug monitor's or an analysis session's thread, an « ouvert » bug's fix is handed to Selo
  // Ops' dev agent, as `bug-monitor` BR-17 says (`dev-agent` BR-10).
  const seloOpsProject = bugs.data?.seloOpsProject ?? null;
  const handOff = useHandOffMutation(seloOpsProject?.id ?? null);
  // `bug-monitor` BR-17: a bug of another project goes to that project's dev agent, handed on from Selo Ops' (`dev-agent` BR-14).
  const handBugFix = (bug: Bug, launch: DevLaunch | undefined) =>
    handOff.mutate(
      {
        request: fixTextOf(bug),
        origin: { kind: "bug", key: bug.id },
        ...(launch === undefined ? {} : { launch }),
        ...(seloOpsProject === null || fixProjectOf(bug, seloOpsProject.id) === seloOpsProject.id ? {} : { projectId: fixProjectOf(bug, seloOpsProject.id), originProjectId: seloOpsProject.id }),
      },
      {
        onSuccess: () => showToast({ title: t("bugs.fix.toast"), hint: t("bugs.fix.toastHint"), tone: "done" }),
        onError: (error) => showToast({ title: t("bugs.fix.failed", { reason: handOffErrorText(error instanceof WorkbenchFailure ? error.code : null, error.message) }), tone: "danger" }),
      },
    );
  const bugFixes: BugFixes = {
    bugs: bugs.data?.bugs ?? [],
    blockTextOf: (bug) => {
      const block = fixBlockOf(seloOpsProject, newSessionOff, bug);
      return block === null ? null : fixBlockText(block);
    },
    isPending: handOff.isPending,
    onFix: handBugFix,
    launchDefaults: devLaunchDefaultsOf(cliLaunch.data),
  };
  // `dev-agent` BR-02: the dev agent of a project (`/v1/projects`' id), started when none is recorded, then opened.
  const startDevAgent = (projectId: string) => devAgent.mutate(projectId, { onSuccess: ({ sessionId }) => openSession(sessionId), onError: launchFailed });
  // `bug-monitor` BR-02: Selo Ops' bug monitor, the same way.
  const startBugMonitor = (projectId: string) => bugMonitor.mutate(projectId, { onSuccess: ({ sessionId }) => openSession(sessionId), onError: launchFailed });
  // sessions-live FR-130: the researcher's panel, in the detail's place, its project (`/v1/projects`' id) in the address.
  const openResearcher = (targetId: string) => {
    setFiltersOpen(false);
    setParams((p) => {
      const next = new URLSearchParams(p);
      next.set("researcher", targetId);
      next.delete("session");
      next.delete("front");
      return next;
    });
  };
  // sessions-live FR-103: each project's agents, switched off, on and reset from their rows.
  const agentFailed = (error: Error) =>
    showToast({
      title: t("sessions.toast.failed"),
      // `bug-monitor` BR-02: « Activer » on the monitor while its listening is off, the switch saved, the monitor not started.
      hint: !(error instanceof ActionFailure) ? errorText(error) : error.code === "agent_disabled" ? t("sessions.agent.disabledError") : error.code === "bug_monitor_not_listening" ? t("sessions.agent.notListening") : errorText(error),
      tone: "danger",
    });
  const agentList = query.data?.agents ?? [];
  const busyAgent = agentMutation.isPending ? agentMutation.variables.agent : null;
  const agentActions: AgentActions = {
    agents: agentList,
    nameOf: (agent) => agentName(projectName(agent.projectId), agent.kind),
    onToggle: (agent) =>
      agentMutation.mutate(
        { agent, isEnabled: !agent.isEnabled },
        { onSuccess: () => showToast({ title: t(agent.isEnabled ? "sessions.toast.agentDisabled" : "sessions.toast.agentEnabled"), hint: t(agent.isEnabled ? "sessions.toast.agentDisabledHint" : "sessions.toast.agentEnabledHint") }), onError: agentFailed },
      ),
    onReset: (agent) => agentMutation.mutate({ agent }, { onSuccess: () => showToast({ title: t("sessions.toast.agentReset"), hint: t("sessions.toast.agentResetHint") }), onError: agentFailed }),
    onOpen: (agent) => {
      if (agent.kind === "researcher") openResearcher(agent.targetId);
      else if (agent.sessionId !== null) openSession(agent.sessionId);
      else if (agent.kind === "devAgent" && agent.isEnabled) startDevAgent(agent.targetId);
      else if (agent.kind === "bugMonitor" && agent.isEnabled) startBugMonitor(agent.targetId);
    },
    onAsk: (agent) => openResearcher(agent.targetId),
    onRecette: (agent) => openWorkbench(agent.targetId, "qa"),
    busy: busyAgent,
    off: newSessionOffText,
    onModel: (agent, model) => agentMutation.mutate({ agent, model }, { onSuccess: () => showToast({ title: t("sessions.agent.modelSaved") }), onError: agentFailed }),
    models: launchModels && { general: launchModels.sessionModel, claudeCode: launchModels.claudeCodeModel },
  };

  // sessions-live FR-108: « Agent » of the « Nouvelle session » window, a greyed agent activated as its row does (FR-103).
  const agentPicker: AgentPicker = {
    list: agentList,
    off: newSessionOffText,
    onActivate: (agent) => agentMutation.mutateAsync({ agent, isEnabled: true }),
    onModel: (agent, model) => agentMutation.mutateAsync({ agent, model }),
    // FR-135, FR-136: started at once, the window closed; a refusal stays in it, worded as the Dashboard Projet's.
    onResearch: (project, text) =>
      startResearch.mutateAsync({ projectId: project.id, text }).then(
        () => {
          setNewSession(null);
          showToast({ title: t("sessions.toast.researchLaunched", { label: project.name }) });
        },
        (error: Error) => {
          throw new Error(handOffErrorText(error instanceof WorkbenchFailure ? error.code : null, error.message));
        },
      ),
    onRecette: (project, body) =>
      startRecette.mutateAsync({ projectId: project.id, body }).then(
        () => {
          setNewSession(null);
          showToast({ title: t("workbench.qa.launched") });
        },
        (error: Error) => {
          throw new Error(handOffErrorText(error instanceof WorkbenchFailure ? error.code : null, error.message));
        },
      ),
  };

  const guidedErrorOf = (error: Error) => guidedErrorText(error instanceof ActionFailure ? error.code : null, error.message, selected?.guidedReview?.isLaunched === true);
  const guidedFailed = (error: Error) => showToast({ title: t("sessions.toast.failed"), hint: guidedErrorOf(error), tone: "danger" });
  // Each call's own outcome: mutate's callbacks would fire for the latest call alone.
  const launchGuidedReview = (s: Pick<Session, "id" | "runId">) => void launchedReview.launch.mutateAsync({ id: s.id, runId: s.runId }).catch(guidedFailed);
  const guidedLaunchingId = launchedReview.launch.isPending ? launchedReview.launch.variables.id : null;

  const actions: SessionActions = {
    onOpen: (id) => {
      // sessions-live FR-78: in selection mode, a session that can be archived is picked, not opened.
      if (picked !== null && sessions.some((s) => s.id === id && s.canArchive)) return togglePicked(id);
      // sessions-live FR-103: the researcher's row opens its panel (FR-130).
      const researcher = agentList.find((a) => a.kind === "researcher" && a.sessionId === id);
      if (researcher) return openResearcher(researcher.targetId);
      setFiltersOpen(false);
      setParams((p) => {
        const next = new URLSearchParams(p);
        next.set("session", id);
        next.set("front", "session");
        next.delete("researcher");
        return next;
      });
    },
    onResume: (s) => {
      // sessions-live FR-20: an App session opens in the app, one with a Remote Control id through it, any other gets
      // its resume command.
      const link = openLinkOf(s);
      if (!link) {
        void copy(resumeCommand(s), t("sessions.toast.resumeCopied"), t("sessions.toast.resumeHint", { folder: s.folder }));
        return;
      }
      openLink(link);
      showToast({ title: t("sessions.toast.desktopOpening"), isOpened: true });
    },
    onToggleNext: (id) =>
      setNextShown((shown) => {
        const next = new Set(shown);
        if (!next.delete(id)) next.add(id);
        return next;
      }),
    onCopyNext: (s, command) =>
      void copy(command ?? nextCommand(s) ?? "", t("sessions.toast.nextCopied"), t("sessions.toast.nextHint", { project: projectName(s.projectId), lane: workLabel(s) })),
    // sessions-live FR-66: only while « Lancer les sessions en CLI » is on, the default choice unless one is picked;
    // the list's click copies otherwise (FR-21). One launch at a time on the page.
    onStartNext: isNewSessionOff
      ? undefined
      : (s, command, place, launch) => {
          if (nextRun?.isPending) return;
          const steps = nextCommands(s);
          const step = steps.find((n) => n.command === command) ?? steps[0];
          if (!step) return;
          const where = place ?? launchChoiceOf(s, true, parentOf(s))?.place ?? "new";
          // sessions-live FR-89: launched already from this run: asked first, so one click too many never starts it twice.
          const launched = launchedNextOf(s, step.command);
          if (launched === null) launchNext(s, step, where, launch);
          else ask({ kind: "next", session: s, confirm: relaunchConfirmOf(launched, now), step, place: where, launch });
        },
    parentOf,
    // sessions-live FR-231: a research handed whole to its project's dev agent, one at a time; a refusal says why.
    onDevelop: (s, launch) => {
      const question = s.researchQuestion;
      if (question === null || developResearch.isPending) return;
      developResearch.mutate(
        { id: question.id, launch },
        {
          onSuccess: () => showToast({ title: t("sessions.develop.toast", { project: projectName(s.projectId) }), tone: "done" }),
          onError: (error) => showToast({ title: settleErrorText(error instanceof SettleError ? error.code : null, projectName(s.projectId)), tone: "danger" }),
        },
      );
    },
    developingId: developResearch.isPending ? developResearch.variables.id : null,
    // sessions-live FR-149: the presets of a dev command's launch menu.
    launchDefaults: devLaunchDefaultsOf(cliLaunch.data),
    // sessions-live FR-117: « Oui, commit » in one click, sent as « Répondre » sends it (FR-71, FR-72), one reply at a time.
    onYesCommit: isNewSessionOff ? undefined : (s) => quickReply(s, t("sessions.reply.yesCommit")),
    // sessions-live FR-125, FR-142: « Reprendre » and « Revue de code », sent the same way.
    onQuickReply: quickReply,
    replyingId: reply.isPending ? (reply.variables?.id ?? null) : null,
    inlineReply,
    // sessions-live FR-245: launched at once, the session open on « Relecture ».
    onGuidedReview: (s) => {
      setFiltersOpen(false);
      setFilesOpen(null);
      setNarrowTab("thread");
      openSession(s.id);
      launchGuidedReview(s);
    },
    guidedLaunchingId,
    onStop: (s) => {
      // sessions-live FR-64: a session that works or waits on the person asks first.
      const confirm = stopConfirmOf(s);
      if (confirm === null) stopNow(s);
      else ask({ kind: "stop", session: s, confirm });
    },
    onArchive: (s) => {
      // sessions-live FR-22, FR-65: a finished session archives at once (a CLI one stopped first), unless it holds a
      // note or is flagged.
      const confirm = archiveConfirmOf(s, flags.isPinned(s));
      if (confirm === null) archiveNow(s.id);
      else ask({ kind: "archive", session: s, confirm });
    },
    // sessions-live FR-182, FR-184: the new session pinned in the old one's stead; a continuation waits for the handover first.
    // Each call's own outcome: mutate's callbacks would fire for the latest call alone.
    onRecreate: (s, mode) => {
      setRecreatingIds((ids) => new Set(ids).add(s.id));
      recreate
        .mutateAsync({ id: s.id, mode, onWriting: () => showToast({ title: t("sessions.toast.handoverWriting"), hint: t("sessions.toast.handoverWritingHint") }) })
        .then(
          ({ sessionId }) => {
            if (sessionId !== null && flags.isFlagged(s.id)) {
              flags.toggleFlag(s.id);
              flags.toggleFlag(sessionId);
            }
            showToast({ title: t("sessions.toast.recreated"), hint: t("sessions.toast.recreatedHint") });
          },
          (error: unknown) => showToast({ title: t("sessions.toast.failed"), hint: launchFailureText(error instanceof LaunchFailure ? error.code : null, error instanceof Error ? error.message : ""), tone: "danger" }),
        )
        .finally(() =>
          setRecreatingIds((ids) => {
            const next = new Set(ids);
            next.delete(s.id);
            return next;
          }),
        );
    },
    onUnarchive: (id) =>
      unarchive.mutate(id, { onSuccess: () => showToast({ title: t("sessions.toast.unarchived"), hint: t("sessions.toast.unarchivedHint") }), onError: failed }),
    onNote: (s) => {
      saveNote.reset();
      setNoteFor(s);
    },
    onClearNote: (s) => saveNote.mutate({ id: s.id, text: "" }, { onSuccess: () => showToast({ title: t("sessions.toast.noteCleared") }), onError: failed }),
    onRename: (s) => {
      saveName.reset();
      setRenameFor(s);
    },
    onCopyResume: (s) => void copy(resumeCommand(s), t("sessions.toast.resumeCopied"), t("sessions.toast.resumeHint", { folder: s.folder })),
    onCopyId: (s) => void copy(atRef(s.id), t("sessions.toast.idCopied"), ""),
    flags,
    isBusy,
    monitorBugs: monitorCount(bugs.data),
    agents: agentActions,
    landingWorksOf: (s) => landingWorksOf(s).map((w) => ({ ...w, isSelected: w.sessionId !== null && w.sessionId === selectedId && hiddenWorks.get(w.sessionId) === s.id })),
    mergeHintOf: (s) => mergeHintOf(s, sessions),
    sheetChips: (s) => <SheetChips summary={sheetSummaries.get(s.id)} onOpen={() => showSheet(s.id)} />,
  };
  // sessions-live FR-224 to FR-229, `session` BR-96 to BR-100: the session's guided review and « Finir sans moi »; null
  // without one. FR-246: a launched one's preparation or failure in its place.
  const preparation = selected === null ? null : preparationOf(selected);
  const cancelGuidedReview = (id: string) => launchedReview.cancel.mutate(id, { onError: guidedFailed });
  const finishGuidedReview = (s: Session, isAlone: boolean) =>
    guided.finish.mutate(isAlone, { onSuccess: (after) => showToast(endToastOf({ isAlone, isLaunched: s.guidedReview?.isLaunched === true, after })), onError: guidedFailed });
  const guidedPanel = selected !== null && preparation !== null ? (
    <LaunchedReviewPanel
      review={preparation}
      isPhone={isSmall}
      isPending={launchedReview.cancel.isPending || guidedLaunchingId === selected.id}
      retryBlock={retryBlockText(selected)}
      onRetry={() => launchGuidedReview(selected)}
      onCancel={() => cancelGuidedReview(selected.id)}
    />
  ) : selected !== null && selected.guidedReview !== null && (
    <GuidedReviewPanel
      key={selected.id}
      review={selected.guidedReview}
      path={guided.path}
      file={{ ...guided.file, error: guided.file.error && guidedErrorOf(guided.file.error) }}
      pending={guided.pending}
      edits={guided.edits}
      isStale={guided.isStale}
      comment={guided.comment}
      isCommentUnkept={guided.isCommentUnkept}
      unkeptPath={guided.unkeptPath}
      settings={cliLaunch.data?.seloOps.editor ?? DEFAULT_EDITOR}
      isPhone={isSmall}
      isPending={guided.isPending || launchedReview.cancel.isPending}
      block={sendBlockText(selected)}
      endBlock={endBlockText(selected)}
      mergedNote={mergedNoteOf(selected)}
      onCancelReview={isUnsentLaunched(selected) ? () => cancelGuidedReview(selected.id) : null}
      onPick={guided.onPick}
      onEdit={guided.onEdit}
      onCancelEdits={() => guided.onCancelEdits(guidedFailed)}
      onTakeEdits={guided.onTakeEdits}
      onComment={guided.onComment}
      onKeep={() => guided.onKeep(guidedFailed)}
      onDrop={() => guided.onDrop(guidedFailed)}
      onValidate={() => guided.onValidate(guidedFailed)}
      onSend={() => guided.send.mutate(undefined, { onSuccess: (after) => showToast(sentToastOf(after)), onError: guidedFailed })}
      onFinish={() => finishGuidedReview(selected, false)}
    />
  );
  const guidedFinish =
    selected?.guidedReview?.isWaiting === true
      ? { isPending: guided.isPending || launchedReview.cancel.isPending, block: endBlockText(selected), ...aloneTextOf(selected), onFinish: () => finishGuidedReview(selected, true) }
      : null;
  // sessions-live FR-214, FR-215: its own ticket's current step and four steps, else the ticket it is only linked to.
  const openSelectedTicket = () => {
    if (selectedTicket !== null && recapProjectId !== null) openWorkbench(recapProjectId, "landings", undefined, undefined, selectedTicket.id);
  };
  const buildingLabel = selected === null || !isGuidedStep(selected) ? undefined : t("sessions.guided.phase");
  const ticketHead =
    selectedTicket === null
      ? { ticketChip: null, ticketStep: null, ticketSteps: null }
      : selectedTicket.sessionId === selected?.id && sessionStepOf(selectedTicket) !== null
        ? { ticketChip: null, ticketStep: <TicketStep ticket={selectedTicket} buildingLabel={buildingLabel} onOpen={openSelectedTicket} />, ticketSteps: <TicketSteps ticket={selectedTicket} buildingLabel={buildingLabel} /> }
        : { ticketChip: <TicketStatusChip ticket={selectedTicket} onOpen={openSelectedTicket} />, ticketStep: null, ticketSteps: null };
  // sessions-live FR-249, `ticket` BR-31: « File de test » in the head, the choice being saved shown at once.
  const testChoiceOf = (s: Session) => {
    const choice = query.data?.testChoices[s.id];
    if (choice === undefined) return null;
    const isSaving = saveTestChoice.isPending && saveTestChoice.variables.id === s.id;
    const shown = isSaving ? { ...choice, isTested: saveTestChoice.variables.isTested } : choice;
    const project = projectOfFolder(s.folder, projectsQuery.data?.projects ?? []);
    return {
      isTested: shown.isTested,
      isDisabled: isSaving || shown.lock !== null,
      hint: sessionTestHint(shown, project?.baseBranch ?? project?.branch ?? undefined),
      onChange: (isTested: boolean) =>
        saveTestChoice.mutate(
          { id: s.id, isTested },
          { onError: (error) => showToast({ title: t("sessions.testChoice.failed"), hint: handOffErrorText(error instanceof ActionFailure ? error.code : null), tone: "danger" }) },
        ),
    };
  };
  // sessions-live FR-216 to FR-218, `session` BR-94: the review panel of a session « Review attendue »; null otherwise.
  const reviewFailed = (error: Error) => showToast({ title: t("sessions.toast.failed"), hint: reviewErrorText(error instanceof ActionFailure ? error.code : null, error.message), tone: "danger" });
  const shownReview = selected === null ? null : shownReviewOf(selected);
  const reviewing = selected !== null && shownReview !== null ? { session: selected, review: shownReview } : null;
  const reviewPosition = reviewing && reviewPositionOf(sessions, reviewing.session.id);
  const reviewBlueprintPath = reviewing?.session.blueprint ?? null;
  const reviewBlueprint = reviewBlueprintPath === null ? undefined : projectsQuery.data?.projects.find((p) => p.id === recapProjectId)?.blueprints.find((b) => isBlueprintOf(b, reviewBlueprintPath));
  const planDetails = useBlueprintDetails(recapProjectId, reviewBlueprint && reviewing?.review.kind === "plan" ? [reviewBlueprint.name] : []);
  const validateReview = () =>
    reviewing &&
    review.validate.mutate(undefined, {
      onSuccess: (result) =>
        showToast(
          result.landing === "refused"
            ? { title: t("sessions.review.validated"), hint: t("sessions.review.landingRefused", { reason: handOffErrorText(result.refusal) }), tone: "warn" }
            : { title: t("sessions.review.validated"), hint: validatedHint(result.landing, reviewing.review.kind, reviewing.session.landingEntry?.isAwaitingTest === true) },
        ),
      onError: reviewFailed,
    });
  const reviewPanel = reviewing && (
      <ReviewPanel
        session={reviewing.session}
        review={reviewing.review}
        position={reviewPosition && { index: reviewPosition.index, count: reviewPosition.count, onNext: () => actions.onOpen(reviewPosition.nextId) }}
        // FR-216: to the next review waiting, the one left still « à traiter »; alone, only its own review folds.
        onLater={() => (reviewPosition ? actions.onOpen(reviewPosition.nextId) : setLaterReviewId(reviewing.session.id))}
        changelog={recap?.changelog ?? []}
        plan={reviewBlueprint ? { read: planDetails.get(reviewBlueprint.name), stages: reviewBlueprint.stages } : null}
        code={{
          files: fileSummary.data?.isAvailable ? fileSummary.data.files : [],
          file: review.file,
          onFile: review.onFile,
          diff: { data: review.diff.data, isLoading: review.diff.isFetching, error: review.diff.isError ? review.diff.error.message : null },
          since: review.since && lineTotals(review.since),
        }}
        comments={review.comments}
        onAddComment={(comment) => review.addComment.mutate(comment, { onError: failed })}
        onEditComment={(commentId, text) => review.editComment.mutate({ commentId, text }, { onError: failed })}
        onRemoveComment={(commentId) => review.removeComment.mutate(commentId, { onError: failed })}
        onShowFiles={() => openFiles(null)}
        isCodeHidden={isReviewCodeHidden}
        isPending={review.validate.isPending || review.corrections.isPending}
        onValidate={() => {
          const untested = untestedMergeOf(reviewing.session);
          if (untested === null) return validateReview();
          const project = projectOfFolder(reviewing.session.folder, projectsQuery.data?.projects ?? []);
          setMergeAsk({ kind: "merge", names: [untested.worktree], baseBranch: project?.baseBranch ?? project?.branch ?? "", migrations: untested.migrations, onConfirm: validateReview });
        }}
        onCorrections={(points, text, onSent) =>
          review.corrections.mutate(
            { points, text },
            {
              onSuccess: () => {
                onSent();
                showToast({ title: t("sessions.review.sent"), hint: t("sessions.review.sentHint") });
              },
              onError: reviewFailed,
            },
          )
        }
      />
  );

  const openNewSessionDialog = (folder: string | null, preset?: Partial<NewSessionForm>) => {
    launch.reset();
    setNewSession({ folder, ...(preset === undefined ? {} : { preset }) });
  };

  // sessions-live FR-165: the context menu open, on a session's row or card, or an agent's; none on a launch not seen yet, on
  // a session gone, nor on an agent whose switch or reset runs when no session's id is left to copy.
  const menuTargetOf = ({ row }: RowMenu) => {
    const id = row.dataset.menu;
    const session = sessions.find((s) => s.id === id);
    const agent = agentList.find((a) => agentKeyOf(a) === id || (session !== undefined && a.sessionId === session.id));
    const isAgentBusy = agent !== undefined && isSameAgent(agent, busyAgent);
    const agentSession = agent && sessions.find((s) => s.id === agent.sessionId);
    const agentSessionId = agent && !(agentSession && isLaunch(agentSession)) ? agent.sessionId : null;
    const parent = agentSession && !isLaunch(agentSession) && canAddSubSession(agentSession) ? agentSession : undefined;
    const hasItems = agent ? !isAgentBusy || agentSessionId !== null : session !== undefined && sessionMenuOf(session).length > 0;
    return hasItems ? { session, agent, isAgentBusy, agentSessionId, onAddSubSession: parent && (() => openNewSessionDialog(parent.folder, subSessionPresetOf(parent))) } : null;
  };
  const menuTarget = rowMenu && menuTargetOf(rowMenu);
  // Its session gone from the list: closed for good, never back by itself.
  if (rowMenu && !menuTarget) setRowMenu(null);
  const rowMenuHandlers = useRowMenu((menu) => {
    if (menuTargetOf(menu) === null) return false;
    setRowMenu(menu);
    return true;
  });
  // sessions-live FR-161: a session's pill opens it as its row does.
  useEffect(() => {
    openRef.current = actions.onOpen;
  });

  // The checked projects; null while none is unchecked (every project, the ones to come included).
  const hidden = new Set(settings.hiddenProjectIds);
  const projectIds = projects.some((p) => hidden.has(p.id)) ? new Set(projects.filter((p) => !hidden.has(p.id)).map((p) => p.id)) : null;

  // sessions-live FR-05: the projects in the person's order; it orders the project blocks too (FR-12).
  const orderedProjects = orderedBy(projects, (p) => p.id, settings.projectOrder);
  const moveProject = (id: string, to: number) => updateSettings({ projectOrder: movedTo(orderedProjects.map((p) => p.id), id, to) });

  const toggleProject = (id: string) => {
    const next = new Set(settings.hiddenProjectIds);
    if (!next.delete(id)) next.add(id);
    updateSettings(hidingOf([...next], settings.projectTab));
  };

  // sessions-live FR-238: a tab narrows the checked projects to one, their selection kept as it is.
  const tabProjects = orderedProjects.filter((p) => !hidden.has(p.id));
  const tabId = shownTabOf(settings.projectTab, tabProjects.map((p) => p.id));
  const todoByProject = todoCountByProject(sessions);
  const filters: Filters = { projectIds: tabId === null ? projectIds : new Set([tabId]), search };
  const counts = query.data ? countsOf(sessions) : null;
  const openByProject = openCountByProject(sessions);
  const developedPlugins = pluginVersions.data?.plugins ?? [];
  const pluginMarks = pluginMarksOf(sessions, developedPlugins);
  // sessions-live FR-09: the pinned sessions come first.
  const pinnedIds = new Set(sessions.filter((s) => flags.isFlagged(s.id)).map((s) => s.id));
  const isList = settings.view === "list";
  // sessions-live FR-82, `workbench` FR-01: the list compact beside an open session or Dashboard Projet (below 1024 px, the
  // Dashboard Projet is a window over the page).
  const isPanelOpen = selected !== null || researcherAgent !== undefined || (zoneId !== null && !isNarrow);
  const isCards = !isList && !isPanelOpen;
  // sessions-live FR-128: a project's « Agents » line, folded as the person left it unless an agent waits on the person.
  const isAgentsFolded = (key: string) => foldedAgents.includes(key) && autoUnfoldOf(agentEntriesOf(key, agentList, sessions), sessions) === null;
  // sessions-live FR-164: a landing's parent is its dev agent (FR-156), folded itself or with its « Agents » line.
  const hiddenWorks = hiddenWorksOf(
    sessions,
    (s) => matches(s, filters, projectsById),
    (agent) => foldedIds.has(agent.id) || (settings.grouping === "project" && isAgentsFolded(agent.projectId)),
  );
  const grouped = groupSessions(withoutHidden(sessions, hiddenWorks), settings.grouping, filters, projectsById, pinnedIds, archivedShownIds);
  // The blocks not placed yet keep their pin and urgency order (FR-09).
  const blocks = settings.grouping === "project" ? orderedBy(grouped, (b) => b.key, settings.projectOrder) : grouped;
  const closed = closedSessions(sessions, filters, projectsById, pinnedIds, archivedShownIds);
  const closedTotal = sessions.filter((s) => s.isClosed && !s.isArchived && !isClosedToValidate(s)).length;
  const hasArchives = sessions.some((s) => s.isArchived) || (query.data?.olderArchived.length ?? 0) > 0;
  // sessions-live FR-78: only the sessions shown count, so a filter, a search or a refresh never archives one out of sight;
  // FR-91: the rows a fold leaves, and in Cards the cards alone, a sub-session being a line of its parent's card.
  const shownOf = (nested: Nested) => (isCards ? nested.sessions.filter((s) => (nested.nodes.get(s.id)?.depth ?? 0) === 0) : unfoldedSessions(nested, foldedIds));
  // sessions-live FR-103, FR-128: a project block's agents under its « Agents » line, their trees (which lead the block,
  // FR-09) apart from the others, folded as the person left the line unless one of them waits on the person.
  const stripOf = (b: Block) => {
    if (b.kind !== "project") return null;
    const entries = agentEntriesOf(b.key, agentList, sessions);
    if (entries.length === 0) return null;
    const missing = agentsMissingFrom(b, agentList, sessions);
    const auto = autoUnfoldOf(entries, sessions);
    const isStoredFolded = foldedAgents.includes(b.key);
    const found = b.sessions.findIndex((s) => (b.nodes.get(s.id)?.depth ?? 0) === 0 && agentKindOfSession(s) === null);
    const split = found === -1 ? b.sessions.length : found;
    return {
      entries,
      rows: entries.filter((e) => missing.includes(e.agent)),
      isFolded: isAgentsFolded(b.key),
      autoName: isStoredFolded && auto !== null ? agentName(projectName(b.key), auto) : null,
      agents: { sessions: b.sessions.slice(0, split), nodes: b.nodes },
      rest: { sessions: b.sessions.slice(split), nodes: b.nodes },
    };
  };
  const strips = new Map(blocks.map((b) => [b.key, stripOf(b)]));
  const toggleAgentsFold = (key: string) => {
    const next = toggleFolded(foldedAgents, key);
    setFoldedAgents(next);
    writeStored(FOLDED_KEY, next);
  };
  // sessions-live FR-137 to FR-140: by project, with « Ranger recherches et recettes » on, a block's research and recette
  // trees on their category's line, folded as the person left it unless one of its sessions waits on the person.
  const areCategoriesOn = settings.grouping === "project" && settings.areCategoriesShown;
  const categoriesOf = (b: Block) => {
    const strip = strips.get(b.key);
    const rest = strip ? strip.rest : b;
    if (!areCategoriesOn || b.kind !== "project") return { rest, groups: [] as (CategoryGroup & { key: string; isFolded: boolean; autoText: string | null })[] };
    const split = splitCategories(rest);
    return {
      rest: split.rest,
      groups: split.groups.map((g) => {
        const key = categoryKey(b.key, g.category);
        const isStoredFolded = !unfoldedCategories.includes(key);
        const auto = categoryAutoText(g.category, g.nested.sessions);
        return { ...g, key, isFolded: isStoredFolded && auto === null, autoText: isStoredFolded ? auto : null };
      }),
    };
  };
  const categories = new Map(blocks.map((b) => [b.key, categoriesOf(b)]));
  const toggleCategoryFold = (key: string) => {
    const next = toggleFolded(unfoldedCategories, key);
    setUnfoldedCategories(next);
    writeStored(UNFOLDED_KEY, next);
  };
  // sessions-live FR-17, FR-91: an archived child shown under its parent stays out of « Archivées »; in Cards, a card
  // leaves its archived children out, the agents' and researches' rows keeping theirs (FR-103, FR-137).
  const cardsShown = (n: Nested) => (isCards ? withoutArchivedChildren(n) : n).sessions;
  const blockRows = (b: Block) => {
    const cats = categories.get(b.key)!;
    const groups = cats.groups.flatMap((g) => (g.category === "research" ? g.nested.sessions : cardsShown(g.nested)));
    return [...(strips.get(b.key)?.agents.sessions ?? []), ...groups, ...cardsShown(cats.rest)];
  };
  const shownIds = new Set([...blocks.flatMap(blockRows), ...(showClosed ? cardsShown(closed) : [])].map((s) => s.id));
  const archived = archivedSessions(sessions, filters, projectsById, shownIds);
  // `session` BR-64: the older archived sessions count until they are read.
  const archivedTotal = archived.length + (olderShown === undefined ? olderArchivedCount(query.data?.olderArchived ?? [], filters) : 0);
  // FR-137: the researches show as list rows in Cards too, so all their rows count.
  const categoryShown = (g: CategoryGroup & { isFolded: boolean }) => {
    if (g.isFolded) return [];
    return g.category === "research" ? unfoldedSessions(g.nested, foldedIds) : shownOf(g.nested);
  };
  // FR-78: the agents a folded line hides are not shown, nor any session of a folded category (FR-139).
  // sessions-live FR-176: a folded project block shows its header alone.
  const isBlockFolded = (b: Block) => b.kind === "project" && foldedProjects.includes(b.key);
  const toggleProjectFold = (key: string) => {
    const next = toggleFolded(foldedProjects, key);
    setFoldedProjects(next);
    writeStored(PROJECTS_FOLDED_KEY, next);
  };
  const blockShown = (b: Block) => {
    if (isBlockFolded(b)) return [];
    const strip = strips.get(b.key);
    const cats = categories.get(b.key);
    const agents = strip && !strip.isFolded ? shownOf(strip.agents) : [];
    if (!strip && !cats?.groups.length) return shownOf(b);
    return [...agents, ...(cats?.groups ?? []).flatMap(categoryShown), ...shownOf(cats?.rest ?? b)];
  };
  const pickable = [...blocks.flatMap(blockShown), ...(showClosed ? shownOf(closed) : [])].filter((s) => s.canArchive);
  const pickedShown = picked === null ? [] : pickable.filter((s) => picked.has(s.id));

  // sessions-live FR-91: a parent's fold, its sub-sessions hidden or shown again, and its archived children shown or hidden.
  const toggled = (ids: ReadonlySet<string>, id: string) => {
    const next = new Set(ids);
    if (!next.delete(id)) next.add(id);
    return next;
  };
  const onFold = (id: string) => setFoldedIds((ids) => toggled(ids, id));
  const tree = (nested: Nested) => ({
    nodes: nested.nodes,
    foldedIds,
    onFold,
    archivedShownIds,
    // Showing them unfolds the parent, so that they appear.
    onShowArchived: (id: string) => {
      if (!archivedShownIds.has(id)) setFoldedIds((ids) => new Set([...ids].filter((f) => f !== id)));
      setArchivedShownIds((ids) => toggled(ids, id));
    },
  });
  // sessions-live FR-82: the list beside an open session, in either view, its rows laid out by its width; FR-91: the cards
  // list the sub-sessions in their parent's card.
  // FR-120: `withLogo`, the project's small logo before its name (« Fermées », « Archivées »).
  // FR-137: `isRows`, the researches under their line, list rows in Cards too, as the agents' (FR-103).
  const renderSessions = (nested: Nested, showProject: boolean, withLogo = false, isRows = isPanelOpen || isList) =>
    isRows ? (
      <SessionList
        sessions={unfoldedSessions(nested, foldedIds)}
        tree={tree(nested)}
        showProject={showProject}
        projectName={projectName}
        projectLogo={withLogo ? projectLogo : undefined}
        now={now}
        selectedId={selectedId}
        pluginMarks={pluginMarks}
        actions={actions}
        pickedIds={picked}
      />
    ) : (
      <SessionCards sessions={withoutArchivedChildren(nested).sessions} nodes={nested.nodes} foldedIds={foldedIds} onFold={onFold} showProject={showProject} projectName={projectName} projectLogo={withLogo ? projectLogo : undefined} now={now} selectedId={selectedId} nextShown={nextShown} pluginMarks={pluginMarks} actions={actions} pickedIds={picked} />
    );
  // sessions-live FR-103, FR-128: a project block's « Agents » line, then its agents' rows (list rows in Cards too), then
  // its other sessions.
  const renderBlock = (b: Block) => {
    const strip = strips.get(b.key);
    const cats = categories.get(b.key);
    if (!strip && !cats?.groups.length) return renderSessions(b, b.kind !== "project");
    const rest = cats?.rest ?? b;
    const projectSessions = sessions.filter((s) => s.projectId === b.key);
    return (
      <>
        {strip && (
          <>
            <AgentsLine
              entries={strip.entries}
              nameOf={agentActions.nameOf}
              isFolded={strip.isFolded}
              autoName={strip.autoName}
              onToggle={() => toggleAgentsFold(b.key)}
              onOpen={agentActions.onOpen}
            />
            {!strip.isFolded && (
              <SessionList
                sessions={unfoldedSessions(strip.agents, foldedIds)}
                tree={tree(strip.agents)}
                showProject={false}
                projectName={projectName}
                now={now}
                selectedId={selectedId}
                pluginMarks={pluginMarks}
                actions={actions}
                pickedIds={picked}
                agentRows={strip.rows}
              />
            )}
          </>
        )}
        {cats?.groups.map((g) => {
          const badges = categoryBadges(g.nested.sessions);
          const agent = agentList.find((a) => a.projectId === b.key && a.kind === CATEGORY_AGENT[g.category]);
          return (
            <Fragment key={g.key}>
              <CategoryLine
                category={g.category}
                count={categoryCount(g.nested.sessions)}
                badges={badges}
                calmText={categoryCalmText(g.category, agent, badges)}
                autoText={g.autoText}
                isFolded={g.isFolded}
                onToggle={() => toggleCategoryFold(g.key)}
                agent={agent}
                actions={agentActions}
                recetteOff={isRecetteFull(projectSessions) ? t("sessions.category.recetteFull") : null}
              />
              {/* FR-139: folded, it shows none of its sessions, pinned ones included. */}
              {!g.isFolded && (g.category === "research" ? renderSessions(underLine(g.nested), false, false, true) : renderSessions(g.nested, false))}
            </Fragment>
          );
        })}
        {rest.sessions.length > 0 && renderSessions(rest, false)}
      </>
    );
  };

  // sessions-live FR-79: all at once (the mutation never rejects: each failure comes back in `failed`); the failed ones
  // stay picked, the mode on, so that they can be tried again.
  const archivePicked = (list: Session[]) =>
    archiveMany.mutate(
      [list.map((s) => s.id)],
      {
        onSuccess: (result) => {
          setBulkAsked(null);
          const [first] = result.failed;
          if (!first) {
            setPicked(null);
            const toast = mergeArchiveToastOf(result);
            showToast({ title: toast.title, hint: toast.hint });
            return;
          }
          const { done, failed: failures } = result;
          setPicked(new Set(failures.map((f) => f.id)));
          showToast({
            title: t("sessions.toast.bulkPartial", { done: done.length, failed: failures.length }),
            hint: t("sessions.toast.bulkPartialHint", { reason: errorText(first.error) }),
            tone: "danger",
          });
        },
      },
    );
  // sessions-live FR-144: the merged sessions of a landing, archived at once, no confirmation.
  const archiveMerge = (list: Session[]) =>
    archiveMany.mutate(
      mergeArchiveBatchesOf(list),
      {
        onSuccess: (result) => {
          const toast = mergeArchiveToastOf(result);
          showToast({ title: toast.title, hint: toast.hint, ...(toast.isFailed ? { tone: "danger" as const } : {}) });
        },
      },
    );
  const onArchivePicked = () => {
    const confirm = bulkArchiveConfirmOf(pickedShown, flags.isPinned);
    if (confirm === null) archivePicked(pickedShown);
    else setBulkAsked({ confirm, sessions: pickedShown });
  };

  // sessions-live FR-62: a session started closes the window; a failed start keeps it open with its error.
  const startSession = ({ project, folder, command, title, isAutoMode, isRaw, isOrchestrator, freeSessionId, parentSessionId, name, model, attachments, isTested }: LaunchRequest) => {
    launch.mutate(
      {
        projectId: project.id,
        body: {
          folder,
          command,
          title,
          isAutoMode,
          ...(isRaw === true ? { isRaw } : {}),
          isOrchestrator: isOrchestrator === true,
          ...(freeSessionId === undefined ? {} : { freeSessionId }),
          ...(parentSessionId === undefined ? {} : { parentSessionId }),
          ...(name === undefined ? {} : { name }),
          ...(model === undefined ? {} : { model }),
          ...(attachments === undefined ? {} : { attachments }),
          ...(isTested === undefined ? {} : { isTested }),
        },
      },
      {
        onSuccess: () => {
          setNewSession(null);
          showToast({ title: t("sessions.toast.launched", { project: project.name }), hint: t("sessions.toast.launchedHint") });
        },
      },
    );
  };
  // Why the last start failed, for the « Nouvelle session » recap.
  const launchError = launch.error === null ? null : { code: launch.error instanceof LaunchFailure ? launch.error.code : null, message: launch.error.message };

  // sessions-live FR-43: the header's button opens on the project of the most recently updated open session; one
  // outside selo has no project the export holds.
  const latestFolder = sessions.filter((s) => isOpen(s) && !s.isOutsideSelo).reduce<Session | null>((latest, s) => (latest === null || s.updatedAt > latest.updatedAt ? s : latest), null)?.folder ?? null;

  // sessions-live FR-105: the session's landing entry in its project's Dashboard Projet.
  const workbenchEntryOf = (s: Session) => {
    const listed = s.landingEntry && projectsQuery.data ? projectOfFolder(s.folder, projectsQuery.data.projects) : null;
    const entry = s.landingEntry;
    return listed && entry ? () => openWorkbench(listed.id, "landings", entry.worktree) : null;
  };

  // An agent « à traiter » whose session the block does not hold counts too.
  const agentsTodoOutside = (b: Block) => strips.get(b.key)?.entries.filter((e) => e.isTodo && !b.sessions.some((s) => s.id === e.session?.id)).length ?? 0;
  const blockHeader = (b: Block, project: Project | undefined) => {
    if (b.kind === "project" && project) {
      // sessions-live FR-12: a block only sessions outside selo show, or a folder that is no project, has no « + ».
      const selo = b.sessions.find((s) => !s.isOutsideSelo);
      // sessions-live FR-106: the project as the projects list names it, from a session's folder.
      const listed = selo && projectsQuery.data ? projectOfFolder(selo.folder, projectsQuery.data.projects) : null;
      // sessions-live FR-123: the Dashboard Projet already open behind the session comes back as it was left.
      const workbench = listed
        ? { readyCount: listed.landingReadyCount, onOpen: () => (isSwitching && listed.id === workbenchId ? showFront("workbench") : openWorkbench(listed.id, "landings")) }
        : undefined;
      // sessions-live FR-179: the project's servers, the same answer the shell's tab reads.
      const served = listed ? serversQuery.data?.projects.find((p) => p.id === listed.id) : undefined;
      const server = listed
        ? {
            tone: served === undefined ? null : projectToneOf(served),
            state: served === undefined || served.manifest === "missing" ? null : projectSummaryText(served),
            onOpen: () => (isSwitching && listed.id === serverId ? showFront("workbench") : openServer(listed.id)),
          }
        : undefined;
      return (
        <ProjectHeader
          project={project}
          count={b.count}
          todoCount={b.todoCount + agentsTodoOutside(b)}
          onNewTicket={listed && selo ? () => setTicketFor({ projectId: listed.id, folder: selo.folder }) : undefined}
          isFolded={isBlockFolded(b)}
          onToggleFold={() => toggleProjectFold(b.key)}
          settings={listed ? { onOpen: () => setSettingsId(listed.id) } : undefined}
          workbench={workbench}
          server={server}
          scratchpad={listed ? { onOpen: () => setScratchpadFor({ id: listed.id, name: listed.name }) } : undefined}
          logo={
            <LogoEditor
              name={project.name}
              saved={logos?.[project.id]}
              isSaving={saveLogo.isPending}
              onSave={async (logo) => {
                await saveLogo.mutateAsync({ projectId: project.id, logo });
              }}
            />
          }
        />
      );
    }
    if (b.kind === "status") return <StatusHeader bucket={b.key as Bucket} count={b.count} />;
    return null;
  };

  const emptyText =
    projectIds !== null && projectIds.size === 0
      ? t("sessions.empty.noProject")
      : search.trim()
        ? t("sessions.empty.noMatch", { search: search.trim() })
        : t("sessions.empty.none");

  const isOnlyDetail = selected !== null && isFullscreen;
  // sessions-live FR-123: the project of the Dashboard Projet's tab.
  const workbenchProject = projectsQuery.data?.projects.find((p) => p.id === zoneId);
  // sessions-live FR-81: the settings not at their default, and putting them all back.
  const changedCount = changedSettingsCount({ view: settings.view, grouping: settings.grouping, hiddenProjectCount: projects.filter((p) => hidden.has(p.id)).length, showClosed, areCategoriesShown: settings.areCategoriesShown, isProjectOrderSet: settings.projectOrder.length > 0 });
  const resetSettings = () => {
    setShowClosed(false);
    updateSettings({ view: "list", grouping: "project", hiddenProjectIds: [], projectOrder: [], areCategoriesShown: true });
  };
  const updatedSeconds = query.dataUpdatedAt ? Math.max(0, Math.floor((now - query.dataUpdatedAt) / 1000)) : null;

  // sessions-live FR-27: the grip that sizes the list (left of the centre) and the one that sizes the panel (right of it).
  const listGrip = (
    <Grip
      label={t("sessions.columns.listResize")}
      width={listWidth}
      min={MIN_LIST_COLUMN}
      max={Math.max(MIN_LIST_COLUMN, window.innerWidth - MIN_CENTRE_COLUMN - MIN_SIDE_COLUMN)}
      step={PANEL_WIDTH_STEP}
      side="before"
      onResize={(width) => appRef.current?.style.setProperty("--list-w", `${clampedList(width)}px`)}
      onResizeEnd={(width) => updateSettings({ listWidth: clampedList(width) })}
      onReset={() => {
        appRef.current?.style.setProperty("--list-w", `${DEFAULT_LIST_COLUMN}px`);
        updateSettings({ listWidth: null });
      }}
    />
  );
  const sideGrip = (
    <Grip
      label={t("sessions.columns.sideResize")}
      width={sideWidth}
      min={MIN_SIDE_COLUMN}
      max={Math.max(MIN_SIDE_COLUMN, window.innerWidth - MIN_CENTRE_COLUMN)}
      step={PANEL_WIDTH_STEP}
      side="after"
      onResize={(width) => appRef.current?.style.setProperty("--side-w", `${clampedSide(width)}px`)}
      onResizeEnd={(width) => updateSettings({ sideWidth: clampedSide(width) })}
      onReset={() => {
        appRef.current?.style.setProperty("--side-w", `${DEFAULT_SIDE_COLUMN}px`);
        updateSettings({ sideWidth: null });
      }}
    />
  );

  return (
    <div
      ref={appRef}
      className={`${styles.app} ${isPanelOpen ? styles.open : ""} ${selected && !isNarrow && !settings.isSideOpen ? styles.railed : ""} ${settings.isZen ? styles.zen : ""} ${isOnlyDetail ? styles.fullscreen : ""} ${isSheetWideShown ? styles.sheetWide : ""} ${isSwitching ? styles.switching : ""}`}
      style={{ "--list-w": `${listWidth}px`, "--side-w": `${sideWidth}px` } as CSSProperties}
    >
      {/* sessions-live FR-01, FR-02, FR-43 and FR-58: the page's part of the header's line. */}
      {slots.start &&
        createPortal(
          <SessionsHeader
            counts={counts}
            updatedSeconds={updatedSeconds}
            isRefreshing={query.isFetching}
            plugins={pluginsText(query.data?.plugins ?? [])}
            newSessionOff={newSessionOffText}
            onNewSession={() => openNewSessionDialog(latestFolder)}
          />,
          slots.start,
        )}
      {slots.end &&
        createPortal(
          <IconButton label={t("sessions.zen.enter")} onClick={toggleZen}>
            <FocusIcon />
          </IconButton>,
          slots.end,
        )}
      {tabProjects.length > 0 && (
        <div className={styles.projectTabs}>
          <ProjectTabs projects={tabProjects.map((p) => ({ id: p.id, name: p.name, todoCount: todoByProject.get(p.id) ?? 0 }))} value={tabId} onChange={(projectTab) => updateSettings({ projectTab })} />
        </div>
      )}
      <div ref={workRef} className={styles.work}>
        <section className={styles.list} aria-label={t("sessions.page.title")}>
          <div className={styles.listHead}>
            <SettingsBar
              view={settings.view}
              onView={(view) => updateSettings({ view })}
              grouping={settings.grouping}
              onGrouping={(grouping) => updateSettings({ grouping })}
              areCategoriesShown={settings.areCategoriesShown}
              onCategories={(areCategoriesShown) => updateSettings({ areCategoriesShown })}
              projects={orderedProjects.map((p) => ({ project: p, openCount: openByProject.get(p.id) ?? 0 }))}
              onMoveProject={moveProject}
              projectIds={projectIds}
              onToggleProject={toggleProject}
              onAllProjects={() => updateSettings({ hiddenProjectIds: [] })}
              isFiltersOpen={isFiltersOpen}
              onToggleFilters={() => setFiltersOpen((o) => !o)}
              onCloseFilters={() => setFiltersOpen(false)}
              changedCount={changedCount}
              onReset={resetSettings}
              showClosed={showClosed}
              closedCount={closedTotal}
              onShowClosed={setShowClosed}
              search={search}
              onSearch={setSearch}
              searchRef={searchRef}
              isSelecting={picked !== null}
              onSelect={() => !archiveMany.isPending && setPicked((current) => (current === null ? new Set() : null))}
              isZen={settings.isZen}
              onLeaveZen={toggleZen}
              quotas={usageQuotas.isError ? undefined : usageQuotas.data}
              now={now}
            />
          </div>
          <div className={styles.content} {...rowMenuHandlers}>
            {query.isPending ? (
              <LoadingState>{t("sessions.page.loading")}</LoadingState>
            ) : query.isError && !query.data ? (
              <div className={styles.error}>
                <ErrorMessage>{t("sessions.page.error", { message: query.error.message || t("sessions.page.errorUnknown") })}</ErrorMessage>
                <Button size="sm" onClick={() => void query.refetch()}>
                  {t("sessions.page.retry")}
                </Button>
              </div>
            ) : (
              <>
                {query.isError && <ErrorMessage>{t("sessions.page.refreshError", { message: query.error.message || t("sessions.page.errorUnknown") })}</ErrorMessage>}
                {picked !== null && (
                  <SelectionBar
                    count={pickedShown.length}
                    pickableCount={pickable.length}
                    isPending={archiveMany.isPending}
                    onToggleAll={() => setPicked(pickedShown.length === pickable.length ? new Set() : new Set(pickable.map((s) => s.id)))}
                    onArchive={onArchivePicked}
                    onLeave={() => setPicked(null)}
                  />
                )}
                {blocks.length === 0 && <EmptyState>{emptyText}</EmptyState>}
                {blocks.map((b) => (
                  <SessionGroup key={b.key} header={blockHeader(b, projectsById.get(b.key))} tint={b.kind === "project" ? logoOf(projectName(b.key), logos?.[b.key]).background : undefined}>
                    {!isBlockFolded(b) && renderBlock(b)}
                  </SessionGroup>
                ))}
                {showClosed && closed.sessions.length > 0 && (
                  <SessionGroup isMuted header={<ClosedHeader count={closed.sessions.filter((s) => !s.isArchived).length} />}>
                    {renderSessions(closed, true, true)}
                  </SessionGroup>
                )}
                {hasArchives && (
                  <SessionGroup
                    isMuted
                    isFlat={!isArchivedOpen || archived.length === 0}
                    header={<ArchivedToggle count={archivedTotal} isOpen={isArchivedOpen} onToggle={() => setArchivedOpen((o) => !o)} />}
                  >
                    {isArchivedOpen && archived.length > 0 && renderSessions({ sessions: archived, nodes: new Map() }, true, true)}
                  </SessionGroup>
                )}
              </>
            )}
          </div>
        </section>
        {selected && !isNarrow && !isFullscreen && !isSheetWideShown && listGrip}
        {selected && zoneId !== null && front !== null && (
          <div className={styles.switch}>
            <DetailSwitch
              kind={workbenchId !== null ? "workbench" : "server"}
              project={workbenchProject?.name ?? zoneId}
              readyCount={workbenchId !== null ? (workbenchProject?.landingReadyCount ?? 0) : 0}
              sessionTitle={selected.title}
              sessionTone={toneOf(selected)}
              front={front}
              comboParts={shortcutParts(switchShortcut)}
              onShow={showFront}
              onCloseWorkbench={closeZone}
              onCloseSession={closeDetail}
            />
          </div>
        )}
        {/* sessions-live FR-123: the session stays mounted under the Dashboard Projet, out of reach while hidden. */}
        <div className={styles.detail} inert={isSwitching && isWorkbenchShown}>
          {researcherAgent && (
            <ResearcherPanel
              key={researcherAgent.targetId}
              name={projectName(researcherAgent.projectId)}
              modelLabel={launchModels ? (modelOptions(launchModels.claudeCodeModel, launchModels.sessionModel).find((o) => o.value === optionOf(researcherAgent.model))?.label ?? null) : null}
              toValidate={researcherAgent.pendingProposals}
              ask={
                <AskForm
                  hasPresets={false}
                  label={t("sessions.researcher.field")}
                  placeholder={t("sessions.researcher.placeholder")}
                  isPending={researcherQuestions.ask.isPending}
                  error={
                    researcherQuestions.ask.isError
                      ? askErrorText(researcherQuestions.ask.error instanceof AskError && researcherQuestions.ask.error.status < 500 ? researcherQuestions.ask.error.status : null, researcherQuestions.ask.error instanceof AskError ? researcherQuestions.ask.error.code : null)
                      : null
                  }
                  onAsk={(body) =>
                    researcherQuestions.ask.mutateAsync(body).then(
                      () => true,
                      () => false,
                    )
                  }
                />
              }
              questions={
                <QuestionList
                  questions={researcherQuestions.query.data ?? []}
                  now={now}
                  age={age}
                  isPathShown
                  isDeleting={researcherQuestions.remove.isPending}
                  deleteError={researcherQuestions.remove.isError ? researcherQuestions.remove.error.message || t("sessions.toast.failedUnknown") : null}
                  onDelete={(id) =>
                    researcherQuestions.remove.mutateAsync(id).then(
                      () => true,
                      () => false,
                    )
                  }
                  proposals={{
                    project: projectName(researcherAgent.projectId),
                    settling: researcherQuestions.settle.isPending ? settlingKey(researcherQuestions.settle.variables.id, researcherQuestions.settle.variables.index) : null,
                    launchDefaults: devLaunchDefaultsOf(cliLaunch.data),
                    onSettle: (q, index, isAccepted, launch) =>
                      researcherQuestions.settle.mutate(
                        { id: q.id, index, isAccepted, launch },
                        { onError: (error) => showToast({ title: settleErrorText(error instanceof SettleError ? error.code : null, projectName(researcherAgent.projectId)), tone: "danger" }) },
                      ),
                  }}
                  develop={{
                    developing: researcherQuestions.develop.isPending ? researcherQuestions.develop.variables.id : null,
                    onDevelop: (q, launch) =>
                      researcherQuestions.develop.mutate(
                        { id: q.id, launch },
                        { onError: (error) => showToast({ title: settleErrorText(error instanceof SettleError ? error.code : null, projectName(researcherAgent.projectId)), tone: "danger" }) },
                      ),
                  }}
                />
              }
              isLoading={researcherQuestions.query.isPending}
              error={researcherQuestions.query.isError ? researcherQuestions.query.error.message || t("sessions.toast.failedUnknown") : null}
              onViewSession={researcherAgent.sessionId === null ? undefined : () => openSession(researcherAgent.sessionId ?? "")}
              onClose={closeDetail}
            />
          )}
          {selected && isSheetShown && (
            <QuestionSheetView
              key={selected.id}
              session={selected}
              isAgent={isSheetAgent}
              block={sheetBlock}
              isQueue={isSheetQueue}
              now={now}
              isPhone={isNarrow}
              wide={{ isOn: isSheetWideShown, onToggle: () => setSheetWide((on) => !on) }}
              waitAnswersOf={waitAnswersOf}
              onThread={() => showSheet(selected.id, false)}
              onClose={closeDetail}
              onCopy={(text) => void copy(text, t("questionSheets.toast.copied"), "")}
              onFailed={(title, hint) => showToast({ title, hint, tone: "danger" })}
            />
          )}
          {selected && !isSheetShown && (
          <SessionRefsContext value={sessionRefs}>
          <SessionDetail
            key={selected.id}
            layout={isNarrow ? "tabs" : "columns"}
            panelTab={settings.panelTab}
            isPanelOpen={settings.isSideOpen}
            onPanel={(panelTab) => updateSettings(panelTab === null ? { isSideOpen: false } : { panelTab, isSideOpen: true })}
            narrowTab={narrowTab}
            onNarrowTab={setNarrowTab}
            isDockFolded={settings.isDockFolded || laterReviewId === selected.id}
            onDockFolded={(isDockFolded) => {
              if (!isDockFolded && laterReviewId === selected.id) setLaterReviewId(null);
              if (isDockFolded !== settings.isDockFolded) updateSettings({ isDockFolded });
            }}
            dockHeights={settings.dockHeights}
            onDockHeight={(kind, height) => updateSettings({ dockHeights: { ...settings.dockHeights, [kind]: height } })}
            // FR-27: folded, the panel has no grip; a spacer keeps the grid's columns.
            between={settings.isSideOpen ? sideGrip : <span aria-hidden="true" />}
            session={fullOf(selected, wholeSelected.data)}
            projectName={projectName(selected.projectId)}
            newSessionModel={newSessionModel}
            now={now}
            pluginLines={pluginLinesOf(selected, developedPlugins)}
            foldedSections={folded}
            actions={actions}
            isFullscreen={isFullscreen}
            fileSummary={fileSummary.data}
            earlierTrails={trails.data?.runs}
            conversation={conversation}
            bugFixes={selected.isBugMonitor ? bugFixes : undefined}
            bugTickets={bugTickets}
            queued={queuedOf}
            quotaCancel={quotaCancelOf(selected)}
            reply={replyOf(selected)}
            waitAnswers={waitAnswersOf(selected)}
            onOpenFiles={openFiles}
            // A failure stays until a new run shows.
            nextRun={nextRun?.sessionId === selected.id && (nextRun.isPending || nextRun.runId === selected.runId) ? nextRun : null}
            newSessionOff={newSessionOffText}
            onOrchestrateFrom={canOrchestrateSelected ? (s) => openNewSessionDialog(s.folder, orchestratePresetOf(s)) : undefined}
            onAddSubSession={canAddSubSession(selected) ? (s) => openNewSessionDialog(s.folder, subSessionPresetOf(s)) : undefined}
            // The projects unread: open, the API's session_outside_project answers a session no project holds.
            bugReportOff={projectsQuery.isError ? newSessionOffText : bugReportBlock(newSessionOffText, projectsQuery.data && projectOfFolder(selected.folder, projectsQuery.data.projects))}
            onReportBug={(s) => {
              setFeedbackSend(null);
              setFeedbackFor({ session: s, kind: "bug" });
            }}
            onFeedback={(s) => {
              setFeedbackSend(null);
              setFeedbackFor({ session: s, kind: "other" });
            }}
            // FR-160: the research that follows this one is its « Suite », never among its « Sous-sessions ».
            subSessions={sessions.filter((c) => c.parentId === selected.id && c.researchFollows !== selected.id).sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))}
            parent={sessions.find((c) => c.id === selected.parentId) ?? null}
            follower={sessions.find((c) => c.id === selected.researchFollowedBy) ?? null}
            landing={{ line: landingLineOf(selected, sessions), entryTo: workbenchEntryOf(selected) }}
            archiveMerge={mergedOfSelected.length === 0 ? null : { count: mergedOfSelected.length, isPending: archiveMany.isPending, onArchive: () => archiveMerge(mergedOfSelected) }}
            landingWorks={selectedWorks}
            // FR-116: a release train's progress replaces the « Récap » card.
            reviewPanel={reviewPanel}
            guidedPanel={guidedPanel}
            guidedFinish={guidedFinish}
            guidedFollowUp={followUpOf(selected, sessions)}
            recapCard={
              recap !== null &&
              selectedWorks.length <= 1 &&
              recapProjectId !== null && (
                <RecapCard
                  card={recap}
                  onOpenPr={(pr) => ("entry" in pr ? openWorkbench(recapProjectId, "landings", pr.entry) : openWorkbench(recapProjectId, "landings", undefined, pr.sha))}
                  onOpenSession={actions.onOpen}
                />
              )
            }
            // sessions-live FR-215: the ticket's own session alone reads its steps (a research's or a landing's never does).
            {...ticketHead}
            testChoice={testChoiceOf(selected)}
            ticket={
              selectedTicket !== null && <SessionTicket ticket={selectedTicket} onOpen={openSelectedTicket} />
            }
            notedBugs={notedBugs.length > 0 ? notedBugs.map((b) => <SessionBug key={b.id} bug={b} />) : null}
            sheetMore={sheetEntry.more}
            onClose={closeDetail}
            onToggleFullscreen={toggleFullscreen}
            onToggleSection={(section) => updateSettings({ foldedSections: toggleSection(settings.foldedSections, isFullscreen ? "fullscreen" : "panel", section) })}
          />
          </SessionRefsContext>
          )}
        </div>
        {/* sessions-live FR-123: hidden behind the session, kept mounted with its state (scroll, segment, draft). */}
        {zoneId !== null && (!isNarrow || isSwitching) && (
          <div className={`${styles.workbench} ${isWorkbenchShown ? "" : styles.behind}`} inert={!isWorkbenchShown}>
            <Suspense fallback={null}>
              {workbenchId !== null ? (
                <WorkbenchModal key={workbenchId} projectId={workbenchId} isInline onClose={closeWorkbench} />
              ) : (
                <ServerModal key={zoneId} projectId={zoneId} isInline onClose={closeServer} />
              )}
            </Suspense>
          </div>
        )}
      </div>
      {zoneId !== null && isNarrow && !isSwitching && (
        <Suspense fallback={null}>
          {workbenchId !== null ? <WorkbenchModal key={workbenchId} projectId={workbenchId} onClose={closeWorkbench} /> : <ServerModal key={zoneId} projectId={zoneId} onClose={closeServer} />}
        </Suspense>
      )}
      {settingsProject && (
        <Suspense fallback={null}>
          <ProjectSettingsWindow key={settingsProject.id} project={settingsProject} onClose={() => setSettingsId(null)} />
        </Suspense>
      )}
      {scratchpadFor && (
        <Suspense fallback={null}>
          <ProjectScratchpadWindow
            key={scratchpadFor.id}
            project={scratchpadFor}
            onLost={() => showToast({ title: t("projects.scratchpad.lost", { project: scratchpadFor.name }), hint: t("projects.scratchpad.lostHint"), tone: "warn" })}
            onClose={() => setScratchpadFor(null)}
          />
        </Suspense>
      )}
      <TestDialogs ask={mergeAsk} refusal={null} onClose={() => setMergeAsk(null)} />
      <ConfirmDialog
        isOpen={asked !== null}
        title={asked?.confirm.title ?? ""}
        message={asked?.confirm.message ?? ""}
        confirmLabel={asked?.confirm.confirmLabel ?? ""}
        cancelLabel={t("sessions.archiveConfirm.cancel")}
        confirmVariant={asked?.kind === "next" ? "primary" : "danger"}
        isPending={asked?.kind !== "next" && pending.isPending}
        error={asked?.kind !== "next" && pending.isError ? errorText(pending.error) : null}
        onConfirm={() => {
          if (asked?.kind === "next") {
            setAsked(null);
            launchNext(asked.session, asked.step, asked.place, asked.launch);
          } else if (asked) {
            if (asked.kind === "stop") stopNow(asked.session);
            else archiveNow(asked.session.id);
          }
        }}
        onCancel={() => {
          pending.reset();
          setAsked(null);
        }}
      >
        {asked?.kind === "archive" && asked.session.note && <NoteText note={asked.session.note} />}
      </ConfirmDialog>
      <ConfirmDialog
        isOpen={bulkAsked !== null}
        title={bulkAsked?.confirm.title ?? ""}
        message={bulkAsked?.confirm.message ?? ""}
        confirmLabel={bulkAsked?.confirm.confirmLabel ?? ""}
        cancelLabel={t("sessions.archiveConfirm.cancel")}
        isPending={archiveMany.isPending}
        error={null}
        onConfirm={() => bulkAsked && archivePicked(bulkAsked.sessions)}
        onCancel={() => {
          if (!archiveMany.isPending) setBulkAsked(null);
        }}
      >
        {bulkAsked?.sessions.map((s) => s.note && <NoteText key={s.id} note={s.note} />)}
      </ConfirmDialog>
      {selected && filesWindow && (
        <FilesWindow
          key={selected.id}
          request={requestText(selected)}
          branch={selected.branch}
          projectName={projectName(selected.projectId)}
          paths={selected.touchedFiles}
          summary={fileSummary.data}
          isSummaryFailed={fileSummary.isError}
          shown={filesWindow.file}
          isFromExplorer={filesWindow.isFromExplorer}
          diff={
            filesWindow.file === null
              ? null
              : { file: filesWindow.file, diff: fileDiff.data, isLoading: fileDiff.isFetching, error: fileDiff.isError ? fileDiff.error.message : null }
          }
          headAction={
            isLaunchOffered(selected) && (
              <GuidedLaunchButton reason={guidedBlockText(selected.guidedLaunch?.block ?? null)} isPending={guidedLaunchingId === selected.id} onLaunch={() => actions.onGuidedReview(selected)} />
            )
          }
          onShow={(file) => setFilesOpen({ ...filesWindow, file })}
          onClose={() => setFilesOpen(null)}
        />
      )}
      {feedbackFor && (
        <FeedbackDialog
          key={`${feedbackFor.kind}-${feedbackFor.session.id}`}
          kind={feedbackFor.kind}
          sessionTitle={feedbackFor.session.title}
          isPending={feedbackSend?.sessionId === feedbackFor.session.id && feedbackSend.isPending}
          error={feedbackSend?.sessionId === feedbackFor.session.id ? feedbackSend.error : null}
          models={launchModels}
          onSend={(text, model) => sendFeedback(feedbackFor.session, feedbackFor.kind, text, model)}
          onClose={() => setFeedbackFor(null)}
        />
      )}
      {sheetEntry.dialog}
      {rowMenu && menuTarget && <SessionMenu key={`${rowMenu.x} ${rowMenu.y} ${rowMenu.row.dataset.menu}`} menu={rowMenu} {...menuTarget} isOutdated={menuTarget.session !== undefined && pluginMarks.get(menuTarget.session.id)?.kind === "behind"} actions={actions} onClose={() => setRowMenu(null)} />}
      {renameFor && (
        <RenameDialog
          key={renameFor.id}
          name={renameFor.name}
          request={requestText(renameFor)}
          isPending={saveName.isPending}
          error={saveName.isError ? saveName.error.message || t("sessions.toast.failedUnknown") : null}
          onSave={(text) => saveName.mutate({ id: renameFor.id, text }, { onSuccess: () => setRenameFor(null) })}
          onClose={() => setRenameFor(null)}
        />
      )}
      {noteFor && (
        <NoteDialog
          key={noteFor.id}
          note={noteFor.note}
          isPending={saveNote.isPending}
          error={saveNote.isError ? saveNote.error.message || t("sessions.toast.failedUnknown") : null}
          onSave={(text) => saveNote.mutate({ id: noteFor.id, text }, { onSuccess: () => setNoteFor(null) })}
          onClose={() => setNoteFor(null)}
        />
      )}
      {ticketFor && (
        <ProjectTicketDialog
          projectId={ticketFor.projectId}
          freeSession={{
            block: newSessionOffText,
            onOpen: (text) => {
              setTicketFor(null);
              openNewSessionDialog(ticketFor.folder, freePresetOf(text));
            },
          }}
          onCreated={(id) => {
            setTicketFor(null);
            openWorkbench(ticketFor.projectId, "landings", undefined, undefined, id);
          }}
          onToast={(title, tone) => showToast({ title, tone })}
          onClose={() => setTicketFor(null)}
        />
      )}
      {newSession && (
        <NewSessionDialog
          projects={projectsQuery.data?.projects ?? null}
          error={projectsQuery.isError ? projectsQuery.error.message || t("sessions.toast.failedUnknown") : null}
          folder={newSession.folder}
          preset={newSession.preset}
          prefs={parsePrefs(readStored(PREFS_KEY))}
          onPrefs={(changed) => writeStored(PREFS_KEY, { ...parsePrefs(readStored(PREFS_KEY)), ...changed })}
          onCopy={copyText}
          launch={{
            isPending: launch.isPending,
            error: launchError,
          }}
          projectQuestions={shownQuestions.projectQuestions}
          onProjectShown={shownQuestions.onProjectShown}
          onRecapOpen={() => launch.reset()}
          onLaunch={startSession}
          onUpload={uploadAttachment}
          agents={agentPicker}
          models={launchModels}
          // A start under way finishes in the window: its toast or its error stays seen.
          onClose={() => {
            if (!launch.isPending) setNewSession(null);
          }}
        />
      )}
      {toast && (
        <Toast
          key={toast.id}
          title={toast.title}
          tone={toast.tone}
          icon={toast.isOpened ? <OpenIcon /> : undefined}
          duration={toast.blockedCommand ? 14_000 : toast.hint ? 6_000 : 3_500}
          closeLabel={t("app.toast.close")}
          onClose={() => setToast(null)}
        >
          {toast.blockedCommand && <BlockedCommand command={toast.blockedCommand} />}
          {toast.hint && <span className={styles.hint}>{toast.hint}</span>}
        </Toast>
      )}
    </div>
  );
}

