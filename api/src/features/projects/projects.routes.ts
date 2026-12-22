import { Router } from "express";
import { inputOf, validate } from "../../shared/validate.js";
import type { JournalService } from "./projects.journal.js";
import type { LandService } from "./projects.land.js";
import type { BaseBranchService } from "./projects.basebranch.js";
import type { CleanupService } from "./projects.cleanup.js";
import type { ProjectAddService } from "./projects.add.js";
import { addProjectSchema, cleanupRequestSchema, folderCheckQuerySchema, landedPrParamsSchema, landedPrsQuerySchema, landingParamsSchema, launchLandingSchema, launchTrainSchema, projectFileQuerySchema, projectParamsSchema, projectScratchpadSchema, saveBaseBranchSchema, seloUpdateSchema } from "./projects.schema.js";
import type { ProjectScratchpadService } from "./projects.scratchpad.js";
import type { ProjectService } from "./projects.service.js";
import type { SeloUpdateService } from "./projects.update.js";
import type { SettingsOverviewService } from "./projects.settings.js";

const file = { params: projectParamsSchema, query: projectFileQuerySchema };
const project = { params: projectParamsSchema };
const landing = { params: landingParamsSchema };
const launchLanding = { params: landingParamsSchema, body: launchLandingSchema };
const landed = { params: projectParamsSchema, query: landedPrsQuerySchema };
const landedPr = { params: landedPrParamsSchema };
const train = { params: projectParamsSchema, body: launchTrainSchema };
const saveScratchpad = { params: projectParamsSchema, body: projectScratchpadSchema };
const saveBase = { params: projectParamsSchema, body: saveBaseBranchSchema };
const clean = { params: projectParamsSchema, body: cleanupRequestSchema };
const folderCheck = { query: folderCheckQuerySchema };
const addProject = { body: addProjectSchema };
const seloUpdate = { params: projectParamsSchema, body: seloUpdateSchema };

// Public, like the whole application (see app.ts).
export function projectsRoutes({ projects, journal, settingsOverview, scratchpads }: { projects: ProjectService; journal: JournalService; settingsOverview: SettingsOverviewService; scratchpads: ProjectScratchpadService }): Router {
  const router = Router();
  router.get("/v1/projects", (_req, res) => {
    res.json(projects.list());
  });
  router.get("/v1/deliveries", async (_req, res) => {
    res.json(await journal.deliveries());
  });
  router.get("/v1/projects/:id/file", validate(file), (_req, res) => {
    const { params, query } = inputOf<typeof file>(res);
    res.json(projects.readFile(params.id, query.path));
  });
  router.get("/v1/projects/:id/changelog/links", validate(project), async (_req, res) => {
    res.json({ links: await journal.changelogLinks(inputOf<typeof project>(res).params.id) });
  });
  router.get("/v1/projects/:id/landed", validate(landed), async (_req, res) => {
    const { params, query } = inputOf<typeof landed>(res);
    res.json(await journal.landedPrs(params.id, query.skip ?? 0));
  });
  router.get("/v1/projects/:id/landed/:sha", validate(landedPr), async (_req, res) => {
    const { params } = inputOf<typeof landedPr>(res);
    res.json(await journal.landedPr(params.id, params.sha));
  });
  router.get("/v1/projects/:id/landings/:worktree/files", validate(landing), async (_req, res) => {
    const { params } = inputOf<typeof landing>(res);
    res.json(await journal.entryFiles(params.id, params.worktree));
  });
  router.delete("/v1/projects/:id/landings/:worktree", validate(landing), (_req, res) => {
    const { params } = inputOf<typeof landing>(res);
    projects.removeLanding(params.id, params.worktree);
    res.status(204).end();
  });
  router.post("/v1/projects/:id/landings/:worktree/open-folder", validate(landing), async (_req, res) => {
    const { params } = inputOf<typeof landing>(res);
    await projects.openWorktree(params.id, params.worktree);
    res.status(204).end();
  });
  router.get("/v1/projects/:id/settings-overview", validate(project), async (_req, res) => {
    res.json(await settingsOverview.overview(inputOf<typeof project>(res).params.id));
  });
  router.get("/v1/projects/:id/scratchpad", validate(project), async (_req, res) => {
    res.json(await scratchpads.read(inputOf<typeof project>(res).params.id));
  });
  router.put("/v1/projects/:id/scratchpad", validate(saveScratchpad), async (_req, res) => {
    const { params, body } = inputOf<typeof saveScratchpad>(res);
    res.json(await scratchpads.save(params.id, body.text));
  });
  router.get("/v1/projects/:id/ideas", validate(project), (_req, res) => {
    res.json({ ideas: projects.ideas(inputOf<typeof project>(res).params.id) });
  });
  return router;
}

// Public, like the whole application (see app.ts). Apart: it reaches the dev agents, built after the projects.
export function landRoutes({ land, baseBranch, cleanup }: { land: LandService; baseBranch: BaseBranchService; cleanup: CleanupService }): Router {
  const router = Router();
  router.get("/v1/projects/:id/worktrees/cleanup", validate(project), async (_req, res) => {
    res.json(await cleanup.preview(inputOf<typeof project>(res).params.id));
  });
  router.post("/v1/projects/:id/worktrees/cleanup", validate(clean), async (_req, res) => {
    const { params, body } = inputOf<typeof clean>(res);
    res.json(await cleanup.clean(params.id, body.worktrees));
  });
  router.get("/v1/projects/:id/base-branch", validate(project), async (_req, res) => {
    res.json(await baseBranch.show(inputOf<typeof project>(res).params.id));
  });
  router.put("/v1/projects/:id/base-branch", validate(saveBase), async (_req, res) => {
    const { params, body } = inputOf<typeof saveBase>(res);
    res.json(await baseBranch.save(params.id, body.branch));
  });
  router.get("/v1/projects/:id/landings", validate(project), async (_req, res) => {
    res.json(await land.landings(inputOf<typeof project>(res).params.id));
  });
  router.post("/v1/projects/:id/landings/train", validate(train), async (_req, res) => {
    const { params, body } = inputOf<typeof train>(res);
    res.status(201).json(await land.launchTrain(params.id, body.worktrees, body.isQuotaOverride));
  });
  router.post("/v1/projects/:id/landings/:worktree/launch", validate(launchLanding), async (_req, res) => {
    const { params, body } = inputOf<typeof launchLanding>(res);
    res.status(201).json(await land.launchLanding(params.id, params.worktree, body?.isQuotaOverride));
  });
  return router;
}

// Public, like the whole application (see app.ts). Apart: it reaches the launches, built after the projects.
export function addProjectRoutes({ adds, updates }: { adds: ProjectAddService; updates: SeloUpdateService }): Router {
  const router = Router();
  router.get("/v1/projects/folder", validate(folderCheck), async (_req, res) => {
    res.json(await adds.check(inputOf<typeof folderCheck>(res).query.path));
  });
  router.post("/v1/projects", validate(addProject), async (_req, res) => {
    res.status(201).json(await adds.add(inputOf<typeof addProject>(res).body));
  });
  router.post("/v1/projects/:id/selo-update", validate(seloUpdate), async (_req, res) => {
    const { params, body } = inputOf<typeof seloUpdate>(res);
    res.status(201).json(await updates.update(params.id, body));
  });
  return router;
}
