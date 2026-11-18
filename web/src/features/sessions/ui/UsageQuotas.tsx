import { t } from "../../../shared/lib/i18n/index.ts";
import { quotaView, type UsageQuota, type UsageQuotas as Quotas } from "./usageQuotas.ts";
import styles from "./UsageQuotas.module.css";

// sessions-live FR-104: the account's 5-hour and weekly quotas, beside the search; a window Claude does not give is left out.
export function UsageQuotas({ quotas, now }: { quotas: Quotas; now: number }) {
  return (
    <div className={styles.quotas} role="group" aria-label={t("sessions.quotas.label")}>
      {quotas.fiveHour && <Quota quota={quotas.fiveHour} now={now} label={t("sessions.quotas.fiveHour")} name={t("sessions.quotas.fiveHourName")} />}
      {quotas.sevenDay && <Quota quota={quotas.sevenDay} now={now} label={t("sessions.quotas.sevenDay")} name={t("sessions.quotas.sevenDayName")} />}
    </div>
  );
}

function Quota({ quota, now, label, name }: { quota: UsageQuota; now: number; label: string; name: string }) {
  const { percent, ratio, level, reset } = quotaView(quota, now);
  const title =
    reset === null
      ? t("sessions.quotas.titleNoReset", { name, percent })
      : reset.day === null
        ? t("sessions.quotas.title", { name, percent, time: reset.time })
        : t("sessions.quotas.titleOtherDay", { name, percent, day: reset.day, time: reset.time });
  // One image named by its whole sentence: its parts are drawn for the eye only.
  return (
    <span className={styles.quota} role="img" title={title} aria-label={title}>
      <svg className={styles.ring} viewBox="0 0 20 20" aria-hidden="true" focusable="false">
        <circle className={styles.track} cx="10" cy="10" r="8" />
        {/* pathLength 100: the dash is the used share in percent, drawn clockwise from the top. */}
        <circle className={`${styles.arc} ${styles[level]}`} cx="10" cy="10" r="8" pathLength="100" strokeDasharray={`${String(ratio * 100)} 100`} />
      </svg>
      <span className={styles.label} aria-hidden="true">
        {label}
      </span>
      <span className={styles.percent} aria-hidden="true">
        {percent}
      </span>
    </span>
  );
}
