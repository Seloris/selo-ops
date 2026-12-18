import { useEffect, useState } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { useNow } from "../../../shared/lib/useNow.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog.tsx";
import { Drawer } from "../../../shared/ui/Drawer.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { RefreshIcon, SlidersIcon } from "../../../shared/ui/icons.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { PageTitle } from "../../../shared/ui/PageTitle.tsx";
import { useProjectLogosQuery } from "../../sessions/data/useProjectLogosQuery.ts";
import { useSessionsQuery } from "../../sessions/data/useSessionsQuery.ts";
import { logoOf } from "../../sessions/ui/projectLogo.ts";
import { AppActionError, useAppActionMutation, useAppsQuery, useSaveAppSettingsMutation } from "../data/useApps.ts";
import { AppCard } from "../ui/AppCard.tsx";
import { AppView } from "../ui/AppView.tsx";
import { appKey, embeddedOf, heldByText, keptOpenKey, nameOf, shownOf, type App } from "../ui/apps.ts";
import { AppsManagePanel, type AppChange } from "../ui/AppsManagePanel.tsx";
import styles from "./AppsPage.module.css";

// `apps` FR-01 to FR-06: the person's apps, launched on their base checkout.
export function AppsPage() {
  const query = useAppsQuery();
  const action = useAppActionMutation();
  const save = useSaveAppSettingsMutation();
  const now = useNow(5_000);
  // `project` BR-01: a project's logo, as Sessions live keeps it by its own id, found by the project's name.
  const sessionProjects = useSessionsQuery({ inBackground: true }).data?.projects;
  const logos = useProjectLogosQuery().data;
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [errors, setErrors] = useState<ReadonlyMap<string, string>>(new Map());
  // `apps` FR-03, `server` BR-04: a stop that would end an open session's server asks first.
  const [confirm, setConfirm] = useState<{ app: App; session: string } | null>(null);
  const [isManageOpen, setManageOpen] = useState(false);
  // `apps` FR-07: the key of the app opened in Selo Ops.
  const [openKey, setOpenKey] = useState<string | null>(null);

  // Échap closes the panel, unless a window is open over it.
  useEffect(() => {
    if (!isManageOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog:modal")) setManageOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isManageOpen]);

  const setError = (key: string, message: string | null) =>
    setErrors((current) => {
      const next = new Map(current);
      if (message === null) next.delete(key);
      else next.set(key, message);
      return next;
    });
  const setBusyKey = (key: string, isBusy: boolean) =>
    setBusy((current) => {
      const next = new Set(current);
      if (isBusy) next.add(key);
      else next.delete(key);
      return next;
    });

  const run = async (app: App, kind: "start" | "stop", isConfirmed?: boolean) => {
    if (kind === "stop" && !isConfirmed && app.stopSession !== null) return setConfirm({ app, session: app.stopSession.sessionTitle ?? app.stopSession.sessionId ?? "" });
    const key = appKey(app);
    setBusyKey(key, true);
    setError(key, null);
    try {
      await action.mutateAsync({ projectId: app.projectId, component: app.component, action: kind, ...(isConfirmed ? { isConfirmed } : {}) });
    } catch (e) {
      const failure = e instanceof AppActionError ? e : null;
      // The session opened after the page's last read: ask now.
      if (failure?.code === "session_server" && kind === "stop") setConfirm({ app, session: "" });
      else
        setError(
          key,
          failure?.code === "port_held" && failure.held
            ? t("servers.error.portHeld", { port: failure.held.port, program: failure.held.program ?? "?", pid: failure.held.pid ?? "?" })
            : failure?.code === "fixed_ports_held" && failure.heldBy
              ? // The ports were taken after the page's last read: worded as the card words them, from the refusal.
                t("servers.checkout.heldBy", heldByText(failure.heldBy))
              : (e instanceof Error && e.message) || t("servers.error.unknown"),
        );
    } finally {
      setBusyKey(key, false);
    }
  };

  // The panel's fields wait for the save: a refused one gives its field the stored value back.
  const change = (app: App, body: AppChange) => save.mutateAsync({ projectId: app.projectId, component: app.component, ...body });

  const apps = query.data?.apps ?? [];
  const shown = shownOf(apps);
  const embedded = embeddedOf(apps, openKey);
  // Closed by itself (the app stopped, crashed or left the list): forgotten, so a restart does not reopen it. Only once the
  // apps are read: a failed refresh keeps the view.
  if (query.data !== undefined && openKey !== null && keptOpenKey(apps, openKey) === null) setOpenKey(null);
  const logoFor = (a: App) => logoOf(a.projectName, logos?.[sessionProjects?.find((p) => p.name === a.projectName)?.id ?? a.projectId]);

  return (
    <div className={styles.app}>
      <div className={styles.body}>
        <main className={styles.content}>
          <div className={styles.top}>
            <PageTitle>{t("apps.page.title")}</PageTitle>
            <p className={styles.sub}>{t("apps.page.sub")}</p>
            {query.data !== undefined && apps.length > 0 && (
              <span className={styles.manage}>
                <Button size="sm" aria-expanded={isManageOpen} onClick={() => setManageOpen((o) => !o)}>
                  <SlidersIcon />
                  {t("apps.page.manage")}
                </Button>
              </span>
            )}
          </div>
          {query.isPending ? (
            <LoadingState>{t("apps.page.loading")}</LoadingState>
          ) : query.data === undefined ? (
            <div className={styles.failed}>
              <ErrorMessage>{t("apps.page.error", { error: query.error?.message || t("servers.error.unknown") })}</ErrorMessage>
              <Button size="sm" onClick={() => void query.refetch()}>
                <RefreshIcon />
                {t("apps.page.retry")}
              </Button>
            </div>
          ) : apps.length === 0 ? (
            <p className={styles.empty}>
              <b>{t("apps.page.noAppTitle")}</b>
              {t("apps.page.noAppHint")} <span className={styles.mono}>/selo-flow:setup</span>
            </p>
          ) : shown.length === 0 ? (
            <p className={styles.empty}>
              <b>{t("apps.page.noneShownTitle")}</b>
              {t("apps.page.noneShownHint")}
            </p>
          ) : (
            <div className={styles.grid}>
              {shown.map((a) => (
                <AppCard
                  key={appKey(a)}
                  app={a}
                  logo={logoFor(a)}
                  now={now}
                  isBusy={busy.has(appKey(a))}
                  error={errors.get(appKey(a)) ?? null}
                  onStart={() => void run(a, "start")}
                  onOpen={() => setOpenKey(appKey(a))}
                  onStop={() => void run(a, "stop")}
                />
              ))}
            </div>
          )}
        </main>
        <Drawer isOpen={isManageOpen} label={t("apps.manage.title")}>
          {isManageOpen && (
            <AppsManagePanel apps={apps} error={save.error === null ? null : save.error.message || t("servers.error.unknown")} onChange={change} onClose={() => setManageOpen(false)} />
          )}
        </Drawer>
      </div>
      {embedded !== null && embedded.url !== null && <AppView target={embedded} name={nameOf(embedded)} url={embedded.url} onClose={() => setOpenKey(null)} />}
      {confirm !== null && (
        <ConfirmDialog
          isOpen
          title={t("servers.confirm.title", { components: [...new Set([confirm.app.component, confirm.app.stopSession?.component ?? confirm.app.component])].join(", "), project: confirm.app.projectName })}
          message={t(confirm.session === "" ? "servers.confirm.sessionUnnamed" : "servers.confirm.session", { session: confirm.session })}
          confirmLabel={t("servers.confirm.stop")}
          cancelLabel={t("servers.confirm.cancel")}
          isPending={false}
          error={null}
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            setConfirm(null);
            void run(confirm.app, "stop", true);
          }}
        />
      )}
    </div>
  );
}
