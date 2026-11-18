import { Router } from "express";
import { inputOf, validate } from "../../shared/validate.js";
import { projectParamsSchema } from "../projects/projects.schema.js";
import { projectSettingChangesSchema, settingChangesSchema } from "./settings.schema.js";
import type { SettingsService } from "./settings.service.js";

const save = { body: settingChangesSchema };
const project = { params: projectParamsSchema };
const saveProject = { params: projectParamsSchema, body: projectSettingChangesSchema };

// Public, like the whole application (see app.ts).
export function settingsRoutes({ settings }: { settings: SettingsService }): Router {
  const router = Router();
  router.get("/v1/settings", async (_req, res) => {
    res.json(await settings.read());
  });
  router.patch("/v1/settings", validate(save), async (_req, res) => {
    res.json(await settings.save(inputOf<typeof save>(res).body));
  });
  router.get("/v1/projects/:id/settings", validate(project), async (_req, res) => {
    res.json(await settings.showProject(inputOf<typeof project>(res).params.id));
  });
  router.put("/v1/projects/:id/settings", validate(saveProject), async (_req, res) => {
    const { params, body } = inputOf<typeof saveProject>(res);
    res.json(await settings.saveProject(params.id, body));
  });
  return router;
}
