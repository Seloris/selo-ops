import { z } from "zod";
import { problemDetailsSchema } from "../../shared/errors.js";
import { registry } from "../../shared/openapi.js";
import { BUG_ID_PATTERN } from "../bugs/bugs.schema.js";
import { WORKTREE_NAME } from "../projects/projects.landings.js";
import { NAME_MAX } from "../sessions/sessions.schema.js";
import { launchModelSchema } from "../settings/settings.models.js";

export const launchParamsSchema = z.object({ id: z.string().min(1) });

export const launchSessionSchema = z
  .strictObject({
    // The project's checkout or one of its worktrees, as the projects list gives them.
    folder: z.string().min(1),
    // The session's first prompt. Never a leading dash: Claude Code would read it as an option.
    command: z
      .string()
      .trim()
      .min(1)
      .max(20_000)
      .refine((c) => !c.startsWith("-"), "A command never starts with a dash"),
    // The request or the blueprint the Remote Control name carries.
    title: z.string().trim().min(1).max(2_000),
    isAutoMode: z.boolean(),
    // sessions-live FR-89: the session and run whose « Action suivante » this launch starts; none from the launch recap.
    source: z.strictObject({ sessionId: z.string().min(1).max(200), runId: z.string().min(1).max(200) }).optional(),
    // `session` BR-38: the session naming itself as the parent, from its own `$CLAUDE_CODE_SESSION_ID`; empty when that
    // variable was, launched without a parent. A Claude Code session id, so that an unexpanded `$…` is refused.
    parentSessionId: z.union([z.literal(""), z.uuid()]).optional(),
    // sessions-live FR-90: an orchestrator, its instructions added after the command (`session` BR-39).
    isOrchestrator: z.boolean().optional(),
    // sessions-live FR-96: the free session whose exchange the session starts from, whatever it runs (`session` BR-43).
    freeSessionId: z.string().min(1).max(200).optional(),
    // sessions-live FR-61, `session` BR-37: the session's name, as its rename takes it; empty starts it unnamed.
    name: z.string().trim().max(NAME_MAX).optional(),
    // bugs FR-05: the bug whose fix this session is; once started, the bug turns « lancé » (`bug-monitor` BR-09).
    bugId: z.string().regex(BUG_ID_PATTERN).optional(),
    // `session` BR-47: the worktree whose landing entry (`project` BR-07) this session lands.
    landing: z.string().regex(WORKTREE_NAME).optional(),
    // `session` BR-50: the session's model, null for « Selon Claude Code »; absent, « Modèle des sessions » (`settings` BR-11).
    model: launchModelSchema.optional(),
    // `task-queue` BR-01: a launch the person asked for from Selo Ops' pages; absent, the orchestrator naming itself as the
    // parent asked for it.
    isFromPerson: z.boolean().optional(),
  })
  .meta({ id: "LaunchSession" });

export const launchedSessionSchema = z
  .object({
    // The job id `claude --bg` printed, null when it printed none.
    id: z.string().nullable(),
    // The Claude Code session id of that job: the session is listed under it once the export sees it; null when unknown.
    sessionId: z.string().nullable(),
    name: z.string(),
    folder: z.string(),
  })
  .meta({ id: "LaunchedSession" });

// `task-queue` BR-04: the launch waits « En file » in its project's task queue, at that place among the tasks « En file ».
export const queuedSessionSchema = z
  .object({
    taskId: z.string(),
    position: z.number().int().min(1),
  })
  .meta({ id: "QueuedSession" });

export type QueuedSession = z.infer<typeof queuedSessionSchema>;
export type LaunchSession = z.infer<typeof launchSessionSchema>;
export type LaunchedSession = z.infer<typeof launchedSessionSchema>;

const problem = (description: string) => ({
  description,
  content: { "application/problem+json": { schema: problemDetailsSchema } },
});

registry.registerPath({
  method: "post",
  path: "/v1/projects/{id}/sessions",
  summary: "Start a Claude Code session in the background, Remote Control on, the command as its first prompt, or put it in its project's task queue while its places are full (never a landing nor an orchestrator)",
  request: { params: launchParamsSchema, body: { content: { "application/json": { schema: launchSessionSchema } } } },
  responses: {
    201: { description: "The session started", content: { "application/json": { schema: launchedSessionSchema } } },
    202: { description: "The session waits « En file » in the project's task queue", content: { "application/json": { schema: queuedSessionSchema } } },
    400: problem("A folder that is no checkout nor worktree of the project, an empty or invalid command, a name over 80 characters, a free session of another project or whose exchange cannot be read, or a request leaving no room for that exchange"),
    404: problem("No such project, no such free session, no such bug, or no landing entry for that worktree"),
    409: problem("« Lancer les sessions en CLI » is off, the bug is not open (bug_not_open), a landing session was already launched for that worktree's commit (landing_launched), or another landing session of the project runs (landing_running), or a fix of that bug already waits in the task queue (already_queued)"),
    422: problem("A bug's fix launched in another project than Selo Ops' own (bug_fix_elsewhere)"),
    502: problem("Claude Code was not found, or failed to start the session: its own words as the detail"),
    504: problem("Claude Code did not return within 30 s"),
  },
});
