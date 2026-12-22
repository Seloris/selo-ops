import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { floatingPlace } from "../lib/floatingPlace.ts";
import { useCloseOnMove } from "../lib/useCloseOnMove.ts";
import { useCloseOnOutsidePress } from "../lib/useCloseOnOutsidePress.ts";
import { Checkbox } from "./Checkbox.tsx";
import { ChevronDownIcon } from "./icons.tsx";
import styles from "./Dropdown.module.css";

// A button opening a floating panel below it; a click outside closes it. The caller owns `isOpen`.
// `triggerLabel` names an icon-only trigger; `align="end"` opens the panel leftwards, for a trigger at the right edge;
// `isWideOnPhone` gives a start-aligned panel the phone rule of `align="end"`, for a trigger mid-header;
// `size="sm"` sets the trigger beside a small button; `tone="accent"` tints the trigger in mint, borderless, `tone="primary"` as a primary button (a split button's chevron); `hasChevron={false}` leaves an icon trigger alone; `disabled` keeps it shut.
// `isFloating` puts the panel in the top layer (a popover) under its trigger (above it when the room below is short), whole
// inside the window, so that no scrolling column, panel nor later block clips or covers it.
// Échap closes it, and goes no further (a dialog around it stays open). `data-floating` marks what lies over the page.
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
  const triggerRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!isOpen) return;
    // Captured first, so the page's own Échap (closing a panel, a detail) never sees it.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // A dialog opened over the panel (a question it asks) takes its own Échap.
      const dialog = e.target instanceof Element ? e.target.closest("dialog") : null;
      if (dialog !== null && triggerRef.current !== null && !dialog.contains(triggerRef.current)) return;
      e.stopPropagation();
      e.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [isOpen, onClose]);
  const panelRef = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<CSSProperties | undefined>(undefined);
  useLayoutEffect(() => {
    const panel = panelRef.current;
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!isFloating || !isOpen || panel === null || rect === undefined) return;
    panel.showPopover();
    const { left, ...room } = floatingPlace(rect, { width: panel.offsetWidth, height: panel.offsetHeight }, { width: window.innerWidth, height: window.innerHeight }, align);
    // On a phone it spans the screen, as `align="end"` does.
    setPlace({ ...room, ...(window.innerWidth <= 600 ? { left: 16, right: 16 } : { left }) });
    // Cleared on close: the next opening measures the panel at its own size, not at this place's.
    return () => setPlace(undefined);
  }, [isFloating, isOpen, align]);
  useCloseOnMove(isFloating && isOpen, panelRef, onClose);
  // `.away` lies in its block (a backdrop-filter traps a fixed overlay) and under the header: a press anywhere outside
  // the panel and its trigger closes it instead.
  useCloseOnOutsidePress(isFloating && isOpen, (target) => panelRef.current?.contains(target) === true || triggerRef.current?.contains(target) === true, onClose);
  return (
    <div className={styles.dropdown}>
      <button ref={triggerRef} type="button" className={`${styles.trigger} ${size === "sm" ? styles.sm : ""} ${tone === undefined ? "" : styles[tone]}`} aria-label={triggerLabel} title={triggerLabel} aria-expanded={isOpen} disabled={disabled} onClick={onToggle}>
        {trigger}
        {hasChevron && <ChevronDownIcon />}
      </button>
      {isOpen && (
        <>
          <button type="button" className={styles.away} data-floating="" aria-label={closeLabel} onClick={onClose} />
          <div
            ref={panelRef}
            data-floating=""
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

// A dropdown's panel opened at the pointer (`x`, `y`), kept inside the window, in the top layer: the menu of a right click.
// Its first item takes the focus; the arrows, Début and Fin move in it; Échap, Tab or a click outside closes it, the caller
// giving the focus back.
export function ContextMenu({ x, y, closeLabel, panelLabel, onClose, children }: { x: number; y: number; closeLabel: string; panelLabel: string; onClose: () => void; children: ReactNode }) {
  const layerRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<CSSProperties | undefined>(undefined);
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (panel === null) return;
    layerRef.current?.showPopover();
    const within = (at: number, size: number, room: number) => Math.max(8, Math.min(at, room - size - 8));
    setPlace({ left: within(x, panel.offsetWidth, window.innerWidth), top: within(y, panel.offsetHeight, window.innerHeight) });
    panel.querySelector<HTMLElement>(FOCUSABLE)?.focus({ preventScroll: true });
  }, [x, y]);
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    const list = [...(panelRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])];
    const at = list.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: at + 1, ArrowUp: at <= 0 ? list.length - 1 : at - 1, Home: 0, End: list.length - 1 }[e.key];
    if (to === undefined && e.key !== "Escape" && e.key !== "Tab") return;
    e.stopPropagation();
    e.preventDefault();
    if (to === undefined) onClose();
    else list[to % list.length]?.focus();
  });
  useEffect(() => {
    // Captured first, as the Dropdown's, so the page's own Échap never sees it.
    const listener = (e: KeyboardEvent) => onKey(e);
    window.addEventListener("keydown", listener, true);
    return () => window.removeEventListener("keydown", listener, true);
  }, []);
  return (
    <div ref={layerRef} className={styles.layer} popover="manual" onContextMenu={(e) => e.preventDefault()}>
      {/* A right press closes it too: the right click then opens the menu of what lies under. */}
      <button type="button" className={styles.away} aria-label={closeLabel} tabIndex={-1} onClick={onClose} onMouseDown={(e) => e.button === 2 && onClose()} />
      <div ref={panelRef} className={`${styles.panel} ${styles.atPointer}`} style={place} role="group" aria-label={panelLabel}>
        {children}
      </div>
    </div>
  );
}

const FOCUSABLE = "button:not(:disabled), input:not(:disabled)";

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
  // A node for an inline mark after the words (the launch menu's « orchestrateur »).
  label: ReactNode;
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
