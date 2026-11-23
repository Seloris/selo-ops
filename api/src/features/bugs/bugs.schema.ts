import { z } from "zod";
import { problemDetailsSchema } from "../../shared/errors.js";
import { registry } from "../../shared/openapi.js";
import { launchModelSchema } from "../settings/settings.models.js";

// `bug-monitor` BR-06: an entry's id, its file's name; checked before it ever reaches a path.
export const BUG_ID_PATTERN = /^\d{8}-\d{6}-\d+$/;

export const bugStatusSchema = z.enum(["open", "launched", "fixed", "dismissed"]);

// `bug-monitor` BR-06: one entry of the bug list, as the monitor writes it.
export const bugSchema = z
  .object({
    id: z.string().regex(BUG_ID_PATTERN),
    status: bugStatusSchema,
    project: z.object({ name: z.string(), folder: z.string() }).nullable(),
    sessionId: z.string(),
    title: z.string(),
    description: z.string(),
    evidence: z.string(),
    fixPrompt: z.string(),
    createdAt: z.iso.datetime({ offset: true }),
    updatedAt: z.iso.datetime({ offset: true }),
  })
  .meta({ id: "Bug" });

// `bug-monitor` BR-09: the fix session started from « Lancer la correction », kept in Selo Ops' own data.
export const bugFixSessionSchema = z.object({ sessionId: z.string(), title: z.string(), launchedAt: z.iso.datetime({ offset: true }) });

// `bugs` FR-01, FR-03 to FR-05: the list newest first with each bug's fix session, the files skipped, the two switches
// that let a bug be sent and Selo Ops' own project (where fixes run).
export const bugsResponseSchema = z
  .object({
    bugs: z.array(bugSchema.extend({ fixSession: bugFixSessionSchema.nullable() }).meta({ id: "BugEntry" })),
    skippedFiles: z.array(z.string()),
    // The monitor's row switch (`bug-monitor` BR-12), not its listening.
    isBugMonitorOn: z.boolean(),
    isCliLaunchOn: z.boolean(),
    // `bugs` FR-05: its dev agent (`dev-agent` BR-10), which every fix is handed to; null when none is recorded.
    seloOpsProject: z.object({ id: z.string(), folder: z.string(), devAgentId: z.string().nullable() }).nullable(),
  })
  .meta({ id: "BugsResponse" });

export const bugParamsSchema = z.object({ id: z.string().regex(BUG_ID_PATTERN) });
export const bugStatusBodySchema = z.strictObject({ status: bugStatusSchema });
// `bug-monitor` BR-15, `workbench` FR-40: the person's text and the model of this note alone (null: « Selon Claude Code »;
// absent: « Modèle des sessions »).
export const bugNoteBodySchema = z.strictObject({ text: z.string().trim().min(1).max(2_000), model: launchModelSchema.optional() }).meta({ id: "BugNote" });

export type Bug = z.infer<typeof bugSchema>;
export type BugStatus = z.infer<typeof bugStatusSchema>;
export type BugFixSession = z.infer<typeof bugFixSessionSchema>;
export type BugsResponse = z.infer<typeof bugsResponseSchema>;

const problem = (description: string) => ({ description, content: { "application/problem+json": { schema: problemDetailsSchema } } });

registry.registerPath({
  method: "get",
  path: "/v1/bugs",
  summary: "The bug monitor's bug list, newest first (an unreadable entry left out and named, a missing folder empty), and whether a bug can be sent to it",
  responses: {
    200: { description: "The bugs", content: { "application/json": { schema: bugsResponseSchema } } },
    503: problem("The bug list's folder exists but cannot be read (bugs_unreadable), the folder as the detail"),
  },
});

registry.registerPath({
  method: "patch",
  path: "/v1/bugs/{id}",
  summary: "Sets a bug's status by hand: only its status and its date of last change are rewritten",
  request: { params: bugParamsSchema, body: { content: { "application/json": { schema: bugStatusBodySchema } } } },
  responses: {
    200: { description: "The bug, its status set", content: { "application/json": { schema: bugSchema } } },
    400: problem("The id is not a bug id, or the status is not one of the four"),
    404: problem("No such bug in the list"),
  },
});

registry.registerPath({
  method: "delete",
  path: "/v1/bugs/{id}",
  summary: "Deletes a bug for good: its entry's file and the fix session Selo Ops kept for it",
  request: { params: bugParamsSchema },
  responses: {
    204: { description: "The bug deleted" },
    400: problem("The id is not a bug id"),
    404: problem("No such bug in the list"),
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/bugs/open-folder",
  summary: "Opens the bug list's folder in the file explorer of the machine the API runs on",
  responses: {
    204: { description: "The explorer started on the folder" },
    409: problem("The bug list's folder does not exist yet (bugs_folder_missing)"),
    502: problem("The file explorer could not be started (bugs_folder_open_failed)"),
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/bugs/notes",
  summary: "Notes a bug from the Dashboard Projet: starts an analysis session on the person's text alone, under the monitor (started first when none is recorded), on the model chosen",
  request: { body: { content: { "application/json": { schema: bugNoteBodySchema } } } },
  responses: {
    204: { description: "The analysis session started" },
    400: problem("An empty text or one longer than 2000 characters, or an unknown model"),
    404: problem("No project holds Selo Ops' checkout (checkout_not_found)"),
    409: problem("« Lancer les sessions en CLI » turned off meanwhile (cli_launch_off)"),
    422: problem("The monitor's row switch (bug_monitor_off) or « Lancer les sessions en CLI » (cli_launch_off) is off"),
    502: problem("Claude Code was not found (claude_not_found), failed to start the monitor or the session (launch_failed), its own words as the detail, or started the monitor without naming it (bug_monitor_unnamed)"),
    504: problem("Claude Code did not start the session within 30 s (launch_timeout)"),
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/bugs/{id}/send",
  summary: "Sends an open bug to the bug monitor: a fix request is queued with its events, which the monitor hands to the dev agent; the bug stays open",
  request: { params: bugParamsSchema },
  responses: {
    200: { description: "The bug, still open", content: { "application/json": { schema: bugSchema } } },
    400: problem("The id is not a bug id"),
    404: problem("No such bug in the list, or no project holds Selo Ops' checkout (checkout_not_found)"),
    409: problem("The bug is not open (bug_not_open)"),
    422: problem("The monitor's row switch (bug_monitor_off) or « Lancer les sessions en CLI » (cli_launch_off) is off"),
    502: problem("Claude Code failed to start the monitor (launch_failed), or started it without naming it (bug_monitor_unnamed)"),
    504: problem("Claude Code did not start the monitor within 30 s (launch_timeout)"),
  },
});
