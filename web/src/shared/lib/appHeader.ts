import { createContext, useContext, useLayoutEffect } from "react";

// app FR-03: a page may hide the shared header while it shows (sessions-live FR-58), and puts its own part in the
// header's line: after the tabs (`start`) and after the header's icons (`end`); the layout provides both.
export interface AppHeaderSlots {
  start: HTMLElement | null;
  end: HTMLElement | null;
}

// app FR-08: a page may also open « Réglages », the header's window (`life-notes` FR-01).
export const AppHeaderContext = createContext<{ setHidden: (isHidden: boolean) => void; slots: AppHeaderSlots; openSettings: () => void }>({
  setHidden: () => undefined,
  slots: { start: null, end: null },
  openSettings: () => undefined,
});

export function useHiddenAppHeader(isHidden: boolean) {
  const { setHidden } = useContext(AppHeaderContext);
  // Before the paint: the header never flashes when the page opens hidden.
  useLayoutEffect(() => {
    setHidden(isHidden);
    return () => setHidden(false);
  }, [isHidden, setHidden]);
}

export const useAppHeaderSlots = () => useContext(AppHeaderContext).slots;

export const useOpenSettings = () => useContext(AppHeaderContext).openSettings;
