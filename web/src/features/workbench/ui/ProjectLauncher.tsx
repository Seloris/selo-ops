import { useRef, useState, type ReactNode } from "react";
import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Dropdown, DropdownItem } from "../../../shared/ui/Dropdown.tsx";
import { BlueprintIcon, ImageIcon, PlusIcon, RobotIcon, TreeIcon } from "../../../shared/ui/icons.tsx";
import { Segmented } from "../../../shared/ui/Segmented.tsx";
import { Select } from "../../../shared/ui/Select.tsx";
import { Switch } from "../../../shared/ui/Switch.tsx";
import { TextArea } from "../../../shared/ui/TextArea.tsx";
import type { AgentKind } from "../../sessions/data/sessionView.ts";
import { AgentIcon } from "../../sessions/ui/AgentControls.tsx";
import type { RecetteMode, SimpleCard } from "../../sessions/ui/newSession.ts";
import { launchModelOf, optionOf, presetModelOptions, type LaunchModel } from "../../settings/ui/launchModels.ts";
import { QUESTIONS, type Questions } from "../../settings/ui/settingsForm.ts";
import type { DevLaunch, DevLaunchDefaults } from "./devLaunch.ts";
import { DevLaunchButton } from "./DevLaunchButton.tsx";
import { VOIES } from "./launcher.ts";
import { MULTI_MAX } from "./multiAction.ts";
import styles from "./ProjectLauncher.module.css";

export interface LauncherAgent {
  kind: AgentKind;
  // « {projet}/dev »…
  label: string;
  isGreyed: boolean;
}

const VOIE_ICONS: Partial<Record<SimpleCard, ReactNode>> = { quick: <RobotIcon />, deliberate: <BlueprintIcon />, mockup: <ImageIcon />, orchestrate: <TreeIcon /> };
const VOIE_SKILLS: Partial<Record<SimpleCard, string>> = { quick: "pilot › fastlane", deliberate: "pilot › blueprint", mockup: "pilot › mockup" };
const voieLabel = (card: SimpleCard) => t(`sessions.new.card.${card}` as MessageKey);
const voieHint = (card: SimpleCard) => t(card === "orchestrate" ? "sessions.new.skill.orchestrate.when" : (`sessions.new.card.${card}Hint` as MessageKey));
const KIND_CLASSES: Record<AgentKind, string> = { devAgent: "dev", researcher: "researcher", qaTester: "qa", bugMonitor: "monitor" };

// `workbench` FR-24, FR-36 to FR-41: the Dashboard Projet's one entry point to start a session on the project. At rest one
// line (the agents' avatars, the field, « Nouvelle session »); with text or an avatar clicked, the field on three lines,
// « Agent », the options of the agent chosen and its button. No key launches it. `onDone` clears the text and closes it.
export function ProjectLauncher({
  agents,
  picked,
  onPick,
  voie,
  onVoie,
  projectQuestions,
  models,
  launchDefaults,
  block,
  isPending,
  error,
  onNewSession,
  onTicket,
  onDev,
  onAsk,
  onRecette,
}: {
  agents: readonly LauncherAgent[];
  picked: AgentKind;
  onPick(kind: AgentKind): void;
  voie: SimpleCard;
  onVoie(card: SimpleCard): void;
  // `settings` BR-08: the project's effective SELO_QUESTIONS, « Questions »' preset.
  projectQuestions: Questions;
  // FR-41: each agent's own model, undefined while unread (no « Modèle » then).
  models: { claudeCodeModel: string | null; presetOf(kind: AgentKind): LaunchModel | undefined } | null;
  // FR-53: the presets of « Lancer… »'s menu.
  launchDefaults: DevLaunchDefaults | undefined;
  // `sessions-live` FR-60's reason, disabling every button but « Ticket ».
  block: string | null;
  isPending: boolean;
  error: string | null;
  onNewSession(): void;
  // FR-37: « Ticket » opens « Nouveau ticket » in Auto, the text in it.
  onTicket(text: string, onDone: () => void): void;
  // `questions`: the one picked, null while untouched.
  // `launch`: the menu's choices (FR-53), undefined for the defaults.
  onDev(choice: { voie: SimpleCard; questions: Questions | null; grill: boolean; text: string; launch: DevLaunch | undefined }, onDone: () => void): void;
  onAsk(text: string, onDone: () => void): void;
  // `model`: the one picked, undefined while untouched.
  onRecette(choice: { mode: RecetteMode; text: string; model: LaunchModel | undefined }, onDone: () => void): void;
}) {
  const [text, setText] = useState("");
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const [isOpen, setOpen] = useState(false);
  const [isVoieOpen, setVoieOpen] = useState(false);
  // Each opening starts on the presets: the project's « Questions », no grill, « Ciblée », the agent's model.
  const [questions, setQuestions] = useState<Questions | null>(null);
  const [grill, setGrill] = useState(false);
  const [recetteMode, setRecetteMode] = useState<RecetteMode>("targeted");
  const [model, setModel] = useState<LaunchModel | undefined>(undefined);
  const done = () => {
    setText("");
    setOpen(false);
    setQuestions(null);
    setGrill(false);
    setRecetteMode("targeted");
    setModel(undefined);
  };
  const shown = isOpen || text !== "";
  const trimmed = text.trim();
  const hasText = trimmed !== "";
  const label = agents.find((a) => a.kind === picked)?.label ?? "";
  const preset = models?.presetOf(picked);
  const pick = (kind: AgentKind) => {
    onPick(kind);
    // A rest avatar unmounts once clicked: the field takes the focus, so the first letter typed is kept.
    fieldRef.current?.focus();
    setModel(undefined);
    setOpen(true);
  };

  // FR-36: « Recherche » and « Recette » are destinations, square tiles never greyed.
  const isDest = (kind: AgentKind) => kind === "researcher" || kind === "qaTester";
  const avatar = (a: LauncherAgent, isNamed: boolean) => (
    <button
      key={a.kind}
      type="button"
      className={`${styles.agent} ${styles[KIND_CLASSES[a.kind]] ?? ""}`}
      data-named={isNamed || undefined}
      data-dest={isDest(a.kind) || undefined}
      data-greyed={(a.isGreyed && !isDest(a.kind)) || undefined}
      aria-pressed={a.kind === picked}
      aria-label={isNamed ? undefined : a.label}
      title={a.label}
      onClick={() => pick(a.kind)}
    >
      <AgentIcon kind={a.kind} />
      {isNamed && <span className={styles.agentName}>{a.label}</span>}
    </button>
  );

  const field = (
    <TextArea
      ref={fieldRef}
      aria-label={t("workbench.launcher.label")}
      rows={shown ? 3 : 1}
      value={text}
      maxLength={MULTI_MAX}
      placeholder={t("workbench.launcher.placeholder")}
      disabled={isPending}
      onChange={(event) => setText(event.target.value)}
    />
  );

  const modelChoice = models && preset !== undefined && (
    <label className={styles.pill}>
      <span className={styles.pillName}>{t("workbench.launcher.model")}</span>
      <Select value={optionOf(model === undefined ? preset : model)} disabled={isPending} onChange={(event) => setModel(launchModelOf(event.target.value))}>
        {presetModelOptions(models.claudeCodeModel, preset, "settings.model.agent").map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
    </label>
  );

  // The agent's options, its line and its button (FR-37 to FR-39).
  let options: ReactNode = null;
  let hint: string | null = null;
  // `launch`: « Lancer… »'s menu (FR-53), the dev agent's only.
  let go: { label: string; reason: string | null; onClick: (launch?: DevLaunch) => void };
  if (picked === "devAgent") {
    const isOrchestrate = voie === "orchestrate";
    options = (
      <>
        <Dropdown
          trigger={
            <>
              <span className={styles.pillName}>{t("workbench.launcher.voie")}</span>
              {voieLabel(voie)}
            </>
          }
          size="sm"
          isOpen={isVoieOpen}
          onToggle={() => setVoieOpen(!isVoieOpen)}
          onClose={() => setVoieOpen(false)}
          closeLabel={t("workbench.launcher.voieClose")}
          panelLabel={t("workbench.launcher.voie")}
        >
          {VOIES.map((card) => (
            <DropdownItem
              key={card}
              icon={VOIE_ICONS[card]}
              label={voieLabel(card)}
              tag={VOIE_SKILLS[card] ?? t("sessions.lane.orchestrator")}
              hint={voieHint(card)}
              onSelect={() => {
                onVoie(card);
                setVoieOpen(false);
              }}
            />
          ))}
        </Dropdown>
        {!isOrchestrate && (
          <>
            <label className={styles.pill}>
              <span className={styles.pillName}>{t("workbench.launcher.questions")}</span>
              <Select value={questions ?? projectQuestions} disabled={isPending} onChange={(event) => setQuestions(QUESTIONS.find((q) => q === event.target.value) ?? projectQuestions)}>
                {QUESTIONS.map((q) => (
                  <option key={q} value={q}>
                    {t(`sessions.new.questions.${q}`)}
                  </option>
                ))}
              </Select>
            </label>
            <Switch label={t("workbench.launcher.grill")} checked={grill} disabled={isPending} onChange={setGrill} />
          </>
        )}
      </>
    );
    go = {
      label: t("workbench.launcher.devGo"),
      reason: block ?? (hasText ? null : t("workbench.launcher.needText")),
      onClick: (launch) => onDev({ voie, questions, grill: !isOrchestrate && grill, text: trimmed, launch }, done),
    };
  } else if (picked === "researcher") {
    hint = t("workbench.launcher.researchHint", { label });
    go = { label: t("workbench.launcher.researchGo"), reason: block ?? (hasText ? null : t("workbench.launcher.needText")), onClick: () => onAsk(trimmed, done) };
  } else {
    options = (
      <>
        <Segmented
          label={t("workbench.launcher.recette")}
          value={recetteMode}
          onChange={setRecetteMode}
          options={[
            { value: "targeted" as const, label: t("workbench.qa.mode.targeted") },
            { value: "free" as const, label: t("workbench.qa.free") },
          ]}
        />
        {modelChoice}
      </>
    );
    hint = t("workbench.launcher.qaHint");
    go = {
      label: t("workbench.launcher.qaGo"),
      reason: block ?? (recetteMode === "targeted" && !hasText ? t("sessions.new.qaNeedText") : null),
      onClick: () => onRecette({ mode: recetteMode, text: trimmed, model }, done),
    };
  }
  // One tree whatever the state, so that the field keeps its focus when the first letter opens it.
  return (
    <div className={shown ? styles.open : styles.rest}>
      {!shown && (
        <div className={styles.avatars} role="group" aria-label={t("workbench.launcher.agent")}>
          {agents.filter((a) => !isDest(a.kind)).map((a) => avatar(a, false))}
          <span className={styles.dests}>{agents.filter((a) => isDest(a.kind)).map((a) => avatar(a, false))}</span>
        </div>
      )}
      <div className={styles.fieldBox}>
        {field}
        {shown && <span className={styles.count}>{t("sessions.reply.count", { count: text.length, max: MULTI_MAX })}</span>}
      </div>
      {!shown && (
        <Button variant="primary" disabled={block !== null} title={block ?? undefined} onClick={onNewSession}>
          <PlusIcon />
          <span className={styles.newLabel}>{t("workbench.launcher.newSession")}</span>
        </Button>
      )}
      {shown && (
        <>
          <div className={styles.agentLine}>
            <span className={styles.agentLabel}>{t("workbench.launcher.agent")}</span>
            <div className={styles.agents} role="group" aria-label={t("workbench.launcher.agent")}>
              {agents.filter((a) => !isDest(a.kind)).map((a) => avatar(a, true))}
            </div>
            <span className={styles.agentLabel}>{t("workbench.launcher.session")}</span>
            <div className={styles.agents} role="group" aria-label={t("workbench.launcher.session")}>
              {agents.filter((a) => isDest(a.kind)).map((a) => avatar(a, true))}
            </div>
          </div>
          <div className={styles.actions}>
            {options !== null && <div className={styles.options}>{options}</div>}
            {hint !== null && <span className={styles.hint}>{hint}</span>}
            {picked === "devAgent" && (
              <div className={styles.quick}>
                <Button size="sm" disabled={!hasText || isPending} title={t("workbench.launcher.ticketHint")} onClick={() => onTicket(trimmed, done)}>
                  <PlusIcon />
                  {t("workbench.launcher.ticket")}
                </Button>
              </div>
            )}
            {picked === "devAgent" ? (
              // FR-53: Modèle, single commit and no browser alone, the lane being « Voie »; « Plusieurs sujets » starts an
              // orchestrator, whose command takes none of them: the chevron stays shut.
              <DevLaunchButton
                label={go.label}
                variant="primary"
                size="md"
                isDetailsOnly
                disabled={go.reason !== null || isPending}
                title={go.reason ?? undefined}
                defaults={voie === "orchestrate" ? undefined : launchDefaults}
                summary={t("workbench.devLaunch.toWindow", { voie: voieLabel(voie) })}
                onLaunch={go.onClick}
              />
            ) : (
              <Button variant="primary" disabled={go.reason !== null || isPending} title={go.reason ?? undefined} onClick={() => go.onClick()}>
                {go.label}
              </Button>
            )}
          </div>
          {picked === "devAgent" && error !== null && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}
        </>
      )}
    </div>
  );
}
