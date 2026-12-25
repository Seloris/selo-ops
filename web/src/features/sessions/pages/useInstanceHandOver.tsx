import { useState } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog.tsx";
import { InstanceFailure, type InstanceProgram } from "../data/actionFailure.ts";
import type { InstanceWait } from "../data/sessionView.ts";
import { useHandOverInstanceMutation } from "../data/useHandOverInstanceMutation.ts";
import type { HandOverState } from "../ui/InstanceHandOver.tsx";
import { handOverErrorText } from "../ui/instanceText.ts";
import styles from "./InstanceHandOver.module.css";

// sessions-live FR-257, `server` BR-14: « Tu peux prendre la main » and its confirmation, shared by the session's dock and
// « File de test » (workbench FR-85). One at a time.
export function useInstanceHandOver({ onDone, onSettled }: { onDone: (title: string, hint: string) => void; onSettled?: () => void }) {
  const handOver = useHandOverInstanceMutation();
  const [asked, setAsked] = useState<{ id: string; since: string; programs: InstanceProgram[] } | null>(null);
  // `since`: the wait it was refused on, so that a later one shows no old refusal.
  const [refusal, setRefusal] = useState<{ id: string; since: string; text: string } | null>(null);

  const run = (id: string, since: string, programs?: InstanceProgram[]) => {
    setRefusal(null);
    handOver.mutate(
      { id, ...(programs === undefined ? {} : { programs }) },
      {
        onSuccess: (action) => onDone(t(`sessions.instance.done.${action}`), t(`sessions.instance.done.${action}Hint`)),
        onError: (error) => {
          if (error instanceof InstanceFailure && error.code === "instance_confirmation" && error.programs !== null) setAsked({ id, since, programs: error.programs });
          else setRefusal({ id, since, text: handOverErrorText(error) });
        },
        onSettled: () => onSettled?.(),
      },
    );
  };

  const stateOf = (id: string, { since }: Pick<InstanceWait, "since">): HandOverState => {
    const isPending = handOver.isPending && handOver.variables.id === id;
    return {
      isPending,
      isBlocked: handOver.isPending && !isPending,
      error: refusal?.id === id && refusal.since === since ? refusal.text : null,
      onHandOver: () => run(id, since),
    };
  };

  const dialog = asked !== null && (
    <ConfirmDialog
      isOpen
      title={t("sessions.instance.confirm.title", { components: [...new Set(asked.programs.map((p) => p.name))].join(", ") })}
      message={t("sessions.instance.confirm.text")}
      confirmLabel={t("sessions.instance.confirm.yes")}
      cancelLabel={t("servers.confirm.cancel")}
      isPending={false}
      error={null}
      onCancel={() => setAsked(null)}
      onConfirm={() => {
        setAsked(null);
        run(asked.id, asked.since, asked.programs);
      }}
    >
      <dl className={styles.programs}>
        {asked.programs.map((p) => (
          <div key={p.port}>
            <dt>{t("servers.confirm.process")}</dt>
            <dd>{t("servers.confirm.processValue", { program: p.program ?? "?", pid: p.pid })}</dd>
            <dt>{t("servers.confirm.folder")}</dt>
            <dd>{p.folder}</dd>
            <dt>{t("servers.confirm.port")}</dt>
            <dd>{p.port}</dd>
          </div>
        ))}
      </dl>
    </ConfirmDialog>
  );

  return { stateOf, dialog };
}
