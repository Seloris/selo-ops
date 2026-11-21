import type { ChangeDay, ChangeEntry } from "../../projects/ui/changelog.ts";

// app FR-27 to FR-29, `desktop` FR-10: the update the header offers and what « Mettre à jour » runs. Pure: no React.

const parts = (version: string) => version.split(".").map(Number) as [number, number];

// app BR-01: MAJOR, then MINOR, each a number (0.10 after 0.9); a missing or malformed version is never newer, nor older.
export function isNewer(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b || !/^\d+\.\d+/.test(a) || !/^\d+\.\d+/.test(b)) return false;
  const [aMajor, aMinor] = parts(a);
  const [bMajor, bMinor] = parts(b);
  return aMajor > bMajor || (aMajor === bMajor && aMinor > bMinor);
}

// `desktop` FR-10: Tauri's version (`0.3.0`) as the app's MAJOR.MINOR.
const majorMinor = (version: string | null) => (version === null ? null : (/^\d+\.\d+/.exec(version)?.[0] ?? null));

export type UpdateAction = "install" | "restart" | "reload";

export interface Update {
  version: string;
  action: UpdateAction;
  // app FR-28: the version in use, the panel's changelog running after it: the app's own when its installer is
  // offered (an interface already reloaded on a newer build would hide the entries in between), else the interface's.
  from: string;
}

export function offeredUpdate({
  running,
  built,
  desktopApp,
  isDevServer,
}: {
  // The interface this page runs, and the API it reads (null while unknown).
  running: { web: string; api: string | null };
  built: { web: string | null; api: string | null; installer: string | null };
  // The desktop app's own version in its window, else null (a browser).
  desktopApp: string | null;
  // app FR-27: the dev servers' page compares no interface nor API, a reload cannot update them.
  isDevServer: boolean;
}): Update | null {
  const app = majorMinor(desktopApp);
  const isWebNewer = !isDevServer && isNewer(built.web, running.web);
  const isApiNewer = !isDevServer && isNewer(built.api, running.api);
  const isInstallerNewer = app !== null && isNewer(built.installer, app);
  const newer = [isWebNewer && built.web, isApiNewer && built.api, isInstallerNewer && built.installer].filter((v): v is string => typeof v === "string");
  if (newer.length === 0) return null;
  const version = newer.reduce((a, b) => (isNewer(b, a) ? b : a));
  // `desktop` FR-10: the installer when newer, else the API restarted in the app's window; app FR-29 in a browser.
  const action: UpdateAction = isInstallerNewer ? "install" : app !== null || isApiNewer ? "restart" : "reload";
  return { version, action, from: isInstallerNewer && app !== null ? app : running.web };
}

// app FR-28: the changelog's entries of every version after `from` up to `to`, newest first, one group per version
// (a version may hold several `###` days).
export function entriesBetween(days: ChangeDay[], from: string, to: string): { version: string; entries: ChangeEntry[] }[] {
  const groups = new Map<string, ChangeEntry[]>();
  for (const day of days) {
    if (day.version === null || !isNewer(day.version, from) || isNewer(day.version, to)) continue;
    groups.set(day.version, [...(groups.get(day.version) ?? []), ...day.entries]);
  }
  return [...groups].map(([version, entries]) => ({ version, entries })).sort((a, b) => (isNewer(a.version, b.version) ? -1 : isNewer(b.version, a.version) ? 1 : 0));
}

// app FR-29: after the restart, the health read every 250 ms (a fast restart on the same version shows as one failed
// read) until the API is back: its version changed, or it answers after a failed read; a minute at most, then the page
// reloads anyway. `read`, `pause` and `now` are injected so that the wait is tested without a clock.
export const RESTART_WAIT_MS = 60_000;
export const RESTART_POLL_MS = 250;
export async function waitForApi(
  before: string | null,
  read: () => Promise<{ version: string | null } | "failed">,
  pause: (ms: number) => Promise<unknown>,
  now: () => number,
): Promise<void> {
  let hasFailed = false;
  for (const end = now() + RESTART_WAIT_MS; now() < end; ) {
    await pause(RESTART_POLL_MS);
    const health = await read();
    if (health !== "failed" && (health.version !== before || hasFailed)) return;
    if (health === "failed") hasFailed = true;
  }
}
