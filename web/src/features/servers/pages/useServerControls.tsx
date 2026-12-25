import { useEffect, useState, type RefObject } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { readStored, writeStored } from "../../../shared/lib/storage.ts";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog.tsx";
import { Drawer } from "../../../shared/ui/Drawer.tsx";
import { parseFolded, toggleFolded } from "../../sessions/ui/agentsStrip.ts";
import {
  ServerActionError,
  useProjectServerSettingsQuery,
  useSaveProjectServerSettingsMutation,
  useSaveServerSettingsMutation,
  useServerActionMutation,
  useServerLogQuery,
  type ServerAction,
} from "../data/useServers.ts";
import { ServerLogPanel } from "../ui/ServerLogPanel.tsx";
import type { ProjectFolds, ProjectHandlers } from "../ui/ServerProject.tsx";
import { ServerSettingsPanel } from "../ui/ServerSettingsPanel.tsx";
import { instanceTurnText, isActiveCheckout, isForeign, openSessionOf, parseOpenRows, rowKey, startBlockOf, type ServerLike, type ServersProject } from "../ui/servers.ts";
import styles from "./ServerControls.module.css";

const SERVERS_IDLE_OPEN_KEY = "selo-ops/servers/idle-open";
const SERVERS_ROWS_KEY = "selo-ops/servers/rows";

type Target = { project: ServersProject; checkout: string | null; servers: ServerLike[] };
type Confirm = Target & { kind: "stop" | "restart" | "take-over"; session: string };
type Panel = { kind: "log"; projectId: string; checkout: string | null; name: string } | { kind: "settings"; projectId: string };

// `servers` FR-04 to FR-12: the actions on a project's servers, its journal and settings panels and their confirmations,
// shared by the servers page and the « Serveur » window of Sessions live (`sessions-live` FR-179). `windowRef`, the
// window around them: Échap closes the panel before that window.
export function useServerControls(projects: ServersProject[], { windowRef }: { windowRef?: RefObject<HTMLElement | null> } = {}) {
  const action = useServerActionMutation();
  const saveServer = useSaveServerSettingsMutation();
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [errors, setErrors] = useState<ReadonlyMap<string, string>>(new Map());
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  // `servers` FR-18, FR-19: a checkout seen active stays open and a worktree seen active stays among the active ones until the page reloads (no live jump).
  const [seenActive, setSeenActive] = useState<ReadonlySet<string>>(new Set());
  const activeRoots = projects.flatMap((p) => p.checkouts.filter(isActiveCheckout).map((c) => c.root));
  if (activeRoots.some((r) => !seenActive.has(r))) setSeenActive(new Set([...seenActive, ...activeRoots]));
  // `servers` FR-18: the projects whose idle checkouts are unfolded (folded by default); FR-19: each checkout's rows opened or folded.
  const [idleOpen, setIdleOpen] = useState(() => parseFolded(readStored(SERVERS_IDLE_OPEN_KEY)));
  // shortcut: the rows' choices are never pruned of removed worktrees, one small key each; prune them if it ever grows.
  const [openRows, setOpenRows] = useState(() => parseOpenRows(readStored(SERVERS_ROWS_KEY)));

  const settingsId = panel?.kind === "settings" ? panel.projectId : null;
  const settings = useProjectServerSettingsQuery(settingsId);
  const saveSettings = useSaveProjectServerSettingsMutation(settingsId ?? "");
  const logTarget = panel?.kind === "log" ? panel : null;
  const log = useServerLogQuery(logTarget);

  // `servers` FR-11, FR-12: Échap closes the panel; a window open over it keeps Échap. In a window, the panel takes it
  // first (capture), before the window and the page around it.
  const isConfirming = confirm !== null;
  useEffect(() => {
    if (panel === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (windowRef === undefined) {
        if (!document.querySelector("dialog:modal")) setPanel(null);
        return;
      }
      // A window kept behind a session (`sessions-live` FR-123), or another window open over the page, keeps Échap.
      const own = windowRef.current;
      const isOtherDialog = [...document.querySelectorAll("dialog:modal")].some((d) => own === null || !own.contains(d));
      if (isConfirming || isOtherDialog || own?.closest("[inert]")) return;
      e.preventDefault();
      e.stopPropagation();
      setPanel(null);
    };
    const isCapture = windowRef !== undefined;
    window.addEventListener("keydown", onKey, isCapture);
    return () => window.removeEventListener("keydown", onKey, isCapture);
  }, [panel, isConfirming, windowRef]);

  const setRows = (keys: string[], isBusy: boolean) =>
    setBusy((current) => {
      const next = new Set(current);
      for (const key of keys) {
        if (isBusy) next.add(key);
        else next.delete(key);
      }
      return next;
    });
  const setRowErrors = (keys: string[], message: string | null) =>
    setErrors((current) => {
      const next = new Map(current);
      for (const key of keys) {
        if (message === null) next.delete(key);
        else next.set(key, message);
      }
      return next;
    });

  const run = async ({ project, checkout, servers }: Target, kind: ServerAction, isConfirmed?: boolean) => {
    // `servers` FR-06, FR-07: a stop of an open session's server (a restart stops it first), and a take-over, ask first.
    const session = openSessionOf(servers);
    if ((kind === "stop" || kind === "restart") && !isConfirmed && session !== null) return setConfirm({ kind, project, checkout, servers, session: session.sessionTitle ?? session.sessionId ?? "" });
    if (kind === "take-over" && !isConfirmed) return setConfirm({ kind, project, checkout, servers, session: "" });
    const keys = servers.map((s) => rowKey(checkout, s.name));
    setRows(keys, true);
    setRowErrors(keys, null);
    try {
      await action.mutateAsync({ projectId: project.id, action: kind, checkout, names: servers.map((s) => s.name), ...(isConfirmed ? { isConfirmed } : {}), ...(kind === "take-over" ? { pids: servers.map((s) => ("foreign" in s ? (s.foreign?.pid ?? 0) : 0)) } : {}) });
    } catch (e) {
      const failure = e instanceof ServerActionError ? e : null;
      // The session opened after the page's last read: ask now.
      if (failure?.code === "session_server" && kind !== "take-over" && kind !== "start") setConfirm({ kind, project, checkout, servers, session: "" });
      else
        setRowErrors(
          keys,
          failure?.code === "port_held" && failure.held
            ? t("servers.error.portHeld", { port: failure.held.port, program: failure.held.program ?? "?", pid: failure.held.pid ?? "?" })
            : failure?.code === "instance_in_test"
              ? instanceTurnText(failure.message)
              : (e instanceof Error && e.message) || t("servers.error.unknown"),
        );
    } finally {
      setRows(keys, false);
    }
  };

  const handlersOf = (project: ServersProject): ProjectHandlers => ({
    onAction: (checkout, servers, kind) => void run({ project, checkout, servers }, kind),
    onLog: (checkout, server) => setPanel({ kind: "log", projectId: project.id, checkout: checkout?.root ?? null, name: server.name }),
    onSettings: (checkout, server, change) => {
      const key = rowKey(checkout, server.name);
      setRowErrors([key], null);
      saveServer.mutate({ projectId: project.id, checkout, name: server.name, ...change }, { onError: (e) => setRowErrors([key], e.message || t("servers.error.unknown")) });
    },
    onIdleFold: () => {
      const next = toggleFolded(idleOpen, project.id);
      setIdleOpen(next);
      writeStored(SERVERS_IDLE_OPEN_KEY, next);
    },
    onRows: (checkout, isOpen) => {
      const next = { ...openRows, [checkout]: isOpen };
      setOpenRows(next);
      writeStored(SERVERS_ROWS_KEY, next);
    },
    onProjectSettings: () => {
      saveSettings.reset();
      setPanel({ kind: "settings", projectId: project.id });
    },
  });
  const foldsOf = (project: ServersProject): ProjectFolds => ({ isIdleOpen: idleOpen.includes(project.id), openRows, seenActive });

  const panelProject = panel === null ? undefined : projects.find((p) => p.id === panel.projectId);
  const logCheckout = logTarget === null ? undefined : panelProject?.checkouts.find((c) => c.root === logTarget.checkout);
  const logServer: ServerLike | undefined =
    logTarget === null ? undefined : logTarget.checkout === null ? panelProject?.services.find((s) => s.name === logTarget.name) : logCheckout?.servers.find((s) => s.name === logTarget.name);

  const drawer = (
    <Drawer isOpen={panelProject !== undefined && (panel?.kind === "settings" || logServer !== undefined)} label={panel?.kind === "settings" ? t("servers.settings.label") : t("servers.log.label")}>
      {panel?.kind === "log" && panelProject !== undefined && logServer !== undefined && (
        <ServerLogPanel
          server={logServer}
          context={[panelProject.name, logCheckout?.branch, logCheckout?.slot != null ? t("servers.checkout.slot", { slot: logCheckout.slot }) : null].filter(Boolean).join(" · ")}
          log={log.data}
          isPending={log.isPending}
          error={log.error?.message ?? null}
          isBusy={busy.has(rowKey(panel.checkout, panel.name))}
          canStart={(logCheckout === undefined || startBlockOf(panelProject, logCheckout) === null) && !isForeign(logServer)}
          onAction={(kind) => void run({ project: panelProject, checkout: panel.checkout, servers: [logServer] }, kind)}
          onClose={() => setPanel(null)}
        />
      )}
      {panel?.kind === "settings" && panelProject !== undefined && (
        <ServerSettingsPanel
          projectName={panelProject.name}
          settings={settings.data}
          isPending={settings.isPending}
          error={settings.error?.message ?? null}
          saveError={saveSettings.error === null ? null : saveSettings.error.message || t("servers.error.unknown")}
          isSaving={saveSettings.isPending}
          onChange={(change) => saveSettings.mutate(change)}
          onClose={() => setPanel(null)}
        />
      )}
    </Drawer>
  );

  const confirmDialog = confirm !== null && (
    <ConfirmDialog
      isOpen
      title={t(confirm.kind === "restart" ? "servers.confirm.restartTitle" : "servers.confirm.title", { components: confirm.servers.map((s) => s.name).join(", "), project: confirm.project.name })}
      message={confirm.kind === "take-over" ? t("servers.confirm.takeOver") : t(confirm.session === "" ? "servers.confirm.sessionUnnamed" : "servers.confirm.session", { session: confirm.session })}
      confirmLabel={t(confirm.kind === "stop" ? "servers.confirm.stop" : confirm.kind === "restart" ? "servers.confirm.restart" : "servers.confirm.takeOverConfirm")}
      cancelLabel={t("servers.confirm.cancel")}
      isPending={false}
      error={null}
      onCancel={() => setConfirm(null)}
      onConfirm={() => {
        setConfirm(null);
        void run(confirm, confirm.kind, true);
      }}
    >
      {confirm.kind === "take-over" && (
        <dl className={styles.kv}>
          {confirm.servers.flatMap((s) =>
            "foreign" in s && s.foreign !== null
              ? [
                  <div key={s.name}>
                    <dt>{t("servers.confirm.process")}</dt>
                    <dd>{t("servers.confirm.processValue", { program: s.foreign.program ?? "?", pid: s.foreign.pid })}</dd>
                    <dt>{t("servers.confirm.folder")}</dt>
                    <dd>{s.foreign.folder}</dd>
                    <dt>{t("servers.confirm.port")}</dt>
                    <dd>{s.port ?? "—"}</dd>
                  </div>,
                ]
              : [],
          )}
        </dl>
      )}
    </ConfirmDialog>
  );

  return { busy, errors, handlersOf, foldsOf, drawer, confirmDialog };
}
