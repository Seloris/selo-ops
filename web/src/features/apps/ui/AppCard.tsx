import { Link } from "react-router";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button, ButtonLink } from "../../../shared/ui/Button.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { OpenIcon, PlayIcon, StopIcon } from "../../../shared/ui/icons.tsx";
import { LogoTile } from "../../sessions/ui/ProjectLogo.tsx";
import type { Logo } from "../../sessions/ui/projectLogo.ts";
import { StatePill } from "../../servers/ui/ServerRows.tsx";
import { ageText, hostOf, type Tone } from "../../servers/ui/servers.ts";
import { actionsOf, heldByText, nameOf, type App } from "./apps.ts";
import styles from "./AppCard.module.css";

const TONE: Record<App["state"], Tone> = { running: "run", starting: "start", stopped: "stop", crashed: "crash" };

// `apps` FR-02 to FR-04: one app's card, its state, its URL and its actions.
export function AppCard({
  app,
  logo,
  now,
  isBusy,
  error,
  onStart,
  onOpen,
  onStop,
}: {
  app: App;
  logo: Logo;
  now: number;
  isBusy: boolean;
  error: string | null;
  onStart(): void;
  onOpen(): void;
  onStop(): void;
}) {
  const actions = actionsOf(app);
  const isActive = app.state === "running" || app.state === "starting";
  return (
    <article className={styles.card}>
      <div className={styles.head}>
        <LogoTile logo={logo} name={app.projectName} />
        <div className={styles.title}>
          <h2 className={styles.name}>{nameOf(app)}</h2>
          {app.description !== null && <p className={styles.description}>{app.description}</p>}
        </div>
      </div>
      <div className={styles.status}>
        <StatePill tone={TONE[app.state]}>{t(`servers.state.${app.state}`)}</StatePill>
        {isActive && app.url !== null && <span className={styles.url}>{hostOf(app.url)}</span>}
        {isActive && app.startedAt !== null && <span className={styles.since}>{t("servers.since.running", { age: ageText(now - Date.parse(app.startedAt)) })}</span>}
      </div>
      {app.state === "crashed" && app.lastLine !== null && (
        <p className={styles.lastLine}>
          <b>{t("servers.row.lastLine")}</b> <code>{app.lastLine}</code>
        </p>
      )}
      {app.heldBy !== null && !isActive && <p className={styles.held}>{t("servers.checkout.heldBy", heldByText(app.heldBy))}</p>}
      {error !== null && <ErrorMessage>{error}</ErrorMessage>}
      <div className={styles.actions}>
        {actions.includes("start") && (
          <Button size="sm" variant="primary" disabled={isBusy} onClick={onStart}>
            <PlayIcon />
            {t("apps.card.start")}
          </Button>
        )}
        {actions.includes("open") && app.url !== null && (
          <>
            {/* `apps` FR-07: the app in Selo Ops, over the page. */}
            <Button size="sm" variant="primary" disabled={isBusy} onClick={onOpen}>
              <OpenIcon />
              {t("apps.card.open")}
            </Button>
            {/* `apps` FR-03: a plain link, in a new tab (the default browser from the desktop app, `desktop` FR-12); disabled while an action is under way. */}
            <ButtonLink size="sm" href={app.url} target="_blank" rel="noopener" aria-disabled={isBusy || undefined}>
              {t("apps.card.openBrowser")}
            </ButtonLink>
          </>
        )}
        {actions.includes("stop") && (
          <Button size="sm" disabled={isBusy} onClick={onStop}>
            <StopIcon />
            {t("apps.card.stop")}
          </Button>
        )}
        <Link className={styles.servers} to="/servers">
          {t("apps.card.servers")}
        </Link>
      </div>
    </article>
  );
}
