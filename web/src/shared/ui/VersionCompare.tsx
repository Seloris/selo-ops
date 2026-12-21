import { Tag } from "./Tag.tsx";
import styles from "./VersionCompare.module.css";

// A version beside a reference: « 3.10.0 → 3.23.0 » then its state's pill (`developed` set only when behind);
// `note` follows in muted text. With no version, the pill alone.
export function VersionCompare({
  version,
  developed,
  label,
  color,
  note,
}: {
  version: string | null;
  developed: string | null;
  label: string;
  color: string | undefined;
  note?: string;
}) {
  return (
    <span className={styles.line}>
      {version !== null && <span className={styles.version}>{version}</span>}
      {version !== null && developed !== null && (
        <>
          <span className={styles.arrow} aria-hidden="true">
            →
          </span>
          <span className={styles.version}>{developed}</span>
        </>
      )}
      <Tag size="sm" color={color}>
        {label}
      </Tag>
      {note !== undefined && <span className={styles.note}>{note}</span>}
    </span>
  );
}
