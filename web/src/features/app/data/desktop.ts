import { statesOf, type NotifyChoice } from "../../../shared/lib/flags.ts";
import { isPushSupported } from "../../../shared/lib/notifications.ts";
import { bucketOf, isAlwaysPinned, isOpen, isQuotaWaiting, isResuming, isTodo, stateOf, type Session, type ShownState } from "../../sessions/data/sessionView.ts";

import { desktopInvoke } from "../../../shared/lib/desktopInvoke.ts";

// `desktop` FR-05, FR-06: what the page sends the Windows app, through the bridge its window alone exposes. Pure: no React.

export { desktopInvoke };

// `desktop` FR-11: the app's mode, read from what serves this page (« Dev »: the dev front; « Build »: the built one); null
// outside the desktop app, where « Réglages » has no such section.
export type DesktopMode = "build" | "dev";
export const desktopMode = (): DesktopMode | null => (desktopInvoke() === null ? null : import.meta.env.DEV ? "dev" : "build");

// `desktop` FR-11: the app stops what it started and opens the other mode, the window reloaded on it.
export const switchDesktopMode = (mode: DesktopMode) => void desktopInvoke()?.("set_mode", { mode }).catch(() => undefined);

// `desktop` FR-06, app FR-36: the app's window notifies through Windows (`notify`), never through web push, whose permission
// WebView2 denies: in it, the page neither asks that permission nor registers.
export const isWebPushUsed = () => desktopInvoke() === null && isPushSupported();

// `desktop` FR-05: the badge's count, the sessions « à traiter » (`session` BR-04).
export const todoCount = (sessions: Session[]) => sessions.filter(isTodo).length;

// `desktop` BR-07: whether some session's work keeps Windows awake; the one place that says so. One waiting for its quota's
// reset counts only for a reset due within 5 hours, or not known yet, which lasts a few minutes at most; no longer 15 minutes
// after it, its resume failing or held since.
const RESET_AWAKE_MS = 5 * 60 * 60_000;
const RESET_PAST_MS = 15 * 60_000;
const isResetNear = (s: Session, now: number) => {
  if (!isQuotaWaiting(s) || s.quotaWait.resetsAt === null) return true;
  const left = Date.parse(s.quotaWait.resetsAt) - now;
  return left <= RESET_AWAKE_MS && left >= -RESET_PAST_MS;
};
export const isWorkUnderWay = (sessions: Session[], now: number) => sessions.some((s) => isOpen(s) && bucketOf(stateOf(s)) === "run" && isResetNear(s, now));

// app FR-24: the app icon's look, the browser tab's (app FR-25) and the tray's (`desktop` FR-05).
export type Look = "question" | "working" | "done" | "idle";

// app FR-24: « terminé » shows this long after the session's own last update.
export const DONE_MS = 10 * 60_000;

// app FR-24: the most urgent look of the open sessions; the projects' agents (sessions-live FR-103) count for « question »
// only, a research done whose proposal waits included.
export function lookOf(sessions: Session[], now: number): Look {
  const open = sessions.filter(isOpen);
  if (sessions.some(isTodo)) return "question";
  const own = open.filter((s) => !isAlwaysPinned(s));
  if (own.some((s) => s.state === "working" || s.state === "starting")) return "working";
  if (doneEndsAt(sessions, now) !== null) return "done";
  return "idle";
}

// app FR-24: when « terminé » ends with no new read, the last of its sessions' ends; null when none shows it.
export function doneEndsAt(sessions: Session[], now: number): number | null {
  const ends = sessions
    .filter((s) => isOpen(s) && !isAlwaysPinned(s) && (s.state === "job-done" || s.state === "turn-ended"))
    .map((s) => Date.parse(s.updatedAt) + DONE_MS)
    .filter((end) => end > now);
  return ends.length === 0 ? null : Math.max(...ends);
}

// app FR-07: a flagged session with its switch on notifies at the end of a turn or of its job; never the bug monitor,
// which has no switch (sessions-live FR-42); a dev agent's turn end reads « En attente » (`dev-agent` BR-09).
const FLAG_STATES: ReadonlySet<ShownState> = new Set(["turn-ended", "waiting", "job-done", "awaiting-review"]);

export type SeenStates = Map<string, ShownState>;

// `desktop` FR-06 as app FR-15 does it: the first read is a baseline, then an open session notifies only when its state
// differs from the previous read, into a state the bell checks, or a flagged one with its switch on at its end; an
// agent's « En pause » and « En attente » are no state the bell checks (`dev-agent` BR-09).
export function noticesOf(previous: SeenStates | null, sessions: Session[], choice: NotifyChoice): { seen: SeenStates; raised: Session[] } {
  // `researcher` BR-05: a research done whose proposal waits notifies too.
  const open = sessions.filter((s) => (isOpen(s) || isTodo(s)) && !isResuming(s));
  // Merged, never replaced: a session missing from one read keeps its last state.
  const seen: SeenStates = new Map([...(previous ?? []), ...open.map((s): [string, ShownState] => [s.id, stateOf(s)])]);
  if (previous === null) return { seen, raised: [] };
  const raised = open.filter(
    (s) => {
      const state = stateOf(s);
      // `session` BR-97: a guided review waiting counts as « Attend ta réponse ».
      const checked: ShownState = state === "awaiting-guided-review" ? "awaiting-answer" : state;
      return previous.get(s.id) !== state && ((statesOf(choice, s.projectId) as ShownState[]).includes(checked) || (choice.notify.includes(s.id) && !s.isBugMonitor && FLAG_STATES.has(state)));
    },
  );
  return { seen, raised };
}
