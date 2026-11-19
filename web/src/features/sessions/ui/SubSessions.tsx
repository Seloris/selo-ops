import type { CSSProperties } from "react";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { ChevronDownIcon, ChevronRightIcon } from "../../../shared/ui/icons.tsx";
import { StatusDot } from "../../../shared/ui/StatusDot.tsx";
import { isOpen, type QueuedSession, type Session } from "../data/sessionView.ts";
import { AgeLabel, QueuedLabel, StateLabel } from "./SessionBits.tsx";
import { requestText, stateLabel, titleText, toneOf } from "./sessionText.ts";
import styles from "./SubSessions.module.css";

// sessions-live FR-91, FR-92: sub-sessions one line each — the state (its dot, or its badge with `isBadge`), the title and
// the age; a click opens one. `depths`: how far each sits under the first parent (a card lists its grandchildren too).
// FR-113: then the tasks « En file » it asked for, « position {n} » in their age's place, a click opening the Atelier.
export function SubSessionList({
  sessions,
  now,
  isBadge = false,
  depths,
  onOpen,
  queued = [],
  onOpenQueued,
}: {
  sessions: Session[];
  now: number;
  isBadge?: boolean;
  depths?: ReadonlyMap<string, number>;
  onOpen: (id: string) => void;
  queued?: QueuedSession[];
  onOpenQueued?: (task: QueuedSession) => void;
}) {
  return (
    <ul className={styles.list}>
      {sessions.map((s) => (
        <li key={s.id} className={isOpen(s) ? "" : styles.dim} style={{ "--depth": Math.min(depths?.get(s.id) ?? 0, 3) } as CSSProperties}>
          <button type="button" className={styles.line} onClick={() => onOpen(s.id)}>
            {isBadge ? (
              <StateLabel session={s} />
            ) : (
              <span className={styles.dot} role="img" aria-label={stateLabel(s)} title={stateLabel(s)}>
                <StatusDot tone={toneOf(s)} />
              </span>
            )}
            <span className={styles.title} title={requestText(s)}>
              {titleText(s)}
            </span>
            <span className={styles.age}>
              <AgeLabel session={s} now={now} />
            </span>
          </button>
        </li>
      ))}
      {queued.map((q) => (
        <li key={q.taskId} className={styles.dim}>
          <button type="button" className={styles.line} title={t("sessions.queued.hint")} onClick={() => onOpenQueued?.(q)}>
            {isBadge ? (
              <QueuedLabel />
            ) : (
              <span className={styles.dot} role="img" aria-label={t("sessions.queued.state")} title={t("sessions.queued.state")}>
                <StatusDot tone="off" />
              </span>
            )}
            <span className={styles.title} title={q.request}>
              {q.name}
            </span>
            <span className={styles.age}>{t("sessions.queued.position", { position: q.position })}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

// sessions-live FR-91: under a parent's row, its chevron with « {N} sous-sessions », folding them, then its archived
// children's count, showing or hiding them.
export function FoldButton({
  count,
  isFolded,
  depth,
  onToggle,
  archivedCount,
  isArchivedShown,
  onToggleArchived,
}: {
  count: number;
  isFolded: boolean;
  depth: number;
  onToggle: () => void;
  archivedCount: number;
  isArchivedShown: boolean;
  onToggleArchived: () => void;
}) {
  return (
    <div className={styles.foldBar} style={{ "--depth": Math.min(depth, 3) } as CSSProperties}>
      {count > 0 && (
        <button type="button" className={styles.fold} aria-expanded={!isFolded} onClick={onToggle}>
          {isFolded ? <ChevronRightIcon /> : <ChevronDownIcon />}
          {tn("sessions.tree.children", count)}
        </button>
      )}
      {archivedCount > 0 && (
        <button type="button" className={styles.fold} aria-pressed={isArchivedShown} onClick={onToggleArchived}>
          {tn(isArchivedShown ? "sessions.tree.hideArchived" : "sessions.tree.showArchived", archivedCount)}
        </button>
      )}
    </div>
  );
}
