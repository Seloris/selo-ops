import { useCallback, useState, useSyncExternalStore } from "react";
import { readStored, writeStored } from "./storage.ts";

// app FR-02: Clair / Sombre, Sombre by default, remembered. overrides.css reads the root's data-theme.
export type Theme = "light" | "dark";

const KEY = "selo-ops/theme";

export function readTheme(): Theme {
  return readStored(KEY) === "light" ? "light" : "dark";
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
}

// The look the root shows now, followed as the header switches it: for what cannot read overrides.css (the code
// editor's « Suivre Selo Ops », `settings` BR-36).
const subscribeRoot = (onChange: () => void) => {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
};
const rootTheme = (): Theme => (document.documentElement.dataset.theme === "light" ? "light" : "dark");
export const useRootTheme = (): Theme => useSyncExternalStore(subscribeRoot, rootTheme);

export function useTheme(): [Theme, (theme: Theme) => void] {
  const [theme, setThemeState] = useState<Theme>(readTheme);
  const setTheme = useCallback((next: Theme) => {
    applyTheme(next);
    writeStored(KEY, next);
    setThemeState(next);
  }, []);
  return [theme, setTheme];
}
