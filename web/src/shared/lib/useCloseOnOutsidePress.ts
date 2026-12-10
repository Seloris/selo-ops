import { useEffect, useEffectEvent } from "react";

// A press outside a top-layer panel (`isInside` false) closes it and goes no further: the click it starts is swallowed,
// so that the tab, the row or the button under it does not act, as a confirmation's own outside layer does.
export function useCloseOnOutsidePress(isOpen: boolean, isInside: (target: Node) => boolean, onClose: () => void) {
  const onPress = useEffectEvent((e: PointerEvent) => {
    if (isInside(e.target as Node)) return;
    const swallow = (click: MouseEvent) => {
      click.stopPropagation();
      click.preventDefault();
    };
    window.addEventListener("click", swallow, { capture: true, once: true });
    // A press with no click after it (a drag, a right press) leaves no swallow behind.
    window.addEventListener("pointerdown", () => window.removeEventListener("click", swallow, true), { capture: true, once: true });
    onClose();
  });
  useEffect(() => {
    if (!isOpen) return;
    const listener = (e: PointerEvent) => onPress(e);
    document.addEventListener("pointerdown", listener);
    return () => document.removeEventListener("pointerdown", listener);
  }, [isOpen]);
}
