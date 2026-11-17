import { t } from "../../../shared/lib/i18n/index.ts";
import { PhoneIcon } from "../../../shared/ui/icons.tsx";
import styles from "./PhoneIndicator.module.css";

// app FR-17: shown only while the phone mode is off, in amber, the unusual state; a click opens « Réglages »; below 640 px its icon alone.
export function PhoneIndicator({ onClick }: { onClick(): void }) {
  return (
    <button type="button" aria-label={t("app.phone.off")} title={t("app.phone.off")} className={styles.indicator} onClick={onClick}>
      <PhoneIcon />
      <span className={styles.label}>{t("app.phone.off")}</span>
    </button>
  );
}
