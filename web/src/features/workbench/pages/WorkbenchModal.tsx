import { useId, useState, type ComponentProps } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { copyText } from "../../../shared/lib/clipboard.ts";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { readStored, writeStored } from "../../../shared/lib/storage.ts";
import { useNow } from "../../../shared/lib/useNow.ts";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog.tsx";
import { EmptyState } from "../../../shared/ui/EmptyState.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { Button } from "../../../shared/ui/Button.tsx";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { BackIcon, ChevronRightIcon, HistoryIcon } from "../../../shared/ui/icons.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { Modal } from "../../../shared/ui/Modal.tsx";
import { Segmented } from "../../../shared/ui/Segmented.tsx";
import { Toast, type ToastTone } from "../../../shared/ui/Toast.tsx";
import { useBugsQuery } from "../../bugs/data/useBugsQuery.ts";
import { useChangelogLinksQuery } from "../../projects/data/useChangelogLinksQuery.ts";
import { useProjectChangelogQuery } from "../../projects/data/useProjectChangelogQuery.ts";
import { useProjectsQuery } from "../../projects/data/useProjectsQuery.ts";
import { ChangelogTimeline } from "../../projects/ui/ChangelogTimeline.tsx";
import { localDay } from "../../projects/ui/changelog.ts";
import { useSessionsQuery } from "../../sessions/data/useSessionsQuery.ts";
import { LaunchFailure, useLaunchSessionMutation } from "../../sessions/data/useLaunchSessionMutation.ts";
import { FilesWindow } from "../../sessions/ui/FilesWindow.tsx";
import { buildFileTree, orderedFiles } from "../../sessions/ui/fileTree.ts";
import { NewSessionDialog } from "../../sessions/ui/NewSessionDialog.tsx";
import { uploadAttachment } from "../../sessions/data/uploadAttachment.ts";
import { modelSentOf, parsePrefs, PREFS_KEY, recetteOf, type LaunchRequest, type NewSessionForm } from "../../sessions/ui/newSession.ts";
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
  useLandMutation,
  useLaunchLandingMutation,
  useLaunchTrainMutation,
  useRelaunchDevAgentMutation,
  useLaunchQaMutation,
  useNoteBugMutation,
  useOpenWorktreeMutation,
  useQaRunQuery,
  useQaRunsQuery,
  useRemoveLandingMutation,
  useStartResearchMutation,
  WorkbenchFailure,
} from "../data/useWorkbench.ts";
import { useCreateTicketMutation, useLaunchTicketMutation, useResearchTicketMutation, useSuggestTicketMutation, useTicketsQuery, useUpdateTicketMutation } from "../data/useTickets.ts";
import { useAgentMutation } from "../../sessions/data/useAgentMutation.ts";
import type { AgentKind } from "../../sessions/data/sessionView.ts";
import { agentName } from "../../sessions/ui/agentsStrip.ts";
import { bugAnalysisErrorText, isBugMonitorOff } from "../../sessions/ui/bugAnalysis.ts";
import type { AgentPicker } from "../../sessions/ui/NewSessionDialog.tsx";
import { effectiveModel, pickedOrPreset } from "../../settings/ui/launchModels.ts";
import { ProjectLauncher } from "../ui/ProjectLauncher.tsx";
import { agentKeyOf, devPresetOf, isAgentGreyed, launcherKinds, pickedAgentOf, researchPresetOf, voieOf } from "../ui/launcher.ts";
import { QaDetail, QaList } from "../ui/QaParts.tsx";
import { bugDraftOf, freeQaBlock } from "../ui/qaView.ts";
import { explorerDiff, explorerSummary } from "../ui/prFiles.ts";
import { RecapCard } from "../ui/RecapCard.tsx";
import { factsOfWork, recapCardOf, workOfSession, type RecapFacts, type Work } from "../ui/recapCard.ts";
import { cardsOf, filterCards, selectedKeyOf, type Card, type TicketAction, type TicketStatus, type TicketType } from "../ui/board.ts";
import { NewTicketDialog, type NewTicket } from "../ui/NewTicketDialog.tsx";
import { TicketBoard } from "../ui/TicketBoard.tsx";
import { TicketDetail } from "../ui/TicketDetail.tsx";
import type { TicketDraft } from "../ui/TicketForm.tsx";
import { EntryDetail, Gone, LandButtons, LandedDetail, LandingQueue, RelaunchButton } from "../ui/WorkbenchParts.tsx";
import { errorText, landAvailability, launchAvailability, relaunchAvailability, segmentOf, waitingOf, type LandingEntry } from "../ui/workbenchView.ts";
import styles from "./WorkbenchModal.module.css";

interface ToastState {
  id: number;
  title: string;
  hint?: string;
  tone: ToastTone;
}

const codeOf = (error: Error | null) => (error instanceof WorkbenchFailure ? error.code : null);

// `workbench` FR-12: the journal folded or not, kept on this device.
const JOURNAL_KEY = "selo-ops/workbench/journal-folded";

// `workbench` FR-01 to FR-50: a project's Dashboard Projet, in a window over the page it was opened from: the launcher, the
// board of its tickets (FR-42 to FR-50) under the landing queue, its recettes (FR-29 to FR-32); the segment and the card
// picked kept in the address (`?tab=`, `?ticket=`, and `?entry=` or `?pr=` from a PR's links, `?qa=`, beside `?atelier=`),
// its journal on the right, a ticket's detail in its place.
// `isInline`: in Sessions live, in the zone of the session's detail, the list usable beside it.
export function WorkbenchModal({ projectId, isInline = false, onClose }: { projectId: string; isInline?: boolean; onClose: () => void }) {
  const [params, setParams] = useSearchParams();
  // `workbench` FR-36, FR-50: the bug monitor, in Selo Ops' own project only (`bugs` FR-05).
  const bugs = useBugsQuery();
  const hasBugs = bugs.data !== undefined && bugs.data.seloOpsProject?.id === projectId;
  const tab = segmentOf(params.get("tab"));
  const landings = useLandingsQuery(projectId);
  const tickets = useTicketsQuery(projectId);
  const createTicket = useCreateTicketMutation(projectId);
  const updateTicket = useUpdateTicketMutation(projectId);
  const launchTicket = useLaunchTicketMutation(projectId);
  const researchTicket = useResearchTicketMutation(projectId);
  const suggestTicket = useSuggestTicketMutation(projectId);
  // `workbench` FR-29 to FR-32: the recettes, the one picked with its report.
  const qaRuns = useQaRunsQuery(projectId);
  const qaParam = params.get("qa");
  const qaRun = useQaRunQuery(projectId, tab === "qa" ? qaParam : null);
  const launchQa = useLaunchQaMutation();
  const handQa = useHandOffQaCheckMutation(projectId);
  const projects = useProjectsQuery();
  const [isJournalFolded, setJournalFolded] = useState(() => readStored(JOURNAL_KEY) === true);
  const journalId = useId();
  const navigate = useNavigate();
  const sessions = useSessionsQuery();
  const settings = useProjectSettingsQuery(projectId);
  const land = useLandMutation(projectId);
  const launchLanding = useLaunchLandingMutation(projectId);
  const launchTrain = useLaunchTrainMutation(projectId);
  const relaunch = useRelaunchDevAgentMutation(projectId);
  const remove = useRemoveLandingMutation(projectId);
  const openFolder = useOpenWorktreeMutation(projectId);
  const launch = useLaunchSessionMutation();
  // sessions-live FR-61: the recap's « Modèle » preset (`settings` BR-11, BR-12).
  const cliLaunch = useCliLaunchQuery();
  const now = useNow(30_000);
  const [removing, setRemoving] = useState<LandingEntry | null>(null);
  // `workbench` FR-37, FR-38, FR-48: the « Nouvelle session » window on its preset; `onStarted` clears the launcher.
  const [launching, setLaunching] = useState<{ preset: Partial<NewSessionForm>; onStarted?: () => void } | null>(null);
  // FR-46: « Nouveau ticket », in the column it was opened from, the launcher's text or a check's fiche in it.
  const [newTicket, setNewTicket] = useState<{ status: "new" | "accepted"; text: string; draft: TicketDraft | null } | null>(null);
  const [filter, setFilter] = useState<TicketType | "all">("all");
  const [search, setSearch] = useState("");
  const [toast, setToast] = useState<ToastState | null>(null);
  const shownQuestions = useShownProjectQuestions(launching !== null);
  const showToast = (title: string, tone: ToastTone, hint?: string) => setToast((prev) => ({ id: (prev?.id ?? 0) + 1, title, tone, ...(hint === undefined ? {} : { hint }) }));

  const project = projects.data?.projects.find((p) => p.id === projectId) ?? null;
  const mode = settings.data?.effective.mode ?? null;
  const agent = sessions.data?.agents.find((a) => a.targetId === projectId && a.kind === "devAgent");
  const entries = landings.data?.entries ?? [];
  // `workbench` FR-42: « Livré » holds the landed works, read 30 at a time.
  const landed = useLandedPrsQuery(projectId, tab === "board", undefined);
  const landedPrs = landed.data?.pages.flatMap((page) => page.prs) ?? [];
  const cards = cardsOf(tickets.data?.tickets ?? [], entries, landedPrs);
  const shownCards = filterCards(cards, filter, search);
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
  const noteBug = useNoteBugMutation();
  const agentMutation = useAgentMutation();
  const projectAgents = sessions.data?.agents.filter((a) => a.targetId === projectId) ?? [];
  const kinds = launcherKinds(hasBugs);
  const agentKey = agentKeyOf(projectId);
  const [storedAgent, setStoredAgent] = useState<unknown>(() => readStored(agentKey));
  const pickedAgent = pickedAgentOf(storedAgent, kinds);
  // FR-37: « Voie » is the window's card chosen last (`sessions-live` FR-49), set again when either changes it.
  const [voie, setVoie] = useState(() => voieOf(parsePrefs(readStored(PREFS_KEY)).card));
  const launchModels = launchModelsOf(cliLaunch.data);
  const modelOfAgent = (kind: AgentKind) => launchModels && effectiveModel(projectAgents.find((a) => a.kind === kind)?.model ?? "default", launchModels.sessionModel);
  const block = freeQaBlock(fixBlock);
  const monitorOff = isBugMonitorOff(cliLaunch.data) ? t("sessions.bugAnalysis.monitorOff") : null;
  // `project` BR-11, `workbench` FR-03, FR-27: the PR detail's « Récap » card, its developer's recap (when the work is its
  // newest) and landing session from the sessions read; no « Voir la PR » where it sits.
  const recapOf = (work: Work, files: RecapFacts["files"]) => {
    const developer = sessions.data?.sessions.find((s) => s.id === work.devId);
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
  // FR-40, FR-50, `bug-monitor` BR-15: the bug monitor's model unless changed, since a note naming none takes « Modèle des sessions ».
  const sendBugNote: ComponentProps<typeof ProjectLauncher>["onBugNote"] = ({ text, model }, onDone) => {
    const sent = pickedOrPreset(model, modelOfAgent("bugMonitor"));
    noteBug.mutate(
      { text, ...(sent === undefined ? {} : { model: sent }) },
      {
        onSuccess: () => {
          onDone();
          showToast(t("workbench.launcher.bugToast", { label: agentName(project?.name ?? "", "bugMonitor") }), "done");
        },
        onError: (error) => showToast(t("workbench.launcher.bugFailed", { reason: bugAnalysisErrorText(codeOf(error), error.message) }), "danger"),
      },
    );
  };
  // `sessions-live` FR-108, FR-135, FR-136: the window's agents; a research or a recette closes it, a refusal stays in it.
  const agentPicker: AgentPicker = {
    list: sessions.data?.agents ?? [],
    off: block,
    monitorOff,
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
  // `workbench` FR-27, `projects` FR-18: a landed PR's detail, from « Livré » or from the journal's hash.
  const openPr = (sha: string) => select(cards.find((c) => c.landed !== null && (c.landed.sha.startsWith(sha) || sha.startsWith(c.landed.sha)))?.key ?? `pr:${sha}`);
  const toggleJournal = () => {
    writeStored(JOURNAL_KEY, !isJournalFolded);
    setJournalFolded(!isJournalFolded);
  };

  // `workbench` FR-04: the yes sent says so; a refusal is worded by its code.
  const sendLand = (e: LandingEntry) =>
    land.mutate(e.worktree, {
      onSuccess: () => showToast(t("workbench.land.toast"), "done"),
      onError: (error) => showToast(t("workbench.land.failed", { reason: errorText(codeOf(error)) }), "danger"),
    });
  // `workbench` FR-11: the landing session started says so; a refusal is worded by its code.
  const startLanding = (e: LandingEntry) =>
    launchLanding.mutate(e.worktree, {
      onSuccess: () => showToast(t("workbench.launch.toast"), "done"),
      onError: (error) => showToast(t("workbench.launch.failed", { reason: errorText(codeOf(error)) }), "danger"),
    });
  // `workbench` FR-35: the release train started says so; a refusal is worded by its code, as FR-11's.
  const startTrain = (worktrees: string[]) =>
    launchTrain.mutate(worktrees, {
      onSuccess: () => showToast(t("workbench.train.toast", { count: worktrees.length }), "done"),
      onError: (error) => showToast(t("workbench.launch.failed", { reason: errorText(codeOf(error)) }), "danger"),
    });
  // `workbench` FR-34: the land events sent again say how many, and the stopped session resumed; a refusal is worded by its code.
  const relaunchDevAgent = () =>
    relaunch.mutate(undefined, {
      onSuccess: ({ count, isResumed }) =>
        showToast(count === 0 ? t("workbench.relaunch.alreadyQueued") : tn("workbench.relaunch.toast", count), "done", isResumed ? t("workbench.relaunch.resumed") : undefined),
      onError: (error) => showToast(t("workbench.relaunch.failed", { reason: errorText(codeOf(error)) }), "danger"),
    });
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
  const handCheck = (runId: string, index: number) =>
    handQa.mutate(
      { runId, index },
      {
        onSuccess: () => showToast(t("workbench.qa.handToast"), "done"),
        onError: (error) => showToast(t("workbench.qa.handFailed", { reason: errorText(codeOf(error)) }), "danger"),
      },
    );
  // `workbench` FR-37, FR-48: the session started closes the window; a failed start keeps it open.
  // `sessions-live` FR-108: a session started under the agent chosen; the launcher's text clears once it starts.
  const startSession = ({ project: target, folder, command, title, isAutoMode, isOrchestrator, parentSessionId, name, model, attachments }: LaunchRequest) =>
    launch.mutate(
      {
        projectId: target.id,
        body: {
          folder,
          command,
          title,
          isAutoMode,
          isOrchestrator: isOrchestrator === true,
          ...(parentSessionId === undefined ? {} : { parentSessionId }),
          ...(name === undefined ? {} : { name }),
          ...(model === undefined ? {} : { model }),
          ...(attachments === undefined ? {} : { attachments }),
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

  // `ticket` BR-06: handed to the dev agent, said in a toast; a refusal worded by its code.
  const sendTicket = (id: number) =>
    launchTicket.mutate(id, {
      onSuccess: () => showToast(t("workbench.ticket.launchToast", { id }), "done"),
      onError: (error) => showToast(t("workbench.ticket.launchFailed", { reason: errorText(codeOf(error)) }), "danger"),
    });
  // `ticket` BR-10: a research of its own on the idea.
  const deepen = (id: number) =>
    researchTicket.mutate(id, {
      onSuccess: () => showToast(t("sessions.toast.researchLaunched", { label: agentName(project?.name ?? "", "researcher") }), "done"),
      onError: (error) => showToast(t("workbench.ticket.researchFailed", { reason: errorText(codeOf(error)) }), "danger"),
    });
  // FR-44, FR-48: a status moved or a ticket edited; a refusal worded by its code.
  const patchTicket = (id: number, patch: Parameters<typeof updateTicket.mutate>[0]["patch"], onDone?: () => void) =>
    updateTicket.mutate(
      { ticketId: id, patch },
      {
        onSuccess: () => onDone?.(),
        onError: (error) => showToast(t("workbench.ticket.saveFailed", { reason: errorText(codeOf(error)) }), "danger"),
      },
    );
  const moveTo = (card: Card, status: TicketStatus) => {
    if (card.ticket !== null) patchTicket(card.ticket.id, { status });
  };
  // FR-48: each action of a ticket's detail.
  const act = (card: Card, action: TicketAction) => {
    const ticket = card.ticket;
    if (ticket === null) return;
    if (action === "accept") patchTicket(ticket.id, { status: "accepted" });
    else if (action === "acceptDev") patchTicket(ticket.id, { type: "dev", status: "accepted" }, () => showToast(t("workbench.ticket.acceptedDev", { id: ticket.id }), "done"));
    else if (action === "launchDev" || action === "launchFix") sendTicket(ticket.id);
    else if (action === "research") deepen(ticket.id);
    else if (action === "archive") patchTicket(ticket.id, { status: "archived" });
    else if (action === "restore") patchTicket(ticket.id, { status: "new" });
    else {
      launch.reset();
      const body = ticket.fields.text ?? ticket.fields.description;
      setLaunching({ preset: { request: body ? `${ticket.title}\n\n${body}` : ticket.title } });
    }
  };
  // FR-46, FR-49: created in its column, then launched or deepened at once when asked, its detail opened.
  const create = (input: NewTicket, then: { launch: boolean; research: boolean }) =>
    createTicket.mutate(input, {
      onSuccess: (ticket) => {
        setNewTicket(null);
        select(String(ticket.id));
        showToast(t("workbench.ticket.createdToast", { id: ticket.id }), "done");
        if (then.launch) sendTicket(ticket.id);
        if (then.research) deepen(ticket.id);
      },
    });
  // FR-47, `ticket` BR-03: the suggestion, or the refusal's words for the manual entry.
  const suggest = (text: string) =>
    suggestTicket.mutateAsync(text).catch((error: Error) => {
      throw new Error(errorText(codeOf(error)));
    });

  const board = () => {
    if (tickets.isPending) return <LoadingState>{t("workbench.page.loading")}</LoadingState>;
    if (!tickets.data) return <ErrorMessage>{t("workbench.page.error", { message: errorText(codeOf(tickets.error)) })}</ErrorMessage>;
    const waiting = waitingOf(entries);
    return (
      <>
        {tickets.isError && <ErrorMessage>{t("workbench.page.stale", { message: errorText(codeOf(tickets.error)) })}</ErrorMessage>}
        {landings.isError && <ErrorMessage>{t("workbench.page.stale", { message: errorText(codeOf(landings.error)) })}</ErrorMessage>}
        {landed.isError && <ErrorMessage>{t("workbench.landed.failed")}</ErrorMessage>}
        {landings.data && landings.data.skippedFiles.length > 0 && (
          <p className={styles.skipped}>{tn("workbench.landings.skipped", landings.data.skippedFiles.length, { files: landings.data.skippedFiles.join(", ") })}</p>
        )}
        {tickets.data.skippedCount > 0 && <p className={styles.skipped}>{tn("workbench.ticket.skipped", tickets.data.skippedCount)}</p>}
        {landings.data && (
          <LandingQueue
            running={landings.data.runningLanding}
            waiting={waiting}
            isAuto={mode === "auto"}
            isLandingRunning={landings.data.isLandingRunning}
            isTrainPending={launchTrain.isPending}
            onTrain={startTrain}
            relaunch={<RelaunchButton availability={relaunchAvailability(waiting.length, landings.data.isLandingRunning, agent)} count={waiting.length} isPending={relaunch.isPending} onRelaunch={relaunchDevAgent} />}
            actionsOf={(e) => (
              <LandButtons
                entry={e}
                land={landAvailability(e, mode, agent)}
                isLandPending={land.isPending}
                onLand={() => sendLand(e)}
                launch={launchAvailability(e, landings.data?.isLandingRunning)}
                isLaunchPending={launchLanding.isPending}
                onLaunch={() => startLanding(e)}
              />
            )}
          />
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
          launchingKey={launchTicket.isPending ? String(launchTicket.variables) : null}
          hasMoreDone={landed.hasNextPage}
          isMorePending={landed.isFetchingNextPage}
          onMoreDone={() => void landed.fetchNextPage()}
          onSelect={select}
          onNew={(status) => {
            createTicket.reset();
            setNewTicket({ status, text: "", draft: null });
          }}
          onMove={moveTo}
          onLaunch={(card) => card.ticket !== null && sendTicket(card.ticket.id)}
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
          land={landAvailability(e, mode, agent)}
          isLandPending={land.isPending}
          onLand={() => sendLand(e)}
          launch={launchAvailability(e, landings.data?.isLandingRunning)}
          isLaunchPending={launchLanding.isPending}
          onLaunch={() => startLanding(e)}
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
    if (selectedCard === null) return tickets.data ? <Gone text={t("workbench.ticket.gone")} backLabel={t("workbench.ticket.backToBoard")} onBack={back} /> : <LoadingState>{t("workbench.page.loading")}</LoadingState>;
    const card = selectedCard.title === "" && landedPr.data?.pr ? { ...selectedCard, title: landedPr.data.pr.subject } : selectedCard;
    const isPending = updateTicket.isPending || launchTicket.isPending || researchTicket.isPending || noteBug.isPending;
    return (
      <TicketDetail
        key={card.key}
        card={card}
        now={now}
        launchBlock={ticketLaunchBlock}
        isPending={isPending}
        canAnalyse={hasBugs}
        pr={prOf(card)}
        onClose={back}
        onAction={(action) => act(card, action)}
        onStatus={(status) => moveTo(card, status)}
        onSave={(draft, onDone) => card.ticket !== null && draft.type !== null && patchTicket(card.ticket.id, { title: draft.title.trim(), type: draft.type, fields: draft.fields }, onDone)}
        onSize={(size) => card.ticket !== null && patchTicket(card.ticket.id, { size })}
        onAnalyse={() => {
          const ticket = card.ticket;
          if (ticket === null) return;
          const text = [ticket.title, ...Object.values(ticket.fields)].join("\n\n").slice(0, 2000);
          sendBugNote({ text, model: undefined }, () => undefined);
        }}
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
            onHandOff={(index) => handCheck(qaRun.data.id, index)}
            onCreateBug={(check) => {
              createTicket.reset();
              setNewTicket({ status: "new", text: "", draft: bugDraftOf(check) });
            }}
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
      subtitle={mode !== null ? t("workbench.page.mode", { mode: t(`settings.mode.${mode}`) }) : undefined}
      size="wide"
      inline={isInline}
      closeLabel={t("workbench.page.close")}
      onClose={onClose}
    >
      <div className={styles.page} data-selected={isSelected ? "" : undefined} data-folded={isJournalFolded && !isPaneOpen ? "" : undefined} data-pane={isPaneOpen ? "" : undefined}>
        <div className={styles.segments}>
          <div className={styles.multi}>
            <ProjectLauncher
              agents={kinds.map((kind) => ({
                kind,
                label: agentName(project?.name ?? "", kind),
                isGreyed: isAgentGreyed(
                  projectAgents.find((a) => a.kind === kind),
                  sessions.data?.sessions ?? [],
                ),
              }))}
              picked={pickedAgent}
              onPick={(kind) => {
                writeStored(agentKey, kind);
                setStoredAgent(kind);
              }}
              voie={voie}
              onVoie={(card) => {
                writeStored(PREFS_KEY, { ...parsePrefs(readStored(PREFS_KEY)), card });
                setVoie(card);
              }}
              projectQuestions={settings.data?.effective.questions ?? "all"}
              models={launchModels ? { claudeCodeModel: launchModels.claudeCodeModel, presetOf: modelOfAgent } : null}
              block={block}
              monitorOff={monitorOff}
              isPending={launchQa.isPending || noteBug.isPending}
              error={null}
              onNewSession={() => {
                launch.reset();
                setLaunching({ preset: {} });
              }}
              onTicket={(text, onDone) => {
                createTicket.reset();
                setNewTicket({ status: "new", text, draft: null });
                onDone();
              }}
              onDev={(choice, onDone) => {
                launch.reset();
                setLaunching({ preset: devPresetOf(choice), onStarted: onDone });
              }}
              onAsk={(text, onDone) => setLaunching({ preset: researchPresetOf(text), onStarted: onDone })}
              onRecette={sendRecette}
              onBugNote={sendBugNote}
            />
          </div>
          <div className={styles.tabs}>
            <Segmented
              label={t("workbench.page.tabs")}
              options={[
                { value: "board" as const, label: t("workbench.tab.board", { count: cards.filter((c) => c.status !== "done" && c.status !== "archived").length }) },
                { value: "qa" as const, label: t("workbench.tab.qa", { count: runList.length }) },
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
          // FR-48: a ticket's detail in the journal's place.
          <aside className={styles.pane} aria-label={t("workbench.ticket.detail")}>
            {pane()}
          </aside>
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
          onSuggest={suggest}
          onCreate={create}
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
            if (changed.card !== undefined) setVoie(voieOf(changed.card));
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
      {toast && (
        <Toast key={toast.id} title={toast.title} tone={toast.tone} duration={toast.hint ? 6_000 : 3_500} closeLabel={t("app.toast.close")} onClose={() => setToast(null)}>
          {toast.hint && <span className={styles.hint}>{toast.hint}</span>}
        </Toast>
      )}
    </Modal>
  );
}
