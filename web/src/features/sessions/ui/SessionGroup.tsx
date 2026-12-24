import type { CSSProperties, ReactNode } from "react";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { BranchIcon, ChevronRightIcon, FileIcon, GearIcon, PlusIcon, ServerIcon, TextFileIcon, WorkbenchIcon } from "../../../shared/ui/icons.tsx";
import { StatusDot } from "../../../shared/ui/StatusDot.tsx";
import type { Bucket, Project } from "../data/sessionView.ts";
import { changedText } from "./sessionText.ts";
import styles from "./SessionGroup.module.css";

// A block of sessions on its glass surface, its header a band; `isFlat` drops the surface (a folded section).
// sessions-live FR-118: `tint`, the project's logo colour, tints the band and the border; `isMuted` greys the band's
// name and lightens the cards (« Fermées », « Archivées »).
export function SessionGroup({ header, isFlat = false, tint, isMuted = false, children }: { header: ReactNode; isFlat?: boolean; tint?: string; isMuted?: boolean; children?: ReactNode }) {
  const style = tint === undefined ? undefined : ({ "--group-tint": tint } as CSSProperties);
  return (
    <section className={`${styles.group} ${isFlat ? styles.flat : ""} ${tint === undefined ? "" : styles.tinted} ${isMuted ? styles.muted : ""}`} style={style}>
      {header}
      {children}
    </section>
  );
}

// sessions-live FR-12: `onNewTicket`, the « + » of a project Selo Ops lists, its « Nouveau ticket » window.
// FR-106, FR-179, FR-232, FR-234: `settings`, `server`, `scratchpad` and `workbench` for a project Selo Ops lists, on the band's second line:
// « Réglages » alone on its left, a clear gap, then « Serveur », « Bloc-notes » and « Dashboard » on its right.
// FR-82: in a list under 480 px, the compact band (SessionGroup.module.css): who the project is on one line, then every
// action on the next, the « + » first; the « + » and the count of files are rendered in both forms, the CSS showing one.
// FR-176: the chevron first, folding the block down to this band.
export function ProjectHeader({
  project,
  count,
  todoCount,
  onNewTicket,
  isFolded,
  onToggleFold,
  settings,
  workbench,
  server,
  scratchpad,
  logo,
}: {
  project: Project;
  count: number;
  todoCount: number;
  onNewTicket?: () => void;
  isFolded: boolean;
  onToggleFold: () => void;
  // FR-232: « Réglages du projet ».
  settings?: { onOpen: () => void };
  workbench?: { readyCount: number; onOpen: () => void };
  // FR-179: the project's servers, their dot and state once read.
  server?: { tone: "run" | "start" | "crash" | "stop" | null; state: string | null; onOpen: () => void };
  // FR-234: the project's « Bloc-notes ».
  scratchpad?: { onOpen: () => void };
  // sessions-live FR-118: the project's logo tile, its editor behind a click.
  logo: ReactNode;
}) {
  const changed = changedText(project);
  const branch = project.branch ?? t("sessions.group.noBranch");
  const foldLabel = t(isFolded ? "sessions.group.unfold" : "sessions.group.fold", { project: project.name });
  return (
    <div className={styles.head}>
      <div className={styles.identity}>
        <button type="button" className={`${styles.fold} ${isFolded ? "" : styles.toggleOpen}`} aria-expanded={!isFolded} aria-label={foldLabel} title={foldLabel} onClick={onToggleFold}>
          <span className={styles.chevron}>
            <ChevronRightIcon />
          </span>
        </button>
        {logo}
        <span className={styles.name} title={project.name}>
          {project.name}
        </span>
        <span className={`${styles.meta} ${styles.branch}`} title={branch}>
          <span className={styles.branchLine}>
            <BranchIcon />
            <span className={styles.mono}>{branch}</span>
          </span>
        </span>
        {changed !== null && <span className={`${styles.meta} ${styles.changed}`}>· {changed}</span>}
        {changed !== null && project.changedCount ? (
          <span className={`${styles.meta} ${styles.changedShort}`} title={changed} role="img" aria-label={changed}>
            <FileIcon />
            {project.changedCount}
          </span>
        ) : null}
        <span className={styles.count}>
          {todoCount > 0 && <b>{t("sessions.group.todo", { count: todoCount })}</b>}
          <span className={styles.sessions}>{tn("sessions.group.sessions", count)}</span>
          {onNewTicket && (
            <IconButton label={t("sessions.group.newTicket", { project: project.name })} onClick={onNewTicket}>
              <PlusIcon />
            </IconButton>
          )}
        </span>
      </div>
      {(settings || workbench || server || scratchpad) && (
        <div className={styles.actions} role="group" aria-label={t("sessions.group.quick", { project: project.name })}>
          {onNewTicket && (
            <span className={styles.compactAction}>
              <Button size="sm" aria-label={t("sessions.group.newTicket", { project: project.name })} title={t("sessions.group.newTicket", { project: project.name })} onClick={onNewTicket}>
                <PlusIcon />
              </Button>
            </span>
          )}
          {settings && (
            <Button size="sm" aria-label={t("sessions.projectSettings.open", { project: project.name })} title={t("sessions.projectSettings.open", { project: project.name })} onClick={settings.onOpen}>
              <GearIcon />
              <span className={styles.actionLabel}>{t("sessions.projectSettings.label")}</span>
            </Button>
          )}
          <span className={styles.actionsGap} aria-hidden="true" />
          {server && (
            <Button
              size="sm"
              aria-label={server.state === null ? t("sessions.server.open", { project: project.name }) : t("sessions.server.openState", { project: project.name, state: server.state })}
              title={server.state === null ? t("sessions.server.open", { project: project.name }) : t("sessions.server.openState", { project: project.name, state: server.state })}
              onClick={server.onOpen}
            >
              <ServerIcon />
              <span className={styles.actionLabel}>{t("sessions.server.label")}</span>
              {server.tone !== null && <i className={`${styles.serverDot} ${styles[server.tone]}`} aria-hidden="true" />}
            </Button>
          )}
          {scratchpad && (
            <Button size="sm" aria-label={t("projects.scratchpad.of", { project: project.name })} title={t("projects.scratchpad.of", { project: project.name })} onClick={scratchpad.onOpen}>
              <TextFileIcon />
              <span className={styles.actionLabel}>{t("sessions.scratchpad.label")}</span>
            </Button>
          )}
          {workbench && (
            <span className={styles.badged}>
              <Button
                size="sm"
                aria-label={workbench.readyCount > 0 ? tn("sessions.workbench.openReady", workbench.readyCount, { project: project.name }) : t("sessions.workbench.open", { project: project.name })}
                title={t("sessions.workbench.open", { project: project.name })}
                onClick={workbench.onOpen}
              >
                <WorkbenchIcon />
                <span className={styles.actionLabel}>{t("sessions.workbench.label")}</span>
              </Button>
              {workbench.readyCount > 0 && (
                <span className={styles.badge} aria-hidden="true">
                  {workbench.readyCount}
                </span>
              )}
            </span>
          )}
        </div>
      )}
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
