import type { components } from "../../api/schema.d.ts";
import { readStored } from "./storage.ts";

// sessions-live FR-42, app FR-05, FR-07: the notify choice Selo Ops keeps: the states that notify, the sessions pinned
// (`flagged`, sessions-live FR-42), and those whose switch is on (a flagged session or a dev agent).
export type NotifyChoice = components["schemas"]["NotifyChoice"];
type State = NotifyChoice["states"][number];
const STATES: ReadonlySet<string> = new Set<State>(["awaiting-answer", "awaiting-permission", "awaiting-commit", "stopped", "working", "turn-ended", "job-done"]);

export const EMPTY_CHOICE: NotifyChoice = { states: [], flagged: [], notify: [] };

// What this browser remembered before Selo Ops kept the choice: sent once, then removed.
const STORED_FLAGS = "selo-ops/session-flags";
const STORED_STATES = "selo-ops/notify-states";

const ids = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);

// The choice these stored values give, null when they give none.
export function carryOverOf(storedFlags: unknown, storedStates: unknown): NotifyChoice | null {
  const { flagged, notify } = typeof storedFlags === "object" && storedFlags !== null ? (storedFlags as Record<string, unknown>) : {};
  const flaggedIds = ids(flagged);
  // A state the API does not know would refuse the whole choice.
  const states = ids(storedStates).filter((s): s is State => STATES.has(s));
  const choice = { states, flagged: flaggedIds, notify: ids(notify).filter((id) => flaggedIds.includes(id)) };
  return choice.states.length > 0 || choice.flagged.length > 0 ? choice : null;
}

export const readCarryOver = () => carryOverOf(readStored(STORED_FLAGS), readStored(STORED_STATES));

export function clearCarryOver(): void {
  try {
    window.localStorage.removeItem(STORED_FLAGS);
    window.localStorage.removeItem(STORED_STATES);
  } catch {
    // storage blocked: nothing was stored either
  }
}

export const toggleState = (choice: NotifyChoice, state: State): NotifyChoice => ({
  ...choice,
  states: choice.states.includes(state) ? choice.states.filter((s) => s !== state) : [...choice.states, state],
});

// Unflagging also stops the session's notifications.
export function toggleFlag(choice: NotifyChoice, id: string): NotifyChoice {
  if (!choice.flagged.includes(id)) return { ...choice, flagged: [...choice.flagged, id] };
  return { ...choice, flagged: choice.flagged.filter((f) => f !== id), notify: choice.notify.filter((n) => n !== id) };
}

// Only a flagged session notifies, or a dev agent, always pinned (sessions-live FR-42).
export function toggleNotify(choice: NotifyChoice, id: string, isAlwaysPinned = false): NotifyChoice {
  if (choice.notify.includes(id)) return { ...choice, notify: choice.notify.filter((n) => n !== id) };
  return isAlwaysPinned || choice.flagged.includes(id) ? { ...choice, notify: [...choice.notify, id] } : choice;
}

// app FR-36: « Par défaut », « Personnalisé » or « Aucune », for one project.
export type ProjectMode = "default" | "custom" | "none";

export const projectModeOf = (choice: NotifyChoice, projectId: string): ProjectMode => choice.projects?.[projectId]?.mode ?? "default";

// app FR-36: the states a session of this project notifies: its own choice, else « Par défaut ».
export function statesOf(choice: NotifyChoice, projectId: string): State[] {
  const own = choice.projects?.[projectId];
  if (own === undefined) return choice.states;
  return own.mode === "none" ? [] : own.states;
}

// app FR-05: nothing notifies while « Par défaut » checks nothing and no project has states of its own checked.
export const isNothingNotified = (choice: NotifyChoice) =>
  choice.states.length === 0 && Object.values(choice.projects ?? {}).every((p) => p.mode === "none" || p.states.length === 0);

// app FR-36: « Personnalisé » starts from the states it had, else from « Par défaut »'s; « Aucune » keeps them for later.
export function setProjectMode(choice: NotifyChoice, projectId: string, mode: ProjectMode): NotifyChoice {
  const { [projectId]: own, ...others } = choice.projects ?? {};
  if (mode === "default") return { ...choice, projects: others };
  return { ...choice, projects: { ...others, [projectId]: { mode, states: own?.states ?? choice.states } } };
}

export function toggleProjectState(choice: NotifyChoice, projectId: string, state: State): NotifyChoice {
  const own = choice.projects?.[projectId];
  if (own === undefined) return choice;
  const states = own.states.includes(state) ? own.states.filter((s) => s !== state) : [...own.states, state];
  return { ...choice, projects: { ...choice.projects, [projectId]: { ...own, states } } };
}
