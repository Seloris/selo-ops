import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import styles from "./Grip.module.css";

// A vertical grip between two columns: it drags (or moves with the arrow keys once focused) to change the width of the
// column it sizes, `side` saying which: "before" grows as it moves right, "after" as it moves left. The caller applies
// the width; a double click puts its default back. It sits between the two columns in the DOM, the sized one beside it.
// `orientation` "horizontal" lays it flat between two rows, over their shared edge: every width is then a height, and
// "after" grows as it moves up.
export function Grip({
  label,
  width,
  min,
  max,
  step,
  side,
  orientation = "vertical",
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
  orientation?: "vertical" | "horizontal";
  // While it moves.
  onResize: (width: number) => void;
  // Once it stops (or on an arrow key press).
  onResizeEnd: (width: number) => void;
  onReset: () => void;
}) {
  const drag = useRef<{ start: number; startWidth: number; width: number; isMoved: boolean } | null>(null);
  const isFlat = orientation === "horizontal";
  const sign = side === "before" ? 1 : -1;
  // The sized column as laid out now (the grid may show it narrower than the width chosen), else the width given.
  const widthNow = (grip: HTMLElement) => (side === "before" ? grip.previousElementSibling : grip.nextElementSibling)?.getBoundingClientRect()[isFlat ? "height" : "width"] ?? width;

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const start = widthNow(e.currentTarget);
    drag.current = { start: isFlat ? e.clientY : e.clientX, startWidth: start, width: start, isMoved: false };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const width = drag.current.startWidth + sign * ((isFlat ? e.clientY : e.clientX) - drag.current.start);
    if (width !== drag.current.startWidth) drag.current.isMoved = true;
    if (!drag.current.isMoved) return;
    drag.current.width = width;
    onResize(drag.current.width);
  };
  const onPointerEnd = () => {
    if (!drag.current) return;
    const { width: end, isMoved } = drag.current;
    drag.current = null;
    // A click with no move keeps the width as it is.
    if (isMoved) onResizeEnd(end);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const [back, forward] = isFlat ? ["ArrowUp", "ArrowDown"] : ["ArrowLeft", "ArrowRight"];
    if (e.key !== back && e.key !== forward) return;
    e.preventDefault();
    onResizeEnd(widthNow(e.currentTarget) + sign * (e.key === forward ? step : -step));
  };

  return (
    <div
      className={`${styles.grip} ${isFlat ? styles.flat : ""}`}
      role="separator"
      aria-orientation={orientation}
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
