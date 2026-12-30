import { Router } from "express";
import { requireOrigin } from "../../shared/hosts.js";
import { inputOf, validate } from "../../shared/validate.js";
import type { JournalService } from "./projects.journal.js";
import type { LandService } from "./projects.land.js";
import type { BaseBranchService } from "./projects.basebranch.js";
import type { CleanupService } from "./projects.cleanup.js";
import type { ProjectPushService } from "./projects.push.js";
import type { ProjectAddService } from "./projects.add.js";
import type { FolderService } from "./projects.folders.js";
import { addProjectSchema, blueprintParamsSchema, cleanupRequestSchema, folderCheckQuerySchema, folderListQuerySchema, landingChoiceSchema, landedPrParamsSchema, landedPrsQuerySchema, landingParamsSchema, launchLandingSchema, launchTrainSchema, migrationsDoneSchema, projectFileQuerySchema, projectParamsSchema, projectScratchpadSchema, projectSetupParamsSchema, pushRequestSchema, reportProblemSchema, resumeProjectSetupSchema, saveBaseBranchSchema, seloUpdateSchema } from "./projects.schema.js";
import type { ProjectScratchpadService } from "./projects.scratchpad.js";
import type { ProjectService } from "./projects.service.js";
import type { ProjectSetupService } from "./projects.setups.js";
import type { TestQueueService } from "./projects.testqueue.js";
import type { TestRunService } from "./projects.testruns.js";
import type { SeloUpdateService } from "./projects.update.js";
import type { SettingsOverviewService } from "./projects.settings.js";

const file = { params: projectParamsSchema, query: projectFileQuerySchema };
const project = { params: projectParamsSchema };
const landing = { params: landingParamsSchema };
const launchLanding = { params: landingParamsSchema, body: launchLandingSchema };
const reportProblem = { params: landingParamsSchema, body: reportProblemSchema };
const migrationsDone = { params: projectParamsSchema, body: migrationsDoneSchema };
const landingChoice = { params: landingParamsSchema, body: landingChoiceSchema };
const landed = { params: projectParamsSchema, query: landedPrsQuerySchema };
const landedPr = { params: landedPrParamsSchema };
const blueprint = { params: blueprintParamsSchema };
const train = { params: projectParamsSchema, body: launchTrainSchema };
const saveScratchpad = { params: projectParamsSchema, body: projectScratchpadSchema };
const saveBase = { params: projectParamsSchema, body: saveBaseBranchSchema };
const push = { params: projectParamsSchema, body: pushRequestSchema };
const clean = { params: projectParamsSchema, body: cleanupRequestSchema };
const folderCheck = { query: folderCheckQuerySchema };
const folderList = { query: folderListQuerySchema };
const addProject = { body: addProjectSchema };
const setup = { params: projectSetupParamsSchema };
const resumeSetup = { params: projectSetupParamsSchema, body: resumeProjectSetupSchema };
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
  router.get("/v1/projects/:id/blueprints/:name", validate(blueprint), (_req, res) => {
    const { params } = inputOf<typeof blueprint>(res);
    res.json(projects.blueprint(params.id, params.name));
  });
  router.get("/v1/projects/:id/file", validate(file), async (_req, res) => {
    const { params, query } = inputOf<typeof file>(res);
    res.json(await projects.readFile(params.id, query.path));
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
export function landRoutes({ land, baseBranch, cleanup, projectPush, testQueue, testRuns }: { land: LandService; baseBranch: BaseBranchService; cleanup: CleanupService; projectPush: ProjectPushService; testQueue: Pick<TestQueueService, "removeEntry" | "setForEntry" | "migrationsDone">; testRuns: TestRunService }): Router {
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
  // `workbench` FR-86 to FR-88, `project` BR-81: a push on the person's click alone, never an agent's request.
  router.get("/v1/projects/:id/push", validate(project), async (_req, res) => {
    res.json(await projectPush.state(inputOf<typeof project>(res).params.id));
  });
  router.get("/v1/projects/:id/push/preview", validate(project), async (_req, res) => {
    res.json(await projectPush.preview(inputOf<typeof project>(res).params.id));
  });
  router.post("/v1/projects/:id/push", requireOrigin, validate(push), async (_req, res) => {
    const { params, body } = inputOf<typeof push>(res);
    res.json(await projectPush.push(params.id, body));
  });
  router.get("/v1/projects/:id/landings", validate(project), async (_req, res) => {
    res.json(await land.landings(inputOf<typeof project>(res).params.id));
  });
  router.delete("/v1/projects/:id/landings/:worktree", validate(landing), async (_req, res) => {
    const { params } = inputOf<typeof landing>(res);
    await testQueue.removeEntry(params.id, params.worktree);
    res.status(204).end();
  });
  router.post("/v1/projects/:id/landings/train", validate(train), async (_req, res) => {
    const { params, body } = inputOf<typeof train>(res);
    res.status(201).json(await land.launchTrain(params.id, body.worktrees, body.isQuotaOverride));
  });
  router.post("/v1/projects/:id/landings/:worktree/launch", validate(launchLanding), async (_req, res) => {
    const { params, body } = inputOf<typeof launchLanding>(res);
    res.status(201).json(await land.launchLanding(params.id, params.worktree, body?.isQuotaOverride));
  });
  // `workbench` FR-78, FR-79: « Tester », « Validé », « Merger sans test » and the switch of a finished branch.
  router.post("/v1/projects/:id/landings/:worktree/test", validate(launchLanding), async (_req, res) => {
    const { params, body } = inputOf<typeof launchLanding>(res);
    res.json(await testRuns.take(params.id, params.worktree, body?.isQuotaOverride));
  });
  router.post("/v1/projects/:id/landings/:worktree/validate", validate(launchLanding), async (_req, res) => {
    const { params, body } = inputOf<typeof launchLanding>(res);
    res.json(await testRuns.validate(params.id, params.worktree, body?.isQuotaOverride));
  });
  router.post("/v1/projects/:id/landings/:worktree/merge-untested", validate(launchLanding), async (_req, res) => {
    const { params, body } = inputOf<typeof launchLanding>(res);
    res.json(await testRuns.mergeUntested(params.id, params.worktree, body?.isQuotaOverride));
  });
  // `workbench` FR-81, FR-82: « Signaler un problème », « Abandonner », « C'est fait ».
  router.post("/v1/projects/:id/landings/:worktree/problem", validate(reportProblem), async (_req, res) => {
    const { params, body } = inputOf<typeof reportProblem>(res);
    res.json(await testRuns.report(params.id, params.worktree, body.text, body.attachments, body.isQuotaOverride));
  });
  router.post("/v1/projects/:id/landings/:worktree/abandon", validate(landing), async (_req, res) => {
    const { params } = inputOf<typeof landing>(res);
    await testRuns.abandon(params.id, params.worktree);
    res.status(204).end();
  });
  router.post("/v1/projects/:id/test-queue/migrations-done", validate(migrationsDone), async (_req, res) => {
    const { params, body } = inputOf<typeof migrationsDone>(res);
    await testQueue.migrationsDone(params.id, body.branch);
    res.status(204).end();
  });
  router.put("/v1/projects/:id/landings/:worktree/test-choice", validate(landingChoice), async (_req, res) => {
    const { params, body } = inputOf<typeof landingChoice>(res);
    res.json(await testQueue.setForEntry(params.id, params.worktree, body.isTested));
  });
  return router;
}

// Public, like the whole application (see app.ts). Apart: it reaches the launches, built after the projects.
export function addProjectRoutes({ adds, setups, folders, updates }: { adds: ProjectAddService; setups: ProjectSetupService; folders: FolderService; updates: SeloUpdateService }): Router {
  const router = Router();
  router.get("/v1/projects/folder", validate(folderCheck), async (_req, res) => {
    res.json(await adds.check(inputOf<typeof folderCheck>(res).query.path));
  });
  router.get("/v1/folders", validate(folderList), async (_req, res) => {
    res.json(await folders.list(inputOf<typeof folderList>(res).query.path));
  });
  router.post("/v1/projects", validate(addProject), async (_req, res) => {
    res.status(201).json(await adds.add(inputOf<typeof addProject>(res).body));
  });
  router.get("/v1/project-setups", async (_req, res) => {
    res.json({ setups: await setups.list() });
  });
  router.post("/v1/project-setups/:id/resume", validate(resumeSetup), async (_req, res) => {
    const { params, body } = inputOf<typeof resumeSetup>(res);
    res.json(await setups.resume(params.id, body));
  });
  router.delete("/v1/project-setups/:id", validate(setup), async (_req, res) => {
    await setups.remove(inputOf<typeof setup>(res).params.id);
    res.status(204).end();
  });
  router.post("/v1/projects/:id/selo-update", validate(seloUpdate), async (_req, res) => {
    const { params, body } = inputOf<typeof seloUpdate>(res);
    res.status(201).json(await updates.update(params.id, body));
  });
  return router;
}
