import { useRef } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { useNow } from "../../../shared/lib/useNow.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { GearIcon, RefreshIcon } from "../../../shared/ui/icons.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { Modal } from "../../../shared/ui/Modal.tsx";
import { useServersQuery } from "../data/useServers.ts";
import { ServerProjectBody } from "../ui/ServerProject.tsx";
import { projectSummaryText } from "../ui/servers.ts";
import styles from "./ServerModal.module.css";
import { useServerControls } from "./useServerControls.tsx";

// `sessions-live` FR-179: one project's servers, the content of its block on the servers page (`servers` FR-02 to FR-12)
// in a window, its header the window's title; `isInline` in the zone of a session's detail, as the Dashboard Projet.
export function ServerModal({ projectId, isInline = false, onClose }: { projectId: string; isInline?: boolean; onClose(): void }) {
  const query = useServersQuery();
  const now = useNow(5_000);
  const project = query.data?.projects.find((p) => p.id === projectId);
  const windowRef = useRef<HTMLDivElement>(null);
  const controls = useServerControls(project === undefined ? [] : [project], { windowRef });
  return (
    // display: contents, so that an inline window still fills the zone the page gives it.
    <div ref={windowRef} className={styles.window}>
      <Modal
        title={t("servers.window.title", { project: project?.name ?? "…" })}
        subtitle={project === undefined || project.manifest === "missing" ? undefined : projectSummaryText(project)}
        aside={
          project?.manifest === "ok" && (
            <Button size="sm" onClick={controls.handlersOf(project).onProjectSettings}>
              <GearIcon />
              {t("servers.project.settings")}
            </Button>
          )
        }
        size="wide"
        inline={isInline}
        isTitleWrapped
        fullscreen={{ enter: t("servers.window.fullscreen"), exit: t("servers.window.exitFullscreen") }}
        closeLabel={t("servers.window.close")}
        onClose={onClose}
      >
        <div className={styles.page}>
          <div className={styles.scroll}>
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
            ) : project === undefined ? (
              <p className={styles.empty}>{t("servers.window.missing")}</p>
            ) : (
              <ServerProjectBody project={project} folds={controls.foldsOf(project)} now={now} busy={controls.busy} errors={controls.errors} handlers={controls.handlersOf(project)} />
            )}
          </div>
          {controls.drawer}
        </div>
      </Modal>
      {controls.confirmDialog}
    </div>
  );
}
