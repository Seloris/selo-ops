import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Grip } from "../../../shared/ui/Grip.tsx";
import { clampDockHeight, DOCK_HEIGHT_STEP } from "./panelWidth.ts";
import styles from "./Dock.module.css";

// sessions-live FR-19: what the thread keeps above the dock, less on a phone.
const threadLeft = () => (window.innerWidth < 640 ? 60 : 120);

// An open on-screen keyboard shrinks the visual viewport alone.
const visibleHeight = () => {
  const visible = window.visualViewport ? window.visualViewport.height * window.visualViewport.scale : Infinity;
  return visible < window.innerHeight - 1 ? visible : Infinity;
};

// The thread, the grip, the dock.
const threadOf = (dock: HTMLElement) => dock.previousElementSibling?.previousElementSibling as HTMLElement | null | undefined;

// The dock's least height: its own, each part that scrolls (`data-give`, its least pixels) brought down to its least,
// which that part then keeps. A part that holds others gives nothing itself. A part hidden or laid out inline is skipped.
function boundsOf(dock: HTMLElement) {
  const parts = [...dock.querySelectorAll<HTMLElement>("[data-give]")];
  const shown = parts.filter((part) => !["none", "contents", "inline"].includes(getComputedStyle(part).display));
  let min = dock.offsetHeight;
  // What already shows past its box, in the dock or over its neighbour (`data-hold`).
  for (const box of [dock, ...dock.querySelectorAll("[data-hold]")]) min += box.scrollHeight - box.clientHeight;
  for (const part of parts) {
    const gives = shown.includes(part) && !shown.some((other) => other !== part && part.contains(other));
    if (gives) {
      const least = Math.min(part.scrollHeight + part.offsetHeight - part.clientHeight, Number(part.dataset.give));
      part.style.minHeight = `${least}px`;
      min -= part.offsetHeight - least;
    } else {
      part.style.minHeight = "";
      if (shown.includes(part)) min += part.scrollHeight - part.clientHeight;
    }
  }
  const centre = dock.parentElement;
  const thread = threadOf(dock);
  const room = centre && thread ? centre.getBoundingClientRect().top + centre.clientTop + centre.clientHeight - thread.getBoundingClientRect().top : window.innerHeight;
  return { min: Math.round(min), room: Math.min(room, visibleHeight()), thread: threadLeft() };
}

// sessions-live FR-19: the dock under the thread, its top edge a grip that sets its height: exact while the reply field is
// open (`isExact`), else a ceiling its content may stay under; `height` null: automatic. The height shown is kept within
// the bounds of the moment, the one chosen is not changed. Folded, no grip and the automatic height.
export function Dock({
  label,
  tone,
  isAwaited,
  isTall = false,
  isFolded,
  isExact,
  height,
  onHeight,
  children,
}: {
  label: string;
  // The class of the colour that marks its edge and its icon.
  tone: string | undefined;
  // It leads with what the session waits on: it may take more of a phone's screen.
  isAwaited: boolean;
  // A review leads it (sessions-live FR-188): on a phone it takes the centre, the thread yielding.
  isTall?: boolean;
  isFolded: boolean;
  isExact: boolean;
  height: number | null;
  onHeight: (height: number | null) => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  // The height under the pointer while the grip moves: shown at once, stored at its end.
  const dragged = useRef<number | null>(null);
  // Announced by the grip.
  const [shown, setShown] = useState({ height: 0, min: 0, max: 0 });

  const fit = () => {
    const dock = ref.current;
    if (!dock) return;
    const wanted = isFolded ? null : (dragged.current ?? height);
    const thread = threadOf(dock);
    if (wanted === null) {
      delete dock.dataset.sized;
      if (thread) thread.style.minHeight = "";
    } else dock.dataset.sized = isExact ? "exact" : "ceiling";
    if (isFolded) return;
    const bounds = boundsOf(dock);
    if (wanted !== null) {
      // The thread's own minimum holds the dock in the layout itself: one that followed a resized window a step late would
      // lose the thread's bottom.
      dock.style.setProperty("--dock-h", `${clampDockHeight(wanted, { ...bounds, room: visibleHeight() })}px`);
      if (thread) thread.style.minHeight = `${Math.max(0, Math.min(bounds.thread, bounds.room - bounds.min))}px`;
    }
    const next = { height: dock.offsetHeight, min: bounds.min, max: clampDockHeight(Infinity, bounds) };
    setShown((before) => (before.height === next.height && before.min === next.min && before.max === next.max ? before : next));
  };
  useLayoutEffect(fit, [isFolded, isExact, height]);

  // Its content, the window or the keyboard changed.
  const refit = useEffectEvent(fit);
  useEffect(() => {
    const dock = ref.current;
    if (!dock) return;
    const onChange = () => refit();
    const sizes = new ResizeObserver(onChange);
    sizes.observe(dock);
    if (dock.parentElement) sizes.observe(dock.parentElement);
    const content = new MutationObserver(onChange);
    content.observe(dock, { childList: true, subtree: true, characterData: true });
    window.visualViewport?.addEventListener("resize", onChange);
    return () => {
      sizes.disconnect();
      content.disconnect();
      window.visualViewport?.removeEventListener("resize", onChange);
    };
  }, []);

  return (
    <>
      {isFolded ? (
        // Keeps the thread two elements before the dock.
        <span hidden />
      ) : (
        <Grip
          label={t("sessions.dock.resize")}
          orientation="horizontal"
          side="after"
          width={shown.height}
          min={shown.min}
          max={shown.max}
          step={DOCK_HEIGHT_STEP}
          onResize={(next) => {
            dragged.current = next;
            fit();
          }}
          onResizeEnd={(next) => {
            dragged.current = null;
            if (ref.current) onHeight(clampDockHeight(next, boundsOf(ref.current)));
          }}
          onReset={() => onHeight(null)}
        />
      )}
      <section ref={ref} className={`${styles.dock} ${tone} ${isAwaited ? styles.awaited : ""} ${isTall ? styles.tall : ""} ${isFolded ? styles.folded : ""}`} aria-label={label}>
        {children}
      </section>
    </>
  );
}
