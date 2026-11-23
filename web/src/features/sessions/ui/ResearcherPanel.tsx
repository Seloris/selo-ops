import type { ReactNode } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { CloseIcon, SearchIcon } from "../../../shared/ui/icons.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { Tag } from "../../../shared/ui/Tag.tsx";
import styles from "./ResearcherPanel.module.css";

// sessions-live FR-130: the project's research panel in the detail's place, « Recherches de {projet} » (`name`, the
// project's), its model and proposals waiting, the asking
// (`ask`, the projects' form), « Voir la session », then every question of the project (`questions`, the projects' list);
// full screen below 640 px.
export function ResearcherPanel({
  name,
  modelLabel,
  toValidate,
  ask,
  questions,
  isLoading,
  error,
  onViewSession,
  onClose,
}: {
  name: string;
  modelLabel: string | null;
  toValidate: number;
  ask: ReactNode;
  questions: ReactNode;
  isLoading: boolean;
  error: string | null;
  // Absent while it has no session.
  onViewSession?: () => void;
  onClose: () => void;
}) {
  return (
    <section className={styles.panel} aria-label={t("sessions.researcher.panel", { name })}>
      <header className={styles.head}>
        <span className={styles.icon}>
          <SearchIcon />
        </span>
        <span className={styles.name}>{t("sessions.researcher.panel", { name })}</span>
        {modelLabel !== null && <Tag size="sm">{modelLabel}</Tag>}
        {toValidate > 0 && <span className={styles.count}>{t("sessions.researcher.toValidate", { count: toValidate })}</span>}
        <span className={styles.end}>
          {onViewSession && (
            <Button size="sm" variant="ghost" onClick={onViewSession}>
              {t("sessions.researcher.viewSession")}
            </Button>
          )}
          <IconButton label={t("sessions.researcher.close")} onClick={onClose}>
            <CloseIcon />
          </IconButton>
        </span>
      </header>
      {ask}
      {isLoading ? <LoadingState>{t("sessions.researcher.loading")}</LoadingState> : error !== null ? <ErrorMessage>{t("sessions.researcher.loadError", { message: error })}</ErrorMessage> : questions}
    </section>
  );
}
