import { useId, useRef, useState, type ComponentProps, type CSSProperties } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { copyText } from "../../../shared/lib/clipboard.ts";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { readStored, writeStored } from "../../../shared/lib/storage.ts";
import { useNow } from "../../../shared/lib/useNow.ts";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog.tsx";
import { EmptyState } from "../../../shared/ui/EmptyState.tsx";
import { Grip } from "../../../shared/ui/Grip.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { Button } from "../../../shared/ui/Button.tsx";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { BackIcon, ChevronRightIcon, FlaskIcon, HistoryIcon } from "../../../shared/ui/icons.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { Modal } from "../../../shared/ui/Modal.tsx";
import { Segmented } from "../../../shared/ui/Segmented.tsx";
import { Toast, type ToastTone } from "../../../shared/ui/Toast.tsx";
import { useChangelogLinksQuery } from "../../projects/data/useChangelogLinksQuery.ts";
import { useProjectChangelogQuery } from "../../projects/data/useProjectChangelogQuery.ts";
import { useProjectsQuery } from "../../projects/data/useProjectsQuery.ts";
import { ChangelogTimeline } from "../../projects/ui/ChangelogTimeline.tsx";
import { localDay } from "../../projects/ui/changelog.ts";
import { useSessionsQuery } from "../../sessions/data/useSessionsQuery.ts";
import { useOlderArchivedQuery } from "../../sessions/data/useOlderArchivedQuery.ts";
import { LaunchFailure, useLaunchSessionMutation } from "../../sessions/data/useLaunchSessionMutation.ts";
import { FilesWindow } from "../../sessions/ui/FilesWindow.tsx";
import { buildFileTree, orderedFiles } from "../../sessions/ui/fileTree.ts";
import { GRIP_COLUMN, MIN_PANEL_WIDTH, PANEL_WIDTH_STEP, clampPanelWidth, parsePanelWidth } from "../../sessions/ui/panelWidth.ts";
import { NewSessionDialog } from "../../sessions/ui/NewSessionDialog.tsx";
import { uploadAttachment } from "../../sessions/data/uploadAttachment.ts";
import { modelSentOf, parsePrefs, PREFS_KEY, recetteOf, sessionsOfProject, type LaunchRequest, type NewSessionForm } from "../../sessions/ui/newSession.ts";
import { useCliLaunchQuery } from "../../settings/data/useCliLaunchQuery.ts";
import { useProjectSettingsQuery, useShownProjectQuestions } from "../../settings/data/useProjectSettingsQuery.ts";
import { launchModelsOf } from "../../settings/ui/launchModels.ts";
import { newSessionBlock } from "../../settings/ui/settingsForm.ts";
import {
  useHandOffQaCheckMutation,
  useEntryFilesQuery,
  useLandedPrQuery,
  useLandedPrsQuery,
  useLandingsQuery,
  useLaunchLandingMutation,
  useLaunchTrainMutation,
  useLaunchQaMutation,
  useCleanupMutation,
  useCleanupQuery,
  usePushStateQuery,
  useOpenWorktreeMutation,
  useQaRunQuery,
  useQaRunsQuery,
  useRemoveLandingMutation,
  useStartResearchMutation,
} from "../data/useWorkbench.ts";
import { useArchiveDeliveredMutation, useArchivedTicketsQuery, useAttachTicketMutation, useCreateTicketsMutation, useDeleteTicketMutation, useMoveTicketMutation, useTicketsQuery, useTicketTestChoiceMutation, useUpdateTicketMutation } from "../data/useTickets.ts";
import { GapsBlock, type GapFix } from "../ui/GapsBlock.tsx";
import { MoveDialog, type MoveQuestion } from "../ui/MoveDialog.tsx";
import { actionOf, gapKey, movePlanOf, type MoveOption, type TicketGap } from "../ui/ticketMove.ts";
import { columnLabel } from "../ui/TicketBoard.tsx";
import { codeOf, useTicketCreation } from "./useTicketCreation.ts";
import { useAgentMutation } from "../../sessions/data/useAgentMutation.ts";
import { mergeArchiveBatchesOf, mergedSessionsOf, withOlderArchived, type AgentKind } from "../../sessions/data/sessionView.ts";
import { useSessionFlags } from "../../sessions/data/useSessionFlags.ts";
import { useArchiveSessionsMutation } from "../../sessions/data/useArchiveSessionsMutation.ts";
import { mergeArchiveToastOf } from "../../sessions/ui/sessionText.ts";
import { agentName } from "../../sessions/ui/agentsStrip.ts";
import type { AgentPicker } from "../../sessions/ui/NewSessionDialog.tsx";
import { effectiveModel } from "../../settings/ui/launchModels.ts";
import { ProjectLauncher } from "../ui/ProjectLauncher.tsx";
import { devLaunchDefaultsOf, type DevLaunch } from "../ui/devLaunch.ts";
import { freePresetOf, researchPresetOf, TICKET_CHOICE_KEY, ticketChoiceOf } from "../ui/launcher.ts";
import { QaDetail, QaList } from "../ui/QaParts.tsx";
import { batchOf, bugDraftOf, checkSourceOf, freeQaBlock, generationOf } from "../ui/qaView.ts";
import { QaTicketsDialog } from "../ui/QaTicketsDialog.tsx";
import { explorerDiff, explorerSummary } from "../ui/prFiles.ts";
import { RecapCard } from "../ui/RecapCard.tsx";
import { factsOfWork, recapCardOf, workOfSession, type RecapFacts, type Work } from "../ui/recapCard.ts";
import { cardsOf, deliveredCount, filterCards, selectedKeyOf, type BoardFilter, type Card, type TicketAction, type TicketStatus } from "../ui/board.ts";
import { NewTicketDialog, type CreateThen, type NewTicket } from "../ui/NewTicketDialog.tsx";
import { TicketBoard } from "../ui/TicketBoard.tsx";
import { TicketDetail } from "../ui/TicketDetail.tsx";
import type { TicketDraft } from "../ui/TicketForm.tsx";
import { useInstanceHandOver } from "../../sessions/pages/useInstanceHandOver.tsx";
import { TestDialogs } from "../ui/TestDialogs.tsx";
import { TestQueue } from "../ui/TestQueue.tsx";
import { checkoutHoldOf, goesAlone, landedTestOf, testWaitingOf } from "../ui/testQueue.ts";
import { QueueBar } from "../ui/QueueCard.tsx";
import { EntryDetail, Gone, LandedDetail, LandingQueue, LaunchButton } from "../ui/WorkbenchParts.tsx";
import { useTestQueueActions } from "./useTestQueueActions.ts";
import { errorText, launchAvailability, moveErrorText, queueCount, queueErrorText, reviewSessionOf, segmentOf, waitingOf, type LandingEntry } from "../ui/workbenchView.ts";
import { CleanupDialog } from "../ui/CleanupDialog.tsx";
import { autoCleanupText, cleanupToastOf } from "../ui/cleanup.ts";
import { pushButtonOf } from "../ui/push.ts";
import { PushWindow } from "./PushWindow.tsx";
import styles from "./WorkbenchModal.module.css";

interface ToastState {
  id: number;
  title: string;
  hint?: string;
  tone: ToastTone;
}

// `workbench` FR-12: the journal folded or not, kept on this device.
const JOURNAL_KEY = "selo-ops/workbench/journal-folded";
// `workbench` FR-57: the ticket detail's width, kept on this device; 520 px by default.
const PANE_WIDTH_KEY = "selo-ops/workbench/pane-width";
const DEFAULT_PANE_WIDTH = 520;

// `workbench` FR-01 to FR-50: a project's Dashboard Projet, in a window over the page it was opened from: the launcher, the
// board of its tickets (FR-42 to FR-50) under the landing queue, its recettes (FR-29 to FR-32); the segment and the card
// picked kept in the address (`?tab=`, `?ticket=`, and `?entry=` or `?pr=` from a PR's links, `?qa=`, beside `?atelier=`),
// its journal on the right, a ticket's detail in its place.
// `isInline`: in Sessions live, in the zone of the session's detail, the list usable beside it.
export function WorkbenchModal({ projectId, isInline = false, onClose }: { projectId: string; isInline?: boolean; onClose: () => void }) {
  const [params, setParams] = useSearchParams();
  const tab = segmentOf(params.get("tab"));
  const landings = useLandingsQuery(projectId);
  const tickets = useTicketsQuery(projectId);
  // `ticket` BR-26: the archived tickets, read from the moment « Archivé » is unfolded, or a ticket opened from the address
  // is not among the others, then kept read.
  const [isArchiveWanted, setArchiveWanted] = useState(false);
  const ticketParam = tab === "board" ? params.get("ticket") : null;
  const isTicketUnread = ticketParam !== null && tickets.data !== undefined && !tickets.data.tickets.some((ticket) => String(ticket.id) === ticketParam);
  if (isTicketUnread && !isArchiveWanted) setArchiveWanted(true);
  const archivedTickets = useArchivedTicketsQuery(projectId, isArchiveWanted || isTicketUnread);
  // FR-73: « Archiver les livrés », its question open.
  const archiveDelivered = useArchiveDeliveredMutation(projectId);
  const [isArchivingDelivered, setArchivingDelivered] = useState(false);
  const updateTicket = useUpdateTicketMutation(projectId);
  // FR-44, FR-48, `ticket` BR-29: a move acting on its session, its question open; FR-74: a gap's fix on its way, those
  // that failed with their reason.
  const moveTicket = useMoveTicketMutation(projectId);
  const attachTicket = useAttachTicketMutation(projectId);
  const [moveQuestion, setMoveQuestion] = useState<MoveQuestion | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [fixingGap, setFixingGap] = useState<string | null>(null);
  const [gapErrors, setGapErrors] = useState<Record<string, string>>({});
  const deleteTicket = useDeleteTicketMutation(projectId);
  // FR-61: « Générer les tickets » of the recette shown.
  const createTickets = useCreateTicketsMutation(projectId);
  const [isGenerating, setGenerating] = useState(false);
  // `workbench` FR-29 to FR-32: the recettes, the one picked with its report.
  const qaRuns = useQaRunsQuery(projectId);
  const qaParam = params.get("qa");
  const qaRun = useQaRunQuery(projectId, tab === "qa" ? qaParam : null);
  const reportedRun = qaRun.data?.report != null ? qaRun.data : null;
  const launchQa = useLaunchQaMutation();
  const handQa = useHandOffQaCheckMutation(projectId);
  const projects = useProjectsQuery();
  const [isJournalFolded, setJournalFolded] = useState(() => readStored(JOURNAL_KEY) === true);
  const journalId = useId();
  const [paneWidth, setPaneWidth] = useState(() => parsePanelWidth(readStored(PANE_WIDTH_KEY)));
  const pageRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const sessions = useSessionsQuery();
  // `session` BR-64: a ticket's sessions and a PR's developer may be archived long ago, out of the list: read once here.
  const olderArchived = useOlderArchivedQuery(true);
  const knownSessions = sessions.data === undefined || olderArchived.data === undefined ? undefined : withOlderArchived(sessions.data.sessions, olderArchived.data);
  const flags = useSessionFlags();
  const archiveMany = useArchiveSessionsMutation();
  const settings = useProjectSettingsQuery(projectId);
  const launchLanding = useLaunchLandingMutation(projectId);
  const launchTrain = useLaunchTrainMutation(projectId);
  const remove = useRemoveLandingMutation(projectId);
  const openFolder = useOpenWorktreeMutation(projectId);
  // `workbench` FR-59: « Nettoyer les worktrees », its worktrees read only while it is open.
  const [isCleanupOpen, setCleanupOpen] = useState(false);
  const cleanupList = useCleanupQuery(projectId, isCleanupOpen);
  const cleanup = useCleanupMutation(projectId);
  // `workbench` FR-86: « Push », and FR-87's window with the branch it was opened on.
  const pushState = usePushStateQuery(projectId);
  const pushButton = pushButtonOf(pushState.data, pushState.isError);
  const [pushing, setPushing] = useState<string | null>(null);
  const launch = useLaunchSessionMutation({ opensTrustStep: true });
  // sessions-live FR-61: the recap's « Modèle » preset (`settings` BR-11, BR-12).
  const cliLaunch = useCliLaunchQuery();
  const now = useNow(30_000);
  const [removing, setRemoving] = useState<LandingEntry | null>(null);
  // `workbench` FR-54: the card whose ticket the person asked to delete, from the board or its detail.
  const [deleting, setDeleting] = useState<Card | null>(null);
  // `workbench` FR-37, FR-38: the « Nouvelle session » window on its preset; `onStarted` clears the launcher.
  const [launching, setLaunching] = useState<{ preset: Partial<NewSessionForm>; onStarted?: () => void } | null>(null);
  // FR-46: « Nouveau ticket », in the column it was opened from, the launcher's text or a check's fiche in it.
  // `extra`: what « Créer un bug » records of its check (`ticket` BR-20).
  const [newTicket, setNewTicket] = useState<{ status: "new" | "accepted"; text: string; draft: TicketDraft | null; onCreated?: () => void; extra?: Pick<NewTicket, "source" | "reportedSessionId"> } | null>(null);
  const [filter, setFilter] = useState<BoardFilter>("all");
  const [search, setSearch] = useState("");
  const [toast, setToast] = useState<ToastState | null>(null);
  const shownQuestions = useShownProjectQuestions(launching !== null);
  const showToast = (title: string, tone: ToastTone, hint?: string) => setToast((prev) => ({ id: (prev?.id ?? 0) + 1, title, tone, ...(hint === undefined ? {} : { hint }) }));

  const project = projects.data?.projects.find((p) => p.id === projectId) ?? null;
  const { createTicket, launchTicket, researchTicket, sendTicket, deepen, create: createAndThen, suggest } = useTicketCreation(projectId, project?.name ?? "", showToast);
  // `workbench` FR-01: the project's « Revue » in the header (`settings` BR-34).
  const choice = settings.data?.choice ?? null;
  const agent = sessions.data?.agents.find((a) => a.targetId === projectId && a.kind === "devAgent");
  const entries = landings.data?.entries ?? [];
  // `workbench` FR-42: « Mergé » holds the landed works, read 30 at a time.
  const landed = useLandedPrsQuery(projectId, tab === "board", undefined);
  const landedPrs = landed.data?.pages.flatMap((page) => page.prs) ?? [];
  const cards = cardsOf([...(tickets.data?.tickets ?? []), ...(archivedTickets.data?.tickets ?? [])], entries, landedPrs, tickets.data);
  const shownCards = filterCards(cards, filter, search, localDay(now));
  const selectedKey = tab === "board" ? selectedKeyOf({ ticket: params.get("ticket"), entry: params.get("entry"), pr: params.get("pr") }, cards) : null;
  // FR-27: a landed PR opened from the journal shows whether or not its row is loaded.
  const selectedCard: Card | null =
    cards.find((c) => c.key === selectedKey) ??
    (selectedKey?.startsWith("pr:") ? { key: selectedKey, ticket: null, type: "dev", number: null, title: "", status: "done", entry: null, landed: { sha: selectedKey.slice(3), version: null, date: null }, at: "" } : null);
  const selectedEntry = selectedCard?.entry ?? null;
  const landedSha = selectedCard?.landed?.sha ?? null;
  const entryFiles = useEntryFilesQuery(projectId, selectedEntry);
  const landedPr = useLandedPrQuery(projectId, landedSha);
  // `workbench` FR-12: the changelog, read while the journal shows, and its links while a landed PR's detail shows
  // (`project` BR-11: is it its developer's newest work).
  const isPaneOpen = tab === "board" && selectedKey !== null;
  const isChangelogRead = (!isJournalFolded && !isPaneOpen) || landedSha !== null;
  const changelog = useProjectChangelogQuery(isChangelogRead ? projectId : null);
  const changelogLinks = useChangelogLinksQuery(isChangelogRead ? projectId : null, changelog.data);
  // `workbench` FR-33: the diff explorer over the open PR's changes (its branch against its merge base) or the landed one's
  // (its commit against its parent), from the files its detail already read; local state, so that closing it leaves the
  // detail as it was.
  const prChanges =
    selectedEntry !== null
      ? entryFiles.data && { key: `entry:${selectedEntry.worktree}:${selectedEntry.sha}`, files: entryFiles.data, sha: selectedEntry.sha, subject: selectedEntry.subject, branch: selectedEntry.branch }
      : landedSha !== null && landedPr.data?.pr && landedPr.data.files
        ? { key: `pr:${landedPr.data.pr.sha}`, files: landedPr.data.files, sha: landedPr.data.pr.sha.slice(0, 7), subject: landedPr.data.pr.subject, branch: null }
        : null;
  const [explorer, setExplorer] = useState<{ key: string; file: string | null; isFromExplorer: boolean } | null>(null);
  // Another PR shown, or none: the explorer goes.
  if (explorer !== null && explorer.key !== prChanges?.key) setExplorer(null);
  const explore = (file: string | null) => {
    if (!prChanges) return;
    const first = orderedFiles(buildFileTree(prChanges.files.map((f) => f.file)))[0] ?? null;
    setExplorer({ key: prChanges.key, file: file ?? first, isFromExplorer: file === null });
  };
  const fixBlock = newSessionBlock(cliLaunch.data, cliLaunch.isError || cliLaunch.failureCount > 0);
  // `ticket` BR-06: the dev agent's session id, undefined while the sessions are not read yet.
  const devAgentId = sessions.data === undefined ? undefined : (agent?.sessionId ?? null);
  const ticketLaunchBlock = devAgentId === null ? t("workbench.ticket.noDevAgent", { project: project?.name ?? "" }) : null;
  // `workbench` FR-24, FR-36 to FR-41: the launcher on the project.
  const startResearch = useStartResearchMutation();
  const agentMutation = useAgentMutation();
  const projectAgents = sessions.data?.agents.filter((a) => a.targetId === projectId) ?? [];
  // FR-36: the entry's « Auto » or type chosen last, kept in this browser; FR-45: its field, which the phone's round button focuses.
  const [ticketChoice, setTicketChoice] = useState(() => ticketChoiceOf(readStored(TICKET_CHOICE_KEY)));
  const entryRef = useRef<HTMLTextAreaElement>(null);
  const devAgentName = agentName(project?.name ?? "", "devAgent");
  const launchModels = launchModelsOf(cliLaunch.data);
  // FR-53: the presets of a dev launch button's menu.
  const launchDefaults = devLaunchDefaultsOf(cliLaunch.data);
  // `dev-agent` BR-12: a ticket's launch offers its project's base branch, else the branch its checkout is on.
  const checkoutBranch = project?.baseBranch ?? project?.branch ?? undefined;
  // FR-84: the queue read with the landings, null while the project's « File de test » is off.
  const testQueue = landings.data?.testQueue ?? null;
  const isTestQueueOn = testQueue !== null;
  // FR-83: the checkout on the branch under test, or that branch merging: nothing else merges.
  const { testedBranch, isMerging: isTestMerging } = checkoutHoldOf(testQueue);
  const isLandingBusy = (landings.data?.isLandingRunning ?? false) || isTestMerging;
  const testActions = useTestQueueActions(projectId, showToast);
  // FR-85: a waiting session given the instance, or put first.
  const instanceHandOver = useInstanceHandOver({ onDone: (title, hint) => showToast(title, "done", hint), onSettled: () => void landings.refetch() });
  // The branch validated, seen until its merge ends: merged, it says so with the next one to test.
  const [merging, setMerging] = useState<{ worktree: string; branch: string; baseBranch: string } | null>(null);
  const mergingNow = testQueue?.underTest?.state === "merging" ? entries.find((e) => e.branch === testQueue.underTest?.branch) : undefined;
  if (mergingNow !== undefined && mergingNow.branch !== merging?.branch) setMerging({ worktree: mergingNow.worktree, branch: mergingNow.branch, baseBranch: mergingNow.baseBranch });
  else if (merging !== null && landings.data !== undefined) {
    const end = landedTestOf(merging, testQueue, entries);
    if (end !== "running") setMerging(null);
    if (end === "landed") {
      const next = testWaitingOf(entries)[0];
      showToast(t("workbench.testQueue.toast.merged", { branch: merging.worktree, base: merging.baseBranch }), "done", next && t("workbench.testQueue.toast.next", { branch: next.worktree }));
    }
  }
  const saveTestChoice = useTicketTestChoiceMutation(projectId);
  const modelOfAgent = (kind: AgentKind) => launchModels && effectiveModel(projectAgents.find((a) => a.kind === kind)?.model ?? "default", launchModels.sessionModel);
  const block = freeQaBlock(fixBlock);
  // `project` BR-11, `workbench` FR-03, FR-27: the PR detail's « Récap » card, its developer's recap (when the work is its
  // newest) and landing session from the sessions read; no « Voir la PR » where it sits.
  const recapOf = (work: Work, files: RecapFacts["files"]) => {
    const developer = knownSessions?.find((s) => s.id === work.devId);
    const newest = work.devId === null ? null : workOfSession({ id: work.devId, isLanding: false, landingOf: null }, entries, changelogLinks.data ?? []);
    const card = recapCardOf(factsOfWork(work, newest, developer, files), "pr");
    return card && <RecapCard card={card} onOpenSession={(id) => void navigate(`/?session=${encodeURIComponent(id)}`)} />;
  };
  // FR-39: a recette at once, with FR-30's toasts; the model sent only when changed (`qa` BR-07).
  const sendRecette: ComponentProps<typeof ProjectLauncher>["onRecette"] = ({ mode: recette, text, model }, onDone) =>
    launchQa.mutate(
      { projectId, body: recetteOf(recette, text, modelSentOf(model, modelOfAgent("qaTester"))) },
      {
        onSuccess: () => {
          onDone();
          showToast(t("workbench.qa.launched"), "done");
        },
        onError: (error) => showToast(t("workbench.qa.launchFailed", { reason: errorText(codeOf(error)) }), "danger"),
      },
    );
  // `sessions-live` FR-108, FR-135, FR-136: the window's agents; a research or a recette closes it, a refusal stays in it.
  const agentPicker: AgentPicker = {
    list: sessions.data?.agents ?? [],
    off: block,
    onActivate: (a) => agentMutation.mutateAsync({ agent: a, isEnabled: true }),
    onResearch: (target, text) =>
      startResearch.mutateAsync({ projectId: target.id, text }).then(
        () => {
          launching?.onStarted?.();
          setLaunching(null);
          showToast(t("sessions.toast.researchLaunched", { label: agentName(target.name, "researcher") }), "done");
        },
        (error: Error) => {
          throw new Error(errorText(codeOf(error)));
        },
      ),
    onRecette: (target, body) =>
      launchQa.mutateAsync({ projectId: target.id, body }).then(
        () => {
          launching?.onStarted?.();
          setLaunching(null);
          showToast(t("workbench.qa.launched"), "done");
        },
        (error: Error) => {
          throw new Error(errorText(codeOf(error)));
        },
      ),
  };
  const runList = qaRuns.data?.runs ?? [];
  const isSelected = tab === "board" ? isPaneOpen : qaParam !== null;

  const setParam = (changes: Record<string, string | null>) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      for (const [key, value] of Object.entries(changes)) {
        if (value === null) next.delete(key);
        else next.set(key, value);
      }
      return next;
    });
  const back = () => setParam({ ticket: null, entry: null, pr: null, qa: null });
  const select = (key: string) => setParam({ tab: "board", ticket: key, entry: null, pr: null, qa: null });
  // `workbench` FR-27, `projects` FR-18: a landed PR's detail, from « Mergé » or from the journal's hash.
  const openPr = (sha: string) => select(cards.find((c) => c.landed !== null && (c.landed.sha.startsWith(sha) || sha.startsWith(c.landed.sha)))?.key ?? `pr:${sha}`);
  // `workbench` FR-57: the board keeps 560 px beside the detail, as the page's CSS does when the window shrinks.
  const clampedPane = (width: number) => clampPanelWidth(width, (pageRef.current?.clientWidth ?? window.innerWidth) - GRIP_COLUMN);
  const updatePaneWidth = (width: number | null) => {
    pageRef.current?.style.setProperty("--pane-w", `${width ?? DEFAULT_PANE_WIDTH}px`);
    setPaneWidth(width);
    writeStored(PANE_WIDTH_KEY, width);
  };
  const toggleJournal = () => {
    writeStored(JOURNAL_KEY, !isJournalFolded);
    setJournalFolded(!isJournalFolded);
  };

  // `workbench` FR-11: the landing session started says so; a refusal is worded by its code.
  // FR-83: one with a migration never tested asks first.
  const landNow = (worktree: string) =>
    launchLanding.mutate(worktree, {
      onSuccess: () => showToast(t("workbench.launch.toast"), "done"),
      onError: (error) => showToast(t("workbench.launch.failed", { reason: queueErrorText(codeOf(error), error.message) }), "danger"),
    });
  const beforeMerge = (worktrees: string[], go: () => void) => testActions.beforeMerge(entries.filter((e) => worktrees.includes(e.worktree)), go);
  const startLanding = (worktree: string) => beforeMerge([worktree], () => landNow(worktree));
  // `workbench` FR-35: the release train started says so, a single entry landed on its own (FR-11); a refusal is worded by
  // its code, as FR-11's.
  const startTrain = (worktrees: string[]) =>
    worktrees.length === 1
      ? startLanding(worktrees[0] ?? "")
      : beforeMerge(worktrees, () =>
          launchTrain.mutate(worktrees, {
            onSuccess: () => showToast(t("workbench.train.toast", { count: worktrees.length }), "done"),
            onError: (error) => showToast(t("workbench.launch.failed", { reason: queueErrorText(codeOf(error), error.message) }), "danger"),
          }),
        );
  // `workbench` FR-51: the project's merged sessions (`session` BR-58), archived at once, no confirmation; a landing may be
  // among the older archived.
  const merged = mergedSessionsOf(sessionsOfProject(knownSessions ?? sessions.data?.sessions ?? [], projects.data?.projects ?? [], projectId), flags.isPinned);
  // FR-25, FR-77: each queue's fold, kept over a change of segment, never stored; « File de merge » folds again once it is
  // no longer shown.
  const waiting = waitingOf(entries);
  const runningLanding = landings.data?.runningLanding ?? null;
  const isMergeQueueShown = queueCount(runningLanding, waiting) > 0 || merged.length > 0;
  const [isTestQueueOpen, setTestQueueOpen] = useState(false);
  const [isMergeQueueOpen, setMergeQueueOpen] = useState(false);
  if (isMergeQueueOpen && !isMergeQueueShown) setMergeQueueOpen(false);
  const archiveMerged = () =>
    archiveMany.mutate(
      mergeArchiveBatchesOf(merged),
      {
        onSuccess: (result) => {
          const toast = mergeArchiveToastOf(result);
          showToast(toast.title, toast.isFailed ? "danger" : "done", toast.hint);
        },
      },
    );
  // `workbench` FR-06: a folder that cannot be opened says why in a toast.
  const openWorktree = (e: LandingEntry) => openFolder.mutate(e.worktree, { onError: (error) => showToast(t("workbench.detail.openFailed", { reason: errorText(codeOf(error)) }), "danger") });
  // `workbench` FR-07: removed, the detail closes; a failed removal keeps the question with its error.
  const removeEntry = (e: LandingEntry) =>
    remove.mutate(e.worktree, {
      onSuccess: () => {
        setRemoving(null);
        back();
        showToast(t("workbench.remove.toast"), "done");
      },
    });
  // `workbench` FR-54: deleted, its detail closes when open; a failed deletion keeps the question with its error.
  const askDelete = (card: Card) => {
    deleteTicket.reset();
    setDeleting(card);
  };
  const removeTicket = (card: Card) => {
    const ticket = card.ticket;
    if (ticket === null) return;
    deleteTicket.mutate(ticket.id, {
      onSuccess: () => {
        setDeleting(null);
        if (selectedKey === card.key) back();
        showToast(t("workbench.ticket.delete.toast", { id: ticket.id }), "done");
      },
    });
  };
  // `workbench` FR-30: a free recette started says so; a refusal is worded by its code.
  const startFreeQa = () =>
    launchQa.mutate(
      { projectId, body: { mode: "free" } },
      {
        onSuccess: () => showToast(t("workbench.qa.launched"), "done"),
        onError: (error) => showToast(t("workbench.qa.launchFailed", { reason: errorText(codeOf(error)) }), "danger"),
      },
    );
  // `workbench` FR-32: a « KO » check handed to the project's dev agent says so; a refusal is worded by its code.
  const handCheck = (runId: string, index: number, launch?: DevLaunch) =>
    handQa.mutate(
      { runId, index, launch },
      {
        onSuccess: () => showToast(t("workbench.qa.handToast"), "done"),
        onError: (error) => showToast(t("workbench.qa.handFailed", { reason: errorText(codeOf(error)) }), "danger"),
      },
    );
  // `workbench` FR-37: the session started closes the window; a failed start keeps it open.
  // `sessions-live` FR-108: a session started under the agent chosen; the launcher's text clears once it starts.
  const startSession = ({ project: target, folder, command, title, isAutoMode, isRaw, isOrchestrator, parentSessionId, name, model, attachments, isTested }: LaunchRequest) =>
    launch.mutate(
      {
        projectId: target.id,
        body: {
          folder,
          command,
          title,
          isAutoMode,
          ...(isRaw === true ? { isRaw } : {}),
          isOrchestrator: isOrchestrator === true,
          ...(parentSessionId === undefined ? {} : { parentSessionId }),
          ...(name === undefined ? {} : { name }),
          ...(model === undefined ? {} : { model }),
          ...(attachments === undefined ? {} : { attachments }),
          ...(isTested === undefined ? {} : { isTested }),
        },
      },
      {
        onSuccess: () => {
          launching?.onStarted?.();
          setLaunching(null);
          showToast(t("sessions.toast.launched", { project: target.name }), "done");
        },
      },
    );

  // FR-44, FR-48: a status moved or a ticket edited; a refusal worded by its code.
  const patchTicket = (id: number, patch: Parameters<typeof updateTicket.mutate>[0]["patch"], onDone?: () => void) =>
    updateTicket.mutate(
      { ticketId: id, patch },
      {
        onSuccess: () => onDone?.(),
        onError: (error) => showToast(t("workbench.ticket.saveFailed", { reason: errorText(codeOf(error)) }), "danger"),
      },
    );
  // FR-55, `ticket` BR-14: a ticket's files, stored with any type, its whole list set; a refusal worded by its code.
  const uploadTicketFile = (file: File) => uploadAttachment(file, true);
  const setTicketFiles = (id: number, ids: string[]) =>
    updateTicket.mutateAsync({ ticketId: id, patch: { attachments: ids } }).then(
      () => true,
      (error: Error) => {
        showToast(t("workbench.ticket.filesFailed", { reason: errorText(codeOf(error)) }), "danger");
        return false;
      },
    );
  // FR-44, FR-48, `ticket` BR-29: at once between « À trier », « À lancer » and « Archivé » for a ticket no session is
  // attached to, else its question first; the card stays in its column until the api answers.
  const moveTo = (card: Card, status: TicketStatus) => {
    const plan = movePlanOf(card, status);
    if (card.ticket === null || plan === null) return;
    if (plan.kind === "ask") {
      setMoveError(null);
      setMoveQuestion({ ticketId: card.ticket.id, target: status, plan });
      return;
    }
    moveTicket.mutate({ ticketId: card.ticket.id, move: { status } }, { onError: (error) => showToast(t("workbench.move.failed", { reason: moveErrorText(codeOf(error)) }), "danger") });
  };
  const chooseMove = (option: MoveOption, text?: string) => {
    if (moveQuestion === null) return;
    const { ticketId, target } = moveQuestion;
    const action = actionOf(option);
    if (action === null) {
      const sessionId = tickets.data?.tickets.find((x) => x.id === ticketId)?.sessionId;
      setMoveQuestion(null);
      if (sessionId != null) openSession(sessionId);
      return;
    }
    moveTicket.mutate(
      { ticketId, move: { status: target, action, ...(text === undefined ? {} : { text }) } },
      {
        onSuccess: () => {
          setMoveQuestion(null);
          // `session` BR-92: a correction sent to its session, the ticket back in « Construction ».
          showToast(action === "correct" ? t("workbench.move.correction.toast", { id: ticketId }) : t("workbench.move.toast", { id: ticketId, column: columnLabel(target) }), "done");
        },
        onError: (error) => setMoveError(moveErrorText(codeOf(error))),
      },
    );
  };
  // FR-74, `ticket` BR-30: each fix one click, through the move or the attach; done, its line goes with its toast.
  const fixGap = (gap: TicketGap, fix: GapFix) => {
    const key = gapKey(gap);
    const settle = {
      onSuccess: () => {
        setGapErrors((errors) => Object.fromEntries(Object.entries(errors).filter(([k]) => k !== key)));
        showToast(t(`workbench.gaps.toast.${fix}`, { id: gap.ticketId }), "done");
      },
      onError: (error: Error) => setGapErrors((errors) => ({ ...errors, [key]: moveErrorText(codeOf(error)) })),
      onSettled: () => setFixingGap(null),
    };
    setFixingGap(key);
    if (fix === "attach" || fix === "refuse") attachTicket.mutate({ ticketId: gap.ticketId, attach: { sessionId: gap.sessionId ?? "", isAccepted: fix === "attach" } }, settle);
    else if (fix === "reopen") moveTicket.mutate({ ticketId: gap.ticketId, move: { status: "accepted" } }, settle);
    else if (fix === "deliver") moveTicket.mutate({ ticketId: gap.ticketId, move: { status: "done", action: "deliver" } }, settle);
    else moveTicket.mutate({ ticketId: gap.ticketId, move: { status: "building", action: fix } }, settle);
  };
  // `ticket` BR-15: a ticket held behind its dev agent's question or pause opens that agent in Sessions live.
  const openAgent = devAgentId ? () => void navigate(`/?session=${encodeURIComponent(devAgentId)}`) : undefined;
  // FR-48: each action of a ticket's detail; an idea's « Lancer un dev » goes as a dev's (`ticket` BR-06).
  // FR-68: an orchestrator opened in Sessions live.
  const openSession = (id: string) => void navigate(`/?session=${encodeURIComponent(id)}`);
  const act = (card: Card, action: TicketAction, choices?: DevLaunch, mode?: "orchestrator", isTested?: boolean) => {
    const ticket = card.ticket;
    if (ticket === null) return;
    if (action === "openAgent") openAgent?.();
    else if (action === "openOrchestrator") {
      if (ticket.sessionId !== null) openSession(ticket.sessionId);
    } else if (action === "relaunchOrchestrator") sendTicket(ticket.id, undefined, "orchestrator");
    else if (action === "accept") moveTo(card, "accepted");
    else if (action === "acceptDev") patchTicket(ticket.id, { type: "dev", status: "accepted" }, () => showToast(t("workbench.ticket.acceptedDev", { id: ticket.id }), "done"));
    else if (action === "launchDev" || action === "launchFix") sendTicket(ticket.id, choices, mode, isTested);
    else if (action === "research") deepen(ticket.id);
    else if (action === "archive") moveTo(card, "archived");
    else moveTo(card, "new");
  };
  // FR-37, FR-46, FR-49: created in its column, its detail opened; `onDone` clears the entry once created.
  const create = (input: NewTicket, then: CreateThen, onDone?: () => void) =>
    createAndThen(input, then, (id) => {
      setNewTicket(null);
      onDone?.();
      select(String(id));
    });

  const board = () => {
    if (tickets.isPending) return <LoadingState>{t("workbench.page.loading")}</LoadingState>;
    if (!tickets.data) return <ErrorMessage>{t("workbench.page.error", { message: errorText(codeOf(tickets.error)) })}</ErrorMessage>;
    const isMergeAuto = settings.data?.effective.SELO_MERGE === "auto";
    const numberOf = (e: LandingEntry) => cards.find((c) => c.entry?.worktree === e.worktree)?.number ?? null;
    const reviewOf = (e: LandingEntry) => reviewSessionOf(e, knownSessions);
    const taken = testQueue?.underTest ?? null;
    const takenName = entries.find((e) => e.branch === taken?.branch)?.worktree ?? taken?.branch ?? "";
    return (
      <>
        {tickets.isError && <ErrorMessage>{t("workbench.page.stale", { message: errorText(codeOf(tickets.error)) })}</ErrorMessage>}
        {landings.isError && <ErrorMessage>{t("workbench.page.stale", { message: errorText(codeOf(landings.error)) })}</ErrorMessage>}
        {landed.isError && <ErrorMessage>{t("workbench.landed.failed")}</ErrorMessage>}
        {landings.data && landings.data.skippedFiles.length > 0 && (
          <p className={styles.skipped}>{tn("workbench.landings.skipped", landings.data.skippedFiles.length, { files: landings.data.skippedFiles.join(", ") })}</p>
        )}
        {tickets.data.skippedCount > 0 && <p className={styles.skipped}>{tn("workbench.ticket.skipped", tickets.data.skippedCount)}</p>}
        <GapsBlock
          gaps={tickets.data.gaps}
          titleOf={(id) => tickets.data?.tickets.find((x) => x.id === id)?.title ?? ""}
          sessions={knownSessions}
          pendingKey={fixingGap}
          errors={gapErrors}
          onFix={fixGap}
          onOpenTicket={(id) => select(String(id))}
          onOpenSession={openSession}
        />
        {landings.data && (
          <QueueBar>
            {testQueue !== null && (
              <TestQueue
                fold={{ isOpen: isTestQueueOpen, onToggle: () => setTestQueueOpen((open) => !open) }}
                queue={testQueue}
                entries={entries}
                baseBranch={project?.baseBranch ?? t("workbench.testChoice.aBase")}
                now={now}
                busy={testActions.busy}
                donePending={testActions.donePending}
                leavingNext={waiting.filter((e) => goesAlone(e, isMergeAuto)).map((e) => e.worktree)}
                numberOf={numberOf}
                recapOf={(e) => knownSessions?.find((s) => s.id === e.sessionId)?.recap ?? null}
                reviewSessionOf={reviewOf}
                onTest={testActions.test}
                onMergeUntested={testActions.mergeUntested}
                onAction={(e, action) => testActions.onTaken(e, action, taken?.passes ?? 0)}
                onProblem={testActions.report}
                onUpload={uploadAttachment}
                onMigrationsDone={testActions.migrationsDone}
                handOverOf={(w) => instanceHandOver.stateOf(w.sessionId, { since: w.wait?.since ?? "" })}
              />
            )}
            {isMergeQueueShown && (
              <LandingQueue
                fold={{ isOpen: isMergeQueueOpen, onToggle: () => setMergeQueueOpen((open) => !open) }}
                running={runningLanding}
                waiting={waiting}
                isLandingRunning={isLandingBusy}
                isTrainPending={launchTrain.isPending || launchLanding.isPending}
                onTrain={startTrain}
                archive={{ count: merged.length, isPending: archiveMany.isPending, onArchive: archiveMerged }}
                reviewSessionOf={reviewOf}
                actionsOf={(e) => <LaunchButton launch={launchAvailability(e, isLandingBusy, testedBranch !== null)} testedBranch={testedBranch} isPending={launchLanding.isPending} onLaunch={() => startLanding(e.worktree)} />}
                untested={
                  testQueue && {
                    tested: testedBranch === null ? null : { branch: testedBranch, name: takenName },
                    isMergeAuto,
                    numberOf,
                    movingWorktree: testActions.busy?.action === "to-queue" ? testActions.busy.worktree : null,
                    isBusy: testActions.busy !== null,
                    onToTest: testActions.toQueue,
                  }
                }
              />
            )}
          </QueueBar>
        )}
        {cards.length === 0 && <EmptyState>{t("workbench.ticket.empty")}</EmptyState>}
        <TicketBoard
          cards={cards}
          shown={shownCards}
          filter={filter}
          onFilter={setFilter}
          search={search}
          onSearch={setSearch}
          selected={selectedKey}
          now={now}
          launchingKey={launchTicket.isPending ? String(launchTicket.variables.ticketId) : null}
          launchBlock={ticketLaunchBlock}
          launchDefaults={launchDefaults}
          checkoutBranch={checkoutBranch}
          isTestQueueOn={isTestQueueOn}
          onOpenAgent={openAgent}
          sessions={knownSessions}
          orchestratorBlock={block}
          projectName={project?.name ?? ""}
          onOpenSession={openSession}
          hasMoreDone={landed.hasNextPage}
          isMorePending={landed.isFetchingNextPage}
          onMoreDone={() => void landed.fetchNextPage()}
          archivedCount={archivedTickets.data ? null : (tickets.data.archivedCount ?? 0)}
          onArchiveOpen={() => setArchiveWanted(true)}
          onArchiveDelivered={() => {
            archiveDelivered.reset();
            setArchivingDelivered(true);
          }}
          onSelect={select}
          onNew={(status) => {
            createTicket.reset();
            setNewTicket({ status, text: "", draft: null });
          }}
          onNewEntry={() => {
            entryRef.current?.scrollIntoView({ block: "center" });
            entryRef.current?.focus();
          }}
          onMove={moveTo}
          onLaunch={(card, launch, mode, isTested) => card.ticket !== null && sendTicket(card.ticket.id, launch, mode, isTested)}
          onDelete={askDelete}
          onCopyId={(id) => void copyText(`#${String(id)}`).then((ok) => (ok ? showToast(t("workbench.ticket.idCopied", { id }), "done") : showToast(t("workbench.ticket.copyBlocked"), "danger")))}
        />
      </>
    );
  };

  // FR-03, FR-27: the PR's own detail under a card that has one.
  const prOf = (card: Card) => {
    if (card.entry !== null) {
      const e = card.entry;
      return (
        <EntryDetail
          entry={e}
          launch={launchAvailability(e, isLandingBusy, testedBranch !== null)}
          testedBranch={testedBranch}
          isLaunchPending={launchLanding.isPending}
          onLaunch={() => startLanding(e.worktree)}
          onOpenFolder={() => openWorktree(e)}
          onRemove={() => {
            remove.reset();
            setRemoving(e);
          }}
          onExplore={explore}
          files={{ data: entryFiles.data, isPending: entryFiles.isPending, error: entryFiles.isError ? errorText(codeOf(entryFiles.error)) : null }}
          recap={recapOf({ kind: "open", entry: e, devId: e.sessionId }, entryFiles.data)}
        />
      );
    }
    if (card.landed !== null)
      return (
        <LandedDetail
          detail={landedPr.data}
          isPending={landedPr.isPending}
          error={landedPr.isError ? errorText(codeOf(landedPr.error)) : null}
          recap={landedPr.data?.pr ? recapOf({ kind: "landed", sha: landedPr.data.pr.sha, entries: landedPr.data.pr.entries, devId: landedPr.data.pr.sessionId }, landedPr.data.files) : null}
          onExplore={explore}
        />
      );
    return null;
  };

  const pane = () => {
    if (selectedCard === null) return tickets.data && !(isTicketUnread && archivedTickets.isPending) ? <Gone text={t("workbench.ticket.gone")} backLabel={t("workbench.ticket.backToBoard")} onBack={back} /> : <LoadingState>{t("workbench.page.loading")}</LoadingState>;
    const card = selectedCard.title === "" && landedPr.data?.pr ? { ...selectedCard, title: landedPr.data.pr.subject } : selectedCard;
    const isPending = updateTicket.isPending || launchTicket.isPending || researchTicket.isPending;
    return (
      <TicketDetail
        key={card.key}
        card={card}
        now={now}
        launchBlock={ticketLaunchBlock}
        launchDefaults={launchDefaults}
        checkoutBranch={checkoutBranch}
        isTestQueueOn={isTestQueueOn}
        orchestratorBlock={block}
        projectName={project?.name ?? ""}
        isPending={isPending}
        pr={prOf(card)}
        sessions={knownSessions}
        onClose={back}
        savingTest={saveTestChoice.isPending && saveTestChoice.variables.ticketId === card.ticket?.id ? saveTestChoice.variables.isTested : undefined}
        onTestChoice={(isTested) =>
          card.ticket !== null &&
          saveTestChoice.mutate({ ticketId: card.ticket.id, isTested }, { onError: (error) => showToast(t("workbench.testChoice.failed", { reason: errorText(codeOf(error)) }), "danger") })
        }
        onAction={(action, choices, mode, isTested) => act(card, action, choices, mode, isTested)}
        onStatus={(status) => moveTo(card, status)}
        onSave={(draft, onDone) => card.ticket !== null && draft.type !== null && patchTicket(card.ticket.id, { title: draft.title.trim(), type: draft.type, fields: draft.fields, dueDate: draft.dueDate || null }, onDone)}
        onSize={(size) => card.ticket !== null && patchTicket(card.ticket.id, { size })}
        onDelete={() => askDelete(card)}
        onUpload={uploadTicketFile}
        onSetFiles={(ids) => (card.ticket === null ? Promise.resolve(false) : setTicketFiles(card.ticket.id, ids))}
      />
    );
  };

  const qa = () => (
    <>
      <div className={styles.toolbar}>
        <Button size="sm" variant="primary" disabled={block !== null || launchQa.isPending} title={block ?? undefined} onClick={startFreeQa}>
          {t("workbench.qa.free")}
        </Button>
      </div>
      {qaRuns.isPending ? (
        <LoadingState>{t("workbench.page.loading")}</LoadingState>
      ) : !qaRuns.data ? (
        <ErrorMessage>{t("workbench.page.error", { message: errorText(codeOf(qaRuns.error)) })}</ErrorMessage>
      ) : (
        <>
          {qaRuns.isError && <ErrorMessage>{t("workbench.page.stale", { message: errorText(codeOf(qaRuns.error)) })}</ErrorMessage>}
          {runList.length === 0 ? <EmptyState>{t("workbench.qa.empty")}</EmptyState> : <QaList runs={runList} selected={qaParam} now={now} onSelect={(id) => setParam({ qa: id })} />}
        </>
      )}
    </>
  );
  const qaDetail = () => {
    if (qaParam !== null) {
      if (qaRun.data)
        return (
          <QaDetail
            run={qaRun.data}
            devAgentId={devAgentId}
            project={project?.name ?? ""}
            pendingIndex={handQa.isPending ? (handQa.variables?.index ?? null) : null}
            launchDefaults={launchDefaults}
            onHandOff={(index, choices) => handCheck(qaRun.data.id, index, choices)}
            onCreateBug={(check, index) => {
              createTicket.reset();
              setNewTicket({ status: "new", text: "", draft: bugDraftOf(check), extra: { source: checkSourceOf(qaRun.data.id, index), reportedSessionId: qaRun.data.sessionId } });
            }}
            onGenerate={
              tickets.data === undefined
                ? undefined
                : () => {
                    createTickets.reset();
                    setGenerating(true);
                  }
            }
            onBack={back}
          />
        );
      if (qaRun.isPending) return <LoadingState>{t("workbench.page.loading")}</LoadingState>;
      if (codeOf(qaRun.error) === "not_found") return <Gone text={t("workbench.qa.gone")} backLabel={t("workbench.qa.back")} onBack={back} />;
      return <ErrorMessage>{t("workbench.page.error", { message: errorText(codeOf(qaRun.error)) })}</ErrorMessage>;
    }
    return runList.length > 0 && <EmptyState>{t("workbench.qa.choose")}</EmptyState>;
  };

  return (
    <Modal
      title={t("workbench.page.title", { project: project?.name ?? "…" })}
      subtitle={[choice === null ? null : t("settings.choice.shown", { choice: t(`settings.choice.${choice}`) }), autoCleanupText(project?.autoCleanup ?? null)].filter((s) => s !== null).join(" · ") || undefined}
      aside={
        <>
          <Button
            size="sm"
            aria-disabled={!pushButton.isEnabled || undefined}
            title={pushButton.title}
            onClick={() => {
              if (pushButton.isEnabled && pushState.data) setPushing(pushState.data.branch);
            }}
          >
            {pushButton.label}
          </Button>
          <Button size="sm" onClick={() => setCleanupOpen(true)}>
            {t("workbench.cleanup.open")}
          </Button>
        </>
      }
      isTitleWrapped
      size="wide"
      inline={isInline}
      closeLabel={t("workbench.page.close")}
      onClose={onClose}
    >
      <div
        ref={pageRef}
        className={styles.page}
        style={{ "--pane-w": `${paneWidth ?? DEFAULT_PANE_WIDTH}px` } as CSSProperties}
        data-selected={isSelected ? "" : undefined} data-folded={isJournalFolded && !isPaneOpen ? "" : undefined} data-pane={isPaneOpen ? "" : undefined}>
        <div className={styles.segments}>
          <div className={styles.multi}>
            <ProjectLauncher
              fieldRef={entryRef}
              sessions={(["researcher", "qaTester"] as const).map((kind) => ({ kind, label: agentName(project?.name ?? "", kind) }))}
              choice={ticketChoice}
              onChoice={(next) => {
                writeStored(TICKET_CHOICE_KEY, next);
                setTicketChoice(next);
              }}
              ticketModel={cliLaunch.data?.seloOps.ticketModel ?? "haiku"}
              models={launchModels ? { claudeCodeModel: launchModels.claudeCodeModel, presetOf: modelOfAgent } : null}
              launchDefaults={launchDefaults}
              checkoutBranch={checkoutBranch}
              isTestQueueOn={isTestQueueOn}
              launchBlock={ticketLaunchBlock}
              devAgent={devAgentName}
              project={project?.name ?? ""}
              block={block}
              isPending={launchQa.isPending}
              isCreating={createTicket.isPending}
              error={newTicket === null && createTicket.isError ? errorText(codeOf(createTicket.error)) : null}
              onSuggest={suggest}
              onCreate={(input, then, onDone) => {
                createTicket.reset();
                create(input, then, onDone);
              }}
              onUpload={uploadTicketFile}
              onFullForm={(text, draft, onDone) => {
                createTicket.reset();
                setNewTicket({ status: "new", text, draft, onCreated: onDone });
              }}
              onFreeSession={(text, onDone) => {
                launch.reset();
                setLaunching({ preset: freePresetOf(text), onStarted: onDone });
              }}
              onAsk={(text, onDone) => setLaunching({ preset: researchPresetOf(text), onStarted: onDone })}
              onRecette={sendRecette}
            />
          </div>
          <div className={styles.tabs}>
            <Segmented
              label={t("workbench.page.tabs")}
              options={[
                { value: "board" as const, label: t("workbench.tab.board", { count: cards.filter((c) => c.status !== "done" && c.status !== "archived").length }) },
                { value: "qa" as const, label: t("workbench.tab.qa", { count: runList.length }), icon: <FlaskIcon /> },
              ]}
              value={tab}
              onChange={(next) => setParam({ tab: next, ticket: null, entry: null, pr: null, qa: null })}
            />
          </div>
          {tab === "board" ? (
            <main className={styles.boardContent}>{board()}</main>
          ) : (
            <main className={styles.content}>
              <div className={styles.list}>{qa()}</div>
              <div className={styles.detail}>{qaDetail()}</div>
            </main>
          )}
        </div>
        {isPaneOpen ? (
          // FR-48: a ticket's detail in the journal's place, FR-57: its width set by the grip before it.
          <>
            <Grip
              label={t("workbench.ticket.resize")}
              width={paneWidth ?? DEFAULT_PANE_WIDTH}
              min={MIN_PANEL_WIDTH}
              max={clampPanelWidth(Number.POSITIVE_INFINITY, window.innerWidth - GRIP_COLUMN)}
              step={PANEL_WIDTH_STEP}
              side="after"
              onResize={(width) => pageRef.current?.style.setProperty("--pane-w", `${clampedPane(width)}px`)}
              onResizeEnd={(width) => updatePaneWidth(clampedPane(width))}
              onReset={() => updatePaneWidth(null)}
            />
            <aside className={styles.pane} aria-label={t("workbench.ticket.detail")}>
              {pane()}
            </aside>
          </>
        ) : (
          // `workbench` FR-12: as the Projects page's journal, on the right, folded or not; « Blueprint » opens it there, the Dashboard Projet closed.
          <aside className={styles.journal} aria-label={t("workbench.journal.title")}>
            <div className={styles.journalHead}>
              <IconButton
                label={t(isJournalFolded ? "workbench.journal.unfold" : "workbench.journal.fold")}
                aria-expanded={!isJournalFolded}
                aria-controls={isJournalFolded ? undefined : journalId}
                onClick={toggleJournal}
              >
                {isJournalFolded ? <BackIcon /> : <ChevronRightIcon />}
              </IconButton>
              <h3 className={styles.journalTitle}>
                <span className={styles.journalIcon}>
                  <HistoryIcon />
                </span>
                <span className={styles.journalName}>{t("workbench.journal.title")}</span>
              </h3>
            </div>
            {!isJournalFolded && (
              <div id={journalId} className={styles.journalBody}>
                <ChangelogTimeline
                  changelog={{ isPending: changelog.isPending, error: changelog.isError ? changelog.error.message : null, text: changelog.data ?? null, links: changelogLinks.data ?? [] }}
                  today={localDay(now)}
                  blueprintFiles={new Set(project?.blueprints.map((b) => b.file))}
                  openPath={null}
                  onOpenFile={(file) => void navigate(`/projects?${new URLSearchParams({ project: projectId, file }).toString()}`)}
                  onOpenCommit={openPr}
                />
              </div>
            )}
          </aside>
        )}
      </div>
      {newTicket && (
        <NewTicketDialog
          initial={{ text: newTicket.text, draft: newTicket.draft }}
          status={newTicket.status}
          model={cliLaunch.data?.seloOps.ticketModel ?? "haiku"}
          isPending={createTicket.isPending}
          error={createTicket.isError ? errorText(codeOf(createTicket.error)) : null}
          launchBlock={ticketLaunchBlock}
          orchestratorBlock={block}
          project={project?.name ?? ""}
          launchDefaults={launchDefaults}
          checkoutBranch={checkoutBranch}
          isTestQueueOn={isTestQueueOn}
          agent={devAgentName}
          onSuggest={suggest}
          onCreate={(input, then) => create({ ...input, ...newTicket.extra }, then, newTicket.onCreated)}
          onUpload={uploadTicketFile}
          freeSession={{
            block,
            onOpen: (text) => {
              setNewTicket(null);
              launch.reset();
              setLaunching({ preset: freePresetOf(text) });
            },
          }}
          onClose={() => setNewTicket(null)}
        />
      )}
      {launching && (
        <NewSessionDialog
          projects={projects.data?.projects ?? null}
          error={projects.isError ? t("workbench.error.unknown") : null}
          folder={project?.root ?? null}
          preset={launching.preset}
          models={launchModels}
          agents={agentPicker}
          prefs={parsePrefs(readStored(PREFS_KEY))}
          onPrefs={(changed) => {
            writeStored(PREFS_KEY, { ...parsePrefs(readStored(PREFS_KEY)), ...changed });
          }}
          onCopy={copyText}
          launch={{ isPending: launch.isPending, error: launch.error === null ? null : { code: launch.error instanceof LaunchFailure ? launch.error.code : null, message: launch.error.message } }}
          projectQuestions={shownQuestions.projectQuestions}
          onProjectShown={shownQuestions.onProjectShown}
          onRecapOpen={() => launch.reset()}
          onLaunch={startSession}
          onUpload={uploadAttachment}
          onClose={() => {
            if (!launch.isPending) setLaunching(null);
          }}
        />
      )}
      {explorer !== null && prChanges && (
        <FilesWindow
          key={prChanges.key}
          request={prChanges.subject}
          branch={prChanges.branch}
          projectName={project?.name ?? ""}
          paths={prChanges.files.map((f) => f.file)}
          summary={explorerSummary(prChanges.files)}
          isSummaryFailed={false}
          shown={explorer.file}
          isFromExplorer={explorer.isFromExplorer}
          diff={explorer.file === null ? null : { file: explorer.file, diff: explorerDiff(prChanges.files, explorer.file, prChanges), isLoading: false, error: null }}
          onShow={(file) => setExplorer({ ...explorer, file })}
          onClose={() => setExplorer(null)}
        />
      )}
      <ConfirmDialog
        isOpen={removing !== null}
        title={t("workbench.remove.title")}
        message={t("workbench.remove.message", { subject: removing?.subject ?? "", worktree: removing?.worktree ?? "" })}
        confirmLabel={t("workbench.remove.button")}
        cancelLabel={t("workbench.remove.cancel")}
        isPending={remove.isPending}
        error={remove.isError ? errorText(codeOf(remove.error)) : null}
        onConfirm={() => {
          if (removing) removeEntry(removing);
        }}
        onCancel={() => setRemoving(null)}
      />
      <ConfirmDialog
        isOpen={isArchivingDelivered}
        title={tn("workbench.ticket.archiveDelivered.title", deliveredCount(cards))}
        message={t("workbench.ticket.archiveDelivered.message")}
        confirmLabel={t("workbench.ticket.archiveDelivered.confirm")}
        confirmVariant="primary"
        cancelLabel={t("workbench.ticket.cancel")}
        isPending={archiveDelivered.isPending}
        error={archiveDelivered.isError ? errorText(codeOf(archiveDelivered.error)) : null}
        onConfirm={() =>
          archiveDelivered.mutate(undefined, {
            onSuccess: ({ archivedCount }) => {
              setArchivingDelivered(false);
              showToast(tn("workbench.ticket.archiveDelivered.toast", archivedCount), "done");
            },
          })
        }
        onCancel={() => setArchivingDelivered(false)}
      />
      {instanceHandOver.dialog}
      <TestDialogs ask={testActions.ask} refusal={testActions.refusal} onClose={testActions.closeDialogs} />
      <MoveDialog question={moveQuestion} isPending={moveTicket.isPending} error={moveError} onChoose={chooseMove} onCancel={() => setMoveQuestion(null)} />
      <ConfirmDialog
        isOpen={deleting !== null}
        title={t("workbench.ticket.delete.title", { id: deleting?.number ?? 0 })}
        message={t("workbench.ticket.delete.message", { title: deleting?.title ?? "" })}
        confirmLabel={t("workbench.ticket.delete.button")}
        cancelLabel={t("workbench.ticket.cancel")}
        isPending={deleteTicket.isPending}
        error={deleteTicket.isError ? errorText(codeOf(deleteTicket.error)) : null}
        onConfirm={() => {
          if (deleting) removeTicket(deleting);
        }}
        onCancel={() => setDeleting(null)}
      />
      {isGenerating && reportedRun !== null && (
        <QaTicketsDialog
          initial={generationOf(reportedRun, tickets.data?.tickets ?? [])}
          isPending={createTickets.isPending}
          error={createTickets.isError ? errorText(codeOf(createTickets.error)) : null}
          onCreate={(lines) => {
            createTickets.mutate(
              { tickets: batchOf(lines, reportedRun.sessionId) },
              {
                onSuccess: (result) => {
                  setGenerating(false);
                  showToast(tn("workbench.qa.gen.done", result.tickets.length), "done");
                },
              },
            );
          }}
          onClose={() => setGenerating(false)}
        />
      )}
      {isCleanupOpen && (
        <CleanupDialog
          worktrees={cleanupList.data?.worktrees}
          isTestQueueOn={isTestQueueOn}
          readError={cleanupList.isError ? errorText(codeOf(cleanupList.error)) : null}
          isRemoving={cleanup.isPending}
          removeError={cleanup.isError ? errorText(codeOf(cleanup.error)) : null}
          onRemove={(names) =>
            cleanup.mutate(names, {
              onSuccess: (result) => {
                const { title, hint } = cleanupToastOf(result, isTestQueueOn);
                showToast(title, result.removed.length > 0 ? "done" : "danger", hint);
                cleanup.reset();
                setCleanupOpen(false);
              },
            })
          }
          onClose={() => {
            cleanup.reset();
            setCleanupOpen(false);
          }}
        />
      )}
      {pushing !== null && (
        <PushWindow
          projectId={projectId}
          branch={pushing}
          onDone={(title) => {
            setPushing(null);
            showToast(title, "done");
          }}
          onClose={() => setPushing(null)}
        />
      )}
      {toast && (
        <Toast key={toast.id} title={toast.title} tone={toast.tone} duration={toast.hint ? 6_000 : 3_500} closeLabel={t("app.toast.close")} onClose={() => setToast(null)}>
          {toast.hint && <span className={styles.hint}>{toast.hint}</span>}
        </Toast>
      )}
    </Modal>
  );
}
