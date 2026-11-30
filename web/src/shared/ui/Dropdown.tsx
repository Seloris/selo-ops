import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Checkbox } from "./Checkbox.tsx";
import { ChevronDownIcon } from "./icons.tsx";
import styles from "./Dropdown.module.css";

// A button opening a floating panel below it; a click outside closes it. The caller owns `isOpen`.
// `triggerLabel` names an icon-only trigger; `align="end"` opens the panel leftwards, for a trigger at the right edge;
// `isWideOnPhone` gives a start-aligned panel the phone rule of `align="end"`, for a trigger mid-header;
// `size="sm"` sets the trigger beside a small button; `tone="accent"` tints the trigger in mint, borderless, `tone="primary"` as a primary button (a split button's chevron); `hasChevron={false}` leaves an icon trigger alone; `disabled` keeps it shut.
// `isFloating` puts the panel in the top layer (a popover) under its trigger, so that no scrolling column nor panel clips it.
// Échap closes it, and goes no further (a dialog around it stays open).
export function Dropdown({
  trigger,
  triggerLabel,
  align = "start",
  isWideOnPhone = false,
  size = "md",
  tone,
  hasChevron = true,
  isFloating = false,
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
  isWideOnPhone?: boolean;
  size?: "md" | "sm";
  tone?: "accent" | "primary";
  hasChevron?: boolean;
  isFloating?: boolean;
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
      e.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [isOpen, onClose]);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<CSSProperties | undefined>(undefined);
  useLayoutEffect(() => {
    const panel = panelRef.current;
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!isFloating || !isOpen || panel === null || rect === undefined) return;
    panel.showPopover();
    const below = window.innerHeight - rect.bottom;
    // Above the trigger when the room below is short and there is more above.
    const vertical = below < 320 && rect.top > below ? { bottom: window.innerHeight - rect.top + 6, maxHeight: rect.top - 22 } : { top: rect.bottom + 6, maxHeight: below - 22 };
    // On a phone it spans the screen, as `align="end"` does.
    const horizontal = window.innerWidth <= 600 ? { left: 16, right: 16 } : align === "end" ? { right: Math.max(16, window.innerWidth - rect.right) } : { left: Math.max(16, rect.left) };
    setPlace({ ...vertical, ...horizontal });
  }, [isFloating, isOpen, align]);
  return (
    <div className={styles.dropdown}>
      <button ref={triggerRef} type="button" className={`${styles.trigger} ${size === "sm" ? styles.sm : ""} ${tone === undefined ? "" : styles[tone]}`} aria-label={triggerLabel} title={triggerLabel} aria-expanded={isOpen} disabled={disabled} onClick={onToggle}>
        {trigger}
        {hasChevron && <ChevronDownIcon />}
      </button>
      {isOpen && (
        <>
          <button type="button" className={styles.away} aria-label={closeLabel} onClick={onClose} />
          <div
            ref={panelRef}
            className={isFloating ? `${styles.panel} ${styles.floating}` : `${styles.panel} ${align === "end" ? styles.end : ""} ${isWideOnPhone ? styles.wideOnPhone : ""}`}
            {...(isFloating ? { popover: "manual" as const, style: place } : {})}
            role="group"
            aria-label={panelLabel}
          >
            {children}
          </div>
        </>
      )}
    </div>
  );
}

// One line of a dropdown's checklist: a checkbox, its label, a count on the right; `keyShortcuts` names the keys its
// line answers to, for assistive tech.
export function DropdownCheck({ label, count, isChecked, keyShortcuts, onChange }: { label: string; count?: number; isChecked: boolean; keyShortcuts?: string; onChange: () => void }) {
  return (
    <label className={styles.check}>
      <Checkbox checked={isChecked} aria-keyshortcuts={keyShortcuts} onChange={onChange} />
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
