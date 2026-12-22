import type { MouseEvent } from "react";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { SheetIcon } from "../../../shared/ui/icons.tsx";
import type { SheetSummary } from "./sheetView.ts";
import styles from "./SheetEntry.module.css";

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
