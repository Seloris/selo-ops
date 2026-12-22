import { useState } from "react";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { readStored, writeStored } from "../../../shared/lib/storage.ts";
import { useNow } from "../../../shared/lib/useNow.ts";
import { Button } from "../../../shared/ui/Button.tsx";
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
import { hiddenProjectsOf, hidingOf, projectOrderOf, projectTabOf, SESSIONS_SETTINGS_KEY } from "../../sessions/ui/projectOrder.ts";
import { useServersQuery } from "../data/useServers.ts";
import { ServerProject } from "../ui/ServerProject.tsx";
import { Note } from "../ui/ServerRows.tsx";
import { foreignOf, isNothingToRun, projectFilterOf, summaryOf, summaryText } from "../ui/servers.ts";
import styles from "./ServersPage.module.css";
import { useServerControls } from "./useServerControls.tsx";

const SERVERS_FOLDED_KEY = "selo-ops/servers/folded";

// `servers` FR-01 to FR-13: every project's dev servers on this machine, per checkout, and its services.
export function ServersPage() {
  const query = useServersQuery();
  const now = useNow(5_000);
  // `project` BR-01: a project's logo, as Sessions live keeps it by its own id, found by the project's name.
  const sessionProjects = useSessionsQuery({ inBackground: true }).data?.projects;
  const logos = useProjectLogosQuery().data;
  const projects = query.data?.projects ?? [];
  const controls = useServerControls(projects);
  const [isRestOpen, setRestOpen] = useState(false);
  // `servers` FR-16: Sessions live's « Projets », the same value in this browser: its unchecked projects and its order.
  const [hidden, setHidden] = useState(() => hiddenProjectsOf(readStored(SESSIONS_SETTINGS_KEY)));
  const [projectOrder] = useState(() => projectOrderOf(readStored(SESSIONS_SETTINGS_KEY)));
  const [isFilterOpen, setFilterOpen] = useState(false);
  // `servers` FR-17: the projects folded, remembered in this browser apart from Sessions live's.
  const [folded, setFolded] = useState(() => parseFolded(readStored(SERVERS_FOLDED_KEY)));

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
      busy={controls.busy}
      errors={controls.errors}
      isFolded={folded.includes(p.id)}
      onFold={() => toggleFold(p.id)}
      folds={controls.foldsOf(p)}
      handlers={controls.handlersOf(p)}
    />
  );
  // Sessions live's other settings kept: only the unchecked projects change, and the tab of one of them (sessions-live FR-238).
  const writeHidden = (next: string[]) => {
    const current = readStored(SESSIONS_SETTINGS_KEY);
    writeStored(SESSIONS_SETTINGS_KEY, { ...(typeof current === "object" && current !== null ? current : {}), ...hidingOf(next, projectTabOf(current)) });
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
        {controls.drawer}
      </div>
      {controls.confirmDialog}
    </div>
  );
}
