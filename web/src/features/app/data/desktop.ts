import type { NotifyChoice } from "../../../shared/lib/flags.ts";
import { isOpen, isTodo, type Session, type SessionState } from "../../sessions/data/sessionView.ts";

// `desktop` FR-05, FR-06: what the page sends the Windows app, through the bridge its window alone exposes. Pure: no React.

type Invoke = (command: string, args: Record<string, unknown>) => Promise<unknown>;

declare global {
  interface Window {
    // Set by the desktop app's window (`withGlobalTauri`); absent in a browser.
    __TAURI__?: { core: { invoke: Invoke } };
  }
}

// null outside the desktop app: nothing is read nor sent for it.
export const desktopInvoke = (): Invoke | null => (typeof window === "undefined" ? null : (window.__TAURI__?.core.invoke ?? null));

// `desktop` FR-05: the badge's count, the sessions « à traiter » (`session` BR-04).
export const todoCount = (sessions: Session[]) => sessions.filter(isTodo).length;

// app FR-07: a flagged session with its switch on notifies at the end of a turn or of its job; never the bug monitor,
// which has no switch (sessions-live FR-42).
const FLAG_STATES: ReadonlySet<SessionState> = new Set(["turn-ended", "job-done"]);

export type SeenStates = Map<string, SessionState>;

// `desktop` FR-06 as app FR-15 does it: the first read is a baseline, then an open session notifies only when its state
// differs from the previous read, into a state the bell checks, or a flagged one with its switch on at its end.
export function noticesOf(previous: SeenStates | null, sessions: Session[], choice: NotifyChoice): { seen: SeenStates; raised: Session[] } {
  const open = sessions.filter(isOpen);
  // Merged, never replaced: a session missing from one read keeps its last state.
  const seen: SeenStates = new Map([...(previous ?? []), ...open.map((s): [string, SessionState] => [s.id, s.state])]);
  if (previous === null) return { seen, raised: [] };
  const raised = open.filter(
    (s) => previous.get(s.id) !== s.state && (choice.states.includes(s.state) || (choice.notify.includes(s.id) && !s.isBugMonitor && FLAG_STATES.has(s.state))),
  );
  return { seen, raised };
}
