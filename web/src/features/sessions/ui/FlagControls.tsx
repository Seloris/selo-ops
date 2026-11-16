import { t } from "../../../shared/lib/i18n/index.ts";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { FlagIcon } from "../../../shared/ui/icons.tsx";
import { Switch } from "../../../shared/ui/Switch.tsx";
import type { SessionFlags } from "../data/useSessionFlags.ts";

// sessions-live FR-42: the flag, yellow on a yellow pill once set, so that it shows without hovering.
export function FlagButton({ id, flags }: { id: string; flags: SessionFlags }) {
  const isFlagged = flags.isFlagged(id);
  return (
    <IconButton
      label={isFlagged ? t("sessions.actions.unflag") : t("sessions.actions.flag")}
      tone={isFlagged ? "flag" : "muted"}
      aria-pressed={isFlagged}
      onClick={() => flags.toggleFlag(id)}
    >
      <FlagIcon isFilled={isFlagged} />
    </IconButton>
  );
}

// sessions-live FR-42: on a flagged session only.
export function NotifySwitch({ id, flags }: { id: string; flags: SessionFlags }) {
  if (!flags.isFlagged(id)) return null;
  return <Switch label={t("sessions.flag.notify")} checked={flags.isNotified(id)} onChange={() => flags.toggleNotify(id)} />;
}
