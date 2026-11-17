import { toggleFlag, toggleNotify } from "../../../shared/lib/flags.ts";
import { useNotifyChoice } from "../../settings/data/useNotifyChoice.ts";
import { isPinned, type Session } from "./sessionView.ts";

// sessions-live FR-42: the pinned sessions (the choice's `flagged` ids) and their « Me notifier » switches, kept by Selo Ops.
export interface SessionFlags {
  isFlagged(id: string): boolean;
  // A stored pin, the bug monitor or a dev agent (`isPinned`).
  isPinned(s: Session): boolean;
  isNotified(id: string): boolean;
  toggleFlag(id: string): void;
  // `isAlwaysPinned`: a dev agent, notified with no stored pin.
  toggleNotify(id: string, isAlwaysPinned?: boolean): void;
}

export function useSessionFlags(): SessionFlags {
  const { choice, update } = useNotifyChoice();
  return {
    isFlagged: (id) => choice.flagged.includes(id),
    isPinned: (s) => isPinned(s, new Set(choice.flagged)),
    isNotified: (id) => choice.notify.includes(id),
    toggleFlag: (id) => update((c) => toggleFlag(c, id)),
    toggleNotify: (id, isAlwaysPinned) => update((c) => toggleNotify(c, id, isAlwaysPinned)),
  };
}
