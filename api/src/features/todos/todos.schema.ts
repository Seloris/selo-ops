import { z } from "zod";
import { problemDetailsSchema } from "../../shared/errors.js";
import { registry } from "../../shared/openapi.js";
import { ideaSchema, projectParamsSchema } from "../projects/projects.schema.js";
import { SIZES, TODO_ID } from "./todos.file.js";

// `todo` BR-01: one item of `.planning/todo.md`, in the file's order.
export const todoSizeSchema = z.enum(SIZES).meta({ id: "TodoSize" });
export const todoItemSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    description: z.string().nullable(),
    size: todoSizeSchema.nullable(),
    // BR-02: the shares of the weekly and 5-hour quotas, estimated.
    weeklyPercent: z.number().nullable(),
    fiveHourPercent: z.number().nullable(),
    // A duration written before the shares, shown as it is.
    duration: z.string().nullable(),
    // BR-03: set by the person, else estimated.
    isSizeChosen: z.boolean(),
    // BR-04: the day it was handed to the dev agent.
    launchedOn: z.string().nullable(),
    // BR-02: its estimate runs now.
    isEstimating: z.boolean(),
  })
  .meta({ id: "TodoItem" });
export const todosResponseSchema = z.object({ items: z.array(todoItemSchema) }).meta({ id: "TodosResponse" });
// `workbench` FR-22: `isHeld` when the dev agent switched off or « En pause » keeps it until it is resumed (`dev-agent` BR-10).
export const launchedTodoSchema = todoItemSchema.extend({ isHeld: z.boolean() }).meta({ id: "LaunchedTodo" });

const titleSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[^\r\n]*$/, "One line");
const descriptionSchema = z.string().trim().max(4000);

// `workbench` FR-20.
export const todoBodySchema = z.strictObject({ title: titleSchema, description: descriptionSchema.optional() }).meta({ id: "TodoInput" });
// `workbench` FR-21: an empty description clears it.
export const todoPatchSchema = z
  .strictObject({ title: titleSchema.optional(), description: descriptionSchema.optional(), size: todoSizeSchema.optional() })
  .refine((body) => Object.keys(body).length > 0, "Nothing to change")
  .meta({ id: "TodoPatch" });
export const todoParamsSchema = z.object({ id: z.string().min(1), itemId: z.string().regex(TODO_ID) });

// `todo` BR-05: the idea as `GET /v1/projects/{id}/ideas` gives it.
export const ideaConvertBodySchema = z
  .strictObject({ scope: z.string().nullable(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), title: z.string().nullable(), text: z.string() })
  .meta({ id: "IdeaToConvert" });

// `project` BR-09: the multi-action input's text, appended as an idea.
export const ideaBodySchema = z.strictObject({ text: z.string().trim().min(1).max(2000) }).meta({ id: "IdeaInput" });

export type TodoItemView = z.infer<typeof todoItemSchema>;
export type LaunchedTodo = z.infer<typeof launchedTodoSchema>;
export type TodoInput = z.infer<typeof todoBodySchema>;
export type TodoPatch = z.infer<typeof todoPatchSchema>;
export type IdeaToConvert = z.infer<typeof ideaConvertBodySchema>;
export type IdeaInput = z.infer<typeof ideaBodySchema>;

const problem = (description: string) => ({ description, content: { "application/problem+json": { schema: problemDetailsSchema } } });
const item = (description: string) => ({ description, content: { "application/json": { schema: todoItemSchema } } });
const json = <T extends z.ZodType>(schema: T) => ({ content: { "application/json": { schema } } });

registry.registerPath({
  method: "get",
  path: "/v1/projects/{id}/todos",
  summary: "The project's to-do items, read from its .planning/todo.md, in the file's order",
  request: { params: projectParamsSchema },
  responses: {
    200: { description: "The items", ...json(todosResponseSchema) },
    404: problem("No such project"),
    503: problem("The file cannot be read (todos_unreadable)"),
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/projects/{id}/todos",
  summary: "Add a to-do item at the end of the list; its size is then estimated by Haiku",
  request: { params: projectParamsSchema, body: json(todoBodySchema) },
  responses: {
    201: item("The item added, its estimate running"),
    400: problem("An empty, multi-line or too long title, or a too long description"),
    404: problem("No such project"),
    500: problem("The file could not be written (todo_write_failed)"),
  },
});

registry.registerPath({
  method: "patch",
  path: "/v1/projects/{id}/todos/{itemId}",
  summary: "Edit a to-do item's title or description, or choose its size",
  request: { params: todoParamsSchema, body: json(todoPatchSchema) },
  responses: {
    200: item("The item changed"),
    400: problem("Nothing to change, or an invalid field"),
    404: problem("No such project, or no such item"),
    500: problem("The file could not be written (todo_write_failed)"),
  },
});

registry.registerPath({
  method: "delete",
  path: "/v1/projects/{id}/todos/{itemId}",
  summary: "Delete a to-do item",
  request: { params: todoParamsSchema },
  responses: {
    204: { description: "The item removed" },
    404: problem("No such project, or no such item"),
    500: problem("The file could not be written (todo_write_failed)"),
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/projects/{id}/todos/{itemId}/launch",
  summary: "Hand a to-do item to the project's dev agent, then record the day",
  request: { params: todoParamsSchema },
  responses: {
    200: { description: "The item, launched, and whether the dev agent only keeps it until it is resumed", ...json(launchedTodoSchema) },
    404: problem("No such project, or no such item"),
    409: problem("The item was already launched (already_launched), its work already waits for the dev agent (already_queued), or the project has no dev agent (no_dev_agent)"),
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/projects/{id}/ideas/convert",
  summary: "Convert an idea of .planning/ideas.md into a to-do item, then remove its line",
  request: { params: projectParamsSchema, body: json(ideaConvertBodySchema) },
  responses: {
    201: item("The item added, its estimate running"),
    400: problem("An invalid idea"),
    404: problem("No such project, or the idea is no longer in the file"),
    500: problem("A file could not be written (todo_write_failed, idea_remove_failed)"),
    503: problem("A file exists but cannot be read (todos_unreadable, ideas_unreadable)"),
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/projects/{id}/ideas",
  summary: "Append an idea to the app section of .planning/ideas.md, dated the day",
  request: { params: projectParamsSchema, body: json(ideaBodySchema) },
  responses: {
    201: { description: "The idea appended, as a read of the ideas gives it", ...json(ideaSchema) },
    400: problem("An empty or too long text"),
    404: problem("No such project"),
    500: problem("The file could not be written (idea_write_failed)"),
    503: problem("The ideas file exists but cannot be read (ideas_unreadable)"),
  },
});
