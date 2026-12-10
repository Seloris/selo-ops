import { useEffect, useEffectEvent, type RefObject } from "react";

// A top-layer panel is placed once, by its anchor's box: a scroll of the page or of a column under it (not of the
// panel itself), or a resize of the window, would leave it astray from its anchor, so it closes it.
export function useCloseOnMove(isOpen: boolean, panelRef: RefObject<HTMLElement | null>, onClose: () => void) {
  const close = useEffectEvent(onClose);
  useEffect(() => {
    if (!isOpen) return;
    const onScroll = (e: Event) => {
      if (!(e.target instanceof Node && panelRef.current?.contains(e.target))) close();
    };
    const onResize = () => close();
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [isOpen, panelRef]);
}
