import type { ReactNode } from "react";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { BranchIcon, ChevronRightIcon, PlusIcon, RobotIcon, WorkbenchIcon } from "../../../shared/ui/icons.tsx";
import { StatusDot } from "../../../shared/ui/StatusDot.tsx";
import type { Bucket, Project } from "../data/sessionView.ts";
import { changedText } from "./sessionText.ts";
import styles from "./SessionGroup.module.css";

// A block of sessions on its glass surface; `isFlat` drops the surface (a folded section).
export function SessionGroup({ header, isFlat = false, children }: { header: ReactNode; isFlat?: boolean; children?: ReactNode }) {
  return (
    <section className={`${styles.group} ${isFlat ? styles.flat : ""}`}>
      {header}
      {children}
    </section>
  );
}

// sessions-live FR-12, FR-101.
// FR-60: `newSessionOff`, worded, while « Lancer les sessions en CLI » is off or the API cannot be reached; it disables
// « Agent dev » too.
// FR-106: `workbench` while the project has a landing entry or an idea, its « Prêt » entries counted.
// FR-82: `isCompact` beside an open session, its name, branch and counts on one line.
export function ProjectHeader({
  project,
  count,
  todoCount,
  newSessionOff,
  onNewSession,
  onDevAgent,
  workbench,
  isCompact = false,
}: {
  project: Project;
  count: number;
  todoCount: number;
  newSessionOff: string | null;
  onNewSession?: () => void;
  // FR-101: given with `onNewSession`, for a project the export holds.
  onDevAgent?: () => void;
  workbench?: { readyCount: number; onOpen: () => void };
  isCompact?: boolean;
}) {
  const changed = isCompact ? null : changedText(project);
  return (
    <div className={`${styles.head} ${isCompact ? styles.compactHead : ""}`}>
      <span className={styles.name}>{project.name}</span>
      <span className={styles.meta}>
        <BranchIcon />
        <span className={styles.mono}>{project.branch ?? t("sessions.group.noBranch")}</span>
      </span>
      {changed !== null && <span className={styles.meta}>· {changed}</span>}
      <span className={styles.count}>
        {todoCount > 0 && <b>{t("sessions.group.todo", { count: todoCount })}</b>}
        <span>{tn("sessions.group.sessions", count)}</span>
        {onNewSession && !isCompact && (
          <IconButton
            label={t("sessions.new.openIn", { project: project.name })}
            tooltip={newSessionOff ?? undefined}
            disabled={newSessionOff !== null}
            onClick={onNewSession}
          >
            <PlusIcon />
          </IconButton>
        )}
        {onDevAgent && !isCompact && (
          <IconButton label={t("sessions.devAgent.open", { project: project.name })} tooltip={newSessionOff ?? undefined} disabled={newSessionOff !== null} onClick={onDevAgent}>
            <RobotIcon />
          </IconButton>
        )}
        {workbench && !isCompact && (
          <span className={styles.badged}>
            <IconButton
              label={workbench.readyCount > 0 ? tn("sessions.workbench.openReady", workbench.readyCount, { project: project.name }) : t("sessions.workbench.open", { project: project.name })}
              tooltip={t("sessions.workbench.open", { project: project.name })}
              onClick={workbench.onOpen}
            >
              <WorkbenchIcon />
            </IconButton>
            {workbench.readyCount > 0 && (
              <span className={styles.badge} aria-hidden="true">
                {workbench.readyCount}
              </span>
            )}
          </span>
        )}
      </span>
    </div>
  );
}

const BUCKET_TONE = { todo: "warn", run: "pulse", rest: "turn", done: "done" } as const;

export function StatusHeader({ bucket, count }: { bucket: Bucket; count: number }) {
  return (
    <div className={styles.head}>
      <StatusDot tone={BUCKET_TONE[bucket]} />
      <span className={styles.name}>{t(`sessions.bucket.${bucket}`)}</span>
      <span className={styles.count}>{tn("sessions.group.sessions", count)}</span>
    </div>
  );
}

export function ClosedHeader({ count }: { count: number }) {
  return (
    <div className={styles.head}>
      <span className={styles.name}>{t("sessions.group.closed")}</span>
      <span className={styles.meta}>{t("sessions.group.closedHint")}</span>
      <span className={styles.count}>{tn("sessions.group.sessions", count)}</span>
    </div>
  );
}

// sessions-live FR-17: folded by default.
export function ArchivedToggle({ count, isOpen, onToggle }: { count: number; isOpen: boolean; onToggle: () => void }) {
  return (
    <button type="button" className={`${styles.toggle} ${isOpen ? styles.toggleOpen : ""}`} aria-expanded={isOpen} onClick={onToggle}>
      <span className={styles.chevron}>
        <ChevronRightIcon />
      </span>
      <span className={styles.name}>{t("sessions.group.archived")}</span>
      <span className={styles.meta}>{count}</span>
    </button>
  );
}
