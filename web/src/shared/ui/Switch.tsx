import styles from "./Switch.module.css";

export function Switch({
  label,
  checked,
  disabled,
  isLabelHidden,
  title,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  // The label read by assistive tech only, for a switch whose row already names it.
  isLabelHidden?: boolean;
  title?: string;
  onChange(checked: boolean): void;
}) {
  return (
    <label className={styles.switch} title={title}>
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
