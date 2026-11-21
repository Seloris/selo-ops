import { z } from "zod";
import { AppError, ConflictError, NotFoundError } from "../../shared/errors.js";
import { DEV_AGENT_REMINDER } from "../launches/launches.prompt.js";
import type { ProjectService } from "../projects/projects.service.js";
import type { AppSettingsRepository } from "../settings/settings.repository.js";
import { agentModelSchema, type AgentModel } from "../settings/settings.models.js";
import { AGENT_RESUME_TITLE, storeOf } from "./sessions.orchestrators.js";
import { agentKindSchema, type Agent, type AgentKind, type SessionsResponse } from "./sessions.schema.js";
import type { SessionService } from "./sessions.service.js";
import { isAwake, isSleeperKind, quietly, type SleeperKind } from "./sessions.sleepers.js";

// sessions-live FR-103, `bug-monitor` BR-12, `dev-agent` BR-06, `researcher` BR-02, `qa` BR-06: each project's agents,
// switched off, on and reset by the person.

const STATE = "disabledAgents";
// The agents switched off, by project id (`/v1/projects`' own); absent: on, so that an install from before runs as it did.
// The researcher and the qa-tester are asleep while never set instead (`sessions.sleepers.ts`).
const stateSchema = z.record(z.string(), z.array(agentKindSchema));
type DisabledAgents = z.infer<typeof stateSchema>;

export const disabledAgentsOf = async (appSettings: Pick<AppSettingsRepository, "read">): Promise<DisabledAgents> => stateSchema.safeParse(await appSettings.read(STATE)).data ?? {};
export const isAgentDisabled = async (appSettings: Pick<AppSettingsRepository, "read">, projectId: string | null, kind: AgentKind): Promise<boolean> => {
  if (projectId === null) return false;
  if (isSleeperKind(kind)) return !(await isAwake(appSettings, projectId, kind));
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
// `bug-monitor` BR-02, BR-12: « Moniteur de bugs » on, and its row's switch too.
export const isBugMonitorOn = async (appSettings: Pick<AppSettingsRepository, "read" | "isBugMonitor">, projectId: string | null): Promise<boolean> =>
  (await appSettings.isBugMonitor()) && !(await isAgentDisabled(appSettings, projectId, "bugMonitor"));

export function createAgents({
  appSettings,
  projects,
  sessions,
  bugMonitor,
  devAgents,
  sleepers,
  pendingProposals,
  lastRecettes,
}: {
  appSettings: Pick<AppSettingsRepository, "read" | "write" | "isCliLaunch">;
  projects: Pick<ProjectService, "projectIdsHolding" | "projectIdOf" | "rootOf">;
  sessions: Pick<SessionService, "list" | "stop" | "reply" | "archive">;
  bugMonitor: { root: string; recordedId: () => Promise<string | null>; forget: (old: string | null) => Promise<unknown>; resumePrompt: string };
  devAgents: { recorded: () => Promise<Record<string, string>>; open: (projectId: string) => Promise<unknown>; replace: (projectId: string, old: string | null) => Promise<unknown> };
  sleepers: {
    recorded: (kind: SleeperKind) => Promise<Record<string, string>>;
    wake: (projectId: string, kind: SleeperKind, prompt: null) => Promise<unknown>;
    sleep: (projectId: string, kind: SleeperKind) => Promise<unknown>;
    replace: (projectId: string, kind: SleeperKind) => Promise<unknown>;
  };
  // `researcher` BR-05: the proposals waiting, by project id.
  pendingProposals: () => Promise<Map<string, number>>;
  // sessions-live FR-132: each project's latest qa-tester recette.
  lastRecettes: () => Promise<Map<string, NonNullable<Agent["lastRecette"]>>>;
}) {
  const update = storeOf<DisabledAgents>(appSettings, STATE, stateSchema, {});
  const updateModels = storeOf<AgentModels>(appSettings, MODELS_STATE, modelsSchema, {});

  // The bug monitor belongs to Selo Ops' own project alone; the other agents to any project of the export.
  const check = (projectId: string, kind: AgentKind) => {
    if (kind === "bugMonitor" && projects.projectIdOf(bugMonitor.root) !== projectId) throw new NotFoundError("Agent", `${projectId} ${kind}`);
    projects.rootOf(projectId);
  };
  const recordedOf = async (projectId: string, kind: AgentKind) => {
    if (kind === "bugMonitor") return bugMonitor.recordedId();
    const recorded = kind === "devAgent" ? await devAgents.recorded() : await sleepers.recorded(kind);
    return recorded[projectId] ?? null;
  };

  return {
    // sessions-live FR-103: the agents of each project the list holds, placed by a session of it, `projectId` as the
    // sessions name it, `targetId` as the agent routes take it.
    async listFor(list: SessionsResponse): Promise<Agent[]> {
      const disabled = await disabledAgentsOf(appSettings);
      const models = await agentModelsOf(appSettings);
      const monitorId = await bugMonitor.recordedId();
      const devAgentIds = await devAgents.recorded();
      const researcherIds = await sleepers.recorded("researcher");
      const qaTesterIds = await sleepers.recorded("qaTester");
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
          const isOn = async (kind: AgentKind) => (isSleeperKind(kind) ? isAwake(appSettings, targetId, kind) : !(disabled[targetId] ?? []).includes(kind));
          const agent = async (kind: AgentKind, sessionId: string | null): Promise<Agent> => ({
            projectId: p.id,
            targetId,
            kind,
            sessionId,
            isEnabled: await isOn(kind),
            model: modelIn(models, targetId, kind),
            pendingProposals: kind === "researcher" ? (proposals.get(targetId) ?? 0) : 0,
            lastRecette: kind === "qaTester" ? (recettes.get(targetId) ?? null) : null,
          });
          return Promise.all([
            ...(targetId === monitorProject ? [agent("bugMonitor", monitorId)] : []),
            agent("devAgent", devAgentIds[targetId] ?? null),
            agent("researcher", researcherIds[targetId] ?? null),
            agent("qaTester", qaTesterIds[targetId] ?? null),
          ]);
        }),
      );
      return rows.flat();
    },

    // `bug-monitor` BR-12, `dev-agent` BR-06: off, its session stopped and nothing sent nor started; on, started again:
    // its stopped session resumed, else a new one (the bug monitor's on the watch's next tick). `researcher` BR-02: the
    // researcher and the qa-tester woken or put to sleep.
    async setEnabled(projectId: string, kind: AgentKind, isEnabled: boolean): Promise<void> {
      check(projectId, kind);
      if (isSleeperKind(kind)) {
        await (isEnabled ? sleepers.wake(projectId, kind, null) : sleepers.sleep(projectId, kind));
        return;
      }
      await update((state) => {
        const others = (state[projectId] ?? []).filter((k) => k !== kind);
        const next = isEnabled ? others : [...others, kind];
        const rest = Object.fromEntries(Object.entries(state).filter(([id]) => id !== projectId));
        return next.length === 0 ? rest : { ...rest, [projectId]: next };
      });
      const sessionId = await recordedOf(projectId, kind);
      if (sessionId === null) {
        if (isEnabled && kind === "devAgent") await devAgents.open(projectId);
        return;
      }
      const session = (await sessions.list()).sessions.find((s) => s.id === sessionId);
      if (!isEnabled) {
        if (session?.canStop === true) await quietly(sessions.stop(sessionId));
        return;
      }
      if (session?.state === "stopped" && session.canReply) {
        const prompt = kind === "bugMonitor" ? bugMonitor.resumePrompt : `${AGENT_RESUME_TITLE}${DEV_AGENT_REMINDER}`;
        // A reply already on its way resumes it as well.
        await sessions.reply(sessionId, { prompt, runId: session.runId }).catch((error: unknown) => {
          if (!(error instanceof ConflictError && error.code === "reply_in_progress")) throw error;
        });
      }
    },

    // `settings` BR-12: saved alone, applied at the agent's next start or reset (`session` BR-50), never to its running session.
    async setModel(projectId: string, kind: AgentKind, model: AgentModel): Promise<void> {
      check(projectId, kind);
      await updateModels((state) => {
        const others = Object.fromEntries(Object.entries(state[projectId] ?? {}).filter(([k]) => k !== kind));
        const next = model === "default" ? others : { ...others, [kind]: model };
        const rest = Object.fromEntries(Object.entries(state).filter(([id]) => id !== projectId));
        return Object.keys(next).length === 0 ? rest : { ...rest, [projectId]: next };
      });
    },

    // `bug-monitor` BR-12, `dev-agent` BR-06: a new session started (the bug monitor's on the watch's next tick), the old
    // one archived (stopped first), never resumed; the dev agent's, researcher's and qa-tester's new one started first, so
    // that a failed start loses nothing.
    async reset(projectId: string, kind: AgentKind): Promise<void> {
      check(projectId, kind);
      if (await isAgentDisabled(appSettings, projectId, kind)) throw new AppError(409, "agent_disabled", "The agent is disabled");
      if (!(await appSettings.isCliLaunch())) throw new ConflictError("cli_launch_off", "« Lancer les sessions en CLI » is off");
      const old = await recordedOf(projectId, kind);
      if (kind === "devAgent") await devAgents.replace(projectId, old);
      if (isSleeperKind(kind)) await sleepers.replace(projectId, kind);
      if (old !== null) await quietly(sessions.archive(old));
      if (kind === "bugMonitor") await bugMonitor.forget(old);
    },
  };
}

export type Agents = ReturnType<typeof createAgents>;
