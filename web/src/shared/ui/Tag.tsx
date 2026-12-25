import type { CSSProperties, ReactNode } from "react";
import { CloseIcon } from "./icons.tsx";
import styles from "./Tag.module.css";

// An outlined pill: a fact about an item, never a call to act (the Badge is for that).
// Neutral unless `color` (a token, e.g. var(--lane-fastlane)) tints its text, outline and fill.
// `onRemove` adds a « × » named `removeLabel`: a fact that can be taken away (a filter in force).
// `isWrapping`: a long text goes on the next line inside the pill, never past its line's end (a name in it, on a phone).
// `size="sm"`: a smaller pill, set inside a line of text.
export function Tag({
  icon,
  color,
  size = "md",
  isWrapping = false,
  onRemove,
  removeLabel,
  children,
}: {
  icon?: ReactNode;
  color?: string;
  size?: "md" | "sm";
  isWrapping?: boolean;
  onRemove?: () => void;
  removeLabel?: string;
  children: ReactNode;
}) {
  const classes = [styles.tag, size === "sm" && styles.sm, color && styles.colored, isWrapping && styles.wrapping, onRemove && styles.removable].filter(Boolean).join(" ");
  return (
    <span className={classes} style={color ? ({ "--tag-color": color } as CSSProperties) : undefined}>
      {icon}
      {onRemove ? <span className={styles.text}>{children}</span> : children}
      {onRemove && (
        <button type="button" className={styles.remove} aria-label={removeLabel} title={removeLabel} onClick={onRemove}>
          <CloseIcon />
        </button>
      )}
    </span>
  );
}
