import { t } from "../../../shared/lib/i18n/index.ts";
import { PhoneIcon } from "../../../shared/ui/icons.tsx";
import styles from "./PhoneSwitch.module.css";

// app FR-17: « Répondre dans Selo Ops », amber while off, its hover saying what it holds; below 640 px its icon alone.
export function PhoneSwitch({ isOn, isSaving, onChange }: { isOn: boolean; isSaving: boolean; onChange: (isOn: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={isOn}
      aria-label={t("app.phone.label")}
      title={isOn ? t("app.phone.on") : t("app.phone.label")}
      className={`${styles.switch} ${isOn ? styles.on : styles.off}`}
      disabled={isSaving}
      onClick={() => onChange(!isOn)}
    >
      <PhoneIcon />
      <span className={styles.label}>{t("app.phone.label")}</span>
      <span className={styles.track} aria-hidden="true" />
    </button>
  );
}
