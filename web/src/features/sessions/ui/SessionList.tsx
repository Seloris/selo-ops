import { useState, type CSSProperties, type MouseEvent } from "react";
import type { SessionFlags } from "../data/useSessionFlags.ts";
import { t } from "../../../shared/lib/i18n/index.ts";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { NoteIcon, OpenIcon, PromptIcon, TreeIcon } from "../../../shared/ui/icons.tsx";
import { isLaunch, isOpen, isTodo, worktreeOf, type Session } from "../data/sessionView.ts";
import { AgeLabel, AwaitedIcon, FilesCount, OriginTag, PickMark, PluginWarning, StateLabel } from "./SessionBits.tsx";
import { laneColor, requestText, rowContext, workLabel } from "./sessionText.ts";
import { FlagButton } from "./FlagControls.tsx";
import { NextButton } from "./NextAction.tsx";
import { totalTokens } from "./usage.ts";
import { TokenCount } from "./UsageParts.tsx";
import { countdownText, timeLeft } from "./waits.ts";
import styles from "./SessionList.module.css";

export interface SessionActions {
  onOpen: (id: string) => void;
  onResume: (session: Session) => void;
  onToggleNext: (id: string) => void;
  // `command`: one of the detail's next steps (sessions-live FR-48), else the next action.
  onCopyNext: (session: Session, command?: string) => void;
  // sessions-live FR-66: « Lancer » on an « Action suivante », the same `command`; absent while the CLI mode is off.
  onStartNext?: (session: Session, command?: string) => void;
  // sessions-live FR-64: « Arrêter », on a CLI session.
  onStop: (session: Session) => void;
  onArchive: (session: Session) => void;
  onUnarchive: (id: string) => void;
  // The session whose stop or archive runs: its « Arrêter » and « Archiver » wait for it (a stop takes up to 30 s).
  busyId: string | null;
  onEditNote: (session: Session) => void;
  // sessions-live FR-42: the flags, kept in the browser.
  flags: SessionFlags;
}

// sessions-live FR-11: two lines per session — state, request and age, then type and project, the context and the counts.
export function SessionList({
  sessions,
  projectName,
  now,
  selectedId,
  outdatedIds,
  actions,
  showProject,
  isNarrow,
  metaChars,
  pickedIds = null,
}: {
  sessions: Session[];
  projectName: (projectId: string) => string;
  now: number;
  selectedId: string | null;
  outdatedIds: ReadonlySet<string>;
  actions: SessionActions;
  showProject: boolean;
  // The detail is open: the badge column narrows (sessions-live FR-18).
  isNarrow: boolean;
  // The longest second line of every list on the page, so all their columns line up (FR-11).
  metaChars: number;
  // sessions-live FR-78: in selection mode, the picked sessions; a row that can be archived then toggles on a click.
  pickedIds?: ReadonlySet<string> | null;
}) {
  return (
    <ul className={`${styles.rows} ${isNarrow ? styles.narrow : ""}`} style={{ "--meta-ch": metaChars } as CSSProperties}>
      {sessions.map((s) => {
        const tint = isTodo(s) ? (s.state === "stopped" ? styles.danger : styles.warn) : "";
        const isPickable = pickedIds !== null && s.canArchive;
        const isPicked = isPickable && pickedIds.has(s.id);
        return (
          <li key={s.id} className={`${styles.row} ${tint} ${s.id === selectedId ? styles.selected : ""} ${isOpen(s) ? "" : styles.dim}`}>
            <button
              type="button"
              className={styles.main}
              onClick={() => actions.onOpen(s.id)}
              aria-current={s.id === selectedId || undefined}
              aria-pressed={isPickable ? isPicked : undefined}
            >
              <span className={styles.badge}>
                {isPickable && <PickMark isPicked={isPicked} />}
                <StateLabel session={s} />
                <span className={styles.narrowOrigin}>
                  <OriginTag session={s} />
                </span>
                <WorktreeMark session={s} isNarrowOnly />
              </span>
              <span className={styles.request} title={requestText(s)}>
                {requestText(s)}
              </span>
              <span className={styles.age}>
                <AgeLabel session={s} now={now} />
                <span className={styles.warningSlot}>{outdatedIds.has(s.id) && <PluginWarning session={s} />}</span>
              </span>
              <span className={styles.meta}>
                <span className={styles.metaText}>
                  <span style={{ color: laneColor(s) }}>{workLabel(s)}</span>
                  <OriginTag session={s} />
                  {showProject && ` · ${projectName(s.projectId)}`}
                </span>
                <WorktreeMark session={s} />
              </span>
              <RowContext session={s} now={now} />
              <span className={styles.counts}>
                <FilesCount session={s} />
                {s.usage && <span className={styles.tokens}><TokenCount count={totalTokens(s.usage.tokens)} /></span>}
              </span>
            </button>
            {/* sessions-live FR-77: a launch the export has not seen yet is only stopped and watched, from its card or detail. */}
            {!isLaunch(s) && <span className={styles.actions}>
              <NextButton session={s} onCopy={actions.onCopyNext} onStart={actions.onStartNext} />
              <FlagButton id={s.id} flags={actions.flags} />
              <IconButton
                label={s.note ? t("sessions.actions.editNote") : t("sessions.actions.note")}
                tone={s.note ? "mark" : "muted"}
                tooltip={s.note ? <NoteTip note={s.note} /> : undefined}
                onClick={() => actions.onEditNote(s)}
              >
                <NoteIcon />
              </IconButton>
              <IconButton label={t("sessions.actions.open")} tone="accent" onClick={() => actions.onResume(s)}>
                <OpenIcon />
              </IconButton>
            </span>}
          </li>
        );
      })}
    </ul>
  );
}

// sessions-live FR-11: what is awaited in its state's colour, else the step at work, else the next action in violet;
// FR-74: the time left of its oldest wait « en attente ».
function RowContext({ session, now }: { session: Session; now: number }) {
  const context = rowContext(session);
  if (context.kind === "awaited") {
    const { kind, text } = context.awaited;
    const left = session.waits.map((w) => timeLeft(w, now)).find((ms) => ms !== null);
    return (
      <span className={`${styles.context} ${kind === "error" ? styles.dangerText : styles.warnText}`}>
        <AwaitedIcon kind={kind} />
        <span className={styles.text}>{text}</span>
        {left != null && <span className={styles.left}>{countdownText(left)}</span>}
      </span>
    );
  }
  if (context.kind === "next") {
    return (
      <span className={styles.context}>
        <span className={styles.chip}>
          <PromptIcon />
          <span className={styles.text}>{context.command}</span>
        </span>
      </span>
    );
  }
  return (
    <span className={`${styles.context} ${styles.calm}`}>
      <span className={styles.text}>{context.kind === "step" ? context.text : t("sessions.row.nothing")}</span>
    </span>
  );
}

// sessions-live FR-11: the note, whole, in the card the note button shows on hover.
function NoteTip({ note }: { note: string }) {
  return (
    <span className={styles.tip}>
      <span className={styles.tipTitle}>{t("sessions.note.label")}</span>
      <span>{note}</span>
    </span>
  );
}

// sessions-live FR-52: a fir tree for a worktree's session, its card (name, branch, folder) shown on hover, on the
// row's keyboard focus, or on a tap of the tree, which then does not open the detail. `isNarrowOnly`: the copy after
// the badge, shown below 900 px only, where the second line is hidden.
function WorktreeMark({ session, isNarrowOnly = false }: { session: Session; isNarrowOnly?: boolean }) {
  const [isShown, setShown] = useState(false);
  const name = worktreeOf(session.folder);
  if (name === null) return null;
  const toggle = (e: MouseEvent) => {
    e.stopPropagation();
    setShown((shown) => !shown);
  };
  return (
    <span
      className={`${styles.tree} ${isNarrowOnly ? styles.narrowTree : styles.wideTree} ${isShown ? styles.treeShown : ""}`}
      onClick={toggle}
      onMouseLeave={() => setShown(false)}
    >
      <span
        role="img"
        aria-label={session.branch ? t("sessions.worktree.label", { name, branch: session.branch }) : t("sessions.worktree.name", { name })}
        className={styles.treeIcon}
      >
        <TreeIcon />
      </span>
      <span className={styles.treeTip} aria-hidden="true">
        <b>{t("sessions.worktree.name", { name })}</b>
        {session.branch && (
          <span>
            <span className={styles.treeKey}>{t("sessions.worktree.branch")}</span> <span className={styles.mono}>{session.branch}</span>
          </span>
        )}
        <span className={`${styles.treeKey} ${styles.mono}`}>{session.folder}</span>
      </span>
    </span>
  );
}
