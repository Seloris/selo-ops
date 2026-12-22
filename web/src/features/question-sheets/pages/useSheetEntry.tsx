import { useState } from "react";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog.tsx";
import { DropdownCheck } from "../../../shared/ui/Dropdown.tsx";
import { ActionFailure } from "../../sessions/data/actionFailure.ts";
import { isLaunch, type Session } from "../../sessions/data/sessionView.ts";
import { useAskSheetMutation } from "../data/useQuestionSheet.ts";
import { entryOf, sheetErrorText, type SheetSummary } from "../ui/sheetView.ts";

export interface SheetMoreItem {
  label: string;
  hint: string | null;
  disabled: boolean;
  onSelect: () => void;
}

// sessions-live FR-166: the open session's sheet entry: its lines of « Plus d'actions » (« Questions à plat » again once the
// sheet is closed), and the window that asks an orchestrator or a dev agent what to gather. Nothing on a launch not seen yet (`question-sheet` BR-01).
export function useSheetEntry({
  session,
  summary,
  subSessionCount,
  reason,
  onShow,
  onFailed,
}: {
  session: Session | null;
  summary: SheetSummary | undefined;
  subSessionCount: number;
  reason: string | null;
  onShow: (sessionId: string) => void;
  onFailed: (title: string, hint: string) => void;
}) {
  const ask = useAskSheetMutation();
  const [choiceFor, setChoiceFor] = useState<string | null>(null);
  const [isWith, setWith] = useState(true);
  if (session === null || isLaunch(session)) return { more: [] as SheetMoreItem[], dialog: null };
  const sessionId = session.id;
  const entry = entryOf(summary);
  const askNow = (isWithSubSessions: boolean) =>
    ask.mutate(
      { sessionId, isWithSubSessions },
      {
        onSuccess: () => {
          setChoiceFor(null);
          onShow(sessionId);
        },
        onError: (error) => {
          setChoiceFor(null);
          onFailed(t("questionSheets.toast.askFailed"), error instanceof ActionFailure ? sheetErrorText(error.code, error.message) : error.message);
        },
      },
    );
  const askItem = (label: string): SheetMoreItem => ({
    label,
    hint: reason,
    disabled: reason !== null || ask.isPending,
    onSelect: () => {
      if (subSessionCount === 0) return askNow(false);
      setWith(true);
      setChoiceFor(sessionId);
    },
  });
  const more: SheetMoreItem[] = [
    entry.action === "ask" ? askItem(entry.label) : { label: entry.label, hint: null, disabled: false, onSelect: () => onShow(sessionId) },
    ...(summary?.state === "closed" ? [askItem(t("questionSheets.entry.ask"))] : []),
  ];
  return {
    more,
    dialog: (
      <ConfirmDialog
        isOpen={choiceFor === sessionId}
        title={t("questionSheets.entry.ask")}
        message=""
        confirmLabel={t("questionSheets.entry.prepare")}
        confirmVariant="primary"
        cancelLabel={t("questionSheets.entry.cancel")}
        isPending={ask.isPending}
        error={null}
        onConfirm={() => askNow(isWith)}
        onCancel={() => setChoiceFor(null)}
      >
        <DropdownCheck label={tn("questionSheets.entry.withSubSessions", subSessionCount)} isChecked={isWith} onChange={() => setWith((w) => !w)} />
      </ConfirmDialog>
    ),
  };
}
