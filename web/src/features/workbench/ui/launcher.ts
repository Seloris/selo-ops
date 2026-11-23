import type { Agent, AgentKind, Session } from "../../sessions/data/sessionView.ts";
import { agentStateOf, type AgentState } from "../../sessions/ui/agentsStrip.ts";
import type { NewSessionForm, SimpleCard } from "../../sessions/ui/newSession.ts";
import type { Questions } from "../../settings/ui/settingsForm.ts";

// `workbench` FR-36 to FR-41: the Dashboard Projet's launcher. Pure: no React.

// FR-36: the project's dev agent, « Recherche » and « Recette », the bug monitor in Selo Ops' own project only (as FR-01
// finds it).
export const launcherKinds = (hasBugMonitor: boolean): AgentKind[] => ["devAgent", "researcher", "qaTester", ...(hasBugMonitor ? (["bugMonitor"] as const) : [])];

// FR-36: the agent picked last on the project, kept in this browser.
export const agentKeyOf = (projectId: string) => `selo-ops/workbench/launcher-agent/${projectId}`;
export const pickedAgentOf = (stored: unknown, kinds: readonly AgentKind[]): AgentKind => kinds.find((k) => k === stored) ?? "devAgent";

// FR-36: greyed while off, closed or never started (`sessions-live` FR-103), still chosen by a click.
const GREYED: ReadonlySet<AgentState> = new Set(["disabled", "neverLaunched", "closed"]);
export function isAgentGreyed(agent: Agent | undefined, sessions: readonly Session[]): boolean {
  if (agent === undefined) return true;
  const session = agent.sessionId === null ? undefined : sessions.find((s) => s.id === agent.sessionId && !s.isArchived);
  return GREYED.has(agentStateOf(agent, session));
}

// FR-37: « Voie », the window's « Développer » cards; another card remembered (FR-49) reads « Rapide ».
export const VOIES: readonly SimpleCard[] = ["quick", "deliberate", "mockup", "orchestrate"];
export const voieOf = (card: SimpleCard): SimpleCard => (VOIES.includes(card) ? card : "quick");

// FR-37, `sessions-live` FR-108, FR-134: « Lancer… » opens the window in « Simple » on dev, every choice open to change;
// « Plusieurs sujets » takes no grill; « Questions » untouched (null) is left to the window's preset (`sessions-live` FR-45).
export const devPresetOf = ({ voie, text, questions, grill }: { voie: SimpleCard; text: string; questions: Questions | null; grill: boolean }): Partial<NewSessionForm> => ({
  mode: "simple",
  agent: "devAgent",
  card: voie,
  request: text,
  ...(questions === null ? {} : { questions }),
  grill: voie !== "orchestrate" && grill,
});

// FR-38, `sessions-live` FR-135: « Demander… » opens the window on « Recherche », the text as its question.
export const researchPresetOf = (text: string): Partial<NewSessionForm> => ({ agent: "researcher", request: text });
