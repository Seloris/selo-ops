import { z } from "zod";
import { problemDetailsSchema } from "../../shared/errors.js";
import { registry } from "../../shared/openapi.js";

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

// `bugs` FR-01, FR-03: the list newest first, and the two switches that let a bug be sent.
export const bugsResponseSchema = z.object({ bugs: z.array(bugSchema), isBugMonitorOn: z.boolean(), isCliLaunchOn: z.boolean() }).meta({ id: "BugsResponse" });

export const bugParamsSchema = z.object({ id: z.string().regex(BUG_ID_PATTERN) });

export type Bug = z.infer<typeof bugSchema>;
export type BugsResponse = z.infer<typeof bugsResponseSchema>;

const problem = (description: string) => ({ description, content: { "application/problem+json": { schema: problemDetailsSchema } } });

registry.registerPath({
  method: "get",
  path: "/v1/bugs",
  summary: "The bug monitor's bug list, newest first (an unreadable entry left out, a missing folder empty), and whether a bug can be sent to it",
  responses: { 200: { description: "The bugs", content: { "application/json": { schema: bugsResponseSchema } } } },
});

registry.registerPath({
  method: "post",
  path: "/v1/bugs/{id}/send",
  summary: "Sends an open bug with a project to the bug monitor: the bug turns launched and a fix request is queued with its events",
  request: { params: bugParamsSchema },
  responses: {
    200: { description: "The bug, launched", content: { "application/json": { schema: bugSchema } } },
    400: problem("The id is not a bug id"),
    404: problem("No such bug in the list"),
    409: problem("The bug is not open (bug_not_open)"),
    422: problem("The bug has no project (bug_no_project), or « Moniteur de bugs » (bug_monitor_off) or « Lancer les sessions en CLI » (cli_launch_off) is off"),
  },
});
