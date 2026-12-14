import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { CommandBox } from "../../../shared/ui/CommandBox.tsx";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog.tsx";
import { DropdownCheck, DropdownNote } from "../../../shared/ui/Dropdown.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { Field } from "../../../shared/ui/Field.tsx";
import { BackIcon, BlueprintIcon, ChatIcon, CloseIcon, DomainIcon, ImageIcon, PageIcon, PlusIcon, PromptIcon, RobotIcon, TerminalIcon, TreeIcon } from "../../../shared/ui/icons.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { Modal } from "../../../shared/ui/Modal.tsx";
import { SearchInput } from "../../../shared/ui/SearchInput.tsx";
import { Segmented } from "../../../shared/ui/Segmented.tsx";
import { Select } from "../../../shared/ui/Select.tsx";
import { Switch } from "../../../shared/ui/Switch.tsx";
import { Tag } from "../../../shared/ui/Tag.tsx";
import { TextArea } from "../../../shared/ui/TextArea.tsx";
import { TextInput } from "../../../shared/ui/TextInput.tsx";
import {
  EMPTY_FORM,
  agentChoicesOf,
  canStartUnder,
  parentOf,
  type AgentChoice,
  type AgentKind,
  SKILL_GROUPS,
  attachedExchange,
  withoutExchange,
  buildableBlueprints,
  canOpen,
  commandOf,
  folderOf,
  hasMockupOption,
  hasNoBrowser,
  isNewWorktree,
  isOrchestratorForm,
  isPilotCard,
  isRawForm,
  isRequestOptional,
  launchNameOf,
  launchTitleOf,
  NAME_MAX,
  offersNewWorktree,
  offersReview,
  isTargetValid,
  mockupChoiceOf,
  isOwnRefusal,
  launchErrorKey,
  projectOfFolder,
  shownCommandOf,
  type LaunchRequest,
  usesBlueprint,
  sendsAttachments,
  type NewSessionForm,
  type NewSessionPrefs,
  type PilotLane,
  type ProjectOverview,
  type SimpleCard,
  type SkillId,
  type SpecSheet,
  modelSentOf,
  recetteOf,
  type LaunchQa,
  type RecetteMode,
} from "./newSession.ts";
import { QUESTIONS, type ProjectPreset, type Questions } from "../../settings/ui/settingsForm.ts";
import { PresetTag } from "./PresetTag.tsx";
import { ActionFailure } from "../data/actionFailure.ts";
import type { Agent } from "../data/sessionView.ts";
import { actionErrorText } from "./sessionText.ts";
import { agentModelOf, effectiveModel, launchModelOf, modelOptions, optionOf, pickedOrPreset, presetModelOptions, recapPreset, type AgentModel, type LaunchModel, type LaunchModels } from "../../settings/ui/launchModels.ts";
import { isTaskKind } from "./agentsStrip.ts";
import { MULTI_MAX } from "../../workbench/ui/multiAction.ts";
import { AttachButton, AttachmentDrop } from "./Attachments.tsx";
import { useAttachments, type UploadAttachment } from "./useAttachments.ts";
import styles from "./NewSessionDialog.module.css";

const skillKey = (skill: SkillId, part: "label" | "when") => `sessions.new.skill.${skill}.${part}` as MessageKey;
// sessions-live FR-46: the selo skill beside each choice, as a session's type of work reads it (FR-29).
const skillName = (skill: SkillId) =>
  skill === "free" ? t("sessions.lane.free") : skill === "raw" ? "claude" : skill === "autonomous" ? t("sessions.lane.pilotAutonomous") : skill === "orchestrate" ? t("sessions.lane.orchestrator") : skill;
const LANES: PilotLane[] = ["agent", "fastlane", "blueprint"];
// `hint`: a card whose hint is another choice's.
type Card = { value: SimpleCard; skill: string; icon: ReactNode; hint?: MessageKey };
const cardKey = (card: SimpleCard, part: "" | "Hint") => `sessions.new.card.${card}${part}` as MessageKey;
// sessions-live FR-45: « Réfléchir », smaller, then « Développer ».
const CARD_GROUPS: { group: MessageKey; isSmall: boolean; cards: Card[] }[] = [
  {
    group: "sessions.new.reflect",
    isSmall: true,
    cards: [
      { value: "question", skill: t("sessions.lane.free"), icon: <ChatIcon /> },
      { value: "grill", skill: "grill", icon: <PromptIcon /> },
    ],
  },
  {
    group: "sessions.new.develop",
    isSmall: false,
    cards: [
      { value: "quick", skill: "pilot › fastlane", icon: <RobotIcon /> },
      { value: "deliberate", skill: "pilot › blueprint", icon: <BlueprintIcon /> },
      { value: "mockup", skill: "pilot › mockup", icon: <ImageIcon /> },
      { value: "orchestrate", skill: t("sessions.lane.orchestrator"), icon: <TreeIcon />, hint: "sessions.new.skill.orchestrate.when" },
      { value: "raw", skill: "claude", icon: <PromptIcon />, hint: "sessions.new.skill.raw.when" },
    ],
  },
];
// `app` FR-04: a page spec indigo with a window, a domain sheet (the `app` sheet with them) pink with a book.
const isPage = (s: SpecSheet) => s.kind === "page";
const sheetColor = (s: SpecSheet) => (isPage(s) ? "var(--spec-page)" : "var(--spec-domain)");
const sheetIcon = (s: SpecSheet) => (isPage(s) ? <PageIcon /> : <DomainIcon />);
// FR-211: « Branche cible »'s choices apart from a branch name.
const PROJECT_TARGET = "\u0000project";
const OTHER_TARGET = "\u0000other";

// FR-108: the agents « Agent » offers and their activation; absent, the field is left out.
export interface AgentPicker {
  list: readonly Agent[];
  // FR-60's reason, worded, while activating waits for the CLI mode.
  off: string | null;
  // « Activer l’agent » (`dev-agent` BR-06); rejects with the reason it failed.
  onActivate(agent: Agent): Promise<unknown>;
  // FR-135, FR-136: a research or a recette of the project, started at once without the recap; the page closes the window
  // and says so; rejects with the refusal's reason, worded, kept in the window.
  onResearch(project: ProjectOverview, text: string): Promise<unknown>;
  onRecette(project: ProjectOverview, body: LaunchQa): Promise<unknown>;
  // FR-135: the project's research model (`settings` BR-12), saved before the research starts when the person changed it;
  // absent, no « Modèle » in the research form.
  onModel?(agent: Agent, model: AgentModel): Promise<unknown>;
}


export interface LaunchState {
  isPending: boolean;
  // Why the last start failed: the problem's code and its message.
  error: { code: string | null; message: string } | null;
}

// sessions-live FR-44 to FR-50, FR-61: what to do, in which project, as the selo command a new session starts with, in
// « Simple » or « Avancé », then the launch recap. `folder` points at the project to open on (FR-43): a session's folder.
export function NewSessionDialog({
  projects,
  error,
  folder,
  preset,
  prefs,
  onPrefs,
  onCopy,
  launch,
  onRecapOpen,
  onLaunch,
  onClose,
  projectQuestions,
  onProjectShown,
  agents,
  models,
  onUpload,
}: {
  // null while the projects are read.
  projects: ProjectOverview[] | null;
  error: string | null;
  folder: string | null;
  // FR-96: the form « Orchestrer la suite » opens on, over the choices remembered, which it leaves as they are.
  preset?: Partial<NewSessionForm> | undefined;
  // FR-49, FR-61, FR-95: the mode, the « Simple » card, « Nouveau worktree » and « Mode auto » chosen last.
  prefs: NewSessionPrefs;
  // Only the choices changed: the page merges them into what the browser keeps.
  onPrefs(changed: Partial<NewSessionPrefs>): void;
  onCopy(command: string): Promise<boolean>;
  launch: LaunchState;
  // The recap opens: the last start's error no longer holds.
  onRecapOpen(): void;
  onLaunch(request: LaunchRequest): void;
  onClose(): void;
  // FR-45, FR-200: the effective SELO_QUESTIONS of the project it names (`settings` BR-08), its preset (BR-29) and its
  // « Nouveau worktree » (null while no file sets « Worktree »), undefined while not read.
  // FR-211: its target branch, null for its base.
  projectQuestions: { projectId: string; questions: Questions; preset: ProjectPreset; worktree: boolean | null; target: string | null } | undefined;
  // FR-45: the project « Dans » shows, so that the page reads its settings.
  onProjectShown(projectId: string | null): void;
  agents?: AgentPicker | undefined;
  // FR-61: the models the recap's « Modèle » presets and offers (`settings` BR-11, BR-12); undefined while unread: none sent.
  models?: LaunchModels | undefined;
  // FR-133: stores a file attached to the request.
  onUpload: UploadAttachment;
}) {
  const [projectId, setProjectId] = useState<string | null>(null);
  const [form, setForm] = useState<NewSessionForm>({ ...EMPTY_FORM, mode: prefs.mode, card: prefs.card, newWorktree: prefs.newWorktree, ...preset });
  const [isAutoMode, setAutoMode] = useState(prefs.isAutoMode);
  // FR-61: the recap's name, empty at each window, kept across « Retour ».
  const [name, setName] = useState("");
  // FR-61: the recap's « Modèle », preset at each window until the person picks one; kept across « Retour ».
  const [pickedModel, setPickedModel] = useState<LaunchModel | undefined>(undefined);
  // FR-61: the recap stands in for the form, which keeps its state behind it for « Retour ».
  const [isRecap, setRecap] = useState(false);
  const [copied, setCopied] = useState<boolean | null>(null);
  const [isPickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState("");
  // FR-62: one start launches one session. `launch.isPending` turns true only after a render, so a double click on
  // « Lancer » (or Enter plus a click) would start twice: this flag is set at once, cleared when the start settles.
  const isStarting = useRef(false);
  useEffect(() => {
    if (!launch.isPending) isStarting.current = false;
  }, [launch.isPending, launch.error]);

  const list = projects ?? [];
  const project = list.find((p) => p.id === projectId) ?? (folder !== null ? projectOfFolder(folder, list) : null) ?? list[0] ?? null;
  // sessions-live FR-44: a folder no project holds (`project` BR-04) opens on the first project, said in a notice until
  // the person picks a project.
  const isFolderOff = projects !== null && folder !== null && projectId === null && projectOfFolder(folder, list) === null;
  const blueprints = project ? buildableBlueprints(project) : [];
  const mockups = project?.mockups ?? [];
  // FR-133: the request's files, kept across the modes and the recap, hidden and not sent while a blueprint replaces it.
  const attachments = useAttachments(onUpload);
  const takesFiles = sendsAttachments(form);
  const sent: NewSessionForm = { ...form, attachments: takesFiles ? attachments.paths : [] };
  const command = commandOf(sent);
  // FR-90, FR-96: the free session's exchange after the request, then an orchestrator's Selo Ops instructions
  // (`session` BR-39), said in the foot and the recap.
  const isOrchestrator = isOrchestratorForm(form);
  const isRaw = isRawForm(form);
  const exchange = attachedExchange(form);
  const shownCommand = shownCommandOf(sent);
  // FR-61: « Modèle des orchestrateurs » for an orchestrator, « Modèle des sessions » otherwise.
  const presetModel = recapPreset(models, isOrchestrator);
  const model = pickedOrPreset(pickedModel, presetModel);
  const target = project ? folderOf(project, form) : null;
  // FR-108: the project's agents, the session started under the one chosen.
  const agentChoices = project && agents ? agentChoicesOf(project, agents.list) : [];
  const parent = parentOf(form, agentChoices);
  // The greyed agent whose activation is asked, then the one activated, chosen once its session is known.
  const [asking, setAsking] = useState<AgentChoice | null>(null);
  const [activation, setActivation] = useState<{ isPending: boolean; error: string | null }>({ isPending: false, error: null });
  const [awaited, setAwaited] = useState<AgentKind | null>(null);
  if (awaited !== null && agentChoices.some((c) => c.agent.kind === awaited && c.isReady)) {
    setAwaited(null);
    setForm((f) => ({ ...f, agent: awaited }));
  }
  const isReady = project !== null && canOpen(sent) && canStartUnder(form, agentChoices) && !(takesFiles && attachments.isStoring);

  // FR-45: « Questions » preset with the project's when the window opens and when « Dans » changes, then as chosen.
  const shownId = project?.id ?? null;
  const [presetFor, setPresetFor] = useState<string | null>(null);
  useEffect(() => onProjectShown(shownId), [shownId, onProjectShown]);
  // FR-200: « Nouveau worktree » too, from the project's « Worktree » while a file sets it, else FR-49's last choice.
  const shown = projectQuestions?.projectId === shownId ? projectQuestions : undefined;
  if (shownId !== null && shown !== undefined && presetFor !== shownId) {
    setPresetFor(shownId);
    // The Dashboard Projet's launcher's « Questions » (`workbench` FR-37) holds for the project the window opens on.
    if (presetFor !== null || preset?.questions === undefined) setForm((f) => ({ ...f, questions: shown.questions }));
    if (presetFor !== null || preset?.newWorktree === undefined) setForm((f) => ({ ...f, newWorktree: shown.worktree ?? prefs.newWorktree }));
    // FR-211: another project's branches: back to its own target.
    if (presetFor !== null) setForm((f) => ({ ...f, target: null, isTargetOther: false }));
  }

  // FR-135, FR-136: « Recherche » or « Recette » chosen reduces the form to its text, started at once, without the recap.
  const sleeper = form.agent !== null && isTaskKind(form.agent) ? (agentChoices.find((c) => c.agent.kind === form.agent) ?? null) : null;
  const [recetteMode, setRecetteMode] = useState<RecetteMode>("targeted");
  const [recetteModel, setRecetteModel] = useState<LaunchModel | undefined>(undefined);
  // FR-135: the research model picked, undefined while untouched.
  const [researchModel, setResearchModel] = useState<AgentModel | undefined>(undefined);
  const [agentStart, setAgentStart] = useState<{ isPending: boolean; error: string | null }>({ isPending: false, error: null });
  // `workbench` FR-41: « Modèle du qa-tester », sent only when the person changed it.
  const qaPreset = models && sleeper ? effectiveModel(sleeper.agent.model, models.sessionModel) : undefined;
  const agentText = form.request.trim();
  const isQa = sleeper?.agent.kind === "qaTester";
  // `workbench` FR-39: « Libre » leaves the text aside; « Ciblée » and a research need one.
  const needsText = agentText === "" && !(isQa && recetteMode === "free");
  const agentBlock = agents?.off ?? (needsText ? t(isQa ? "sessions.new.qaNeedText" : "sessions.new.researchNeedText") : null);
  const canStartAgent = sleeper !== null && agentBlock === null && form.request.length <= MULTI_MAX && !agentStart.isPending;
  const startAgent = () => {
    if (!project || !agents || !canStartAgent) return;
    const saveModel = researchModel !== undefined && researchModel !== sleeper.agent.model && agents.onModel ? agents.onModel(sleeper.agent, researchModel) : Promise.resolve();
    const call = isQa ? agents.onRecette(project, recetteOf(recetteMode, agentText, modelSentOf(recetteModel, qaPreset))) : saveModel.then(() => agents.onResearch(project, agentText));
    setAgentStart({ isPending: true, error: null });
    call.then(
      () => setAgentStart({ isPending: false, error: null }),
      (error: Error) => setAgentStart({ isPending: false, error: error.message }),
    );
  };

  const update = (patch: Partial<NewSessionForm>) => {
    const next = { ...form, ...patch };
    // FR-45: a « Questions » chosen before the project's arrives is kept.
    if (patch.questions !== undefined) setPresetFor(shownId);
    setForm(next);
    setCopied(null);
    // FR-49: only the choice the person changed is remembered, so that a preset's (FR-96, FR-102) never is.
    // FR-143: « Claude Code brut » never replaces the card remembered.
    const isCardChanged = next.card !== form.card && next.card !== "raw";
    // FR-200: a « Nouveau worktree » the project's « Worktree » set holds for this launch only.
    const isWorktreeChanged = next.newWorktree !== form.newWorktree && (shown?.worktree ?? null) === null;
    if (next.mode !== form.mode || isCardChanged || isWorktreeChanged)
      onPrefs({
        ...(next.mode !== form.mode ? { mode: next.mode } : {}),
        ...(isCardChanged ? { card: next.card } : {}),
        ...(isWorktreeChanged ? { newWorktree: next.newWorktree } : {}),
      });
  };
  const openRecap = () => {
    if (!isReady || sleeper !== null) return;
    onRecapOpen();
    setRecap(true);
  };
  const changeAutoMode = (on: boolean) => {
    setAutoMode(on);
    onPrefs({ isAutoMode: on });
  };
  const start = () => {
    const launchName = launchNameOf(name);
    if (project && target && isReady && !launch.isPending && !isStarting.current) {
      isStarting.current = true;
      onLaunch({
        project,
        folder: target,
        command,
        title: launchTitleOf(project, form),
        isAutoMode,
        isOrchestrator,
        ...(isRaw ? { isRaw } : {}),
        ...(exchange ? { freeSessionId: exchange.sessionId } : {}),
        ...(parent ? { parentSessionId: parent.sessionId } : {}),
        ...(launchName === undefined ? {} : { name: launchName }),
        ...(model === undefined ? {} : { model }),
        ...(sent.attachments.length > 0 ? { attachments: attachments.ids } : {}),
      });
    }
  };

  const requestArea = (label: string, placeholder: string, isBig = false) => (
    <AttachmentDrop attachments={attachments}>
      <Field label={label} error={null}>
        {(control) => (
          <TextArea {...control} value={form.request} autoFocus rows={isBig ? 4 : 3} placeholder={placeholder} onChange={(event) => update({ request: event.target.value })} />
        )}
      </Field>
      <div className={styles.attach}>
        <AttachButton attachments={attachments} />
      </div>
    </AttachmentDrop>
  );

  const option = (label: string, flag: string, hint: string, checked: boolean, onChange: (on: boolean) => void, disabled = false) => (
    <div key={flag} className={styles.option}>
      <Switch label={label} checked={checked} disabled={disabled} onChange={onChange} />
      <code className={styles.flag}>{flag}</code>
      <span className={styles.hint}>{hint}</span>
    </div>
  );

  const mockupChoice = (file: string | null) => mockupChoiceOf(mockups, file);

  // FR-95: « Nouveau worktree », in « Simple » under the three pilot cards and in the options of « Avancé ».
  const worktreeOption = () =>
    offersNewWorktree(form) && option(t("sessions.new.worktree"), "--worktree", t("sessions.new.worktreeHint"), form.newWorktree, (on) => update({ newWorktree: on }));

  // FR-207: « À relire » and « Relire le code », off at each opening.
  const reviewOptions = () =>
    offersReview(form) && [
      option(t("sessions.new.review"), "--review", t("sessions.new.reviewHint"), form.review, (on) => update({ review: on })),
      option(t("sessions.new.codeReview"), "--code-review", t("sessions.new.codeReviewHint"), form.codeReview, (on) => update({ codeReview: on })),
      targetOption(),
    ];

  // FR-211: « Branche cible », the project's target first, its base, then « Autre… », a name typed; the project's own
  // sends no option.
  const baseBranch = project?.baseBranch ?? project?.branch ?? null;
  const projectTarget = shown?.target ?? baseBranch;
  const targetValue = form.isTargetOther ? OTHER_TARGET : (form.target ?? PROJECT_TARGET);
  const targetOption = () => (
    <div key="--target" className={styles.option}>
      <span className={styles.optionName}>{t("sessions.new.target")}</span>
      <code className={styles.flag}>{form.target === null ? "--target" : `--target ${form.target}`}</code>
      <span className={styles.hint}>{t("sessions.new.targetHint")}</span>
      <span className={styles.wide}>
        <Select
          aria-label={t("sessions.new.target")}
          value={targetValue}
          onChange={(event) => {
            const value = event.target.value;
            update(value === OTHER_TARGET ? { isTargetOther: true, target: "" } : { isTargetOther: false, target: value === PROJECT_TARGET ? null : value });
          }}
        >
          <option value={PROJECT_TARGET}>{projectTarget === null ? t("sessions.new.target") : t("sessions.new.targetProject", { branch: projectTarget })}</option>
          {baseBranch !== null && baseBranch !== projectTarget && <option value={baseBranch}>{t("sessions.new.targetBase", { branch: baseBranch })}</option>}
          <option value={OTHER_TARGET}>{t("sessions.new.targetOther")}</option>
        </Select>
        {form.isTargetOther && (
          <Field label={t("sessions.new.targetName")} error={form.target === "" || isTargetValid(form) ? null : t("sessions.new.targetInvalid")}>
            {(control) => <TextInput {...control} value={form.target ?? ""} onChange={(event) => update({ target: event.target.value.trim() })} />}
          </Field>
        )}
      </span>
    </div>
  );

  // ---- « Simple » (FR-45) ----

  const resumeCard = () => {
    const r = form.resume;
    if (r === null) return null;
    const bp = r.kind === "blueprint" ? blueprints.find((b) => b.file === r.file) : undefined;
    const title = bp?.title ?? mockups.find((m) => m.file === r.file)?.title ?? r.file;
    return (
      <div className={styles.chosen} data-kind={r.kind}>
        <span className={styles.chosenIcon}>{r.kind === "blueprint" ? <BlueprintIcon /> : <ImageIcon />}</span>
        <span className={styles.chosenTitle}>{t(r.kind === "blueprint" ? "sessions.new.resumeBlueprint" : "sessions.new.resumeMockup", { title })}</span>
        <span className={styles.file}>{r.file}</span>
        <Button size="sm" onClick={() => update({ resume: null })}>
          <CloseIcon />
          {t("sessions.new.writeRequest")}
        </Button>
      </div>
    );
  };

  // FR-96: the free session's exchange the session starts from, above the request field.
  const exchangeCard = () =>
    exchange && (
      <div className={styles.chosen} data-kind="exchange">
        <span className={styles.chosenIcon}>
          <ChatIcon />
        </span>
        <span className={styles.chosenTitle}>{t("sessions.new.exchange", { label: exchange.label })}</span>
        <Button size="sm" onClick={() => update(withoutExchange(form))}>
          <CloseIcon />
          {t("sessions.new.exchangeRemove")}
        </Button>
      </div>
    );

  // FR-102: the orchestrator the session starts under, above the form in both modes, unless an agent is chosen (FR-108).
  const parentCard = () =>
    form.agent === null &&
    form.parent && (
      <div className={styles.chosen} data-kind="parent">
        <span className={styles.chosenIcon}>
          <TreeIcon />
        </span>
        <span className={styles.chosenTitle}>{t("sessions.new.parent", { label: form.parent.label })}</span>
      </div>
    );

  // FR-108: a ready agent is chosen at once; a greyed one asks to be activated first.
  const pickAgent = (choice: AgentChoice | null) => {
    if (choice === null || choice.isReady) return update({ agent: choice?.agent.kind ?? null });
    setActivation({ isPending: false, error: null });
    setAsking(choice);
  };
  const activate = () => {
    if (asking === null || !agents) return;
    const choice = asking;
    setActivation({ isPending: true, error: null });
    agents.onActivate(choice.agent).then(
      () => {
        setActivation({ isPending: false, error: null });
        setAsking(null);
        setAwaited(choice.agent.kind);
      },
      // Worded as the agent's own switch words it (FR-103).
      (error: Error) => setActivation({ isPending: false, error: error instanceof ActionFailure ? actionErrorText(error.code, error.message) : error.message || t("sessions.new.agentActivateFailed") }),
    );
  };
  const agentField = agents && (
    <div className={styles.field}>
      <span className={styles.label}>
        {t("sessions.new.agent")}
      </span>
      <div className={styles.chips} role="group" aria-label={t("sessions.new.agent")}>
        <button type="button" className={styles.chip} data-skill="free" aria-pressed={form.agent === null} onClick={() => pickAgent(null)}>
          {t("sessions.new.agentNone")}
        </button>
        {agentChoices.map((c) => {
          const kind = c.agent.kind;
          const isAwaited = awaited === kind;
          // FR-108: « Recherche » and « Recette » never greyed, yet off with FR-60’s reasons.
          const off = isTaskKind(kind) ? agents.off : c.isReady ? null : agents.off;
          return (
            <button
              key={kind}
              type="button"
              className={styles.chip}
              data-skill="orchestrate"
              data-off={!c.isReady || undefined}
              aria-pressed={form.agent === kind}
              disabled={off !== null || isAwaited}
              title={off ?? (c.isReady ? undefined : t(isAwaited ? "sessions.new.agentStarting" : "sessions.new.agentOffHint"))}
              onClick={() => pickAgent(c)}
            >
              <RobotIcon />
              {c.label}
              {!c.isReady && <span className={styles.skill}>{t(isAwaited ? "sessions.new.agentStarting" : "sessions.new.agentOff")}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );

  const resumables = [
    ...blueprints.map((b) => ({ kind: "blueprint" as const, file: b.file, title: b.title, state: b.state, isWorktreeOnly: b.worktreeBranch !== null })),
    ...mockups.map((m) => ({ kind: "mockup" as const, file: m.file, title: m.title, state: null, isWorktreeOnly: m.worktreeBranch !== null })),
  ];
  const isPilot = isPilotCard(form.card);

  const simple = (
    <>
      {CARD_GROUPS.map(({ group, isSmall, cards }) => (
        <div key={group} className={styles.field}>
          <span className={styles.label}>{t(group)}</span>
          <div className={styles.presence} role="group" aria-label={t(group)}>
            {cards.map((c) => (
              <button
                key={c.value}
                type="button"
                aria-pressed={form.card === c.value}
                className={styles.presenceCard}
                data-small={isSmall || undefined}
                data-card={c.value}
                onClick={() => update({ card: c.value })}
              >
                <span className={styles.presenceIcon}>{c.icon}</span>
                <span className={styles.presenceName}>{t(cardKey(c.value, ""))}</span>
                <span className={styles.presenceHint}>{t(c.hint ?? cardKey(c.value, "Hint"))}</span>
                <span className={styles.presenceSkill}>{c.skill}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
      {isPilot && form.resume?.kind === "blueprint" ? (
        <div className={styles.field}>
          <span className={styles.label}>{t("sessions.new.what")}</span>
          {resumeCard()}
        </div>
      ) : (
        <>
          {isPilot && form.resume?.kind === "mockup" && resumeCard()}
          {exchangeCard()}
          {requestArea(t("sessions.new.what"), t("sessions.new.whatPlaceholder"), true)}
        </>
      )}
      {isPilot && (
        <div className={styles.option}>
          <span className={styles.optionName}>{t("sessions.new.questions")}</span>
          <code className={styles.flag}>--questions {form.questions}</code>
          <span className={styles.hint}>{t(`sessions.new.questionsHint.${form.questions}`)}</span>
          <span className={styles.wide}>
            <Segmented
              label={t("sessions.new.questions")}
              value={form.questions}
              onChange={(questions) => update({ questions })}
              options={QUESTIONS.map((q) => ({ value: q, label: t(`sessions.new.questions.${q}`) }))}
            />
          </span>
        </div>
      )}
      {/* FR-134: a blueprint resumed has no request to grill. */}
      {isPilot && form.resume?.kind !== "blueprint" && option(t("sessions.new.grill"), "grill › pilot", t("sessions.new.grillHint"), form.grill, (on) => update({ grill: on }))}
      {reviewOptions()}
      {worktreeOption()}
      {isPilot && form.resume === null && resumables.length > 0 && (
        <>
          <div className={styles.divider}>{t("sessions.new.or")}</div>
          <div className={styles.field}>
            <span className={styles.label}>
              {t("sessions.new.resume")} <span className={styles.labelNote}>· {t("sessions.new.resumeCount", { count: resumables.length })}</span>
            </span>
            <div className={styles.rows}>
              {resumables.map((r) => (
                <div key={r.file} className={styles.row}>
                  <span className={styles.rowTitle}>{r.title}</span>
                  <span className={styles.file}>{r.file}</span>
                  {r.state === null ? (
                    <span className={styles.state} data-state="mockup">
                      {t("sessions.new.mockupTag")}
                    </span>
                  ) : (
                    <span className={styles.state} data-state={r.state}>
                      {t(`sessions.new.blueprintState.${r.state}` as MessageKey)}
                    </span>
                  )}
                  <Button size="sm" onClick={() => update({ resume: { kind: r.kind, file: r.file, isWorktreeOnly: r.isWorktreeOnly }, ...(r.kind === "mockup" && form.request.trim() === "" ? { request: r.title } : {}) })}>
                    {t("sessions.new.choose")}
                  </Button>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
      <p className={styles.more}>
        {t("sessions.new.toAdvanced")}{" "}
        <button type="button" className={styles.link} onClick={() => update({ mode: "advanced" })}>
          {t("sessions.new.toAdvancedLink")}
        </button>
        .
      </p>
    </>
  );

  // ---- « Avancé » (FR-46) ----

  const blueprintPicker = (
    <div className={styles.rows} role="group" aria-label={t("sessions.new.blueprint")}>
      {blueprints.length === 0 && <p className={styles.hint}>{t("sessions.new.blueprintNone")}</p>}
      {blueprints.map((b) => (
        <button key={b.file} type="button" className={styles.pick} aria-pressed={form.blueprintFile === b.file} onClick={() => update({ blueprintFile: b.file })}>
          <span className={styles.rowTitle}>{b.title}</span>
          <span className={styles.state} data-state={b.state}>
            {t(`sessions.new.blueprintState.${b.state}` as MessageKey)}
          </span>
          <span className={styles.file}>{b.file}</span>
        </button>
      ))}
    </div>
  );

  const sheets = project?.sheets ?? [];
  const needle = query.trim().toLowerCase();
  const found = sheets.filter((s) => needle === "" || `${s.title} ${s.file} ${s.route ?? ""}`.toLowerCase().includes(needle));
  const toggleTouch = (file: string) =>
    update({ touches: form.touches.includes(file) ? form.touches.filter((f) => f !== file) : [...form.touches, file] });
  const sheetGroup = (label: string, group: SpecSheet[]) =>
    group.length > 0 && (
      <>
        <DropdownNote>{label}</DropdownNote>
        {group.map((s) => (
          <DropdownCheck key={s.file} label={s.route ? `${s.title} · ${s.route}` : s.title} isChecked={form.touches.includes(s.file)} onChange={() => toggleTouch(s.file)} />
        ))}
      </>
    );

  const touches = (
    <div className={styles.field}>
      <span className={styles.label}>
        {t("sessions.new.touches")} <span className={styles.labelNote}>· {t("sessions.new.optional")}</span>
      </span>
      <div className={styles.touches}>
        {form.touches.map((file) => {
          const s = sheets.find((x) => x.file === file);
          return (
            <button key={file} type="button" className={styles.touch} aria-label={t("sessions.new.touchRemove", { title: s?.title ?? file })} onClick={() => toggleTouch(file)}>
              {s ? (
                <Tag icon={sheetIcon(s)} color={sheetColor(s)}>
                  {s.title}
                </Tag>
              ) : (
                <Tag>{file}</Tag>
              )}
              <CloseIcon />
            </button>
          );
        })}
        <Button size="sm" aria-expanded={isPickerOpen} onClick={() => setPickerOpen(!isPickerOpen)}>
          <PlusIcon />
          {t("sessions.new.touchAdd")}
        </Button>
      </div>
      {/* In the flow, not floating: the window's foot would cover a floating list. */}
      {isPickerOpen && (
        <div className={styles.touchPanel} role="group" aria-label={t("sessions.new.touchAdd")}>
          <SearchInput aria-label={t("sessions.new.touchSearch")} placeholder={t("sessions.new.touchSearch")} value={query} autoFocus onChange={(event) => setQuery(event.target.value)} />
          {found.length === 0 && <DropdownNote>{t("sessions.new.touchNone")}</DropdownNote>}
          {sheetGroup(t("sessions.new.touchPages"), found.filter(isPage))}
          {sheetGroup(t("sessions.new.touchDomain"), found.filter((s) => !isPage(s)))}
        </div>
      )}
    </div>
  );

  const options = [
    form.skill === "autonomous" && !form.fromBlueprint && (
      <div key="lane" className={styles.option}>
        <span className={styles.optionName}>{t("sessions.new.lane")}</span>
        <code className={styles.flag}>--fastlane · --blueprint</code>
        <span className={styles.hint}>{t("sessions.new.laneHint")}</span>
        <span className={styles.wide}>
          <Segmented
            label={t("sessions.new.lane")}
            options={LANES.map((lane) => ({ value: lane, label: t(`sessions.new.lane.${lane}` as MessageKey) }))}
            value={form.lane}
            onChange={(lane) => update({ lane })}
          />
        </span>
      </div>
    ),
    form.skill === "autonomous" &&
      !form.fromBlueprint &&
      option(t("sessions.new.untilBlueprint"), "--until-blueprint", t("sessions.new.untilBlueprintHint"), form.untilBlueprint && form.lane !== "fastlane", (on) => update({ untilBlueprint: on }), form.lane === "fastlane"),
    hasMockupOption(form.skill) && (
      <div key="mockup" className={styles.option}>
        <Switch
          label={t("sessions.new.mockup")}
          checked={form.mockupFile !== null}
          disabled={mockups.length === 0}
          onChange={(on) => update(mockupChoice(on ? (mockups[0]?.file ?? null) : null))}
        />
        <code className={styles.flag}>--mockup</code>
        <span className={styles.hint}>{t(mockups.length === 0 ? "sessions.new.mockupNone" : "sessions.new.mockupHint")}</span>
        {form.mockupFile !== null && (
          <span className={styles.wide}>
            <Select aria-label={t("sessions.new.mockupPick")} value={form.mockupFile} onChange={(event) => update(mockupChoice(event.target.value))}>
              {mockups.map((m) => (
                <option key={m.file} value={m.file}>
                  {m.title}
                </option>
              ))}
            </Select>
          </span>
        )}
      </div>
    ),
    form.skill === "fastlane" && option(t("sessions.new.iterate"), "--iterate", t("sessions.new.iterateHint"), form.iterate, (on) => update({ iterate: on })),
    form.skill === "build" && (
      <div key="stage" className={styles.option}>
        <Switch label={t("sessions.new.stage")} checked={form.stage !== null} onChange={(on) => update({ stage: on ? 1 : null })} />
        <code className={styles.flag}>--stage N</code>
        <span className={styles.hint}>{t("sessions.new.stageHint")}</span>
        <span className={styles.stage}>
          <TextInput
            type="number"
            min={1}
            aria-label={t("sessions.new.stageNumber")}
            value={form.stage ?? 1}
            disabled={form.stage === null}
            onChange={(event) => update({ stage: Math.max(1, Math.floor(Number(event.target.value)) || 1) })}
          />
        </span>
      </div>
    ),
    hasNoBrowser(form.skill) && option(t("sessions.new.noBrowser"), "--no-browser", t("sessions.new.noBrowserHint"), form.noBrowser, (on) => update({ noBrowser: on })),
    ...(reviewOptions() || []),
    worktreeOption(),
  ].filter(Boolean);

  const advanced = (
    <>
      <div className={styles.field}>
        <span className={styles.label}>{t("sessions.new.doing")}</span>
        <div className={styles.groups}>
          {SKILL_GROUPS.map(({ group, skills }) => (
            <div key={group} className={styles.group} role="group" aria-label={t(`sessions.new.group.${group}` as MessageKey)}>
              <span className={styles.groupName}>{t(`sessions.new.group.${group}` as MessageKey)}</span>
              <div className={styles.chips}>
                {skills.map((skill) => (
                  <button
                    key={skill}
                    type="button"
                    className={styles.chip}
                    data-skill={skill}
                    aria-pressed={form.skill === skill}
                    disabled={skill === "build" && blueprints.length === 0}
                    // A blueprint of another choice is picked again.
                    onClick={() => update({ skill, blueprintFile: null })}
                  >
                    {t(skillKey(skill, "label"))}
                    <span className={styles.skill}>{skillName(skill)}</span>
                    {skill === "build" && <span className={styles.count}>{blueprints.length}</span>}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
        <p className={styles.when}>
          <span>
            <b>{t(skillKey(form.skill, "label"))}</b> · {t(skillKey(form.skill, "when"))}
          </span>
          <a href="/help" target="_blank" rel="noreferrer">
            {t("sessions.new.guide")}
          </a>
        </p>
      </div>
      {form.skill === "autonomous" && (
        <div className={styles.field}>
          <span className={styles.label}>{t("sessions.new.startFrom")}</span>
          <Segmented
            label={t("sessions.new.startFrom")}
            options={[
              { value: "request", label: t("sessions.new.fromRequest") },
              { value: "blueprint", label: t("sessions.new.fromBlueprint") },
            ]}
            value={form.fromBlueprint ? "blueprint" : "request"}
            onChange={(from) => update({ fromBlueprint: from === "blueprint" })}
          />
        </div>
      )}
      {usesBlueprint(form) ? (
        <div className={styles.field}>
          <span className={styles.label}>{t("sessions.new.blueprint")}</span>
          {blueprintPicker}
        </div>
      ) : (
        <>
          {exchangeCard()}
          {requestArea(
            t(isRequestOptional(form.skill) ? "sessions.new.scope" : "sessions.new.request"),
            t(form.skill === "review" ? "sessions.new.reviewPlaceholder" : form.skill === "try" ? "sessions.new.tryPlaceholder" : "sessions.new.requestPlaceholder"),
          )}
          {touches}
        </>
      )}
      {options.length > 0 && (
        <div className={styles.field}>
          <span className={styles.label}>{t("sessions.new.options")}</span>
          <div className={styles.options}>{options}</div>
        </div>
      )}
    </>
  );

  // ---- « Recherche » or « Recette » chosen (FR-135, FR-136) ----

  const sleeperForm = sleeper && (
    <>
      <Field label={t(isQa ? "sessions.new.qaText" : "sessions.new.researchText")} error={null}>
        {(control) => (
          <TextArea {...control} value={form.request} autoFocus rows={4} maxLength={MULTI_MAX} disabled={agentStart.isPending} onChange={(event) => update({ request: event.target.value })} />
        )}
      </Field>
      <span className={styles.nameCount}>{t("sessions.reply.count", { count: form.request.length, max: MULTI_MAX })}</span>
      {isQa ? (
        <div className={styles.options}>
          <div className={styles.option}>
            <span className={styles.optionName}>{t("sessions.new.recette")}</span>
            <span className={styles.wide}>
              <Segmented
                label={t("sessions.new.recette")}
                value={recetteMode}
                onChange={setRecetteMode}
                options={[
                  { value: "targeted" as const, label: t("workbench.qa.mode.targeted") },
                  { value: "free" as const, label: t("workbench.qa.free") },
                ]}
              />
            </span>
          </div>
          {models && qaPreset !== undefined && (
            <div className={styles.model}>
              <Field label={t("sessions.recap.model")} error={null}>
                {(control) => (
                  <Select {...control} value={optionOf(recetteModel === undefined ? qaPreset : recetteModel)} disabled={agentStart.isPending} onChange={(event) => setRecetteModel(launchModelOf(event.target.value))}>
                    {presetModelOptions(models.claudeCodeModel, qaPreset, "settings.model.agent").map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>
          )}
        </div>
      ) : (
        <>
          {models && agents?.onModel && (
            <div className={styles.model}>
              <Field label={t("sessions.recap.model")} error={null}>
                {(control) => (
                  <Select
                    {...control}
                    value={optionOf(researchModel ?? sleeper.agent.model)}
                    title={t("sessions.new.researchModel")}
                    disabled={agentStart.isPending}
                    onChange={(event) => setResearchModel(agentModelOf(event.target.value))}
                  >
                    {modelOptions(models.claudeCodeModel, models.sessionModel).map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>
          )}
          <p className={styles.hint}>{t("sessions.new.researchHint", { project: project?.name ?? "" })}</p>
        </>
      )}
    </>
  );

  const needHint = !canStartUnder(form, agentChoices)
    ? "sessions.new.needAgent"
    : form.mode === "simple"
      ? "sessions.new.needRequestOrBlueprint"
      : usesBlueprint(form)
        ? "sessions.new.needBlueprint"
        : "sessions.new.needRequest";

  // FR-47: the shortcut opens the recap; only « Lancer » starts the session.
  const onShortcut = (event: KeyboardEvent) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !isRecap) {
      event.preventDefault();
      openRecap();
    }
  };
  // FR-47: the foot sits in the window's own footer, kept at the bottom of the visible screen (above a phone's keyboard).
  const foot = !project ? undefined : sleeper ? (
    <div className={styles.foot}>
      {agentStart.error !== null && <ErrorMessage>{agentStart.error}</ErrorMessage>}
      <div className={styles.footRow}>
        <code className={styles.flag}>{t(isQa ? "sessions.new.qaFoot" : "sessions.new.researchFoot", { label: sleeper.label })}</code>
        <Button variant="primary" disabled={!canStartAgent} title={agentBlock ?? undefined} onClick={startAgent}>
          {t(agentStart.isPending ? "sessions.recap.starting" : isQa ? "sessions.new.qaGo" : "sessions.new.researchGo")}
        </Button>
      </div>
    </div>
  ) : isRecap ? (
    <RecapFoot launch={launch} onBack={() => setRecap(false)} onStart={start} />
  ) : (
    <div className={styles.foot} onKeyDown={onShortcut}>
      <CommandBox
        command={shownCommand || " "}
        copyLabel={t(copied === null ? "sessions.new.copy" : copied ? "sessions.new.copied" : "sessions.new.copyBlocked")}
        onCopy={() => void onCopy(command).then(setCopied)}
      />
      <div className={styles.footRow}>
        <span className={styles.footHint}>
          {isReady ? t("sessions.new.goHint", { project: project.name }) : t(needHint)}
          <kbd className={styles.kbd}>{t("sessions.new.shortcut")}</kbd>
        </span>
        <Button variant="primary" disabled={!isReady} onClick={openRecap}>
          <TerminalIcon />
          {t("sessions.new.go")}
        </Button>
      </div>
    </div>
  );

  return (
    <>
      <Modal
        title={t("sessions.new.title")}
        closeLabel={t("sessions.new.close")}
        footer={foot}
        onClose={onClose}
        // FR-200: the shown project's preset.
        aside={shown !== undefined && <PresetTag preset={shown.preset} />}
      >
        {error !== null && !projects ? (
          <ErrorMessage>{t("sessions.new.error", { message: error })}</ErrorMessage>
        ) : !projects ? (
          <LoadingState>{t("sessions.new.loading")}</LoadingState>
        ) : !project ? (
          <p className={styles.hint}>{t("sessions.new.noProject")}</p>
        ) : (
          <div
            className={styles.window}
            onKeyDown={onShortcut}
          >
            {/* FR-61: the recap shows what starts; the project and the mode change only from the form, behind « Retour ». */}
            {!isRecap && (
              <>
                <div className={styles.top}>
                  <span className={styles.in}>{t("sessions.new.in")}</span>
                  <span className={styles.project}>
                    <Select
                      aria-label={t("sessions.new.project")}
                      value={project.id}
                      onChange={(event) => {
                        setProjectId(event.target.value);
                        setAwaited(null);
                        // Files and agents of the other project are picked again.
                        update({ resume: null, blueprintFile: null, ...mockupChoice(null), touches: [], ...withoutExchange(form), parent: null, agent: null });
                      }}
                    >
                      {list.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </Select>
                  </span>
                  <span className={styles.path}>{target}</span>
                  {/* FR-135, FR-136: no mode for a research or a recette. */}
                  {sleeper === null && (
                  <span className={styles.mode}>
                    <Segmented
                      label={t("sessions.new.mode")}
                      options={[
                        { value: "simple", label: t("sessions.new.mode.simple") },
                        { value: "advanced", label: t("sessions.new.mode.advanced") },
                      ]}
                      value={form.mode}
                      onChange={(mode) => update({ mode })}
                    />
                  </span>
                  )}
                </div>
                {isFolderOff && (
                  <p className={styles.notice} role="note">
                    {t("sessions.new.folderOff", { folder })}
                  </p>
                )}
              </>
            )}
            {isRecap ? (
              <Recap
                models={models && presetModel !== undefined && model !== undefined ? { options: presetModelOptions(models.claudeCodeModel, presetModel), value: optionOf(model) } : null}
                onModel={(value) => setPickedModel(launchModelOf(value))}
                projectName={project.name} parentLabel={parent?.label ?? null} folder={target ?? project.root} isNewWorktree={isNewWorktree(form)} command={shownCommand} isAutoMode={isAutoMode} isRaw={isRaw} name={name} launch={launch} onAutoMode={changeAutoMode} onName={setName} onStart={start} />
            ) : (
              <div className={styles.body}>
                {agentField}
                {parentCard()}
                {sleeperForm || (form.mode === "simple" ? simple : advanced)}
              </div>
            )}
          </div>
        )}
      </Modal>
      {/* Beside the window, not in it: React would bubble its dialog's close to the window's, closing both. */}
      <ConfirmDialog
        isOpen={asking !== null}
        title={t("sessions.new.agentActivateTitle")}
        message={t("sessions.new.agentActivateMessage", { label: asking?.label ?? "" })}
        confirmLabel={t("sessions.new.agentActivate")}
        confirmVariant="primary"
        cancelLabel={t("sessions.new.agentActivateCancel")}
        isPending={activation.isPending}
        error={activation.error}
        onConfirm={activate}
        onCancel={() => setAsking(null)}
      />
    </>
  );
}

// sessions-live FR-61, FR-62: the recap's error and its two actions, at the window's foot.
function RecapFoot({ launch, onBack, onStart }: { launch: LaunchState; onBack(): void; onStart(): void }) {
  const errorKey = launch.error === null ? null : launchErrorKey(launch.error.code);
  return (
    <div className={styles.foot}>
      {launch.error !== null && errorKey !== null && (
        <ErrorMessage>
          {t(errorKey)}
          {launch.error.message !== "" && !isOwnRefusal(launch.error.code) && <span className={styles.errorDetail}>{launch.error.message}</span>}
        </ErrorMessage>
      )}
      <div className={styles.footRow}>
        <Button variant="quiet" disabled={launch.isPending} onClick={onBack}>
          <BackIcon />
          {t("sessions.recap.back")}
        </Button>
        <Button variant="primary" disabled={launch.isPending} onClick={onStart}>
          <TerminalIcon />
          {t(launch.isPending ? "sessions.recap.starting" : "sessions.recap.start")}
        </Button>
      </div>
    </div>
  );
}

// sessions-live FR-61: what will start, where and how, before it starts; its actions are in RecapFoot.
function Recap({
  models,
  onModel,
  projectName,
  parentLabel,
  folder,
  isNewWorktree,
  command,
  isAutoMode,
  isRaw,
  name,
  launch,
  onAutoMode,
  onName,
  onStart,
}: {
  // FR-61: « Modèle », none while the settings are unread.
  models: { options: { value: string; label: string }[]; value: string } | null;
  onModel(value: string): void;
  projectName: string;
  // FR-102: the orchestrator the session starts under.
  parentLabel: string | null;
  folder: string;
  // FR-95: selo moves the session to a new worktree of its own.
  isNewWorktree: boolean;
  command: string;
  isAutoMode: boolean;
  // FR-143: bypass mode shown in the place of « Mode auto ».
  isRaw: boolean;
  name: string;
  launch: LaunchState;
  onAutoMode(on: boolean): void;
  onName(text: string): void;
  // Entrée in the name does as « Lancer ».
  onStart(): void;
}) {
  return (
    <section className={styles.recap} aria-label={t("sessions.recap.title")}>
      <h3 className={styles.recapTitle}>{t("sessions.recap.title")}</h3>
      <dl className={styles.facts}>
        <dt>{t("sessions.recap.project")}</dt>
        <dd>{projectName}</dd>
        {parentLabel !== null && (
          <>
            <dt>{t("sessions.recap.parent")}</dt>
            <dd>{parentLabel}</dd>
          </>
        )}
        <dt>{t("sessions.recap.folder")}</dt>
        <dd>
          <span className={styles.mono}>{folder}</span>
          {isNewWorktree && <span className={styles.then}> {t("sessions.recap.thenWorktree")}</span>}
        </dd>
        <dt>{t("sessions.recap.command")}</dt>
        <dd>
          <code className={styles.recapCommand}>{command}</code>
        </dd>
      </dl>
      <p className={styles.how}>
        <RobotIcon />
        {t("sessions.recap.how")}
      </p>
      {isRaw ? (
        <div className={styles.option}>
          <span className={styles.optionName}>{t("sessions.recap.raw")}</span>
          <code className={styles.flag}>--permission-mode bypassPermissions</code>
        </div>
      ) : (
        <div className={styles.option}>
          <Switch label={t("sessions.recap.autoMode")} checked={isAutoMode} disabled={launch.isPending} onChange={onAutoMode} />
          <code className={styles.flag}>--permission-mode auto</code>
          <span className={styles.hint}>{t("sessions.recap.autoModeHint")}</span>
        </div>
      )}
      {models !== null && (
        <div className={styles.model}>
          <Field label={t("sessions.recap.model")} error={null}>
            {(control) => (
              <Select {...control} value={models.value} disabled={launch.isPending} onChange={(event) => onModel(event.target.value)}>
                {models.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {models.value !== optionOf(null) && <code className={styles.flag}>--model {models.value}</code>}
        </div>
      )}
      <div className={styles.name}>
        <Field label={t("sessions.recap.name")} error={null}>
          {(control) => (
            <TextInput
              {...control}
              value={name}
              maxLength={NAME_MAX}
              disabled={launch.isPending}
              onChange={(event) => onName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.ctrlKey && !event.metaKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  onStart();
                }
              }}
            />
          )}
        </Field>
        <span className={styles.nameCount}>{t("sessions.recap.nameCount", { count: name.trim().length, max: NAME_MAX })}</span>
      </div>
    </section>
  );
}
