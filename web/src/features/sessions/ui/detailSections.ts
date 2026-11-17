// sessions-live FR-31: the sections of the centre and of « Détails » the person folded, remembered in the browser for
// every session, one set for the usual view and one for the full screen.

export const DETAIL_SECTIONS = ["awaited", "next", "children", "runs", "close", "recap", "screen", "trail", "agents", "usage", "settings"] as const;
export type DetailSection = (typeof DETAIL_SECTIONS)[number];

export type DetailLayout = "panel" | "fullscreen";
// 3 since the three columns (sessions-live FR-19): a set stored before held the crowded side panel's folds, so it
// gives way to the new defaults; 4 since the worker's past runs (FR-94), folded at first: a set stored at 3 keeps its
// folds and gains them.
const VERSION = 4;
export type FoldedSections = Record<DetailLayout, DetailSection[]> & { version: typeof VERSION };

// The usual view folds how the session ran and its screen, which runs Claude Code every 5 s; both fold the worker's past
// runs (FR-94).
export const DEFAULT_FOLDED: Readonly<Record<DetailLayout, readonly DetailSection[]>> = {
  panel: ["trail", "screen", "runs"],
  fullscreen: ["runs"],
};

const isSection = (value: unknown): value is DetailSection => DETAIL_SECTIONS.includes(value as DetailSection);

// What the browser's storage holds for one layout: a list of known sections, else that layout's default.
function parseList(raw: unknown, layout: DetailLayout, added: DetailSection[]): DetailSection[] {
  return Array.isArray(raw) ? [...new Set([...raw.filter(isSection), ...added])] : [...DEFAULT_FOLDED[layout]];
}

export function parseFoldedSections(raw: unknown): FoldedSections {
  const version = typeof raw === "object" && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>).version : undefined;
  const o = version === VERSION || version === 3 ? (raw as Record<string, unknown>) : {};
  const added: DetailSection[] = version === 3 ? ["runs"] : [];
  return { panel: parseList(o.panel, "panel", added), fullscreen: parseList(o.fullscreen, "fullscreen", added), version: VERSION };
}

export function toggleSection(folded: FoldedSections, layout: DetailLayout, section: DetailSection): FoldedSections {
  const list = folded[layout];
  return { ...folded, [layout]: list.includes(section) ? list.filter((s) => s !== section) : [...list, section] };
}

// sessions-live FR-83, FR-84: the panel's tabs, and below 1024 px « Session » before them.
export type PanelTab = "details" | "files" | "conversation";
export type NarrowTab = "session" | PanelTab;

export const parsePanelTab = (raw: unknown): PanelTab => (raw === "details" || raw === "files" ? raw : "conversation");

// « Fichiers » is left out outside selo (FR-30); a launch the export has not seen yet has « Détails » alone (FR-80).
export function panelTabsOf(session: { isOutsideSelo: boolean; isLaunch: boolean }): PanelTab[] {
  if (session.isLaunch) return ["details"];
  return session.isOutsideSelo ? ["details", "conversation"] : ["details", "files", "conversation"];
}

// The tab that shows: the one chosen when the session has it, else « Conversation », else « Détails ».
export function shownPanelTab(tabs: readonly PanelTab[], chosen: PanelTab): PanelTab {
  return tabs.includes(chosen) ? chosen : tabs.includes("conversation") ? "conversation" : "details";
}
