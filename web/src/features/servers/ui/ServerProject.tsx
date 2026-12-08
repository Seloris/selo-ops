import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { BranchIcon, ChevronRightIcon, GearIcon, PlayIcon, RefreshIcon, StopIcon } from "../../../shared/ui/icons.tsx";
import { LogoTile } from "../../sessions/ui/ProjectLogo.tsx";
import type { Logo } from "../../sessions/ui/projectLogo.ts";
import type { ServerAction } from "../data/useServers.ts";
import { DesktopRow, SeenServiceRow, ServerRow } from "./ServerRows.tsx";
import {
  cellText,
  checkoutGroupsOf,
  checkoutKind,
  columnsOf,
  isActive,
  isActiveCheckout,
  isForeign,
  isLocked,
  rowKey,
  summaryOf,
  summaryText,
  toneOf,
  type ServerCheckout,
  type ServerLike,
  type ServersProject,
} from "./servers.ts";
import styles from "./ServerProject.module.css";

export interface ProjectHandlers {
  // A checkout's folder, null for the project's services.
  onAction(checkout: string | null, servers: ServerLike[], action: ServerAction): void;
  onLog(checkout: ServerCheckout | null, server: ServerLike): void;
  onSettings(checkout: string | null, server: ServerLike, change: { isKeepAlive?: boolean; isRestartOnChange?: boolean }): void;
  onProjectSettings(): void;
  // `servers` FR-18, FR-19: the idle fold and a checkout's rows, opened or folded.
  onIdleFold(): void;
  onRows(checkout: string, isOpen: boolean): void;
}

// `servers` FR-18, FR-19: what the person opened, and the worktrees seen active since the page opened.
export interface ProjectFolds {
  isIdleOpen: boolean;
  openRows: Readonly<Record<string, boolean>>;
  seenActive: ReadonlySet<string>;
}

interface Shared {
  now: number;
  busy: ReadonlySet<string>;
  errors: ReadonlyMap<string, string>;
  handlers: ProjectHandlers;
}

const startable = (s: ServerLike) => !isActive(s) && !isLocked(s);
const stoppable = (s: ServerLike) => isActive(s) && !isLocked(s) && !isForeign(s);

// `servers` FR-02: one checkout's compact row, a cell per component; FR-03 to FR-09: its full rows below while open.
function CheckoutRows({ checkout, columns, isOpen, now, busy, errors, handlers }: Shared & { checkout: ServerCheckout; columns: string[]; isOpen: boolean }) {
  const canStart = checkout.heldBy === null;
  const toStart = canStart ? checkout.servers.filter(startable) : [];
  const toStop = checkout.servers.filter(stoppable);
  const foreign = checkout.servers.filter(isForeign);
  const isBusy = checkout.servers.some((s) => busy.has(rowKey(checkout.root, s.name)));
  const branch = checkout.branch ?? "—";
  return (
    <>
      <tr className={styles.row}>
        <td className={styles.coCell}>
          <span className={styles.branch} title={checkout.root}>
            <BranchIcon />
            {branch}
          </span>
          {checkout.isBase && <span className={`${styles.chip} ${styles.base}`}>{checkoutKind(checkout)}</span>}
          {checkout.slot !== null && <span className={styles.chip}>{t("servers.checkout.slot", { slot: checkout.slot })}</span>}
          {checkout.holdsPorts && <span className={styles.chip}>{t("servers.checkout.holdsPorts")}</span>}
        </td>
        {columns.map((name) => {
          const s = checkout.servers.find((x) => x.name === name);
          if (s === undefined)
            return (
              <td key={name} className={`${styles.c} ${styles.absent}`}>
                —
              </td>
            );
          const detail = cellText(s, now);
          const tone = toneOf(s);
          return (
            <td key={name} className={styles.c}>
              <span className={`${styles.cell} ${tone === "stop" ? "" : styles.on}`}>
                <i className={`${styles.dot} ${styles[tone]}`} />
                <span className={styles.cname}>{name}</span>
                <span className={styles.port}>
                  {s.port ?? "—"}
                  {detail && ` · ${detail}`}
                </span>
              </span>
            </td>
          );
        })}
        <td className={styles.ra}>
          {toStart.length > 0 && (
            <IconButton label={t("servers.checkout.startAll")} disabled={isBusy} onClick={() => handlers.onAction(checkout.root, toStart, "start")}>
              <PlayIcon />
            </IconButton>
          )}
          {toStop.length > 0 && (
            <>
              <IconButton label={t("servers.checkout.restartAll")} disabled={isBusy} onClick={() => handlers.onAction(checkout.root, toStop, "restart")}>
                <RefreshIcon />
              </IconButton>
              <IconButton label={t("servers.checkout.stopAll")} disabled={isBusy} onClick={() => handlers.onAction(checkout.root, toStop, "stop")}>
                <StopIcon />
              </IconButton>
            </>
          )}
          <span className={`${styles.chevron} ${isOpen ? styles.open : ""}`}>
            <IconButton label={t(isOpen ? "servers.checkout.close" : "servers.checkout.open", { branch })} aria-expanded={isOpen} onClick={() => handlers.onRows(checkout.root, !isOpen)}>
              <ChevronRightIcon />
            </IconButton>
          </span>
        </td>
      </tr>
      {isOpen && (
        <tr className={styles.exp}>
          <td colSpan={columns.length + 2}>
            <div className={styles.expHead}>
              <span className={styles.path} title={checkout.root}>
                {checkoutKind(checkout)} · {checkout.root}
              </span>
              {foreign.length > 0 && (
                <Button size="sm" variant="ghost" disabled={isBusy} onClick={() => handlers.onAction(checkout.root, foreign, "take-over")}>
                  <RefreshIcon />
                  {t("servers.checkout.takeOverAll")}
                </Button>
              )}
            </div>
            {checkout.error !== null && <p className={styles.empty}>{t("servers.checkout.error", { error: checkout.error })}</p>}
            {checkout.heldBy !== null && (
              <p className={styles.empty}>{t("servers.checkout.heldBy", { branch: checkout.heldBy.branch ?? "—", components: checkout.heldBy.components.join(", ") })}</p>
            )}
            {checkout.desktopPorts.length > 0 && <DesktopRow ports={checkout.desktopPorts} />}
            {checkout.servers.map((s) => {
              const key = rowKey(checkout.root, s.name);
              return (
                <ServerRow
                  key={s.name}
                  server={s}
                  now={now}
                  isBusy={busy.has(key)}
                  canStart={canStart}
                  error={errors.get(key) ?? null}
                  handlers={{
                    onAction: (action) => handlers.onAction(checkout.root, [s], action),
                    onLog: () => handlers.onLog(checkout, s),
                    onKeepAlive: (isKeepAlive) => handlers.onSettings(checkout.root, s, { isKeepAlive }),
                    onRestartOnChange: (isRestartOnChange) => handlers.onSettings(checkout.root, s, { isRestartOnChange }),
                  }}
                />
              );
            })}
          </td>
        </tr>
      )}
    </>
  );
}

// `servers` FR-02, FR-10, FR-13: one project, its checkouts' table, then its services; FR-17: folded, its header alone.
export function ServerProject({
  project,
  logo,
  isFolded,
  onFold,
  folds,
  ...shared
}: Shared & {
  project: ServersProject;
  logo: Logo;
  isFolded: boolean;
  onFold: () => void;
  folds: ProjectFolds;
}) {
  const counts = summaryOf([project]).map((c) => summaryText(c.kind, c.count));
  const header = [counts.length > 0 ? counts.join(" · ") : t("servers.project.nothingRunning"), tn("servers.project.checkouts", project.checkouts.length)].join(" · ");
  return (
    <section className={styles.project}>
      <h2 className={styles.head}>
        <span className={`${styles.chevron} ${styles.headChevron} ${isFolded ? "" : styles.open}`}>
          <IconButton label={t(isFolded ? "servers.project.unfold" : "servers.project.fold", { project: project.name })} aria-expanded={!isFolded} onClick={onFold}>
            <ChevronRightIcon />
          </IconButton>
        </span>
        <LogoTile logo={logo} />
        {project.name}
        {project.fixedPorts && <span className={`${styles.chip} ${styles.fixed}`}>{t("servers.project.fixedPorts")}</span>}
        <span className={styles.count}>{project.manifest === "missing" ? t("servers.project.noManifest") : header}</span>
        {project.manifest === "ok" && (
          <Button size="sm" variant="ghost" onClick={shared.handlers.onProjectSettings}>
            <GearIcon />
            {t("servers.project.settings")}
          </Button>
        )}
      </h2>
      {!isFolded && <Body project={project} folds={folds} {...shared} />}
    </section>
  );
}

function Body({ project, folds, ...shared }: Shared & { project: ServersProject; folds: ProjectFolds }) {
  const { handlers, now, busy, errors } = shared;
  const hasServices = project.services.length + project.seenServices.length > 0;
  const columns = columnsOf(project);
  const { base, active, idle } = checkoutGroupsOf(project.checkouts, folds.seenActive);
  // `servers` FR-19: an active checkout's rows open by default, an idle one's folded, until the person chooses.
  const rows = (c: ServerCheckout) => (
    <CheckoutRows key={c.root} checkout={c} columns={columns} isOpen={folds.openRows[c.root] ?? (isActiveCheckout(c) || folds.seenActive.has(c.root))} {...shared} />
  );
  return (
    <>
      {project.manifest === "missing" && (
        <p className={styles.empty}>
          <b>{t("servers.project.noManifestTitle")}</b>
          {t("servers.project.noManifestHint")} <span className={styles.mono}>/selo-flow:setup</span>
        </p>
      )}
      {project.manifest === "error" && <p className={styles.empty}>{t("servers.project.manifestError", { error: project.error ?? "" })}</p>}
      {project.checkouts.length > 0 && (
        <table className={styles.tbl}>
          <thead>
            <tr>
              <th>{t("servers.checkout.column")}</th>
              {columns.map((name) => (
                <th key={name}>{name}</th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>
            {base !== undefined && rows(base)}
            {active.map(rows)}
            {idle.length > 0 && (
              <tr className={styles.foldRow}>
                <td colSpan={columns.length + 2}>
                  <span className={`${styles.chevron} ${folds.isIdleOpen ? styles.open : ""}`}>
                    <IconButton label={t(folds.isIdleOpen ? "servers.idle.close" : "servers.idle.open")} aria-expanded={folds.isIdleOpen} onClick={handlers.onIdleFold}>
                      <ChevronRightIcon />
                    </IconButton>
                  </span>
                  <b>{tn("servers.idle.title", idle.length)}</b>
                  {!folds.isIdleOpen && <span className={styles.names}>{idle.map((c) => c.worktree ?? c.branch ?? "—").join(", ")}</span>}
                </td>
              </tr>
            )}
            {folds.isIdleOpen && idle.map(rows)}
          </tbody>
        </table>
      )}
      {hasServices && (
        <div className={styles.co}>
          <div className={styles.svcHead}>
            {t("servers.services.title")}
            <span className={styles.hint}>{t("servers.services.hint")}</span>
          </div>
          {project.services.map((s) => {
            const key = rowKey(null, s.name);
            return (
              <ServerRow
                key={s.name}
                server={s}
                now={now}
                isBusy={busy.has(key)}
                canStart
                error={errors.get(key) ?? null}
                handlers={{
                  onAction: (action) => handlers.onAction(null, [s], action),
                  onLog: () => handlers.onLog(null, s),
                  onKeepAlive: (isKeepAlive) => handlers.onSettings(null, s, { isKeepAlive }),
                  onRestartOnChange: () => undefined,
                }}
              />
            );
          })}
          {project.seenServices.map((s) => (
            <SeenServiceRow key={s.name} service={s} />
          ))}
        </div>
      )}
    </>
  );
}
