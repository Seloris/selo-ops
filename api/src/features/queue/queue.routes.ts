import { Router } from "express";
import { inputOf, validate } from "../../shared/validate.js";
import { addTaskBodySchema, moveBodySchema, parallelismBodySchema, queueParamsSchema, taskParamsSchema } from "./queue.schema.js";
import type { QueueService } from "./queue.service.js";

const project = { params: queueParamsSchema };
const parallelism = { params: queueParamsSchema, body: parallelismBodySchema };
const add = { params: queueParamsSchema, body: addTaskBodySchema };
const task = { params: taskParamsSchema };
const move = { params: taskParamsSchema, body: moveBodySchema };

// Public, like the whole application (see app.ts).
export function queueRoutes({ queue }: { queue: QueueService }): Router {
  const router = Router();
  router.get("/v1/projects/:id/queue", validate(project), async (_req, res) => {
    res.json(await queue.queue(inputOf<typeof project>(res).params.id));
  });
  router.put("/v1/projects/:id/queue/parallelism", validate(parallelism), async (_req, res) => {
    const { params, body } = inputOf<typeof parallelism>(res);
    await queue.setParallelism(params.id, body.parallelism);
    res.status(204).end();
  });
  router.post("/v1/projects/:id/queue/tasks", validate(add), async (_req, res) => {
    const { params, body } = inputOf<typeof add>(res);
    res.status(201).json(await queue.add(params.id, body));
  });
  router.post("/v1/projects/:id/queue/tasks/:task/move", validate(move), async (_req, res) => {
    const { params, body } = inputOf<typeof move>(res);
    await queue.move(params.id, params.task, body.direction);
    res.status(204).end();
  });
  router.post("/v1/projects/:id/queue/tasks/:task/requeue", validate(task), async (_req, res) => {
    const { params } = inputOf<typeof task>(res);
    await queue.requeue(params.id, params.task);
    res.status(204).end();
  });
  router.delete("/v1/projects/:id/queue/tasks/:task", validate(task), async (_req, res) => {
    const { params } = inputOf<typeof task>(res);
    await queue.remove(params.id, params.task);
    res.status(204).end();
  });
  router.delete("/v1/projects/:id/queue/landed", validate(project), async (_req, res) => {
    await queue.removeLanded(inputOf<typeof project>(res).params.id);
    res.status(204).end();
  });
  return router;
}
