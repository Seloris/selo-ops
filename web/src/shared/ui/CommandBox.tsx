import type { ReactNode } from "react";
import { Button } from "./Button.tsx";
import { CopyIcon } from "./icons.tsx";
import styles from "./CommandBox.module.css";

// A command shown in full, to read before copying it; `children`: more actions after « Copier ».
export function CommandBox({ command, copyLabel, onCopy, children }: { command: string; copyLabel: string; onCopy: () => void; children?: ReactNode }) {
  return (
    <div className={styles.box}>
      <code className={styles.code}>{command}</code>
      <Button size="sm" onClick={onCopy}>
        <CopyIcon />
        {copyLabel}
      </Button>
      {children}
    </div>
  );
}
