import { useEffect, useEffectEvent, useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { placeOver } from "../lib/floatingPlace.ts";
import styles from "./PillList.module.css";

export interface PillOption {
  // What it inserts, its own key.
  text: string;
  // Its name for assistive tech.
  label: string;
  row: ReactNode;
}

export const optionId = (listId: string, index: number) => `${listId}-${index}`;

// The list PillField opens to pick a reference from, over the field and as wide as it, in the top layer (sessions-live
// FR-251): the focus stays in the field, whose keys move `activeIndex`; `none` in its place when nothing is found.
export function PillList({
  anchor,
  id,
  label,
  hint,
  none,
  options,
  activeIndex,
  onPick,
}: {
  anchor: RefObject<HTMLElement | null>;
  id: string;
  label: string;
  // Its keys, in words.
  hint: string;
  none: string;
  options: readonly PillOption[];
  activeIndex: number;
  onPick: (text: string) => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const place = () => {
    const box = anchor.current?.getBoundingClientRect();
    if (box === undefined || panel.current === null) return;
    const top = window.visualViewport?.offsetTop ?? 0;
    const bottom = top + (window.visualViewport?.height ?? window.innerHeight);
    const at = placeOver(box, { top, bottom, height: window.innerHeight });
    const px = (value: number | undefined) => (value === undefined ? "auto" : `${value}px`);
    Object.assign(panel.current.style, { top: px("top" in at ? at.top : undefined), bottom: px("bottom" in at ? at.bottom : undefined), left: px(at.left), width: px(at.width), maxHeight: px(at.maxHeight) });
  };
  useLayoutEffect(() => {
    const element = panel.current;
    element?.showPopover();
    return () => element?.hidePopover();
  }, []);
  useLayoutEffect(place);
  // The field grows, the thread scrolls and the keyboard opens under it: it follows the field.
  const replace = useEffectEvent(place);
  useEffect(() => {
    const onMove = () => replace();
    const sizes = new ResizeObserver(onMove);
    if (anchor.current !== null) sizes.observe(anchor.current);
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    window.visualViewport?.addEventListener("resize", onMove);
    window.visualViewport?.addEventListener("scroll", onMove);
    return () => {
      sizes.disconnect();
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
      window.visualViewport?.removeEventListener("resize", onMove);
      window.visualViewport?.removeEventListener("scroll", onMove);
    };
  }, [anchor]);
  const activeText = options[activeIndex]?.text;
  useEffect(() => {
    panel.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [activeText]);
  return (
    // A press never takes the focus from the field.
    <div ref={panel} popover="manual" data-floating="" className={styles.panel} onMouseDown={(event) => event.preventDefault()}>
      {options.length === 0 ? (
        <p className={styles.none} role="status">
          {none}
        </p>
      ) : (
        <>
          <ul id={id} role="listbox" aria-label={label} className={styles.options}>
            {options.map((option, index) => (
              <li key={option.text} id={optionId(id, index)} role="option" aria-selected={index === activeIndex} aria-label={option.label} className={styles.option} onClick={() => onPick(option.text)}>
                {option.row}
              </li>
            ))}
          </ul>
          <p className={styles.hint} aria-hidden="true">
            {hint}
          </p>
        </>
      )}
    </div>
  );
}
