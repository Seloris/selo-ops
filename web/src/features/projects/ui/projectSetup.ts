import type { components } from "../../../api/schema.d.ts";
import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import type { DotTone } from "../../../shared/ui/StatusDot.tsx";
import { launchFailureText } from "../../sessions/ui/newSession.ts";
import { replyErrorText } from "../../sessions/ui/reply.ts";

// projects FR-45 to FR-48: the guide of an add (`project` BR-76), its steps, words and actions. Pure: no React.

export type ProjectSetup = components["schemas"]["ProjectSetup"];
export type SetupState = components["schemas"]["SetupState"];
export type StepName = components["schemas"]["SetupStep"]["step"];

// « Répondre » and « Voir la session » of the setup, « Reprendre », « Relire le projet », « Démarrer l'agent dev » and
// « Voir la session » of the dev agent.
export type SetupAction = "answer" | "view" | "resume" | "rescan" | "devAgent" | "viewAgent";

const stateOf = (setup: ProjectSetup, step: StepName) => setup.steps.find((s) => s.step === step)?.state;

// The first step not done; « Confiance » of a project rescanned waits for nothing. Null once every step is done.
export const currentStepOf = (setup: ProjectSetup) => setup.steps.find((s) => s.state !== "done" && s.state !== "deferred") ?? null;

export const isListed = (setup: ProjectSetup): boolean => stateOf(setup, "listed") === "done";

export const stepNameOf = (step: StepName): string => t(`projects.setup.step.${step}`);
export const stepStateText = (state: SetupState): string => t(`projects.setup.state.${state}`);

// The state colours of `design.md`; none for a step that waits for nothing.
export const STEP_LOOK: Record<SetupState, { tone: DotTone; color?: string }> = {
  done: { tone: "done", color: "var(--done)" },
  working: { tone: "pulse", color: "var(--working)" },
  waiting: { tone: "warn", color: "var(--warn)" },
  stopped: { tone: "danger", color: "var(--danger)" },
  todo: { tone: "off" },
  deferred: { tone: "off" },
};

// projects FR-46: what the setup's session waits for.
function waitText(session: ProjectSetup["session"]): string {
  if (session?.state === "awaiting-permission") return session.permissionTool === null ? t("sessions.state.awaiting-permission") : t("projects.setup.wait.permission", { tool: session.permissionTool });
  if (session?.state === "awaiting-commit" || session?.state === "start-blocked") return t(`sessions.state.${session.state}`);
  return session?.question ?? t(session?.state === "turn-ended" ? "projects.setup.wait.turnEnded" : "projects.setup.wait.answer");
}

// What the first step not done does, or waits for; empty once every step is done.
export function stepText(setup: ProjectSetup): string {
  const current = currentStepOf(setup);
  if (current === null) return "";
  const { step, state } = current;
  if (step === "folder") return t("projects.setup.text.folder");
  if (step === "listed" || step === "devAgent") return t(`projects.setup.text.${step}`);
  if (step === "trust") return t(state === "waiting" ? "projects.setup.text.trustWaiting" : "projects.setup.text.trust");
  if (state === "waiting") return waitText(setup.session);
  if (state === "stopped" && step === "commit") return setup.canResume ? t("projects.setup.text.commitStopped") : t("projects.setup.text.commitLeft", { folder: setup.folder });
  return t(state === "stopped" ? "projects.setup.text.setupStopped" : `projects.setup.text.${step}`);
}

// projects FR-46: « Reprendre » stays while its own click is under way, though the add reads as starting meanwhile: taken
// out, it could not take the focus back from the trust step (app FR-47).
export const isResumeShown = (setup: ProjectSetup, isResuming: boolean): boolean => setup.canResume || isResuming;

// projects FR-46, FR-48: what a step of the guide offers: the first one not done, and « Agent dev » once the project is listed.
export function actionOf(setup: ProjectSetup, step: StepName, isResuming = false): SetupAction | null {
  if (step === "devAgent") return !isListed(setup) ? null : setup.devAgentId !== null ? "viewAgent" : "devAgent";
  const current = currentStepOf(setup);
  if (current?.step !== step) return null;
  if (isResumeShown(setup, isResuming)) return "resume";
  if (step === "listed") return "rescan";
  if (setup.session === null) return null;
  return current.state === "waiting" ? "answer" : current.state === "working" ? "view" : null;
}

// projects FR-47: « Setup arrêté » in place of « Setup en cours ».
export const isCardStopped = (setup: ProjectSetup): boolean => setup.canResume || currentStepOf(setup)?.state === "stopped";

// projects FR-47: the adds with a card of their own, until the page shows their project.
export const unlistedSetups = (setups: ProjectSetup[], projects: { id: string }[]): ProjectSetup[] => setups.filter((s) => !projects.some((p) => p.id === s.projectId));

// projects FR-47: the add a project's card ends with, by project id; newest first, as the API lists them.
export function setupsByProject(setups: ProjectSetup[]): Map<string, ProjectSetup> {
  const byProject = new Map<string, ProjectSetup>();
  for (const setup of setups) if (setup.projectId !== null && currentStepOf(setup) !== null && !byProject.has(setup.projectId)) byProject.set(setup.projectId, setup);
  return byProject;
}

// An add's id, made from its folder as the API does: the way to an add a refusal kept.
export const setupIdOf = (path: string): string =>
  path
    .trim()
    .replace(/[\\/]+$/, "")
    .replace(/[^A-Za-z0-9]/g, "-");

// The case aside when no id is exact: Windows' paths have none.
export const setupOf = (setups: ProjectSetup[], id: string | null): ProjectSetup | null =>
  id === null ? null : (setups.find((s) => s.id === id) ?? setups.find((s) => s.id.toLowerCase() === id.toLowerCase()) ?? null);

const OWN_REFUSALS = new Set(["setup_running", "setup_done", "commit_left", "folder_missing", "prerequisites_missing", "cli_launch_off", "quota_near", "claude_not_found"]);

// projects FR-46: why « Reprendre » was refused, by its code; a reply its session refuses, in Sessions live's words.
export function resumeErrorText(code: string | null, message: string): string {
  if (code !== null && OWN_REFUSALS.has(code)) return t(`projects.setup.refused.${code}` as MessageKey);
  const words = message === "" ? "" : replyErrorText(code, message);
  return words !== message ? words : t("projects.setup.resumeFailed", { message: message || t("projects.page.errorUnknown") });
}

export const devAgentErrorText = (code: string | null, message: string): string => (code === "agent_disabled" ? t("projects.setup.agentDisabled") : launchFailureText(code, message));
