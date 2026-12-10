import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { CloseIcon, ServerIcon, WorkbenchIcon } from "../../../shared/ui/icons.tsx";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { KeyCombo } from "../../../shared/ui/KeyCombo.tsx";
import { StatusDot, type DotTone } from "../../../shared/ui/StatusDot.tsx";
import type { Front } from "./detailSwitch.ts";
import styles from "./DetailSwitch.module.css";

// sessions-live FR-123, FR-124: the two folder tabs above the detail's zone while a session and the Dashboard Projet are
// both open, the Dashboard Projet first; the combination that swaps them at the row's end.
// FR-179: `kind`, the « Serveur » window in the Dashboard Projet's place.
export function DetailSwitch({
  kind,
  project,
  readyCount,
  sessionTitle,
  sessionTone,
  front,
  comboParts,
  onShow,
  onCloseWorkbench,
  onCloseSession,
}: {
  kind: "workbench" | "server";
  project: string;
  readyCount: number;
  sessionTitle: string;
  sessionTone: DotTone;
  front: Front;
  comboParts: string[];
  onShow(front: Front): void;
  onCloseWorkbench(): void;
  onCloseSession(): void;
}) {
  const combo = comboParts.join(" + ");
  const isServer = kind === "server";
  return (
    <div className={styles.row} role="group" aria-label={t("sessions.switch.label")}>
      <div className={`${styles.tab} ${styles.board} ${front === "workbench" ? styles.on : ""}`}>
        <button
          type="button"
          className={styles.pick}
          aria-pressed={front === "workbench"}
          title={t(isServer ? "sessions.switch.serverTitle" : "sessions.switch.dashboardTitle", { project, combo })}
          onClick={() => onShow("workbench")}
        >
          {isServer ? <ServerIcon /> : <WorkbenchIcon />}
          <span className={`${styles.label} ${styles.wide}`}>{t(isServer ? "sessions.switch.server" : "sessions.switch.dashboard", { project })}</span>
          <span className={`${styles.label} ${styles.short}`}>{t(isServer ? "sessions.switch.serverShort" : "sessions.switch.dashboardShort")}</span>
          {readyCount > 0 && (
            <span className={styles.badge} title={tn("sessions.switch.ready", readyCount)}>
              {readyCount}
            </span>
          )}
        </button>
        <IconButton label={t(isServer ? "sessions.switch.closeServer" : "sessions.switch.closeWorkbench")} onClick={onCloseWorkbench}>
          <CloseIcon />
        </IconButton>
      </div>
      <div className={`${styles.tab} ${front === "session" ? styles.on : ""}`}>
        <button type="button" className={styles.pick} aria-pressed={front === "session"} title={sessionTitle} onClick={() => onShow("session")}>
          <StatusDot tone={sessionTone} />
          <span className={styles.label}>{sessionTitle}</span>
        </button>
        <IconButton label={t("sessions.switch.closeSession")} onClick={onCloseSession}>
          <CloseIcon />
        </IconButton>
      </div>
      <span className={styles.hint} title={t("sessions.switch.hintTitle")}>
        <KeyCombo parts={comboParts} />
        {t("sessions.switch.hint")}
      </span>
    </div>
  );
}
