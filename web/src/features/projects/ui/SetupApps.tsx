import { t } from "../../../shared/lib/i18n/index.ts";
import { Button, ButtonLink } from "../../../shared/ui/Button.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { OpenIcon, PlayIcon } from "../../../shared/ui/icons.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { guideStateOf, type App } from "../../apps/ui/apps.ts";
import { heldText } from "../../servers/ui/servers.ts";
import styles from "./SetupApps.module.css";

// projects FR-48: the project's apps at the end of its add's guide, each started by its own click (`apps` FR-03).
export function SetupApps({
  apps,
  readError,
  starting,
  errors,
  onStart,
}: {
  // undefined until read.
  apps: App[] | undefined;
  readError: string | null;
  // By component: a start asked and not answered yet, and its refusal, in the page's words.
  starting: ReadonlySet<string>;
  errors: ReadonlyMap<string, string>;
  onStart(app: App): void;
}) {
  const appRow = (app: App) => {
    const state = starting.has(app.component) ? "starting" : guideStateOf(app);
    const error = errors.get(app.component) ?? (app.state !== "crashed" ? null : app.lastLine === null ? t("projects.setup.appCrashedSilent") : t("projects.setup.appCrashed", { line: app.lastLine }));
    const isAlone = apps?.length === 1;
    return (
      <li key={app.component} className={styles.app}>
        {state === "start" || state === "starting" ? (
          <Button size="sm" disabled={state === "starting"} onClick={() => onStart(app)}>
            <PlayIcon />
            {state === "starting" ? t("projects.setup.appStarting") : isAlone ? t("projects.setup.launchApp") : t("projects.setup.launchAppOf", { component: app.component })}
          </Button>
        ) : state === "open" && app.url !== null ? (
          <ButtonLink size="sm" href={app.url} target="_blank" rel="noopener">
            <OpenIcon />
            {t("apps.card.openBrowser")}
          </ButtonLink>
        ) : (
          <span className={styles.note}>{state === "held" && app.heldBy !== null ? heldText(app.heldBy) : t("projects.setup.appRunning")}</span>
        )}
        {/* The button no longer names it once started. */}
        {!isAlone && state !== "start" && <span className={styles.note}>{app.component}</span>}
        {error !== null && state !== "starting" && (
          <div className={styles.error}>
            <ErrorMessage>{error}</ErrorMessage>
          </div>
        )}
      </li>
    );
  };

  return (
    <section className={styles.apps} aria-labelledby="setup-apps-title">
      <h3 id="setup-apps-title" className={styles.title}>
        {t("projects.setup.apps")}
      </h3>
      {apps !== undefined ? (
        apps.length === 0 ? (
          <p className={styles.note}>{t("projects.setup.noApp")}</p>
        ) : (
          <ul className={styles.list}>{apps.map(appRow)}</ul>
        )
      ) : readError !== null ? (
        <ErrorMessage>{t("projects.setup.appsError", { message: readError })}</ErrorMessage>
      ) : (
        <LoadingState>{t("projects.setup.appsLoading")}</LoadingState>
      )}
    </section>
  );
}
