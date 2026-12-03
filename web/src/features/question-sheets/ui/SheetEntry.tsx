import { useState, type MouseEvent } from "react";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Checkbox } from "../../../shared/ui/Checkbox.tsx";
import { Dropdown } from "../../../shared/ui/Dropdown.tsx";
import { SheetIcon } from "../../../shared/ui/icons.tsx";
import type { entryOf, SheetSummary } from "./sheetView.ts";
import styles from "./SheetEntry.module.css";

// sessions-live FR-166: the sheet's button on the centre's action line; greyed with `reason` while asking is refused; on
// an orchestrator or a dev agent with sub-sessions not archived, asking first offers to gather their questions.
export function SheetEntry({
  entry,
  reason,
  subSessionCount,
  isPending,
  onAsk,
  onShow,
}: {
  entry: ReturnType<typeof entryOf>;
  reason: string | null;
  subSessionCount: number;
  isPending: boolean;
  onAsk: (isWithSubSessions: boolean) => void;
  onShow: () => void;
}) {
  const [isOpen, setOpen] = useState(false);
  const isAsk = entry.action === "ask";
  if (!isAsk || subSessionCount === 0) {
    return (
      <Button size="sm" disabled={isAsk && (reason !== null || isPending)} title={isAsk ? (reason ?? undefined) : undefined} onClick={isAsk ? () => onAsk(false) : onShow}>
        <SheetIcon />
        {entry.label}
      </Button>
    );
  }
  return (
    <span title={reason ?? undefined}>
      <Dropdown
        trigger={
          <>
            <SheetIcon />
            {entry.label}
          </>
        }
        size="sm"
        isFloating
        hasChevron={false}
        disabled={reason !== null || isPending}
        isOpen={isOpen}
        onToggle={() => setOpen((open) => !open)}
        onClose={() => setOpen(false)}
        closeLabel={t("questionSheets.entry.close")}
        panelLabel={entry.label}
      >
        <SubSessionsChoice count={subSessionCount} onCancel={() => setOpen(false)} 
          onAsk={(isWith) => {
            setOpen(false);
            onAsk(isWith);
          }}
        />
      </Dropdown>
    </span>
  );
}

// sessions-live FR-168: an open sheet's counts on its session's row or card, and its discussions not ended; a click opens
// the sheet, not the session (a row being a button, the chips are spans that stop the click).
export function SheetChips({ summary, onOpen }: { summary: SheetSummary | undefined; onOpen: () => void }) {
  if (summary === undefined || summary.state !== "open") return null;
  const open = (event: MouseEvent) => {
    event.stopPropagation();
    onOpen();
  };
  return (
    <>
      <span className={styles.chip} title={t("questionSheets.chip.title", { done: summary.treatedCount, total: summary.pointCount })} onClick={open}>
        <SheetIcon />
        {summary.treatedCount}/{summary.pointCount}
      </span>
      {summary.discussionCount > 0 && (
        <span className={`${styles.chip} ${summary.isDiscussionWorking ? styles.working : ""}`} onClick={open}>
          {tn("questionSheets.chip.discussions", summary.discussionCount)}
          {summary.isDiscussionWorking && ` ${t("questionSheets.chip.working")}`}
        </span>
      )}
    </>
  );
}

// « Avec les questions de ses {n} sous-sessions », checked, « Annuler » and « Préparer la fiche ».
export function SubSessionsChoice({ count, onCancel, onAsk }: { count: number; onCancel: () => void; onAsk: (isWithSubSessions: boolean) => void }) {
  const [isWith, setWith] = useState(true);
  return (
    <div className={styles.choice}>
      <label className={styles.check}>
        <Checkbox checked={isWith} onChange={() => setWith((w) => !w)} />
        {tn("questionSheets.entry.withSubSessions", count)}
      </label>
      <div className={styles.actions}>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          {t("questionSheets.entry.cancel")}
        </Button>
        <Button size="sm" variant="primary" onClick={() => onAsk(isWith)}>
          {t("questionSheets.entry.prepare")}
        </Button>
      </div>
    </div>
  );
}
