import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { BugIcon, CheckIcon, CommitIcon, FileIcon, NoteIcon, QuestionIcon, RobotIcon, ShieldIcon, WarningIcon } from "../../../shared/ui/icons.tsx";
import type { MonitorBugs } from "../../bugs/ui/bugView.ts";
import { StatusDot } from "../../../shared/ui/StatusDot.tsx";
import { Tag } from "../../../shared/ui/Tag.tsx";
import { landedVersionOf, type Session } from "../data/sessionView.ts";
import { ageDisplay, originLabel, stateLabel, toneOf, type AwaitedKind } from "./sessionText.ts";
import { modelFamilyOf } from "../../settings/ui/launchModels.ts";
import styles from "./SessionBits.module.css";

// The pieces a row, a card and the detail share.

// sessions-live FR-10: the state's badge, its dot and a tint of the state's colour.
export function StateLabel({ session }: { session: Session }) {
  const tone = toneOf(session);
  return (
    <span className={`${styles.state} ${styles[`tone-${tone}`]}`}>
      <StatusDot tone={tone} />
      <span className={styles.stateText}>{stateLabel(session)}</span>
    </span>
  );
}

// sessions-live FR-113: a task « En file »'s badge, neutral (`session` BR-51: never « à traiter »).
export function QueuedLabel() {
  return (
    <span className={`${styles.state} ${styles["tone-off"]}`}>
      <StatusDot tone="off" />
      <span className={styles.stateText}>{t("sessions.queued.state")}</span>
    </span>
  );
}

// sessions-live FR-63: a small neutral tag « CLI » or « App » after the type of work; nothing when the origin is unknown.
export function OriginTag({ session }: { session: Session }) {
  const label = originLabel(session);
  if (label === null) return null;
  return (
    <span className={styles.origin}>
      <Tag size="sm">{label}</Tag>
    </span>
  );
}

// sessions-live FR-11, FR-13: the session's model by its family (`session` BR-20), the full model on hover; none when
// unknown or of another family (a launch the export has not seen yet has none).
export function ModelTag({ session }: { session: Session }) {
  const family = modelFamilyOf(session.model);
  if (family === null || session.model === null) return null;
  return (
    <span className={styles.origin} title={session.model}>
      <Tag size="sm">{family}</Tag>
    </span>
  );
}

// sessions-live FR-39: a small warning on a session written by another selo-feed version than the installed one.
export function PluginWarning({ session }: { session: Session }) {
  if (!session.writtenBy) return null;
  const text = t("sessions.pluginOutdated", { version: session.writtenBy });
  return (
    <span className={styles.versionWarning} title={text} role="img" aria-label={text}>
      <WarningIcon />
    </span>
  );
}

// sessions-live FR-11: the count of files the session modified; nothing at 0 or outside selo (FR-30).
export function FilesCount({ session }: { session: Session }) {
  const count = session.touchedFiles.length;
  if (session.isOutsideSelo || count === 0) return null;
  const text = tn("sessions.filesCount", count);
  return (
    <span className={styles.filesCount} title={text} role="img" aria-label={text}>
      <FileIcon />
      {count}
    </span>
  );
}

export function AgeLabel({ session, now }: { session: Session; now: number }) {
  const age = ageDisplay(session, now);
  if (!age.isTag) return <span className={styles.age}>{age.text}</span>;
  return <Tag>{age.text}</Tag>;
}

// `isMuted`: a closed or archived session waits on nobody, so no state colour (sessions-live FR-10).
export function AwaitedIcon({ kind, isMuted = false }: { kind: AwaitedKind; isMuted?: boolean }) {
  return (
    <span className={`${styles.icon} ${isMuted ? styles.muted : kind === "error" ? styles.danger : styles.warn}`}>
      {kind === "question" ? <QuestionIcon /> : kind === "permission" ? <ShieldIcon /> : kind === "commit" ? <CommitIcon /> : <WarningIcon />}
    </span>
  );
}

// sessions-live FR-13, FR-19: the person's note, whole, on a card and in the detail.
export function NoteText({ note }: { note: string }) {
  return (
    <span className={styles.note}>
      <NoteIcon />
      <span>{note}</span>
    </span>
  );
}

// sessions-live FR-100: the bug monitor's session's count of open bugs, its totals on hover; a click opens « Bugs », not
// the session (a span: the row is a button already; the « Bugs » tab's badge is the keyboard's way there).
export function BugCountChip({ session, monitorBugs, onOpenBugs }: { session: Session; monitorBugs: MonitorBugs | null; onOpenBugs: () => void }) {
  if (monitorBugs === null || !session.isBugMonitor) return null;
  const label = `${tn("bugs.chip.open", monitorBugs.open)} · ${tn("bugs.chip.total", monitorBugs.total)}`;
  return (
    <span
      role="link"
      className={styles.bugChip}
      title={label}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onOpenBugs();
      }}
    >
      <BugIcon />
      {monitorBugs.open}
    </span>
  );
}

// sessions-live FR-78: the box a row or a card shows in selection mode, checked once picked; drawn, not an input, since
// the whole row is the toggle (a button holds no input).
export function PickMark({ isPicked }: { isPicked: boolean }) {
  return (
    <span className={`${styles.pick} ${isPicked ? styles.picked : ""}`} aria-hidden="true">
      {isPicked && <CheckIcon />}
    </span>
  );
}

// sessions-live FR-98: the bug icon before the bug monitor's request, in its own colour; FR-109: a dev agent's icon.
export function AgentMark({ session }: { session: Session }) {
  if (session.isBugMonitor)
    return (
      <span className={styles.monitor}>
        <BugIcon />
      </span>
    );
  if (!session.isDevAgent) return null;
  return (
    <span className={`${styles.monitor} ${styles.devAgent}`}>
      <RobotIcon />
    </span>
  );
}

// sessions-live FR-110: « v{version} » after a landing session's type of work, once its landing gave it.
export function LandedVersion({ session }: { session: Session }) {
  const version = landedVersionOf(session);
  if (version === null) return null;
  return <span className={styles.version}>{` ${t("sessions.row.version", { version })}`}</span>;
}
