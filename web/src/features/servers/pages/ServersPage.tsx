import { useEffect, useState } from "react";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { readStored, writeStored } from "../../../shared/lib/storage.ts";
import { useNow } from "../../../shared/lib/useNow.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog.tsx";
import { Drawer } from "../../../shared/ui/Drawer.tsx";
import { Dropdown } from "../../../shared/ui/Dropdown.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { ChevronRightIcon, RefreshIcon, SlidersIcon, TerminalIcon } from "../../../shared/ui/icons.tsx";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { PageTitle } from "../../../shared/ui/PageTitle.tsx";
import { useProjectLogosQuery } from "../../sessions/data/useProjectLogosQuery.ts";
import { useSessionsQuery } from "../../sessions/data/useSessionsQuery.ts";
import { parseFolded, toggleFolded } from "../../sessions/ui/agentsStrip.ts";
import { ProjectChecklist } from "../../sessions/ui/ProjectChecklist.tsx";
import { LogoTile } from "../../sessions/ui/ProjectLogo.tsx";
import { logoOf } from "../../sessions/ui/projectLogo.ts";
import { hiddenProjectsOf, projectOrderOf, SESSIONS_SETTINGS_KEY } from "../../sessions/ui/projectOrder.ts";
import {
  ServerActionError,
  useProjectServerSettingsQuery,
  useSaveProjectServerSettingsMutation,
  useSaveServerSettingsMutation,
  useServerActionMutation,
  useServerLogQuery,
  useServersQuery,
  type ServerAction,
} from "../data/useServers.ts";
import { ServerLogPanel } from "../ui/ServerLogPanel.tsx";
import { ServerProject } from "../ui/ServerProject.tsx";
import { Note } from "../ui/ServerRows.tsx";
import { ServerSettingsPanel } from "../ui/ServerSettingsPanel.tsx";
import {
  foreignOf,
  isActiveCheckout,
  isForeign,
  isNothingToRun,
  openSessionOf,
  parseOpenRows,
  projectFilterOf,
  rowKey,
  summaryOf,
  summaryText,
  type ServerLike,
  type ServersProject,
} from "../ui/servers.ts";
import styles from "./ServersPage.module.css";

const SERVERS_FOLDED_KEY = "selo-ops/servers/folded";
const SERVERS_IDLE_OPEN_KEY = "selo-ops/servers/idle-open";
const SERVERS_ROWS_KEY = "selo-ops/servers/rows";

type Target = { project: ServersProject; checkout: string | null; servers: ServerLike[] };
type Confirm = Target & { kind: "stop" | "restart" | "take-over"; session: string };
type Panel = { kind: "log"; projectId: string; checkout: string | null; name: string } | { kind: "settings"; projectId: string };

// `servers` FR-01 to FR-13: every project's dev servers on this machine, per checkout, and its services.
export function ServersPage() {
  const query = useServersQuery();
  const now = useNow(5_000);
  const action = useServerActionMutation();
  const saveServer = useSaveServerSettingsMutation();
  // `project` BR-01: a project's logo, as Sessions live keeps it by its own id, found by the project's name.
  const sessionProjects = useSessionsQuery({ inBackground: true }).data?.projects;
  const logos = useProjectLogosQuery().data;
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [errors, setErrors] = useState<ReadonlyMap<string, string>>(new Map());
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  const projects = query.data?.projects ?? [];
  // `servers` FR-18, FR-19: a checkout seen active stays open and a worktree seen active stays among the active ones until the page reloads (no live jump).
  const [seenActive, setSeenActive] = useState<ReadonlySet<string>>(new Set());
  const activeRoots = projects.flatMap((p) => p.checkouts.filter(isActiveCheckout).map((c) => c.root));
  if (activeRoots.some((r) => !seenActive.has(r))) setSeenActive(new Set([...seenActive, ...activeRoots]));
  // `servers` FR-18: the projects whose idle checkouts are unfolded (folded by default); FR-19: each checkout's rows opened or folded.
  const [idleOpen, setIdleOpen] = useState(() => parseFolded(readStored(SERVERS_IDLE_OPEN_KEY)));
  // shortcut: the rows' choices are never pruned of removed worktrees, one small key each; prune them if it ever grows.
  const [openRows, setOpenRows] = useState(() => parseOpenRows(readStored(SERVERS_ROWS_KEY)));
  const [isRestOpen, setRestOpen] = useState(false);
  // `servers` FR-16: Sessions live's « Projets », the same value in this browser: its unchecked projects and its order.
  const [hidden, setHidden] = useState(() => hiddenProjectsOf(readStored(SESSIONS_SETTINGS_KEY)));
  const [projectOrder] = useState(() => projectOrderOf(readStored(SESSIONS_SETTINGS_KEY)));
  const [isFilterOpen, setFilterOpen] = useState(false);
  // `servers` FR-17: the projects folded, remembered in this browser apart from Sessions live's.
  const [folded, setFolded] = useState(() => parseFolded(readStored(SERVERS_FOLDED_KEY)));

  const settingsId = panel?.kind === "settings" ? panel.projectId : null;
  const settings = useProjectServerSettingsQuery(settingsId);
  const saveSettings = useSaveProjectServerSettingsMutation(settingsId ?? "");
  const logTarget = panel?.kind === "log" ? panel : null;
  const log = useServerLogQuery(logTarget);

  // `servers` FR-11, FR-12: Échap closes the panel; a window open over it keeps Échap.
  useEffect(() => {
    if (panel === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog:modal")) setPanel(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [panel]);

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
            : (e instanceof Error && e.message) || t("servers.error.unknown"),
        );
    } finally {
      setRows(keys, false);
    }
  };

  const projectHandlers = (project: ServersProject) => ({
    onAction: (checkout: string | null, servers: ServerLike[], kind: ServerAction) => void run({ project, checkout, servers }, kind),
    onLog: (checkout: { root: string } | null, server: ServerLike) => setPanel({ kind: "log", projectId: project.id, checkout: checkout?.root ?? null, name: server.name }),
    onSettings: (checkout: string | null, server: ServerLike, change: { isKeepAlive?: boolean; isRestartOnChange?: boolean }) => {
      const key = rowKey(checkout, server.name);
      setRowErrors([key], null);
      saveServer.mutate({ projectId: project.id, checkout, name: server.name, ...change }, { onError: (e) => setRowErrors([key], e.message || t("servers.error.unknown")) });
    },
    onIdleFold: () => {
      const next = toggleFolded(idleOpen, project.id);
      setIdleOpen(next);
      writeStored(SERVERS_IDLE_OPEN_KEY, next);
    },
    onRows: (checkout: string, isOpen: boolean) => {
      const next = { ...openRows, [checkout]: isOpen };
      setOpenRows(next);
      writeStored(SERVERS_ROWS_KEY, next);
    },
    onProjectSettings: () => {
      saveSettings.reset();
      setPanel({ kind: "settings", projectId: project.id });
    },
  });

  const panelProject = panel === null ? undefined : projects.find((p) => p.id === panel.projectId);
  const logCheckout = logTarget === null ? undefined : panelProject?.checkouts.find((c) => c.root === logTarget.checkout);
  const logServer: ServerLike | undefined =
    logTarget === null ? undefined : logTarget.checkout === null ? panelProject?.services.find((s) => s.name === logTarget.name) : logCheckout?.servers.find((s) => s.name === logTarget.name);
  // Until Sessions live's projects are read, no project's id there is known: nothing filtered, no « Projets ».
  const items = projectFilterOf(projects, sessionProjects ?? [], sessionProjects === undefined ? [] : hidden, projectOrder);
  const shown = items.filter((i) => i.isShown).map((i) => i.project);
  // `servers` FR-13: the projects with nothing to run share one line at the bottom.
  const runnable = items.filter((i) => i.isShown && !isNothingToRun(i.project));
  const rest = items.filter((i) => i.isShown && isNothingToRun(i.project));
  const projectBlock = ({ project: p, id }: (typeof items)[number]) => (
    <ServerProject
      key={p.id}
      project={p}
      logo={logoOf(p.name, logos?.[id])}
      now={now}
      busy={busy}
      errors={errors}
      isFolded={folded.includes(p.id)}
      onFold={() => toggleFold(p.id)}
      folds={{ isIdleOpen: idleOpen.includes(p.id), openRows, seenActive }}
      handlers={projectHandlers(p)}
    />
  );
  // Sessions live's other settings kept: only the unchecked projects change.
  const writeHidden = (next: string[]) => {
    const current = readStored(SESSIONS_SETTINGS_KEY);
    writeStored(SESSIONS_SETTINGS_KEY, { ...(typeof current === "object" && current !== null ? current : {}), hiddenProjectIds: next });
    setHidden(next);
  };
  const toggleProject = (id: string) => {
    const next = new Set(hidden);
    if (!next.delete(id)) next.add(id);
    writeHidden([...next]);
  };
  const toggleFold = (id: string) => {
    const next = toggleFolded(folded, id);
    setFolded(next);
    writeStored(SERVERS_FOLDED_KEY, next);
  };
  // `servers` FR-01: the summary and the banner count the projects shown only.
  const summary = summaryOf(shown);
  const foreign = foreignOf(shown);
  const isEmpty = projects.every((p) => p.manifest === "missing");

  return (
    <div className={styles.app}>
      <div className={styles.body}>
        <main className={styles.content}>
          <div className={styles.top}>
            <PageTitle>{t("servers.page.title")}</PageTitle>
            <p className={styles.sub}>{t("servers.page.sub")}</p>
            {!isEmpty && sessionProjects !== undefined && (
              <span className={styles.filter}>
                <Dropdown
                  trigger={
                    <>
                      <SlidersIcon />
                      {t("servers.page.projects")}
                      {shown.length < items.length && <span className={styles.pill}>{items.length - shown.length}</span>}
                    </>
                  }
                  triggerLabel={shown.length < items.length ? `${t("servers.page.projects")} · ${items.length - shown.length}` : t("servers.page.projects")}
                  size="sm"
                  align="end"
                  isOpen={isFilterOpen}
                  onToggle={() => setFilterOpen((o) => !o)}
                  onClose={() => setFilterOpen(false)}
                  closeLabel={t("servers.page.projectsClose")}
                  panelLabel={t("servers.page.projects")}
                >
                  <ProjectChecklist
                    projects={items.map((i) => ({ project: { id: i.id, name: i.project.name }, openCount: i.running }))}
                    projectIds={shown.length < items.length ? new Set(items.filter((i) => i.isShown).map((i) => i.id)) : null}
                    onToggle={toggleProject}
                    onAll={() => writeHidden([])}
                  />
                </Dropdown>
              </span>
            )}
          </div>
          {query.isPending ? (
            <LoadingState>{t("servers.page.loading")}</LoadingState>
          ) : query.data === undefined ? (
            <div className={styles.failed}>
              <ErrorMessage>{t("servers.page.error", { error: query.error?.message || t("servers.error.unknown") })}</ErrorMessage>
              <Button size="sm" onClick={() => void query.refetch()}>
                <RefreshIcon />
                {t("servers.page.retry")}
              </Button>
            </div>
          ) : isEmpty ? (
            <p className={styles.empty}>
              <b>{t("servers.page.emptyTitle")}</b>
              {t("servers.page.emptyHint")}
            </p>
          ) : (
            <>
              {summary.length > 0 && (
                <div className={styles.summary}>
                  {summary.map((c) => (
                    <span key={c.kind} className={c.kind === "crashed" ? styles.crash : undefined}>
                      {summaryText(c.kind, c.count)}
                    </span>
                  ))}
                </div>
              )}
              {foreign.length > 0 && (
                <div className={styles.banner}>
                  <Note lead={tn("servers.page.foreignTitle", foreign.reduce((n, f) => n + f.components.length, 0))} icon={<TerminalIcon />}>
                    <span>
                      {foreign.map((f) => `${f.project} · ${f.components.join(", ")}`).join(" ; ")}
                      {" : "}
                      {t("servers.page.foreignHint")}
                    </span>
                  </Note>
                </div>
              )}
              {shown.length === 0 && <p className={styles.empty}>{t("servers.page.noProject")}</p>}
              {runnable.map(projectBlock)}
              {rest.length > 0 && (
                <>
                  <div className={styles.rest}>
                    <b>{t("servers.rest.title")}</b>
                    {rest.map(({ project: p, id }) => (
                      <span key={p.id} className={styles.restItem}>
                        <LogoTile logo={logoOf(p.name, logos?.[id])} size="xs" />
                        {p.manifest === "missing" ? (
                          <>
                            {t("servers.rest.noManifest", { project: p.name })} <span className={styles.mono}>/selo-flow:setup</span>
                          </>
                        ) : (
                          tn("servers.rest.noComponent", p.checkouts.length, { project: p.name })
                        )}
                      </span>
                    ))}
                    <span className={`${styles.restToggle} ${isRestOpen ? styles.open : ""}`}>
                      <IconButton label={t(isRestOpen ? "servers.rest.close" : "servers.rest.open")} aria-expanded={isRestOpen} onClick={() => setRestOpen((o) => !o)}>
                        <ChevronRightIcon />
                      </IconButton>
                    </span>
                  </div>
                  {isRestOpen && rest.map(projectBlock)}
                </>
              )}
            </>
          )}
        </main>
        <Drawer isOpen={panelProject !== undefined && (panel?.kind === "settings" || logServer !== undefined)} label={panel?.kind === "settings" ? t("servers.settings.label") : t("servers.log.label")}>
          {panel?.kind === "log" && panelProject !== undefined && logServer !== undefined && (
            <ServerLogPanel
              server={logServer}
              context={[panelProject.name, logCheckout?.branch, logCheckout?.slot != null ? t("servers.checkout.slot", { slot: logCheckout.slot }) : null].filter(Boolean).join(" · ")}
              log={log.data}
              isPending={log.isPending}
              error={log.error?.message ?? null}
              isBusy={busy.has(rowKey(panel.checkout, panel.name))}
              canStart={logCheckout?.heldBy == null && !isForeign(logServer)}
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
      </div>
      {confirm !== null && (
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
      )}
    </div>
  );
}
