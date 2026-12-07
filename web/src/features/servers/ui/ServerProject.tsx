import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { BranchIcon, ChevronRightIcon, GearIcon, PlayIcon, RefreshIcon, StopIcon } from "../../../shared/ui/icons.tsx";
import { LogoTile } from "../../sessions/ui/ProjectLogo.tsx";
import type { Logo } from "../../sessions/ui/projectLogo.ts";
import type { ServerAction } from "../data/useServers.ts";
import { DesktopRow, SeenServiceRow, ServerRow } from "./ServerRows.tsx";
import { checkoutKind, isActive, isForeign, isLocked, rowKey, summaryOf, summaryText, type ServerCheckout, type ServerLike, type ServersProject } from "./servers.ts";
import styles from "./ServerProject.module.css";

export interface ProjectHandlers {
  // A checkout's folder, null for the project's services.
  onAction(checkout: string | null, servers: ServerLike[], action: ServerAction): void;
  onLog(checkout: ServerCheckout | null, server: ServerLike): void;
  onSettings(checkout: string | null, server: ServerLike, change: { isKeepAlive?: boolean; isRestartOnChange?: boolean }): void;
  onProjectSettings(): void;
}

const startable = (s: ServerLike) => !isActive(s) && !isLocked(s);
const stoppable = (s: ServerLike) => isActive(s) && !isLocked(s) && !isForeign(s);

function Checkout({
  checkout,
  now,
  busy,
  errors,
  handlers,
}: {
  checkout: ServerCheckout;
  now: number;
  busy: ReadonlySet<string>;
  errors: ReadonlyMap<string, string>;
  handlers: ProjectHandlers;
}) {
  const canStart = checkout.heldBy === null;
  const toStart = canStart ? checkout.servers.filter(startable) : [];
  const toStop = checkout.servers.filter(stoppable);
  const foreign = checkout.servers.filter(isForeign);
  const isBusy = checkout.servers.some((s) => busy.has(rowKey(checkout.root, s.name)));
  return (
    <div className={styles.co}>
      <div className={styles.coHead}>
        <span className={styles.branch}>
          <BranchIcon />
          {checkout.branch ?? "—"}
        </span>
        <span className={`${styles.chip} ${checkout.isBase ? styles.base : ""}`}>{checkoutKind(checkout)}</span>
        {checkout.slot !== null && <span className={styles.chip}>{t("servers.checkout.slot", { slot: checkout.slot })}</span>}
        {checkout.holdsPorts && <span className={styles.chip}>{t("servers.checkout.holdsPorts")}</span>}
        <span className={styles.path} title={checkout.root}>
          {checkout.root}
        </span>
        <span className={styles.coActs}>
          {toStart.length > 0 && (
            <Button size="sm" variant="ghost" disabled={isBusy} onClick={() => handlers.onAction(checkout.root, toStart, "start")}>
              <PlayIcon />
              {t("servers.checkout.startAll")}
            </Button>
          )}
          {toStop.length > 0 && (
            <>
              <Button size="sm" variant="ghost" disabled={isBusy} onClick={() => handlers.onAction(checkout.root, toStop, "restart")}>
                <RefreshIcon />
                {t("servers.checkout.restartAll")}
              </Button>
              <Button size="sm" variant="ghost" disabled={isBusy} onClick={() => handlers.onAction(checkout.root, toStop, "stop")}>
                <StopIcon />
                {t("servers.checkout.stopAll")}
              </Button>
            </>
          )}
          {foreign.length > 0 && (
            <Button size="sm" variant="ghost" disabled={isBusy} onClick={() => handlers.onAction(checkout.root, foreign, "take-over")}>
              <RefreshIcon />
              {t("servers.checkout.takeOverAll")}
            </Button>
          )}
        </span>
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
    </div>
  );
}

// `servers` FR-02, FR-10, FR-13: one project, its checkouts (the base first), then its services; FR-17: folded, its header alone.
export function ServerProject({
  project,
  logo,
  now,
  busy,
  errors,
  isFolded,
  onFold,
  handlers,
}: {
  project: ServersProject;
  logo: Logo;
  now: number;
  busy: ReadonlySet<string>;
  errors: ReadonlyMap<string, string>;
  isFolded: boolean;
  onFold: () => void;
  handlers: ProjectHandlers;
}) {
  const counts = summaryOf([project]).map((c) => summaryText(c.kind, c.count));
  return (
    <section className={styles.project}>
      <h2 className={styles.head}>
        <span className={`${styles.chevron} ${isFolded ? "" : styles.open}`}>
          <IconButton label={t(isFolded ? "servers.project.unfold" : "servers.project.fold", { project: project.name })} aria-expanded={!isFolded} onClick={onFold}>
            <ChevronRightIcon />
          </IconButton>
        </span>
        <LogoTile logo={logo} />
        {project.name}
        {project.fixedPorts && <span className={`${styles.chip} ${styles.fixed}`}>{t("servers.project.fixedPorts")}</span>}
        <span className={styles.count}>{project.manifest === "missing" ? t("servers.project.noManifest") : counts.join(" · ")}</span>
        {project.manifest === "ok" && (
          <Button size="sm" variant="ghost" onClick={handlers.onProjectSettings}>
            <GearIcon />
            {t("servers.project.settings")}
          </Button>
        )}
      </h2>
      {!isFolded && <Body project={project} now={now} busy={busy} errors={errors} handlers={handlers} />}
    </section>
  );
}

function Body({ project, now, busy, errors, handlers }: { project: ServersProject; now: number; busy: ReadonlySet<string>; errors: ReadonlyMap<string, string>; handlers: ProjectHandlers }) {
  const hasServices = project.services.length + project.seenServices.length > 0;
  return (
    <>
      {project.manifest === "missing" && (
        <p className={styles.empty}>
          <b>{t("servers.project.noManifestTitle")}</b>
          {t("servers.project.noManifestHint")} <span className={styles.mono}>/selo-flow:setup</span>
        </p>
      )}
      {project.manifest === "error" && <p className={styles.empty}>{t("servers.project.manifestError", { error: project.error ?? "" })}</p>}
      {project.checkouts.map((c) => (
        <Checkout key={c.root} checkout={c} now={now} busy={busy} errors={errors} handlers={handlers} />
      ))}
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
