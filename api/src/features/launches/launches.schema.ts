import { z } from "zod";
import { problemDetailsSchema } from "../../shared/errors.js";
import { registry } from "../../shared/openapi.js";
import { attachmentIdsSchema } from "../attachments/attachments.schema.js";
import { BUG_ID_PATTERN } from "../bugs/bugs.schema.js";
import { trainWorktreesSchema, WORKTREE_NAME } from "../projects/projects.landings.js";
import { NAME_MAX } from "../sessions/sessions.schema.js";
import { launchEffortSchema, launchModelSchema } from "../settings/settings.models.js";

// `dev-agent` BR-08, `ticket` BR-27, BR-28: a selo skill that does project work.
// The command opens with the skill, or with a grill handing off to it (`sessions-live` FR-134):
// a prompt only quoting one is no work.
export const WORK_COMMAND = /^\s*(?:\/selo-flow:grill\b[\s\S]*? — once settled, run with its answers: )?\/selo-flow:(?:pilot|fastlane|blueprint|build)\b/;

export const launchParamsSchema = z.object({ id: z.string().min(1) });
const SHEET_TOUCH = /^[a-z0-9][a-z0-9-]*(?:\/[a-z0-9][a-z0-9-]*)?(?:#(?:(?:FR|BR)-\d+|[a-z0-9][a-z0-9-]*))?$/;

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
    // sessions-live FR-143: « Claude Code brut », plain Claude Code in bypass mode, selo-flow off; « Mode auto » then ignored.
    isRaw: z.boolean().optional(),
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
    // `bug-monitor` BR-17: the bug whose fix this session is; once started, the bug turns « lancé » (`bug-monitor` BR-09).
    bugId: z.string().regex(BUG_ID_PATTERN).optional(),
    // `ticket` BR-06: the project's ticket this session works on; once started, the ticket records the session.
    ticketId: z.number().int().positive().optional(),
    // `dev-agent` BR-14: the project holding that ticket when the work was handed on from it; absent, the launch's own.
    ticketProjectId: z.string().min(1).max(200).optional(),
    // `session` BR-47: the worktree whose landing entry (`project` BR-07) this session lands; several, oldest first, for a
    // release train (BR-56).
    landing: z.union([z.string().regex(WORKTREE_NAME), trainWorktreesSchema]).optional(),
    // `session` BR-50: the session's model, null for « Selon Claude Code »; absent, « Modèle des sessions » (`settings` BR-11).
    model: launchModelSchema.optional(),
    // `session` BR-50: the session's effort; absent, Claude Code's own settings apply.
    effort: launchEffortSchema.optional(),
    // `session` BR-55: the files attached to the request, each one's reference already in the command.
    attachments: attachmentIdsSchema.optional(),
    // `session` BR-68: the person's « lancer quand même » to a launch held by the quota; nothing else sets it.
    isQuotaOverride: z.boolean().optional(),
    // `session` BR-78: the spec sheets the work touches, `.planning/pages/` and `.planning/domain/` slugs (`web/home` for a
    // second front's page), so that a launch whose sheet another work holds waits behind it; a part of one alone,
    // `{slug}#{zone}` (its heading as a slug) or `{slug}#{FR-nn or BR-nn}`.
    touches: z.array(z.string().max(100).regex(SHEET_TOUCH)).max(20).optional(),
    // sessions-live FR-248: « Passer par la file de test » (`ticket` BR-31); absent, the project's setting.
    isTested: z.boolean().optional(),
  });

export const launchedSessionSchema = z
  .object({
    // The job id `claude --bg` printed, null when it printed none.
    id: z.string().nullable(),
    // The Claude Code session id of that job: the session is listed under it once the export sees it; null when unknown.
    sessionId: z.string().nullable(),
    name: z.string(),
    folder: z.string(),
    // `session` BR-78: nothing started yet, the launch queued behind the session holding one of its sheets.
    queuedAfter: z.string().optional(),
  })
  .meta({ id: "LaunchedSession" });

// `session` BR-24: the launch the API takes from a session or the page: no landing, which only the Dashboard Projet's
// « Lancer le merge » and « Tout merger » start (`workbench` FR-11, FR-35), so that no agent lands on its own.
export const publicLaunchSessionSchema = launchSessionSchema.omit({ landing: true }).meta({ id: "LaunchSession" });

// sessions-live FR-182: the person's « lancer quand même » to a recreation the quota holds (`session` BR-68); FR-184:
// `continue` first asks the old session for its handover (`session` BR-80), absent reads as `rerun`.
export const recreateSessionSchema = z.strictObject({ isQuotaOverride: z.boolean().optional(), mode: z.enum(["rerun", "continue"]).optional() });

export type LaunchSession = z.infer<typeof launchSessionSchema>;
export type RecreateSession = z.infer<typeof recreateSessionSchema>;
export type LaunchedSession = z.infer<typeof launchedSessionSchema>;

const problem = (description: string) => ({
  description,
  content: { "application/problem+json": { schema: problemDetailsSchema } },
});

registry.registerPath({
  method: "post",
  path: "/v1/sessions/{id}/recreate",
  summary: "Archive a session (a CLI one stopped first), then start its first prompt again in its folder, with its name, auto mode, model family, effort and parent; with mode continue, the session first asked for its handover, which the new first prompt carries (the answer waits for it, 5 minutes at most)",
  request: { params: launchParamsSchema, body: { content: { "application/json": { schema: recreateSessionSchema } } } },
  responses: {
    201: { description: "The old session archived, the new one started", content: { "application/json": { schema: launchedSessionSchema } } },
    400: problem("The session's folder is no checkout nor worktree of its project"),
    404: problem("No such session"),
    409: problem("A session archived, an orchestrator, an agent, a landing, a research or a recette, or whose folder no project holds (not_recreatable), whose first prompt cannot be read, is not the person's or no launch would take (first_prompt_unreadable), a recreation of it already running (recreate_in_progress), a folder Claude Code does not trust (folder_not_trusted, the folder in `untrusted`), the main checkout on a branch under test (checkout_under_test, the branch in the detail), « Lancer les sessions en CLI » off (cli_launch_off), the quota at or above « Seuil de quota » without isQuotaOverride (quota_near), the stop of the old CLI session refused, or with mode continue a session no reply can resume (not_resumable, its replyBlock or the reply's refusal as the detail), the reply asking the handover refused as a reply is (reply_in_progress, run_changed, held_elsewhere, no_job_id), a first prompt leaving no room for the handover (handover_no_room), a turn ending without a handover or a malformed one (handover_missing) or no turn end within 5 minutes (handover_timeout): nothing archived nor started, but for a launch failing after the archive"),
    502: problem("Claude Code was not found, or failed to start the session, the old one archived; with mode continue, the reply asking the handover failed (claude_not_found, reply_failed, reply_copy), nothing archived"),
    504: problem("Claude Code did not return within 30 s, the old one archived; with mode continue, the reply asking the handover timed out (reply_timeout, stop_not_landed), nothing archived"),
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/projects/{id}/sessions",
  summary: "Start a Claude Code session in the background, Remote Control on, the command as its first prompt",
  request: { params: launchParamsSchema, body: { content: { "application/json": { schema: publicLaunchSessionSchema } } } },
  responses: {
    201: { description: "The session started", content: { "application/json": { schema: launchedSessionSchema } } },
    202: { description: "Nothing started: a spec sheet of `touches` is held by another work of the project, the launch queued behind that session (`queuedAfter`) and started by Selo Ops under its orchestrator once that session holds none of its sheets", content: { "application/json": { schema: launchedSessionSchema } } },
    400: problem("A folder that is no checkout nor worktree of the project, an empty or invalid command, a name over 80 characters, a free session of another project or whose exchange cannot be read, or a request leaving no room for that exchange, a landing (only the Dashboard Projet starts one), a zone, an FR or a BR of `touches` its sheet has not (sheet_part_unknown), more than 5 files attached, one Selo Ops does not hold (attachment_unknown) or whose reference the command lacks (attachment_not_in_command)"),
    404: problem("No such project, no such free session, or no such bug"),
    409: problem("« Lancer les sessions en CLI » is off, Claude Code does not trust the folder (folder_not_trusted, the repository's root and the id its trust step takes in `untrusted`), the bug is not open (bug_not_open), the main checkout on a branch under test (checkout_under_test, the branch in the detail), a spec sheet of `touches` is held by another work and no orchestrator would take the launch back or the launch is too long to hold (sheet_held, the holder's session in the detail), the orchestrator already holds 20 chained works (chain_full), or the 5-hour or weekly quota is at or above « Seuil de quota » without isQuotaOverride (quota_near, its window, share and reset time in `quota`)"),
    422: problem("A bug's fix launched in another project than the bug's own, Selo Ops' unless the bug names another (bug_fix_elsewhere)"),
    502: problem("Claude Code was not found, or failed to start the session: its own words as the detail"),
    504: problem("Claude Code did not return within 30 s"),
  },
});
