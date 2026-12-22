import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { BranchIcon, BugIcon, CheckIcon, CommitIcon, FileIcon, FlaskIcon, HourglassIcon, NoteIcon, QuestionIcon, RobotIcon, SearchIcon, ShieldIcon, WarningIcon } from "../../../shared/ui/icons.tsx";
import type { MonitorBugs } from "../../bugs/ui/bugView.ts";
import { StatusDot } from "../../../shared/ui/StatusDot.tsx";
import { Tag } from "../../../shared/ui/Tag.tsx";
import { baseCheckoutBranchOf, landedVersionOf, worktreeOf, type Session } from "../data/sessionView.ts";
import { ageDisplay, originLabel, pluginMarkText, stateLabel, guidedChipOf, toneOf, type AwaitedKind, type PluginMark } from "./sessionText.ts";
import { modelFamilyOf } from "../../settings/ui/launchModels.ts";
import { contextGauge, exactTokens } from "./usage.ts";
import { workedText } from "./workedTime.ts";
import styles from "./SessionBits.module.css";

// The pieces a row, a card and the detail share.

// sessions-live FR-10: the state's badge, its dot and a tint of the state's colour.
// `isDotOnly` (FR-84): its dot alone on a phone's head, the words on hover and for assistive tech.
export function StateLabel({ session, isDotOnly = false }: { session: Session; isDotOnly?: boolean }) {
  const tone = toneOf(session);
  const text = stateLabel(session);
  if (isDotOnly) {
    return (
      <span className={`${styles.state} ${styles.dotOnly} ${styles[`tone-${tone}`]}`} role="img" title={text} aria-label={text}>
        <StatusDot tone={tone} />
      </span>
    );
  }
  return (
    <span className={`${styles.state} ${styles[`tone-${tone}`]}`}>
      <StatusDot tone={tone} />
      <span className={styles.stateText}>{text}</span>
    </span>
  );
}

// sessions-live FR-117: « Oui, commit » in one click where a session « Commit à valider » that takes a reply shows;
// `onYes` absent while the CLI mode is off; `busyId`: the session whose reply is on its way.
export function CommitYesButton({ session, onYes, busyId }: { session: Session; onYes: ((session: Session) => void) | undefined; busyId: string | null }) {
  if (onYes === undefined || session.state !== "awaiting-commit" || session.replyBlock !== null) return null;
  return (
    <Button size="sm" disabled={busyId !== null} onClick={() => onYes(session)}>
      {busyId === session.id ? t("sessions.reply.sending") : t("sessions.reply.yesCommit")}
    </Button>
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

// sessions-live FR-155: a session in its project's checkout, not a worktree, works straight on its branch: that branch
// in its own colour, so that such a work is never taken for an isolated one.
export function BaseCheckoutTag({ session }: { session: Session }) {
  const branch = baseCheckoutBranchOf(session);
  if (branch === null) return null;
  return (
    <span className={`${styles.origin} ${styles.checkout}`} title={t("sessions.baseCheckout.title", { branch })}>
      <Tag size="sm" color="var(--base-checkout)" icon={<BranchIcon />}>
        {branch}
      </Tag>
    </span>
  );
}

// sessions-live FR-159: a worktree session's worktree, by its name, and whether it is still there.
export function WorktreeStateTag({ session }: { session: Session }) {
  const name = worktreeOf(session.folder);
  if (name === null || session.worktreeState === null) return null;
  const label = t(`sessions.worktree.${session.worktreeState}`);
  return (
    <span className={`${styles.origin} ${styles.checkout}`} title={`${t("sessions.worktree.name", { name })} · ${label}`}>
      <Tag size="sm" color={session.worktreeState === "removed" ? "var(--text-muted)" : undefined}>
        {label} · {name}
      </Tag>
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

// sessions-live FR-228: « Relecture · {v}/{N} », then « reprend tes retours » while the session works on them.
export function GuidedChip({ session }: { session: Session }) {
  const chip = guidedChipOf(session);
  if (chip === null) return null;
  return (
    <span className={styles.guided}>
      <Tag size="sm" color="var(--lane-iterate)">
        {chip.label}
      </Tag>
      {chip.detail !== null && <span className={styles.guidedNote}>{chip.detail}</span>}
    </span>
  );
}

// sessions-live FR-39: after the title, an amber badge naming the first selo plugin « En retard », each one on hover; a grey
// « version inconnue » on a session whose versions are unknown.
export function PluginBadge({ mark }: { mark: PluginMark | undefined }) {
  if (mark === undefined) return null;
  const { label, hint } = pluginMarkText(mark);
  return (
    <span className={styles.pluginBadge} title={hint}>
      <Tag size="sm" color={mark.kind === "behind" ? "var(--warn)" : undefined}>
        {label}
      </Tag>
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

// sessions-live FR-114: how full the model's context window is (`session` BR-45, BR-52), a ring and its percent after
// `label` (the context size, where the place shows it); the exact count and the window on hover; nothing while unknown.
export function ContextGauge({ session, label }: { session: Session; label?: string }) {
  const gauge = contextGauge(session.model, session.contextTokens, session.autoCompactWindow);
  if (gauge === null || session.contextTokens === null) return null;
  const title = t("sessions.context.title", { count: exactTokens(session.contextTokens), window: exactTokens(gauge.window), percent: gauge.percent });
  // One image named by its whole sentence: its parts are drawn for the eye only.
  return (
    <span className={styles.context} role="img" title={title} aria-label={title}>
      {label && <span aria-hidden="true">{label}</span>}
      <svg className={styles.ring} viewBox="0 0 20 20" aria-hidden="true" focusable="false">
        <circle className={styles.track} cx="10" cy="10" r="8" />
        {/* pathLength 100: the dash is the share in percent, drawn clockwise from the top. */}
        <circle className={`${styles.arc} ${styles[`arc-${gauge.level}`]}`} cx="10" cy="10" r="8" pathLength="100" strokeDasharray={`${String(gauge.ratio * 100)} 100`} />
      </svg>
      <span className={styles[`text-${gauge.level}`]} aria-hidden="true">
        {gauge.percent}
      </span>
    </span>
  );
}

// sessions-live FR-237: the time Claude worked in the session, the hourglass telling it from the age.
export function WorkedTime({ session, now }: { session: Session; now: number }) {
  const time = workedText(session, now);
  if (time === null) return null;
  const title = t("sessions.worked.title", { time });
  return (
    <span className={styles.worked} title={title} role="img" aria-label={title}>
      <HourglassIcon />
      {time}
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
      {kind === "question" ? <QuestionIcon /> : kind === "permission" ? <ShieldIcon /> : kind === "commit" ? <CommitIcon /> : kind === "review" ? <SearchIcon /> : <WarningIcon />}
    </span>
  );
}

// sessions-live FR-13, FR-19: the person's note, written before notes were removed (`session` BR-21), whole, on a card
// and in the detail; `onClear`: its « Effacer », the only write left.
export function NoteText({ note, onClear }: { note: string; onClear?: () => void }) {
  return (
    <span className={styles.note}>
      <NoteIcon />
      <span>{note}</span>
      {onClear && (
        <button type="button" className={styles.noteClear} onClick={onClear}>
          {t("sessions.note.clear")}
        </button>
      )}
    </span>
  );
}

// sessions-live FR-100: the bug monitor's session's count of open bugs, its totals on hover.
export function BugCountChip({ session, monitorBugs }: { session: Session; monitorBugs: MonitorBugs | null }) {
  if (monitorBugs === null || !session.isBugMonitor) return null;
  const label = `${tn("bugs.chip.open", monitorBugs.open)} · ${tn("bugs.chip.total", monitorBugs.total)}`;
  return (
    <span className={styles.bugChip} title={label} aria-label={label}>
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
  // FR-129: a research's and a recette's, in their own colours.
  if (session.isResearch)
    return (
      <span className={`${styles.monitor} ${styles.researcher}`}>
        <SearchIcon />
      </span>
    );
  if (session.isRecette)
    return (
      <span className={`${styles.monitor} ${styles.qaTester}`}>
        <FlaskIcon />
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
