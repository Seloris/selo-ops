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
