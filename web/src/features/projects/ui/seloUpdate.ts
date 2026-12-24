import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";

// projects FR-41, app FR-45: a project's « Mettre à jour » (`project` BR-44), one or all. Pure: no React.

export type UpdateOutcome = { sessionId: string | null } | { refusal: string };

// « Mise à jour en cours » while its session is open, else the button, with why it is disabled.
export type SeloUpdateView = { kind: "open"; sessionId: string } | { kind: "start"; isStarting: boolean; off: string | null };

// `block` is sessions-live FR-60's.
export function seloUpdateView({ sessionId, isStarting, block }: { sessionId: string | null; isStarting: boolean; block: "cliOff" | "apiDown" | null }): SeloUpdateView {
  if (sessionId !== null) return { kind: "open", sessionId };
  return { kind: "start", isStarting, off: block && t(`sessions.new.${block}`) };
}

const OWN_REFUSALS = new Set(["update_running", "landing_running", "not_behind", "plugin_not_newer", "cli_launch_off", "quota_near", "claude_not_found", "folder_not_trusted"]);

// A refusal in the page's own words, by its code; another failure, its message.
export function updateErrorText(code: string | null, message: string): string {
  if (code !== null && OWN_REFUSALS.has(code)) return t(`projects.update.refused.${code}` as MessageKey);
  return t("projects.update.failed", { message: message || t("projects.page.errorUnknown") });
}

export function updateToastOf(projectName: string, outcome: UpdateOutcome): { title: string; tone?: "warn"; sessionId?: string } {
  if ("refusal" in outcome) return { title: outcome.refusal, tone: "warn" };
  return { title: t("projects.update.launched", { project: projectName }), sessionId: outcome.sessionId ?? undefined };
}

// app FR-45: the projects « Tout mettre à jour » starts.
export const updatableOf = <P extends { id: string; updateSessionId: string | null }>(behind: P[], starting: ReadonlySet<string>): P[] =>
  behind.filter((p) => p.updateSessionId === null && !starting.has(p.id));

export async function updateAll<P extends { id: string }>(projects: P[], start: (project: P) => Promise<UpdateOutcome>, onOutcome: (projectId: string, outcome: UpdateOutcome) => void): Promise<void> {
  for (const project of projects) onOutcome(project.id, await start(project));
}

// The reason each project keeps on its row, by project id.
export function refusalsAfter(refusals: Record<string, string>, projectId: string, outcome: UpdateOutcome): Record<string, string> {
  const others = Object.fromEntries(Object.entries(refusals).filter(([id]) => id !== projectId));
  return "refusal" in outcome ? { ...others, [projectId]: outcome.refusal } : others;
}

// `session` BR-68: one question for several starts, its answer holding for all of them.
export function askOnce<H>(ask: (hold: H) => Promise<boolean>): (hold: H) => Promise<boolean> {
  let answer: Promise<boolean> | null = null;
  return (hold) => (answer ??= ask(hold));
}
