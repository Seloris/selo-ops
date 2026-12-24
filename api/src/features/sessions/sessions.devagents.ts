import { z } from "zod";
import type { Clock } from "../../shared/clock.js";
import { AppError, BusinessRuleError, ConflictError } from "../../shared/errors.js";
import type { BugService } from "../bugs/bugs.service.js";
import { DEV_AGENT_REQUEST, DEV_AGENT_ROLE, devAgentNameOf, devExchangeOf, type DevAgentHandover } from "../launches/launches.prompt.js";
import type { SessionLauncher } from "../launches/launches.launcher.js";
import type { LaunchService } from "../launches/launches.service.js";
import type { ProjectService } from "../projects/projects.service.js";
import type { TestQueueService } from "../projects/projects.testqueue.js";
import type { PushService } from "../push/push.service.js";
import type { AppSettingsRepository } from "../settings/settings.repository.js";
import { disabledAgentsOf, isAgentDisabled } from "./sessions.agents.js";
import { keptSessionIdOf, legacyNameFixer, presenceOf, successorMover } from "./sessions.bugmonitor.js";
import { messageOf, storeOf, type OrchestratorEvents } from "./sessions.orchestrators.js";
import type { SessionLinkRepository, SessionNameRepository, SessionNoteRepository, SessionNextLaunchRepository, SessionOrchestratorRepository, SessionParentRepository } from "./sessions.repository.js";
import type { DevAgentWork, SessionsResponse } from "./sessions.schema.js";
import type { SessionService } from "./sessions.service.js";
import type { HeldTicket } from "../tickets/tickets.service.js";

// `dev-agent` BR-01 to BR-05: one « dev » orchestrator per project, started on the person's « Agent dev », kept for good.

const STATE = "devAgents";
// Each project's dev agent, by project id; `predecessors`: the sessions it went on from after a `/clear` (BR-05).
const stateSchema = z.record(z.string(), z.object({ sessionId: z.string(), predecessors: z.array(z.string()).default([]) }));
type DevAgentsState = z.infer<typeof stateSchema>;

// `session` BR-28, BR-41: the recorded dev agents, resumed open or closed, their events kept while closed.
export const devAgentIdsOf = async (appSettings: Pick<AppSettingsRepository, "read">): Promise<Set<string>> =>
  new Set(Object.values(await devAgentsByProjectOf(appSettings)));

// `dev-agent` BR-01: each project's recorded dev agent, by `/v1/projects` id.
export const devAgentsByProjectOf = async (appSettings: Pick<AppSettingsRepository, "read">): Promise<Record<string, string>> =>
  Object.fromEntries(Object.entries(stateSchema.safeParse(await appSettings.read(STATE)).data ?? {}).map(([projectId, a]) => [projectId, a.sessionId]));

// `session` BR-76: the recorded dev agent that went on from this session after a `/clear` (BR-05), null when none.
export const devAgentAfterOf = async (appSettings: Pick<AppSettingsRepository, "read">, predecessorId: string): Promise<string | null> =>
  Object.values(stateSchema.safeParse(await appSettings.read(STATE)).data ?? {}).find((a) => a.predecessors.includes(predecessorId))?.sessionId ?? null;

// `dev-agent` BR-06: the recorded dev agents whose row's switch is off.
export const disabledDevAgentIdsOf = async (appSettings: Pick<AppSettingsRepository, "read">): Promise<Set<string>> => {
  const disabled = await disabledAgentsOf(appSettings);
  const agents = stateSchema.safeParse(await appSettings.read(STATE)).data ?? {};
  return new Set(Object.entries(agents).flatMap(([projectId, a]) => ((disabled[projectId] ?? []).includes("devAgent") ? [a.sessionId] : [])));
};

export function createDevAgents({
  appSettings,
  projects,
  launches,
  launcher,
  links,
  names,
  notes,
  parents,
  orchestrators,
  nextLaunches,
  orchestratorEvents,
  bugs,
  notify,
  sessions,
  assertCheckoutFree,
  clock,
}: {
  appSettings: Pick<AppSettingsRepository, "read" | "write">;
  projects: Pick<ProjectService, "rootOf" | "launchTarget">;
  launches: Pick<LaunchService, "launch">;
  launcher: Pick<SessionLauncher, "currentSessionOf">;
  links: Pick<SessionLinkRepository, "list" | "saveMany">;
  names: Pick<SessionNameRepository, "list" | "save" | "remove">;
  notes: Pick<SessionNoteRepository, "list" | "save" | "remove">;
  parents: Pick<SessionParentRepository, "moveChildren">;
  orchestrators: Pick<SessionOrchestratorRepository, "save">;
  nextLaunches: Pick<SessionNextLaunchRepository, "save">;
  orchestratorEvents: Pick<OrchestratorEvents, "moveEvents" | "queueWork" | "queuedWorks" | "turnCuts" | "heldLaunches" | "forgetLaunches" | "apiUrlGiven" | "moveApiUrl" | "chainsOf">;
  bugs: Pick<BugService, "assertFixable">;
  // Its « Me notifier » switch, keyed by session id (sessions-live FR-42).
  notify: Pick<PushService, "moveNotify">;
  sessions: Pick<SessionService, "runlessRootOf" | "list" | "markedExchange">;
  assertCheckoutFree: TestQueueService["assertCheckoutFree"];
  clock: Clock;
}) {
  const update = storeOf<DevAgentsState>(appSettings, STATE, stateSchema, {});
  const toSuccessor = successorMover({ links, launcher, names, notes, parents });
  // One start at a time per project, whatever the watch: a second « Agent dev » meanwhile gets the same session.
  const starting = new Map<string, Promise<string>>();

  // `dev-agent` BR-01: « {project}/dev », the project named as the project list and the launch name it.
  const nameOf = (projectId: string, root = projects.rootOf(projectId)) => devAgentNameOf(projects.launchTarget(projectId, root).name);

  const start = async (projectId: string, handover?: DevAgentHandover): Promise<string> => {
    const root = projects.rootOf(projectId);
    const launched = await launches.launch(projectId, { folder: root, command: DEV_AGENT_REQUEST, title: DEV_AGENT_REQUEST, isAutoMode: true, isOrchestrator: true, name: nameOf(projectId, root) }, { isDevAgent: true, ...(handover === undefined ? {} : { handover }) });
    // shortcut: a dev agent that cannot be kept (`keptSessionIdOf`, as the bug monitor) is not recorded; it runs unrecorded
    // and the next « Agent dev » starts another; upgrade if seen.
    const sessionId = keptSessionIdOf(launched);
    if (sessionId === null) throw new AppError(502, "dev_agent_unnamed", "Claude Code started the dev agent without naming its session or its job");
    await update((state) => ({ ...state, [projectId]: { sessionId, predecessors: [] } }));
    // `session` BR-60: its launch prompt gave it the current address.
    await orchestratorEvents.apiUrlGiven(sessionId);
    return sessionId;
  };

  // One start in flight per project, shared by « Agent dev » and a reset.
  const startOnce = (projectId: string, handover?: DevAgentHandover): Promise<string> => {
    let pending = starting.get(projectId);
    if (pending === undefined) {
      pending = start(projectId, handover).finally(() => starting.delete(projectId));
      starting.set(projectId, pending);
    }
    return pending;
  };

  return {
    // `dev-agent` BR-02: the recorded one, else a new one; the launch refuses while the CLI mode is off.
    async open(projectId: string): Promise<{ sessionId: string }> {
      const recorded = (await update((state) => state))[projectId];
      if (recorded !== undefined) return { sessionId: recorded.sessionId };
      // BR-06: switched off, never started.
      if (await isAgentDisabled(appSettings, projectId, "devAgent")) throw new AppError(409, "agent_disabled", "The dev agent is switched off");
      return { sessionId: await startOnce(projectId) };
    },

    // BR-10, `workbench` FR-16, `bug-monitor` BR-17: an idea or a bug's fix handed to the project's dev agent, which starts it as
    // its child; a bug's fix once while its event waits unsent.
    async handOff(projectId: string, input: DevAgentWork): Promise<{ devAgentId: string }> {
      projects.rootOf(projectId);
      // BR-14: a work handed on from another project starts this one's dev agent when it has none, refused while it is off.
      const { originProjectId } = input;
      if (originProjectId !== undefined) {
        projects.rootOf(originProjectId);
        if (originProjectId === projectId) throw new BusinessRuleError("handoff_same_project", "A work is handed on to another project's dev agent");
        if (await isAgentDisabled(appSettings, projectId, "devAgent")) throw new AppError(409, "agent_disabled", "The dev agent is switched off");
      }
      // `session` BR-113: « Sur le checkout », said now rather than by the dev agent's own launch.
      if (input.launch?.checkout === true) await assertCheckoutFree(projects.rootOf(projectId));
      const bugId = input.origin?.kind === "bug" ? input.origin.key : null;
      if (bugId !== null) bugs.assertFixable(bugId, projectId);
      // A bug's fix refused below as already queued has started the dev agent all the same: kept, as one the person started.
      const devAgentId = (await devAgentsByProjectOf(appSettings))[projectId] ?? (originProjectId === undefined ? undefined : await startOnce(projectId));
      if (devAgentId === undefined) throw new ConflictError("no_dev_agent", "The project has no dev agent to hand the work to");
      const title = input.title?.trim() ?? "";
      await orchestratorEvents.queueWork(devAgentId, {
        request: title === "" ? input.request : `${title}: ${input.request}`,
        bugId,
        ...(input.ticketId === undefined ? {} : { ticketId: input.ticketId }),
        ...(input.attachments === undefined ? {} : { attachments: input.attachments }),
        ...(input.launch === undefined ? {} : { launch: input.launch }),
        ...(originProjectId === undefined ? {} : { originProjectId }),
        ...(input.folder === undefined ? {} : { folder: input.folder }),
      });
      // `sessions-live` FR-89, FR-183: the source's « Action suivante » handed; the work queued whatever the record does.
      if (input.source !== undefined) {
        try {
          await nextLaunches.save({ ...input.source, command: input.request, place: "new", launchedAt: clock.now() });
        } catch (error) {
          console.error("next action hand-off not recorded:", error instanceof Error ? error.message : error);
        }
      }
      return { devAgentId };
    },

    // `ticket` BR-15: the project's tickets whose work waits unsent behind what holds its dev agent's events (`session`
    // BR-42): its question waiting on the person, or the agent switched off, « En pause » (BR-06, BR-09) or its
    // turn cut (`session` BR-102); only its own dev agent's, a ticket handed on to another project's (BR-14) showing none. A launch held behind a session (`session`
    // BR-78), whatever the orchestrator, waits until it starts; its sheets free, a pause of that orchestrator keeps it, and
    // once given back, its question too. One held for an orchestrator archived, « Arrêtée » or gone never starts: no hold; a dev agent keeps its own.
    async heldTickets(projectId: string): Promise<Map<number, HeldTicket>> {
      const launches = (await orchestratorEvents.heldLaunches()).filter((l) => l.projectId === projectId);
      const byProject = await devAgentsByProjectOf(appSettings);
      const own = byProject[projectId];
      const ticketIds = (await orchestratorEvents.queuedWorks()).flatMap(([id, w]) => (id === own && w.originProjectId === undefined && w.ticketId != null ? [w.ticketId] : []));
      const held = new Map<number, HeldTicket>();
      if (launches.length === 0 && ticketIds.length === 0) return held;
      // shortcut: the whole sessions list for the agents' state, only while a ticket's work waits; upgrade if the board slows.
      const byId = new Map((await sessions.list()).sessions.map((s) => [s.id, s]));
      const disabledIds = await disabledDevAgentIdsOf(appSettings);
      const cuts = await orchestratorEvents.turnCuts();
      const isCut = (id: string) => cuts.has(id) && cuts.get(id) === byId.get(id)?.runId;
      const devAgentIds = new Set(Object.values(byProject));
      const holdOf = (id: string) => (disabledIds.has(id) || byId.get(id)?.isStopped === true || isCut(id) ? "agent_paused" : byId.get(id)?.state === "awaiting-answer" ? "agent_question" : null);
      const ownHold = own === undefined ? null : holdOf(own);
      if (ownHold !== null) for (const ticketId of ticketIds) held.set(ticketId, { stall: ownHold, isLaunch: false, behind: null, at: null });
      for (const { ticketId, behind, orchestratorId, at, isGivenBack } of launches) {
        if (orchestratorId !== null && !devAgentIds.has(orchestratorId)) {
          const orchestrator = byId.get(orchestratorId);
          if (orchestrator === undefined || orchestrator.isArchived || orchestrator.isStopped) continue;
        }
        const isPaused = orchestratorId !== null && (disabledIds.has(orchestratorId) || byId.get(orchestratorId)?.isStopped === true);
        const hold = behind !== null || orchestratorId === null ? null : isGivenBack ? holdOf(orchestratorId) : isPaused ? "agent_paused" : null;
        held.set(ticketId, { stall: hold ?? "queued", isLaunch: true, behind: behind === null ? null : { sessionId: behind, name: byId.get(behind)?.name ?? null }, at });
      }
      return held;
    },

    // `ticket` BR-29: the held launches of these tickets forgotten.
    forgetLaunches: (projectId: string, ticketIds: number[]): Promise<void> => orchestratorEvents.forgetLaunches(projectId, ticketIds),

    // sessions-live FR-103: each project's recorded dev agent.
    recorded: async (): Promise<Record<string, string>> => Object.fromEntries(Object.entries(await update((state) => state)).map(([projectId, a]) => [projectId, a.sessionId])),

    // BR-06: a new dev agent recorded in place of `old` (archived by the caller after), with its children, events and
    // « Me notifier »; BR-15: the old one's open children and chained works in its first request.
    async replace(projectId: string, old: string | null): Promise<string> {
      if (old === null) return startOnce(projectId);
      const children = (await sessions.list()).sessions
        .filter((s) => s.parentId === old && !s.isArchived && !s.isClosed)
        .map((s) => ({ sessionId: s.id, name: s.name, state: s.state, request: s.request || null }));
      const chained = await orchestratorEvents.chainsOf(old);
      // Its transcript gone or unreadable costs the hand-over its exchange, never the start.
      const said = await sessions.markedExchange(old).catch(() => null);
      const exchange = said === null ? [] : devExchangeOf(said.messages, said.marks);
      const isEmpty = children.length === 0 && chained.length === 0 && exchange.length === 0;
      const next = await startOnce(projectId, isEmpty ? undefined : { from: old, children, chained, ...(exchange.length === 0 ? {} : { exchange }) });
      await parents.moveChildren(old, next);
      await orchestratorEvents.moveEvents(old, next);
      await notify.moveNotify(old, next);
      return next;
    },

    // On the watch's tick, before the orchestrators' events, so that these go to a successor and stay while it is closed.
    watch() {
      const presences = new Map<string, ReturnType<typeof presenceOf>>();
      const fixLegacyName = legacyNameFixer(names, clock);
      const presenceFor = (projectId: string) => presences.get(projectId) ?? presences.set(projectId, presenceOf(clock)).get(projectId)!;

      // `dev-agent` BR-05: the successor becomes the project's dev agent, an orchestrator with the predecessor's events;
      // the state written last, so that a failure is tried again on the next tick.
      const follow = async (projectId: string, current: string, predecessors: string[]) => {
        const next = await toSuccessor(current, predecessors);
        if (next === null) return;
        await orchestrators.save({ sessionId: next, request: DEV_AGENT_REQUEST, launchedAt: clock.now() });
        await orchestratorEvents.moveEvents(current, next);
        await orchestratorEvents.moveApiUrl(current, next);
        await notify.moveNotify(current, next);
        await update((state) => {
          const agent = state[projectId];
          return agent?.sessionId === current ? { ...state, [projectId]: { sessionId: next, predecessors: [...agent.predecessors, current] } } : state;
        });
        presenceFor(projectId).reset(true);
      };

      return {
        async tick(list: SessionsResponse): Promise<void> {
          // A failure never costs the tick its other work.
          try {
            for (const [projectId, agent] of Object.entries(await update((state) => state))) {
              await follow(projectId, agent.sessionId, agent.predecessors).catch((error: unknown) => console.error("dev agent successor not recorded:", messageOf(error)));
              await fixLegacyName(agent.sessionId, DEV_AGENT_ROLE, () => nameOf(projectId)).catch((error: unknown) => console.error("dev agent not renamed:", messageOf(error)));
            }
            // `dev-agent` BR-02: forgotten once the person archived it or once missing two reads in a row with no successor.
            await update((state) =>
              Object.fromEntries(
                Object.entries(state).filter(([projectId, { sessionId }]) => {
                  const found = list.sessions.find((s) => s.id === sessionId);
                  const isForgotten = presenceFor(projectId).isForgotten(found, found === undefined && sessions.runlessRootOf(sessionId) !== null);
                  // The next dev agent of that project counts its own missing reads.
                  if (isForgotten) presences.delete(projectId);
                  return !isForgotten;
                }),
              ),
            );
          } catch (error) {
            console.error("dev agents failed:", messageOf(error));
          }
        },
      };
    },
  };
}

export type DevAgents = ReturnType<typeof createDevAgents>;
