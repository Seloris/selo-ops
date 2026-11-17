import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { PlusIcon, RefreshIcon } from "../../../shared/ui/icons.tsx";
import { StatusDot } from "../../../shared/ui/StatusDot.tsx";
import type { Counts } from "../data/sessionView.ts";
import styles from "./SessionsHeader.module.css";

// sessions-live FR-01, FR-02 and FR-43: the page's part of the header's line (`app` FR-03).
export function SessionsHeader({
  counts,
  updatedSeconds,
  isRefreshing,
  plugins,
  newSessionOff,
  onNewSession,
}: {
  counts: Counts | null;
  updatedSeconds: number | null;
  isRefreshing: boolean;
  // The installed selo plugins' versions, already worded; null when unknown.
  plugins: string | null;
  // FR-60: why « Nouvelle session » is disabled (the CLI mode off, the API unreachable), worded; null while it is not.
  newSessionOff: string | null;
  onNewSession(): void;
}) {
  return (
    <div className={styles.top}>
      <h1 className={styles.title}>{t("sessions.page.title")}</h1>
      {counts && (
        <p className={styles.sub}>
          <span className={styles.counts}>
            {tn("sessions.subtitle.open", counts.open)} · {tn("sessions.subtitle.projects", counts.projects)} ·
          </span>
          <span className={styles.todo}>
            <StatusDot tone="warn" />
            <b>{t("sessions.subtitle.todo", { count: counts.todo })}</b>
          </span>
        </p>
      )}
      <span className={styles.grow} />
      {/* FR-02: the plugins' versions in its tooltip. */}
      {updatedSeconds !== null && (
        <span className={styles.updated} title={plugins ? `${t("sessions.updated.plugins")} : ${plugins}` : undefined}>
          <span className={isRefreshing ? styles.spin : ""}>
            <RefreshIcon />
          </span>
          {t("sessions.updated.text", { seconds: updatedSeconds })}
        </span>
      )}
      {/* FR-43: below 640 px, its icon alone. */}
      <Button size="sm" aria-label={t("sessions.new.open")} title={newSessionOff ?? t("sessions.new.open")} disabled={newSessionOff !== null} onClick={onNewSession}>
        <PlusIcon />
        <span className={styles.newLabel}>{t("sessions.new.open")}</span>
      </Button>
    </div>
  );
}
