import styles from "./Switch.module.css";

export function Switch({
  label,
  checked,
  disabled,
  isLabelHidden,
  title,
  size = "md",
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  // The label read by assistive tech only, for a switch whose row already names it.
  isLabelHidden?: boolean;
  title?: string;
  // "sm": a compact switch, set inside a row's small buttons.
  size?: "md" | "sm";
  onChange(checked: boolean): void;
}) {
  return (
    <label className={size === "sm" ? `${styles.switch} ${styles.sm}` : styles.switch} title={title}>
      <input
        type="checkbox"
        role="switch"
        aria-label={isLabelHidden ? label : undefined}
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      {!isLabelHidden && <span>{label}</span>}
    </label>
  );
}
