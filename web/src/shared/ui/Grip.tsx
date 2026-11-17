import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import styles from "./Grip.module.css";

// A vertical grip between two columns: it drags (or moves with the arrow keys once focused) to change the width of the
// column it sizes, `side` saying which: "before" grows as it moves right, "after" as it moves left. The caller applies
// the width; a double click puts its default back. It sits between the two columns in the DOM, the sized one beside it.
export function Grip({
  label,
  width,
  min,
  max,
  step,
  side,
  onResize,
  onResizeEnd,
  onReset,
}: {
  label: string;
  // The sized column's width as shown, and its bounds, announced to screen readers.
  width: number;
  min: number;
  max: number;
  // Pixels one arrow key press moves it.
  step: number;
  side: "before" | "after";
  // While it moves.
  onResize: (width: number) => void;
  // Once it stops (or on an arrow key press).
  onResizeEnd: (width: number) => void;
  onReset: () => void;
}) {
  const drag = useRef<{ startX: number; startWidth: number; width: number } | null>(null);
  const sign = side === "before" ? 1 : -1;
  // The sized column as laid out now (the grid may show it narrower than the width chosen), else the width given.
  const widthNow = (grip: HTMLElement) => (side === "before" ? grip.previousElementSibling : grip.nextElementSibling)?.getBoundingClientRect().width ?? width;

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const start = widthNow(e.currentTarget);
    drag.current = { startX: e.clientX, startWidth: start, width: start };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    drag.current.width = drag.current.startWidth + sign * (e.clientX - drag.current.startX);
    onResize(drag.current.width);
  };
  const onPointerEnd = () => {
    if (!drag.current) return;
    const { startWidth, width: end } = drag.current;
    drag.current = null;
    // A click with no move keeps the width as it is.
    if (end !== startWidth) onResizeEnd(end);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    onResizeEnd(widthNow(e.currentTarget) + sign * (e.key === "ArrowRight" ? step : -step));
  };

  return (
    <div
      className={styles.grip}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.min(max, Math.max(min, Math.round(width)))}
      title={label}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onLostPointerCapture={onPointerEnd}
      onDoubleClick={onReset}
      onKeyDown={onKeyDown}
    />
  );
}
