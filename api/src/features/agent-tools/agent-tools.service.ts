import { z } from "zod";
import { AppError, ConflictError } from "../../shared/errors.js";
import type { LaunchService } from "../launches/launches.service.js";
import type { ProjectService } from "../projects/projects.service.js";
import type { QuestionService } from "../questions/questions.service.js";
import { devAgentAfterOf } from "../sessions/sessions.devagents.js";
import type { DevAgents } from "../sessions/sessions.devagents.js";
import type { OrchestratorEvents } from "../sessions/sessions.orchestrators.js";
import type { ReplyQueue } from "../sessions/sessions.queue.js";
import type { SessionOrchestratorRepository } from "../sessions/sessions.repository.js";
import type { Session } from "../sessions/sessions.schema.js";
import type { SessionService } from "../sessions/sessions.service.js";
import type { AppSettingsRepository } from "../settings/settings.repository.js";
import { AGENT_TOOLS, type AgentTool, type AnswerWait, type HandOff, type LaunchChild, type ReplyChild } from "./agent-tools.schema.js";

// `session` BR-41, BR-76: a session that asks for its tools as it starts may be ahead of its launch's record.
export const CATALOGUE_WAIT_MS = 10_000;

const CATALOGUE: AgentTool[] = AGENT_TOOLS.map(({ name, description, method, input }) => ({
  name,
  description,
  inputSchema: z.toJSONSchema(input, { io: "input", unrepresentable: "any" }) as Record<string, unknown>,
  method,
  path: `/v1/agent-tools/${name}`,
}));

const DONE = { isDone: true } as const;

export function createAgentToolService({
  appSettings,
  orchestrators,
  sessions,
  replyQueue,
  launches,
  projects,
  orchestratorEvents,
  devAgents,
  questions,
}: {
  appSettings: Pick<AppSettingsRepository, "read">;
  orchestrators: Pick<SessionOrchestratorRepository, "list">;
  sessions: Pick<SessionService, "list" | "shown" | "answerWait">;
  replyQueue: Pick<ReplyQueue, "reply">;
  launches: Pick<LaunchService, "launch" | "settled">;
  projects: Pick<ProjectService, "list">;
  orchestratorEvents: Pick<OrchestratorEvents, "chain">;
  devAgents: Pick<DevAgents, "handOff">;
  questions: Pick<QuestionService, "research">;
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
  // BR-38, BR-76: only the caller's own children, not archived.
  const childOf = async (caller: string, childId: string): Promise<Session> => {
    const child = (await sessions.list()).sessions.find((s) => s.id === childId);
    if (child === undefined || child.parentId !== caller || child.isArchived) throw new AppError(403, "not_your_child", "The session named is not an open child of the caller");
    return child;
  };

  return {
    async catalogue(callerId: string | undefined): Promise<{ tools: AgentTool[] }> {
      let caller = await orchestratorOf(callerId);
      if (caller === null && callerId) {
        await launches.settled(CATALOGUE_WAIT_MS);
        caller = await orchestratorOf(callerId);
      }
      return { tools: caller === null ? [] : CATALOGUE };
    },

    async listChildren(callerId: string | undefined) {
      const caller = await callerOf(callerId);
      // `session` BR-64: as GET /v1/sessions shows them, the older archived ones left out.
      const { sessions: shown } = await sessions.shown(await sessions.list());
      return {
        children: shown
          .filter((s) => s.parentId === caller)
          .map(({ id, name, request, folder, state, runId, isArchived, question, recap, waits, canReply }) => ({ id, name, request, folder, state, runId, isArchived, question, recap, waits, canReply })),
      };
    },

    async listProjects(callerId: string | undefined) {
      await callerOf(callerId);
      return { projects: projects.list().projects.map(({ id, root, worktrees }) => ({ id, root, worktrees: worktrees.map((w) => ({ root: w.root, branch: w.branch })) })) };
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

    async chainAfter(callerId: string | undefined, { afterSessionId, work }: { afterSessionId: string; work: string }) {
      const caller = await callerOf(callerId);
      await childOf(caller, afterSessionId);
      await orchestratorEvents.chain(caller, afterSessionId, work);
      return DONE;
    },

    async handOff(callerId: string | undefined, { projectId, ...work }: HandOff) {
      await callerOf(callerId);
      return devAgents.handOff(projectId, work);
    },

    async askResearch(callerId: string | undefined, { projectId, text }: { projectId: string; text: string }) {
      await callerOf(callerId);
      return questions.research(projectId, { text });
    },
  };
}

export type AgentToolService = ReturnType<typeof createAgentToolService>;
