import type { ReactNode } from "react";
import { Link } from "react-router";
import type { components } from "../../../api/schema.d.ts";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { CodeIcon, PlayIcon, RefreshIcon, StopIcon, TerminalIcon, WarningIcon } from "../../../shared/ui/icons.tsx";
import { Switch } from "../../../shared/ui/Switch.tsx";
import type { ServerAction } from "../data/useServers.ts";
import { ageText, givenUpText, hostOf, isActive, isLocked, launcherOf, sinceText, stateText, toneOf, type ServerLike, type Tone } from "./servers.ts";
import styles from "./ServerRows.module.css";

type SeenServiceState = components["schemas"]["SeenServiceState"];

export function StatePill({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`${styles.state} ${styles[tone]}`}>{children}</span>;
}

function Url({ url, isLive }: { url: string | null; isLive: boolean }) {
  if (url === null) return <span className={`${styles.url} ${styles.off}`}>—</span>;
  return isLive ? (
    <a className={styles.url} href={url} target="_blank" rel="noreferrer">
      {hostOf(url)}
    </a>
  ) : (
    <span className={`${styles.url} ${styles.off}`}>{hostOf(url)}</span>
  );
}

function By({ server }: { server: ServerLike }) {
  const launcher = launcherOf(server);
  if (launcher === null) return null;
  if (launcher.kind !== "session")
    return (
      <span className={styles.by}>
        {t("servers.by.prefix")} <b>{t(`servers.by.${launcher.kind}`)}</b>
      </span>
    );
  const name = t("servers.by.session", { title: launcher.title });
  return (
    <span className={styles.by}>
      {t("servers.by.prefix")}{" "}
      {launcher.isLinkable && launcher.sessionId !== null ? (
        <Link to={`/?session=${encodeURIComponent(launcher.sessionId)}`} title={t("servers.by.sessionTitle")}>
          {name}
        </Link>
      ) : (
        <b>{t("servers.by.sessionEnded", { name })}</b>
      )}
    </span>
  );
}

export function Note({ tone, lead, icon, children, actions }: { tone?: "warn" | "crash"; lead?: string; icon?: ReactNode; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className={`${styles.note} ${tone ? styles[tone] : ""}`}>
      {lead && (
        <span className={styles.lead}>
          {icon}
          {lead}
        </span>
      )}
      {children}
      {actions && <span className={styles.push}>{actions}</span>}
    </div>
  );
}

export interface RowHandlers {
  onAction(action: ServerAction): void;
  onLog(): void;
  onKeepAlive(value: boolean): void;
  onRestartOnChange(value: boolean): void;
}

// `servers` FR-03 to FR-09: one component of a checkout, or one service of the project's selo.yaml (FR-10).
export function ServerRow({
  server,
  now,
  isBusy,
  canStart,
  error,
  handlers,
}: {
  server: ServerLike;
  now: number;
  isBusy: boolean;
  // `servers` FR-08: a checkout of a fixed-ports project that does not hold them starts nothing.
  canStart: boolean;
  // `servers` FR-09: the last refused action's reason.
  error: string | null;
  handlers: RowHandlers;
}) {
  const foreign = "foreign" in server ? server.foreign : null;
  const isLockedRow = isLocked(server);
  // A service answering with no record was started outside selo: reused, never stopped from here.
  const isOutside = "isOutside" in server && server.isOutside;
  const isActing = !isLockedRow && !isOutside && foreign === null;
  const active = isActive(server);
  const since = sinceText(server, now);
  const keepAliveTitle = foreign !== null ? t("servers.row.afterTakeOver") : undefined;

  return (
    <div className={styles.srv}>
      <StatePill tone={toneOf(server)}>{stateText(server)}</StatePill>
      <span className={styles.name} title={server.name}>{server.name}</span>
      <Url url={server.url} isLive={active} />
      <span className={styles.since}>
        {since || "—"}
        <By server={server} />
      </span>
      <span className={styles.opts}>
        {isLockedRow ? null : (
          <>
            {!isOutside && (
              <Switch size="sm" label={t("servers.row.keepAlive")} checked={server.isKeepAlive} disabled={!isActing || isBusy} title={keepAliveTitle} onChange={handlers.onKeepAlive} />
            )}
            {"reloads" in server ? (
              server.reloads ? (
                <span className={styles.self}>{t("servers.row.reloads")}</span>
              ) : (
                <Switch size="sm" label={t("servers.row.restartOnChange")} checked={server.isRestartOnChange} disabled={!isActing || isBusy} title={keepAliveTitle} onChange={handlers.onRestartOnChange} />
              )
            ) : (
              <span className={styles.self}>{server.usedBy.length > 0 ? t("servers.row.usedBy", { names: server.usedBy.join(", ") }) : null}</span>
            )}
            {isOutside && <span className={styles.self}>{t("servers.row.outside")}</span>}
          </>
        )}
      </span>
      <span className={styles.acts}>
        {!isLockedRow && (
          <IconButton label={server.hasLog ? t("servers.row.log") : t("servers.row.noLog")} disabled={!server.hasLog} onClick={handlers.onLog}>
            <TerminalIcon />
          </IconButton>
        )}
        {isActing && !active && canStart && (
          <IconButton label={t("servers.row.start")} disabled={isBusy} onClick={() => handlers.onAction("start")}>
            <PlayIcon />
          </IconButton>
        )}
        {isActing && active && (
          <>
            <IconButton label={t("servers.row.restart")} disabled={isBusy} onClick={() => handlers.onAction("restart")}>
              <RefreshIcon />
            </IconButton>
            <IconButton label={t("servers.row.stop")} disabled={isBusy} onClick={() => handlers.onAction("stop")}>
              <StopIcon />
            </IconButton>
          </>
        )}
      </span>
      {isLockedRow && <span className={styles.wide}>{t("servers.row.demoLocked")}</span>}
      {server.state === "crashed" && server.lastLine !== null && server.givenUp === null && (
        <Note
          tone="crash"
          lead={t("servers.row.lastLine")}
          icon={<WarningIcon />}
          actions={
            server.hasLog && (
              <Button size="sm" variant="ghost" onClick={handlers.onLog}>
                {t("servers.row.seeLog")}
              </Button>
            )
          }
        >
          <code>{server.lastLine}</code>
        </Note>
      )}
      {server.givenUp !== null && !active && (
        <Note
          tone="warn"
          lead={givenUpText(server.givenUp)}
          icon={<WarningIcon />}
          actions={
            <>
              {canStart && (
                <Button size="sm" disabled={isBusy} onClick={() => handlers.onAction("start")}>
                  {t("servers.row.retry")}
                </Button>
              )}
              {server.hasLog && (
                <Button size="sm" variant="ghost" onClick={handlers.onLog}>
                  {t("servers.row.log")}
                </Button>
              )}
            </>
          }
        >
          {server.givenUp.line !== null && <span className={styles.muted}>· <code>{server.givenUp.line}</code></span>}
        </Note>
      )}
      {"changes" in server && server.changes !== null && active && (
        <Note
          tone="warn"
          lead={t("servers.row.changed")}
          icon={<CodeIcon />}
          actions={
            <Button size="sm" disabled={isBusy} onClick={() => handlers.onAction("restart")}>
              {t("servers.row.restart")}
            </Button>
          }
        >
          <span className={styles.muted}>
            {tn("servers.row.changedFiles", server.changes.count, {
              folder: server.changes.folder,
              age: ageText(now - Date.parse(server.changes.newestAt)),
            })}
          </span>
        </Note>
      )}
      {foreign !== null && (
        <Note
          lead={t("servers.row.process")}
          icon={<TerminalIcon />}
          actions={
            <Button size="sm" disabled={isBusy} onClick={() => handlers.onAction("take-over")}>
              {t("servers.row.takeOver")}
            </Button>
          }
        >
          <code>{foreign.program ?? "?"}</code>
          <span className={styles.muted}>{t("servers.row.processDetail", { pid: foreign.pid, folder: foreign.folder })}</span>
        </Note>
      )}
      {"missingServices" in server &&
        server.missingServices.map((service) => (
          <span key={service} className={styles.need}>
            {t("servers.row.needs", { service, component: server.name })}
          </span>
        ))}
      {error !== null && (
        <Note tone="crash" icon={<WarningIcon />} lead={error} />
      )}
    </div>
  );
}

// `servers` FR-10: a service « vu seulement » (`server` BR-09): shown, never started nor stopped.
export function SeenServiceRow({ service }: { service: SeenServiceState }) {
  const where = service.port !== null ? `localhost:${String(service.port)}` : service.windowsService !== null ? t("servers.seen.windowsService", { name: service.windowsService }) : t("servers.seen.process", { name: service.processName ?? "" });
  return (
    <div className={styles.srv}>
      <StatePill tone={service.isRunning ? "run" : "stop"}>{t(service.isRunning ? "servers.state.running" : "servers.state.stopped")}</StatePill>
      <span className={styles.name} title={service.name}>{service.name}</span>
      <span className={`${styles.url} ${styles.off}`}>{where}</span>
      <span className={styles.since}>—</span>
      <span className={styles.opts}>
        <span className={styles.self}>{t("servers.seen.only")}</span>
      </span>
      <span className={styles.acts} />
    </div>
  );
}

// `servers` FR-08, `server` BR-10: Selo Ops' own reserved ports, read only.
export function DesktopRow({ ports }: { ports: number[] }) {
  return (
    <div className={styles.srv}>
      <StatePill tone="run">{t("servers.state.running")}</StatePill>
      <span className={styles.name} title={t("servers.desktop.name")}>{t("servers.desktop.name")}</span>
      <span className={`${styles.url} ${styles.off}`}>127.0.0.1:{ports[0]}</span>
      <span className={styles.since}>
        <span className={styles.by}>
          {t("servers.by.prefix")} <b>{t("servers.by.desktop")}</b>
        </span>
      </span>
      <span className={styles.wide}>{t("servers.desktop.locked", { ports: ports.join(", ") })}</span>
    </div>
  );
}
