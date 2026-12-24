import { lazy, Suspense, useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Outlet, ScrollRestoration, useLocation, useNavigate, useSearchParams } from "react-router";
import { AppHeaderContext } from "../../../shared/lib/appHeader.ts";
import { DictationContext } from "../../../shared/lib/dictation.ts";
import { t } from "../../../shared/lib/i18n/index.ts";
import { useNow } from "../../../shared/lib/useNow.ts";
import { useTheme } from "../../../shared/lib/theme.ts";
import { Toast } from "../../../shared/ui/Toast.tsx";
import { useNotifyChoice } from "../../settings/data/useNotifyChoice.ts";
import { useSaveSettingsMutation } from "../../settings/data/useSaveSettingsMutation.ts";
import { useSaveSoundsMutation } from "../../settings/data/useSaveSoundsMutation.ts";
import { useSettingsQuery } from "../../settings/data/useSettingsQuery.ts";
import { PluginVersionsPanel } from "../../settings/pages/PluginVersionsPanel.tsx";
import { SettingsDialog } from "../../settings/ui/SettingsDialog.tsx";
import { refusedPaths, refusedVault } from "../../settings/ui/settingsForm.ts";
import { shownVersions } from "../data/appVersion.ts";
import { desktopMode, switchDesktopMode } from "../data/desktop.ts";
import { useDesktopBridge } from "../data/useDesktopBridge.ts";
import { useHealthQuery } from "../data/useHealth.ts";
import { useLook } from "../data/useLook.ts";
import { useSessionSounds } from "../data/useSessionSounds.ts";
import { usePendingBuildsQuery } from "../data/usePendingBuilds.ts";
import { useNotifications } from "../data/useNotifications.ts";
import { usePushDevice } from "../data/usePushDevice.ts";
import { useSessionsQuery } from "../../sessions/data/useSessionsQuery.ts";
import { useProjectLogosQuery } from "../../sessions/data/useProjectLogosQuery.ts";
import { useUsageQuotasQuery } from "../../sessions/data/useUsageQuotasQuery.ts";
import { useServersQuery } from "../../servers/data/useServers.ts";
import { QuotaConfirmProvider } from "../../sessions/ui/QuotaConfirm.tsx";
import { RefusedFolders } from "../../trust/pages/RefusedFolders.tsx";
import { TrustStepProvider } from "../../trust/pages/TrustStep.tsx";
import { quotaHoldName, quotaHoldText } from "../../sessions/ui/usageQuotas.ts";
import { useRemoteQuery } from "../data/useRemote.ts";
import { useTranscribe } from "../data/useTranscribe.ts";
import { entriesBetween, offeredUpdate } from "../data/update.ts";
import { useAppChangelogQuery, useDesktopVersionQuery, useRunUpdateMutation } from "../data/useUpdate.ts";
import { parseChangelog } from "../../projects/ui/changelog.ts";
import { HelpDialog } from "../../help/ui/HelpDialog.tsx";
import { useCloseWorkbench, useOpenWorkbench } from "../../workbench/data/useOpenWorkbench.ts";
import { useCliLaunchQuery } from "../../settings/data/useCliLaunchQuery.ts";
import { comboOf, DEFAULT_DASHBOARD_SHORTCUT, shortcutOf } from "../../settings/ui/shortcut.ts";
import { readStored, writeStored } from "../../../shared/lib/storage.ts";
import { AppHeader } from "../ui/AppHeader.tsx";
import { PendingBuildBanner } from "../ui/PendingBuildBanner.tsx";
import { useLifeQuery } from "../../life/data/useLife.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { BellIcon } from "../../../shared/ui/icons.tsx";
import { desktopInvoke, todoCount } from "../data/desktop.ts";
import { isReminder, remindersOf, type Notification } from "../data/notificationView.ts";
import { LAST_PAGE_KEY, pageOfSpace, spaceOf, withLastPage, type Space } from "../data/space.ts";

const LAST_WORKBENCH_KEY = "selo-ops/app/last-workbench";

// `life-todo` FR-02: a reminder's to-do, in its window.
const reminderPage = (n: Notification) => `/life/todo?todo=${encodeURIComponent(n.sessionId)}`;

// Loaded when first opened, like the pages.
const WorkbenchModal = lazy(async () => ({ default: (await import("../../workbench/pages/WorkbenchModal.tsx")).WorkbenchModal }));

// app FR-03: every page renders under the shared header, which scrolls away with the page;
// its height goes to --app-header-h, for a page that fills the rest of the screen. A page may hide it (sessions-live FR-58),
// app FR-48's notice alone staying.
export function AppLayout() {
  const [theme, setTheme] = useTheme();
  // app FR-05, FR-35, FR-36: the notify choice and the centre's notifications, kept by Selo Ops, and this device's
  // registration; the sessions' list (the shell's background read) tells a session gone from the export.
  const { choice, update } = useNotifyChoice();
  const device = usePushDevice();
  const centre = useNotifications();
  const sessionsList = useSessionsQuery({ inBackground: true }).data;
  const sessionIds = useMemo(() => (sessionsList === undefined ? undefined : new Set(sessionsList.sessions.map((s) => s.id))), [sessionsList]);
  const navigate = useNavigate();
  const seloOps = useCliLaunchQuery().data?.seloOps;
  const saveSounds = useSaveSoundsMutation();
  const notify = {
    choice,
    onChange: update,
    device,
    list: { notifications: centre.query.data, error: centre.query.error?.message ?? null, onRetry: () => void centre.query.refetch() },
    onMarkRead: centre.markRead,
    // As a push's click does (sessions-live FR-18); a reminder opens its to-do (`life` BR-03).
    onOpen: (n: Notification) => void navigate(isReminder(n) ? reminderPage(n) : `/?session=${encodeURIComponent(n.sessionId)}`),
    projects: sessionsList?.projects ?? [],
    sessionIds,
    logos: useProjectLogosQuery().data,
    now: useNow(30_000),
    // app FR-05, FR-32: « Ne pas déranger » and « Volume » from the bell, saved at once.
    sounds: seloOps?.sounds,
    onSounds: saveSounds.mutate,
    soundsError: saveSounds.isError ? saveSounds.error.message || t("settings.dialog.errorUnknown") : null,
  };
  // app FR-37: the window holding Selo Ops' own starts, as the usage gives it (`session` BR-68).
  const hold = useUsageQuotasQuery().data?.hold ?? null;
  const quotaHold = hold === null ? null : { text: quotaHoldText(hold, notify.now), title: quotaHoldName(hold) };
  // app FR-17: the phone mode as read, on until read otherwise (its default), so that the indicator never flashes.
  const remote = useRemoteQuery();
  // app FR-03: the « Serveurs » tab's count, read every 30 s off its page.
  const serversCrashed = useServersQuery(30_000).data?.crashedCount ?? 0;
  // app FR-03: the version the running API reports.
  const health = useHealthQuery();
  // app FR-27: the update offered, from the health read every 5 s; the dev servers' page compares no interface nor API,
  // the demo reads as built.
  const desktopVersion = useDesktopVersionQuery();
  const offered = offeredUpdate({
    running: { web: import.meta.env.VITE_APP_VERSION, api: health.data?.version ?? null },
    built: health.data?.built ?? { web: null, api: null, installer: null },
    desktopApp: desktopVersion.data ?? null,
    isDevServer: import.meta.env.DEV && import.meta.env.MODE !== "demo",
  });
  // app FR-28: the panel's opening time, its changelog read at each opening; null while closed.
  const [updateOpening, setUpdateOpening] = useState<number | null>(null);
  const appChangelog = useAppChangelogQuery(updateOpening);
  const runUpdate = useRunUpdateMutation();
  // app FR-19: every text field on several lines dictates through it.
  const dictation = useTranscribe();
  // app FR-22: the rebuilds left behind; a failed read keeps what was last read, the next one in 5 s.
  const pendingBuilds = usePendingBuildsQuery().data ?? [];
  const { pathname, search } = useLocation();
  // app FR-38: the space shown, the last page of each seen in this browser, and the switch's counts.
  const space = spaceOf(pathname);
  useEffect(() => {
    writeStored(LAST_PAGE_KEY, withLastPage(readStored(LAST_PAGE_KEY), pathname + search));
  }, [pathname, search]);
  const lifeCount = useLifeQuery().data?.counts.dueOrLate ?? 0;
  const codeCount = sessionsList === undefined ? 0 : todoCount(sessionsList.sessions);
  // `life` BR-03: a new reminder in the centre, as a toast while this window is in front, else as the desktop app's
  // Windows notification; a plain browser's window still visible gets the toast too, since the service worker then
  // shows no push (a browser hidden gets the web push).
  const seenReminders = useRef<Set<number> | null>(null);
  const [reminderToast, setReminderToast] = useState<Notification | null>(null);
  useEffect(() => {
    const list = centre.query.data;
    if (list === undefined) return;
    const { seen, raised } = remindersOf(seenReminders.current, list);
    seenReminders.current = seen;
    const invoke = desktopInvoke();
    for (const n of raised) {
      if (document.hasFocus() || (invoke === null && document.visibilityState === "visible")) setReminderToast(n);
      else void invoke?.("notify", { title: n.projectName === "" ? t("app.reminder.title") : t("app.reminder.titleIn", { name: n.projectName }), body: n.title, url: reminderPage(n) }).catch(() => undefined);
    }
  }, [centre.query.data]);
  // `workbench` FR-01: a project's Dashboard Projet, over whatever page is open, while the address names it; Sessions live
  // (the home address) shows it itself, in the zone of a session's detail.
  const [params, setParams] = useSearchParams();
  const atelierId = params.get("atelier");
  const closeWorkbench = useCloseWorkbench();
  const openWorkbench = useOpenWorkbench();
  // app FR-31: the last Dashboard Projet opened, whatever opened it, remembered in this browser.
  useEffect(() => {
    if (atelierId !== null) writeStored(LAST_WORKBENCH_KEY, atelierId);
  }, [atelierId]);
  const dashboardShortcut = shortcutOf(seloOps?.dashboardShortcut, DEFAULT_DASHBOARD_SHORTCUT);
  // A swap stored as Ctrl+D before `settings` BR-16 equals this default: the swap (sessions-live FR-124) keeps it.
  const isDashboardShortcutFree = dashboardShortcut !== shortcutOf(seloOps?.switchShortcut);
  const onDashboardKey = useEffectEvent(() => {
    const last = readStored(LAST_WORKBENCH_KEY);
    if (typeof last !== "string") return;
    // Already open: brought to the front beside a session as it was left (sessions-live FR-123), never opened anew.
    if (last === atelierId) {
      if (params.has("front"))
        setParams(
          (p) => {
            const next = new URLSearchParams(p);
            next.delete("front");
            return next;
          },
          { replace: true },
        );
      return;
    }
    openWorkbench(last, "landings");
  });
  useEffect(() => {
    if (!isDashboardShortcutFree) return;
    const onKey = (e: KeyboardEvent) => {
      if (comboOf(e) !== dashboardShortcut) return;
      // Ctrl+D would bookmark the page: the browser never gets the combination, even under a window.
      e.preventDefault();
      // Under a window (the settings' field capturing a combination included), it does nothing and the window still gets it.
      if (e.repeat || document.querySelector("dialog:modal")) return;
      e.stopPropagation();
      onDashboardKey();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [dashboardShortcut, isDashboardShortcutFree]);
  // app FR-24, FR-25: the app icon's look, in the browser tab and, through the bridge, the tray and the taskbar.
  const look = useLook();
  // `desktop` FR-05, FR-06: the badge and the notifications of the desktop app's window, whatever the page.
  useDesktopBridge(choice, look);
  // app FR-33: the sounds of the sessions that need the person, whatever the page.
  useSessionSounds(seloOps?.sounds);
  // The page the popup was opened on: on another page (back, forward), it is closed, never left over the new page.
  const [helpOpenOn, setHelpOpenOn] = useState<string | null>(null);
  const isHelpOpen = helpOpenOn === pathname;
  // app FR-08: the settings window, read from the file at each opening (its time as the query's key), null while closed.
  const [settingsOpening, setSettingsOpening] = useState<number | null>(null);
  const settingsQuery = useSettingsQuery(settingsOpening);
  const saveSettings = useSaveSettingsMutation();
  // app FR-11: the toast's id, and whether a setting of `env` changed, which only the next sessions read.
  const [savedToast, setSavedToast] = useState<{ id: number; isEnv: boolean } | null>(null);
  // Closed while a save runs, the save still ends with its toast: its state is cleared at the next opening only.
  const { isPending: isSavingSettings, reset: resetSaveSettings } = saveSettings;
  const openSettings = useCallback(() => {
    if (!isSavingSettings) resetSaveSettings();
    setSettingsOpening(Date.now());
  }, [isSavingSettings, resetSaveSettings]);
  const closeSettings = () => setSettingsOpening(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const [isHeaderHidden, setHeaderHidden] = useState(false);
  // app FR-03: the two places of the header's line a page fills (sessions-live FR-01), gone while the header is hidden.
  const [startSlot, setStartSlot] = useState<HTMLElement | null>(null);
  const [endSlot, setEndSlot] = useState<HTMLElement | null>(null);
  const headerContext = useMemo(() => ({ setHidden: setHeaderHidden, slots: { start: startSlot, end: endSlot }, openSettings }), [startSlot, endSlot, openSettings]);

  // `session` BR-55: a file dropped outside a drop target would make the browser (WebView2 in the desktop app) open it
  // in place of the page, losing what was typed; the drop targets handle theirs first.
  useEffect(() => {
    const refuse = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes("Files") || event.defaultPrevented) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "none";
    };
    window.addEventListener("dragover", refuse);
    window.addEventListener("drop", refuse);
    return () => {
      window.removeEventListener("dragover", refuse);
      window.removeEventListener("drop", refuse);
    };
  }, []);

  useLayoutEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    const measure = () => shellRef.current?.style.setProperty("--app-header-h", `${header.offsetHeight}px`);
    // Before the first paint too: the observer reports only after it.
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    return () => observer.disconnect();
  }, []);

  return (
    <QuotaConfirmProvider>
      <TrustStepProvider>
        <div ref={shellRef}>
          <div ref={headerRef}>
            {!isHeaderHidden && (
              <>
                <AppHeader
                  theme={theme}
                  onTheme={setTheme}
                  look={look}
                  notify={notify}
                  isPhoneOn={remote.data?.phone ?? true}
                  quotaHold={quotaHold}
                  phoneUrl={health.data?.phoneUrl ?? null}
                  serversCrashed={serversCrashed}
                  space={{ current: space, codeCount, lifeCount, onSwitch: (next: Space) => void navigate(pageOfSpace(next, readStored(LAST_PAGE_KEY))) }}
                  version={shownVersions(health.data?.version, import.meta.env.VITE_APP_VERSION)}
                  update={
                    offered === null
                      ? null
                      : {
                          version: offered.version,
                          running: offered.from,
                          isOpen: updateOpening !== null,
                          onToggle: () => {
                            // A refusal shown at the last opening is gone at the next one, unless a run still goes on.
                            if (updateOpening === null && !runUpdate.isPending) runUpdate.reset();
                            setUpdateOpening(updateOpening === null ? Date.now() : null);
                          },
                          onClose: () => setUpdateOpening(null),
                          changelog: {
                            groups: appChangelog.data === undefined ? null : entriesBetween(parseChangelog(appChangelog.data), offered.from, offered.version),
                            error: appChangelog.isError ? appChangelog.error.message || t("app.update.unknownError") : null,
                          },
                          isRunning: runUpdate.isPending,
                          runError: runUpdate.isError ? runUpdate.error.message || t("app.update.unknownError") : null,
                          onRun: () => runUpdate.mutate({ action: offered.action, runningApi: health.data?.version ?? null }),
                        }
                  }
                  isHelpPage={pathname === "/help"}
                  onHelp={() => setHelpOpenOn(pathname)}
                  onSettings={openSettings}
                  startSlotRef={setStartSlot}
                  endSlotRef={setEndSlot}
                />
                {/* Inside the measured block: a page that fills the rest of the screen leaves room for it. */}
                {pendingBuilds.length > 0 && <PendingBuildBanner builds={pendingBuilds} />}
              </>
            )}
            {/* app FR-48: on every page, where the header is hidden too. */}
            <RefusedFolders />
          </div>
          <AppHeaderContext value={headerContext}>
            <DictationContext value={dictation}>
              <Outlet />
            </DictationContext>
          </AppHeaderContext>
          {atelierId !== null && pathname !== "/" && (
            <Suspense fallback={null}>
              <WorkbenchModal key={atelierId} projectId={atelierId} onClose={closeWorkbench} />
            </Suspense>
          )}
          {isHelpOpen && <HelpDialog onClose={() => setHelpOpenOn(null)} />}
          {settingsOpening !== null && (
            <SettingsDialog
              settings={settingsQuery.data ?? null}
              loadError={settingsQuery.isError ? settingsQuery.error.message || t("settings.dialog.errorUnknown") : null}
              isSaving={saveSettings.isPending}
              saveError={saveSettings.isError ? saveSettings.error.message || t("settings.dialog.errorUnknown") : null}
              refused={saveSettings.isError ? refusedPaths(saveSettings.error.cause, saveSettings.variables) : {}}
              vaultRefused={saveSettings.isError ? refusedVault(saveSettings.error.cause, saveSettings.variables) : null}
              desktopMode={desktopMode()}
              plugins={<PluginVersionsPanel onClose={closeSettings} />}
              onDesktopMode={switchDesktopMode}
              onSave={(changes) =>
                saveSettings.mutate(changes, {
                  // app FR-11: the window closes, a toast says so.
                  onSuccess: () => {
                    closeSettings();
                    // app FR-17, FR-18: the phone mode is saved with the settings; the header follows at once.
                    void remote.refetch();
                    setSavedToast({ id: Date.now(), isEnv: Object.keys(changes).some((key) => key !== "seloOps") });
                  },
                })
              }
              onClose={closeSettings}
            />
          )}
          {savedToast !== null && (
            <Toast key={savedToast.id} title={t("settings.toast.title")} duration={3_500} closeLabel={t("app.toast.close")} onClose={() => setSavedToast(null)}>
              {savedToast.isEnv && <span>{t("settings.toast.detail")}</span>}
            </Toast>
          )}
          {reminderToast !== null && (
            <Toast key={reminderToast.id} title={t("app.reminder.toast", { title: reminderToast.title })} tone="warn" icon={<BellIcon />} duration={15_000} closeLabel={t("app.toast.close")} onClose={() => setReminderToast(null)}>
              <span>
                <Button
                  size="sm"
                  onClick={() => {
                    setReminderToast(null);
                    void navigate(reminderPage(reminderToast));
                  }}
                >
                  {t("app.reminder.open")}
                </Button>
              </span>
            </Toast>
          )}
          <ScrollRestoration />
        </div>
      </TrustStepProvider>
    </QuotaConfirmProvider>
  );
}
