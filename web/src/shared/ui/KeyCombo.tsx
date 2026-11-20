import { Fragment } from "react";
import styles from "./KeyCombo.module.css";

// A key combination, one key cap per part with « + » between them (« Ctrl + Tab »).
export function KeyCombo({ parts }: { parts: string[] }) {
  return (
    <span className={styles.combo}>
      {parts.map((part, i) => (
        <Fragment key={i}>
          {i > 0 && <span aria-hidden="true">+</span>}
          <kbd className={styles.key}>{part}</kbd>
        </Fragment>
      ))}
    </span>
  );
}
