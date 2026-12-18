import type { components } from "../../../api/schema.d.ts";

// `apps` FR-01 to FR-05: the pure rules of the launcher. No React.
export type App = components["schemas"]["App"];
export type AppAction = "start" | "open" | "stop";

export const appKey = (a: App) => `${a.projectId}\n${a.component}`;
// `apps` FR-02: « {projet} · {composant} » until the person names it (FR-05).
export const defaultName = (a: App) => `${a.projectName} · ${a.component}`;
export const nameOf = (a: App) => a.name ?? defaultName(a);

const byText = (x: string, y: string) => x.localeCompare(y, "fr", { sensitivity: "base" });

// `apps` FR-01: the apps the person chose to show, by name.
export const shownOf = (apps: App[]) => apps.filter((a) => a.isShown).sort((x, y) => byText(nameOf(x), nameOf(y)));

// `apps` FR-05: every app, grouped by project, projects and components by name.
export function projectsOf(apps: App[]): { projectId: string; projectName: string; apps: App[] }[] {
  const groups = new Map<string, { projectId: string; projectName: string; apps: App[] }>();
  for (const a of apps) {
    const group = groups.get(a.projectId) ?? { projectId: a.projectId, projectName: a.projectName, apps: [] };
    group.apps.push(a);
    groups.set(a.projectId, group);
  }
  const list = [...groups.values()].sort((x, y) => byText(x.projectName, y.projectName));
  for (const g of list) g.apps.sort((x, y) => byText(x.component, y.component));
  return list;
}

// `apps` FR-03, FR-04: a stopped or crashed app starts, unless a worktree holds its fixed ports; a running one opens and stops; a locked one only opens.
export function actionsOf(a: App): AppAction[] {
  const open: AppAction[] = a.url === null ? [] : ["open"];
  if (a.isLocked) return open;
  if (a.state === "running" || a.state === "starting") return [...open, "stop"];
  return a.heldBy === null ? ["start"] : [];
}

// `apps` FR-07: the app opened in Selo Ops, by its key, while it can still be opened; once it stops, crashes, loses its
// URL or leaves the list, none: the view closes back to « Apps ».
export function embeddedOf(apps: App[], key: string | null): App | null {
  const a = key === null ? undefined : apps.find((x) => appKey(x) === key);
  return a !== undefined && actionsOf(a).includes("open") ? a : null;
}

// `apps` FR-07: the key kept once the view closed by itself is dropped, so that a restart of the app never reopens it.
export const keptOpenKey = (apps: App[], key: string | null) => (embeddedOf(apps, key) === null ? null : key);

// `apps` FR-07: what the view's frame shows: the app itself, unless it refuses another page; then its proxy, on this
// page's own loopback name (the proxy listens on the loopback only, and the app sees the same site as Selo Ops); null
// when neither can show it, for the refusal. A check that failed shows the app as the browser gets it.
export function frameSrcOf(url: string, frame: components["schemas"]["AppFrame"] | undefined, page: { protocol: string; hostname: string }): string | null {
  if (frame === undefined || frame.isEmbeddable) return url;
  const host = page.hostname.toLowerCase();
  const isLoopback = host === "localhost" || host === "[::1]" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host);
  if (frame.proxyPort === null || page.protocol !== "http:" || !isLoopback) return null;
  const { pathname, search, hash } = new URL(url);
  return `http://${host}:${String(frame.proxyPort)}${pathname}${search}${hash}`;
}

// `apps` FR-04, as `servers` FR-08 words it: the worktree holding the project's fixed ports.
export const heldByText = (heldBy: NonNullable<App["heldBy"]>) => ({ branch: heldBy.branch ?? "—", components: heldBy.components.join(", ") });
