import { z } from "zod";
import { problemDetailsSchema } from "../../shared/errors.js";
import { registry } from "../../shared/openapi.js";
import { attachedFileSchema, attachmentIdsSchema } from "../attachments/attachments.schema.js";
import { launchedSessionSchema } from "../launches/launches.schema.js";
import { BLUEPRINT_STATES } from "../sessions/sessions.export.js";
import { instanceWaitSchema, sessionStateSchema, testChoiceBodySchema, testChoiceSchema } from "../sessions/sessions.schema.js";
import { entryReviewSchema, trainWorktreesSchema, WORKTREE_NAME } from "./projects.landings.js";
import { TEST_STATES } from "./projects.table.js";

// `project` BR-02: the export's states, in the order the page shows them.
export const blueprintStateSchema = z.enum(BLUEPRINT_STATES).meta({ id: "BlueprintState" });

const commitSchema = z.object({ sha: z.string(), subject: z.string(), at: z.string() });

export const sheetSchema = z
  .object({
    kind: z.enum(["page", "domain", "app"]),
    slug: z.string(),
    // The front a page belongs to when the project has several; null otherwise.
    component: z.string().nullable(),
    // Relative to the project's root: what the file route takes.
    file: z.string(),
    title: z.string(),
    route: z.string().nullable(),
    // A page stub: its file holds the line `Status: to bootstrap`, its spec is not written yet.
    isStub: z.boolean(),
    frCount: z.number().int(),
    brCount: z.number().int(),
    // Its open questions: the `Q-NN` items its file still holds (a settled one is retired).
    questionCount: z.number().int(),
    nextFr: z.string(),
    nextBr: z.string(),
    lastCommit: commitSchema.nullable(),
    // Names of the open blueprints whose header or delta touches the sheet.
    openBlueprints: z.array(z.string()),
  })
  .meta({ id: "SpecSheet" });

export const blueprintSchema = z
  .object({
    name: z.string(),
    file: z.string(),
    title: z.string(),
    // Page and domain slugs of its header.
    sheets: z.array(z.string()),
    components: z.array(z.string()),
    state: blueprintStateSchema,
    // Those of its header, then the others its delta names.
    touchedSheets: z.array(z.string()),
    // Its delta's lines in figures; the lines and its decisions are read apart (`BlueprintDetail`), nine tenths of the list otherwise.
    delta: z.object({ added: z.number().int(), changed: z.number().int(), removed: z.number().int() }),
    // `project` BR-03: empty for a legacy blueprint.
    stages: z.array(z.object({ number: z.number().int(), component: z.string(), commit: z.string(), sha: z.string().nullable(), isDone: z.boolean() })),
    isReviewDone: z.boolean(),
    isSpecMerged: z.boolean(),
    nextPrompt: z.string().nullable(),
    // The live sessions working on it, in any checkout of the project.
    sessionIds: z.array(z.string()),
    // `project` BR-01: the worktree's branch when only a worktree holds it; null when the base checkout does.
    worktreeBranch: z.string().nullable(),
    modifiedAt: z.string().nullable(),
  })
  .meta({ id: "Blueprint" });

// projects FR-11, FR-12: what a panel shows of a blueprint and the list leaves out.
export const blueprintDetailSchema = z
  .object({
    name: z.string(),
    delta: z.array(z.object({ sheet: z.string(), op: z.string(), id: z.string(), text: z.string() })),
    // Its Business decisions, as written.
    decisions: z.array(z.string()),
  })
  .meta({ id: "BlueprintDetail" });
export type BlueprintDetail = z.infer<typeof blueprintDetailSchema>;

// sessions-live FR-50: a mockup to build.
export const mockupSchema = z
  .object({
    file: z.string(),
    title: z.string(),
    // `project` BR-01: the worktree's branch when only a worktree holds it; null when the base checkout does.
    worktreeBranch: z.string().nullable(),
  })
  .meta({ id: "Mockup" });

// `project` BR-05: a run of the app on a slot of one of the project's checkouts.
export const projectSlotSchema = z
  .object({
    number: z.number().int(),
    root: z.string(),
    // The checkout's branch.
    branch: z.string().nullable(),
    startedAt: z.string().nullable(),
    isRunning: z.boolean(),
    components: z.array(z.object({ name: z.string(), mode: z.string(), url: z.string() })),
  })
  .meta({ id: "ProjectSlot" });

// `project` BR-18, `workbench` FR-59: the last pass of Selo Ops' own cleanup that removed worktrees, since the API started.
export const autoCleanupSchema = z
  .object({ at: z.string(), removedCount: z.number().int().positive(), freedBytes: z.number().int().nonnegative() })
  .meta({ id: "AutoCleanup" });
export type AutoCleanup = z.infer<typeof autoCleanupSchema>;

export const projectSchema = z
  .object({
    // The export key of its base checkout.
    id: z.string(),
    name: z.string(),
    root: z.string(),
    branch: z.string().nullable(),
    baseBranch: z.string().nullable(),
    // `project` BR-40: the `selo:` version of its base checkout's manifest, null when absent.
    seloVersion: z.string().nullable(),
    // projects FR-05: the selo-feed version that wrote its base checkout's export.
    feedVersion: z.string().nullable(),
    changedCount: z.number().int().nullable(),
    unpushedCount: z.number().int().nullable(),
    error: z.string().nullable(),
    worktrees: z.array(z.object({ root: z.string(), branch: z.string().nullable(), aheadCount: z.number().int().nullable(), changedCount: z.number().int().nullable() })),
    sheets: z.array(sheetSchema),
    // Newest first.
    blueprints: z.array(blueprintSchema),
    // Newest first.
    mockups: z.array(mockupSchema),
    ideaCount: z.number().int(),
    debtCount: z.number().int(),
    // `project` BR-07: its landing entries read, and those « Prêt » not orphan.
    landingCount: z.number().int(),
    landingReadyCount: z.number().int(),
    // The live sessions in its base checkout or one of its worktrees.
    sessionIds: z.array(z.string()),
    // By slot number.
    slots: z.array(projectSlotSchema),
    autoCleanup: autoCleanupSchema.nullable(),
  })
  .meta({ id: "ProjectOverview" });

export const projectsResponseSchema = z.object({ projects: z.array(projectSchema) }).meta({ id: "ProjectsResponse" });

export const projectParamsSchema = z.object({ id: z.string().min(1) });
export const blueprintParamsSchema = z.object({ id: z.string().min(1), name: z.string().min(1) });
export const projectFileQuerySchema = z.object({ path: z.string().min(1) });
// `project` BR-42: kept as typed, never trimmed.
export const projectScratchpadSchema = z.object({ text: z.string().max(20_000) }).meta({ id: "ProjectScratchpad" });
export type ProjectScratchpad = z.infer<typeof projectScratchpadSchema>;
export const projectFileResponseSchema = z.object({ path: z.string(), text: z.string() }).meta({ id: "ProjectFile" });

// `projects` FR-18: one changelog entry (its bullet line, without the bullet) with its landing commit and the session that
// developed its work, each null when not found; `at`, the landing commit's committer time (ISO 8601), null without it.
export const changelogLinkSchema = z
  .object({ entry: z.string(), sha: z.string().nullable(), subject: z.string().nullable(), sessionId: z.string().nullable(), at: z.string().nullable() })
  .meta({ id: "ChangelogLink" });
export const changelogLinksResponseSchema = z.object({ links: z.array(changelogLinkSchema) }).meta({ id: "ChangelogLinksResponse" });

// `deliveries` FR-01 to FR-05: one landed entry of a project, its landing commit's sha and committer time (ISO 8601), the
// version heading it sits under and the session that developed it, as the Journal links them.
export const deliverySchema = z
  .object({ entry: z.string(), sha: z.string(), at: z.string(), version: z.string().nullable(), sessionId: z.string().nullable() })
  .meta({ id: "Delivery" });
// `sessionsProjectId`: its id in Sessions live (its repository), which orders it (`sessions-live` FR-05); `error`: git
// failing on its history (its entries then empty); a project without a changelog has none and no error.
export const projectDeliveriesSchema = z
  .object({ id: z.string(), sessionsProjectId: z.string(), name: z.string(), error: z.string().nullable(), entries: z.array(deliverySchema) })
  .meta({ id: "ProjectDeliveries" });
export const deliveriesResponseSchema = z.object({ projects: z.array(projectDeliveriesSchema) }).meta({ id: "DeliveriesResponse" });

// `project` BR-58, BR-60: the state of the branch taken for its test, « Validé » included.
const testStateSchema = z.enum(TEST_STATES).meta({ id: "TestState" });

// `project` BR-57: why the worktree of a branch waiting for its test is not freed yet.
export const freeBlockSchema = z
  .object({
    code: z.enum(["session_working", "live_session", "running_app", "locked", "uncommitted", "moved", "plugin_too_old", "failed"]),
    // As the plugin says it, in English; null for a session at work.
    message: z.string().nullable(),
    files: z.array(z.object({ file: z.string(), change: z.enum(["modified", "new", "deleted"]) })),
  })
  .meta({ id: "FreeBlock" });
export type FreeBlock = z.infer<typeof freeBlockSchema>;

// `workbench` FR-78: the branch taken: its tests so far, an update's files in conflict, the session at work on it in the
// checkout (`agent`: at work, waiting on the person or stopped, null when unknown), and why its update or merge stopped.
export const takenViewSchema = z
  .object({
    branch: z.string(),
    state: testStateSchema,
    since: z.string(),
    passes: z.number().int(),
    conflicts: z.array(z.string()),
    sessionId: z.string().nullable(),
    agent: z.enum(["working", "waiting", "stopped"]).nullable(),
    // A refusal's code, `landing_failed` with the landing's own reason, or `landing_ended`: it ended without landing.
    failure: z.object({ code: z.string(), message: z.string().nullable() }).nullable(),
    // `workbench` FR-81: the problem last sent, while it is fixed and until the branch is tested again, then the recap of its
    // fix, null when its session gave none.
    problem: z.string().nullable(),
    // The files sent with it (`project` BR-61).
    problemFiles: z.array(attachedFileSchema),
    fix: z.string().nullable(),
    // BR-78: it waits for the project's one instance (`rank`, its place), or lent it to a session's browser test: not validated
    // meanwhile; null when it has it, or on a project with slots.
    instance: z.object({ state: z.enum(["waiting", "lent"]), rank: z.number().int().positive().nullable(), sessionId: z.string().nullable(), sessionTitle: z.string().nullable() }).nullable(),
    // `workbench` FR-85: why its app did not start again after a loan.
    restartFailure: z.string().nullable(),
  })
  .meta({ id: "BranchUnderTest" });
export type TakenView = z.infer<typeof takenViewSchema>;

// `project` BR-56: a landing entry's place in its project's « File de test ».
export const landingTestSchema = z
  .object({
    // `ticket` BR-31: its work's choice; false goes straight to « File de merge » (« Sans test »).
    isTested: z.boolean(),
    // It waits for its test or is under it: nobody lands it.
    isAwaiting: z.boolean(),
    // `project` BR-60: it skips its test, its merge asked by the person: it goes by itself once nothing holds the checkout.
    isMergeAsked: z.boolean(),
    // Its place among the entries waiting, 1 the oldest; null when it does not wait, or is under test.
    rank: z.number().int().positive().nullable(),
    // The branch taken: its state and since when; null for any other.
    underTest: z.object({ state: testStateSchema, since: z.string() }).nullable(),
    freeBlock: freeBlockSchema.nullable(),
  })
  .meta({ id: "LandingTest" });

// `project` BR-07: a landing entry selo wrote for one of the project's worktrees.
export const landingEntrySchema = z
  .object({
    worktree: z.string(),
    path: z.string(),
    branch: z.string(),
    baseBranch: z.string(),
    sha: z.string(),
    subject: z.string(),
    body: z.string(),
    files: z.array(z.string()),
    changelog: z.string().nullable(),
    blueprint: z.string().nullable(),
    readyAt: z.string(),
    status: z.enum(["ready", "landing", "failed"]),
    reason: z.string().nullable(),
    // git records no worktree at its folder, which no test freed (`freedAt`).
    isOrphan: z.boolean(),
    // `project` BR-57: when its worktree was freed for its test, its branch kept; null while it has it.
    freedAt: z.string().nullable(),
    // `session` BR-49, `workbench` FR-11: a landing session already launched for this commit.
    isLaunched: z.boolean(),
    // `project` BR-17: a « landing » entry no landing is at work on any more: `interrupted`, landed as a « Prêt » one, or
    // `on_base`, its work already on the base branch, never landed again; null for any other entry.
    stall: z.enum(["interrupted", "on_base"]).nullable(),
    // `session` BR-47: the session whose commits hold the entry's commit; null when the export shows none.
    sessionId: z.string().nullable(),
    // `project` BR-20: the review its work asks (its points: the choices taken without the person), null when none.
    review: entryReviewSchema.meta({ id: "LandingReview" }).nullable(),
    // `project` BR-20, `workbench` FR-75: its review present but unreadable or of an unknown kind (« Retenu : review illisible »).
    isReviewUnreadable: z.boolean(),
    // `project` BR-20: « Retenu », its review neither validated nor `none`: never landed alone nor by « Tout merger ».
    isHeld: z.boolean(),
    // `project` BR-63: the migrations its work adds, without folder nor extension.
    migrations: z.array(z.string()),
    // `project` BR-56: where it stands in « File de test »; null while the project's is off.
    test: landingTestSchema.nullable(),
    // `project` BR-55: held by a launched guided review of its worktree, beside its own review's hold: never landed.
    isInGuidedReview: z.boolean(),
  })
  .meta({ id: "LandingEntry" });

// Newest first; `skippedFiles`: the entry files that could not be read.
export const landingsResponseSchema = z
  .object({
    entries: z.array(landingEntrySchema),
    skippedFiles: z.array(z.string()),
    // `workbench` FR-11, `session` BR-49: another landing session of the project runs, so none starts now.
    isLandingRunning: z.boolean(),
    // `workbench` FR-25: the landing session running now and the worktree it lands (a release train's first), with every
    // worktree it lands (`session` BR-56), null when none.
    runningLanding: z.object({ sessionId: z.string(), worktree: z.string(), worktrees: z.array(z.string()) }).nullable(),
    // `workbench` FR-77, FR-78: the branch the main checkout is on (null on a detached HEAD) and the one under test, its
    // merge included (`project` BR-58, BR-60); `abandoned`: the migrations a branch abandoned after its test may have left in
    // the database, oldest first, until « C'est fait » (FR-82, `project` BR-63); null while the project's « File de test » is off.
    // `waiting`: the sessions waiting for the project's one instance, in order (`workbench` FR-85).
    testQueue: z.object({ checkoutBranch: z.string().nullable(), underTest: takenViewSchema.nullable(), waiting: z.array(z.object({ sessionId: z.string(), title: z.string(), ticketId: z.number().int().nullable(), wait: instanceWaitSchema })), abandoned: z.array(z.object({ branch: z.string(), worktree: z.string(), migrations: z.array(z.string()), abandonedAt: z.string() })) }).nullable(),
  })
  .meta({ id: "LandingsResponse" });

// `project` BR-08: one idea of `.planning/ideas.md`, in the file's order.
export const ideaSchema = z
  .object({ scope: z.string().nullable(), date: z.string(), title: z.string().nullable(), text: z.string() })
  .meta({ id: "Idea" });
export const ideasResponseSchema = z.object({ ideas: z.array(ideaSchema) }).meta({ id: "IdeasResponse" });

export const landingParamsSchema = z.object({ id: z.string().min(1), worktree: z.string().regex(WORKTREE_NAME) });
// `workbench` FR-35: the entries of a release train (`session` BR-56), landed oldest first whatever their order here.
// `session` BR-68: the person's « lancer quand même » to a landing held by the quota.
export const launchLandingSchema = z.strictObject({ isQuotaOverride: z.boolean().optional() }).optional();
// `project` BR-61, BR-63.
export const reportProblemSchema = z.strictObject({ text: z.string().trim().min(1).max(2000), attachments: attachmentIdsSchema.optional(), isQuotaOverride: z.boolean().optional() }).meta({ id: "ReportProblem" });
export const migrationsDoneSchema = z.strictObject({ branch: z.string().min(1).max(300) }).meta({ id: "MigrationsDone" });
// `ticket` BR-31: an entry's choice, whoever made its branch.
export const landingChoiceSchema = testChoiceBodySchema;
// `workbench` FR-79: `started`, its landing launched; `queued`, asked, it goes once nothing holds the checkout.
export const mergeUntestedSchema = z.object({ landing: z.enum(["started", "queued"]) }).meta({ id: "MergeUntested" });
export const launchTrainSchema = z.strictObject({ worktrees: trainWorktreesSchema, isQuotaOverride: z.boolean().optional() }).meta({ id: "LaunchTrain" });

// `workbench` FR-26: a commit of the base branch's first-parent line adding an entry to its changelog.
export const landedPrSchema = z
  .object({
    sha: z.string(),
    subject: z.string(),
    // From the commit's `Version:` line, else the `## {version} — ` heading its first entry sits under; null when none.
    version: z.string().nullable(),
    // ISO 8601, the committer's date.
    date: z.string(),
  })
  .meta({ id: "LandedPr" });
// `nextSkip`: the `skip` of the next page (git commits read so far), null once none remain.
export const landedPrsResponseSchema = z
  .object({ prs: z.array(landedPrSchema), nextSkip: z.number().int().nullable() })
  .meta({ id: "LandedPrsResponse" });
export const landedPrsQuerySchema = z.object({
  skip: z
    .string()
    .regex(/^\d{1,6}$/, "Expected a non-negative integer")
    .transform(Number)
    .optional(),
});

// `workbench` FR-28: one file a PR changes, its lines null for a binary file, its patch cut at 200 000 characters.
export const prFileSchema = z
  .object({
    file: z.string(),
    status: z.enum(["A", "M", "D"]),
    added: z.number().int().nullable(),
    removed: z.number().int().nullable(),
    diff: z.string(),
    isCut: z.boolean(),
  })
  .meta({ id: "PrFile" });
// `files` null: git no longer has the branch.
export const prFilesResponseSchema = z.object({ files: z.array(prFileSchema).nullable() }).meta({ id: "PrFilesResponse" });

// `workbench` FR-27: `pr` and `files` null when git no longer has the commit.
export const landedPrDetailSchema = z
  .object({
    pr: landedPrSchema
      .extend({
        body: z.string(),
        // The entries it adds to the changelog, each its bullet line without the bullet.
        entries: z.array(z.string()),
        // The session that developed it, as the Journal finds it (`projects` FR-18); null when none is found.
        sessionId: z.string().nullable(),
      })
      .nullable(),
    files: z.array(prFileSchema).nullable(),
  })
  .meta({ id: "LandedPrDetail" });
// A sha as git prints it, so that nothing else reaches git.
export const landedPrParamsSchema = z.object({ id: z.string().min(1), sha: z.string().regex(/^[0-9a-f]{4,40}$/i) });

// `workbench` FR-58, `project` BR-15: the manifest's base branch, the repository's local branches to choose from, and
// whether the manifest's value differs from the one its last commit holds.
export const baseBranchResponseSchema = z
  .object({ branch: z.string(), branches: z.array(z.string()), isUncommitted: z.boolean() })
  .meta({ id: "BaseBranchResponse" });
export const saveBaseBranchSchema = z.strictObject({ branch: z.string().min(1).max(255) }).meta({ id: "SaveBaseBranch" });
export type BaseBranchResponse = z.infer<typeof baseBranchResponseSchema>;

// `projects` FR-31 to FR-34, `project` BR-32: a project's settings, read from its base checkout; a part that cannot be
// read gives its error, the others served.
const partErrorSchema = z.object({ code: z.string(), message: z.string() });
export const CHANGELOG_MODES = ["file", "fragments", "fragments-keep"] as const;
const settingsManifestSchema = z.object({
  baseBranch: z.string(),
  // The plugin version that last set the project up; null before 1.0.0.
  selo: z.string().nullable(),
  language: z.object({ chat: z.string(), repo: z.string() }),
  changelog: z.enum(CHANGELOG_MODES),
  fixedPorts: z.boolean(),
  // In stage order.
  components: z.array(z.object({ name: z.string(), path: z.string(), kind: z.string().nullable(), stack: z.string().nullable(), skin: z.string().nullable(), needs: z.array(z.string()) })),
  services: z.array(z.object({ name: z.string(), port: z.number() })),
  warnings: z.array(z.string()),
});
const settingsCompanionSchema = z.object({
  // `.selo/{folder}`, or `.selo` for a companion of its own.
  home: z.string(),
  isShared: z.boolean(),
  branch: z.string(),
  remote: z.string().nullable(),
  // Paths from the selo home; null when the companion cannot be read (`filesError`).
  files: z.array(z.string()).nullable(),
  filesError: partErrorSchema.nullable(),
});
export const settingsOverviewSchema = z
  .object({
    manifest: settingsManifestSchema.nullable(),
    manifestError: partErrorSchema.nullable(),
    // Null for an attached project.
    companion: settingsCompanionSchema.nullable(),
    // `server` BR-08: Selo Ops' own « Ports fixes », whatever the manifest says.
    isFixedPortsForced: z.boolean(),
    // `settings` BR-10, `projects` FR-38's place B: the base checkout's `.claude/settings.local.json`; `isIgnored` null when
    // git cannot say.
    localSettings: z.object({ isPresent: z.boolean(), isIgnored: z.boolean().nullable() }),
  })
  .meta({ id: "SettingsOverview" });
export type SettingsOverview = z.infer<typeof settingsOverviewSchema>;
export type SettingsManifest = z.infer<typeof settingsManifestSchema>;

// `workbench` FR-86, `project` BR-80: why « Push » is disabled; `detail` the tracked branch of another name, or git's message.
const pushReasonSchema = z.enum(["push_unavailable", "branch_missing", "upstream_other_name", "no_remote", "nothing_to_push", "git_failed"]);
export const pushStateSchema = z
  .object({
    branch: z.string(),
    remote: z.string().nullable(),
    // The commits to push as the remote was last known; null while git gave none.
    count: z.number().int().nonnegative().nullable(),
    // A push of the project runs, whichever window started it.
    isRunning: z.boolean(),
    reason: pushReasonSchema.nullable(),
    detail: z.string().nullable(),
  })
  .meta({ id: "PushState" });
const COMMIT_SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
// `workbench` FR-87: what the person is shown; `remoteCommit` null while the branch is not on the remote.
export const pushPreviewSchema = z
  .object({
    branch: z.string(),
    commit: z.string(),
    remote: z.string(),
    // Without credentials.
    address: z.string(),
    remoteCommit: z.string().nullable(),
    count: z.number().int().positive(),
    // The newest first, 200 at most.
    commits: z.array(z.object({ shortSha: z.string(), subject: z.string() })),
  })
  .meta({ id: "PushPreview" });
// The preview's own values, each compared with a fresh read.
export const pushRequestSchema = z
  .strictObject({ branch: z.string().min(1).max(255), commit: z.string().regex(COMMIT_SHA), remote: z.string().min(1).max(255), address: z.string().min(1).max(2000), remoteCommit: z.string().regex(COMMIT_SHA).nullable() })
  .meta({ id: "PushRequest" });
export const pushResultSchema = z.object({ branch: z.string(), remote: z.string(), count: z.number().int().positive() }).meta({ id: "PushResult" });
export type PushState = z.infer<typeof pushStateSchema>;
export type PushPreview = z.infer<typeof pushPreviewSchema>;
export type PushRequest = z.infer<typeof pushRequestSchema>;
export type PushResult = z.infer<typeof pushResultSchema>;

// `workbench` FR-59, `project` BR-16: why a worktree whose work landed is not removed.
const cleanupSkipSchema = z.enum(["merge_queue", "guided_review", "live_session", "running_app", "locked", "uncommitted"]);
export const cleanupWorktreeSchema = z
  .object({ worktree: z.string(), path: z.string(), branch: z.string(), sizeBytes: z.number().int().nonnegative(), skip: cleanupSkipSchema.nullable() })
  .meta({ id: "CleanupWorktree" });
export const cleanupPreviewSchema = z.object({ worktrees: z.array(cleanupWorktreeSchema) }).meta({ id: "CleanupPreview" });
export const cleanupRequestSchema = z.strictObject({ worktrees: z.array(z.string().regex(WORKTREE_NAME)).min(1).max(200) }).meta({ id: "CleanupRequest" });
export const cleanupResultSchema = z
  .object({
    removed: z.array(z.object({ worktree: z.string(), sizeBytes: z.number().int().nonnegative() })),
    // `not_cleanable`: no longer a worktree whose work landed; `remove_failed`: git refused the removal, `branch_kept`: the
    // worktree removed, its branch kept (moved since the read); git's message given for the log, never shown.
    failed: z.array(z.object({ worktree: z.string(), reason: z.union([cleanupSkipSchema, z.enum(["not_cleanable", "remove_failed", "branch_kept"])]), message: z.string().nullable() })),
    freedBytes: z.number().int().nonnegative(),
  })
  .meta({ id: "CleanupResult" });
export type CleanupWorktree = z.infer<typeof cleanupWorktreeSchema>;
export type CleanupResult = z.infer<typeof cleanupResultSchema>;

export type Project = z.infer<typeof projectSchema>;
export type Blueprint = z.infer<typeof blueprintSchema>;
export type Mockup = z.infer<typeof mockupSchema>;
export type SpecSheet = z.infer<typeof sheetSchema>;
export type ProjectSlot = z.infer<typeof projectSlotSchema>;
export type ProjectsResponse = z.infer<typeof projectsResponseSchema>;
export type LandingEntry = z.infer<typeof landingEntrySchema>;
export type LandingsResponse = z.infer<typeof landingsResponseSchema>;
export type Idea = z.infer<typeof ideaSchema>;
export type ProjectFileResponse = z.infer<typeof projectFileResponseSchema>;
export type ChangelogLink = z.infer<typeof changelogLinkSchema>;
export type DeliveriesResponse = z.infer<typeof deliveriesResponseSchema>;
export type LandedPr = z.infer<typeof landedPrSchema>;
export type LandedPrsResponse = z.infer<typeof landedPrsResponseSchema>;
export type LandedPrDetail = z.infer<typeof landedPrDetailSchema>;
export type PrFilesResponse = z.infer<typeof prFilesResponseSchema>;

// `project` BR-30: what a folder offered to « Ajouter un projet » is: absent, empty (in no repository), a folder in no
// repository, one in a repository with no selo manifest, or a selo project attached or detached.
export const folderKindSchema = z.enum(["missing", "empty", "plain", "git", "attached", "detached"]).meta({ id: "FolderKind" });
const folderPathSchema = z.string().trim().min(1).max(1_000);
export const folderCheckQuerySchema = z.object({ path: folderPathSchema });
export const folderCheckSchema = z
  .object({
    path: z.string(),
    kind: folderKindSchema,
    // In a git repository; for a missing folder, its nearest existing parent: no new project there (BR-30).
    isInRepo: z.boolean(),
  })
  .meta({ id: "FolderCheck" });
// `project` BR-75: absent, the folder proposed for a new project (BR-74); empty, the top: Windows' drives.
export const folderListQuerySchema = z.object({ path: z.string().trim().max(1_000).optional() });
export const folderListSchema = z
  .object({
    // Empty for the list of drives.
    path: z.string(),
    // The `path` to ask to go up, empty for the list of drives; null at the top.
    parent: z.string().nullable(),
    folders: z.array(z.object({ name: z.string(), path: z.string() })),
    // More folders than the 500 given.
    isCut: z.boolean(),
  })
  .meta({ id: "FolderList" });
export const addProjectSchema = z
  .strictObject({
    path: folderPathSchema,
    // « Nouveau projet » or « Dossier existant ».
    kind: z.enum(["new", "existing"]),
    mode: z.enum(["attached", "detached"]),
    // sessions-live FR-61's « Mode auto », as the browser last remembered it, for a setup session.
    isAutoMode: z.boolean(),
    // `session` BR-68: the person's « lancer quand même ».
    isQuotaOverride: z.boolean().optional(),
  })
  // `project` BR-30: a new project is attached.
  .refine((b) => b.kind === "existing" || b.mode === "attached", { path: ["mode"], message: "A new project is attached" })
  .meta({ id: "AddProject" });
export const addedProjectSchema = z
  .object({
    // `project` BR-31: a setup session started, or the project rescanned.
    outcome: z.enum(["setup", "rescanned"]),
    session: launchedSessionSchema.nullable(),
    // The project listed once rescanned; null for a setup, listed once its manifest is written (BR-04).
    projectId: z.string().nullable(),
    // `project` BR-76: the add followed, as `GET /v1/project-setups` gives it.
    setupId: z.string(),
  })
  .meta({ id: "AddedProject" });
// `project` BR-76: `deferred`, « Confiance » of a project rescanned: asked at its first launch, nothing to wait for.
export const setupStateSchema = z.enum(["done", "working", "waiting", "stopped", "todo", "deferred"]).meta({ id: "SetupState" });
export const setupStepSchema = z.object({ step: z.enum(["folder", "trust", "setup", "commit", "listed", "devAgent"]), state: setupStateSchema }).meta({ id: "SetupStep" });
export const projectSetupSchema = z
  .object({
    // The folder's path as a project's id is made: every character but letters and digits a dash.
    id: z.string(),
    folder: z.string(),
    // A setup session started, or a selo project only rescanned.
    kind: z.enum(["setup", "rescanned"]),
    mode: z.enum(["attached", "detached"]),
    startedAt: z.iso.datetime(),
    // All six, in the order of the guide; `folder` reads `stopped` once the folder is gone.
    steps: z.array(setupStepSchema),
    // The setup's session: what it waits for, and the one « Répondre » and « Voir la session » open.
    session: z.object({ id: z.string(), state: sessionStateSchema, question: z.string().nullable(), permissionTool: z.string().nullable() }).nullable(),
    // `project` BR-77: « Reprendre » goes on, the CLI mode aside.
    canResume: z.boolean(),
    // The project once Selo Ops lists it, and its recorded dev agent (`dev-agent` BR-01).
    projectId: z.string().nullable(),
    devAgentId: z.string().nullable(),
  })
  .meta({ id: "ProjectSetup" });
export const projectSetupsResponseSchema = z.object({ setups: z.array(projectSetupSchema) }).meta({ id: "ProjectSetupsResponse" });
export const projectSetupParamsSchema = z.object({ id: z.string().min(1).max(1_000) });
export const resumeProjectSetupSchema = z
  .strictObject({
    // sessions-live FR-61's « Mode auto », as the browser last remembered it, for a new setup session.
    isAutoMode: z.boolean(),
    // `session` BR-68: the person's « lancer quand même ».
    isQuotaOverride: z.boolean().optional(),
  })
  .meta({ id: "ResumeProjectSetup" });
export const resumedProjectSetupSchema = z
  .object({
    // `project` BR-77: its session resumed, or a new setup session started.
    outcome: z.enum(["resumed", "started"]),
    sessionId: z.string().nullable(),
  })
  .meta({ id: "ResumedProjectSetup" });
// `project` BR-44: the update of a project « En retard ».
export const seloUpdateSchema = z
  .strictObject({
    // sessions-live FR-61's « Mode auto », as the browser last remembered it.
    isAutoMode: z.boolean(),
    // `session` BR-68: the person's « lancer quand même ».
    isQuotaOverride: z.boolean().optional(),
  })
  .meta({ id: "SeloUpdate" });
export type SeloUpdate = z.infer<typeof seloUpdateSchema>;
export type FolderKind = z.infer<typeof folderKindSchema>;
export type FolderCheck = z.infer<typeof folderCheckSchema>;
export type FolderList = z.infer<typeof folderListSchema>;
export type AddProject = z.infer<typeof addProjectSchema>;
export type AddedProject = z.infer<typeof addedProjectSchema>;
export type SetupState = z.infer<typeof setupStateSchema>;
export type SetupStep = z.infer<typeof setupStepSchema>;
export type ProjectSetup = z.infer<typeof projectSetupSchema>;
export type ResumeProjectSetup = z.infer<typeof resumeProjectSetupSchema>;
export type ResumedProjectSetup = z.infer<typeof resumedProjectSetupSchema>;

const problem = (description: string) => ({
  description,
  content: { "application/problem+json": { schema: problemDetailsSchema } },
});

registry.registerPath({
  method: "get",
  path: "/v1/projects",
  summary: "Every project of the ops export, its checkouts merged per repository, with its specs and blueprints",
  responses: {
    200: { description: "The projects", content: { "application/json": { schema: projectsResponseSchema } } },
  },
});

registry.registerPath({
  method: "get",
  path: "/v1/projects/{id}/blueprints/{name}",
  summary: "A blueprint's spec delta and Business decisions, which the projects list leaves out",
  request: { params: blueprintParamsSchema },
  responses: {
    200: { description: "The blueprint's detail", content: { "application/json": { schema: blueprintDetailSchema } } },
    404: problem("No such project, or no such blueprint in its checkouts"),
  },
});

registry.registerPath({
  method: "get",
  path: "/v1/projects/{id}/file",
  summary: "The raw Markdown of a planning file the export lists for the project, or its ideas or technical debt",
  request: { params: projectParamsSchema, query: projectFileQuerySchema },
  responses: {
    200: { description: "The file's text", content: { "application/json": { schema: projectFileResponseSchema } } },
    400: problem("The path is missing"),
    404: problem("No such project, a path the export does not list, or a file that cannot be read"),
  },
});

registry.registerPath({
  method: "get",
  path: "/v1/projects/{id}/changelog/links",
  summary: "Each entry of the project's changelog with the commit that wrote its line and the session that developed its work, read from git blame in the base checkout",
  request: { params: projectParamsSchema },
  responses: {
    200: { description: "The entries with a commit or a session found; none when git cannot read the history", content: { "application/json": { schema: changelogLinksResponseSchema } } },
    404: problem("No such project"),
  },
});

registry.registerPath({
  method: "get",
  path: "/v1/deliveries",
  summary: "Every project's changelog entries with a landing commit, its time, version and developing session, read from git blame in each base checkout",
  responses: {
    200: { description: "Each project with its entries, or the error git gave on its history", content: { "application/json": { schema: deliveriesResponseSchema } } },
  },
});

registry.registerPath({
  method: "get",
  path: "/v1/projects/{id}/landed",
  summary: "The project's landed PRs: the first-parent commits of its base branch adding a changelog entry, newest first, 30 git commits per page",
  request: { params: projectParamsSchema, query: landedPrsQuerySchema },
  responses: {
    200: { description: "One page of landed PRs", content: { "application/json": { schema: landedPrsResponseSchema } } },
    400: problem("A skip that is not a non-negative integer"),
    404: problem("No such project"),
    502: problem("git could not read the history (git_failed)"),
  },
});

registry.registerPath({
  method: "get",
  path: "/v1/projects/{id}/landed/{sha}",
  summary: "One landed PR: its changelog entries, body, version, session, and the files its commit changes against its parent with their diff",
  request: { params: landedPrParamsSchema },
  responses: {
    200: { description: "The PR; pr and files null when git no longer has the commit", content: { "application/json": { schema: landedPrDetailSchema } } },
    400: problem("A sha that is not hex"),
    404: problem("No such project"),
    502: problem("git could not read the commit (git_failed)"),
  },
});

registry.registerPath({
  method: "get",
  path: "/v1/projects/{id}/landings/{worktree}/files",
  summary: "The files an entry's branch changes against its merge base with the base branch, with their diff",
  request: { params: landingParamsSchema },
  responses: {
    200: { description: "The files; null when git no longer has the branch", content: { "application/json": { schema: prFilesResponseSchema } } },
    400: problem("Not a worktree name"),
    404: problem("No such project, or no entry for that worktree"),
    502: problem("git could not read the diff (git_failed)"),
  },
});

registry.registerPath({
  method: "get",
  path: "/v1/projects/{id}/landings",
  summary: "The project's landing entries, newest first, and the entry files that could not be read",
  request: { params: projectParamsSchema },
  responses: {
    200: { description: "The entries", content: { "application/json": { schema: landingsResponseSchema } } },
    404: problem("No such project"),
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/projects/{id}/landings/{worktree}/launch",
  summary: "Start the landing session of a « Prêt » entry in the project's checkout, in auto mode",
  request: { params: landingParamsSchema, body: { required: false, content: { "application/json": { schema: launchLandingSchema } } } },
  responses: {
    201: { description: "The landing session started", content: { "application/json": { schema: launchedSessionSchema } } },
    400: problem("Not a worktree name"),
    404: problem("No such project, or no entry for that worktree"),
    409: problem("An entry being landed (landing_not_ready), orphan (landing_orphan), held by its review (landing_held) or by a launched guided review (landing_guided_review), waiting for its test (landing_awaiting_test), « File de test » unknown, the project's settings file unreadable (test_queue_unreadable), a branch under test in the checkout (branch_under_test), « Lancer les sessions en CLI » off (cli_launch_off), a landing session already launched for this commit (landing_launched), another landing session of the project running (landing_running), or the quota at or above « Seuil de quota » without isQuotaOverride (quota_near)"),
    502: problem("Claude Code was not found (claude_not_found), or failed to start the session (launch_failed)"),
    504: problem("Claude Code did not return within 30 s (launch_timeout)"),
  },
});

const testRefusals = "a landing session of the project running (landing_running), the entry held by its review (landing_held) or by a launched guided review (landing_guided_review), a session at work in the main checkout (checkout_session_working), the checkout on another branch (checkout_other_branch) or holding changes not committed, given in `files` (checkout_dirty), another action of the queue under way (test_action_running), an installed selo-flow too old (plugin_too_old)";
const testBody = { required: false, content: { "application/json": { schema: launchLandingSchema } } } as const;
const taken = { description: "The branch taken", content: { "application/json": { schema: takenViewSchema } } };
const landingNotFound = problem("No such project, or no entry for that worktree");
registry.registerPath({
  method: "post",
  path: "/v1/projects/{id}/landings/{worktree}/test",
  summary: "« Tester »: put the project's main checkout on the entry's branch, updated with the base branch; `updating` with its conflicts, a session settling them, else `testing`; again on one still updating, or whose merge failed",
  request: { params: landingParamsSchema, body: testBody },
  responses: {
    200: taken,
    400: problem("Not a worktree name"),
    404: landingNotFound,
    409: problem(`« File de test » off (test_queue_off), the entry not waiting for its test (branch_not_waiting) or orphan (landing_orphan), a branch already under test (branch_under_test) or merging (merge_started), a merge without a test about to start (merge_pending), a session at work in its worktree (session_working), its worktree not freed (worktree_not_freed), ${testRefusals}, or the plugin's own refusal (test_failed)`),
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/projects/{id}/landings/{worktree}/validate",
  summary: "« Validé »: put the checkout back on the base branch and start the landing of the branch under test, `merging`, or `merge-failed` with its reason when it did not start; again on one whose merge failed",
  request: { params: landingParamsSchema, body: testBody },
  responses: {
    200: taken,
    400: problem("Not a worktree name"),
    404: landingNotFound,
    409: problem(`The branch not under test (branch_not_under_test), not ready to be validated (test_not_ready), waiting for the instance (instance_waited) or having lent it (instance_lent), or already merging (merge_started), « Lancer les sessions en CLI » off (cli_launch_off), the quota at or above « Seuil de quota » without isQuotaOverride (quota_near), ${testRefusals}, or the plugin's own refusal (test_failed): nothing started`),
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/projects/{id}/landings/{worktree}/problem",
  summary: "« Signaler un problème »: start a session that fixes it in the checkout, on the branch under test, `correcting` until it is done, then `retest`; again on a fix that stopped",
  request: { params: landingParamsSchema, body: { content: { "application/json": { schema: reportProblemSchema } } } },
  responses: {
    200: taken,
    400: problem("Not a worktree name, a text empty or over 2000 characters, more than 5 files, or one Selo Ops does not hold (attachment_unknown)"),
    404: landingNotFound,
    409: problem("The branch not under test (branch_not_under_test), its update not finished or its merge failed (test_not_ready), or merging (merge_started), a session at work in the main checkout (checkout_session_working), a landing running (landing_running), another action of the queue under way (test_action_running), « Lancer les sessions en CLI » off (cli_launch_off), or the quota at or above « Seuil de quota » without isQuotaOverride (quota_near): nothing changed"),
    502: problem("Claude Code was not found (claude_not_found), or failed to start the session (launch_failed)"),
    504: problem("Claude Code did not return within 30 s (launch_timeout)"),
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/projects/{id}/landings/{worktree}/abandon",
  summary: "« Abandonner »: take the branch under test out of the queue, neither merged nor deleted, its worktree made again and the checkout put back on the base branch",
  request: { params: landingParamsSchema },
  responses: {
    204: { description: "Out of the queue, its ticket back in « Construction »; its migrations, once tested, kept as a reminder" },
    400: problem("Not a worktree name"),
    404: landingNotFound,
    409: problem("The branch not under test (branch_not_under_test) or merging (merge_started), a session at work in the main checkout (checkout_session_working), a landing running (landing_running), the checkout on another branch (checkout_other_branch) or holding changes not committed, given in `files` (checkout_dirty), another action of the queue under way (test_action_running), an installed selo-flow too old (plugin_too_old), or the plugin's own refusal (test_failed, worktree_not_restored)"),
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/projects/{id}/test-queue/migrations-done",
  summary: "« C'est fait »: drop the reminder of the migrations an abandoned branch left; nothing for one that has none",
  request: { params: projectParamsSchema, body: { content: { "application/json": { schema: migrationsDoneSchema } } } },
  responses: { 204: { description: "Dropped" }, 400: problem("No branch"), 404: problem("No such project") },
});

registry.registerPath({
  method: "post",
  path: "/v1/projects/{id}/landings/{worktree}/merge-untested",
  summary: "« Merger sans test »: the person's yes to the merge of a branch without its test, started now, or once nothing holds the checkout",
  request: { params: landingParamsSchema, body: testBody },
  responses: {
    200: { description: "Started or queued", content: { "application/json": { schema: mergeUntestedSchema } } },
    400: problem("Not a worktree name"),
    404: landingNotFound,
    409: problem("« File de test » off (no_test_choice), the branch under test (branch_under_test) or merging (merge_started), held by its review (landing_held) or by a launched guided review (landing_guided_review), or a landing's own refusal"),
    502: problem("Claude Code was not found (claude_not_found), or failed to start the session (launch_failed)"),
    504: problem("Claude Code did not return within 30 s (launch_timeout)"),
  },
});

registry.registerPath({
  method: "put",
  path: "/v1/projects/{id}/landings/{worktree}/test-choice",
  summary: "Send a finished branch to « File de test » or to « File de merge »: its work's choice, or its own when no session is known",
  request: { params: landingParamsSchema, body: { content: { "application/json": { schema: landingChoiceSchema } } } },
  responses: {
    200: { description: "The choice", content: { "application/json": { schema: testChoiceSchema } } },
    400: problem("Not a worktree name"),
    404: landingNotFound,
    409: problem("« File de test » off (no_test_choice), the branch under test (branch_under_test), or its merge started (merge_started)"),
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/projects/{id}/landings/train",
  summary: "Start the release train of several « Prêt » entries: one landing session in the project's checkout, in auto mode",
  request: { params: projectParamsSchema, body: { content: { "application/json": { schema: launchTrainSchema } } } },
  responses: {
    201: { description: "The landing session started", content: { "application/json": { schema: launchedSessionSchema } } },
    400: problem("Fewer than two worktrees, one twice, or not a worktree name"),
    404: problem("No such project, or no entry for one of the worktrees"),
    409: problem("An entry not « Prêt » (landing_not_ready), orphan (landing_orphan), held by its review (landing_held) or by a launched guided review (landing_guided_review), waiting for its test (landing_awaiting_test) or whose landing session was launched (landing_launched), the detail naming its worktree; the project's settings file unreadable (test_queue_unreadable); a branch under test in the checkout (branch_under_test); « Lancer les sessions en CLI » off (cli_launch_off), another landing session of the project running (landing_running), or the quota at or above « Seuil de quota » without isQuotaOverride (quota_near)"),
    502: problem("Claude Code was not found (claude_not_found), or failed to start the session (launch_failed)"),
    504: problem("Claude Code did not return within 30 s (launch_timeout)"),
  },
});

registry.registerPath({
  method: "delete",
  path: "/v1/projects/{id}/landings/{worktree}",
  summary: "Delete the entry's file only, the worktree and its branch kept",
  request: { params: landingParamsSchema },
  responses: {
    204: { description: "The entry removed" },
    400: problem("Not a worktree name"),
    404: problem("No such project, or no entry for that worktree"),
    409: problem("The entry's branch is under test (branch_under_test), or its worktree, freed for its test, could not be made again (worktree_not_restored): nothing removed"),
    500: problem("The entry's file could not be deleted (landing_remove_failed)"),
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/projects/{id}/landings/{worktree}/open-folder",
  summary: "Open the entry's worktree folder in the file explorer of the machine Selo Ops runs on",
  request: { params: landingParamsSchema },
  responses: {
    204: { description: "The explorer started" },
    400: problem("Not a worktree name"),
    404: problem("No such project, or no entry for that worktree"),
    409: problem("git records no worktree at the entry's path (worktree_not_recorded), or that path is not a folder (worktree_folder_missing)"),
    502: problem("The explorer could not start (worktree_open_failed)"),
  },
});

registry.registerPath({
  method: "get",
  path: "/v1/projects/{id}/ideas",
  summary: "The project's ideas, read from its .planning/ideas.md, in the file's order",
  request: { params: projectParamsSchema },
  responses: {
    200: { description: "The ideas", content: { "application/json": { schema: ideasResponseSchema } } },
    404: problem("No such project"),
  },
});

registry.registerPath({
  method: "get",
  path: "/v1/projects/{id}/base-branch",
  summary: "The project's base branch, read from its base checkout's selo.yaml, and the local branches it may take",
  request: { params: projectParamsSchema },
  responses: {
    200: { description: "The base branch", content: { "application/json": { schema: baseBranchResponseSchema } } },
    404: problem("No such project"),
    409: problem("The base checkout has no readable selo.yaml (manifest_missing)"),
    502: problem("git could not list the branches (git_failed)"),
  },
});

registry.registerPath({
  method: "put",
  path: "/v1/projects/{id}/base-branch",
  summary: "Write the base_branch key of the base checkout's selo.yaml, the rest of the file kept, never committed",
  request: { params: projectParamsSchema, body: { content: { "application/json": { schema: saveBaseBranchSchema } } } },
  responses: {
    200: { description: "The base branch written", content: { "application/json": { schema: baseBranchResponseSchema } } },
    400: problem("Not a local branch of the checkout"),
    404: problem("No such project"),
    409: problem("A landing session of the project running (landing_running), a branch under test (branch_under_test), or no readable selo.yaml (manifest_missing)"),
    500: problem("selo.yaml could not be written (manifest_write_failed)"),
    502: problem("git could not list the branches (git_failed)"),
  },
});

registry.registerPath({
  method: "get",
  path: "/v1/projects/{id}/settings-overview",
  summary: "The project's settings: its manifest as the installed selo-feed resolves it, its mode, and a detached project's companion files",
  request: { params: projectParamsSchema },
  responses: {
    200: { description: "The settings, each part with its own error (selo_feed_missing, manifest_unreadable, companion_branch_missing, companion_unreadable)", content: { "application/json": { schema: settingsOverviewSchema } } },
    404: problem("No such project"),
  },
});

registry.registerPath({
  method: "get",
  path: "/v1/projects/{id}/scratchpad",
  summary: "The project's « Bloc-notes », empty until the person writes in it",
  request: { params: projectParamsSchema },
  responses: { 200: { description: "The text", content: { "application/json": { schema: projectScratchpadSchema } } }, 404: problem("No such project") },
});

registry.registerPath({
  method: "put",
  path: "/v1/projects/{id}/scratchpad",
  summary: "Replace the project's « Bloc-notes »",
  request: { params: projectParamsSchema, body: { content: { "application/json": { schema: projectScratchpadSchema } } } },
  responses: { 200: { description: "The text saved", content: { "application/json": { schema: projectScratchpadSchema } } }, 400: problem("A text missing or over 20 000 characters"), 404: problem("No such project") },
});

registry.registerPath({
  method: "get",
  path: "/v1/projects/{id}/push",
  summary: "The base branch's commits to push as git has them, the remote not asked, and why it cannot be pushed",
  request: { params: projectParamsSchema },
  responses: {
    200: { description: "The state", content: { "application/json": { schema: pushStateSchema } } },
    404: problem("No such project"),
  },
});

const PUSH_REFUSED = "The remote has commits the branch lacks (remote_ahead), or nothing can be pushed (push_unavailable, no_remote, branch_missing, upstream_other_name, nothing_to_push)";
registry.registerPath({
  method: "get",
  path: "/v1/projects/{id}/push/preview",
  summary: "Ask the remote where the base branch stands and list the commits a push would send, nothing fetched nor written",
  request: { params: projectParamsSchema },
  responses: {
    200: { description: "What a push would send", content: { "application/json": { schema: pushPreviewSchema } } },
    404: problem("No such project"),
    409: problem(PUSH_REFUSED),
    502: problem("Credentials missing or refused (credentials_refused), the remote out of reach or silent for 30 s (remote_unreachable), or git failed (git_failed); pushOutput holds what was said"),
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/projects/{id}/push",
  summary: "Push the base branch at the commit shown, on the person's click alone; answers once the push ended",
  request: { params: projectParamsSchema, body: { content: { "application/json": { schema: pushRequestSchema } } } },
  responses: {
    200: { description: "Pushed", content: { "application/json": { schema: pushResultSchema } } },
    400: problem("A value of the preview missing or malformed"),
    403: problem("Not asked by a page of Selo Ops"),
    404: problem("No such project"),
    409: problem(`Nothing pushed: the branch, the remote or what it holds is not what was shown (push_changed), another push runs (push_running), a landing session of the project runs (landing_running). ${PUSH_REFUSED}`),
    502: problem("Refused by the remote (credentials_refused, branch_protected, push_rejected), by the project's pre-push hook (hook_refused), the remote out of reach (remote_unreachable), the push never confirmed by it and maybe through (push_unconfirmed), or git failed (git_failed); pushOutput holds what was said"),
    504: problem("Stopped after 4 minutes, the push may have gone through (push_timeout)"),
  },
});

registry.registerPath({
  method: "get",
  path: "/v1/projects/{id}/worktrees/cleanup",
  summary: "The worktrees whose work is on the base branch, with their size and, for those never removed, the reason",
  request: { params: projectParamsSchema },
  responses: {
    200: { description: "The worktrees", content: { "application/json": { schema: cleanupPreviewSchema } } },
    404: problem("No such project"),
    502: problem("git could not list the worktrees (git_failed)"),
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/projects/{id}/worktrees/cleanup",
  summary: "Remove the worktrees named, each only while its work is on the base branch and nothing holds it, then their branches",
  request: { params: projectParamsSchema, body: { content: { "application/json": { schema: cleanupRequestSchema } } } },
  responses: {
    200: { description: "What was removed and what was not", content: { "application/json": { schema: cleanupResultSchema } } },
    400: problem("Not a list of worktree names"),
    404: problem("No such project"),
    409: problem("A landing session of the project running (landing_running)"),
    502: problem("git could not list the worktrees (git_failed)"),
  },
});

registry.registerPath({
  method: "get",
  path: "/v1/projects/folder",
  summary: "What a folder of this machine is, for « Ajouter un projet »: absent, empty, in no repository, in a repository with no selo manifest, or a selo project attached or detached",
  request: { query: folderCheckQuerySchema },
  responses: {
    200: { description: "The folder's kind, and whether it lies, or would lie, in a git repository", content: { "application/json": { schema: folderCheckSchema } } },
    400: problem("No path"),
    403: problem("A folder or a drive that cannot be read, or a share that does not answer (folder_unreadable)"),
    409: problem("A folder whose repository Selo Ops already lists as a project (already_listed)"),
    422: problem("A path not absolute (path_not_absolute), or a file (not_a_folder)"),
    502: problem("git could not read the folder (git_failed)"),
  },
});

registry.registerPath({
  method: "get",
  path: "/v1/folders",
  summary: "The folders of one folder of this machine, by their names alone, 500 at most, to choose one: the folder proposed for a new project without `path`, the drives with an empty one",
  request: { query: folderListQuerySchema },
  responses: {
    200: { description: "The folders, sorted by name, links to a folder included", content: { "application/json": { schema: folderListSchema } } },
    400: problem("A path too long"),
    403: problem("A folder that cannot be read (folder_unreadable)"),
    404: problem("A folder that does not exist (folder_missing)"),
    422: problem("A path not absolute (path_not_absolute), a network share's, never contacted (network_path), or a file (not_a_folder)"),
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/projects",
  summary: "Add a project: a new folder created and initialised, an existing one initialised when in no repository, then a setup session started in it, or a selo project already in the mode chosen rescanned by selo-feed",
  request: { body: { content: { "application/json": { schema: addProjectSchema } } } },
  responses: {
    201: { description: "The setup session started, or the project rescanned", content: { "application/json": { schema: addedProjectSchema } } },
    400: problem("An invalid body, or a new project asked detached"),
    403: problem("A folder or a drive that cannot be read, or a share that does not answer (folder_unreadable): nothing written"),
    409: problem("A folder whose repository Selo Ops already lists (already_listed), the same folder being added (add_in_progress), its setup starting, at work or waiting for the person (setup_running), a prerequisite of this add missing on the machine (prerequisites_missing), « Lancer les sessions en CLI » off while a setup session is needed (cli_launch_off), or the quota at or above « Seuil de quota » without isQuotaOverride (quota_near): nothing written; or a folder Claude Code does not trust (folder_not_trusted, its id in `untrusted`): the folder, its git init and its follow kept, the same add sent again as an existing folder going on from there"),
    422: problem("A path not absolute (path_not_absolute), a file (not_a_folder), an existing folder absent (folder_missing), a new project's folder not empty or in a repository (folder_not_new), a detached project asked attached (detached_to_attached), or selo-feed gone meanwhile (selo_feed_missing): nothing written"),
    502: problem("git could not read or initialise the folder (git_failed, git_init_failed), the folder could not be created (folder_create_failed), selo-feed's scan failed (rescan_failed), or Claude Code failed to start the session (claude_not_found, launch_failed)"),
    504: problem("Claude Code did not return within 30 s"),
  },
});

registry.registerPath({
  method: "get",
  path: "/v1/project-setups",
  summary: "The adds of a project followed step by step, newest first, each step read from the disk, git, the sessions and the export",
  responses: {
    200: { description: "The adds followed", content: { "application/json": { schema: projectSetupsResponseSchema } } },
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/project-setups/{id}/resume",
  summary: "Go on with a setup that stopped: its session resumed while it takes a reply, else a new setup session in the same folder and mode",
  request: { params: projectSetupParamsSchema, body: { content: { "application/json": { schema: resumeProjectSetupSchema } } } },
  responses: {
    200: { description: "The session resumed or started", content: { "application/json": { schema: resumedProjectSetupSchema } } },
    400: problem("An invalid body"),
    404: problem("No such add followed"),
    409: problem("A setup of that folder starting, at work or waiting for the person (setup_running), done (setup_done), or written with only its commit left and a session that takes no reply (commit_left), a prerequisite of a new session missing on the machine (prerequisites_missing), « Lancer les sessions en CLI » off (cli_launch_off), the quota at or above « Seuil de quota » without isQuotaOverride for a new session (quota_near), a folder Claude Code does not trust (folder_not_trusted, its id in `untrusted`), or a reply its session refuses (as POST /v1/sessions/{id}/reply): nothing started"),
    422: problem("The folder is gone (folder_missing)"),
    502: problem("Claude Code was not found (claude_not_found), or failed to start or resume the session (launch_failed, reply_failed, reply_copy)"),
    504: problem("Claude Code did not return within 30 s (launch_timeout, reply_timeout)"),
  },
});

registry.registerPath({
  method: "delete",
  path: "/v1/project-setups/{id}",
  summary: "Stop following an add: its folder and its session stay as they are",
  request: { params: projectSetupParamsSchema },
  responses: {
    204: { description: "No longer followed, whether it was or not" },
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/projects/{id}/selo-update",
  summary: "Bring a project behind up to date: one session in its main checkout running /selo-flow:setup update, whose questions and commit wait for the person",
  request: { params: projectParamsSchema, body: { content: { "application/json": { schema: seloUpdateSchema } } } },
  responses: {
    201: { description: "The update session started", content: { "application/json": { schema: launchedSessionSchema } } },
    400: problem("An invalid body"),
    404: problem("No such project"),
    409: problem("An update session of the project starting or still open (update_running), a landing session of the project running or starting (landing_running), a project not behind the developed selo-flow or of unknown version (not_behind), an installed selo-flow not newer than the project's version (plugin_not_newer), « Lancer les sessions en CLI » off (cli_launch_off), or the quota at or above « Seuil de quota » without isQuotaOverride (quota_near): nothing started"),
    502: problem("Claude Code was not found (claude_not_found), or failed to start the session (launch_failed)"),
    504: problem("Claude Code did not return within 30 s (launch_timeout)"),
  },
});
