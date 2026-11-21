import { t } from "../../../shared/lib/i18n/index.ts";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { PinIcon } from "../../../shared/ui/icons.tsx";
import { Switch } from "../../../shared/ui/Switch.tsx";
import { isAlwaysPinned, type Session } from "../data/sessionView.ts";
import type { SessionFlags } from "../data/useSessionFlags.ts";
import styles from "./PinControls.module.css";

// sessions-live FR-42: the pin, yellow on a yellow pill once set, so that it shows without hovering; the bug monitor's
// and a dev agent's are fixed, not a button.
export function PinButton({ session: s, flags }: { session: Session; flags: SessionFlags }) {
  if (isAlwaysPinned(s)) {
    return (
      <span className={styles.fixed} role="img" aria-label={t("sessions.row.alwaysPinned")} title={t("sessions.row.alwaysPinned")}>
        <PinIcon isFilled />
      </span>
    );
  }
  const isPinned = flags.isFlagged(s.id);
  return (
    <IconButton
      label={isPinned ? t("sessions.actions.unpin") : t("sessions.actions.pin")}
      tone={isPinned ? "flag" : "muted"}
      aria-pressed={isPinned}
      onClick={() => flags.toggleFlag(s.id)}
    >
      <PinIcon isFilled={isPinned} />
    </IconButton>
  );
}

// sessions-live FR-42: on a pinned session only, the project's agents included, never the bug monitor.
export function NotifySwitch({ session: s, flags }: { session: Session; flags: SessionFlags }) {
  if (!hasNotifySwitch(s, flags)) return null;
  return <Switch label={t("sessions.flag.notify")} checked={flags.isNotified(s.id)} onChange={() => flags.toggleNotify(s.id, isAlwaysPinned(s))} />;
}

export const hasNotifySwitch = (s: Session, flags: SessionFlags) => !s.isBugMonitor && (isAlwaysPinned(s) || flags.isFlagged(s.id));
