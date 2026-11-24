import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";

// `settings` BR-13: the combination that swaps the Dashboard Projet and the session (sessions-live FR-124), written
// `{Ctrl+}{Alt+}{Shift+}{Meta+}{key}` in that order, as the API checks it.
export const DEFAULT_SHORTCUT = "Ctrl+Tab";
// `settings` BR-16: the one that opens the last Dashboard Projet (app FR-31), written the same way.
export const DEFAULT_DASHBOARD_SHORTCUT = "Ctrl+D";

const MODIFIER_KEYS = ["Control", "Alt", "Shift", "Meta", "AltGraph", "Dead", "Unidentified"];
// sessions-live FR-07, FR-58 and the windows' Échap and Entrée.
const TAKEN_KEYS = ["/", "Z", "Escape", "Enter"];
const NAMED_PARTS = ["Shift", "Meta", "Space", "Plus"];

type KeyPress = Pick<KeyboardEvent, "key" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey">;

// The combination a key press makes, null while only a modifier is down.
export function comboOf(e: KeyPress): string | null {
  if (MODIFIER_KEYS.includes(e.key)) return null;
  const key = e.key === " " ? "Space" : e.key === "+" ? "Plus" : e.key.length === 1 ? e.key.toUpperCase() : e.key;
  return [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Meta", key].filter(Boolean).join("+");
}

// Why a combination is refused: a key with no Ctrl, Alt nor Meta would swap while typing; a key Selo Ops already takes;
// the other shortcut's combination (`settings` BR-16).
export function refusalOf(combo: string, other?: string): "bare" | "taken" | "same" | null {
  const parts = combo.split("+");
  const key = parts.pop() ?? "";
  if (!parts.some((p) => p === "Ctrl" || p === "Alt" || p === "Meta")) return "bare";
  if (TAKEN_KEYS.includes(key)) return "taken";
  return combo === other ? "same" : null;
}

export const shortcutOf = (stored: string | null | undefined, byDefault = DEFAULT_SHORTCUT) => stored ?? byDefault;

// What each key cap shows.
export const shortcutParts = (combo: string) => combo.split("+").map((part) => (NAMED_PARTS.includes(part) ? t(`settings.shortcut.key${part}` as MessageKey) : part));
