// `desktop` FR-05, FR-06: the bridge the Windows app's window alone exposes to the page. Pure: no React.

type Invoke = (command: string, args: Record<string, unknown>) => Promise<unknown>;

declare global {
  interface Window {
    // Set by the desktop app's window (`withGlobalTauri`); absent in a browser.
    __TAURI__?: { core: { invoke: Invoke } };
  }
}

// null outside the desktop app: nothing is read nor sent for it.
export const desktopInvoke = (): Invoke | null => (typeof window === "undefined" ? null : (window.__TAURI__?.core.invoke ?? null));

// `desktop` FR-14: the folder chosen in Windows' own picker, opened at `start` when it exists, null once cancelled;
// undefined when there is none: a browser, an app too old for the command, or one that failed.
export async function pickFolder(start: string): Promise<string | null | undefined> {
  const invoke = desktopInvoke();
  if (invoke === null) return undefined;
  const chosen = await invoke("pick_folder", { start }).catch(() => undefined);
  return typeof chosen === "string" || chosen === null ? chosen : undefined;
}
