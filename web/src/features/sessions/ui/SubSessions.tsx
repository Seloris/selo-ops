import type { CSSProperties } from "react";
import { tn } from "../../../shared/lib/i18n/index.ts";
import { ChevronDownIcon, ChevronRightIcon } from "../../../shared/ui/icons.tsx";
import { StatusDot } from "../../../shared/ui/StatusDot.tsx";
import { isOpen, type Session } from "../data/sessionView.ts";
import { AgeLabel, StateLabel } from "./SessionBits.tsx";
import { createdText, requestText, stateLabel, titleText, toneOf } from "./sessionText.ts";
import styles from "./SubSessions.module.css";

// sessions-live FR-91, FR-92: sub-sessions one line each — the state (its dot, or its badge with `isBadge`), the title and
// the age; a click opens one. `depths`: how far each sits under the first parent (a card lists its grandchildren too);
// `isCreated` adds the day and time each was created before its age (the worker's past runs, FR-94).
export function SubSessionList({
  sessions,
  now,
  isBadge = false,
  isCreated = false,
  depths,
  onOpen,
}: {
  sessions: Session[];
  now: number;
  isBadge?: boolean;
  isCreated?: boolean;
  depths?: ReadonlyMap<string, number>;
  onOpen: (id: string) => void;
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
              {isCreated && `${createdText(s.createdAt, now)} · `}
              <AgeLabel session={s} now={now} />
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

// sessions-live FR-91: under a parent's row, its chevron with « {N} sous-sessions », folding them.
export function FoldButton({ count, isFolded, depth, onToggle }: { count: number; isFolded: boolean; depth: number; onToggle: () => void }) {
  return (
    <button type="button" className={styles.fold} style={{ "--depth": Math.min(depth, 3) } as CSSProperties} aria-expanded={!isFolded} onClick={onToggle}>
      {isFolded ? <ChevronRightIcon /> : <ChevronDownIcon />}
      {tn("sessions.tree.children", count)}
    </button>
  );
}
