import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type CSSProperties } from "react";
import { useSearchParams } from "react-router";
import { useHiddenAppHeader } from "../../../shared/lib/appHeader.ts";
import { useSessionFlags } from "../data/useSessionFlags.ts";
import { copyText } from "../../../shared/lib/clipboard.ts";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { readStored, writeStored } from "../../../shared/lib/storage.ts";
import { useNow } from "../../../shared/lib/useNow.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog.tsx";
import { Drawer, type DrawerResize } from "../../../shared/ui/Drawer.tsx";
import { EmptyState } from "../../../shared/ui/EmptyState.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { OpenIcon } from "../../../shared/ui/icons.tsx";
import { Toast, type ToastTone } from "../../../shared/ui/Toast.tsx";
import {
  archivedSessions,
  closedSessions,
  countsOf,
  groupSessions,
  isLaunch,
  isOpen,
  openCountByProject,
  type Block,
  type Bucket,
  type Filters,
  type Grouping,
  type Project,
  type Session,
} from "../data/sessionView.ts";
import { useArchiveSessionMutation } from "../data/useArchiveSessionMutation.ts";
import { useArchiveSessionsMutation } from "../data/useArchiveSessionsMutation.ts";
import { useSessionsQuery } from "../data/useSessionsQuery.ts";
import { useFileDiffQuery } from "../data/useFileDiffQuery.ts";
import { useConversationQuery } from "../data/useConversationQuery.ts";
import { useFileSummaryQuery } from "../data/useFileSummaryQuery.ts";
import { useScreenQuery } from "../data/useScreenQuery.ts";
import { useSessionTrailsQuery } from "../data/useSessionTrailsQuery.ts";
import { FilesWindow } from "../ui/FilesWindow.tsx";
import { useSaveNoteMutation } from "../data/useSaveNoteMutation.ts";
import { useStopSessionMutation } from "../data/useStopSessionMutation.ts";
import { useReplySessionMutation } from "../data/useReplySessionMutation.ts";
import { useAnswerWaitMutation, type WaitAnswerBody } from "../data/useAnswerWaitMutation.ts";
import { isResolvedCode, sentOutcomeOf, type WaitOutcome } from "../ui/waits.ts";
import type { WaitAnswers } from "../ui/WaitList.tsx";
import { replyErrorText, replyOptions } from "../ui/reply.ts";
import { useUnarchiveSessionMutation } from "../data/useUnarchiveSessionMutation.ts";
import { useProjectsQuery } from "../../projects/data/useProjectsQuery.ts";
import { BlockedCommand } from "../ui/BlockedCommand.tsx";
import { NewSessionDialog } from "../ui/NewSessionDialog.tsx";
import { LaunchFailure, useLaunchSessionMutation } from "../data/useLaunchSessionMutation.ts";
import { useCliLaunchQuery } from "../../settings/data/useCliLaunchQuery.ts";
import { isCliLaunchOn } from "../../settings/ui/settingsForm.ts";
import { PREFS_KEY, launchErrorKey, nextLaunchOf, parsePrefs, type LaunchRequest, type NewSessionPrefs } from "../ui/newSession.ts";
import { NextStartFacts } from "../ui/NextAction.tsx";
import { SessionCards } from "../ui/SessionCards.tsx";
import { parseFoldedSections, toggleSection, type FoldedSections } from "../ui/detailSections.ts";
import { SessionDetail } from "../ui/SessionDetail.tsx";
import { NoteDialog } from "../ui/NoteDialog.tsx";
import { NoteText } from "../ui/SessionBits.tsx";
import { ArchivedToggle, ClosedHeader, ProjectHeader, SessionGroup, StatusHeader } from "../ui/SessionGroup.tsx";
import { SessionList, type SessionActions } from "../ui/SessionList.tsx";
import { SelectionBar } from "../ui/SelectionBar.tsx";
import { SessionsHeader } from "../ui/SessionsHeader.tsx";
import { SettingsBar, type View } from "../ui/SettingsBar.tsx";
import { ZenStrip, type ZenPill } from "../ui/ZenStrip.tsx";
import { MIN_PANEL_WIDTH, PANEL_WIDTH_STEP, clampPanelWidth, parsePanelWidth } from "../ui/panelWidth.ts";
import { actionErrorText, archiveConfirmOf, bulkArchiveConfirmOf, metaWidth, nextCommand, nextCommands, openLinkOf, outdatedIdsOf, pluginsText, requestText, resumeCommand, stopConfirmOf, workLabel, type Confirm, type NextCommand } from "../ui/sessionText.ts";
import { ActionFailure } from "../data/actionFailure.ts";
import { buildFileTree, orderedFiles } from "../ui/fileTree.ts";
import styles from "./SessionsLivePage.module.css";

// sessions-live FR-08, FR-27, FR-31 and FR-58: the view, the grouping, the detail's width, its folded sections and the
// zen mode are remembered in the browser.
const SETTINGS_KEY = "selo-ops/sessions-live/settings";
interface Settings {
  view: View;
  grouping: Grouping;
  panelWidth: number | null;
  foldedSections: FoldedSections;
  // The unchecked projects, not the checked ones: a project that appears later shows by default.
  hiddenProjectIds: string[];
  isZen: boolean;
}

function readSettings(): Settings {
  const raw = readStored(SETTINGS_KEY);
  const o = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  return {
    view: o.view === "cards" ? "cards" : "list",
    grouping: o.grouping === "status" || o.grouping === "none" ? o.grouping : "project",
    panelWidth: parsePanelWidth(o.panelWidth),
    foldedSections: parseFoldedSections(o.foldedSections),
    hiddenProjectIds: Array.isArray(o.hiddenProjectIds) ? o.hiddenProjectIds.filter((id): id is string => typeof id === "string") : [],
    isZen: o.isZen === true,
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

// sessions-live FR-20: a link click, not a page navigation, so a browser with no handler for `claude://`
// keeps the dashboard.
function openLink(link: string) {
  const anchor = document.createElement("a");
  anchor.href = link;
  anchor.click();
}

export function SessionsLivePage() {
  const query = useSessionsQuery();
  const flags = useSessionFlags();
  const archive = useArchiveSessionMutation();
  const archiveMany = useArchiveSessionsMutation();
  const stop = useStopSessionMutation();
  const reply = useReplySessionMutation();
  const answerWait = useAnswerWaitMutation();
  // sessions-live FR-75: what became of each wait answered here, by its stamp, until it goes.
  const [waitOutcomes, setWaitOutcomes] = useState<ReadonlyMap<string, WaitOutcome>>(new Map());
  const unarchive = useUnarchiveSessionMutation();
  const saveNote = useSaveNoteMutation();
  const now = useNow(1000);
  const [params, setParams] = useSearchParams();
  const selectedId = params.get("session");

  const [settings, setSettings] = useState(readSettings);
  const [isProjectsOpen, setProjectsOpen] = useState(false);
  const [showClosed, setShowClosed] = useState(false);
  const [search, setSearch] = useState("");
  const [isArchivedOpen, setArchivedOpen] = useState(false);
  const [nextShown, setNextShown] = useState<Set<string>>(() => new Set());
  const [toast, setToast] = useState<ToastState | null>(null);
  // sessions-live FR-22, FR-64, FR-65: the session whose archive or stop waits for the person's confirmation, with its words.
  const [asked, setAsked] = useState<{ kind: "archive" | "stop"; session: Session; confirm: Confirm } | null>(null);
  // sessions-live FR-78: the sessions picked in selection mode; null out of it.
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  // sessions-live FR-79: the selection whose archive waits for its confirmation, as it was when asked.
  const [bulkAsked, setBulkAsked] = useState<{ confirm: Confirm; sessions: Session[] } | null>(null);
  // sessions-live FR-40: the session whose note is being written.
  const [noteFor, setNoteFor] = useState<Session | null>(null);
  // sessions-live FR-43: the « Nouvelle session » window, open on the project holding this folder (null: the first).
  const [newSession, setNewSession] = useState<{ folder: string | null } | null>(null);
  // sessions-live FR-66: the « Action suivante » whose start waits for its confirmation, as it was when it opened.
  const [nextStart, setNextStart] = useState<{ folder: string; step: NextCommand; prefs: NewSessionPrefs } | null>(null);
  const projectsQuery = useProjectsQuery({ enabled: newSession !== null || nextStart !== null });
  // sessions-live FR-60: the « Nouvelle session » buttons wait on « Lancer les sessions en CLI ».
  const isNewSessionOff = !isCliLaunchOn(useCliLaunchQuery().data);
  const launch = useLaunchSessionMutation();
  // sessions-live FR-55: the « Fichiers modifiés » window, open on a session, and the file it shows (null: none).
  const [filesOpen, setFilesOpen] = useState<{ sessionId: string; file: string | null; isFromExplorer: boolean } | null>(null);
  const isDialogOpen = noteFor !== null || asked !== null || bulkAsked !== null || newSession !== null || nextStart !== null || (filesOpen !== null && filesOpen.sessionId === selectedId);

  const [isResizing, setResizing] = useState(false);
  // sessions-live FR-37: the detail alone on the screen, header and settings hidden, the browser in full screen
  // when it allows it; not remembered.
  const [isFullscreen, setFullscreen] = useState(false);

  const updateSettings = (patch: Partial<Settings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    writeStored(SETTINGS_KEY, next);
  };

  // sessions-live FR-58: the zen mode hides the app's header, the page's header and its settings bar.
  useHiddenAppHeader(settings.isZen);
  const toggleZen = () => {
    setProjectsOpen(false);
    updateSettings({ isZen: !settings.isZen });
  };

  // sessions-live FR-27: while the edge moves, the width goes straight to the page's style (no re-render
  // of the list per pixel); once it stops, it becomes a setting, stored. A double click goes back to the default.
  const appRef = useRef<HTMLDivElement>(null);
  const panelResize: DrawerResize = {
    label: t("sessions.detail.resize"),
    min: MIN_PANEL_WIDTH,
    max: clampPanelWidth(Number.POSITIVE_INFINITY, window.innerWidth),
    step: PANEL_WIDTH_STEP,
    onResize: (width) => {
      appRef.current?.style.setProperty("--drawer-chosen-w", `${clampPanelWidth(width, window.innerWidth)}px`);
      setResizing(true);
    },
    onResizeEnd: (width) => {
      setResizing(false);
      updateSettings({ panelWidth: clampPanelWidth(width, window.innerWidth) });
    },
    onReset: () => {
      setResizing(false);
      updateSettings({ panelWidth: null });
    },
  };

  const sessions = useMemo(() => query.data?.sessions ?? [], [query.data]);
  const projects = useMemo(() => query.data?.projects ?? [], [query.data]);
  const projectsById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const projectName = useCallback((id: string) => projectsById.get(id)?.name ?? id, [projectsById]);
  const selected = sessions.find((s) => s.id === selectedId) ?? null;
  // sessions-live FR-54, FR-55: git is read for the files once their section is unfolded or their window open
  // (`session` BR-01); FR-51: the diff of the file the window shows.
  const filesWindow = filesOpen !== null && filesOpen.sessionId === selected?.id ? filesOpen : null;
  // Another session shown, or none: the window closed with the one it was open on, never shown again on Forward.
  if (filesOpen !== null && filesOpen.sessionId !== selectedId) setFilesOpen(null);
  const isFilesUnfolded = !settings.foldedSections[isFullscreen ? "fullscreen" : "panel"].includes("files");
  const fileSummary = useFileSummaryQuery(
    selected?.id ?? "",
    selected !== null && !selected.isOutsideSelo && selected.touchedFiles.length > 0 && (isFilesUnfolded || filesWindow !== null),
  );
  // sessions-live FR-41: the earlier prompts' history, read while « Déroulé de la session » is unfolded.
  const isTrailUnfolded = !settings.foldedSections[isFullscreen ? "fullscreen" : "panel"].includes("trail");
  const latestRun = selected?.runs[selected.runs.length - 1]?.since ?? "";
  const trails = useSessionTrailsQuery(selected?.id ?? "", latestRun, selected !== null && !selected.isOutsideSelo && selected.runs.length > 1 && isTrailUnfolded);
  const fileDiff = useFileDiffQuery(selected?.id ?? "", filesWindow?.file ?? null);
  // sessions-live FR-68: the transcript is read while « Conversation » is unfolded, never folded.
  const isConversationUnfolded = !settings.foldedSections[isFullscreen ? "fullscreen" : "panel"].includes("conversation");
  // sessions-live FR-77: a launch the export has not seen yet has no conversation to read.
  const conversation = useConversationQuery(selected?.id ?? "", selected !== null && !isLaunch(selected) && isConversationUnfolded);
  // sessions-live FR-76: the screen is read while « Écran » is unfolded, never folded (`session` BR-34).
  const isScreenUnfolded = !settings.foldedSections[isFullscreen ? "fullscreen" : "panel"].includes("screen");
  const screen = useScreenQuery(selected?.id ?? "", selected !== null && selected.hasScreen && isScreenUnfolded);
  const openFiles = (file: string | null) => {
    if (!selected) return;
    setFilesOpen({ sessionId: selected.id, file: file ?? orderedFiles(buildFileTree(selected.touchedFiles))[0] ?? null, isFromExplorer: file === null });
    // A fresh read each time the window opens.
    if (fileSummary.data) void fileSummary.refetch();
  };

  const closeDetail = useCallback(() => {
    setFullscreen(false);
    setParams((p) => {
      const next = new URLSearchParams(p);
      next.delete("session");
      return next;
    });
  }, [setParams]);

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

  // Échap closes the projects' list first, then leaves the full screen, then closes the detail, then leaves selection mode; an open dialog
  // takes it for itself.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || isDialogOpen) return;
      if (isProjectsOpen) setProjectsOpen(false);
      else if (isFullscreen) setFullscreen(false);
      else if (selectedId) closeDetail();
      else if (!archiveMany.isPending) setPicked(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isProjectsOpen, isFullscreen, selectedId, closeDetail, isDialogOpen, archiveMany.isPending]);

  // sessions-live FR-58: Z switches the zen mode, outside a text field and with no window open.
  const onZenKey = useEffectEvent(toggleZen);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Not in the detail's full screen, where nothing would show the change.
      if ((e.key !== "z" && e.key !== "Z") || e.ctrlKey || e.metaKey || e.altKey || e.repeat || isDialogOpen || isFullscreen) return;
      if (document.querySelector("dialog[open]")) return;
      const target = e.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select"))) return;
      e.preventDefault();
      onZenKey();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isDialogOpen, isFullscreen]);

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
  const errorText = (error: Error) => (error instanceof ActionFailure ? actionErrorText(error.code, error.message) : error.message || t("sessions.toast.failedUnknown"));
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
  const busyId = stop.isPending ? stop.variables : archive.isPending ? archive.variables : null;

  // sessions-live FR-71, FR-72: « Répondre » while the CLI mode is on, on a session the API says takes a reply (not
  // the run a reply already went to); one reply at a time on the page, so each sent one gets its toast.
  const replyOf = (s: Session) => {
    if (isNewSessionOff || !s.canReply) return null;
    const isOwn = reply.variables?.id === s.id;
    return {
      options: replyOptions(s),
      isPending: reply.isPending,
      error: reply.isError && isOwn ? (reply.error instanceof ActionFailure ? replyErrorText(reply.error.code, reply.error.message) : errorText(reply.error)) : null,
      onSend: (prompt: string, onSent: () => void) =>
        reply.mutate(
          { id: s.id, prompt, runId: s.runId },
          {
            onSuccess: () => {
              onSent();
              showToast({ title: t("sessions.toast.replied"), hint: t("sessions.toast.repliedHint") });
            },
          },
        ),
    };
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
      onSend: (stamp: string, body: WaitAnswerBody) => {
        const settle = (outcome: WaitOutcome) => setWaitOutcomes((outcomes) => new Map(outcomes).set(stamp, outcome));
        answerWait.mutate(
          { id: s.id, stamp, body },
          {
            onSuccess: () => {
              const outcome = sentOutcomeOf(body);
              settle(outcome);
              showToast(
                outcome === "released"
                  ? { title: t("sessions.toast.released"), hint: t("sessions.toast.releasedHint") }
                  : { title: t("sessions.toast.replied"), hint: t("sessions.toast.repliedHint") },
              );
            },
            onError: (error) => {
              if (error instanceof ActionFailure && isResolvedCode(error.code)) settle("resolved");
            },
          },
        );
      },
    };
  };

  const togglePicked = (id: string) =>
    setPicked((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const actions: SessionActions = {
    onOpen: (id) => {
      // sessions-live FR-78: in selection mode, a session that can be archived is picked, not opened.
      if (picked !== null && sessions.some((s) => s.id === id && s.canArchive)) return togglePicked(id);
      setProjectsOpen(false);
      setParams((p) => {
        const next = new URLSearchParams(p);
        next.set("session", id);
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
    // sessions-live FR-66: only while « Lancer les sessions en CLI » is on; the list's click copies otherwise (FR-21).
    onStartNext: isNewSessionOff
      ? undefined
      : (s, command) => {
          const steps = nextCommands(s);
          const step = steps.find((n) => n.command === command) ?? steps[0];
          if (!step) return;
          launch.reset();
          setNextStart({ folder: s.folder, step, prefs: parsePrefs(readStored(PREFS_KEY)) });
        },
    onStop: (s) => {
      // sessions-live FR-64: a session that works or waits on the person asks first.
      const confirm = stopConfirmOf(s);
      if (confirm === null) stopNow(s);
      else ask({ kind: "stop", session: s, confirm });
    },
    onArchive: (s) => {
      // sessions-live FR-22, FR-65: a finished session archives at once (a CLI one stopped first), unless it holds a
      // note or is flagged.
      const confirm = archiveConfirmOf(s, flags.isFlagged(s.id));
      if (confirm === null) archiveNow(s.id);
      else ask({ kind: "archive", session: s, confirm });
    },
    onUnarchive: (id) =>
      unarchive.mutate(id, { onSuccess: () => showToast({ title: t("sessions.toast.unarchived"), hint: t("sessions.toast.unarchivedHint") }), onError: failed }),
    onEditNote: (s) => {
      saveNote.reset();
      setNoteFor(s);
    },
    flags,
    busyId,
  };

  // The checked projects; null while none is unchecked (every project, the ones to come included).
  const hidden = new Set(settings.hiddenProjectIds);
  const projectIds = projects.some((p) => hidden.has(p.id)) ? new Set(projects.filter((p) => !hidden.has(p.id)).map((p) => p.id)) : null;

  const toggleProject = (id: string) => {
    const next = new Set(settings.hiddenProjectIds);
    if (!next.delete(id)) next.add(id);
    updateSettings({ hiddenProjectIds: [...next] });
  };

  const filters: Filters = { projectIds, search };
  const counts = query.data ? countsOf(sessions) : null;
  const openByProject = openCountByProject(sessions);
  const outdatedIds = outdatedIdsOf(sessions, query.data?.plugins ?? []);
  const blocks = groupSessions(sessions, settings.grouping, filters, projectsById);
  const closed = closedSessions(sessions, filters, projectsById);
  const closedTotal = sessions.filter((s) => s.isClosed && !s.isArchived).length;
  const archived = archivedSessions(sessions, filters, projectsById);
  const hasArchives = sessions.some((s) => s.isArchived);
  const isList = settings.view === "list";
  const isPanelOpen = selected !== null;
  const shownLists = [...blocks.map((b) => ({ list: b.sessions, showProject: b.kind !== "project" })), { list: closed, showProject: true }, { list: archived, showProject: true }];
  // sessions-live FR-78: only the sessions shown count, so a filter, a search or a refresh never archives one out of sight.
  const pickable = [...blocks.flatMap((b) => b.sessions), ...(showClosed ? closed : [])].filter((s) => s.canArchive);
  const pickedShown = picked === null ? [] : pickable.filter((s) => picked.has(s.id));
  const metaChars = Math.max(0, ...shownLists.flatMap(({ list, showProject }) => list.map((s) => metaWidth(s, showProject ? projectName(s.projectId) : null))));

  const renderSessions = (list: Session[], showProject: boolean) =>
    isList ? (
      <SessionList sessions={list} showProject={showProject} isNarrow={isPanelOpen} metaChars={metaChars} projectName={projectName} now={now} selectedId={selectedId} outdatedIds={outdatedIds} actions={actions} pickedIds={picked} />
    ) : (
      <SessionCards sessions={list} showProject={showProject} projectName={projectName} now={now} selectedId={selectedId} nextShown={nextShown} outdatedIds={outdatedIds} actions={actions} pickedIds={picked} />
    );

  // sessions-live FR-79: all at once (the mutation never rejects: each failure comes back in `failed`); the failed ones
  // stay picked, the mode on, so that they can be tried again.
  const archivePicked = (list: Session[]) =>
    archiveMany.mutate(
      list.map((s) => s.id),
      {
        onSuccess: ({ done, failed: failures }) => {
          setBulkAsked(null);
          const [first] = failures;
          if (!first) {
            setPicked(null);
            showToast({ title: tn("sessions.toast.bulkArchived", done.length), hint: t(done.length === 1 ? "sessions.toast.archivedHint" : "sessions.toast.bulkArchivedHint") });
            return;
          }
          setPicked(new Set(failures.map((f) => f.id)));
          showToast({
            title: t("sessions.toast.bulkPartial", { done: done.length, failed: failures.length }),
            hint: t("sessions.toast.bulkPartialHint", { reason: errorText(first.error) }),
            tone: "danger",
          });
        },
      },
    );
  const onArchivePicked = () => {
    const confirm = bulkArchiveConfirmOf(pickedShown, flags.isFlagged);
    if (confirm === null) archivePicked(pickedShown);
    else setBulkAsked({ confirm, sessions: pickedShown });
  };

  // sessions-live FR-62, FR-66: a session started closes the window or the confirmation; a failed start keeps it open
  // with its error.
  const startSession = ({ project, folder, command, title, isAutoMode }: LaunchRequest) =>
    launch.mutate(
      { projectId: project.id, body: { folder, command, title, isAutoMode } },
      {
        onSuccess: () => {
          setNewSession(null);
          setNextStart(null);
          showToast({ title: t("sessions.toast.launched", { project: project.name }), hint: t("sessions.toast.launchedHint") });
        },
      },
    );
  // sessions-live FR-66: the checkout the « Action suivante » starts in, once the projects are read; null in no project.
  const nextLaunch = nextStart && projectsQuery.data ? nextLaunchOf(nextStart.folder, nextStart.step, projectsQuery.data.projects, nextStart.prefs) : null;
  // Why the last start failed, for the « Nouvelle session » recap and the confirmation alike.
  const launchError = launch.error === null ? null : { code: launch.error instanceof LaunchFailure ? launch.error.code : null, message: launch.error.message };
  // Data first: a failed refetch keeps the projects read before, which still name the checkout.
  const nextStartError = !projectsQuery.data
    ? projectsQuery.isError
      ? projectsQuery.error.message || t("sessions.toast.failedUnknown")
      : null
    : !nextLaunch
      ? t("sessions.nextStart.noProject")
      : launchError
        ? [t(launchErrorKey(launchError.code)), launchError.message].filter(Boolean).join(" ")
        : null;
  const openNewSessionDialog = (folder: string | null) => {
    launch.reset();
    setNewSession({ folder });
  };

  // sessions-live FR-43: the header's button opens on the project of the most recently updated open session; one
  // outside selo has no project the export holds.
  const latestFolder = sessions.filter((s) => isOpen(s) && !s.isOutsideSelo).reduce<Session | null>((latest, s) => (latest === null || s.updatedAt > latest.updatedAt ? s : latest), null)?.folder ?? null;

  const blockHeader = (b: Block, project: Project | undefined) => {
    if (b.kind === "project" && project) {
      // sessions-live FR-12: a block only sessions outside selo show has no project the export holds, so no « + ».
      const selo = b.sessions.find((s) => !s.isOutsideSelo);
      return (
        <ProjectHeader
          project={project}
          count={b.sessions.length}
          todoCount={b.todoCount}
          isNewSessionOff={isNewSessionOff}
          onNewSession={selo ? () => openNewSessionDialog(selo.folder) : undefined}
        />
      );
    }
    if (b.kind === "status") return <StatusHeader bucket={b.key as Bucket} count={b.sessions.length} />;
    return null;
  };

  const emptyText =
    projectIds !== null && projectIds.size === 0
      ? t("sessions.empty.noProject")
      : search.trim()
        ? t("sessions.empty.noMatch", { search: search.trim() })
        : t("sessions.empty.none");

  const isOnlyDetail = isPanelOpen && isFullscreen;

  // sessions-live FR-59: one pill per setting that is not its default, its « × » putting it back.
  const checkedProjects = projectIds === null ? null : projects.filter((p) => projectIds.has(p.id));
  const zenPills: ZenPill[] = [
    settings.view === "cards" && { key: "view", label: t("sessions.zen.cards"), onClear: () => updateSettings({ view: "list" }) },
    settings.grouping !== "project" && {
      key: "grouping",
      label: t(settings.grouping === "status" ? "sessions.zen.groupStatus" : "sessions.zen.groupNone"),
      onClear: () => updateSettings({ grouping: "project" }),
    },
    checkedProjects !== null && {
      key: "projects",
      label:
        checkedProjects.length === 0
          ? t("sessions.zen.projectsNone")
          : checkedProjects.length === 1
            ? (checkedProjects[0]?.name ?? "")
            : t("sessions.settings.projectsSome", { count: checkedProjects.length }),
      onClear: () => updateSettings({ hiddenProjectIds: [] }),
    },
    showClosed && { key: "closed", label: t("sessions.zen.showClosed"), onClear: () => setShowClosed(false) },
    search.trim() !== "" && { key: "search", label: t("sessions.zen.search", { search: search.trim() }), onClear: () => setSearch("") },
  ].filter((p): p is ZenPill => p !== false);
  const updatedSeconds = query.dataUpdatedAt ? Math.max(0, Math.floor((now - query.dataUpdatedAt) / 1000)) : null;

  return (
    <div
      ref={appRef}
      className={`${styles.app} ${isPanelOpen ? styles.withPanel : ""} ${isOnlyDetail ? styles.fullscreen : ""} ${settings.panelWidth !== null || isResizing ? styles.sized : ""} ${isResizing ? styles.resizing : ""}`}
      style={settings.panelWidth !== null ? ({ "--drawer-chosen-w": `${settings.panelWidth}px` } as CSSProperties) : undefined}
    >
      {!isOnlyDetail && settings.isZen && (
        <ZenStrip
          counts={counts}
          pills={zenPills}
          updatedSeconds={updatedSeconds}
          isRefreshing={query.isFetching}
          isNewSessionOff={isNewSessionOff}
          onNewSession={() => openNewSessionDialog(latestFolder)}
          onLeave={toggleZen}
        />
      )}
      {!isOnlyDetail && !settings.isZen && (
        <SessionsHeader
          counts={counts}
          updatedSeconds={updatedSeconds}
          isRefreshing={query.isFetching}
          plugins={pluginsText(query.data?.plugins ?? [])}
          isNewSessionOff={isNewSessionOff}
          onNewSession={() => openNewSessionDialog(latestFolder)}
        />
      )}
      {!isOnlyDetail && !settings.isZen && <SettingsBar
        view={settings.view}
        onView={(view) => updateSettings({ view })}
        grouping={settings.grouping}
        onGrouping={(grouping) => updateSettings({ grouping })}
        projects={projects.map((p) => ({ project: p, openCount: openByProject.get(p.id) ?? 0 }))}
        projectIds={projectIds}
        onToggleProject={toggleProject}
        onAllProjects={() => updateSettings({ hiddenProjectIds: [] })}
        isProjectsOpen={isProjectsOpen}
        onToggleProjects={() => setProjectsOpen((o) => !o)}
        onCloseProjects={() => setProjectsOpen(false)}
        showClosed={showClosed}
        closedCount={closedTotal}
        onShowClosed={setShowClosed}
        search={search}
        onSearch={setSearch}
        isSelecting={picked !== null}
        onSelect={() => !archiveMany.isPending && setPicked((current) => (current === null ? new Set() : null))}
        onZen={toggleZen}
      />}
      <div className={styles.body}>
        <main className={styles.content}>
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
                <SessionGroup key={b.key} header={blockHeader(b, projectsById.get(b.key))}>
                  {renderSessions(b.sessions, b.kind !== "project")}
                </SessionGroup>
              ))}
              {showClosed && closed.length > 0 && (
                <SessionGroup header={<ClosedHeader count={closed.length} />}>{renderSessions(closed, true)}</SessionGroup>
              )}
              {hasArchives && (
                <SessionGroup
                  isFlat={!isArchivedOpen || archived.length === 0}
                  header={<ArchivedToggle count={archived.length} isOpen={isArchivedOpen} onToggle={() => setArchivedOpen((o) => !o)} />}
                >
                  {isArchivedOpen && archived.length > 0 && renderSessions(archived, true)}
                </SessionGroup>
              )}
            </>
          )}
        </main>
        <Drawer isOpen={isPanelOpen} label={t("sessions.detail.label")} resize={isFullscreen ? undefined : panelResize}>
          {selected && (
            <SessionDetail
              key={selected.id}
              session={selected}
              projectName={projectName(selected.projectId)}
              now={now}
              isPluginOutdated={outdatedIds.has(selected.id)}
              foldedSections={settings.foldedSections[isFullscreen ? "fullscreen" : "panel"]}
              actions={actions}
              isFullscreen={isFullscreen}
              fileSummary={fileSummary.data}
              earlierTrails={trails.data?.runs}
              conversation={conversation}
              screen={{ text: screen.data?.text, isFailed: screen.isError }}
              reply={replyOf(selected)}
              waitAnswers={waitAnswersOf(selected)}
              onOpenFiles={openFiles}
              onClose={closeDetail}
              onToggleFullscreen={toggleFullscreen}
              onToggleSection={(section) => updateSettings({ foldedSections: toggleSection(settings.foldedSections, isFullscreen ? "fullscreen" : "panel", section) })}
            />
          )}
        </Drawer>
      </div>
      <ConfirmDialog
        isOpen={asked !== null}
        title={asked?.confirm.title ?? ""}
        message={asked?.confirm.message ?? ""}
        confirmLabel={asked?.confirm.confirmLabel ?? ""}
        cancelLabel={t("sessions.archiveConfirm.cancel")}
        isPending={pending.isPending}
        error={pending.isError ? errorText(pending.error) : null}
        onConfirm={() => asked && (asked.kind === "stop" ? stopNow(asked.session) : archiveNow(asked.session.id))}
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
      <ConfirmDialog
        isOpen={nextStart !== null}
        title={t("sessions.nextStart.title")}
        message={t("sessions.nextStart.message")}
        confirmLabel={t(launch.isPending ? "sessions.recap.starting" : "sessions.recap.start")}
        confirmVariant="primary"
        cancelLabel={t("sessions.archiveConfirm.cancel")}
        isPending={launch.isPending}
        error={nextStart ? nextStartError : null}
        // While the projects load, or for a folder in no project, « Lancer » starts nothing.
        onConfirm={() => nextLaunch && startSession(nextLaunch)}
        onCancel={() => {
          if (!launch.isPending) setNextStart(null);
        }}
      >
        {nextStart && (
          <NextStartFacts
            command={nextStart.step.command}
            folder={nextLaunch?.folder ?? (projectsQuery.isPending ? t("sessions.nextStart.loading") : "—")}
            isAutoMode={nextStart.prefs.isAutoMode}
          />
        )}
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
          onShow={(file) => setFilesOpen({ ...filesWindow, file })}
          onClose={() => setFilesOpen(null)}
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
      {newSession && (
        <NewSessionDialog
          projects={projectsQuery.data?.projects ?? null}
          error={projectsQuery.isError ? projectsQuery.error.message || t("sessions.toast.failedUnknown") : null}
          folder={newSession.folder}
          prefs={parsePrefs(readStored(PREFS_KEY))}
          onPrefs={(prefs) => writeStored(PREFS_KEY, prefs)}
          onCopy={copyText}
          launch={{
            isPending: launch.isPending,
            error: launchError,
          }}
          onRecapOpen={() => launch.reset()}
          onLaunch={startSession}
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

