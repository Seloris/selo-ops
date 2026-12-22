type Box = { top: number; bottom: number; left: number; right: number };
type Size = { width: number; height: number };
export type FloatingPlace = ({ top: number } | { bottom: number }) & { left: number; maxHeight: number; maxWidth: number };

// The least height a panel keeps in a very short window, scrolling inside.
const MIN_HEIGHT = 120;

// Where a panel of the top layer goes beside its anchor, whole inside the view: under it (`top`), or above it when the
// room below is short and there is more above (`bottom`, so that a panel whose content grows grows upwards, off its
// anchor); start- or end-aligned with it, pushed back inside the view's margins, never wider nor taller than the view.
export function floatingPlace(anchor: Box, panel: Size, view: Size, align: "start" | "end", gap = 6, margin = 16): FloatingPlace {
  const below = view.height - anchor.bottom - gap - margin;
  const above = anchor.top - gap - margin;
  const isBelow = panel.height <= below || below >= above;
  const maxHeight = Math.min(Math.max(MIN_HEIGHT, isBelow ? below : above), view.height - 2 * margin);
  const maxWidth = view.width - 2 * margin;
  const width = Math.min(panel.width, maxWidth);
  const left = Math.max(margin, Math.min(align === "end" ? anchor.right - width : anchor.left, view.width - width - margin));
  return { ...(isBelow ? { top: anchor.bottom + gap } : { bottom: view.height - anchor.top + gap }), left, maxHeight, maxWidth };
}

// Where a list goes over the field it completes, as wide as it: above it (`bottom`, growing upwards) whatever its height,
// so that it never changes side as it narrows; under it only when the room above is short and there is more below. `view`:
// what shows of the window, less under an on-screen keyboard, and the window's height.
export function placeOver(anchor: Box, view: { top: number; bottom: number; height: number }, gap = 6, margin = 16) {
  const above = anchor.top - view.top - gap - margin;
  const below = view.bottom - anchor.bottom - gap - margin;
  const isAbove = above >= MIN_HEIGHT || above >= below;
  return { ...(isAbove ? { bottom: view.height - anchor.top + gap } : { top: anchor.bottom + gap }), left: anchor.left, width: anchor.right - anchor.left, maxHeight: Math.max(MIN_HEIGHT, isAbove ? above : below) };
}
