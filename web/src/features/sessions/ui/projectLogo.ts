import type { components } from "../../../api/schema.d.ts";

export type SavedLogo = components["schemas"]["ProjectLogo"];
export interface Logo {
  initials: string;
  background: string;
  foreground: string;
}

// sessions-live FR-118: the identity palette, the same values as overrides.css' --logo-1 to --logo-8 (a test holds them
// together); no rose, red, orange, amber nor yellow, which mark states.
export const LOGO_PALETTE = ["#0f766e", "#4338ca", "#1d4ed8", "#0369a1", "#57534e", "#4d7c0f", "#6d28d9", "#334155"] as const;
export const WHITE = "#ffffff";
export const BLACK = "#000000";
// Under it a custom text colour is said to read poorly (WCAG AA for normal text).
export const LOW_CONTRAST = 4.5;

// The first letter of each part of a kebab or spaced name, else a single word's first two; two at most.
export function defaultInitials(name: string): string {
  const parts = name.split(/[\s-]+/).filter((p) => p !== "");
  const letters = parts.length > 1 ? parts.map((p) => [...p][0]).join("") : [...(parts[0] ?? name)].slice(0, 2).join("");
  return [...letters.toUpperCase()].slice(0, 2).join("");
}

// A stable hash of the name, so that a project keeps its colour from one load or device to the next.
function paletteIndex(name: string): number {
  let hash = 5381;
  for (const char of name) hash = (hash * 33 + char.charCodeAt(0)) >>> 0;
  return hash % LOGO_PALETTE.length;
}

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

// « Auto »: white or black, whichever contrasts more with the background.
export const textOf = (background: string) => (contrastRatio(WHITE, background) >= contrastRatio(BLACK, background) ? WHITE : BLACK);

// The logo drawn: the saved one, else the default from the name.
export function logoOf(name: string, saved: SavedLogo | undefined): Logo {
  const background = saved?.background ?? LOGO_PALETTE[paletteIndex(name)] ?? LOGO_PALETTE[0];
  return { initials: saved?.initials ?? defaultInitials(name), background, foreground: saved?.foreground ?? textOf(background) };
}

// sessions-live FR-119: a custom text (not « Auto ») that reads poorly on its background is said, never refused.
export const isLowContrast = (draft: SavedLogo) => draft.foreground !== null && contrastRatio(draft.foreground, draft.background) < LOW_CONTRAST;

// sessions-live FR-119: a draft back to the name's default logo is saved as none.
export function savedOf(name: string, draft: SavedLogo): SavedLogo | null {
  const fallback = logoOf(name, undefined);
  return draft.initials === fallback.initials && draft.background.toLowerCase() === fallback.background && draft.foreground === null ? null : draft;
}
