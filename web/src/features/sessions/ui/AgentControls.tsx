import { t } from "../../../shared/lib/i18n/index.ts";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { BugIcon, RefreshIcon, RobotIcon, StopIcon } from "../../../shared/ui/icons.tsx";
import { StatusDot } from "../../../shared/ui/StatusDot.tsx";
import type { Agent } from "../data/sessionView.ts";
import bits from "./SessionBits.module.css";

// sessions-live FR-103: each project's agents, their switch and their reset.
export interface AgentActions {
  agents: Agent[];
  onToggle: (agent: Agent) => void;
  onReset: (agent: Agent) => void;
  // A row whose agent has no session shown: its session opened, else the dev agent started (FR-101).
  onOpen: (agent: Agent) => void;
  // The agent whose switch or reset runs: its buttons wait for it (a stop or a start takes up to 30 s).
  busy: Agent | null;
  // FR-60's reason, worded, while the CLI mode is off or unread: switching on and resetting wait for it.
  off: string | null;
}

const isSame = (a: Agent, b: Agent | null) => b !== null && a.targetId === b.targetId && a.kind === b.kind;

export function AgentButtons({ agent, actions }: { agent: Agent; actions: AgentActions }) {
  const isBusy = isSame(agent, actions.busy);
  return (
    <>
      {agent.isEnabled ? (
        <IconButton label={t("sessions.agent.disable")} disabled={isBusy} onClick={() => actions.onToggle(agent)}>
          <StopIcon />
        </IconButton>
      ) : (
        <IconButton label={t("sessions.agent.enable")} tone="accent" tooltip={actions.off ?? undefined} disabled={isBusy || actions.off !== null} onClick={() => actions.onToggle(agent)}>
          <RobotIcon />
        </IconButton>
      )}
      <IconButton
        label={t("sessions.agent.reset")}
        tooltip={actions.off ?? (agent.isEnabled ? undefined : t("sessions.agent.resetOff"))}
        disabled={isBusy || !agent.isEnabled || actions.off !== null}
        onClick={() => actions.onReset(agent)}
      >
        <RefreshIcon />
      </IconButton>
    </>
  );
}

// FR-103: « Désactivé », in place of the state of a disabled agent's session too; `label` the state of an agent with no
// session shown.
export function AgentStateLabel({ label = t("sessions.agent.disabled") }: { label?: string }) {
  return (
    <span className={`${bits.state} ${bits["tone-off"]}`}>
      <StatusDot tone="off" />
      <span className={bits.stateText}>{label}</span>
    </span>
  );
}

export const agentStateText = (agent: Agent) => t(!agent.isEnabled ? "sessions.agent.disabled" : agent.sessionId === null ? "sessions.agent.neverLaunched" : "sessions.agent.closed");

export const agentHint = (agent: Agent) =>
  t(!agent.isEnabled ? "sessions.agent.hintDisabled" : agent.sessionId !== null ? "sessions.agent.hintClosed" : agent.kind === "bugMonitor" ? "sessions.agent.hintMonitor" : "sessions.agent.hintDev");

export function AgentIcon({ agent }: { agent: Agent }) {
  return agent.kind === "bugMonitor" ? <BugIcon /> : <RobotIcon />;
}
