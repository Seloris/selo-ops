import { useId, useState, type ReactNode } from "react";
import { isNothingNotified, projectModeOf, setProjectMode, statesOf, toggleProjectState, toggleState, type NotifyChoice, type ProjectMode } from "../../../shared/lib/flags.ts";
import { t, tn, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Dropdown, DropdownCheck, DropdownNote, DropdownSeparator } from "../../../shared/ui/Dropdown.tsx";
import { EmptyState } from "../../../shared/ui/EmptyState.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { BellIcon, BellOffIcon, CheckIcon, ChevronDownIcon, MoonIcon, RefreshIcon } from "../../../shared/ui/icons.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { Segmented } from "../../../shared/ui/Segmented.tsx";
import { Switch } from "../../../shared/ui/Switch.tsx";
import type { SoundSettings } from "../../../shared/lib/sounds.ts";
import { StatusDot, type DotTone } from "../../../shared/ui/StatusDot.tsx";
import { LogoTile } from "../../sessions/ui/ProjectLogo.tsx";
import { logoOf, type SavedLogo } from "../../sessions/ui/projectLogo.ts";
import { ageText, byDay, isReminder, unreadCount, type Notification } from "../data/notificationView.ts";
import type { PushDevice } from "../data/usePushDevice.ts";
import styles from "./NotificationCenter.module.css";

type State = NotifyChoice["states"][number];

// app FR-36: those « à traiter » (`session` BR-04) first, then the ends of a run; « Review attendue » first (`session` BR-87).
const TODO: State[] = ["awaiting-review", "awaiting-answer", "awaiting-permission", "awaiting-commit", "to-validate", "stopped"];
const ENDED: State[] = ["turn-ended", "job-done"];

// « Proposition à valider », a researcher's proposal waiting (`researcher` BR-05), reads apart from the session's « À valider ».
const stateText = (state: Notification["state"]) => t(state === "to-validate" ? "app.notify.toValidate" : (`sessions.state.${state}` as MessageKey));

// sessions-live FR-10's colours: what waits on the person, a stop, a job done, a turn ended, the rest neutral.
function toneOf(state: Notification["state"]): DotTone {
  if (state === "stopped") return "danger";
  if (state === "job-done") return "done";
  if (state === "turn-ended") return "turn";
  return state.startsWith("awaiting-") || state === "to-validate" || state === "start-blocked" ? "warn" : "idle";
}

export interface CentreList {
  // undefined while the first read runs.
  notifications: Notification[] | undefined;
  error: string | null;
  onRetry(): void;
}

// app FR-05, FR-35, FR-36: the bell and the notification centre: « Récentes », then « Par projet ».
export function NotificationCenter({
  choice,
  onChange,
  device,
  list,
  onMarkRead,
  onOpen,
  projects,
  sessionIds,
  logos,
  now,
  sounds,
  onSounds,
  soundsError,
}: {
  choice: NotifyChoice;
  onChange: (change: (choice: NotifyChoice) => NotifyChoice) => void;
  device: PushDevice;
  list: CentreList;
  // null: all of them.
  onMarkRead: (id: number | null) => void;
  // A session's notification opens the session, a reminder its to-do (`life` BR-03).
  onOpen: (notification: Notification) => void;
  // The export's projects, for « Par projet ».
  projects: { id: string; name: string }[];
  // The sessions the export still holds: another one is « Session introuvable »; undefined while unknown (none gone then).
  sessionIds: ReadonlySet<string> | undefined;
  logos: Record<string, SavedLogo> | undefined;
  now: number;
  // app FR-32's sounds (`settings` BR-17), undefined while unread: the line waits for them, so that a save never sends defaults.
  sounds: SoundSettings | undefined;
  onSounds: (sounds: SoundSettings) => void;
  // The last save refused, null otherwise.
  soundsError: string | null;
}) {
  const [isOpen, setOpen] = useState(false);
  const [tab, setTab] = useState<"recent" | "projects">("recent");
  const unread = unreadCount(list.notifications ?? []);
  const close = () => setOpen(false);
  const isMuted = isNothingNotified(choice);
  const isQuiet = sounds?.quiet === true;
  const label = [t("app.notify.label"), unread > 0 && String(unread), isQuiet && t("settings.sounds.quiet")].filter(Boolean).join(" · ");
  return (
    <Dropdown
      trigger={
        // FR-07's pinned sessions still notify while nothing else does: their count shows beside the struck bell.
        <>
          <span className={styles.bell}>
            {isMuted ? <BellOffIcon /> : <BellIcon />}
            {/* « Ne pas déranger » seen without opening the panel; the struck bell stays « nothing notifies ». */}
            {isQuiet && (
              <span className={styles.quietMark}>
                <MoonIcon />
              </span>
            )}
          </span>
          {unread > 0 && <span className={styles.count}>{unread}</span>}
        </>
      }
      triggerLabel={label}
      hasChevron={false}
      align="end"
      isOpen={isOpen}
      onToggle={() => setOpen(!isOpen)}
      onClose={close}
      closeLabel={t("app.notify.close")}
      panelLabel={t("app.notify.label")}
    >
      <div className={styles.centre}>
        <div className={styles.head}>
          <b className={styles.title}>{t("app.notify.label")}</b>
          {list.notifications !== undefined && <span className={styles.muted}>{unread > 0 ? tn("app.notify.unread", unread) : t("app.notify.allRead")}</span>}
          <button type="button" className={styles.linkButton} disabled={unread === 0} onClick={() => onMarkRead(null)}>
            <CheckIcon />
            <span className={styles.long}>{t("app.notify.markAll")}</span>
            <span className={styles.short}>{t("app.notify.markAllShort")}</span>
          </button>
        </div>
        {sounds !== undefined && <QuietLine sounds={sounds} onSounds={onSounds} />}
        {soundsError !== null && <ErrorMessage>{t("app.notify.soundsFailed", { error: soundsError })}</ErrorMessage>}
        <div className={styles.tabs} role="group" aria-label={t("app.notify.tabs")}>
          {(["recent", "projects"] as const).map((key) => (
            <button key={key} type="button" className={styles.tab} aria-pressed={tab === key} onClick={() => setTab(key)}>
              {t(key === "recent" ? "app.notify.recent" : "app.notify.byProject")}
            </button>
          ))}
        </div>
        <div className={styles.body}>
          {tab === "recent" ? (
            <Recent
              list={list}
              sessionIds={sessionIds}
              logos={logos}
              now={now}
              onPick={(n) => {
                if (!n.isRead) onMarkRead(n.id);
                close();
                onOpen(n);
              }}
            />
          ) : (
            <ByProject choice={choice} onChange={onChange} device={device} projects={projects} logos={logos} />
          )}
        </div>
        <p className={styles.foot}>{t(tab === "recent" ? "app.notify.recentFoot" : "app.notify.projectsFoot")}</p>
      </div>
    </Dropdown>
  );
}

// app FR-05: « Ne pas déranger » and « Volume », the same as « Sons » (FR-32), each saved at once; the slider once released.
function QuietLine({ sounds, onSounds }: { sounds: SoundSettings; onSounds: (sounds: SoundSettings) => void }) {
  const volumeId = useId();
  // The value dragged, not saved yet; null shows the saved one.
  const [draft, setDraft] = useState<number | null>(null);
  const release = () => {
    if (draft !== null && draft !== sounds.volume) onSounds({ ...sounds, volume: draft });
    setDraft(null);
  };
  const volume = draft ?? sounds.volume;
  return (
    <div className={styles.quiet}>
      <Switch label={t("settings.sounds.quiet")} size="sm" checked={sounds.quiet} onChange={(quiet) => onSounds({ ...sounds, quiet })} />
      <label className={styles.volumeLabel} htmlFor={volumeId}>
        {t("settings.sounds.volume")}
      </label>
      <input
        id={volumeId}
        className={styles.volume}
        type="range"
        min={0}
        max={100}
        step={5}
        value={volume}
        aria-valuetext={`${volume} %`}
        onChange={(e) => setDraft(Number(e.target.value))}
        onPointerUp={release}
        onPointerCancel={release}
        onKeyUp={release}
        onBlur={release}
      />
    </div>
  );
}

function Recent({ list, sessionIds, logos, now, onPick }: { list: CentreList; sessionIds: ReadonlySet<string> | undefined; logos: Record<string, SavedLogo> | undefined; now: number; onPick: (n: Notification) => void }) {
  if (list.notifications === undefined) {
    if (list.error === null) return <LoadingState>{t("app.notify.label")}…</LoadingState>;
    return (
      <>
        <ErrorMessage>{t("app.notify.readFailed", { error: list.error })}</ErrorMessage>
        <button type="button" className={styles.linkButton} onClick={list.onRetry}>
          <RefreshIcon />
          {t("app.notify.retry")}
        </button>
      </>
    );
  }
  if (list.notifications.length === 0)
    return (
      <EmptyState>
        <b className={styles.emptyTitle}>{t("app.notify.empty")}</b>
        {t("app.notify.emptyHint")}
      </EmptyState>
    );
  return byDay(list.notifications, now).map((group) => (
    <section key={group.label} aria-label={group.label}>
      <h3 className={styles.day}>{group.label}</h3>
      {group.items.map((n) => {
        const isGone = !isReminder(n) && sessionIds !== undefined && !sessionIds.has(n.sessionId);
        const content = (
          <>
            {isReminder(n) ? (
              <span className={styles.reminder}>
                <BellIcon />
              </span>
            ) : (
              <LogoTile logo={logoOf(n.projectName, logos?.[n.projectId])} />
            )}
            <span className={styles.line}>
              {isReminder(n) ? (
                <span className={`${styles.state} ${styles["tone-idle"]}`}>{t("app.notify.reminder")}</span>
              ) : (
                <span className={`${styles.state} ${styles[`tone-${toneOf(n.state)}`]}`}>
                  <StatusDot tone={toneOf(n.state)} />
                  {stateText(n.state)}
                </span>
              )}
              <span className={styles.project}>{n.projectName}</span>
              <span className={styles.age}>{ageText(n.createdAt, now)}</span>
            </span>
            <span className={styles.request}>
              {isGone && <span className={styles.goneTag}>{t("app.notify.gone")} · </span>}
              {n.title}
            </span>
            {!n.isRead && <span className={styles.dot} role="img" aria-label={t("app.notify.unreadMark")} />}
          </>
        );
        const className = `${styles.notice} ${n.isRead ? "" : styles.unread} ${isGone ? styles.gone : ""}`;
        return isGone ? (
          <div key={n.id} className={className}>
            {content}
          </div>
        ) : (
          <button key={n.id} type="button" className={className} onClick={() => onPick(n)}>
            {content}
          </button>
        );
      })}
    </section>
  ));
}

function ByProject({
  choice,
  onChange,
  device,
  projects,
  logos,
}: {
  choice: NotifyChoice;
  onChange: (change: (choice: NotifyChoice) => NotifyChoice) => void;
  device: PushDevice;
  projects: { id: string; name: string }[];
  logos: Record<string, SavedLogo> | undefined;
}) {
  // The row unfolded: « Par défaut » (null id kept apart) or a project's id.
  const [unfolded, setUnfolded] = useState<string | null>(null);
  const countText = (states: State[]) => (states.length === 0 ? t("app.notify.noState") : tn("app.notify.states", states.length));
  const checks = (states: State[], onToggle: (state: State) => void) => (
    <>
      {TODO.map((s) => (
        <DropdownCheck key={s} label={stateText(s)} isChecked={states.includes(s)} onChange={() => onToggle(s)} />
      ))}
      <DropdownSeparator />
      {ENDED.map((s) => (
        <DropdownCheck key={s} label={stateText(s)} isChecked={states.includes(s)} onChange={() => onToggle(s)} />
      ))}
    </>
  );
  const followers = projects.filter((p) => projectModeOf(choice, p.id) === "default").map((p) => p.name);
  const row = (key: string, tile: ReactNode, name: string, summary: string, isNone: boolean) => (
    <button type="button" className={styles.projectRow} aria-expanded={unfolded === key} onClick={() => setUnfolded(unfolded === key ? null : key)}>
      {tile}
      <span className={styles.projectName}>{name}</span>
      <span className={`${styles.summary} ${isNone ? styles.summaryNone : ""}`}>{summary}</span>
      <ChevronDownIcon />
    </button>
  );
  const DEFAULT_KEY = " default";
  return (
    <>
      {(device.state === "unregistered" || device.state === "denied" || device.error !== null) && (
        <div className={styles.device}>
          {device.state === "unregistered" && (
            <Button size="sm" variant="primary" disabled={device.isActivating} onClick={device.activate}>
              {t("app.notify.activate")}
            </Button>
          )}
          {device.state === "denied" && <DropdownNote>{t("app.notify.denied")}</DropdownNote>}
          {device.error !== null && <DropdownNote>{t("app.notify.failed", { error: device.error })}</DropdownNote>}
        </div>
      )}
      {device.state === "desktop" && <DropdownNote>{t("app.notify.desktop")}</DropdownNote>}
      <DropdownNote>{t("app.notify.heading")}</DropdownNote>
      <div className={`${styles.projectBlock} ${unfolded === DEFAULT_KEY ? styles.unfolded : ""}`}>
        {row(DEFAULT_KEY, <span className={styles.defaultTile} aria-hidden="true" />, t("app.notify.default"), countText(choice.states), false)}
        {unfolded === DEFAULT_KEY && (
          <div className={styles.panel}>
            {checks(choice.states, (s) => onChange((c) => toggleState(c, s)))}
            <p className={styles.hint}>{followers.length === 0 ? t("app.notify.defaultHintAlone") : t("app.notify.defaultHint", { projects: followers.join(", ") })}</p>
          </div>
        )}
      </div>
      {projects.map((p) => {
        const mode = projectModeOf(choice, p.id);
        const summary = mode === "default" ? t("app.notify.default") : mode === "none" ? t("app.notify.none") : countText(statesOf(choice, p.id));
        return (
          <div key={p.id} className={`${styles.projectBlock} ${unfolded === p.id ? styles.unfolded : ""}`}>
            {row(p.id, <LogoTile logo={logoOf(p.name, logos?.[p.id])} />, p.name, summary, mode === "none")}
            {unfolded === p.id && (
              <div className={styles.panel}>
                <Segmented<ProjectMode>
                  label={t("app.notify.modeLabel", { project: p.name })}
                  value={mode}
                  options={[
                    { value: "default", label: t("app.notify.default") },
                    { value: "custom", label: t("app.notify.custom") },
                    { value: "none", label: t("app.notify.none") },
                  ]}
                  onChange={(next) => onChange((c) => setProjectMode(c, p.id, next))}
                />
                {mode === "custom" && checks(statesOf(choice, p.id), (s) => onChange((c) => toggleProjectState(c, p.id, s)))}
                {mode === "none" && <p className={styles.hint}>{t("app.notify.noneHint")}</p>}
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}
