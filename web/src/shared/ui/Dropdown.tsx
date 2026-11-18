import { useEffect, type ReactNode } from "react";
import { Checkbox } from "./Checkbox.tsx";
import { ChevronDownIcon } from "./icons.tsx";
import styles from "./Dropdown.module.css";

// A button opening a floating panel below it; a click outside closes it. The caller owns `isOpen`.
// `triggerLabel` names an icon-only trigger; `align="end"` opens the panel leftwards, for a trigger at the right edge;
// `size="sm"` sets the trigger beside a small button; `hasChevron={false}` leaves an icon trigger alone; `disabled` keeps it shut.
// Échap closes it, and goes no further.
export function Dropdown({
  trigger,
  triggerLabel,
  align = "start",
  size = "md",
  hasChevron = true,
  disabled = false,
  isOpen,
  onToggle,
  onClose,
  closeLabel,
  panelLabel,
  children,
}: {
  trigger: ReactNode;
  triggerLabel?: string;
  align?: "start" | "end";
  size?: "md" | "sm";
  hasChevron?: boolean;
  disabled?: boolean;
  isOpen: boolean;
  onToggle: () => void;
  onClose: () => void;
  closeLabel: string;
  panelLabel: string;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!isOpen) return;
    // Captured first, so the page's own Échap (closing a panel, a detail) never sees it.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [isOpen, onClose]);
  return (
    <div className={styles.dropdown}>
      <button type="button" className={`${styles.trigger} ${size === "sm" ? styles.sm : ""}`} aria-label={triggerLabel} title={triggerLabel} aria-expanded={isOpen} disabled={disabled} onClick={onToggle}>
        {trigger}
        {hasChevron && <ChevronDownIcon />}
      </button>
      {isOpen && (
        <>
          <button type="button" className={styles.away} aria-label={closeLabel} onClick={onClose} />
          <div className={`${styles.panel} ${align === "end" ? styles.end : ""}`} role="group" aria-label={panelLabel}>
            {children}
          </div>
        </>
      )}
    </div>
  );
}

// One line of a dropdown's checklist: a checkbox, its label, a count on the right.
export function DropdownCheck({ label, count, isChecked, onChange }: { label: string; count?: number; isChecked: boolean; onChange: () => void }) {
  return (
    <label className={styles.check}>
      <Checkbox checked={isChecked} onChange={onChange} />
      <span className={styles.label}>{label}</span>
      {count !== undefined && <span className={styles.count}>{count}</span>}
    </label>
  );
}

export function DropdownSeparator() {
  return <div className={styles.sep} />;
}

// A line of text in a dropdown's panel: a heading over its checklist, or a message in its place.
export function DropdownNote({ children }: { children: ReactNode }) {
  return <p className={styles.note}>{children}</p>;
}

// One action of a dropdown's menu: its icon, its label, a tag on the right, a line under it; a disabled one keeps its
// line, which then says why.
export function DropdownItem({
  icon,
  label,
  tag,
  hint,
  tone,
  disabled,
  onSelect,
}: {
  icon: ReactNode;
  label: string;
  tag?: string;
  hint?: string | null;
  tone?: "danger";
  disabled?: boolean;
  onSelect: () => void;
}) {
  return (
    <button type="button" className={`${styles.item} ${tone === "danger" ? styles.danger : ""}`} disabled={disabled} onClick={onSelect}>
      {icon}
      <span className={styles.label}>{label}</span>
      {tag && <span className={styles.tag}>{tag}</span>}
      {hint && <span className={styles.hint}>{hint}</span>}
    </button>
  );
}
