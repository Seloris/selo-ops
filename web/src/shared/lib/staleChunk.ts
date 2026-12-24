// The browsers' own words for a lazy page's file that does not load, and Vite's for its styles.
const MISSING = /dynamically imported module|importing a module script failed|unable to preload css/i;
export const isMissingChunk = (error: unknown): boolean => error instanceof Error && MISSING.test(error.message);

// A page open while the interface is rebuilt names chunks the new build has not (a missing asset is a 404): opening another
// page then fails until it is reloaded.

const KEY = "selo-ops.stale-chunk-reload";
// A chunk still missing this soon after a reload is no rebuild's: its error shows, never a loop.
const AGAIN_MS = 60_000;

export function onStaleChunk(now: number): void {
  try {
    if (now - Number(window.sessionStorage.getItem(KEY) ?? 0) < AGAIN_MS) return;
    window.sessionStorage.setItem(KEY, String(now));
  } catch {
    return; // storage blocked: nothing would stop a loop
  }
  window.location.reload();
}
