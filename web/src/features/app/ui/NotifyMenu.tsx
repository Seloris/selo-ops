import { useState } from "react";
import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Dropdown, DropdownCheck, DropdownNote, DropdownSeparator } from "../../../shared/ui/Dropdown.tsx";
import { BellIcon, BellOffIcon } from "../../../shared/ui/icons.tsx";
import type { NotifyChoice } from "../../../shared/lib/flags.ts";
import type { PushDevice } from "../data/usePushDevice.ts";
import styles from "./NotifyMenu.module.css";

// app FR-05: those « à traiter » (`session` BR-04) first, then the ends of a run.
type State = NotifyChoice["states"][number];

// app FR-05: « Proposition à valider », a researcher's proposal waiting (`researcher` BR-05), reads apart from the states.
const TODO: State[] = ["awaiting-answer", "awaiting-permission", "awaiting-commit", "to-validate", "stopped"];
const ENDED: State[] = ["turn-ended", "job-done"];

// app FR-05: the bell and its panel: this device's activation, then one check per state that may notify.
export function NotifyMenu({ states, onToggle, device }: { states: State[]; onToggle: (state: State) => void; device: PushDevice }) {
  const [isOpen, setOpen] = useState(false);
  const check = (state: State) => (
    <DropdownCheck key={state} label={t(state === "to-validate" ? "app.notify.toValidate" : (`sessions.state.${state}` as MessageKey))} isChecked={states.includes(state)} onChange={() => onToggle(state)} />
  );
  const hasDeviceLine = device.state === "unregistered" || device.state === "denied";
  return (
    <Dropdown
      trigger={
        states.length > 0 ? (
          <>
            <BellIcon />
            <span className={styles.count}>{states.length}</span>
          </>
        ) : (
          <BellOffIcon />
        )
      }
      // The badge's count, read out too: the label replaces the trigger's content.
      triggerLabel={states.length > 0 ? `${t("app.notify.label")} · ${states.length}` : t("app.notify.label")}
      align="end"
      isOpen={isOpen}
      onToggle={() => setOpen(!isOpen)}
      onClose={() => setOpen(false)}
      closeLabel={t("app.notify.close")}
      panelLabel={t("app.notify.label")}
    >
      {device.state === "unregistered" && (
        <div className={styles.activate}>
          <Button size="sm" variant="primary" disabled={device.isActivating} onClick={device.activate}>
            {t("app.notify.activate")}
          </Button>
        </div>
      )}
      {device.state === "denied" && <DropdownNote>{t("app.notify.denied")}</DropdownNote>}
      {device.error !== null && <DropdownNote>{t("app.notify.failed", { error: device.error })}</DropdownNote>}
      {hasDeviceLine && <DropdownSeparator />}
      <DropdownNote>{t("app.notify.heading")}</DropdownNote>
      {TODO.map(check)}
      <DropdownSeparator />
      {ENDED.map(check)}
    </Dropdown>
  );
}
