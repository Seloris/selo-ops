import { z } from "zod";
import { problemDetailsSchema } from "../../shared/errors.js";
import { registry } from "../../shared/openapi.js";

const idSchema = z.coerce.number().int().positive().max(2_147_483_647);
export const lifeIdParamsSchema = z.object({ id: idSchema });

// A local day that exists, `YYYY-MM-DD`.
const daySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((day) => {
    const [y, m, d] = day.split("-").map(Number);
    const date = new Date(y ?? 0, (m ?? 1) - 1, d ?? 1);
    return date.getFullYear() === y && date.getMonth() + 1 === m && date.getDate() === d;
  }, "Not a day");
const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
// An Area's, a project's or a note's name: a vault folder or file name, checked further by the service (`life` BR-04).
const nameSchema = z.string().trim().min(1).max(120);

export const areaColorSchema = z.enum(["id-1", "id-2", "id-3", "id-4"]);
export const repeatSchema = z.enum(["none", "daily", "weekly", "monthly"]);
// Where a to-do, a note or a favourite is filed; null: « Sans rangement ».
export const filingSchema = z.object({ kind: z.enum(["area", "project"]), id: idSchema }).nullable().meta({ id: "LifeFiling" });

export const lifeAreaSchema = z.object({ id: z.number().int(), name: z.string(), color: areaColorSchema }).meta({ id: "LifeArea" });
export const lifeProjectSchema = z
  .object({ id: z.number().int(), areaId: z.number().int(), name: z.string(), description: z.string(), dueDate: z.string().nullable(), scratchpad: z.string() })
  .meta({ id: "LifeProject" });
export const lifeTodoSchema = z
  .object({
    id: z.number().int(),
    title: z.string(),
    filing: filingSchema,
    dueDate: z.string().nullable(),
    reminderTime: z.string().nullable(),
    repeat: repeatSchema,
    // The local day it was checked; null while open.
    doneOn: z.string().nullable(),
    // `life` BR-02, by the machine's date.
    dueState: z.enum(["late", "today"]).nullable(),
  })
  .meta({ id: "LifeTodo" });
export const favouriteSchema = z.object({ id: z.number().int(), label: z.string(), url: z.string(), filing: filingSchema }).meta({ id: "Favourite" });

// `life` BR-06, `app` FR-39: the vault's folder and its sync's state.
export const vaultSchema = z
  .object({
    path: z.string().nullable(),
    // `none`: no folder set; `demo`: the demo's, never pushed; `saved`: the last sync went (`syncedAt`, null before the first);
    // `failed`: the last sync failed (`error`); `conflict`: GitHub's changes conflict, to resolve in the folder.
    state: z.enum(["none", "demo", "saved", "failed", "conflict"]),
    syncedAt: z.iso.datetime().nullable(),
    error: z.string().nullable(),
  })
  .meta({ id: "Vault" });

export const lifeSchema = z
  .object({
    // The machine's local day the due states are read against.
    today: z.string(),
    areas: z.array(lifeAreaSchema),
    projects: z.array(lifeProjectSchema),
    todos: z.array(lifeTodoSchema),
    favourites: z.array(favouriteSchema),
    // `app` FR-38, FR-39: to-dos late or due today, open ones, notes (null while no vault is set).
    counts: z.object({ dueOrLate: z.number().int(), open: z.number().int(), notes: z.number().int().nullable() }),
    vault: vaultSchema,
  })
  .meta({ id: "Life" });

export const areaBodySchema = z.object({ name: nameSchema, color: areaColorSchema });
export const projectBodySchema = z.object({ areaId: idSchema, name: nameSchema, description: z.string().trim().max(300), dueDate: daySchema.nullable() });
// `life` BR-09: kept as typed, never trimmed.
export const scratchpadBodySchema = z.object({ text: z.string().max(20_000) });
export const todoBodySchema = z.object({
  title: z.string().trim().min(1).max(300),
  filing: filingSchema,
  dueDate: daySchema.nullable(),
  reminderTime: timeSchema.nullable(),
  repeat: repeatSchema,
});
// `fromDueDate`: the due date the person saw, so that a repeated one checked twice moves once.
export const todoCheckSchema = z.object({ isDone: z.boolean(), fromDueDate: daySchema.nullable().optional() });
// `life` BR-08: an `http` or `https` address only.
export const favouriteBodySchema = z.object({
  label: z.string().trim().min(1).max(100),
  url: z.url({ protocol: /^https?$/ }).max(2_000),
  filing: filingSchema,
});
export const vaultBodySchema = z.object({ path: z.string().trim().min(1).max(1_000) });

export const noteSummarySchema = z
  .object({
    // Relative to the vault, with forward slashes: the note's id.
    path: z.string(),
    title: z.string(),
    filing: filingSchema,
    modifiedAt: z.iso.datetime(),
  })
  .meta({ id: "NoteSummary" });
export const notesResponseSchema = z.object({ notes: z.array(noteSummarySchema) }).meta({ id: "Notes" });
export const noteSchema = noteSummarySchema
  .extend({
    text: z.string(),
    // `life` BR-05: the content's fingerprint as read, given back on a save.
    version: z.string(),
    absolutePath: z.string(),
    // `life` BR-07: the notes citing it, « Citée par ».
    backlinks: z.array(z.object({ path: z.string(), title: z.string() })),
  })
  .meta({ id: "Note" });
export const notesQuerySchema = z.object({ q: z.string().trim().max(200).optional() });
export const notePathQuerySchema = z.object({ path: z.string().min(1).max(1_000) });
// `besidePath`: created in that note's folder (`life-note` FR-01, a dangling `[[lien]]`), in place of `filing`.
export const noteCreateSchema = z.object({ title: nameSchema, filing: filingSchema, besidePath: z.string().min(1).max(1_000).optional() });
// Each field left out stays as it is.
export const noteSaveSchema = z.object({
  version: z.string().min(1).max(100),
  title: nameSchema.optional(),
  text: z.string().max(1_000_000).optional(),
  filing: filingSchema.optional(),
});

export type LifeArea = z.infer<typeof lifeAreaSchema>;
export type LifeProject = z.infer<typeof lifeProjectSchema>;
export type LifeTodo = z.infer<typeof lifeTodoSchema>;
export type Favourite = z.infer<typeof favouriteSchema>;
export type Filing = z.infer<typeof filingSchema>;
export type Vault = z.infer<typeof vaultSchema>;
export type AreaBody = z.infer<typeof areaBodySchema>;
export type ProjectBody = z.infer<typeof projectBodySchema>;
export type ScratchpadBody = z.infer<typeof scratchpadBodySchema>;
export type TodoBody = z.infer<typeof todoBodySchema>;
export type FavouriteBody = z.infer<typeof favouriteBodySchema>;
export type NoteSummary = z.infer<typeof noteSummarySchema>;
export type Note = z.infer<typeof noteSchema>;
export type NoteSave = z.infer<typeof noteSaveSchema>;

const problem = (description: string) => ({ description, content: { "application/problem+json": { schema: problemDetailsSchema } } });
const json = (description: string, schema: z.ZodType) => ({ description, content: { "application/json": { schema } } });
const body = (schema: z.ZodType) => ({ body: { content: { "application/json": { schema } } } });
const notFound = problem("No such item");
const invalid = problem("A malformed request");

registry.registerPath({ method: "get", path: "/v1/life", summary: "LifeOS: Areas, projects, to-dos, favourites, counts and the vault's state", responses: { 200: json("LifeOS", lifeSchema) } });

registry.registerPath({ method: "post", path: "/v1/life/areas", summary: "Add an Area", request: body(areaBodySchema), responses: { 201: json("The Area", lifeAreaSchema), 400: invalid, 409: problem("name_taken"), 422: problem("invalid_name") } });
registry.registerPath({
  method: "put",
  path: "/v1/life/areas/{id}",
  summary: "Change an Area; a new name moves its vault folder",
  request: { params: lifeIdParamsSchema, ...body(areaBodySchema) },
  responses: { 200: json("The Area", lifeAreaSchema), 404: notFound, 409: problem("name_taken, folder_exists or folder_busy"), 422: problem("invalid_name") },
});
registry.registerPath({
  method: "delete",
  path: "/v1/life/areas/{id}",
  summary: "Delete an Area holding no project, its to-dos and favourites; its notes go to the vault's root",
  request: { params: lifeIdParamsSchema },
  responses: { 204: { description: "Deleted" }, 404: notFound, 409: problem("area_has_projects or folder_busy") },
});

registry.registerPath({ method: "post", path: "/v1/life/projects", summary: "Add a project to an Area", request: body(projectBodySchema), responses: { 201: json("The project", lifeProjectSchema), 404: notFound, 409: problem("name_taken"), 422: problem("invalid_name") } });
registry.registerPath({
  method: "put",
  path: "/v1/life/projects/{id}",
  summary: "Change a project; a new name or Area moves its vault folder",
  request: { params: lifeIdParamsSchema, ...body(projectBodySchema) },
  responses: { 200: json("The project", lifeProjectSchema), 404: notFound, 409: problem("name_taken, folder_exists or folder_busy"), 422: problem("invalid_name") },
});
registry.registerPath({
  method: "delete",
  path: "/v1/life/projects/{id}",
  summary: "Delete a project, its to-dos and favourites; its notes go to the vault's root",
  request: { params: lifeIdParamsSchema },
  responses: { 204: { description: "Deleted" }, 404: notFound, 409: problem("folder_busy") },
});
registry.registerPath({
  method: "put",
  path: "/v1/life/projects/{id}/scratchpad",
  summary: "Replace a project's « Bloc-notes »",
  request: { params: lifeIdParamsSchema, ...body(scratchpadBodySchema) },
  responses: { 200: json("The project", lifeProjectSchema), 400: invalid, 404: notFound },
});

registry.registerPath({ method: "post", path: "/v1/life/todos", summary: "Add a to-do", request: body(todoBodySchema), responses: { 201: json("The to-do", lifeTodoSchema), 400: invalid, 404: notFound } });
registry.registerPath({ method: "put", path: "/v1/life/todos/{id}", summary: "Change a to-do", request: { params: lifeIdParamsSchema, ...body(todoBodySchema) }, responses: { 200: json("The to-do", lifeTodoSchema), 404: notFound } });
registry.registerPath({
  method: "post",
  path: "/v1/life/todos/{id}/check",
  summary: "Check or uncheck a to-do; a repeated one checked moves to its next occurrence, still open",
  request: { params: lifeIdParamsSchema, ...body(todoCheckSchema) },
  responses: { 200: json("The to-do", lifeTodoSchema), 404: notFound },
});
registry.registerPath({ method: "delete", path: "/v1/life/todos/{id}", summary: "Delete a to-do", request: { params: lifeIdParamsSchema }, responses: { 204: { description: "Deleted" }, 404: notFound } });
registry.registerPath({ method: "post", path: "/v1/life/todos/clear-done", summary: "« Vider les faites »: delete every checked to-do", responses: { 204: { description: "Deleted" } } });

registry.registerPath({ method: "post", path: "/v1/life/favourites", summary: "Add a favourite", request: body(favouriteBodySchema), responses: { 201: json("The favourite", favouriteSchema), 400: problem("An address that is not http or https"), 404: notFound } });
registry.registerPath({ method: "put", path: "/v1/life/favourites/{id}", summary: "Change a favourite", request: { params: lifeIdParamsSchema, ...body(favouriteBodySchema) }, responses: { 200: json("The favourite", favouriteSchema), 400: problem("An address that is not http or https"), 404: notFound } });
registry.registerPath({ method: "delete", path: "/v1/life/favourites/{id}", summary: "Remove a favourite", request: { params: lifeIdParamsSchema }, responses: { 204: { description: "Removed" }, 404: notFound } });

registry.registerPath({ method: "get", path: "/v1/life/vault", summary: "The vault's folder and its sync's state", responses: { 200: json("The vault", vaultSchema) } });
registry.registerPath({
  method: "put",
  path: "/v1/life/vault",
  summary: "Set the vault's folder: a git checkout with an origin remote",
  request: body(vaultBodySchema),
  responses: { 200: json("The vault", vaultSchema), 422: problem("vault_missing, vault_not_git or vault_no_origin") },
});

registry.registerPath({ method: "get", path: "/v1/life/notes", summary: "The vault's notes, the latest first, filtered on title and text", request: { query: notesQuerySchema }, responses: { 200: json("The notes", notesResponseSchema), 409: problem("vault_not_set") } });
registry.registerPath({ method: "get", path: "/v1/life/notes/one", summary: "One note, its text and the notes citing it", request: { query: notePathQuerySchema }, responses: { 200: json("The note", noteSchema), 404: notFound, 409: problem("vault_not_set") } });
registry.registerPath({
  method: "post",
  path: "/v1/life/notes",
  summary: "Create an empty note in its filing's folder, or beside another note, committed",
  request: body(noteCreateSchema),
  responses: { 201: json("The note", noteSchema), 404: notFound, 409: problem("title_taken or vault_not_set"), 422: problem("invalid_title") },
});
registry.registerPath({
  method: "put",
  path: "/v1/life/notes/one",
  summary: "Save a note's text, title or filing, committed; refused when its file changed since it was read; a new title rewrites the links citing it",
  request: { query: notePathQuerySchema, ...body(noteSaveSchema) },
  responses: { 200: json("The note", noteSchema), 404: notFound, 409: problem("note_changed, title_taken or vault_not_set"), 422: problem("invalid_title") },
});
registry.registerPath({ method: "delete", path: "/v1/life/notes/one", summary: "Delete a note's file, committed", request: { query: notePathQuerySchema }, responses: { 204: { description: "Deleted" }, 404: notFound, 409: problem("vault_not_set") } });
