// app FR-38: the three spaces, « Selo Apps », « Selo Code » and « Selo LifeOS », and the page of each last seen in this
// browser. Pure: no React.

export type Space = "apps" | "code" | "life";

const isUnder = (pathname: string, root: string) => pathname === root || pathname.startsWith(`${root}/`);
export const spaceOf = (pathname: string): Space => (isUnder(pathname, "/apps") ? "apps" : isUnder(pathname, "/life") ? "life" : "code");

export const LAST_PAGE_KEY = "selo-ops/app/last-page";
const FIRST_PAGE: Record<Space, string> = { apps: "/apps", code: "/", life: "/life" };

export type LastPages = Partial<Record<Space, string>>;

// The page a click on a space opens: the last one of that space seen here, « Apps », « Live » or « Aujourd'hui » at first.
export function pageOfSpace(space: Space, stored: unknown): string {
  const last = typeof stored === "object" && stored !== null ? (stored as LastPages)[space] : undefined;
  return typeof last === "string" && last.startsWith("/") && spaceOf(last.split("?")[0] ?? "") === space ? last : FIRST_PAGE[space];
}

export function withLastPage(stored: unknown, page: string): LastPages {
  const pages = typeof stored === "object" && stored !== null ? (stored as LastPages) : {};
  return { ...pages, [spaceOf(page.split("?")[0] ?? "")]: page };
}
