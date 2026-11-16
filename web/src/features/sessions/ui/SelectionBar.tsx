import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { ArchiveIcon } from "../../../shared/ui/icons.tsx";
import styles from "./SelectionBar.module.css";

// sessions-live FR-78, FR-79: the selection mode's bar, above the list.
export function SelectionBar({
  count,
  pickableCount,
  isPending,
  onToggleAll,
  onArchive,
  onLeave,
}: {
  count: number;
  // The sessions shown that can be archived: « Tout sélectionner » picks them all.
  pickableCount: number;
  isPending: boolean;
  onToggleAll: () => void;
  onArchive: () => void;
  onLeave: () => void;
}) {
  const isAll = pickableCount > 0 && count === pickableCount;
  return (
    <div className={styles.bar} role="toolbar" aria-label={t("sessions.select.label")}>
      <span className={styles.count} aria-live="polite">
        {count === 0 ? t("sessions.select.hint") : tn("sessions.select.count", count)}
      </span>
      <Button size="sm" variant="ghost" disabled={pickableCount === 0 || isPending} onClick={onToggleAll}>
        {t(isAll ? "sessions.select.none" : "sessions.select.all")}
      </Button>
      <span className={styles.end}>
        <Button size="sm" variant="quiet" disabled={isPending} onClick={onLeave}>
          {t("sessions.select.leave")}
        </Button>
        <Button size="sm" variant="danger" disabled={count === 0 || isPending} onClick={onArchive}>
          <ArchiveIcon />
          {t(isPending ? "sessions.select.archiving" : "sessions.select.archive")}
        </Button>
      </span>
    </div>
  );
}
