import { z } from "zod";
import { AppError, ConflictError } from "../../shared/errors.js";
import type { LaunchService } from "../launches/launches.service.js";
import type { CleanupService } from "../projects/projects.cleanup.js";
import type { LandService } from "../projects/projects.land.js";
import { DEFAULT_BASE_BRANCH } from "../projects/projects.manifest.js";
import type { ProjectService } from "../projects/projects.service.js";
import type { QuestionService } from "../questions/questions.service.js";
import { devAgentAfterOf, devAgentsByProjectOf } from "../sessions/sessions.devagents.js";
import type { DevAgents } from "../sessions/sessions.devagents.js";
import { cut, heldArgsOf, heldIdOf, type HeldWork, type OrchestratorEvents } from "../sessions/sessions.orchestrators.js";
import type { ReplyQueue } from "../sessions/sessions.queue.js";
import type { SessionOrchestratorRepository, SessionParentRepository } from "../sessions/sessions.repository.js";
import type { Session } from "../sessions/sessions.schema.js";
import { worktreeNameOf, type SessionService } from "../sessions/sessions.service.js";
import type { AppSettingsRepository } from "../settings/settings.repository.js";
import type { StoredTicket, TicketView } from "../tickets/tickets.schema.js";
import { FICHE_OF, type TicketService } from "../tickets/tickets.service.js";
import {
  AGENT_TOOLS,
  ALWAYS_LOADED_TOOLS,
  CHILDREN_PAGE,
  DEV_AGENT_TOOLS,
  SESSIONS_PAGE,
  type AgentTool,
  type AnswerWait,
  type ChainAfter,
  type CreateTicket,
  type HandOff,
  type Held,
  type Land,
  type LaunchChild,
  type LaunchTicket,
  type ListChildren,
  type ListSessions,
  type ListTickets,
  type ReadConversation,
  type ReplyChild,
  type UpdateTicket,
} from "./agent-tools.schema.js";

// `session` BR-41, BR-76: a session that asks for its tools as it starts may be ahead of its launch's record.
export const CATALOGUE_WAIT_MS = 10_000;

const CATALOGUE: AgentTool[] = AGENT_TOOLS.map(({ name, description, method, input }) => ({
  name,
  description,
  inputSchema: z.toJSONSchema(input, { io: "input", unrepresentable: "any" }) as Record<string, unknown>,
  method,
  path: `/v1/agent-tools/${name}`,
  isAlwaysLoaded: ALWAYS_LOADED_TOOLS.includes(name),
}));
// `ticket` BR-22, `dev-agent` BR-17, BR-18: the ticket, merge and sessions tools to a project's dev agent alone.
const ORCHESTRATOR_CATALOGUE = CATALOGUE.filter((t) => !(DEV_AGENT_TOOLS as readonly string[]).includes(t.name));
// `ticket` BR-22: what list_tickets gives unless it names the statuses it wants.
const OPEN_STATUSES = ["new", "accepted", "framing", "building", "review"];

const DONE = { isDone: true } as const;
// `session` BR-76: a child's request and recap, cut short in the list.
const CHILD_TEXT_MAX = 300;
// `ticket` BR-22: what a ticket written answers, the agent having just given the rest.
const answerOf = ({ id, status, title, stall }: TicketView) => ({ id, status, title, stall });

// `session` BR-58: a session ended in « Job done » or « Tour terminé ».
const isEnded = (s: Session) => s.state === "job-done" || s.state === "turn-ended";
const isMergedBy = (s: Session, landing: Session) => landing.landingWorks.some((w) => isMergedWorkOf(w, s));
const isMergedWorkOf = (w: Session["landingWorks"][number], s: Session) => w.step === "merged" && (w.sessionId === s.id || w.worktree === worktreeNameOf(s.folder));
// `session` BR-58, as web's `mergedSessionsOf`: the landings ended so, and the works landed by one that had ended (`hasEnded`:
// stopped or archived since or not) whose worktree reads « Mergé » (BR-63), each ended itself, neither archived nor pinned
// (a dev agent and the bug monitor always pinned), the works first;
// `session` BR-110: none whose launched guided review an archive would drop.
export function mergedSessionsOf(sessions: readonly Session[], pinnedIds: ReadonlySet<string>): Session[] {
  const byId = new Map(sessions.map((s) => [s.id, s]));
  const isMerged = (s: Session) => {
    if (s.isLanding) return isEnded(s);
    const landing = s.landedBy === null ? undefined : byId.get(s.landedBy);
    return landing !== undefined && s.landingEntry === null && landing.isLanding && landing.hasEnded && isMergedBy(s, landing);
  };
  const isUnderReview = (s: Session) => s.launchedReview !== null && s.launchedReview.state !== "sent";
  const merged = sessions.filter((s) => isMerged(s) && isEnded(s) && !isUnderReview(s) && !s.isArchived && !s.isDevAgent && !s.isBugMonitor && !pinnedIds.has(s.id));
  return [...merged.filter((s) => !s.isLanding), ...merged.filter((s) => s.isLanding)];
}
// `session` BR-119: those Selo Ops archives by itself: a landing only once every work it lands is merged, no orchestrator
// (its children's events still reach it, BR-40) nor a session with another work not merged (BR-117) or a question; one the
// person wrote to since its merge only once they consulted that run (`consultedRuns`, session id → run id).
export function autoArchivedOf(sessions: readonly Session[], pinnedIds: ReadonlySet<string>, consultedRuns: ReadonlyMap<string, string>): Session[] {
  const byId = new Map(sessions.map((s) => [s.id, s]));
  // Its run's last prompt before the commit that merged it. No time known for that commit: as if written to since.
  const isUntouchedSinceMerge = (s: Session) => {
    const works = s.isLanding ? s.landingWorks : (byId.get(s.landedBy ?? "")?.landingWorks ?? []).filter((w) => isMergedWorkOf(w, s));
    const mergedAt = Math.max(...works.map((w) => (w.commit?.at == null ? -Infinity : Date.parse(w.commit.at))));
    const run = s.runs.at(-1);
    return run !== undefined && [run.since, ...(run.usage?.prompts ?? []).flatMap((p) => p.at ?? [])].every((at) => Date.parse(at) <= mergedAt);
  };
  return mergedSessionsOf(sessions, pinnedIds).filter(
    (s) => (consultedRuns.get(s.id) === s.runId || isUntouchedSinceMerge(s)) && !s.isOrchestrator && s.pendingWork === null && s.question === null && (!s.isLanding || (s.landingWorks.length > 0 && s.landingWorks.every((w) => w.step === "merged"))),
  );
}

// `session` BR-81: a held launch's name, read from the `launch_child {arguments}` the launches hold; null when unreadable.
const launchNameOf = (work: string): string | null => {
  const args = heldArgsOf(work);
  return typeof args?.name === "string" && args.name !== "" ? args.name : typeof args?.title === "string" ? args.title : null;
};

export function createAgentToolService({
  appSettings,
  orchestrators,
  parents,
  sessions,
  replyQueue,
  launches,
  projects,
  orchestratorEvents,
  devAgents,
  questions,
  tickets,
  land,
  removeLanding,
  cleanup,
  pinnedIds,
  seloOpsProjectId,
}: {
  appSettings: Pick<AppSettingsRepository, "read">;
  orchestrators: Pick<SessionOrchestratorRepository, "list">;
  parents: Pick<SessionParentRepository, "list">;
  sessions: Pick<SessionService, "list" | "answerWait" | "archive" | "conversation">;
  replyQueue: Pick<ReplyQueue, "reply">;
  launches: Pick<LaunchService, "launch" | "settled">;
  projects: Pick<ProjectService, "list" | "projectIdsHolding" | "rootOf">;
  removeLanding: (projectId: string, worktree: string) => Promise<void>;
  orchestratorEvents: Pick<OrchestratorEvents, "chain" | "chainsOf" | "drop">;
  devAgents: Pick<DevAgents, "handOff">;
  questions: Pick<QuestionService, "research">;
  tickets: Pick<TicketService, "list" | "create" | "update" | "launch" | "remove" | "research" | "move" | "stored">;
  land: Pick<LandService, "landings" | "launchLanding" | "launchTrain">;
  cleanup: Pick<CleanupService, "preview" | "clean">;
  // sessions-live FR-42: the sessions the person pinned.
  pinnedIds: () => Promise<ReadonlySet<string>>;
  // `dev-agent` BR-19: the project whose checkout this API runs from, null while the export lists none.
  seloOpsProjectId: () => string | null;
}) {
  // BR-76: the recorded orchestrator the caller is, a dev agent's predecessor standing for it (`dev-agent` BR-05), else null.
  // Predecessors first: a predecessor's own record stays after a /clear, and its children moved to the current dev agent.
  const orchestratorOf = async (callerId: string | undefined): Promise<string | null> => {
    if (callerId === undefined || callerId === "") return null;
    const isRecorded = (await orchestrators.list()).some((o) => o.sessionId === callerId);
    return (await devAgentAfterOf(appSettings, callerId)) ?? (isRecorded ? callerId : null);
  };
  const callerOf = async (callerId: string | undefined): Promise<string> => {
    const caller = await orchestratorOf(callerId);
    if (caller === null) throw new AppError(403, "not_orchestrator", "Only an orchestrator gets Selo Ops' tools");
    return caller;
  };
  // `ticket` BR-22: the project whose recorded dev agent the caller is, a predecessor standing for it (`dev-agent` BR-05), else null.
  const devProjectOf = async (callerId: string | undefined): Promise<string | null> => {
    if (callerId === undefined || callerId === "") return null;
    const current = (await devAgentAfterOf(appSettings, callerId)) ?? callerId;
    return Object.entries(await devAgentsByProjectOf(appSettings)).find(([, sessionId]) => sessionId === current)?.[0] ?? null;
  };
  const projectOf = async (callerId: string | undefined): Promise<string> => {
    const projectId = await devProjectOf(callerId);
    if (projectId === null) throw new AppError(403, "not_dev_agent", "Only a project's dev agent gets the ticket, merge and sessions tools");
    return projectId;
  };
  // All the folders in one call: each call reads the whole export, and one per session blocked the API for minutes.
  const heldSessions = async () => {
    const { sessions: all } = await sessions.list();
    const holders = projects.projectIdsHolding(all.map((s) => s.folder));
    return all.map((session, i) => ({ session, projectId: holders[i] ?? null }));
  };
  const sessionsOf = async (projectId: string): Promise<Session[]> => (await heldSessions()).filter((h) => h.projectId === projectId).map((h) => h.session);
  // `dev-agent` BR-18, BR-19: its own project's sessions, every listed project's for Selo Ops' own.
  const canReadSession = async (devProjectId: string, sessionId: string): Promise<boolean> => {
    const holder = (await heldSessions()).find((h) => h.session.id === sessionId)?.projectId ?? null;
    return holder !== null && (holder === devProjectId || devProjectId === seloOpsProjectId());
  };
  // BR-38, BR-76: only the caller's own children, not archived.
  const childOf = async (caller: string, childId: string): Promise<Session> => {
    const child = (await sessions.list()).sessions.find((s) => s.id === childId);
    if (child === undefined || child.parentId !== caller || child.isArchived) throw new AppError(403, "not_your_child", "The session named is not an open child of the caller");
    return child;
  };
  // BR-81: the works held for the caller, each with what it waits on.
  const heldOf = (chains: HeldWork[], all: readonly Session[]): Held[] =>
    chains.map((c) =>
      c.touches === undefined
        ? { heldId: heldIdOf(c), kind: "chained", childId: c.afterSessionId, work: c.work, at: c.at ?? null }
        : { heldId: heldIdOf(c), kind: "queued", behindSessionId: c.afterSessionId, behindName: all.find((s) => s.id === c.afterSessionId)?.name ?? null, name: launchNameOf(c.work), touches: c.touches, at: c.at ?? null },
    );

  return {
    async catalogue(callerId: string | undefined): Promise<{ tools: AgentTool[] }> {
      let caller = await orchestratorOf(callerId);
      if (caller === null && callerId) {
        await launches.settled(CATALOGUE_WAIT_MS);
        caller = await orchestratorOf(callerId);
      }
      if (caller === null) return { tools: [] };
      return { tools: (await devProjectOf(callerId)) === null ? ORCHESTRATOR_CATALOGUE : CATALOGUE };
    },

    // `session` BR-76: its open children, or a page of its archived ones, however old.
    async listChildren(callerId: string | undefined, { archivedOffset }: ListChildren = {}) {
      const caller = await callerOf(callerId);
      const { sessions: all } = await sessions.list();
      const own = all.filter((s) => s.parentId === caller);
      const archived = own.filter((s) => s.isArchived).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      const listed = archivedOffset === undefined ? own.filter((s) => !s.isArchived) : archived.slice(archivedOffset, archivedOffset + CHILDREN_PAGE);
      return {
        children: listed.map(({ id, name, request, folder, state, runId, isArchived, question, recap, waits, canReply }) => ({ id, name, request: cut(request, CHILD_TEXT_MAX), folder, state, runId, isArchived, question, recap: recap === null ? null : cut(recap, CHILD_TEXT_MAX), waits, canReply })),
        archivedCount: archived.length,
        held: heldOf(await orchestratorEvents.chainsOf(caller), all),
      };
    },

    async listProjects(callerId: string | undefined) {
      await callerOf(callerId);
      return { projects: projects.list().projects.map(({ id, root, baseBranch, worktrees }) => ({ id, root, baseBranch: baseBranch ?? DEFAULT_BASE_BRANCH, worktrees: worktrees.map((w) => ({ root: w.root, branch: w.branch })) })) };
    },

    // BR-38: the parent is the caller, never the call's.
    async launchChild(callerId: string | undefined, { projectId, ...input }: LaunchChild) {
      const caller = await callerOf(callerId);
      return launches.launch(projectId, { ...input, parentSessionId: caller });
    },

    // `session` BR-28: on the run the caller read, refused run_changed by the reply once the child moved on.
    async replyChild(callerId: string | undefined, { childId, runId, prompt, attachments }: ReplyChild) {
      await childOf(await callerOf(callerId), childId);
      await replyQueue.reply(childId, { prompt, runId, ...(attachments === undefined ? {} : { attachments }) });
      return DONE;
    },

    // `session` BR-33: the wait the caller read, still waiting.
    async answerWait(callerId: string | undefined, { childId, stamp, answers, behavior, message }: AnswerWait) {
      const child = await childOf(await callerOf(callerId), childId);
      const wait = child.waits.find((w) => w.stamp === stamp && w.isWaiting);
      if (wait === undefined) throw new ConflictError("wait_changed", "The wait named no longer waits");
      if (answers !== undefined && wait.kind === "question") sessions.answerWait(childId, stamp, { answers });
      else if (behavior !== undefined && wait.kind !== "question") sessions.answerWait(childId, stamp, { behavior, ...(message === undefined ? {} : { message }) });
      else throw new AppError(400, "answer_kind_mismatch", `The wait is a ${wait.kind}`);
      return DONE;
    },

    async chainAfter(callerId: string | undefined, { childId, afterSessionId, work }: ChainAfter) {
      const caller = await callerOf(callerId);
      const child = await childOf(caller, childId ?? afterSessionId ?? "");
      await orchestratorEvents.chain(caller, child.id, work);
      return DONE;
    },

    // `session` BR-81: forgotten for good, never given back.
    async dropHeld(callerId: string | undefined, { heldId }: { heldId: string }) {
      await orchestratorEvents.drop(await callerOf(callerId), heldId);
      return DONE;
    },

    // `session` BR-81, `dev-agent` BR-18: the free session attached to the caller (BR-43), and to a dev agent any session of
    // its project, whoever started it, archived or not (BR-19: of every project to Selo Ops' own); any other refused.
    async readConversation(callerId: string | undefined, { childId, before, from }: ReadConversation) {
      const caller = await callerOf(callerId);
      if (!(await parents.list()).some((p) => p.sessionId === childId && p.parentId === caller && p.how === "embedded")) {
        const projectId = await devProjectOf(callerId);
        if (projectId === null || !(await canReadSession(projectId, childId))) throw new AppError(403, "not_your_child", "The session named is neither the free session attached to the caller nor a session its dev agent may read");
      }
      return sessions.conversation(childId, { ...(before === undefined ? {} : { before }), ...(from === undefined ? {} : { from }) });
    },

    // `dev-agent` BR-18, BR-19: a page of the sessions read_conversation reads, one project at a time.
    async listSessions(callerId: string | undefined, { projectId, offset = 0 }: ListSessions) {
      const own = await projectOf(callerId);
      if (projectId !== undefined && projectId !== own) {
        if (own !== seloOpsProjectId()) throw new AppError(403, "not_your_project", "Only the dev agent of Selo Ops' own project lists another project's sessions");
        projects.rootOf(projectId);
      }
      const all = (await sessionsOf(projectId ?? own)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      return {
        total: all.length,
        sessions: all.slice(offset, offset + SESSIONS_PAGE).map(({ id, title, state, folder, isArchived, isResearch, parentId, updatedAt }) => ({ id, title, state, folder, isArchived, isResearch, parentId, updatedAt })),
      };
    },

    async handOff(callerId: string | undefined, { projectId, ...work }: HandOff) {
      await callerOf(callerId);
      return devAgents.handOff(projectId, work);
    },

    async askResearch(callerId: string | undefined, { projectId, text }: { projectId: string; text: string }) {
      await callerOf(callerId);
      return questions.research(projectId, { text });
    },

    async listTickets(callerId: string | undefined, { status }: ListTickets) {
      const wanted: readonly string[] = status ?? OPEN_STATUSES;
      const { tickets: all } = await tickets.list(await projectOf(callerId));
      return {
        tickets: all
          .filter((t) => wanted.includes(t.status))
          .map(({ id, type, status: s, title, fields, estimate, dueDate, stall, handedAt, sessionId }) => ({ id, type, status: s, title, fields, size: estimate?.size ?? null, dueDate: dueDate ?? null, stall, handedAt, sessionId })),
      };
    },

    // `ticket` BR-22: only its type's fiche texts, as update_ticket (the person's route keeps its own rule).
    async createTicket(callerId: string | undefined, input: CreateTicket) {
      const projectId = await projectOf(callerId);
      if (Object.keys(input.fields ?? {}).some((k) => !FICHE_OF[input.type].includes(k))) throw new AppError(400, "field_outside_fiche", `A ${input.type} ticket has no such field`);
      return answerOf(await tickets.create(projectId, { ...input, intake: "manual" }));
    },

    // `ticket` BR-23: a status moved as the person's drag or menu does (BR-29), without the question, a move it refuses
    // refused with its reason; the fiche's texts checked against the type the ticket ends with (an idea accepted out of
    // triage becoming a dev, BR-17), as read in the write, before any move.
    async updateTicket(callerId: string | undefined, { ticketId, status, ...patch }: UpdateTicket) {
      const projectId = await projectOf(callerId);
      const check = (t: StoredTicket) => {
        const type = patch.type ?? (t.type === "idea" && t.status === "new" && status === "accepted" ? "dev" : t.type);
        if (Object.keys(patch.fields ?? {}).some((k) => !FICHE_OF[type].includes(k))) throw new AppError(400, "field_outside_fiche", `A ${type} ticket has no such field`);
      };
      if (status === undefined) return answerOf(await tickets.update(projectId, ticketId, patch, undefined, check));
      check(tickets.stored(projectId, ticketId));
      const moved = await tickets.move(projectId, ticketId, { status }, true);
      return answerOf(Object.keys(patch).length === 0 ? moved : await tickets.update(projectId, ticketId, patch, undefined, check));
    },

    // `ticket` BR-13, BR-23: as DELETE /v1/projects/{id}/tickets/{ticketId}.
    async deleteTicket(callerId: string | undefined, { ticketId }: { ticketId: number }) {
      tickets.remove(await projectOf(callerId), ticketId);
      return DONE;
    },

    // `ticket` BR-10: as POST /v1/projects/{id}/tickets/{ticketId}/research.
    async researchTicket(callerId: string | undefined, { ticketId }: { ticketId: number }) {
      return tickets.research(await projectOf(callerId), ticketId);
    },

    async launchTicket(callerId: string | undefined, { ticketId, launch }: LaunchTicket) {
      const { ticket, handedToProjectId } = await tickets.launch(await projectOf(callerId), ticketId, launch);
      return { ...answerOf(ticket), handedToProjectId };
    },

    // `dev-agent` BR-17: the Dashboard Projet's « File de merge », each entry with the ticket whose work it holds.
    async listLandings(callerId: string | undefined) {
      const projectId = await projectOf(callerId);
      const view = await land.landings(projectId);
      const held = (await tickets.list(projectId).catch(() => null))?.tickets ?? [];
      return {
        ...view,
        entries: view.entries.map((e) => ({ ...e, files: undefined, body: undefined, ticketId: held.find((t) => t.landingWorktree === e.worktree && t.landingProjectId === null)?.id ?? null })),
        mergedSessionCount: mergedSessionsOf(await sessionsOf(projectId), await pinnedIds()).length,
      };
    },

    // `workbench` FR-11, FR-35: one worktree its landing, several a release train, with their refusals.
    async land(callerId: string | undefined, { worktrees, isQuotaOverride }: Land) {
      const projectId = await projectOf(callerId);
      const [only] = worktrees;
      return worktrees.length === 1 && only !== undefined ? land.launchLanding(projectId, only, isQuotaOverride) : land.launchTrain(projectId, worktrees, isQuotaOverride);
    },

    // `workbench` FR-07, `project` BR-07.
    async removeLanding(callerId: string | undefined, { worktree }: { worktree: string }) {
      await removeLanding(await projectOf(callerId), worktree);
      return DONE;
    },

    // `session` BR-58: each archived as « Archiver » archives it, the works before their landings; a failure named, the
    // others still archived, so that the answer says what was done.
    async archiveMergedSessions(callerId: string | undefined) {
      const projectId = await projectOf(callerId);
      const merged = mergedSessionsOf(await sessionsOf(projectId), await pinnedIds());
      const archived: string[] = [];
      const failed: { id: string; reason: string }[] = [];
      for (const s of merged) {
        try {
          await sessions.archive(s.id);
          archived.push(s.id);
        } catch (error) {
          failed.push({ id: s.id, reason: error instanceof AppError ? error.code : error instanceof Error ? error.message : String(error) });
        }
      }
      return { archived, failed };
    },

    // `workbench` FR-59: without names the cleanup's preview, with them its removal.
    async cleanWorktrees(callerId: string | undefined, { worktrees }: { worktrees?: string[] | undefined }) {
      const projectId = await projectOf(callerId);
      return worktrees === undefined ? cleanup.preview(projectId) : cleanup.clean(projectId, worktrees);
    },
  };
}

export type AgentToolService = ReturnType<typeof createAgentToolService>;
