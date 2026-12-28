import type { components } from "../../../api/schema.d.ts";
import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import type { Agent, Session } from "../data/sessionView.ts";
import { agentName, isTaskKind } from "./agentsStrip.ts";
import type { Questions } from "../../settings/ui/settingsForm.ts";
import type { LaunchModel } from "../../settings/ui/launchModels.ts";

export type ProjectOverview = components["schemas"]["ProjectOverview"];
export type Blueprint = components["schemas"]["Blueprint"];
export type Mockup = components["schemas"]["Mockup"];
export type SpecSheet = components["schemas"]["SpecSheet"];
// FR-136, `workbench` FR-39: a recette's request, the window's and the Dashboard Projet launcher's.
export type LaunchQa = components["schemas"]["LaunchQa"];
export type RecetteMode = LaunchQa["mode"];

// `workbench` FR-41: the model picked, sent only when it differs from the agent's own, so that an untouched choice keeps the agent's
// session (`qa` BR-07); undefined: none sent, null: « Selon Claude Code ».
export const modelSentOf = (picked: LaunchModel | undefined, preset: LaunchModel | undefined): LaunchModel | undefined => (picked === preset ? undefined : picked);

// `workbench` FR-39, `qa` BR-07: « Ciblée » tests the text as written, « Libre » leaves it aside.
export const recetteOf = (mode: RecetteMode, text: string, model: LaunchModel | undefined): LaunchQa => ({
  ...(mode === "targeted" ? { mode, request: text.trim() } : { mode }),
  ...(model === undefined ? {} : { model }),
});

// sessions-live FR-44: « Simple » asks how and what to do; « Avancé » offers every skill and flag.
export type Mode = "simple" | "advanced";
// sessions-live FR-45: « Réfléchir » — « Question / recherche » the request alone, « Me faire challenger » the grill;
// « Développer » — « Rapide », « Prendre le temps », « Maquetter d'abord » the pilot on a lane, « Plusieurs sujets » an
// orchestrator (FR-90), « Claude Code brut » plain Claude Code (FR-143).
export type SimpleCard = "question" | "grill" | "quick" | "deliberate" | "mockup" | "orchestrate" | "raw";
// FR-49, FR-143: the cards remembered; « Claude Code brut » never is.
const SIMPLE_CARDS: SimpleCard[] = ["question", "grill", "quick", "deliberate", "mockup", "orchestrate"];
// The pilot's lane flag each « Développer » card gives.
const PILOT_FLAGS: Partial<Record<SimpleCard, string>> = { quick: "fastlane", deliberate: "blueprint", mockup: "mockup" };
// The three pilot cards: they offer « Questions », « Nouveau worktree » and « Reprendre ».
export const isPilotCard = (card: SimpleCard) => PILOT_FLAGS[card] !== undefined;

// sessions-live FR-46: what the « Avancé » mode offers, in its groups and order.
// `autonomous`: « Confier à l'agent », the pilot with `--questions none`; `pilot`: « Laisser selo choisir la voie ».
// `orchestrate`: « Orchestrer », the request alone, Selo Ops adding its orchestrator instructions (FR-90).
// `raw`: « Claude Code brut », the request alone, run by plain Claude Code (FR-143).
export type SkillId = "autonomous" | "orchestrate" | "pilot" | "fastlane" | "mockup" | "blueprint" | "build" | "grill" | "review" | "try" | "free" | "raw";
export type SkillGroup = "do" | "check" | "free";
export const SKILL_GROUPS: { group: SkillGroup; skills: SkillId[] }[] = [
  { group: "do", skills: ["autonomous", "orchestrate", "pilot", "fastlane", "mockup", "blueprint", "build"] },
  { group: "check", skills: ["grill", "review", "try"] },
  { group: "free", skills: ["free", "raw"] },
];

export type PilotLane = "agent" | "fastlane" | "blueprint";

// sessions-live FR-45: a blueprint or a mockup picked in « Simple » to resume.
export interface Resume {
  kind: "blueprint" | "mockup";
  file: string;
  // Only a worktree holds the file (`project` BR-01): a new worktree from the base branch would miss it (FR-95).
  isWorktreeOnly: boolean;
}

// sessions-live FR-96: the free session whose exchange a session starts from.
export interface Exchange {
  sessionId: string;
  // Its name, else its request.
  label: string;
}

export interface NewSessionForm {
  mode: Mode;
  card: SimpleCard;
  resume: Resume | null;
  skill: SkillId;
  request: string;
  // build, and an autonomous pilot started from a blueprint: the blueprint's file.
  blueprintFile: string | null;
  fromBlueprint: boolean;
  lane: PilotLane;
  untilBlueprint: boolean;
  iterate: boolean;
  noBrowser: boolean;
  // build: the one stage to run, null for all of them.
  stage: number | null;
  // « Ce que ça touche »: the spec files the request is about.
  touches: string[];
  // fastlane and blueprint: « Partir d'une maquette ».
  mockupFile: string | null;
  // FR-95: the chosen mockup is one only a worktree holds.
  isMockupWorktreeOnly: boolean;
  // FR-95: « Nouveau worktree », for the pilot choices from a request and fastlane.
  newWorktree: boolean;
  // FR-223: « Relecture guidée », off at each window, never remembered.
  guidedReview: boolean;
  // FR-248: « Passer par la file de test », on at each window as the project's setting, never remembered.
  isTested: boolean;
  // FR-96: the free session's exchange attached, sent whatever is chosen.
  exchange: Exchange | null;
  // FR-45: « Questions », for the three pilot cards of « Simple », preset with the project's.
  questions: Questions;
  // FR-102: the orchestrator the session starts under, whatever is chosen, unless an agent is (FR-108).
  parent: Exchange | null;
  // FR-108: « Agent », the project's agent the session starts under; null for « Aucun ».
  agent: AgentKind | null;
  // FR-134: « Commencer par un grill », under the three pilot cards of « Simple ».
  grill: boolean;
  // FR-133: the paths of the files attached to the request and stored (`session` BR-55).
  attachments: string[];
  // `workbench` FR-53: the Dashboard Projet launcher's menu, for a pilot card of « Simple », apart from « Avancé »'s.
}

export const EMPTY_FORM: NewSessionForm = {
  mode: "simple",
  card: "quick",
  resume: null,
  skill: "autonomous",
  request: "",
  blueprintFile: null,
  fromBlueprint: false,
  lane: "agent",
  untilBlueprint: false,
  iterate: false,
  noBrowser: false,
  stage: null,
  touches: [],
  mockupFile: null,
  isMockupWorktreeOnly: false,
  newWorktree: true,
  guidedReview: false,
  isTested: true,
  exchange: null,
  questions: "all",
  parent: null,
  agent: null,
  grill: false,
  attachments: [],
};

// sessions-live FR-49, FR-61, FR-95: the mode, the « Simple » card, « Nouveau worktree » and « Mode auto » chosen last,
// as the browser keeps them; « Questions » comes from the project instead (FR-45).
export interface NewSessionPrefs {
  mode: Mode;
  card: SimpleCard;
  newWorktree: boolean;
  isAutoMode: boolean;
}
// A new key: the choices kept under the old one are dropped once, so that every window opens on the new defaults.
export const PREFS_KEY = "selo-ops/new-session-v3";
export function parsePrefs(raw: unknown): NewSessionPrefs {
  const r = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const card = SIMPLE_CARDS.find((c) => c === r.card) ?? "quick";
  return { mode: r.mode === "advanced" ? "advanced" : "simple", card, newWorktree: r.newWorktree !== false, isAutoMode: r.isAutoMode !== false };
}

export const usesBlueprint = (f: NewSessionForm) => f.skill === "build" || (f.skill === "autonomous" && f.fromBlueprint);
export const isRequestOptional = (skill: SkillId) => skill === "review" || skill === "try";
export const hasNoBrowser = (skill: SkillId) => skill === "autonomous" || skill === "pilot" || skill === "fastlane" || skill === "build";
export const hasMockupOption = (skill: SkillId) => skill === "fastlane" || skill === "blueprint";

// sessions-live FR-46, FR-95: « Nouveau worktree » shows for both pilot choices from a request and for fastlane, unless a
// blueprint or a mockup only a worktree holds is chosen.
export function offersNewWorktree(f: NewSessionForm): boolean {
  if (f.mode === "advanced") {
    if (f.skill === "fastlane") return !(f.mockupFile !== null && f.isMockupWorktreeOnly);
    return (f.skill === "autonomous" && !f.fromBlueprint) || f.skill === "pilot";
  }
  return isPilotCard(f.card) && f.resume?.kind !== "blueprint" && f.resume?.isWorktreeOnly !== true;
}
export const isNewWorktree = (f: NewSessionForm) => f.newWorktree && offersNewWorktree(f);

// sessions-live FR-248: « Passer par la file de test », in a project whose « File de test » is on, for a session that gets a
// branch of its own.
export const offersTestQueue = (f: NewSessionForm, isTestQueueOn: boolean) => isTestQueueOn && isNewWorktree(f);

// sessions-live FR-223: « Relecture guidée » for the three pilot cards of « Simple » and, in « Avancé », for « Laisser selo
// choisir la voie », « Changer quelque chose » (« Itérer » on included) and « Construire un blueprint ».
export function offersGuidedReview(f: NewSessionForm): boolean {
  if (f.mode === "simple") return isPilotCard(f.card);
  return f.skill === "pilot" || f.skill === "build" || f.skill === "fastlane";
}
export const isGuidedReview = (f: NewSessionForm) => f.guidedReview && offersGuidedReview(f);

// FR-46, FR-95: « Partir d'une maquette », remembering whether only a worktree holds the mockup chosen.
export const mockupChoiceOf = (mockups: Mockup[], file: string | null) => ({
  mockupFile: file,
  isMockupWorktreeOnly: mockups.some((m) => m.file === file && m.worktreeBranch !== null),
});

// The selo skill a choice runs: both pilot choices run `/selo-flow:pilot`.
export const seloSkillOf = (skill: SkillId) => (skill === "autonomous" ? "pilot" : skill);

// sessions-live FR-46, FR-47: each option a skill takes, as its selo flag; the mockup first.
function flagsOf(f: NewSessionForm): string[] {
  const flags: string[] = [];
  if (hasMockupOption(f.skill) && f.mockupFile !== null) flags.push(`mockup ${f.mockupFile}`);
  if (f.skill === "autonomous" && !f.fromBlueprint) {
    if (f.lane !== "agent") flags.push(f.lane);
    if (f.untilBlueprint && f.lane !== "fastlane") flags.push("until-blueprint");
  }
  if (f.skill === "fastlane" && f.iterate) flags.push("iterate");
  if (f.skill === "build" && f.stage !== null) flags.push(`stage ${f.stage}`);
  if (hasNoBrowser(f.skill) && f.noBrowser) flags.push("no-browser");
  if (isGuidedReview(f)) flags.push("guided-review");
  if (isNewWorktree(f)) flags.push("worktree");
  return flags;
}

const joined = (parts: string[]) => parts.filter((part) => part !== "").join(" ");

// FR-47, FR-133: the request, then each attached file's reference, as the API checks it (`session` BR-55).
const withAttachments = (f: NewSessionForm, parts: string[]) => joined([...parts, ...f.attachments.map((path) => `[attached: ${path}]`)]);

// sessions-live FR-47: « Simple » runs the pilot on the card's lane, or on a chosen blueprint, `--questions` last;
// « Me faire challenger » the grill; « Plusieurs sujets » (FR-90) and « Question / recherche » give the request alone.
function pilotCommand(f: NewSessionForm): string {
  const request = withAttachments(f, [f.request.trim()]);
  if (f.card === "grill") return joined(["/selo-flow:grill", request]);
  const lane = PILOT_FLAGS[f.card];
  if (lane === undefined) return request;
  const questions = `--questions ${f.questions}`;
  // FR-223: `--guided-review` before `--worktree`, both before `--questions`.
  const guidedReview = isGuidedReview(f) ? ["--guided-review"] : [];
  if (f.resume?.kind === "blueprint") return joined(["/selo-flow:pilot", f.resume.file, ...guidedReview, questions]);
  const mockupFile = f.resume?.kind === "mockup" ? f.resume.file : null;
  // A chosen mockup is drawn already: « Maquetter d'abord » then builds it, the other cards keep their lane after it.
  const mockup = mockupFile === null ? [] : [`--mockup ${mockupFile}`];
  const flags = lane === "mockup" ? (mockupFile === null ? ["--mockup"] : mockup) : [...mockup, `--${lane}`];
  const worktree = isNewWorktree(f) ? ["--worktree"] : [];
  return joined(["/selo-flow:pilot", request, ...flags, ...guidedReview, ...worktree, questions]);
}

// FR-90: an orchestrator, whose instructions Selo Ops adds after its request (`session` BR-39).
// FR-143: plain Claude Code, in bypass mode with selo-flow off (`session` BR-24).
export const isRawForm = (f: NewSessionForm) => (f.mode === "advanced" ? f.skill === "raw" : f.card === "raw");
export const isOrchestratorForm = (f: NewSessionForm) => (f.mode === "advanced" ? f.skill === "orchestrate" : f.card === "orchestrate");
// FR-96, FR-133: a blueprint in the request's place.
const replacesRequest = (f: NewSessionForm) => (f.mode === "simple" ? isPilotCard(f.card) && f.resume?.kind === "blueprint" : usesBlueprint(f));
// FR-96: the exchange goes with whatever the session runs, unless a blueprint replaces the request (its card then hidden).
export const attachedExchange = (f: NewSessionForm): Exchange | null => (replacesRequest(f) ? null : f.exchange);
// FR-133: the attached files go with the request, hidden and not sent while a blueprint replaces it.
export const sendsAttachments = (f: NewSessionForm) => !replacesRequest(f);

// FR-96: « Retirer », or another project, drops the exchange, and the request it filled while it still reads so, so that
// no request points to an exchange the session lacks.
export const withoutExchange = (f: NewSessionForm): Partial<NewSessionForm> => ({
  exchange: null,
  ...(f.exchange !== null && f.request === t("sessions.new.exchangeRequest") ? { request: "" } : {}),
});

// FR-47, FR-90, FR-96: the foot's command, then what Selo Ops adds after it: the free session's exchange, then an
// orchestrator's instructions.
export function shownCommandOf(f: NewSessionForm): string {
  const added = [...(attachedExchange(f) ? [t("sessions.new.exchangeSuffix")] : []), ...(isOrchestratorForm(f) ? [t("sessions.new.orchestratorSuffix")] : [])];
  const command = hasGrill(f) ? joined([grillOf(f), t("sessions.new.grillThen"), pilotCommand(f)]) : commandOf(f);
  return joined([command, ...added]);
}

// FR-96: « Orchestrer la suite » on a session whose type of work reads « libre » (`session` BR-22): no selo skill running
// in it (« libre › review » is a review), no orchestrator, none outside selo; and whose project the export holds.
export const isFreeSession = (s: Session) => s.flow === "free" && s.skill === null && !s.isOrchestrator && !s.isOutsideSelo;
export const canOrchestrateFrom = (s: Session, projects: ProjectOverview[]) => isFreeSession(s) && projectOfFolder(s.folder, projects) !== null;

// FR-96: the window « Orchestrer la suite » opens: « Simple » on « Orchestrer », the exchange attached, the request filled;
// nothing of it is remembered (FR-49).
export const orchestratePresetOf = (s: Session): Partial<NewSessionForm> => ({
  mode: "simple",
  card: "orchestrate",
  request: t("sessions.new.exchangeRequest"),
  exchange: { sessionId: s.id, label: s.title },
});

// FR-102: « Ajouter une sous-session » on an orchestrator (`session` BR-39), a dev agent included, not archived.
export const canAddSubSession = (s: Session) => s.isOrchestrator && !s.isArchived;
// FR-102, FR-108: the window opens in « Simple », a dev agent chosen in « Agent », any other orchestrator named as the
// parent; nothing of it is remembered (FR-49).
export const subSessionPresetOf = (s: Session): Partial<NewSessionForm> =>
  s.isDevAgent ? { mode: "simple", agent: "devAgent" } : { mode: "simple", parent: { sessionId: s.id, label: s.title } };

export type AgentKind = Agent["kind"];
// FR-108: one choice of « Agent »; `isReady` once its session is recorded and it is switched on, else greyed.
export interface AgentChoice {
  label: string;
  agent: Agent;
  isReady: boolean;
}

// FR-108: the project's dev agent, « Recherche » and « Recette », never its bug monitor; an agent the list does not hold
// yet (a project with no session listed) is offered never launched, so that it can be activated; « Recherche » and
// « Recette » are never greyed, each launch a session of its own (FR-135, FR-136).
export function agentChoicesOf(project: ProjectOverview, agents: readonly Agent[]): AgentChoice[] {
  const own = (kind: AgentKind): Agent => agents.find((a) => a.targetId === project.id && a.kind === kind) ?? { projectId: "", targetId: project.id, kind, sessionId: null, isEnabled: true, model: "default", pendingProposals: 0, lastRecette: null };
  return [own("devAgent"), own("researcher"), own("qaTester")].map((agent) => ({
    label: agentName(project.name, agent.kind),
    agent,
    isReady: isTaskKind(agent.kind) || (agent.sessionId !== null && agent.isEnabled),
  }));
}

// FR-102, FR-108: the session it starts under: the chosen agent's while it is ready, else the orchestrator named, else none.
// A chosen agent not ready yet starts nothing (`canStartUnder`).
export function parentOf(f: NewSessionForm, choices: readonly AgentChoice[]): Exchange | null {
  if (f.agent === null) return f.parent;
  // FR-135, FR-136: a research or a recette, never a sub-session the window starts.
  if (isTaskKind(f.agent)) return null;
  const choice = choices.find((c) => c.agent.kind === f.agent);
  return choice?.isReady && choice.agent.sessionId !== null ? { sessionId: choice.agent.sessionId, label: choice.label } : null;
}

// FR-108: a sub-session asked of an agent waits for its session, so that it never starts as a session of its own.
export const canStartUnder = (f: NewSessionForm, choices: readonly AgentChoice[]) => f.agent === null || isTaskKind(f.agent) || parentOf(f, choices) !== null;

// FR-134: the grill first, on a request (a blueprint resumed has none to grill), under the three pilot cards.
const hasGrill = (f: NewSessionForm) => f.mode === "simple" && f.grill && isPilotCard(f.card) && f.resume?.kind !== "blueprint";
const grillOf = (f: NewSessionForm) => joined(["/selo-flow:grill", f.request.trim()]);

// FR-134: the grill asked to run the card's command with its answers once it is settled; the foot reads « puis » between.
const simpleCommand = (f: NewSessionForm) => (hasGrill(f) ? `${grillOf(f)} — once settled, run with its answers: ${pilotCommand(f)}` : pilotCommand(f));

export function commandOf(f: NewSessionForm): string {
  if (f.mode === "simple") return simpleCommand(f);
  const subject = usesBlueprint(f) ? (f.blueprintFile ?? "") : withAttachments(f, [f.request.trim(), ...f.touches.map((file) => `@${file}`)]);
  if (f.skill === "free" || f.skill === "orchestrate" || f.skill === "raw") return subject;
  // FR-47: « Confier à l'agent » goes to the end with no question.
  const questions = f.skill === "autonomous" ? ["--questions none"] : [];
  return joined([`/selo-flow:${seloSkillOf(f.skill)}`, subject, ...flagsOf(f).map((flag) => `--${flag}`), ...questions]);
}

export function canOpen(f: NewSessionForm): boolean {
  if (f.mode === "simple") return (isPilotCard(f.card) && f.resume?.kind === "blueprint") || f.request.trim() !== "";
  if (usesBlueprint(f)) return f.blueprintFile !== null;
  // `session` BR-55: files go with a text only.
  return (isRequestOptional(f.skill) && f.attachments.length === 0) || f.request.trim() !== "";
}

// sessions-live FR-45, FR-46: the blueprints a build can take.
export const buildableBlueprints = (p: ProjectOverview) => p.blueprints.filter((b) => b.state === "ready" || b.state === "building");

// The blueprint or mockup file the command names, whose checkout the session must open in.
function chosenFile(f: NewSessionForm): string | null {
  if (f.mode === "simple") return isPilotCard(f.card) ? (f.resume?.file ?? null) : null;
  if (usesBlueprint(f)) return f.blueprintFile;
  return hasMockupOption(f.skill) ? f.mockupFile : null;
}

// `session` BR-24: what the Remote Control name says after the project: the request, else the chosen blueprint's
// title, else the command (a review or a test of the current work).
export function launchTitleOf(project: ProjectOverview, f: NewSessionForm): string {
  const request = f.request.trim();
  const file = chosenFile(f);
  const blueprint = usesBlueprint(f) || f.resume?.kind === "blueprint" ? project.blueprints.find((b) => b.file === file) : undefined;
  if (blueprint !== undefined) return blueprint.title;
  return request !== "" ? request : commandOf(f);
}

// sessions-live FR-47: the project's folder, or the worktree holding the chosen blueprint or mockup when only a
// worktree holds it (`project` BR-01), so that its file is there.
export function folderOf(project: ProjectOverview, f: NewSessionForm): string {
  const file = chosenFile(f);
  const branch = file === null ? null : (project.blueprints.find((b) => b.file === file)?.worktreeBranch ?? project.mockups.find((m) => m.file === file)?.worktreeBranch);
  return (branch && project.worktrees.find((w) => w.branch === branch)?.root) || project.root;
}

const normalized = (path: string) => path.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();

// sessions-live FR-43, FR-66: the checkout (a project's base one or a worktree) holding a session's folder, with its
// root as the project gives it; the deepest root wins, since a project may sit inside another's folder.
function checkoutOfFolder(folder: string, projects: ProjectOverview[]): { project: ProjectOverview; root: string } | null {
  const f = normalized(folder);
  let best: { project: ProjectOverview; root: string; length: number } | null = null;
  for (const project of projects) {
    for (const root of [project.root, ...project.worktrees.map((w) => w.root)]) {
      const r = normalized(root);
      if ((f === r || f.startsWith(`${r}/`)) && (best === null || r.length > best.length)) best = { project, root, length: r.length };
    }
  }
  return best && { project: best.project, root: best.root };
}

export const projectOfFolder = (folder: string, projects: ProjectOverview[]): ProjectOverview | null => checkoutOfFolder(folder, projects)?.project ?? null;
// `workbench` FR-51: a project's sessions by their folder: a session's own `projectId` is its repository, never the project's id.
export const sessionsOfProject = (sessions: readonly Session[], projects: ProjectOverview[], projectId: string): Session[] => sessions.filter((s) => projectOfFolder(s.folder, projects)?.id === projectId);

// sessions-live FR-61, FR-66: a start, as « Lancer » sends it (`session` BR-24).
export interface LaunchRequest {
  project: ProjectOverview;
  folder: string;
  command: string;
  title: string;
  isAutoMode: boolean;
  // FR-143: « Claude Code brut », bypass mode and selo-flow off, « Mode auto » then ignored.
  isRaw?: boolean;
  // FR-90: an orchestrator, its instructions added by Selo Ops after the command (`session` BR-39).
  isOrchestrator?: boolean;
  // FR-96: the free session whose exchange the session starts from (`session` BR-43).
  freeSessionId?: string;
  // FR-102: the orchestrator the session starts under (`session` BR-38).
  parentSessionId?: string;
  // FR-61: the session's name (`session` BR-37); none starts it unnamed.
  name?: string;
  // FR-61: the recap's « Modèle » (`session` BR-50), null for « Selon Claude Code »; none: « Modèle des sessions ».
  model?: LaunchModel;
  // FR-133: the attached files' ids, their references in the command (`session` BR-55).
  attachments?: string[];
  // FR-248: « Passer par la file de test », sent while its switch shows (`ticket` BR-31).
  isTested?: boolean;
}

// sessions-live FR-61, FR-87, `session` BR-37: the longest name, in the recap and in a rename.
export const NAME_MAX = 80;
// Trimmed as the API does; empty sends none.
export const launchNameOf = (text: string): string | undefined => text.trim() || undefined;

// sessions-live FR-66: an « Action suivante » starts in the checkout holding the session's folder, named after its
// summary, else its command, in the « Mode auto » FR-61 last remembered; null for a folder in no project.
export function nextLaunchOf(folder: string, step: { summary: string | null; command: string }, projects: ProjectOverview[], prefs: NewSessionPrefs): LaunchRequest | null {
  const checkout = checkoutOfFolder(folder, projects);
  return checkout && { project: checkout.project, folder: checkout.root, command: step.command, title: step.summary ?? step.command, isAutoMode: prefs.isAutoMode };
}

// sessions-live FR-62: why a start failed, from the problem's code.
const LAUNCH_ERRORS: Record<string, MessageKey> = {
  cli_launch_off: "sessions.recap.error.off",
  claude_not_found: "sessions.recap.error.notFound",
  launch_timeout: "sessions.recap.error.timeout",
  exchange_other_project: "sessions.recap.error.exchangeOtherProject",
  exchange_unreadable: "sessions.recap.error.exchangeUnreadable",
  exchange_no_room: "sessions.recap.error.exchangeNoRoom",
  attachment_unknown: "sessions.attach.unknown",
  attachment_not_in_command: "sessions.attach.notInCommand",
  // FR-103, `bug-monitor` BR-02: the monitor's row clicked while its listening is off, none recorded.
  bug_monitor_not_listening: "sessions.agent.notListening",
  // `session` BR-68: held by the quota, the person said no (or nothing asked them).
  quota_near: "sessions.recap.error.quotaNear",
  // `project` BR-65.
  folder_not_trusted: "trust.refused",
  // `session` BR-113: the branch under test in the detail.
  checkout_under_test: "sessions.recap.error.checkoutUnderTest",
  // FR-182: a session no longer recreatable, or whose first prompt cannot be read.
  not_recreatable: "sessions.recreate.notRecreatable",
  first_prompt_unreadable: "sessions.recreate.firstPromptUnreadable",
  recreate_in_progress: "sessions.recreate.inProgress",
  // FR-184: a continuation no reply can resume, or whose handover never came.
  not_resumable: "sessions.recreate.notResumable",
  handover_no_room: "sessions.recreate.handoverNoRoom",
  handover_missing: "sessions.recreate.handoverMissing",
  handover_timeout: "sessions.recreate.handoverTimeout",
};
export const launchErrorKey = (code: string | null): MessageKey => LAUNCH_ERRORS[code ?? ""] ?? "sessions.recap.error.failed";
// FR-62: the page's reason, then the API's detail (Claude Code's words); a refusal of Selo Ops itself is said alone.
const OWN_REFUSALS = new Set(["bug_monitor_not_listening", "checkout_under_test", "folder_not_trusted", "quota_near", "not_recreatable", "first_prompt_unreadable", "recreate_in_progress", "not_resumable", "handover_no_room", "handover_missing", "handover_timeout"]);
export const isOwnRefusal = (code: string | null): boolean => OWN_REFUSALS.has(code ?? "");
export const launchFailureText = (code: string | null, message: string): string =>
  [t(launchErrorKey(code), { branch: message }), isOwnRefusal(code) ? "" : message].filter(Boolean).join(" ");
