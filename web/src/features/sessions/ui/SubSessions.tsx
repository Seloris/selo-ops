import type { CSSProperties } from "react";
import { tn } from "../../../shared/lib/i18n/index.ts";
import { ChevronDownIcon, ChevronRightIcon } from "../../../shared/ui/icons.tsx";
import { StatusDot } from "../../../shared/ui/StatusDot.tsx";
import { isOpen, type Session } from "../data/sessionView.ts";
import { AgeLabel, CommitYesButton, NoteText, StateLabel } from "./SessionBits.tsx";
import { InlineReplyButton, InlineReplyField, type InlineReply } from "./InlineReply.tsx";
import { LandingProgress, WorkRows } from "./LandingWorks.tsx";
import type { WorkView } from "./landingWorks.ts";
import { endingText, requestText, stateLabel, toneOf } from "./sessionText.ts";
import styles from "./SubSessions.module.css";

// sessions-live FR-91, FR-92: sub-sessions one line each — the state (its dot, or its badge with `isBadge`), the title and
// the age; a click opens one; FR-117: « Oui, commit » beside a child « Commit à valider » that takes a reply. `depths`: how far each sits under the first parent (a card lists its grandchildren too).
export function SubSessionList({
  sessions,
  now,
  isBadge = false,
  depths,
  onOpen,
  onYes,
  busyId = null,
  reply,
  worksOf,
}: {
  sessions: Session[];
  now: number;
  isBadge?: boolean;
  depths?: ReadonlyMap<string, number>;
  onOpen: (id: string) => void;
  onYes?: (session: Session) => void;
  busyId?: string | null;
  // sessions-live FR-126: « Répondre » beside each line, its field under it.
  reply?: InlineReply;
  // sessions-live FR-156: a landing child's worktrees, its progress on its line and a sub-row each under it.
  worksOf?: (s: Session) => readonly WorkView[];
}) {
  return (
    <ul className={styles.list}>
      {sessions.map((s) => {
        const works = s.isLanding && worksOf ? worksOf(s) : [];
        const ending = endingText(s);
        return (
          <li key={s.id} className={`${styles.item} ${isOpen(s) ? "" : styles.dim}`} data-menu={s.id} data-menu-place="sub" style={{ "--depth": Math.min(depths?.get(s.id) ?? 0, 3) } as CSSProperties}>
            <button type="button" className={styles.line} onClick={() => onOpen(s.id)}>
              {isBadge ? (
                <StateLabel session={s} />
              ) : (
                <span className={styles.dot} role="img" aria-label={stateLabel(s)} title={stateLabel(s)}>
                  <StatusDot tone={toneOf(s)} />
                </span>
              )}
              <span className={styles.title} title={requestText(s)}>
                {s.title}
              </span>
              {works.length > 0 && <LandingProgress works={works} />}
              <span className={styles.age}>
                <AgeLabel session={s} now={now} />
              </span>
            </button>
            <CommitYesButton session={s} onYes={onYes} busyId={busyId} />
            {reply && (
              <>
                <InlineReplyButton session={s} place="sub" reply={reply} />
                <InlineReplyField session={s} place="sub" reply={reply} />
              </>
            )}
            {/* FR-178: its « Job done » shown here, in place of its orchestrator's turn. */}
            {ending !== null && (
              <span className={styles.ending} title={ending}>
                {ending}
              </span>
            )}
            {/* sessions-live FR-13: a sub-session's note, on its parent's card only. */}
            {s.note && !isBadge && (
              <span className={styles.note}>
                <NoteText note={s.note} isCut />
              </span>
            )}
            {works.length > 0 && <WorkRows works={works} now={now} onOpen={onOpen} depth={(depths?.get(s.id) ?? 0) + 1} reply={reply && { landingId: s.id, inline: reply }} />}
          </li>
        );
      })}
    </ul>
  );
}

// sessions-live FR-91: under a parent's row, its chevron with « {N} sous-sessions » (a landing's « {N} worktrees », FR-156),
// folding them, then its archived children's count, showing or hiding them.
export function FoldButton({
  count,
  worksCount = 0,
  isFolded,
  depth,
  onToggle,
  archivedCount = 0,
  isArchivedShown = false,
  onToggleArchived,
  reviewCount = 0,
}: {
  count: number;
  worksCount?: number;
  isFolded: boolean;
  depth: number;
  onToggle: () => void;
  archivedCount?: number;
  isArchivedShown?: boolean;
  onToggleArchived?: () => void;
  // sessions-live FR-220: its sub-sessions whose review waits, on its card.
  reviewCount?: number;
}) {
  return (
    <div className={styles.foldBar} style={{ "--depth": Math.min(depth, 3) } as CSSProperties}>
      {(count > 0 || worksCount > 0) && (
        <button type="button" className={styles.fold} aria-expanded={!isFolded} onClick={onToggle}>
          {isFolded ? <ChevronRightIcon /> : <ChevronDownIcon />}
          {count > 0 ? tn("sessions.tree.children", count) : tn("sessions.tree.works", worksCount)}
        </button>
      )}
      {reviewCount > 0 && <span className={styles.reviews}>{tn("sessions.tree.reviews", reviewCount)}</span>}
      {archivedCount > 0 && (
        <button type="button" className={styles.fold} aria-pressed={isArchivedShown} onClick={onToggleArchived}>
          {tn(isArchivedShown ? "sessions.tree.hideArchived" : "sessions.tree.showArchived", archivedCount)}
        </button>
      )}
    </div>
  );
}
