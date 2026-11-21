import { t, tn, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { AGENT_ORDER, agentKindOfSession, isOpen, isTodo, stateOf, VALIDATABLE, type Agent, type AgentKind, type Session, type ShownState } from "../data/sessionView.ts";
import type { DotTone } from "../../../shared/ui/StatusDot.tsx";
import { age, toneOf } from "./sessionText.ts";

// sessions-live FR-103, FR-128, FR-132: a project's agents under its « Agents » line. Pure: no React.

const ROLES: Record<AgentKind, string> = { bugMonitor: "bug-monitor", devAgent: "dev", researcher: "researcher", qaTester: "qa-tester" };

// sessions-live FR-103: « {projet}/dev », « {projet}/researcher »…, wherever an agent shows.
export const agentName = (projectName: string, kind: AgentKind) => `${projectName}/${ROLES[kind]}`;

// sessions-live FR-98, FR-109, FR-129: each agent's stripe and tint, the class of the same name in the caller's module.
const KIND_CLASSES: Record<AgentKind, string> = { bugMonitor: "monitor", devAgent: "devAgent", researcher: "researcher", qaTester: "qaTester" };
export const agentKindClass = (kind: AgentKind | null, styles: Readonly<Record<string, string>>) => (kind === null ? "" : (styles[KIND_CLASSES[kind]] ?? ""));
export const agentClassOf = (s: Session, styles: Readonly<Record<string, string>>) => agentKindClass(agentKindOfSession(s), styles);

// `researcher` BR-02, `qa` BR-06: the agents asleep by default.
export const isSleeperKind = (kind: AgentKind) => kind === "researcher" || kind === "qaTester";

// What an agent's row reads: its open session's state, else its own.
export type AgentState = ShownState | "disabled" | "neverLaunched" | "closed";

export interface AgentEntry {
  agent: Agent;
  // Its recorded session, open or not, when the list holds it.
  session: Session | undefined;
  state: AgentState;
  // « à traiter » (`session` BR-04).
  isTodo: boolean;
}

// FR-103: its open session's state, else « En veille » for a researcher or a qa-tester switched off, « Désactivé »,
// « Jamais lancé » or « Fermé »; « À valider » in place of « En veille », « En pause » or « En attente » while a proposal
// waits (`researcher` BR-05).
export function agentStateOf(agent: Agent, session: Session | undefined): AgentState {
  const state = agentOwnStateOf(agent, session);
  return agent.kind === "researcher" && agent.pendingProposals > 0 && VALIDATABLE.has(state) ? "to-validate" : state;
}

function agentOwnStateOf(agent: Agent, session: Session | undefined): AgentState {
  if (session !== undefined && isOpen(session)) return stateOf(session);
  if (!agent.isEnabled) return isSleeperKind(agent.kind) ? "asleep" : "disabled";
  return agent.sessionId === null ? "neverLaunched" : "closed";
}

// FR-103: a project block's agents, in their order, each with its session and its state.
export function agentEntriesOf(projectKey: string, agents: readonly Agent[], sessions: readonly Session[]): AgentEntry[] {
  return agents
    .filter((a) => a.projectId === projectKey)
    .sort((a, b) => AGENT_ORDER.indexOf(a.kind) - AGENT_ORDER.indexOf(b.kind))
    .map((agent) => {
      const session = agent.sessionId === null ? undefined : sessions.find((s) => s.id === agent.sessionId && !s.isArchived);
      const state = agentStateOf(agent, session);
      return { agent, session, state, isTodo: state === "to-validate" || (session !== undefined && isTodo(session)) };
    });
}

const STATE_KEYS: Partial<Record<AgentState, MessageKey>> = {
  disabled: "sessions.agent.disabled",
  neverLaunched: "sessions.agent.neverLaunched",
  closed: "sessions.agent.closed",
};

// sessions-live FR-10: its open session's dot, amber while a proposal waits, else a hollow grey.
export const agentToneOf = (e: AgentEntry): DotTone => (e.state === "to-validate" ? "warn" : e.session !== undefined && isOpen(e.session) ? toneOf(e.session) : "off");

export const agentStateText = (state: AgentState) => t(STATE_KEYS[state] ?? (`sessions.state.${state}` as MessageKey));

// FR-128: the folded line's summary, « au calme · 1 en veille », « 1 au travail · 2 à valider ».
export function stripSummary(entries: readonly AgentEntry[]): string {
  const working = entries.filter((e) => e.state === "working" || e.state === "starting").length;
  const todo = entries.filter((e) => e.isTodo).length;
  const asleep = entries.filter((e) => e.state === "asleep").length;
  return [
    working > 0 ? t("sessions.agents.working", { count: working }) : t("sessions.agents.calm"),
    todo > 0 && t("sessions.agents.toValidate", { count: todo }),
    asleep > 0 && t("sessions.agents.asleep", { count: asleep }),
  ]
    .filter((part): part is string => typeof part === "string")
    .join(" · ");
}

// A session's open descendants « à traiter », whatever their depth.
function hasTodoBelow(rootId: string, sessions: readonly Session[]): boolean {
  const below = new Set([rootId]);
  for (let isAdded = true; isAdded; ) {
    isAdded = false;
    for (const s of sessions) {
      if (s.parentId === null || below.has(s.id) || !below.has(s.parentId)) continue;
      below.add(s.id);
      isAdded = true;
    }
  }
  return sessions.some((s) => s.id !== rootId && below.has(s.id) && isTodo(s));
}

// FR-128: the agent the line unfolds for by itself, an agent « à traiter » or the dev agent through a sub-session of its
// own; null when none is.
export function autoUnfoldOf(entries: readonly AgentEntry[], sessions: readonly Session[]): AgentKind | null {
  const own = entries.find((e) => e.isTodo);
  if (own) return own.agent.kind;
  const dev = entries.find((e) => e.agent.kind === "devAgent" && e.agent.sessionId !== null && hasTodoBelow(e.agent.sessionId, sessions));
  return dev ? dev.agent.kind : null;
}

// FR-128: the projects whose « Agents » line the person folded, remembered in the browser.
export const FOLDED_KEY = "selo-ops/agents-folded";

export const parseFolded = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);

export const toggleFolded = (folded: readonly string[], projectKey: string): string[] =>
  folded.includes(projectKey) ? folded.filter((k) => k !== projectKey) : [...folded, projectKey];

// FR-132: the researcher's and the qa-tester's context line; the others' when no session of theirs is open. null: the
// researcher at work with nothing waiting, its session's own line.
export function agentHint(entry: AgentEntry, now: number): string | null {
  const { agent, state } = entry;
  if (agent.kind === "researcher") {
    if (agent.pendingProposals > 0) return tn("sessions.agent.proposalsWaiting", agent.pendingProposals);
    return entry.session !== undefined && isOpen(entry.session) ? null : t("sessions.agent.hintResearcher");
  }
  if (agent.kind === "qaTester") {
    const last = agent.lastRecette;
    if (last === null) return t("sessions.agent.hintQa");
    const mode = t(last.mode === "targeted" ? "sessions.agent.recetteTargeted" : "sessions.agent.recetteFree");
    if (last.state === "running") {
      const duration = age(now - Date.parse(last.launchedAt));
      return last.request === null ? t("sessions.agent.recetteRunningFree", { mode, duration }) : t("sessions.agent.recetteRunning", { mode, request: last.request, duration });
    }
    return last.counts === null ? t("sessions.agent.hintQa") : t("sessions.agent.recetteLast", { mode, ...last.counts });
  }
  if (state === "disabled") return t("sessions.agent.hintDisabled");
  if (state === "closed") return t("sessions.agent.hintClosed");
  return t(agent.kind === "bugMonitor" ? "sessions.agent.hintMonitor" : "sessions.agent.hintDev");
}
