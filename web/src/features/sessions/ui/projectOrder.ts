// sessions-live FR-05: the items the person placed first, in their order, then those not placed yet, in their incoming order.
export function orderedBy<T>(items: readonly T[], idOf: (item: T) => string, order: readonly string[]): T[] {
  const rank = (item: T) => {
    const i = order.indexOf(idOf(item));
    return i === -1 ? order.length : i;
  };
  // Array sort is stable: the items of one rank keep their incoming order.
  return [...items].sort((a, b) => rank(a) - rank(b));
}

// sessions-live FR-08: where Sessions live keeps its settings in the browser, the projects' order among them, which
// `deliveries` FR-03 reads too.
export const SESSIONS_SETTINGS_KEY = "selo-ops/sessions-live/settings";

// sessions-live FR-05: the projects' order as the browser stored it, empty until the person moved one.
export function projectOrderOf(stored: unknown): string[] {
  const order = typeof stored === "object" && stored !== null ? (stored as { projectOrder?: unknown }).projectOrder : undefined;
  return Array.isArray(order) ? order.filter((id): id is string => typeof id === "string") : [];
}

// sessions-live FR-05: the whole list's ids once `id` takes the place `to` (clamped to the list), so that every project
// shown is placed from the first move on.
export function movedTo(ids: readonly string[], id: string, to: number): string[] {
  const rest = ids.filter((other) => other !== id);
  if (rest.length === ids.length) return [...ids];
  const at = Math.max(0, Math.min(to, rest.length));
  return [...rest.slice(0, at), id, ...rest.slice(at)];
}

// sessions-live FR-05, `servers` FR-16: the unchecked projects as the browser stored them, not the checked ones, so that a
// project that appears later shows.
export function hiddenProjectsOf(stored: unknown): string[] {
  const hidden = typeof stored === "object" && stored !== null ? (stored as { hiddenProjectIds?: unknown }).hiddenProjectIds : undefined;
  return Array.isArray(hidden) ? hidden.filter((id): id is string => typeof id === "string") : [];
}

// sessions-live FR-238: the project whose tab the browser stored; null: « Tous ».
export function projectTabOf(stored: unknown): string | null {
  const tab = typeof stored === "object" && stored !== null ? (stored as { projectTab?: unknown }).projectTab : undefined;
  return typeof tab === "string" ? tab : null;
}

// sessions-live FR-238, `servers` FR-16: the settings a change of the unchecked projects writes; the tab of a project
// unchecked goes with it, so that checking it again does not take Live back to it.
export const hidingOf = (hiddenProjectIds: string[], projectTab: string | null) => ({
  hiddenProjectIds,
  projectTab: projectTab !== null && hiddenProjectIds.includes(projectTab) ? null : projectTab,
});

// sessions-live FR-238: the tab that shows, « Tous » when its project has none (unchecked, or no longer listed).
export const shownTabOf = (tab: string | null, tabIds: readonly string[]) => (tab !== null && tabIds.includes(tab) ? tab : null);
