import { GaugeIcon } from "../../../shared/ui/icons.tsx";
import styles from "./QuotaHoldIndicator.module.css";

// app FR-37: shown only while the quota holds Selo Ops' own starts, in amber; the window and its share on hover; below
// 640 px its icon alone.
export function QuotaHoldIndicator({ text, title }: { text: string; title: string }) {
  return (
    <span role="status" aria-label={text} title={`${title} · ${text}`} className={styles.indicator}>
      <GaugeIcon />
      <span className={styles.label}>{text}</span>
    </span>
  );
}
