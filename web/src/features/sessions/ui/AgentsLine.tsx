import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { ChevronRightIcon } from "../../../shared/ui/icons.tsx";
import { StatusDot } from "../../../shared/ui/StatusDot.tsx";
import type { Agent } from "../data/sessionView.ts";
import { AgentIcon } from "./AgentControls.tsx";
import { agentKindClass, agentStateText, agentToneOf, stripSummary, type AgentEntry } from "./agentsStrip.ts";
import styles from "./AgentsLine.module.css";

// sessions-live FR-128: the « Agents » line at the top of a project block, folding its agents' rows; folded, one pill per
// agent and a summary; `autoName`, the agent it unfolded for by itself, said on the line.
export function AgentsLine({
  entries,
  nameOf,
  isFolded,
  autoName,
  onToggle,
  onOpen,
}: {
  entries: AgentEntry[];
  nameOf: (agent: Agent) => string;
  isFolded: boolean;
  autoName: string | null;
  onToggle: () => void;
  onOpen: (agent: Agent) => void;
}) {
  return (
    <div className={styles.line}>
      <button type="button" className={`${styles.toggle} ${isFolded ? "" : styles.unfolded}`} aria-expanded={!isFolded} title={t(isFolded ? "sessions.agents.unfold" : "sessions.agents.fold")} onClick={onToggle}>
        <span className={styles.chevron}>
          <ChevronRightIcon />
        </span>
        <span className={styles.name}>{t("sessions.agents.line")}</span>
      </button>
      {autoName !== null && <span className={styles.auto}>{t("sessions.agents.autoUnfolded", { agent: autoName })}</span>}
      {isFolded && (
        <>
          <span className={styles.pills}>
            {entries.map((e) => {
              const name = nameOf(e.agent);
              const state = agentStateText(e.state);
              return (
                <button
                  key={e.agent.kind}
                  type="button"
                  className={`${styles.pill} ${agentKindClass(e.agent.kind, styles)}`}
                  aria-label={t("sessions.agents.pill", { name, state })}
                  title={t("sessions.agents.pill", { name, state })}
                  onClick={() => onOpen(e.agent)}
                >
                  <span className={styles.icon}>
                    <AgentIcon kind={e.agent.kind} />
                  </span>
                  <StatusDot tone={agentToneOf(e)} />
                  {e.agent.pendingProposals > 0 && (
                    <span className={styles.badge} title={tn("sessions.agents.badge", e.agent.pendingProposals)}>
                      {e.agent.pendingProposals}
                    </span>
                  )}
                </button>
              );
            })}
          </span>
          <span className={styles.summary}>{stripSummary(entries)}</span>
        </>
      )}
    </div>
  );
}
