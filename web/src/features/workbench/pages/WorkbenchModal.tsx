import { useEffect, useId, useRef, useState, type ComponentProps } from "react";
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
import { BugsFailure, useBugsQuery } from "../../bugs/data/useBugsQuery.ts";
import { BugDetail, BugGone } from "../../bugs/ui/BugDetail.tsx";
import { BugList } from "../../bugs/ui/BugList.tsx";
import { filterBugs, fixAvailability, fixTextOf, staleText, type Bug } from "../../bugs/ui/bugView.ts";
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
  useAddTodoMutation,
  useConvertIdeaMutation,
  useHandOffMutation,
  useHandOffQaCheckMutation,
  useIdeasQuery,
  useEntryFilesQuery,
  useLandedPrQuery,
  useLandedPrsQuery,
  useLandingsQuery,
  useLandMutation,
  useLaunchLandingMutation,
  useLaunchTrainMutation,
  useRelaunchDevAgentMutation,
  useLaunchQaMutation,
  useLaunchTodoMutation,
  useNoteBugMutation,
  useOpenWorktreeMutation,
  useQaRunQuery,
  useQaRunsQuery,
  useRemoveLandingMutation,
  useRemoveTodoMutation,
  useStartResearchMutation,
  useTodosQuery,
  useUpdateTodoMutation,
  WorkbenchFailure,
} from "../data/useWorkbench.ts";
import { useMultiAction } from "../data/useMultiAction.ts";
import { useAgentMutation } from "../../sessions/data/useAgentMutation.ts";
import type { AgentKind } from "../../sessions/data/sessionView.ts";
import { agentName } from "../../sessions/ui/agentsStrip.ts";
import { bugAnalysisErrorText, isBugMonitorOff } from "../../sessions/ui/bugAnalysis.ts";
import type { AgentPicker } from "../../sessions/ui/NewSessionDialog.tsx";
import { effectiveModel, pickedOrPreset } from "../../settings/ui/launchModels.ts";
import { ProjectLauncher } from "../ui/ProjectLauncher.tsx";
import { agentKeyOf, devPresetOf, isAgentGreyed, launcherKinds, pickedAgentOf, researchPresetOf, voieOf } from "../ui/launcher.ts";
import { QaDetail, QaList } from "../ui/QaParts.tsx";
import { freeQaBlock } from "../ui/qaView.ts";
import { TodoForm, type TodoFields } from "../ui/TodoForm.tsx";
import { TodoDetail, TodoList } from "../ui/TodoParts.tsx";
import { launchBlock, type TodoItem, type TodoSize } from "../ui/todoView.ts";
import { explorerDiff, explorerSummary } from "../ui/prFiles.ts";
import { RecapCard } from "../ui/RecapCard.tsx";
import { factsOfWork, recapCardOf, workOfSession, type RecapFacts, type Work } from "../ui/recapCard.ts";
import { EntryDetail, EntryList, Gone, IdeaDetail, IdeaList, LandButtons, LandedDetail, LandedList, LandingQueue, RelaunchButton } from "../ui/WorkbenchParts.tsx";
import { errorText, handOffBlock, ideaKey, ideaRequest, ideaTitle, landAvailability, launchAvailability, relaunchAvailability, tabOf, waitingOf, type Idea, type LandingEntry, type Tab } from "../ui/workbenchView.ts";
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

// `workbench` FR-01 to FR-32: a project's Dashboard Projet, in a window over the page it was opened from; its landing entries, its
// to-do items (FR-19 to FR-22), its ideas and its recettes (FR-29 to FR-32), in Selo Ops' own project its open bugs (FR-17, FR-18), the
// segment and the item picked kept in the address (`?tab=`, `?entry=`, `?pr=` for a landed PR (FR-27), `?todo=`, `?idea=`, `?qa=`,
// `?bug=`, beside `?atelier=`), its journal on the right.
// `isInline`: in Sessions live, in the zone of the session's detail, the list usable beside it.
export function WorkbenchModal({ projectId, isInline = false, onClose }: { projectId: string; isInline?: boolean; onClose: () => void }) {
  const [params, setParams] = useSearchParams();
  // `workbench` FR-01, FR-17: « Bugs » once the bug list is read and names this project as Selo Ops' own (`bugs` FR-05).
  const bugs = useBugsQuery();
  const hasBugs = bugs.data !== undefined && bugs.data.seloOpsProject?.id === projectId;
  const tab = tabOf(params.get("tab"), hasBugs);
  const landings = useLandingsQuery(projectId);
  const ideas = useIdeasQuery(projectId);
  const todos = useTodosQuery(projectId);
  const addTodo = useAddTodoMutation(projectId);
  const updateTodo = useUpdateTodoMutation(projectId);
  const removeTodo = useRemoveTodoMutation(projectId);
  const launchTodo = useLaunchTodoMutation(projectId);
  const convertIdea = useConvertIdeaMutation(projectId);
  // `workbench` FR-29 to FR-32: the recettes, the one picked with its report.
  const qaRuns = useQaRunsQuery(projectId);
  const qaParam = params.get("qa");
  const qaRun = useQaRunQuery(projectId, tab === "qa" ? qaParam : null);
  const launchQa = useLaunchQaMutation();
  const handQa = useHandOffQaCheckMutation(projectId);
  // `workbench` FR-20, FR-21: the form, to add an item or to edit one, in the detail's place.
  const [todoForm, setTodoForm] = useState<{ item: TodoItem | null } | null>(null);
  const [removingTodo, setRemovingTodo] = useState<TodoItem | null>(null);
  const handOff = useHandOffMutation(projectId);
  const projects = useProjectsQuery();
  const [isJournalFolded, setJournalFolded] = useState(() => readStored(JOURNAL_KEY) === true);
  const journalId = useId();
  // `workbench` FR-12: the changelog, read while the journal is unfolded, and its links while a landed PR's detail shows
  // (`project` BR-11: is it its developer's newest work).
  const isChangelogRead = !isJournalFolded || (tab === "landings" && params.get("pr") !== null);
  const changelog = useProjectChangelogQuery(isChangelogRead ? projectId : null);
  const changelogLinks = useChangelogLinksQuery(isChangelogRead ? projectId : null, changelog.data);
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
  // `workbench` FR-09, FR-37, FR-38: the « Nouvelle session » window on its preset; `onStarted` clears the launcher.
  const [launching, setLaunching] = useState<{ preset: Partial<NewSessionForm>; onStarted?: () => void } | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const shownQuestions = useShownProjectQuestions(launching !== null);
  const showToast = (title: string, tone: ToastTone, hint?: string) => setToast((prev) => ({ id: (prev?.id ?? 0) + 1, title, tone, ...(hint === undefined ? {} : { hint }) }));

  const project = projects.data?.projects.find((p) => p.id === projectId) ?? null;
  const mode = settings.data?.effective.mode ?? null;
  const agent = sessions.data?.agents.find((a) => a.targetId === projectId && a.kind === "devAgent");
  const entries = landings.data?.entries ?? [];
  const ideaList = ideas.data?.ideas ?? [];
  const entryParam = params.get("entry");
  const ideaParam = params.get("idea");
  const selectedEntry = entries.find((e) => e.worktree === entryParam) ?? null;
  // `workbench` FR-03, FR-26 to FR-28: the open entry's files, the landed PRs and the one opened, whether or not its row is loaded.
  const prParam = params.get("pr");
  const entryFiles = useEntryFilesQuery(projectId, tab === "landings" ? selectedEntry : null);
  const landed = useLandedPrsQuery(projectId, tab === "landings", changelog.data);
  const landedPrs = landed.data?.pages.flatMap((page) => page.prs) ?? [];
  const landedPr = useLandedPrQuery(projectId, tab === "landings" ? prParam : null);
  // FR-27: a row picked far down « Validées » brings its detail, which sits at the top of the content, into sight.
  const detailRef = useRef<HTMLDivElement>(null);
  const segmentsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const detail = detailRef.current;
    const segments = segmentsRef.current;
    if (prParam !== null && detail && segments && detail.getBoundingClientRect().top < segments.getBoundingClientRect().top) detail.scrollIntoView({ block: "start" });
  }, [prParam]);
  // `workbench` FR-33: the diff explorer over the open PR's changes (its branch against its merge base) or the landed one's
  // (its commit against its parent), from the files its detail already read; local state, so that closing it leaves the
  // detail as it was.
  const prChanges =
    tab !== "landings"
      ? null
      : selectedEntry !== null
        ? entryFiles.data && { key: `entry:${selectedEntry.worktree}:${selectedEntry.sha}`, files: entryFiles.data, sha: selectedEntry.sha, subject: selectedEntry.subject, branch: selectedEntry.branch }
        : prParam !== null && landedPr.data?.pr && landedPr.data.files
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
  const selectedIdea = ideaList.find((idea) => ideaKey(idea) === ideaParam) ?? null;
  const bugParam = params.get("bug");
  const openBugs = filterBugs(bugs.data?.bugs ?? [], "open", "");
  // `workbench` FR-18: the detail stays on its bug once it turns « lancé », out of the segment's list.
  const selectedBug = bugs.data?.bugs.find((b) => b.id === bugParam) ?? null;
  const fixBlock = newSessionBlock(cliLaunch.data, cliLaunch.isError || cliLaunch.failureCount > 0);
  const todoList = todos.data?.items ?? [];
  const todoParam = params.get("todo");
  const selectedTodo = todoList.find((item) => item.id === todoParam) ?? null;
  // `workbench` FR-16, FR-22: the dev agent's session id, undefined while the sessions are not read yet.
  const devAgentId = sessions.data === undefined ? undefined : (agent?.sessionId ?? null);
  // `workbench` FR-24, FR-36 to FR-41: the launcher on the project, « Idée » and « À faire » through the multi-action writes.
  const multi = useMultiAction(projectId);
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
  // FR-37: « Idée » and « À faire » act at once, with their toasts (`project` BR-09).
  const sendQuick = (action: "idea" | "todo", text: string, onDone: () => void) =>
    multi.send(action, text, [], null, () => {
      onDone();
      showToast(t(`workbench.multi.toast.${action}`), "done");
    });
  // FR-39: a recette at once, with FR-30's toasts; the model sent only when changed (`qa` BR-07).
  const sendRecette: ComponentProps<typeof ProjectLauncher>["onRecette"] = ({ mode, text, model }, onDone) =>
    launchQa.mutate(
      { projectId, body: recetteOf(mode, text, modelSentOf(model, modelOfAgent("qaTester"))) },
      {
        onSuccess: () => {
          onDone();
          showToast(t("workbench.qa.launched"), "done");
        },
        onError: (error) => showToast(t("workbench.qa.launchFailed", { reason: errorText(codeOf(error)) }), "danger"),
      },
    );
  // FR-40, `bug-monitor` BR-15: the bug monitor's model unless changed, since a note naming none takes « Modèle des sessions ».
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
    onModel: (a, model) => agentMutation.mutateAsync({ agent: a, model }),
    onResearch: (target, text) =>
      startResearch.mutateAsync({ projectId: target.id, text }).then(
        () => {
          launching?.onStarted?.();
          setLaunching(null);
          showToast(t("sessions.toast.researchLaunched", { label: target.name }), "done");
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
  const isSelected = { landings: entryParam ?? prParam, todos: todoForm !== null ? "" : todoParam, ideas: ideaParam, qa: qaParam, bugs: bugParam }[tab] !== null;

  const setParam = (changes: Record<string, string | null>) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      for (const [key, value] of Object.entries(changes)) {
        if (value === null) next.delete(key);
        else next.set(key, value);
      }
      return next;
    });
  const back = () => {
    setTodoForm(null);
    setParam({ entry: null, pr: null, todo: null, idea: null, qa: null, bug: null });
  };
  // `workbench` FR-27, `projects` FR-18: a landed PR's detail, from « Validées » or from the journal's hash.
  const openPr = (sha: string) => {
    setTodoForm(null);
    setParam({ tab: "landings", pr: sha, entry: null, todo: null, idea: null, qa: null, bug: null });
  };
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
  // `workbench` FR-20, FR-21: added at the end of the list, or edited; a refused write keeps the form with its reason.
  const saveTodo = (fields: TodoFields) => {
    const item = todoForm?.item ?? null;
    if (item === null)
      addTodo.mutate(fields, {
        onSuccess: () => {
          setTodoForm(null);
          showToast(t("workbench.todo.added"), "done");
        },
      });
    else updateTodo.mutate({ itemId: item.id, patch: fields }, { onSuccess: () => setTodoForm(null) });
  };
  const openTodoForm = (item: TodoItem | null) => {
    addTodo.reset();
    updateTodo.reset();
    setTodoForm({ item });
  };
  // `workbench` FR-21, `todo` BR-03: a size chosen by hand.
  const chooseSize = (item: TodoItem, size: TodoSize) =>
    updateTodo.mutate({ itemId: item.id, patch: { size } }, { onError: (error) => showToast(t("workbench.todo.sizeFailed", { reason: errorText(codeOf(error)) }), "danger") });
  // `workbench` FR-21: removed, the detail closes; a failed removal keeps the question with its error.
  const deleteTodo = (item: TodoItem) =>
    removeTodo.mutate(item.id, {
      onSuccess: () => {
        setRemovingTodo(null);
        back();
        showToast(t("workbench.todo.removed"), "done");
      },
    });
  // `workbench` FR-22: the item handed to the project's dev agent says so; a refusal is worded by its code.
  const startTodo = (item: TodoItem) =>
    launchTodo.mutate(item.id, {
      onSuccess: () => showToast(t("workbench.todo.launchToast"), "done"),
      onError: (error) => showToast(t("workbench.todo.launchFailed", { reason: errorText(codeOf(error)) }), "danger"),
    });
  // `workbench` FR-23: the idea leaves « Idées », the new item opens in « À faire ».
  const convert = (idea: Idea) =>
    convertIdea.mutate(
      { scope: idea.scope, date: idea.date, title: idea.title, text: idea.text },
      {
        onSuccess: (item) => {
          setTodoForm(null);
          setParam({ tab: "todos", todo: item.id, idea: null });
          showToast(t("workbench.idea.converted"), "done");
        },
        onError: (error) => showToast(t("workbench.idea.convertFailed", { reason: errorText(codeOf(error)) }), "danger"),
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
  // `workbench` FR-16: the idea handed to the project's dev agent says so; a refusal is worded by its code.
  const handIdea = (idea: Idea) =>
    handOff.mutate(
      { title: ideaTitle(idea).slice(0, 80), request: ideaRequest(idea), origin: { kind: "idea", key: ideaKey(idea) } },
      {
        onSuccess: () => showToast(t("workbench.handOff.toast"), "done"),
        onError: (error) => showToast(t("workbench.handOff.failed", { reason: errorText(codeOf(error)) }), "danger"),
      },
    );
  // `workbench` FR-18: a bug's fix handed to Selo Ops' dev agent, as `bugs` FR-05 does.
  const handFix = (bug: Bug) =>
    handOff.mutate(
      { request: fixTextOf(bug), origin: { kind: "bug", key: bug.id } },
      {
        onSuccess: () => showToast(t("bugs.fix.toast"), "done", t("bugs.fix.toastHint")),
        onError: (error) => showToast(t("bugs.fix.failed", { reason: errorText(codeOf(error)) }), "danger"),
      },
    );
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
  const copyId = async (id: string) => {
    const isCopied = await copyText(id);
    showToast(t(isCopied ? "bugs.toast.copiedId" : "bugs.toast.copyFailed"), isCopied ? "done" : "danger");
  };
  // `workbench` FR-09: the session started closes the window; a failed start keeps it open.
  // `sessions-live` FR-108: a session started under the agent chosen; FR-37: the launcher's text clears once it starts.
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

  const listOf = (current: Tab) => {
    // `workbench` FR-17: shown only once read, so a failed refresh keeps the list as last read.
    if (current === "bugs")
      return (
        <>
          {bugs.isError && <ErrorMessage>{staleText(bugs.error instanceof BugsFailure ? bugs.error.code : null)}</ErrorMessage>}
          {openBugs.length === 0 ? <EmptyState>{t("workbench.bugs.empty")}</EmptyState> : <BugList bugs={openBugs} selectedId={bugParam} now={now} hasProject={false} onSelect={(id) => setParam({ bug: id })} />}
        </>
      );
    // `workbench` FR-29, FR-30: a failed refresh keeps the list as last read, under a message saying so.
    if (current === "qa") {
      const block = freeQaBlock(fixBlock);
      return (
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
    }
    if (current === "ideas") {
      if (ideas.isPending) return <LoadingState>{t("workbench.page.loading")}</LoadingState>;
      if (!ideas.data) return <ErrorMessage>{t("workbench.page.error", { message: errorText(codeOf(ideas.error)) })}</ErrorMessage>;
      return ideaList.length === 0 ? <EmptyState>{t("workbench.ideas.empty")}</EmptyState> : <IdeaList ideas={ideaList} selected={ideaParam} onSelect={(key) => setParam({ idea: key })} />;
    }
    // `workbench` FR-19, FR-20: a failed refresh keeps the list as last read, under a message saying so.
    if (current === "todos") {
      if (todos.isPending) return <LoadingState>{t("workbench.page.loading")}</LoadingState>;
      if (!todos.data) return <ErrorMessage>{t("workbench.page.error", { message: errorText(codeOf(todos.error)) })}</ErrorMessage>;
      return (
        <>
          <div className={styles.toolbar}>
            <Button size="sm" variant="primary" onClick={() => openTodoForm(null)}>
              {t("workbench.todo.add")}
            </Button>
          </div>
          {todos.isError && <ErrorMessage>{t("workbench.page.stale", { message: errorText(codeOf(todos.error)) })}</ErrorMessage>}
          {todoList.length === 0 ? (
            <EmptyState>{t("workbench.todos.empty")}</EmptyState>
          ) : (
            <TodoList
              items={todoList}
              selected={todoParam}
              isLaunchPending={launchTodo.isPending}
              blockOf={(item) => launchBlock(item, devAgentId, project?.name ?? "")}
              onSelect={(id) => {
                setTodoForm(null);
                setParam({ todo: id });
              }}
              onLaunch={startTodo}
            />
          )}
        </>
      );
    }
    if (landings.isPending) return <LoadingState>{t("workbench.page.loading")}</LoadingState>;
    if (!landings.data) return <ErrorMessage>{t("workbench.page.error", { message: errorText(codeOf(landings.error)) })}</ErrorMessage>;
    const waiting = waitingOf(entries);
    return (
      <>
        {landings.isError && <ErrorMessage>{t("workbench.page.stale", { message: errorText(codeOf(landings.error)) })}</ErrorMessage>}
        {landings.data.skippedFiles.length > 0 && (
          <p className={styles.skipped}>{tn("workbench.landings.skipped", landings.data.skippedFiles.length, { files: landings.data.skippedFiles.join(", ") })}</p>
        )}
        <LandingQueue
          running={landings.data.runningLanding}
          waiting={waiting}
          isAuto={mode === "auto"}
          isLandingRunning={landings.data.isLandingRunning}
          isTrainPending={launchTrain.isPending}
          onTrain={startTrain}
          relaunch={
            <RelaunchButton
              availability={relaunchAvailability(waiting.length, landings.data.isLandingRunning, agent)}
              count={waiting.length}
              isPending={relaunch.isPending}
              onRelaunch={relaunchDevAgent}
            />
          }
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
        {entries.length === 0 ? <EmptyState>{t("workbench.landings.empty")}</EmptyState> : <EntryList entries={entries} selected={entryParam} now={now} onSelect={(w) => setParam({ entry: w, pr: null })} />}
        <LandedList
          prs={landedPrs}
          selected={prParam}
          isPending={landed.isPending}
          isFailed={landed.isError}
          hasMore={landed.hasNextPage}
          isMorePending={landed.isFetchingNextPage}
          onMore={() => void landed.fetchNextPage()}
          onSelect={openPr}
        />
      </>
    );
  };

  const detailOf = (current: Tab) => {
    if (current === "bugs") {
      if (selectedBug !== null)
        return (
          <BugDetail
            bug={selectedBug}
            now={now}
            fixAvailability={fixAvailability(selectedBug, bugs.data?.seloOpsProject ?? null, fixBlock)}
            onFix={() => handFix(selectedBug)}
            isFixPending={handOff.isPending}
            onCopyId={() => void copyId(selectedBug.sessionId)}
            onBack={back}
          />
        );
      if (bugParam !== null) return <BugGone onBack={back} />;
      return openBugs.length > 0 && <EmptyState>{t("bugs.detail.choose")}</EmptyState>;
    }
    if (current === "todos") {
      if (todoForm !== null) {
        const editing = todoForm.item;
        const write = editing === null ? addTodo : updateTodo;
        return (
          <TodoForm
            key={editing?.id ?? "new"}
            heading={t(editing === null ? "workbench.todo.addTitle" : "workbench.todo.editTitle")}
            initial={{ title: editing?.title ?? "", description: editing?.description ?? "" }}
            isPending={write.isPending}
            error={write.isError ? errorText(codeOf(write.error)) : null}
            onSave={saveTodo}
            onCancel={() => setTodoForm(null)}
          />
        );
      }
      if (selectedTodo !== null)
        return (
          <TodoDetail
            item={selectedTodo}
            launchBlock={launchBlock(selectedTodo, devAgentId, project?.name ?? "")}
            isLaunchPending={launchTodo.isPending}
            isSizePending={updateTodo.isPending}
            onLaunch={() => startTodo(selectedTodo)}
            onSize={(size) => chooseSize(selectedTodo, size)}
            onEdit={() => openTodoForm(selectedTodo)}
            onRemove={() => {
              removeTodo.reset();
              setRemovingTodo(selectedTodo);
            }}
            onBack={back}
          />
        );
      if (todoParam !== null && todos.data) return <Gone text={t("workbench.todo.gone")} backLabel={t("workbench.todo.back")} onBack={back} />;
      return todoList.length > 0 && <EmptyState>{t("workbench.todo.choose")}</EmptyState>;
    }
    if (current === "qa") {
      if (qaParam !== null) {
        if (qaRun.data)
          return (
            <QaDetail
              run={qaRun.data}
              devAgentId={devAgentId}
              project={project?.name ?? ""}
              pendingIndex={handQa.isPending ? (handQa.variables?.index ?? null) : null}
              onHandOff={(index) => handCheck(qaRun.data.id, index)}
              onBack={back}
            />
          );
        if (qaRun.isPending) return <LoadingState>{t("workbench.page.loading")}</LoadingState>;
        if (codeOf(qaRun.error) === "not_found") return <Gone text={t("workbench.qa.gone")} backLabel={t("workbench.qa.back")} onBack={back} />;
        return <ErrorMessage>{t("workbench.page.error", { message: errorText(codeOf(qaRun.error)) })}</ErrorMessage>;
      }
      return runList.length > 0 && <EmptyState>{t("workbench.qa.choose")}</EmptyState>;
    }
    if (current === "ideas") {
      if (selectedIdea !== null)
        return (
          <IdeaDetail
            idea={selectedIdea}
            handOffBlock={handOffBlock(devAgentId, project?.name ?? "")}
            isHandOffPending={handOff.isPending}
            isConvertPending={convertIdea.isPending}
            onLaunch={() => {
              launch.reset();
              setLaunching({ preset: { request: ideaRequest(selectedIdea) } });
            }}
            onHandOff={() => handIdea(selectedIdea)}
            onConvert={() => convert(selectedIdea)}
            onBack={back}
          />
        );
      if (ideaParam !== null && ideas.data) return <Gone text={t("workbench.idea.gone")} onBack={back} />;
      return ideaList.length > 0 && <EmptyState>{t("workbench.idea.choose")}</EmptyState>;
    }
    if (selectedEntry !== null)
      return (
        <EntryDetail
          entry={selectedEntry}
          land={landAvailability(selectedEntry, mode, agent)}
          isLandPending={land.isPending}
          onLand={() => sendLand(selectedEntry)}
          launch={launchAvailability(selectedEntry, landings.data?.isLandingRunning)}
          isLaunchPending={launchLanding.isPending}
          onLaunch={() => startLanding(selectedEntry)}
          onOpenFolder={() => openWorktree(selectedEntry)}
          onRemove={() => {
            remove.reset();
            setRemoving(selectedEntry);
          }}
          onBack={back}
          onExplore={explore}
          files={{ data: entryFiles.data, isPending: entryFiles.isPending, error: entryFiles.isError ? errorText(codeOf(entryFiles.error)) : null }}
          recap={recapOf({ kind: "open", entry: selectedEntry, devId: selectedEntry.sessionId }, entryFiles.data)}
        />
      );
    if (entryParam !== null && landings.data) return <Gone text={t("workbench.detail.gone")} onBack={back} />;
    if (prParam !== null)
      return (
        <LandedDetail
          detail={landedPr.data}
          isPending={landedPr.isPending}
          error={landedPr.isError ? errorText(codeOf(landedPr.error)) : null}
          recap={landedPr.data?.pr ? recapOf({ kind: "landed", sha: landedPr.data.pr.sha, entries: landedPr.data.pr.entries, devId: landedPr.data.pr.sessionId }, landedPr.data.files) : null}
          onBack={back}
          onExplore={explore}
        />
      );
    return (entries.length > 0 || landedPrs.length > 0) && <EmptyState>{t("workbench.detail.choose")}</EmptyState>;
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
      <div className={styles.page} data-selected={isSelected ? "" : undefined} data-folded={isJournalFolded ? "" : undefined}>
        <div ref={segmentsRef} className={styles.segments}>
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
              isPending={multi.isPending || launchQa.isPending || noteBug.isPending}
              error={multi.failure && errorText(multi.failure.code)}
              onNewSession={() => {
                launch.reset();
                setLaunching({ preset: {} });
              }}
              onIdea={(text, onDone) => sendQuick("idea", text, onDone)}
              onTodo={(text, onDone) => sendQuick("todo", text, onDone)}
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
                { value: "landings" as const, label: t("workbench.tab.landings", { count: entries.length }) },
                { value: "todos" as const, label: t("workbench.tab.todos", { count: todoList.length }) },
                { value: "ideas" as const, label: t("workbench.tab.ideas", { count: ideaList.length }) },
                { value: "qa" as const, label: t("workbench.tab.qa", { count: runList.length }) },
                ...(hasBugs ? [{ value: "bugs" as const, label: t("workbench.tab.bugs", { count: openBugs.length }) }] : []),
              ]}
              value={tab}
              onChange={(next) => {
                setTodoForm(null);
                setParam({ tab: next, entry: null, pr: null, todo: null, idea: null, qa: null, bug: null });
              }}
            />
          </div>
          <main className={styles.content}>
            <div className={styles.list}>{listOf(tab)}</div>
            <div ref={detailRef} className={styles.detail}>{detailOf(tab)}</div>
          </main>
        </div>
        {/* `workbench` FR-12: as the Projects page's journal, on the right, folded or not; « Blueprint » opens it there, the Dashboard Projet closed. */}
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
      </div>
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
      {/* `workbench` FR-21: confirmed, the item goes; a failed removal keeps the question with its error. */}
      <ConfirmDialog
        isOpen={removingTodo !== null}
        title={t("workbench.todo.removeTitle")}
        message={t("workbench.todo.removeMessage", { title: removingTodo?.title ?? "" })}
        confirmLabel={t("workbench.todo.remove")}
        cancelLabel={t("workbench.todo.cancel")}
        isPending={removeTodo.isPending}
        error={removeTodo.isError ? errorText(codeOf(removeTodo.error)) : null}
        onConfirm={() => {
          if (removingTodo) deleteTodo(removingTodo);
        }}
        onCancel={() => setRemovingTodo(null)}
      />
      {toast && (
        <Toast key={toast.id} title={toast.title} tone={toast.tone} duration={toast.hint ? 6_000 : 3_500} closeLabel={t("app.toast.close")} onClose={() => setToast(null)}>
          {toast.hint && <span className={styles.hint}>{toast.hint}</span>}
        </Toast>
      )}
    </Modal>
  );
}
