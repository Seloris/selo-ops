import { useId, type ReactNode } from "react";
import { ChevronDownIcon, ChevronRightIcon } from "../../../shared/ui/icons.tsx";
import { StatusDot, type DotTone } from "../../../shared/ui/StatusDot.tsx";
import styles from "./QueueCard.module.css";

// Whether a queue is unfolded: the page's, kept while the Dashboard Projet stays open (`workbench` FR-25).
export interface QueueFold {
  isOpen: boolean;
  onToggle(): void;
}

// `workbench` FR-25, FR-77: « File de test » then « File de merge » above the board: folded, side by side on one line; an
// unfolded one the bar's whole width.
export const QueueBar = ({ children }: { children: ReactNode }) => <div className={styles.bar}>{children}</div>;

// One queue: folded, a line whose whole width unfolds it; unfolded, its `actions` at the end of that line and its content
// under it, the board pushed down.
export function QueueCard({ title, count, dot, fold, actions, children }: { title: string; count: number; dot: DotTone | null; fold: QueueFold; actions: ReactNode; children: ReactNode }) {
  const bodyId = useId();
  const { isOpen, onToggle } = fold;
  return (
    <section className={styles.card} data-open={isOpen || undefined} aria-label={title}>
      <div className={styles.head}>
        <h3 className={styles.title}>
          <button type="button" className={styles.toggle} aria-expanded={isOpen} aria-controls={isOpen ? bodyId : undefined} onClick={onToggle}>
            {isOpen ? <ChevronDownIcon /> : <ChevronRightIcon />}
            {title}
            {count > 0 && <span className={styles.count}>{count}</span>}
            {dot !== null && <StatusDot tone={dot} />}
          </button>
        </h3>
        {isOpen && <div className={styles.headActions}>{actions}</div>}
      </div>
      {isOpen && (
        <div id={bodyId} className={styles.body}>
          {children}
        </div>
      )}
    </section>
  );
}

export const QueueList = ({ children }: { children: ReactNode }) => <ol className={styles.list}>{children}</ol>;

// A branch of a queue: its checkbox or its rank, its name and tags, its subject (or why it is held, in amber) and what it
// waits for, its buttons at the end, under the text once the board is narrow.
export function QueueRow({ lead, name, tags, subject, isHeld, notes, actions }: { lead: ReactNode; name: string; tags: ReactNode; subject: string; isHeld: boolean; notes?: ReactNode; actions: ReactNode }) {
  return (
    <li className={styles.row}>
      {lead}
      <div className={styles.main}>
        <div className={styles.text}>
          <div className={styles.line}>
            <span className={styles.name}>{name}</span>
            {tags}
          </div>
          <p className={isHeld ? styles.held : styles.subject}>{subject}</p>
          {notes}
        </div>
        <div className={styles.actions}>{actions}</div>
      </div>
    </li>
  );
}

export const QueueRank = ({ rank }: { rank: number | null | undefined }) => <span className={styles.rank}>{rank}</span>;
export const QueueNote = ({ isWarning = false, children }: { isWarning?: boolean; children: ReactNode }) => <p className={`${styles.note} ${isWarning ? styles.held : ""}`}>{children}</p>;

// The landing under way, above the branches waiting.
export function QueueRunning({ label, tag, names, action }: { label: string; tag: ReactNode; names: string; action: ReactNode }) {
  return (
    <section className={styles.running} aria-label={label}>
      {tag}
      <span className={styles.names}>{names}</span>
      <div className={styles.actions}>{action}</div>
    </section>
  );
}
