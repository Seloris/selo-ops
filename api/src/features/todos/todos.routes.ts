import { Router } from "express";
import { inputOf, validate } from "../../shared/validate.js";
import { projectParamsSchema } from "../projects/projects.schema.js";
import { ideaBodySchema, ideaConvertBodySchema, todoBodySchema, todoParamsSchema, todoPatchSchema } from "./todos.schema.js";
import type { TodoService } from "./todos.service.js";

const project = { params: projectParamsSchema };
const add = { params: projectParamsSchema, body: todoBodySchema };
const item = { params: todoParamsSchema };
const patch = { params: todoParamsSchema, body: todoPatchSchema };
const convert = { params: projectParamsSchema, body: ideaConvertBodySchema };
const idea = { params: projectParamsSchema, body: ideaBodySchema };

// Public, like the whole application (see app.ts).
export function todosRoutes({ todos }: { todos: TodoService }): Router {
  const router = Router();
  router.get("/v1/projects/:id/todos", validate(project), (_req, res) => {
    res.json(todos.list(inputOf<typeof project>(res).params.id));
  });
  router.post("/v1/projects/:id/todos", validate(add), (_req, res) => {
    const { params, body } = inputOf<typeof add>(res);
    res.status(201).json(todos.add(params.id, body));
  });
  router.patch("/v1/projects/:id/todos/:itemId", validate(patch), (_req, res) => {
    const { params, body } = inputOf<typeof patch>(res);
    res.json(todos.update(params.id, params.itemId, body));
  });
  router.delete("/v1/projects/:id/todos/:itemId", validate(item), (_req, res) => {
    const { params } = inputOf<typeof item>(res);
    todos.remove(params.id, params.itemId);
    res.status(204).end();
  });
  router.post("/v1/projects/:id/todos/:itemId/launch", validate(item), async (_req, res) => {
    const { params } = inputOf<typeof item>(res);
    res.json(await todos.launch(params.id, params.itemId));
  });
  router.post("/v1/projects/:id/ideas/convert", validate(convert), (_req, res) => {
    const { params, body } = inputOf<typeof convert>(res);
    res.status(201).json(todos.convertIdea(params.id, body));
  });
  router.post("/v1/projects/:id/ideas", validate(idea), (_req, res) => {
    const { params, body } = inputOf<typeof idea>(res);
    res.status(201).json(todos.appendIdea(params.id, body));
  });
  return router;
}
