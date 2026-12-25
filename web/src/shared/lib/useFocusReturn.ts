import { useCallback, useEffect, useRef } from "react";

// A dialog taken out of the page while open never gives the focus back, as one closed does: this gives it to what had it
// when the returned function was called, just before `showModal()`, unless something else took it meanwhile.
export function useFocusReturn(): () => void {
  const opener = useRef<Element | null>(null);
  useEffect(
    () => () => {
      const isFocusLost = document.activeElement === null || document.activeElement === document.body;
      if (isFocusLost && opener.current instanceof HTMLElement) opener.current.focus();
    },
    [],
  );
  return useCallback(() => {
    opener.current = document.activeElement;
  }, []);
}
