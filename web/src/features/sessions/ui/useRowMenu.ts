import { useEffect, useRef, type MouseEvent, type PointerEvent, type TouchEvent } from "react";

// sessions-live FR-165: the rows and cards that open a context menu carry `data-menu`, a session's id or an agent's key,
// "" for none, and `data-menu-place`, where their « Répondre » unfolds.
export interface RowMenu {
  row: HTMLElement;
  x: number;
  y: number;
}

const HOLD_MS = 500;
// How far a finger may drift and still hold; beyond, it scrolls.
const HOLD_SLOP = 10;

// Where the browser's own menu stays: a link, a text field, a panel over the row, the text selected.
function isNative(target: Element, x: number, y: number): boolean {
  if (target.closest("a[href], [role=link], textarea, [contenteditable=true], input:not([type=checkbox]), [data-floating], [popover], dialog")) return true;
  const selection = window.getSelection();
  if (selection === null || selection.isCollapsed || selection.rangeCount === 0) return false;
  return [...selection.getRangeAt(0).getClientRects()].some((r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom);
}

// The handlers of the element around the rows: a right click, the Menu key and Shift+F10 (the browser's `contextmenu`), and
// a long press, which iOS never turns into one. `onOpen` answers whether the row has a menu.
export function useRowMenu(onOpen: (menu: RowMenu) => boolean) {
  const hold = useRef<{ timer: number; x: number; y: number; isOpened: boolean; detach?: () => void } | null>(null);
  useEffect(() => () => window.clearTimeout(hold.current?.timer), []);
  const open = (target: EventTarget, x: number, y: number) => {
    if (!(target instanceof Element) || isNative(target, x, y)) return false;
    const row = target.closest<HTMLElement>("[data-menu]");
    return row !== null && onOpen({ row, x, y });
  };
  const release = () => {
    window.clearTimeout(hold.current?.timer);
    hold.current?.detach?.();
    hold.current = null;
  };
  return {
    onContextMenu: (e: MouseEvent) => {
      if (hold.current?.isOpened) return e.preventDefault();
      if (!open(e.target, e.clientX, e.clientY)) return;
      e.preventDefault();
      // Android's own long press, the finger still down.
      if (hold.current) {
        window.clearTimeout(hold.current.timer);
        hold.current.isOpened = true;
      }
    },
    onTouchStart: (e: TouchEvent) => {
      release();
      const touch = e.touches[0];
      if (e.touches.length !== 1 || touch === undefined) return;
      const { target } = e;
      const { clientX: x, clientY: y } = touch;
      const timer = window.setTimeout(() => {
        if (hold.current === null || !(target instanceof Node)) return;
        hold.current.isOpened = target.isConnected && open(target, x, y);
        if (target.isConnected && !hold.current.isOpened) return;
        // Held on the touched node itself: a row a refresh takes away mid-press never gives its `touchend` back to the
        // list, and the lift would click what took its place.
        const swallow = (e: Event) => {
          e.preventDefault();
          release();
        };
        target.addEventListener("touchend", swallow);
        hold.current.detach = () => target.removeEventListener("touchend", swallow);
      }, HOLD_MS);
      hold.current = { timer, x, y, isOpened: false };
    },
    onTouchMove: (e: TouchEvent) => {
      const touch = e.touches[0];
      if (hold.current && !hold.current.isOpened && touch && Math.hypot(touch.clientX - hold.current.x, touch.clientY - hold.current.y) > HOLD_SLOP) release();
    },
    // The click that would follow the long press, opening the session, never comes.
    onTouchEnd: (e: TouchEvent) => {
      if (hold.current?.isOpened) e.preventDefault();
      release();
    },
    onTouchCancel: release,
    onPointerDown: (e: PointerEvent) => {
      if (e.pointerType === "mouse") release();
    },
  };
}
