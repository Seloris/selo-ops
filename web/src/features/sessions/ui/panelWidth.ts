// sessions-live FR-27: the width the person gives the detail, bounded so both sides stay usable.
// The page's CSS applies the same bounds again when the window shrinks.

export const MIN_PANEL_WIDTH = 360;
export const MIN_LIST_WIDTH = 560;
// One arrow key press on the edge.
export const PANEL_WIDTH_STEP = 16;

export function clampPanelWidth(width: number, totalWidth: number): number {
  const max = Math.max(MIN_PANEL_WIDTH, totalWidth - MIN_LIST_WIDTH);
  return Math.round(Math.min(max, Math.max(MIN_PANEL_WIDTH, width)));
}

// A width read back from the browser's storage: a positive number, else none.
export function parsePanelWidth(raw: unknown): number | null {
  return typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? raw : null;
}

// sessions-live FR-27: the three columns of an open session, the list and the panel sized by their grips, the centre
// taking the rest; a width that does not fit gives way to the minima, the centre's first.
export const MIN_LIST_COLUMN = 240;
export const DEFAULT_LIST_COLUMN = 284;
export const MIN_CENTRE_COLUMN = 420;
export const MIN_SIDE_COLUMN = 320;
export const DEFAULT_SIDE_COLUMN = 420;
// The two grips between the columns, 12 px each.
export const GRIP_COLUMN = 12;
export const GRIPS_WIDTH = 2 * GRIP_COLUMN;

// sessions-live FR-19: the dock's height the person gives it, bounded by its least content (`min`) and by what the
// thread keeps (`thread`) of the `room` both share; its content goes first when the room is too short for both.
export const DOCK_HEIGHT_STEP = 16;
export function clampDockHeight(height: number, { min, room, thread }: { min: number; room: number; thread: number }): number {
  return Math.round(Math.min(room, Math.max(min, Math.min(height, room - thread))));
}

const within = (width: number, min: number, max: number) => Math.round(Math.max(min, Math.min(max, width)));

export function clampColumns(list: number, side: number, totalWidth: number): { list: number; side: number } {
  const room = totalWidth - GRIPS_WIDTH - MIN_CENTRE_COLUMN;
  const shownList = within(list, MIN_LIST_COLUMN, room - MIN_SIDE_COLUMN);
  return { list: shownList, side: within(side, MIN_SIDE_COLUMN, room - shownList) };
}
