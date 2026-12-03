import type { MouseEvent, ReactNode } from "react";

// sessions-live FR-146: a plain click opens the artifact in a large window of the browser, with its own claude.ai
// sign-in (claude.ai refuses frames). The link's own new tab is kept for a modifier or middle click, a phone, a blocked
// window, and the desktop app, whose window hands it to the default browser (`desktop` FR-12).
export function ArtifactLink({ href, children }: { href: string; children: ReactNode }) {
  const onClick = (event: MouseEvent) => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if ("__TAURI__" in window || window.matchMedia("(pointer: coarse)").matches) return;
    // availLeft and availTop are Chrome's and Firefox's, not in the DOM typings: the screen Selo Ops is on.
    const screen = window.screen as Screen & { availLeft?: number; availTop?: number };
    const width = Math.min(1440, screen.availWidth - 80);
    const height = screen.availHeight - 80;
    const left = (screen.availLeft ?? 0) + Math.round((screen.availWidth - width) / 2);
    const top = (screen.availTop ?? 0) + 40;
    // No `noopener` in the features: it would make open() return null even on success, hiding a blocked window.
    const popup = window.open(href, "_blank", `popup,width=${String(width)},height=${String(height)},left=${String(left)},top=${String(top)}`);
    if (popup === null) return;
    // Still about:blank here, so same-origin: claude.ai never gets a handle on Selo Ops.
    popup.opener = null;
    event.preventDefault();
  };
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" onClick={onClick}>
      {children}
    </a>
  );
}
