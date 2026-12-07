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
    // `bug-monitor` BR-06: the `/v1/projects` id of the project whose code holds the defect, absent for Selo Ops' own; a plain
    // string, so that a wrong one never drops the entry: its hand-off then answers 404.
    fixProjectId: z.string().min(1).optional(),
    createdAt: z.iso.datetime({ offset: true }),
    updatedAt: z.iso.datetime({ offset: true }),
  })
  .meta({ id: "Bug" });

// `bug-monitor` BR-09: the fix session started from « Lancer la correction », kept in Selo Ops' own data.
export const bugFixSessionSchema = z.object({ sessionId: z.string(), title: z.string(), launchedAt: z.iso.datetime({ offset: true }) });

// `bug-monitor` BR-09, BR-17: the list newest first with each bug's fix session, the files skipped, the CLI mode a
// fix needs and Selo Ops' own project (where fixes run).
export const bugsResponseSchema = z
  .object({
    bugs: z.array(bugSchema.extend({ fixSession: bugFixSessionSchema.nullable() }).meta({ id: "BugEntry" })),
    skippedFiles: z.array(z.string()),
    isCliLaunchOn: z.boolean(),
    // `bug-monitor` BR-17: its dev agent (`dev-agent` BR-10), which every fix is handed to; null when none is recorded.
    seloOpsProject: z.object({ id: z.string(), folder: z.string(), devAgentId: z.string().nullable() }).nullable(),
  })
  .meta({ id: "BugsResponse" });

export type Bug = z.infer<typeof bugSchema>;
export type BugStatus = z.infer<typeof bugStatusSchema>;
export type BugFixSession = z.infer<typeof bugFixSessionSchema>;
export type BugsResponse = z.infer<typeof bugsResponseSchema>;

const problem = (description: string) => ({ description, content: { "application/problem+json": { schema: problemDetailsSchema } } });

registry.registerPath({
  method: "get",
  path: "/v1/bugs",
  summary: "The bug monitor's bug list, newest first (an unreadable entry left out and named, a missing folder empty)",
  responses: {
    200: { description: "The bugs", content: { "application/json": { schema: bugsResponseSchema } } },
    503: problem("The bug list's folder exists but cannot be read (bugs_unreadable), the folder as the detail"),
  },
});
