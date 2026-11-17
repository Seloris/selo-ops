import { t } from "../../../shared/lib/i18n/index.ts";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { PinIcon } from "../../../shared/ui/icons.tsx";
import { Switch } from "../../../shared/ui/Switch.tsx";
import type { SessionFlags } from "../data/useSessionFlags.ts";

// sessions-live FR-42: the pin, yellow on a yellow pill once set, so that it shows without hovering.
export function PinButton({ id, flags }: { id: string; flags: SessionFlags }) {
  const isPinned = flags.isFlagged(id);
  return (
    <IconButton
      label={isPinned ? t("sessions.actions.unpin") : t("sessions.actions.pin")}
      tone={isPinned ? "flag" : "muted"}
      aria-pressed={isPinned}
      onClick={() => flags.toggleFlag(id)}
    >
      <PinIcon isFilled={isPinned} />
    </IconButton>
  );
}

// sessions-live FR-42: on a pinned session only.
export function NotifySwitch({ id, flags }: { id: string; flags: SessionFlags }) {
  if (!flags.isFlagged(id)) return null;
  return <Switch label={t("sessions.flag.notify")} checked={flags.isNotified(id)} onChange={() => flags.toggleNotify(id)} />;
}
