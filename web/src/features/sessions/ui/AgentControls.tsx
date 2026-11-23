import { useState } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Dropdown, DropdownCheck, DropdownItem, DropdownNote, DropdownSeparator } from "../../../shared/ui/Dropdown.tsx";
import { Switch } from "../../../shared/ui/Switch.tsx";
import { BugIcon, CheckIcon, ChatIcon, MoreIcon, PlayIcon, RefreshIcon, RobotIcon, SearchIcon } from "../../../shared/ui/icons.tsx";
import { agentModelOf, modelOptions, optionOf, type AgentModel, type LaunchModel } from "../../settings/ui/launchModels.ts";
import { StatusDot, type DotTone } from "../../../shared/ui/StatusDot.tsx";
import type { Agent, AgentKind } from "../data/sessionView.ts";
import { isTaskKind } from "./agentsStrip.ts";
import bits from "./SessionBits.module.css";

// sessions-live FR-103: each project's agents, their switch, their « ⋯ » menu (« Modèle », « Réinitialiser l’agent »);
// FR-138: the « Recherche » and « Recette » categories' « Demander » and « Lancer une recette », with « Modèle » alone.
export interface AgentActions {
  agents: Agent[];
  // « {projet}/{agent} », its switch's name.
  nameOf: (agent: Agent) => string;
  onToggle: (agent: Agent) => void;
  onReset: (agent: Agent) => void;
  // A click on an agent's row or pill: its session opened, the dev agent started when it has none (`dev-agent` BR-02).
  onOpen: (agent: Agent) => void;
  // FR-130: « Recherche »'s panel.
  onAsk: (agent: Agent) => void;
  // FR-132: the project's Dashboard Projet on « Recette ».
  onRecette: (agent: Agent) => void;
  // The agent whose switch or reset runs: its buttons wait for it (a stop or a start takes up to 30 s).
  busy: Agent | null;
  // FR-60's reason, worded, while the CLI mode is off or unread: switching on and resetting wait for it.
  off: string | null;
  // `settings` BR-12: « Modèle », saved at once, applied at the agent's next start (`session` BR-50).
  onModel: (agent: Agent, model: AgentModel) => void;
  // « Modèle des sessions », which « Par défaut » follows, and Claude Code's own `model`; undefined while unread.
  models: { general: LaunchModel; claudeCode: string | null } | undefined;
}

const isSame = (a: Agent, b: Agent | null) => b !== null && a.targetId === b.targetId && a.kind === b.kind;

// `recetteOff`: why « Lancer une recette » waits (FR-138), disabled with it on hover.
export function AgentButtons({ agent, actions, recetteOff = null }: { agent: Agent; actions: AgentActions; recetteOff?: string | null }) {
  const isBusy = isSame(agent, actions.busy);
  const [isMenuOpen, setMenuOpen] = useState(false);
  const models = actions.models;
  const options = models === undefined ? [] : modelOptions(models.claudeCode, models.general);
  const current = options.find((o) => o.value === optionOf(agent.model));
  const resetOff = actions.off ?? (agent.isEnabled ? null : t("sessions.agent.resetOff"));
  const isAgent = !isTaskKind(agent.kind);
  return (
    <>
      {agent.kind === "researcher" && (
        <Button size="sm" variant="quiet" title={t("sessions.agent.askHint")} onClick={() => actions.onAsk(agent)}>
          <ChatIcon />
          {t("sessions.agent.ask")}
        </Button>
      )}
      {agent.kind === "qaTester" && (
        <Button size="sm" variant="quiet" title={recetteOff ?? t("sessions.agent.recetteHint")} disabled={recetteOff !== null} onClick={() => actions.onRecette(agent)}>
          <PlayIcon />
          {t("sessions.agent.recette")}
        </Button>
      )}
      {isAgent && (
        <Switch
          label={t("sessions.agent.switchOn", { name: actions.nameOf(agent) })}
          isLabelHidden
          title={agent.isEnabled ? t("sessions.agent.disable") : (actions.off ?? t("sessions.agent.enable"))}
          checked={agent.isEnabled}
          disabled={isBusy || (!agent.isEnabled && actions.off !== null)}
          onChange={() => actions.onToggle(agent)}
        />
      )}
      <Dropdown
        trigger={<MoreIcon />}
        triggerLabel={current === undefined ? t("sessions.agent.more") : `${t("sessions.agent.more")} · ${current.label}`}
        size="sm"
        align="end"
        hasChevron={false}
        disabled={isBusy}
        isOpen={isMenuOpen}
        onToggle={() => setMenuOpen((open) => !open)}
        onClose={() => setMenuOpen(false)}
        closeLabel={t("sessions.agent.moreClose")}
        panelLabel={t("sessions.agent.more")}
      >
        <DropdownNote>{t("sessions.agent.model")}</DropdownNote>
        {options.map((o) => (
          <DropdownCheck
            key={o.value}
            label={o.label}
            isChecked={o.value === current?.value}
            onChange={() => {
              setMenuOpen(false);
              if (o.value !== current?.value) actions.onModel(agent, agentModelOf(o.value));
            }}
          />
        ))}
        {isAgent && <DropdownSeparator />}
        {isAgent && (
          <DropdownItem
            icon={<RefreshIcon />}
            label={t("sessions.agent.reset")}
            hint={resetOff}
            disabled={resetOff !== null}
            onSelect={() => {
              setMenuOpen(false);
              actions.onReset(agent);
            }}
          />
        )}
      </Dropdown>
    </>
  );
}

// FR-103: the state of an agent with no session shown; one whose session shows reads its state (`dev-agent` BR-09).
export function AgentStateLabel({ label, tone }: { label: string; tone: DotTone }) {
  return (
    <span className={`${bits.state} ${bits[`tone-${tone}`]}`}>
      <StatusDot tone={tone} />
      <span className={bits.stateText}>{label}</span>
    </span>
  );
}

// FR-98, FR-109, FR-129: each agent's icon.
export function AgentIcon({ kind }: { kind: AgentKind }) {
  if (kind === "bugMonitor") return <BugIcon />;
  if (kind === "researcher") return <SearchIcon />;
  if (kind === "qaTester") return <CheckIcon />;
  return <RobotIcon />;
}
