import { useId, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { copyText } from "../../../shared/lib/clipboard.ts";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { readStored, writeStored } from "../../../shared/lib/storage.ts";
import { useNow } from "../../../shared/lib/useNow.ts";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog.tsx";
import { EmptyState } from "../../../shared/ui/EmptyState.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { BackIcon, ChevronRightIcon, HistoryIcon } from "../../../shared/ui/icons.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { Modal } from "../../../shared/ui/Modal.tsx";
import { Segmented } from "../../../shared/ui/Segmented.tsx";
import { Toast, type ToastTone } from "../../../shared/ui/Toast.tsx";
import { useProjectChangelogQuery } from "../../projects/data/useProjectChangelogQuery.ts";
import { useProjectsQuery } from "../../projects/data/useProjectsQuery.ts";
import { ChangelogTimeline } from "../../projects/ui/ChangelogTimeline.tsx";
import { localDay } from "../../projects/ui/changelog.ts";
import { useSessionsQuery } from "../../sessions/data/useSessionsQuery.ts";
import { LaunchFailure, useLaunchSessionMutation } from "../../sessions/data/useLaunchSessionMutation.ts";
import { NewSessionDialog } from "../../sessions/ui/NewSessionDialog.tsx";
import { parsePrefs, PREFS_KEY, type LaunchRequest } from "../../sessions/ui/newSession.ts";
import { useCliLaunchQuery } from "../../settings/data/useCliLaunchQuery.ts";
import { useProjectSettingsQuery, useShownProjectQuestions } from "../../settings/data/useProjectSettingsQuery.ts";
import { launchModelsOf } from "../../settings/ui/launchModels.ts";
import { useHandOffMutation, useIdeasQuery, useLandingsQuery, useLandMutation, useLaunchLandingMutation, useOpenWorktreeMutation, useRemoveLandingMutation, WorkbenchFailure } from "../data/useWorkbench.ts";
import { EntryDetail, EntryList, Gone, IdeaDetail, IdeaList } from "../ui/WorkbenchParts.tsx";
import { errorText, handOffBlock, ideaKey, ideaRequest, ideaTitle, landAvailability, launchAvailability, tabOf, type Idea, type LandingEntry, type Tab } from "../ui/workbenchView.ts";
import styles from "./WorkbenchModal.module.css";

interface ToastState {
  id: number;
  title: string;
  tone: ToastTone;
}

const codeOf = (error: Error | null) => (error instanceof WorkbenchFailure ? error.code : null);

// `workbench` FR-12: the journal folded or not, kept on this device.
const JOURNAL_KEY = "selo-ops/workbench/journal-folded";

// `workbench` FR-01 to FR-12: a project's Dashboard Projet, in a window over the page it was opened from; its landing entries and
// its ideas, the segment and the item picked kept in the address (`?tab=`, `?entry=`, `?idea=`, beside `?atelier=`), its journal on the right.
// `isInline`: in Sessions live, in the zone of the session's detail, the list usable beside it.
export function WorkbenchModal({ projectId, isInline = false, onClose }: { projectId: string; isInline?: boolean; onClose: () => void }) {
  const [params, setParams] = useSearchParams();
  const tab = tabOf(params.get("tab"));
  const landings = useLandingsQuery(projectId);
  const ideas = useIdeasQuery(projectId);
  const handOff = useHandOffMutation(projectId);
  const projects = useProjectsQuery();
  const [isJournalFolded, setJournalFolded] = useState(() => readStored(JOURNAL_KEY) === true);
  const journalId = useId();
  // `workbench` FR-12: the changelog, read while the journal is unfolded.
  const changelog = useProjectChangelogQuery(isJournalFolded ? null : projectId);
  const navigate = useNavigate();
  const sessions = useSessionsQuery();
  const settings = useProjectSettingsQuery(projectId);
  const land = useLandMutation(projectId);
  const launchLanding = useLaunchLandingMutation(projectId);
  const remove = useRemoveLandingMutation(projectId);
  const openFolder = useOpenWorktreeMutation(projectId);
  const launch = useLaunchSessionMutation();
  // sessions-live FR-61: the recap's « Modèle » preset (`settings` BR-11, BR-12).
  const cliLaunch = useCliLaunchQuery();
  const now = useNow(30_000);
  const [removing, setRemoving] = useState<LandingEntry | null>(null);
  const [launching, setLaunching] = useState<Idea | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const shownQuestions = useShownProjectQuestions(launching !== null);
  const showToast = (title: string, tone: ToastTone) => setToast((prev) => ({ id: (prev?.id ?? 0) + 1, title, tone }));

  const project = projects.data?.projects.find((p) => p.id === projectId) ?? null;
  const mode = settings.data?.effective.mode ?? null;
  const agent = sessions.data?.agents.find((a) => a.targetId === projectId && a.kind === "devAgent");
  const entries = landings.data?.entries ?? [];
  const ideaList = ideas.data?.ideas ?? [];
  const entryParam = params.get("entry");
  const ideaParam = params.get("idea");
  const selectedEntry = entries.find((e) => e.worktree === entryParam) ?? null;
  const selectedIdea = ideaList.find((idea) => ideaKey(idea) === ideaParam) ?? null;
  const isSelected = tab === "landings" ? entryParam !== null : tab === "ideas" && ideaParam !== null;

  const setParam = (changes: Record<string, string | null>) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      for (const [key, value] of Object.entries(changes)) {
        if (value === null) next.delete(key);
        else next.set(key, value);
      }
      return next;
    });
  const back = () => setParam({ entry: null, idea: null });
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
  // `workbench` FR-09: the session started closes the window; a failed start keeps it open.
  const startSession = ({ project: target, folder, command, title, isAutoMode, isOrchestrator, name, model }: LaunchRequest) =>
    launch.mutate(
      { projectId: target.id, body: { folder, command, title, isAutoMode, isOrchestrator: isOrchestrator === true, ...(name === undefined ? {} : { name }), ...(model === undefined ? {} : { model }) } },
      {
        onSuccess: () => {
          setLaunching(null);
          showToast(t("sessions.toast.launched", { project: target.name }), "done");
        },
      },
    );

  const listOf = (current: Tab) => {
    if (current === "ideas") {
      if (ideas.isPending) return <LoadingState>{t("workbench.page.loading")}</LoadingState>;
      if (!ideas.data) return <ErrorMessage>{t("workbench.page.error", { message: errorText(codeOf(ideas.error)) })}</ErrorMessage>;
      return ideaList.length === 0 ? <EmptyState>{t("workbench.ideas.empty")}</EmptyState> : <IdeaList ideas={ideaList} selected={ideaParam} onSelect={(key) => setParam({ idea: key })} />;
    }
    if (landings.isPending) return <LoadingState>{t("workbench.page.loading")}</LoadingState>;
    if (!landings.data) return <ErrorMessage>{t("workbench.page.error", { message: errorText(codeOf(landings.error)) })}</ErrorMessage>;
    return (
      <>
        {landings.isError && <ErrorMessage>{t("workbench.page.stale", { message: errorText(codeOf(landings.error)) })}</ErrorMessage>}
        {landings.data.skippedFiles.length > 0 && (
          <p className={styles.skipped}>{tn("workbench.landings.skipped", landings.data.skippedFiles.length, { files: landings.data.skippedFiles.join(", ") })}</p>
        )}
        {entries.length === 0 ? <EmptyState>{t("workbench.landings.empty")}</EmptyState> : <EntryList entries={entries} selected={entryParam} now={now} onSelect={(w) => setParam({ entry: w })} />}
      </>
    );
  };

  const detailOf = (current: Tab) => {
    if (current === "ideas") {
      if (selectedIdea !== null)
        return (
          <IdeaDetail
            idea={selectedIdea}
            handOffBlock={handOffBlock(sessions.data === undefined ? undefined : (agent?.sessionId ?? null))}
            isHandOffPending={handOff.isPending}
            onLaunch={() => {
              launch.reset();
              setLaunching(selectedIdea);
            }}
            onHandOff={() => handIdea(selectedIdea)}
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
        />
      );
    if (entryParam !== null && landings.data) return <Gone text={t("workbench.detail.gone")} onBack={back} />;
    return entries.length > 0 && <EmptyState>{t("workbench.detail.choose")}</EmptyState>;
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
        <div className={styles.segments}>
          <div className={styles.tabs}>
            <Segmented
              label={t("workbench.page.tabs")}
              options={[
                { value: "landings" as const, label: t("workbench.tab.landings", { count: entries.length }) },
                { value: "ideas" as const, label: t("workbench.tab.ideas", { count: ideaList.length }) },
              ]}
              value={tab}
              onChange={(next) => setParam({ tab: next, entry: null, idea: null })}
            />
          </div>
          <main className={styles.content}>
            <div className={styles.list}>{listOf(tab)}</div>
            <div className={styles.detail}>{detailOf(tab)}</div>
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
                changelog={{ isPending: changelog.isPending, error: changelog.isError ? changelog.error.message : null, text: changelog.data ?? null }}
                today={localDay(now)}
                blueprintFiles={new Set(project?.blueprints.map((b) => b.file))}
                openPath={null}
                onOpenFile={(file) => void navigate(`/projects?${new URLSearchParams({ project: projectId, file }).toString()}`)}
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
          preset={{ request: ideaRequest(launching) }}
          models={launchModelsOf(cliLaunch.data)}
          prefs={parsePrefs(readStored(PREFS_KEY))}
          onPrefs={(changed) => writeStored(PREFS_KEY, { ...parsePrefs(readStored(PREFS_KEY)), ...changed })}
          onCopy={copyText}
          launch={{ isPending: launch.isPending, error: launch.error === null ? null : { code: launch.error instanceof LaunchFailure ? launch.error.code : null, message: launch.error.message } }}
          projectQuestions={shownQuestions.projectQuestions}
          onProjectShown={shownQuestions.onProjectShown}
          onRecapOpen={() => launch.reset()}
          onLaunch={startSession}
          onClose={() => {
            if (!launch.isPending) setLaunching(null);
          }}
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
      {toast && <Toast key={toast.id} title={toast.title} tone={toast.tone} duration={3_500} closeLabel={t("app.toast.close")} onClose={() => setToast(null)} />}
    </Modal>
  );
}
