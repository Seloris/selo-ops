import { toggleFlag, toggleNotify } from "../../../shared/lib/flags.ts";
import { useNotifyChoice } from "../../settings/data/useNotifyChoice.ts";

// sessions-live FR-42: the pinned sessions (the choice's `flagged` ids) and their « Me notifier » switches, kept by Selo Ops.
export interface SessionFlags {
  isFlagged(id: string): boolean;
  isNotified(id: string): boolean;
  toggleFlag(id: string): void;
  toggleNotify(id: string): void;
}

export function useSessionFlags(): SessionFlags {
  const { choice, update } = useNotifyChoice();
  return {
    isFlagged: (id) => choice.flagged.includes(id),
    isNotified: (id) => choice.notify.includes(id),
    toggleFlag: (id) => update((c) => toggleFlag(c, id)),
    toggleNotify: (id) => update((c) => toggleNotify(c, id)),
  };
}
