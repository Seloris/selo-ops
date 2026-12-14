import { useState, type CSSProperties, type ReactNode } from "react";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { BranchIcon, CheckIcon, ChevronRightIcon, PlusIcon, ServerIcon, WorkbenchIcon } from "../../../shared/ui/icons.tsx";
import { StatusDot } from "../../../shared/ui/StatusDot.tsx";
import type { Bucket, Project } from "../data/sessionView.ts";
import type { ProjectPreset } from "../../settings/ui/settingsForm.ts";
import { PresetTag } from "./PresetTag.tsx";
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
// FR-106, FR-179: `workbench` and `server` for a project Selo Ops lists, on the band's second line, on its right.
// FR-82: whatever the list's width, its counts going under its name when the list lacks room.
// FR-176: the chevron first, folding the block down to this band.
export function ProjectHeader({
  project,
  count,
  todoCount,
  onNewTicket,
  isFolded,
  onToggleFold,
  workbench,
  server,
  logo,
  preset,
  target,
}: {
  project: Project;
  // FR-201: the project's preset once read.
  preset?: ProjectPreset | undefined;
  // FR-210: the branch its works land on once read, its own tint unless it is the base (`session` BR-90).
  target?: { name: string; isBase: boolean } | undefined;
  count: number;
  todoCount: number;
  onNewTicket?: () => void;
  isFolded: boolean;
  onToggleFold: () => void;
  workbench?: { readyCount: number; onOpen: () => void };
  // FR-179: the project's servers, their dot and state once read.
  server?: { tone: "run" | "start" | "crash" | "stop" | null; state: string | null; onOpen: () => void };
  // sessions-live FR-118: the project's logo tile, its editor behind a click.
  logo: ReactNode;
}) {
  const changed = changedText(project);
  const foldLabel = t(isFolded ? "sessions.group.unfold" : "sessions.group.fold", { project: project.name });
  return (
    <div className={styles.head}>
      <button type="button" className={`${styles.fold} ${isFolded ? "" : styles.toggleOpen}`} aria-expanded={!isFolded} aria-label={foldLabel} title={foldLabel} onClick={onToggleFold}>
        <span className={styles.chevron}>
          <ChevronRightIcon />
        </span>
      </button>
      {logo}
      <span className={styles.name}>{project.name}</span>
      {preset !== undefined && <PresetTag preset={preset} />}
      {target !== undefined && (
        <span className={`${styles.mono} ${target.isBase ? styles.meta : styles.target}`} title={t("sessions.group.targetHint")}>
          {t("sessions.group.target", { branch: target.name })}
        </span>
      )}
      <span className={styles.meta}>
        <BranchIcon />
        <span className={styles.mono}>{project.branch ?? t("sessions.group.noBranch")}</span>
      </span>
      {changed !== null && <span className={styles.meta}>· {changed}</span>}
      <span className={styles.count}>
        {todoCount > 0 && <b>{t("sessions.group.todo", { count: todoCount })}</b>}
        <span>{tn("sessions.group.sessions", count)}</span>
        {onNewTicket && (
          <IconButton label={t("sessions.group.newTicket", { project: project.name })} onClick={onNewTicket}>
            <PlusIcon />
          </IconButton>
        )}
      </span>
      {(workbench || server) && (
        <div className={styles.actions} role="group" aria-label={t("sessions.group.quick", { project: project.name })}>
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
        </div>
      )}
    </div>
  );
}

// sessions-live FR-210: under a project's rows, « {n} terminées sans toi aujourd'hui », « Voir » listing them, each opening
// its session; FR-213: « {n} amélioration à valider » while reflection proposals of the project wait.
export function DoneWithoutYou({ sessions, toValidate, onOpen }: { sessions: readonly { id: string; title: string }[]; toValidate: number; onOpen: (id: string) => void }) {
  const [isOpen, setOpen] = useState(false);
  if (sessions.length === 0 && toValidate === 0) return null;
  return (
    <div className={styles.quiet}>
      <span className={styles.quietHead}>
        <CheckIcon />
        {sessions.length > 0 && <b>{tn("sessions.group.doneWithoutYou", sessions.length)}</b>}
        {toValidate > 0 && <span>{tn("sessions.group.toValidate", toValidate)}</span>}
        {sessions.length > 0 && (
          <Button size="sm" variant="ghost" aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>
            {t(isOpen ? "sessions.group.doneWithoutYouHide" : "sessions.group.doneWithoutYouShow")}
          </Button>
        )}
      </span>
      {isOpen && (
        <ul className={styles.quietList}>
          {sessions.map((s) => (
            <li key={s.id}>
              <button type="button" className={styles.quietItem} onClick={() => onOpen(s.id)}>
                {s.title}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const BUCKET_TONE ={ todo: "warn", run: "pulse", rest: "turn", done: "done" } as const;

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
