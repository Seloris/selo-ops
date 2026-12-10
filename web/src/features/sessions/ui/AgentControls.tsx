import { useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { floatingPlace } from "../../../shared/lib/floatingPlace.ts";
import { useCloseOnMove } from "../../../shared/lib/useCloseOnMove.ts";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Dropdown, DropdownCheck, DropdownItem, DropdownNote, DropdownSeparator } from "../../../shared/ui/Dropdown.tsx";
import { Switch } from "../../../shared/ui/Switch.tsx";
import { BugIcon, ChatIcon, FlaskIcon, MoreIcon, PlayIcon, RefreshIcon, RobotIcon, SearchIcon } from "../../../shared/ui/icons.tsx";
import { agentModelOf, modelOptions, optionOf, type AgentModel, type LaunchModel } from "../../settings/ui/launchModels.ts";
import { StatusDot, type DotTone } from "../../../shared/ui/StatusDot.tsx";
import type { Agent, AgentKind } from "../data/sessionView.ts";
import { isTaskKind } from "./agentsStrip.ts";
import bits from "./SessionBits.module.css";
import styles from "./AgentControls.module.css";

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

export const isSameAgent = (a: Agent, b: Agent | null) => b !== null && a.targetId === b.targetId && a.kind === b.kind;

function modelsOf(agent: Agent, { models }: AgentActions) {
  const options = models === undefined ? [] : modelOptions(models.claudeCode, models.general);
  return { options, current: options.find((o) => o.value === optionOf(agent.model)) };
}

const resetOffOf = (agent: Agent, actions: AgentActions) => actions.off ?? (agent.isEnabled ? null : t("sessions.agent.resetOff"));

// FR-103: what an agent's « ⋯ » menu holds, in its row's context menu too (FR-165); `onAskReset`, the dev agent's
// confirmation in the menu's place.
export function AgentMenuItems({ agent, actions, onDone, onAskReset }: { agent: Agent; actions: AgentActions; onDone: () => void; onAskReset: () => void }) {
  const { options, current } = modelsOf(agent, actions);
  const resetOff = resetOffOf(agent, actions);
  return (
    <>
      <DropdownNote>{t("sessions.agent.model")}</DropdownNote>
      {options.map((o) => (
        <DropdownCheck
          key={o.value}
          label={o.label}
          isChecked={o.value === current?.value}
          onChange={() => {
            onDone();
            if (o.value !== current?.value) actions.onModel(agent, agentModelOf(o.value));
          }}
        />
      ))}
      {!isTaskKind(agent.kind) && (
        <>
          <DropdownSeparator />
          <DropdownItem
            icon={<RefreshIcon />}
            label={t("sessions.agent.reset")}
            hint={resetOff}
            disabled={resetOff !== null}
            onSelect={() => {
              if (agent.kind === "devAgent") return onAskReset();
              onDone();
              actions.onReset(agent);
            }}
          />
        </>
      )}
    </>
  );
}

// FR-103: « Réinitialiser {projet}/dev ? », anchored under its « ⋯ ».
export function AgentResetConfirm({ agent, actions, returnTo, onDone }: { agent: Agent; actions: AgentActions; returnTo: RefObject<HTMLElement | null>; onDone: () => void }) {
  if (resetOffOf(agent, actions) !== null || isSameAgent(agent, actions.busy)) return null;
  return (
    <AgentConfirm
      title={t("sessions.agent.resetConfirmTitle", { name: actions.nameOf(agent) })}
      message={t("sessions.agent.resetConfirmText")}
      confirmLabel={t("sessions.agent.resetConfirm")}
      returnTo={returnTo}
      onCancel={onDone}
      onConfirm={() => {
        onDone();
        actions.onReset(agent);
      }}
    />
  );
}

// `recetteOff`: why « Lancer une recette » waits (FR-138), disabled with it on hover.
export function AgentButtons({ agent, actions, recetteOff = null }: { agent: Agent; actions: AgentActions; recetteOff?: string | null }) {
  const isBusy = isSameAgent(agent, actions.busy);
  const [isMenuOpen, setMenuOpen] = useState(false);
  const { current } = modelsOf(agent, actions);
  const isAgent = !isTaskKind(agent.kind);
  // FR-103: switching the dev agent off and resetting it ask first; the bug monitor acts at once.
  const [confirm, setConfirm] = useState<"off" | "reset" | null>(null);
  const switchRef = useRef<HTMLSpanElement>(null);
  const moreRef = useRef<HTMLSpanElement>(null);
  const isDev = agent.kind === "devAgent";
  const name = actions.nameOf(agent);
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
        <span ref={switchRef} className={styles.anchor}>
          <Switch
            label={t("sessions.agent.switchOn", { name })}
            isLabelHidden
            size="sm"
            title={agent.isEnabled ? t("sessions.agent.disable") : (actions.off ?? t("sessions.agent.enable"))}
            checked={agent.isEnabled}
            disabled={isBusy || (!agent.isEnabled && actions.off !== null)}
            onChange={() => (isDev && agent.isEnabled ? setConfirm("off") : actions.onToggle(agent))}
          />
          {confirm === "off" && agent.isEnabled && !isBusy && (
            <AgentConfirm
              title={t("sessions.agent.offConfirmTitle", { name })}
              message={t("sessions.agent.offConfirmText")}
              confirmLabel={t("sessions.agent.offConfirm")}
              returnTo={switchRef}
              onCancel={() => setConfirm(null)}
              onConfirm={() => {
                setConfirm(null);
                actions.onToggle(agent);
              }}
            />
          )}
        </span>
      )}
      <span ref={moreRef} className={styles.anchor} data-agent-more="">
        <Dropdown
          trigger={<MoreIcon />}
          triggerLabel={current === undefined ? t("sessions.agent.more") : `${t("sessions.agent.more")} · ${current.label}`}
          size="sm"
          align="end"
          hasChevron={false}
          isFloating
          disabled={isBusy}
          isOpen={isMenuOpen}
          onToggle={() => setMenuOpen((open) => !open)}
          onClose={() => setMenuOpen(false)}
          closeLabel={t("sessions.agent.moreClose")}
          panelLabel={t("sessions.agent.more")}
        >
          <div className={styles.menu}>
            <AgentMenuItems
              agent={agent}
              actions={actions}
              onDone={() => setMenuOpen(false)}
              onAskReset={() => {
                setMenuOpen(false);
                setConfirm("reset");
              }}
            />
          </div>
        </Dropdown>
        {confirm === "reset" && <AgentResetConfirm agent={agent} actions={actions} returnTo={moreRef} onDone={() => setConfirm(null)} />}
      </span>
    </>
  );
}

// FR-103: the confirmation anchored under the control clicked, « Annuler » focused; Échap or a click outside cancels,
// the focus going back to that control. In the top layer (a popover), so that a dimmed row (`.dim`), a later row nor a
// later block covers it, whole in the window.
function AgentConfirm({
  title,
  message,
  confirmLabel,
  returnTo,
  onCancel,
  onConfirm,
}: {
  title: string;
  message: string;
  confirmLabel: string;
  returnTo: RefObject<HTMLElement | null>;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const id = useId();
  const cancel = () => {
    onCancel();
    returnTo.current?.querySelector<HTMLElement>("input, button")?.focus({ preventScroll: true });
  };
  const layerRef = useRef<HTMLDivElement>(null);
  const confirmRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [place, setPlace] = useState<CSSProperties | undefined>(undefined);
  useLayoutEffect(() => {
    const rect = returnTo.current?.getBoundingClientRect();
    const confirm = confirmRef.current;
    if (layerRef.current === null || confirm === null || rect === undefined) return;
    layerRef.current.showPopover();
    // Right-aligned under the control, above it when the room below is short, whole in the window; on a phone it spans
    // the screen, as the Dropdown's.
    const { left, ...room } = floatingPlace(rect, { width: confirm.offsetWidth, height: confirm.offsetHeight }, { width: window.innerWidth, height: window.innerHeight }, "end");
    setPlace({ ...room, ...(window.innerWidth <= 600 ? { left: 16, right: 16 } : { left }) });
    cancelRef.current?.focus({ preventScroll: true });
  }, [returnTo]);
  useCloseOnMove(true, confirmRef, cancel);
  const onEscape = useEffectEvent(cancel);
  useEffect(() => {
    // Captured first, as the Dropdown's, so the page's own Échap (closing a detail) never sees it.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      e.preventDefault();
      onEscape();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  return (
    <div ref={layerRef} className={styles.layer} popover="manual">
      <button type="button" className={styles.away} aria-label={t("sessions.agent.confirmCancel")} tabIndex={-1} onClick={cancel} />
      <div ref={confirmRef} className={styles.confirm} style={place} role="alertdialog" aria-labelledby={`${id}-title`} aria-describedby={`${id}-text`}>
        <h3 id={`${id}-title`}>{title}</h3>
        <p id={`${id}-text`}>{message}</p>
        <div className={styles.buttons}>
          <Button ref={cancelRef} size="sm" onClick={cancel}>
            {t("sessions.agent.confirmCancel")}
          </Button>
          <Button size="sm" variant="danger" onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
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
  if (kind === "qaTester") return <FlaskIcon />;
  return <RobotIcon />;
}
