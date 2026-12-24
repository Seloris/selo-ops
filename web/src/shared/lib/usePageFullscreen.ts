import { useCallback, useEffect, useState } from "react";

// A page's full screen (sessions-live FR-37, projects FR-10): the browser's, on the whole document rather than the page's
// own element, so that the shell's notice (app FR-48), its windows and its toasts show there too.
export function usePageFullscreen() {
  const [isFullscreen, setFullscreen] = useState(false);
  // The browser's own Échap leaves its full screen: the page follows, and the other way round.
  useEffect(() => {
    const onChange = () => {
      if (!document.fullscreenElement) setFullscreen(false);
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      // Leaving the page leaves its full screen, which the document would keep.
      if (document.fullscreenElement === document.documentElement) void document.exitFullscreen().catch(() => undefined);
    };
  }, []);
  useEffect(() => {
    if (!isFullscreen && document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  }, [isFullscreen]);
  const enter = useCallback(() => {
    setFullscreen(true);
    // Refused (or unsupported): the page still hides what its full screen hides.
    void document.documentElement.requestFullscreen?.().catch(() => undefined);
  }, []);
  const leave = useCallback(() => setFullscreen(false), []);
  return { isFullscreen, enter, leave };
}
