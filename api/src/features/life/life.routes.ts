import { Router } from "express";
import { inputOf, validate } from "../../shared/validate.js";
import { areaBodySchema, favouriteBodySchema, lifeIdParamsSchema, noteCreateSchema, notePathQuerySchema, noteSaveSchema, notesQuerySchema, projectBodySchema, scratchpadBodySchema, todoBodySchema, todoCheckSchema, vaultBodySchema } from "./life.schema.js";
import type { LifeService } from "./life.service.js";
import type { VaultService } from "./life.vault.js";

const byId = { params: lifeIdParamsSchema };
const area = { body: areaBodySchema };
const areaEdit = { params: lifeIdParamsSchema, body: areaBodySchema };
const project = { body: projectBodySchema };
const projectEdit = { params: lifeIdParamsSchema, body: projectBodySchema };
const scratchpad = { params: lifeIdParamsSchema, body: scratchpadBodySchema };
const todo = { body: todoBodySchema };
const todoEdit = { params: lifeIdParamsSchema, body: todoBodySchema };
const check = { params: lifeIdParamsSchema, body: todoCheckSchema };
const favourite = { body: favouriteBodySchema };
const favouriteEdit = { params: lifeIdParamsSchema, body: favouriteBodySchema };
const folder = { body: vaultBodySchema };
const notes = { query: notesQuerySchema };
const note = { query: notePathQuerySchema };
const noteCreate = { body: noteCreateSchema };
const noteSave = { query: notePathQuerySchema, body: noteSaveSchema };

// Public, like the whole application (see app.ts); its writes pass `hostGuard`'s Origin check (`app` FR-14).
export function lifeRoutes({ life, vault }: { life: LifeService; vault: VaultService }): Router {
  const router = Router();
  router.get("/v1/life", async (_req, res) => {
    res.json(await life.read());
  });

  router.post("/v1/life/areas", validate(area), async (_req, res) => {
    res.status(201).json(await life.addArea(inputOf<typeof area>(res).body));
  });
  router.put("/v1/life/areas/:id", validate(areaEdit), async (_req, res) => {
    const { params, body } = inputOf<typeof areaEdit>(res);
    res.json(await life.updateArea(params.id, body));
  });
  router.delete("/v1/life/areas/:id", validate(byId), async (_req, res) => {
    await life.removeArea(inputOf<typeof byId>(res).params.id);
    res.status(204).end();
  });

  router.post("/v1/life/projects", validate(project), async (_req, res) => {
    res.status(201).json(await life.addProject(inputOf<typeof project>(res).body));
  });
  router.put("/v1/life/projects/:id", validate(projectEdit), async (_req, res) => {
    const { params, body } = inputOf<typeof projectEdit>(res);
    res.json(await life.updateProject(params.id, body));
  });
  router.delete("/v1/life/projects/:id", validate(byId), async (_req, res) => {
    await life.removeProject(inputOf<typeof byId>(res).params.id);
    res.status(204).end();
  });
  router.put("/v1/life/projects/:id/scratchpad", validate(scratchpad), async (_req, res) => {
    const { params, body } = inputOf<typeof scratchpad>(res);
    res.json(await life.saveScratchpad(params.id, body.text));
  });

  router.post("/v1/life/todos/clear-done", async (_req, res) => {
    await life.clearDone();
    res.status(204).end();
  });
  router.post("/v1/life/todos", validate(todo), async (_req, res) => {
    res.status(201).json(await life.addTodo(inputOf<typeof todo>(res).body));
  });
  router.put("/v1/life/todos/:id", validate(todoEdit), async (_req, res) => {
    const { params, body } = inputOf<typeof todoEdit>(res);
    res.json(await life.updateTodo(params.id, body));
  });
  router.post("/v1/life/todos/:id/check", validate(check), async (_req, res) => {
    const { params, body } = inputOf<typeof check>(res);
    res.json(await life.check(params.id, body.isDone, body.fromDueDate));
  });
  router.delete("/v1/life/todos/:id", validate(byId), async (_req, res) => {
    await life.removeTodo(inputOf<typeof byId>(res).params.id);
    res.status(204).end();
  });

  router.post("/v1/life/favourites", validate(favourite), async (_req, res) => {
    res.status(201).json(await life.addFavourite(inputOf<typeof favourite>(res).body));
  });
  router.put("/v1/life/favourites/:id", validate(favouriteEdit), async (_req, res) => {
    const { params, body } = inputOf<typeof favouriteEdit>(res);
    res.json(await life.updateFavourite(params.id, body));
  });
  router.delete("/v1/life/favourites/:id", validate(byId), async (_req, res) => {
    await life.removeFavourite(inputOf<typeof byId>(res).params.id);
    res.status(204).end();
  });

  router.get("/v1/life/vault", async (_req, res) => {
    res.json(await vault.state());
  });
  router.put("/v1/life/vault", validate(folder), async (_req, res) => {
    res.json(await vault.setFolder(inputOf<typeof folder>(res).body.path));
  });

  router.get("/v1/life/notes", validate(notes), async (_req, res) => {
    res.json(await vault.list(inputOf<typeof notes>(res).query.q));
  });
  router.post("/v1/life/notes", validate(noteCreate), async (_req, res) => {
    const { body } = inputOf<typeof noteCreate>(res);
    res.status(201).json(await vault.create(body.title, body.filing, body.besidePath));
  });
  router.get("/v1/life/notes/one", validate(note), async (_req, res) => {
    res.json(await vault.read(inputOf<typeof note>(res).query.path));
  });
  router.put("/v1/life/notes/one", validate(noteSave), async (_req, res) => {
    const { query, body } = inputOf<typeof noteSave>(res);
    res.json(await vault.save(query.path, body));
  });
  router.delete("/v1/life/notes/one", validate(note), async (_req, res) => {
    await vault.remove(inputOf<typeof note>(res).query.path);
    res.status(204).end();
  });
  return router;
}
