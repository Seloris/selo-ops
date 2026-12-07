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
