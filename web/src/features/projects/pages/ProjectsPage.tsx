import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { useHiddenAppHeader } from "../../../shared/lib/appHeader.ts";
import { copyText } from "../../../shared/lib/clipboard.ts";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { readStored, writeStored } from "../../../shared/lib/storage.ts";
import { useNow } from "../../../shared/lib/useNow.ts";
import { usePageFullscreen } from "../../../shared/lib/usePageFullscreen.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog.tsx";
import { Drawer, type DrawerResize } from "../../../shared/ui/Drawer.tsx";
import { EmptyState } from "../../../shared/ui/EmptyState.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { PlusIcon, RefreshIcon } from "../../../shared/ui/icons.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { PageTitle } from "../../../shared/ui/PageTitle.tsx";
import { useSessionsQuery } from "../../sessions/data/useSessionsQuery.ts";
import { isOpen } from "../../sessions/data/sessionView.ts";
import { age, toneOf } from "../../sessions/ui/sessionText.ts";
import { MIN_PANEL_WIDTH, PANEL_WIDTH_STEP, clampPanelWidth, parsePanelWidth } from "../../sessions/ui/panelWidth.ts";
import { blueprintsTouching, pageCounts, sortProjects, type ProjectOverview } from "../data/projectView.ts";
import { useChangelogLinksQuery } from "../data/useChangelogLinksQuery.ts";
import { useProjectChangelogQuery } from "../data/useProjectChangelogQuery.ts";
import { useBlueprintDetails } from "../data/useBlueprintDetails.ts";
import { useProjectFileQuery } from "../data/useProjectFileQuery.ts";
import { useProjectsQuery } from "../data/useProjectsQuery.ts";
import { AskError, SettleError, useQuestions } from "../data/useQuestions.ts";
import { localDay } from "../ui/changelog.ts";
import { parseFilter, writeFilter } from "../ui/blueprintList.ts";
import { askErrorText, settleErrorText, settlingKey } from "../ui/questions.ts";
import { ProjectCards } from "../ui/ProjectCards.tsx";
import { ProjectPanel, type PanelSubject } from "../ui/ProjectPanel.tsx";
import type { LiveItem } from "../ui/ProjectParts.tsx";
import type { QuestionsState } from "../ui/QuestionsTab.tsx";
import { DEBT_FILE, ProjectView } from "../ui/ProjectView.tsx";
import { useOpenWorkbench } from "../../workbench/data/useOpenWorkbench.ts";
import { useCliLaunchQuery } from "../../settings/data/useCliLaunchQuery.ts";
import { developedOf, updateSessionOf, usePluginVersionsQuery } from "../../settings/data/usePluginVersionsQuery.ts";
import { devLaunchDefaultsOf } from "../../workbench/ui/devLaunch.ts";
import { newSessionBlock } from "../../settings/ui/settingsForm.ts";
import { parsePrefs, PREFS_KEY } from "../../sessions/ui/newSession.ts";
import { AddProjectFailure, useAddProjectMutation, useFolderBrowser, useFolderCheckQuery, useNewProjectParentQuery } from "../data/useAddProject.ts";
import { addErrorText, folderErrorText, folderNameOf } from "../ui/addProject.ts";
import { useTrustStep } from "../../trust/pages/TrustStep.tsx";
import { AddProjectDialog } from "../ui/AddProjectDialog.tsx";
import { useProjectSetupsQuery, useRemoveSetupMutation, useResumeSetupMutation } from "../data/useProjectSetups.ts";
import { useSeloUpdate } from "../data/useSeloUpdate.ts";
import { ProjectToast, type ToastState } from "../ui/ProjectToast.tsx";
import { seloUpdateView, updateToastOf } from "../ui/seloUpdate.ts";
import { resumeErrorText, setupIdOf, setupOf, setupsByProject, unlistedSetups, type ProjectSetup } from "../ui/projectSetup.ts";
import { SetupCard } from "../ui/SetupCard.tsx";
import { cliStateOf } from "../ui/prerequisites.ts";
import { usePrerequisites } from "../data/usePrerequisites.ts";
import { ProjectSettingsWindow } from "./ProjectSettingsWindow.tsx";
import { ProjectSetupWindow } from "./ProjectSetupWindow.tsx";
import styles from "./ProjectsPage.module.css";

const PANEL_WIDTH_KEY = "selo-ops/projects/panel-width";

// What the panel shows for a path of the project: one of its blueprints or sheets, or its debt; the ideas open the
// Dashboard Projet (projects FR-10).
function subjectOf(project: ProjectOverview, path: string): PanelSubject | null {
  const blueprint = project.blueprints.find((b) => b.file === path);
  if (blueprint) return { kind: "blueprint", blueprint };
  const sheet = project.sheets.find((s) => s.file === path);
  if (sheet) return { kind: "sheet", sheet, touching: blueprintsTouching(project.blueprints, sheet) };
  if (path === DEBT_FILE) return { kind: "debt", title: t("projects.specs.debt") };
  return null;
}

// projects FR-01 to FR-18: the cards of the projects, or one project's view; its files in the side panel.
export function ProjectsPage() {
  const query = useProjectsQuery();
  // projects FR-05, FR-32, FR-40: the developed selo plugins (`project` BR-38), the same cache as « Réglages ».
  const pluginVersions = usePluginVersionsQuery();
  const developed = { flow: developedOf(pluginVersions.data, "selo-flow"), feed: developedOf(pluginVersions.data, "selo-feed") };
  const sessionsQuery = useSessionsQuery();
  const now = useNow(1000);
  const [params, setParams] = useSearchParams();
  const projectId = params.get("project");
  const path = params.get("file");
  // projects FR-19, FR-25: the questions on the whole project, or on all its specs, in the panel.
  const askParam = params.get("ask");
  const askScope = askParam === "project" || askParam === "specs" ? askParam : null;
  const isAsking = askScope !== null;
  // projects FR-24: the filters of the blueprints' list.
  const blueprintFilter = parseFilter(params);
  // projects FR-30, FR-31: « Réglages du projet » of a project, over the cards or a project's view.
  const settingsId = params.get("settings");
  // projects FR-45: the guide of an add, over whatever the page shows.
  const setupId = params.get("setup");
  const navigate = useNavigate();

  const openWorkbench = useOpenWorkbench();
  const [panelWidth, setPanelWidth] = useState(() => parsePanelWidth(readStored(PANEL_WIDTH_KEY)));
  const [isResizing, setResizing] = useState(false);
  const { isFullscreen, enter: enterFullscreen, leave: leaveFullscreen } = usePageFullscreen();
  const [toast, setToast] = useState<ToastState | null>(null);
  const appRef = useRef<HTMLDivElement>(null);

  const projects = useMemo(() => sortProjects(query.data?.projects ?? []), [query.data]);
  const project = projectId === null ? null : (projects.find((p) => p.id === projectId) ?? null);
  const settingsProject = settingsId === null ? null : (projects.find((p) => p.id === settingsId) ?? null);
  const setups = useProjectSetupsQuery();
  const guided = setupOf(setups.data ?? [], setupId);
  const subject: PanelSubject | null = project && askScope !== null ? { kind: "ask", scope: askScope, title: t(askScope === "specs" ? "projects.ask.specsTitle" : "projects.ask.title") } : project && path ? subjectOf(project, path) : null;
  const isPanelOpen = subject !== null;
  const isFilePanel = subject !== null && subject.kind !== "ask";
  const changelog = useProjectChangelogQuery(project?.id ?? null);
  const changelogLinks = useChangelogLinksQuery(project?.id ?? null, changelog.data);
  const file = useProjectFileQuery(isFilePanel ? (project?.id ?? null) : null, isFilePanel ? path : null);
  const detailed = subject?.kind === "blueprint" ? [subject.blueprint] : subject?.kind === "sheet" ? subject.touching : [];
  const details = useBlueprintDetails(project?.id ?? null, detailed.map((b) => b.name));
  // projects FR-19 to FR-22: a blueprint's or a sheet's questions, or the project's; the ideas and the debt have none.
  const hasQuestions = subject !== null && (subject.kind === "ask" || subject.kind === "blueprint" || subject.kind === "sheet");
  const questionsOf = useQuestions(hasQuestions ? (project?.id ?? null) : null, subject?.kind === "ask" ? { kind: subject.scope } : { path: path ?? "" });
  // sessions-live FR-131, `workbench` FR-53: the presets of a « Développement »'s « Oui » menu.
  const cliLaunch = useCliLaunchQuery();
  const questions: QuestionsState | null = hasQuestions
    ? {
        questions: questionsOf.query.data ?? null,
        isPending: questionsOf.query.isPending,
        error: questionsOf.query.isError ? questionsOf.query.error.message : null,
        isAsking: questionsOf.ask.isPending,
        askError: questionsOf.ask.isError ? askErrorText(questionsOf.ask.error instanceof AskError && questionsOf.ask.error.status < 500 ? questionsOf.ask.error.status : null, questionsOf.ask.error instanceof AskError ? questionsOf.ask.error.code : null) : null,
        isDeleting: questionsOf.remove.isPending,
        deleteError: questionsOf.remove.isError ? t("projects.questions.deleteError", { message: questionsOf.remove.error.message || t("projects.page.errorUnknown") }) : null,
        onAsk: (body) =>
          questionsOf.ask.mutateAsync(body).then(
            () => true,
            () => false,
          ),
        onDelete: (id) =>
          questionsOf.remove.mutateAsync(id).then(
            () => true,
            () => false,
          ),
        // sessions-live FR-131: a refused « Oui » says why in a toast.
        proposals: {
          project: project?.name ?? "",
          settling: questionsOf.settle.isPending ? settlingKey(questionsOf.settle.variables.id, questionsOf.settle.variables.index) : null,
          launchDefaults: devLaunchDefaultsOf(cliLaunch.data),
          onSettle: (q, index, isAccepted, launch) =>
            questionsOf.settle.mutate(
              { id: q.id, index, isAccepted, launch },
              {
                onError: (error) => {
                  toastId.current += 1;
                  setToast({ id: toastId.current, title: settleErrorText(error instanceof SettleError ? error.code : null, project?.name ?? ""), tone: "warn" });
                },
              },
            ),
        },
      }
    : null;

  const sessionsById = useMemo(() => new Map((sessionsQuery.data?.sessions ?? []).map((s) => [s.id, s])), [sessionsQuery.data]);
  const liveOf = useCallback(
    (ids: string[]): LiveItem[] =>
      ids.flatMap((id) => {
        const s = sessionsById.get(id);
        // A closed session is no longer live: left out.
        return s && isOpen(s) ? [{ id, tone: toneOf(s), text: s.title }] : [];
      }),
    [sessionsById],
  );
  const ageOf = (iso: string) => age(now - Date.parse(iso));

  // `replace` for a change that should not stack up in the history, such as each key typed in a search.
  const setAddress = useCallback(
    (patch: Record<string, string | null>, { replace = false }: { replace?: boolean } = {}) =>
      setParams(
        (p) => {
          const next = new URLSearchParams(p);
          for (const [key, value] of Object.entries(patch)) {
            if (value === null) next.delete(key);
            else next.set(key, value);
          }
          return next;
        },
        { replace },
      ),
    [setParams],
  );

  // projects FR-30: an address of before the window, `section=settings` on a project's view, opens it.
  useEffect(() => {
    if (params.get("section") === "settings" && projectId !== null) setAddress({ section: null, settings: projectId }, { replace: true });
  }, [params, projectId, setAddress]);

  // projects FR-45: an add no longer followed closes its guide; one whose read failed, or is under way, is not known gone.
  const isSetupGone = setupId !== null && guided === null && setups.isSuccess && !setups.isFetching;
  useEffect(() => {
    if (isSetupGone) setAddress({ setup: null }, { replace: true });
  }, [isSetupGone, setAddress]);

  const closePanel = useCallback(() => {
    leaveFullscreen();
    setAddress({ file: null, ask: null });
  }, [setAddress, leaveFullscreen]);

  // projects FR-10: Échap leaves the full screen first, then closes the panel.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The Dashboard Projet's window (`workbench` FR-01), « Réglages du projet » (FR-31) and an add's guide (FR-45) hold
      // Échap while open; a `settings` or `setup` id that names nothing opens no window and holds nothing.
      if (e.key !== "Escape" || params.has("atelier") || settingsProject !== null || guided !== null) return;
      // A window outside the page's state (the shell's trust step, app FR-47).
      if (document.querySelector("dialog:modal")) return;
      if (isFullscreen) leaveFullscreen();
      else if (path !== null || isAsking) closePanel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isFullscreen, leaveFullscreen, path, isAsking, closePanel, params, settingsProject, guided]);

  // sessions-live FR-27, for this page's panel: its own remembered width.
  const updateWidth = (width: number | null) => {
    setPanelWidth(width);
    writeStored(PANEL_WIDTH_KEY, width);
  };
  const panelResize: DrawerResize = {
    label: t("projects.panel.resize"),
    min: MIN_PANEL_WIDTH,
    max: clampPanelWidth(Number.POSITIVE_INFINITY, window.innerWidth),
    step: PANEL_WIDTH_STEP,
    onResize: (width) => {
      appRef.current?.style.setProperty("--drawer-chosen-w", `${clampPanelWidth(width, window.innerWidth)}px`);
      setResizing(true);
    },
    onResizeEnd: (width) => {
      setResizing(false);
      updateWidth(clampPanelWidth(width, window.innerWidth));
    },
    onReset: () => {
      setResizing(false);
      updateWidth(null);
    },
  };

  const toastId = useRef(0);
  const copy = async (prompt: string) => {
    toastId.current += 1;
    const isCopied = await copyText(prompt);
    setToast(
      isCopied
        ? { id: toastId.current, title: t("projects.toast.copied"), hint: t("projects.toast.copiedHint") }
        : { id: toastId.current, title: t("projects.toast.copyBlocked"), hint: prompt, tone: "warn" },
    );
  };

  // projects FR-28, FR-29: « Ajouter un projet », its folder read once typed.
  const [isAdding, setAdding] = useState(false);
  const [checkPath, setCheckPath] = useState<string | null>(null);
  const folderCheck = useFolderCheckQuery(isAdding ? checkPath : null);
  const newProjectParent = useNewProjectParentQuery(isAdding);
  const browser = useFolderBrowser();
  const addProject = useAddProjectMutation();
  const { isAsking: isTrustAsked } = useTrustStep();
  const cliBlock = newSessionBlock(cliLaunch.data, cliLaunch.isError || cliLaunch.failureCount > 0);
  const failureText = (error: Error) => addErrorText(error instanceof AddProjectFailure ? error.code : null, error.message);
  const prerequisites = usePrerequisites({
    isOpen: isAdding,
    path: checkPath,
    cli: cliStateOf(cliLaunch.data !== undefined, cliBlock),
    refusedGit: addProject.error instanceof AddProjectFailure ? addProject.error.git : null,
    onAct: () => {
      if (!addProject.isPending) addProject.reset();
    },
  });
  const openAdd = () => {
    addProject.reset();
    setCheckPath(null);
    setAdding(true);
  };
  const closeAdd = () => {
    if (addProject.isPending) return;
    browser.close();
    setAdding(false);
  };
  const add = (body: Parameters<typeof addProject.mutate>[0]) => {
    // The guide's id is made from the path as the API reads it (`..`, a doubled separator).
    const folder = (body.path === checkPath ? folderCheck.data?.path : undefined) ?? body.path;
    addProject.mutate(
      // sessions-live FR-61: « Mode auto » as the « Nouvelle session » window last remembered it.
      { ...body, isAutoMode: parsePrefs(readStored(PREFS_KEY)).isAutoMode },
      {
        // projects FR-29: the add's guide takes the window's place.
        onSuccess: (added) => {
          setAdding(false);
          setAddress({ setup: added.setupId });
        },
        // app FR-47: « Annuler » on the trust step: the folder is kept and followed, its guide waiting at « Confiance ».
        onError: (error) => {
          if (!(error instanceof AddProjectFailure) || error.code !== "folder_not_trusted") return;
          setAdding(false);
          setAddress({ setup: setupIdOf(folder) });
        },
      },
    );
  };
  // projects FR-47: the cards of the adds not listed yet, « Reprendre » and « Retirer » on them.
  const resume = useResumeSetupMutation();
  const removeSetup = useRemoveSetupMutation();
  const [removing, setRemoving] = useState<ProjectSetup | null>(null);
  const cliOff = cliBlock && t(`sessions.new.${cliBlock}`);
  const resumeSetup = (id: string) =>
    resume.mutate(id, {
      onError: (error) => {
        toastId.current += 1;
        setToast({ id: toastId.current, title: resumeErrorText(error instanceof AddProjectFailure ? error.code : null, error.message), tone: "warn" });
      },
    });
  const unlisted = unlistedSetups(setups.data ?? [], projects);
  const unfinished = setupsByProject(setups.data ?? []);
  // projects FR-41: a card's « Mettre à jour ».
  const updates = useSeloUpdate();
  const update = (p: ProjectOverview) =>
    void updates.start(p.id).then((outcome) => {
      toastId.current += 1;
      setToast({ id: toastId.current, ...updateToastOf(p.name, outcome) });
    });
  const addButton = (
    <Button size="sm" onClick={openAdd}>
      <PlusIcon />
      {t("projects.add.open")}
    </Button>
  );

  const counts = pageCounts(projects);
  const updatedSeconds = query.dataUpdatedAt ? Math.max(0, Math.floor((now - query.dataUpdatedAt) / 1000)) : null;
  const isOnlyPanel = isPanelOpen && isFullscreen;
  useHiddenAppHeader(isOnlyPanel);
  const errorText = query.error?.message || t("projects.page.errorUnknown");
  const toastNode = toast && (
    <ProjectToast key={toast.id} toast={toast} onOpenSession={(id) => void navigate(`/?session=${encodeURIComponent(id)}`)} onClose={() => setToast(null)} />
  );

  return (
    <div
      ref={appRef}
      className={`${styles.app} ${isPanelOpen ? styles.withPanel : ""} ${isOnlyPanel ? styles.fullscreen : ""} ${panelWidth !== null || isResizing ? styles.sized : ""} ${isResizing ? styles.resizing : ""}`}
      style={panelWidth !== null ? ({ "--drawer-chosen-w": `${panelWidth}px` } as CSSProperties) : undefined}
    >
      {!isOnlyPanel && (
        <div className={styles.top}>
          <div className={styles.brand}>
            <PageTitle>{t("projects.page.title")}</PageTitle>
            {query.data && (
              <p className={styles.sub}>
                {tn("projects.subtitle.projects", counts.projects)} · {tn("projects.subtitle.open", counts.open)} ·{" "}
                <b>{t("projects.subtitle.building", { count: counts.building })}</b>
              </p>
            )}
          </div>
          <span className={styles.grow} />
          {addButton}
          {updatedSeconds !== null && (
            <span className={styles.updated}>
              <span className={query.isFetching ? styles.spin : ""}>
                <RefreshIcon />
              </span>
              {t("projects.updated.text", { seconds: updatedSeconds })}
            </span>
          )}
        </div>
      )}
      <div className={styles.body}>
        <main className={styles.content}>
          {query.isPending ? (
            <LoadingState>{t("projects.page.loading")}</LoadingState>
          ) : query.isError && !query.data ? (
            <div className={styles.error}>
              <ErrorMessage>{t("projects.page.error", { message: errorText })}</ErrorMessage>
              <Button size="sm" onClick={() => void query.refetch()}>
                {t("projects.page.retry")}
              </Button>
            </div>
          ) : (
            <>
              {query.isError && <ErrorMessage>{t("projects.page.refreshError", { message: errorText })}</ErrorMessage>}
              {projectId !== null ? (
                project ? (
                  <ProjectView
                    project={project}
                    developed={developed}
                    openPath={isPanelOpen ? path : null}
                    changelog={{ isPending: changelog.isPending, error: changelog.isError ? changelog.error.message : null, text: changelog.data ?? null, links: changelogLinks.data ?? [] }}
                    today={localDay(now)}
                    liveOf={liveOf}
                    ageOf={ageOf}
                    filter={blueprintFilter}
                    onFilter={(f) => setAddress(writeFilter(f), { replace: true })}
                    onBack={() => setAddress({ project: null, file: null, ask: null, q: null, sheets: null, section: null })}
                    onOpenFile={(p) => setAddress({ file: p, ask: null })}
                    onAsk={() => setAddress({ file: null, ask: "project" })}
                    onAskSpecs={() => setAddress({ file: null, ask: "specs" })}
                    onCopy={(prompt) => void copy(prompt)}
                    onOpenWorkbench={(tab, pr) => openWorkbench(project.id, tab, undefined, pr)}
                    onOpenSettings={() => setAddress({ settings: project.id })}
                  />
                ) : (
                  <>
                    <Button size="sm" onClick={() => setAddress({ project: null, file: null, ask: null, q: null, sheets: null, section: null })}>
                      ← {t("projects.view.back")}
                    </Button>
                    <EmptyState>{t("projects.empty.notFound")}</EmptyState>
                  </>
                )
              ) : (
                <>
                  {setups.isError && <ErrorMessage>{t("projects.setup.readFailed", { message: setups.error.message || t("projects.page.errorUnknown") })}</ErrorMessage>}
                  {projects.length + unlisted.length > 0 && (
                    <ProjectCards
                      projects={projects}
                      developedFlow={developed.flow}
                      liveOf={(p) => liveOf(p.sessionIds)}
                      updateOf={(p) => seloUpdateView({ sessionId: updateSessionOf(pluginVersions.data, p.id), isStarting: updates.starting.has(p.id), block: cliBlock })}
                      lead={unlisted.map((s) => (
                        <SetupCard
                          key={s.id}
                          setup={s}
                          off={cliOff}
                          isResuming={resume.resuming.has(s.id)}
                          onOpen={() => setAddress({ setup: s.id })}
                          onResume={() => resumeSetup(s.id)}
                          onRemove={() => {
                            removeSetup.reset();
                            setRemoving(s);
                          }}
                        />
                      ))}
                      isAddOpen={(p) => unfinished.has(p.id)}
                      onOpen={(id) => setAddress({ project: id, file: null, ask: null, q: null, sheets: null, section: null })}
                      onOpenSettings={(id) => setAddress({ settings: id })}
                      onUpdate={update}
                      onFinishAdd={(p) => setAddress({ setup: unfinished.get(p.id)?.id ?? null })}
                    />
                  )}
                  {projects.length === 0 && (
                    <div className={styles.empty}>
                      <EmptyState>{t("projects.empty.none")}</EmptyState>
                      {addButton}
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </main>
        <Drawer isOpen={isPanelOpen} label={t("projects.panel.label")} resize={isFullscreen ? undefined : panelResize}>
          {subject && (
            <ProjectPanel
              key={subject.kind === "ask" ? `ask-${subject.scope}` : path}
              subject={subject}
              file={{ isPending: file.isPending, error: file.isError ? file.error.message : null, text: file.data?.text ?? null }}
              details={details}
              questions={questions}
              now={now}
              age={age}
              liveOf={liveOf}
              ageOf={ageOf}
              isFullscreen={isFullscreen}
              onClose={closePanel}
              onToggleFullscreen={isFullscreen ? leaveFullscreen : enterFullscreen}
              onCopy={(prompt) => void copy(prompt)}
            />
          )}
        </Drawer>
      </div>
      {!settingsProject && toastNode}
      {settingsProject && <ProjectSettingsWindow key={settingsProject.id} project={settingsProject} onClose={() => setAddress({ settings: null })} />}
      {guided && <ProjectSetupWindow key={guided.id} setup={guided} off={cliOff} onClose={() => setAddress({ setup: null })} />}
      {removing && (
        <ConfirmDialog
          isOpen
          title={t("projects.setup.remove.title", { folder: folderNameOf(removing.folder) })}
          message={t("projects.setup.remove.message")}
          confirmLabel={t("projects.setup.remove.confirm")}
          cancelLabel={t("projects.setup.remove.cancel")}
          isPending={removeSetup.isPending}
          error={removeSetup.isError ? t("projects.setup.removeFailed", { message: removeSetup.error.message || t("projects.page.errorUnknown") }) : null}
          onConfirm={() => removeSetup.mutate(removing.id, { onSuccess: () => setRemoving(null) })}
          onCancel={() => setRemoving(null)}
        />
      )}
      {isAdding && (
        <AddProjectDialog
          folder={{
            path: checkPath,
            kind: folderCheck.data?.kind,
            isInRepo: folderCheck.data?.isInRepo ?? false,
            isChecking: folderCheck.isFetching,
            error: folderCheck.isError ? failureText(folderCheck.error) : null,
          }}
          proposedParent={newProjectParent.data}
          browsing={{ ...browser, error: browser.error && folderErrorText(browser.error instanceof AddProjectFailure ? browser.error.code : null, browser.error.message) }}
          isPending={addProject.isPending}
          isHidden={addProject.isPending && isTrustAsked}
          error={addProject.isError ? failureText(addProject.error) : null}
          onCheck={setCheckPath}
          onEdit={addProject.reset}
          onAdd={add}
          onClose={closeAdd}
          prerequisites={prerequisites}
        />
      )}
    </div>
  );
}
