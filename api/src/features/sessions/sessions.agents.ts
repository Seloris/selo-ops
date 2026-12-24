import { z } from "zod";
import { AppError, ConflictError, NotFoundError } from "../../shared/errors.js";
import { DEV_AGENT_REMINDER } from "../launches/launches.prompt.js";
import type { ProjectService } from "../projects/projects.service.js";
import type { AppSettingsRepository } from "../settings/settings.repository.js";
import { agentModelSchema, type AgentModel } from "../settings/settings.models.js";
import { nextTurn } from "./sessions.export.js";
import { AGENT_RESUME_TITLE, apiUrlLineOf, storeOf } from "./sessions.orchestrators.js";
import { agentKindSchema, type Agent, type AgentKind, type SessionsResponse } from "./sessions.schema.js";
import type { SessionService } from "./sessions.service.js";

// sessions-live FR-103, `bug-monitor` BR-12, `dev-agent` BR-06: each project's agents, switched off, on and reset by the
// person. « Recherche » and « Recette » (`researcher`, `qaTester`) are listed beside them as the launcher's destinations,
// with their model and what waits (`researcher` BR-05, sessions-live FR-132): no session, switch nor reset of their own.
// shortcut: they keep the agents' kind ids, so that the stored models parse; split them out if they grow rules of their own.

// Nothing to stop or archive (closed, not a CLI session, no job id, gone) is no failure: a kept agent is often idle or
// closed; a stop already running, or a launch not seen yet, is.
const NOTHING_TO_STOP = new Set(["session_closed", "not_cli_session", "no_job_id"]);
export const quietly = (action: Promise<void>) =>
  action.catch((error: unknown) => {
    if (!(error instanceof NotFoundError || (error instanceof ConflictError && NOTHING_TO_STOP.has(error.code)))) throw error;
  });
// `researcher` BR-03: Claude Code's file-writing tools, refused at a research's start.
export const READ_ONLY = ["Edit", "Write", "NotebookEdit"];
// `bug-monitor` BR-02: the monitor neither started nor resumed while « Moniteur de bugs : écoute des sessions » is off.
export const NOT_LISTENING = "bug_monitor_not_listening";
// The destinations that are no agent.
const isTaskKind = (kind: AgentKind) => kind === "researcher" || kind === "qaTester";

const STATE = "disabledAgents";
// The agents switched off, by project id (`/v1/projects`' own); absent: on, so that an install from before runs as it did.
const stateSchema = z.record(z.string(), z.array(agentKindSchema));
type DisabledAgents = z.infer<typeof stateSchema>;

export const disabledAgentsOf = async (appSettings: Pick<AppSettingsRepository, "read">): Promise<DisabledAgents> => stateSchema.safeParse(await appSettings.read(STATE)).data ?? {};
export const isAgentDisabled = async (appSettings: Pick<AppSettingsRepository, "read">, projectId: string | null, kind: AgentKind): Promise<boolean> => {
  if (projectId === null || isTaskKind(kind)) return false;
  return ((await disabledAgentsOf(appSettings))[projectId] ?? []).includes(kind);
};
// `settings` BR-12: each agent's model, by project id and kind; absent: « default ».
const MODELS_STATE = "agentModels";
const modelsSchema = z.record(z.string(), z.partialRecord(agentKindSchema, agentModelSchema));
type AgentModels = z.infer<typeof modelsSchema>;
const agentModelsOf = async (appSettings: Pick<AppSettingsRepository, "read">): Promise<AgentModels> => modelsSchema.safeParse(await appSettings.read(MODELS_STATE)).data ?? {};
// Not `??`: null is « Selon Claude Code », a model of its own.
const modelIn = (models: AgentModels, projectId: string, kind: AgentKind): AgentModel => {
  const model = models[projectId]?.[kind];
  return model === undefined ? "default" : model;
};
export const agentModelOf = async (appSettings: Pick<AppSettingsRepository, "read">, projectId: string, kind: AgentKind): Promise<AgentModel> => modelIn(await agentModelsOf(appSettings), projectId, kind);

// `dev-agent` BR-06, `session` BR-60: the prompt resuming a dev agent switched on again, the current address in it.
export const devAgentResumePromptOf = (apiUrl: string) => `${AGENT_RESUME_TITLE}\n\n${apiUrlLineOf(apiUrl)}${DEV_AGENT_REMINDER}`;

export function createAgents({
  appSettings,
  projects,
  sessions,
  bugMonitor,
  devAgents,
  devAgentResume,
  pendingProposals,
  lastRecettes,
  replies,
  assertTrusted,
  whileReplaced,
}: {
  appSettings: Pick<AppSettingsRepository, "read" | "write" | "isCliLaunch">;
  projects: Pick<ProjectService, "projectIdsHolding" | "projectIdOf" | "rootOf">;
  sessions: Pick<SessionService, "list" | "stop" | "reply" | "archive">;
  bugMonitor: { root: string; recordedId: () => Promise<string | null>; forget: (old: string | null) => Promise<unknown>; wake: () => Promise<string>; resumePrompt: string; isListening: () => Promise<boolean>; apiUrlGiven: () => Promise<unknown> };
  devAgents: { recorded: () => Promise<Record<string, string>>; open: (projectId: string) => Promise<unknown>; replace: (projectId: string, old: string | null) => Promise<string> };
  // `session` BR-60: the dev agent's resume prompt, and the record of the address it gave.
  devAgentResume: { prompt: string; given: (sessionId: string) => Promise<unknown> };
  // `researcher` BR-05: the proposals waiting, by project id.
  pendingProposals: () => Promise<Map<string, number>>;
  // sessions-live FR-132: each project's latest recette.
  lastRecettes: () => Promise<Map<string, NonNullable<Agent["lastRecette"]>>>;
  // `dev-agent` BR-15: the messages queued for the old dev agent, moved to its successor.
  replies: { move: (from: string, to: string) => Promise<unknown>; isReplying: (id: string) => boolean };
  // `project` BR-65: refused before the bug monitor's old session is archived; the dev agent's new one starts first.
  assertTrusted: (folder: string, ask: string) => void;
  // `dev-agent` BR-06: the replies sent the old dev agent held until they are moved, those on their way awaited first.
  whileReplaced: (id: string, replace: () => Promise<unknown>, isReplying: (id: string) => boolean) => Promise<void>;
}) {
  const update = storeOf<DisabledAgents>(appSettings, STATE, stateSchema, {});
  const updateModels = storeOf<AgentModels>(appSettings, MODELS_STATE, modelsSchema, {});

  // The bug monitor belongs to Selo Ops' own project alone; the dev agent to any project of the export; « Recherche » and
  // « Recette » have a model alone (`isModel`).
  const check = (projectId: string, kind: AgentKind, isModel = false) => {
    if (isTaskKind(kind) && !isModel) throw new NotFoundError("Agent", `${projectId} ${kind}`);
    if (kind === "bugMonitor" && projects.projectIdOf(bugMonitor.root) !== projectId) throw new NotFoundError("Agent", `${projectId} ${kind}`);
    projects.rootOf(projectId);
  };
  const recordedOf = async (projectId: string, kind: AgentKind) => {
    if (kind === "bugMonitor") return bugMonitor.recordedId();
    return (await devAgents.recorded())[projectId] ?? null;
  };

  return {
    // sessions-live FR-103: the agents of each project the list holds, placed by a session of it, `projectId` as the
    // sessions name it, `targetId` as the agent routes take it.
    async listFor(list: SessionsResponse): Promise<Agent[]> {
      const disabled = await disabledAgentsOf(appSettings);
      const models = await agentModelsOf(appSettings);
      const monitorId = await bugMonitor.recordedId();
      const devAgentIds = await devAgents.recorded();
      const proposals = await pendingProposals();
      const recettes = await lastRecettes();
      const placed = list.projects.flatMap((p) => {
        const folder = list.sessions.find((s) => s.projectId === p.id && !s.isOutsideSelo)?.folder;
        return folder === undefined ? [] : [{ p, folder }];
      });
      const [monitorProject, ...targetIds] = projects.projectIdsHolding([bugMonitor.root, ...placed.map((x) => x.folder)]);
      const rows = await Promise.all(
        placed.map(async ({ p }, i) => {
          const targetId = targetIds[i] ?? null;
          if (targetId === null) return [];
          const agent = (kind: AgentKind, sessionId: string | null): Agent => ({
            projectId: p.id,
            targetId,
            kind,
            sessionId,
            isEnabled: isTaskKind(kind) || !(disabled[targetId] ?? []).includes(kind),
            model: modelIn(models, targetId, kind),
            pendingProposals: kind === "researcher" ? (proposals.get(targetId) ?? 0) : 0,
            lastRecette: kind === "qaTester" ? (recettes.get(targetId) ?? null) : null,
          });
          return [
            ...(targetId === monitorProject ? [agent("bugMonitor", monitorId)] : []),
            agent("devAgent", devAgentIds[targetId] ?? null),
            agent("researcher", null),
            agent("qaTester", null),
          ];
        }),
      );
      return rows.flat();
    },

    // `bug-monitor` BR-12, `dev-agent` BR-06: off, its session stopped and nothing sent nor started; on, started again:
    // its stopped session resumed, else a new one.
    async setEnabled(projectId: string, kind: AgentKind, isEnabled: boolean): Promise<void> {
      check(projectId, kind);
      await update((state) => {
        const others = (state[projectId] ?? []).filter((k) => k !== kind);
        const next = isEnabled ? others : [...others, kind];
        const rest = Object.fromEntries(Object.entries(state).filter(([id]) => id !== projectId));
        return next.length === 0 ? rest : { ...rest, [projectId]: next };
      });
      const sessionId = await recordedOf(projectId, kind);
      if (sessionId === null) {
        if (isEnabled && kind === "devAgent") await devAgents.open(projectId);
        if (isEnabled && kind === "bugMonitor") await bugMonitor.wake();
        return;
      }
      const session = (await sessions.list()).sessions.find((s) => s.id === sessionId);
      if (!isEnabled) {
        if (session?.canStop === true) await quietly(sessions.stop(sessionId));
        return;
      }
      if (session?.state === "stopped" && session.canReply) {
        // `bug-monitor` BR-02: the switch saved, the monitor left stopped while the listening is off.
        if (kind === "bugMonitor" && !(await bugMonitor.isListening())) throw new ConflictError(NOT_LISTENING, "« Moniteur de bugs : écoute des sessions » is off");
        const prompt = kind === "bugMonitor" ? bugMonitor.resumePrompt : devAgentResume.prompt;
        // A reply already on its way resumes it as well.
        const isSent = await sessions.reply(sessionId, { prompt, runId: session.runId }).then(
          () => true,
          (error: unknown) => {
            if (!(error instanceof ConflictError && error.code === "reply_in_progress")) throw error;
            return false;
          },
        );
        // `session` BR-60: the resume gave it the current address.
        if (isSent) await (kind === "bugMonitor" ? bugMonitor.apiUrlGiven() : devAgentResume.given(sessionId));
      }
    },

    // `settings` BR-12: saved alone, applied at the agent's next start or reset (`session` BR-50), never to its running session.
    async setModel(projectId: string, kind: AgentKind, model: AgentModel): Promise<void> {
      check(projectId, kind, true);
      await updateModels((state) => {
        const others = Object.fromEntries(Object.entries(state[projectId] ?? {}).filter(([k]) => k !== kind));
        const next = model === "default" ? others : { ...others, [kind]: model };
        const rest = Object.fromEntries(Object.entries(state).filter(([id]) => id !== projectId));
        return Object.keys(next).length === 0 ? rest : { ...rest, [projectId]: next };
      });
    },

    // sessions-live FR-103, `bug-monitor` BR-02: a click on the monitor's row, the recorded one, else one started.
    async openBugMonitor(projectId: string): Promise<{ sessionId: string }> {
      check(projectId, "bugMonitor");
      if (await isAgentDisabled(appSettings, projectId, "bugMonitor")) throw new AppError(409, "agent_disabled", "The bug monitor is switched off");
      return { sessionId: await bugMonitor.wake() };
    },

    // `bug-monitor` BR-12, `dev-agent` BR-06: a new session started, the old one archived (stopped first), never resumed;
    // the dev agent's new one started first, so that a failed start loses nothing; the bug monitor's once the old one is
    // forgotten, its events kept for the new one (BR-04), and only while listening (BR-02).
    async reset(projectId: string, kind: AgentKind): Promise<void> {
      check(projectId, kind);
      if (await isAgentDisabled(appSettings, projectId, kind)) throw new AppError(409, "agent_disabled", "The agent is disabled");
      if (!(await appSettings.isCliLaunch())) throw new ConflictError("cli_launch_off", "« Lancer les sessions en CLI » is off");
      const old = await recordedOf(projectId, kind);
      if (kind === "devAgent") {
        const replace = async () => {
          const next = await devAgents.replace(projectId, old);
          if (old === null) return;
          try {
            await nextTurn();
            await quietly(sessions.archive(old));
          } finally {
            // `dev-agent` BR-15: after the archive, so that a reply held meanwhile goes too; whatever stopped the archive, the
            // successor is the dev agent from now on.
            await replies.move(old, next);
          }
        };
        await (old === null ? replace() : whileReplaced(old, replace, replies.isReplying));
        return;
      }
      if (await bugMonitor.isListening()) assertTrusted(bugMonitor.root, "bug monitor");
      if (old !== null) {
        // A fresh start resets in the turn that read the tick's list: the run archived is the one of now.
        await nextTurn();
        await quietly(sessions.archive(old));
      }
      await bugMonitor.forget(old);
      if (await bugMonitor.isListening()) await bugMonitor.wake();
    },
  };
}

export type Agents = ReturnType<typeof createAgents>;
