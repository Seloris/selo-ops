import { Link } from "react-router";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import type { SeloUpdateView } from "./seloUpdate.ts";
import styles from "./SeloUpdateAction.module.css";

// projects FR-41: « Mettre à jour » of a project « En retard », « Mise à jour en cours » in its place while its session is open.
export function SeloUpdateAction({ view, projectName, onStart, onOpenSession }: { view: SeloUpdateView; projectName: string; onStart: () => void; onOpenSession?: () => void }) {
  if (view.kind === "open")
    return (
      <Link className={styles.link} to={`/?session=${encodeURIComponent(view.sessionId)}`} onClick={onOpenSession}>
        {t("projects.update.running")}
      </Link>
    );
  return (
    <Button size="sm" aria-label={t("projects.update.startOf", { project: projectName })} title={view.off ?? undefined} disabled={view.off !== null || view.isStarting} onClick={onStart}>
      {t(view.isStarting ? "projects.update.starting" : "projects.update.start")}
    </Button>
  );
}
