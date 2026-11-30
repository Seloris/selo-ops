// sessions-live FR-81: how many of the list's settings are not at their default, for the pill of « Affichage et filtres ».
export function changedSettingsCount(settings: { view: string; grouping: string; hiddenProjectCount: number; showClosed: boolean; areCategoriesShown: boolean; isProjectOrderSet: boolean }): number {
  return [settings.view !== "list", settings.grouping !== "project", settings.hiddenProjectCount > 0, settings.showClosed, !settings.areCategoriesShown, settings.isProjectOrderSet].filter(Boolean).length;
}
