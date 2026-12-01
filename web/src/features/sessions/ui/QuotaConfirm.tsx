import { createContext, type ReactNode, useCallback, useContext, useState } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog.tsx";
import { quotaHoldName, type QuotaHold } from "./usageQuotas.ts";

// `session` BR-68: a launch the person starts by hand that the quota holds asks « Quota {fenêtre} à {n} % — lancer quand
// même ? »; the yes resolves true. Outside the app shell's provider, nothing asks: the refusal stays.
const QuotaConfirmContext = createContext<(hold: QuotaHold) => Promise<boolean>>(() => Promise.resolve(false));

export const useQuotaConfirm = () => useContext(QuotaConfirmContext);

export function QuotaConfirmProvider({ children }: { children: ReactNode }) {
  const [asked, setAsked] = useState<{ hold: QuotaHold; answer(isYes: boolean): void } | null>(null);
  // A second question while one is open answers the first no, so that no launch waits for good.
  const ask = useCallback(
    (hold: QuotaHold) =>
      new Promise<boolean>((resolve) =>
        setAsked((before) => {
          before?.answer(false);
          return { hold, answer: resolve };
        }),
      ),
    [],
  );
  const answer = (isYes: boolean) => {
    asked?.answer(isYes);
    setAsked(null);
  };
  return (
    <QuotaConfirmContext value={ask}>
      {children}
      <ConfirmDialog
        isOpen={asked !== null}
        title={t("sessions.quotaHold.title")}
        message={asked === null ? "" : t("sessions.quotaHold.question", { name: quotaHoldName(asked.hold) })}
        confirmLabel={t("sessions.quotaHold.confirm")}
        confirmVariant="primary"
        cancelLabel={t("sessions.quotaHold.cancel")}
        isPending={false}
        error={null}
        onConfirm={() => answer(true)}
        onCancel={() => answer(false)}
      />
    </QuotaConfirmContext>
  );
}
