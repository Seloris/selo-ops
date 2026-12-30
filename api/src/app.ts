import { join } from "node:path";
import express from "express";
import type { Database } from "./db/client.js";
import { agentToolsRoutes } from "./features/agent-tools/agent-tools.routes.js";
import { autoArchivedOf, createAgentToolService } from "./features/agent-tools/agent-tools.service.js";
import { attachmentsRoutes } from "./features/attachments/attachments.routes.js";
import { createAttachmentService } from "./features/attachments/attachments.service.js";
import { bugsRoutes } from "./features/bugs/bugs.routes.js";
import { createBugService } from "./features/bugs/bugs.service.js";
import type { FolderOpener } from "./features/bugs/bugs.opener.js";
import { buildsRoutes } from "./features/builds/builds.routes.js";
import type { ApiRestarter } from "./features/builds/builds.restarter.js";
import { createBuildService } from "./features/builds/builds.service.js";
import { dictationRoutes } from "./features/dictation/dictation.routes.js";
import { createDictationService } from "./features/dictation/dictation.service.js";
import type { Transcriber } from "./features/dictation/dictation.transcriber.js";
import { healthRoutes } from "./features/health/health.routes.js";
import { createLifeRepository } from "./features/life/life.repository.js";
import { lifeRoutes } from "./features/life/life.routes.js";
import { createLifeService } from "./features/life/life.service.js";
import { createVault } from "./features/life/life.vault.js";
import type { SessionLauncher } from "./features/launches/launches.launcher.js";
import { launchesRoutes } from "./features/launches/launches.routes.js";
import { createLaunchService } from "./features/launches/launches.service.js";
import { createQaHandoffRepository, createQaRunRepository } from "./features/qa/qa.repository.js";
import { qaRoutes } from "./features/qa/qa.routes.js";
import { createQaService } from "./features/qa/qa.service.js";
import { createSeloPluginReader } from "./features/prerequisites/prerequisites.plugins.js";
import { prerequisitesRoutes } from "./features/prerequisites/prerequisites.routes.js";
import { createPrerequisiteService } from "./features/prerequisites/prerequisites.service.js";
import type { PrerequisiteTools } from "./features/prerequisites/prerequisites.tools.js";
import { createPlanningReader } from "./features/projects/projects.planning.js";
import { createBaseBranchService } from "./features/projects/projects.basebranch.js";
import { createCleanupService, createWorktreeSweep } from "./features/projects/projects.cleanup.js";
import type { AutoCleanup } from "./features/projects/projects.schema.js";
import { createAutoLanding, createLandService } from "./features/projects/projects.land.js";
import { createJournalService } from "./features/projects/projects.journal.js";
import { createLandingReader } from "./features/projects/projects.landings.js";
import { createOnBaseReader } from "./features/projects/projects.onbase.js";
import { createLandedReader } from "./features/projects/projects.landed.js";
import type { Pusher } from "./features/push/push.pusher.js";
import { createNotificationRepository, createPushDeviceRepository } from "./features/push/push.repository.js";
import { pushRoutes } from "./features/push/push.routes.js";
import { createPushService } from "./features/push/push.service.js";
import { addProjectRoutes, landRoutes, projectsRoutes } from "./features/projects/projects.routes.js";
import { createProjectAddService } from "./features/projects/projects.add.js";
import { createFolderService, createNewProjectParentStore } from "./features/projects/projects.folders.js";
import { createProjectSetupService } from "./features/projects/projects.setups.js";
import { createSeloUpdateService, createSeloUpdateStore } from "./features/projects/projects.update.js";
import { createProjectPushService, type PushReach } from "./features/projects/projects.push.js";
import { createProjectScanner, type ProjectScanner } from "./features/projects/projects.scanner.js";
import { createSeloFeedManifestReader, createSettingsOverviewService, type SettingsOverviewService } from "./features/projects/projects.settings.js";
import { createAbandonedMigrationRepository, createProjectScratchpadRepository, createProjectTestBranchRepository } from "./features/projects/projects.repository.js";
import { createProjectScratchpadService } from "./features/projects/projects.scratchpad.js";
import { createMigrationReader } from "./features/projects/projects.migrations.js";
import { createTestRunService } from "./features/projects/projects.testruns.js";
import { createTestQueueService, createUnderTest } from "./features/projects/projects.testqueue.js";
import { branchInstanceOf, createInstanceReader, createInstanceTool, gitDirOf, isBaseCheckout, type InstanceTool } from "./features/projects/projects.instance.js";
import { createLandingTool } from "./features/projects/projects.landingtool.js";
import { createProjectService } from "./features/projects/projects.service.js";
import { createQuestionRepository } from "./features/questions/questions.repository.js";
import { createQuestionSheetRepository } from "./features/question-sheets/question-sheets.repository.js";
import { questionSheetsRoutes } from "./features/question-sheets/question-sheets.routes.js";
import { createQuestionSheetService } from "./features/question-sheets/question-sheets.service.js";
import { questionsRoutes } from "./features/questions/questions.routes.js";
import type { QuestionRunner } from "./features/questions/questions.runner.js";
import { createQuestionService } from "./features/questions/questions.service.js";
import { ticketsRoutes } from "./features/tickets/tickets.routes.js";
import { createTicketLinkReader, createTicketService, type SessionFacts } from "./features/tickets/tickets.service.js";
import { createSessionStepRepository } from "./features/tickets/tickets.repository.js";
import { workCommitsOf } from "./features/sessions/sessions.works.js";
import { todosRoutes } from "./features/todos/todos.routes.js";
import { createTodoService } from "./features/todos/todos.service.js";
import { createSlotReader } from "./features/projects/projects.slots.js";
import type { FrameProxies } from "./features/apps/apps.proxy.js";
import { appsRoutes } from "./features/apps/apps.routes.js";
import { createAppService } from "./features/apps/apps.service.js";
import { createAppSettingsStore } from "./features/apps/apps.settings.js";
import { createChangedFiles } from "./features/servers/servers.files.js";
import { serversRoutes } from "./features/servers/servers.routes.js";
import { mainOf, pluginOf, type ServerRunner } from "./features/servers/servers.runner.js";
import { createServerService } from "./features/servers/servers.service.js";
import { createServerSettingsStore } from "./features/servers/servers.settings.js";
import type { ServerSystem } from "./features/servers/servers.system.js";
import { createOpsExportReader, oncePerTurn, type ExportRun } from "./features/sessions/sessions.export.js";
import { createConversationReader } from "./features/sessions/sessions.conversation.js";
import { createGitDiffReader } from "./features/sessions/sessions.git.js";
import { createSessionLinkReader } from "./features/sessions/sessions.links.js";
import { createInstalledPluginReader } from "./features/sessions/sessions.plugins.js";
import { createOutsideSessionReader, isPidAlive, readStatusFiles } from "./features/sessions/sessions.outside.js";
import { createSessionArchiveRepository, createSessionConsultationRepository, createSessionFileReadingRepository, createSessionLandingRepository, createSessionLaunchedReviewRepository, createSessionLaunchRepository, createSessionNextLaunchRepository, createSessionLinkRepository, createSessionNameRepository, createSessionNoteRepository, createSessionOrchestratorRepository, createSessionParentRepository, createSessionStopRepository, createSessionTestChoiceRepository } from "./features/sessions/sessions.repository.js";
import { bugMonitorIdOf, createBugMonitor, type BugMonitorConfig } from "./features/sessions/sessions.bugmonitor.js";
import { createAgents, devAgentResumePromptOf, isAgentDisabled } from "./features/sessions/sessions.agents.js";
import { createDevAgents, devAgentIdsOf, devAgentsByProjectOf, disabledDevAgentIdsOf } from "./features/sessions/sessions.devagents.js";
import { createOrchestratorEvents, type EventDebounce, type SettlePoll } from "./features/sessions/sessions.orchestrators.js";
import { readSheetParts } from "./features/sessions/sessions.sheets.js";
import { createReplyQueue } from "./features/sessions/sessions.queue.js";
import { createInstanceTurns, createInstanceWaits } from "./features/sessions/sessions.instance.js";
import { createInstanceLoans } from "./features/sessions/sessions.loan.js";
import { createQuotaWaits } from "./features/sessions/sessions.quotawait.js";
import { createReviewService, createReviewStore, runKeyOf } from "./features/sessions/sessions.review.js";
import { createGuidedReviewService } from "./features/sessions/sessions.guided.js";
import { createCorrectionsSender } from "./features/sessions/sessions.corrections.js";
import { createLaunchedReviewService } from "./features/sessions/sessions.launched.js";
import { EDITOR_KEY, editorOf } from "./features/settings/settings.models.js";
import { DEV_AGENT_EVENTS_REMINDER } from "./features/launches/launches.prompt.js";
import { createProjectLogoService } from "./features/sessions/sessions.logos.js";
import { sessionsRoutes } from "./features/sessions/sessions.routes.js";
import { GUIDED_BODY_MAX, isLive, type Session, type SessionsResponse } from "./features/sessions/sessions.schema.js";
import { createSessionService, guidedHoldsOf, WORKTREE_ROOT, worktreeKeyOf, type StopPoll } from "./features/sessions/sessions.service.js";
import { createWaitFiles } from "./features/sessions/sessions.waits.js";
import { remoteRoutes } from "./features/remote/remote.routes.js";
import { createRemoteService } from "./features/remote/remote.service.js";
import { createReferenceReader } from "./features/plugin-versions/plugin-versions.reference.js";
import { pluginVersionsRoutes } from "./features/plugin-versions/plugin-versions.routes.js";
import { createPluginVersionService } from "./features/plugin-versions/plugin-versions.service.js";
import type { SessionStopper } from "./features/sessions/sessions.stopper.js";
import { createSettingsFile, isIgnoredByGit } from "./features/settings/settings.file.js";
import { createAppSettingsRepository } from "./features/settings/settings.repository.js";
import { settingsRoutes } from "./features/settings/settings.routes.js";
import { createSettingsService } from "./features/settings/settings.service.js";
import { AUTO_CLEANUP_KEY, isAutoCleanupOf, QUOTA_THRESHOLD_KEY, quotaThresholdOf } from "./features/settings/settings.models.js";
import { createDiskUsageService, type DiskFolders } from "./features/stats/stats.disk.js";
import { statsRoutes } from "./features/stats/stats.routes.js";
import { createStatsService } from "./features/stats/stats.service.js";
import { createTrustFile } from "./features/trust/trust.file.js";
import { trustRoutes, trustStepOpened } from "./features/trust/trust.routes.js";
import { createTrustService } from "./features/trust/trust.service.js";
import type { ClaudeTerminal } from "./features/trust/trust.terminal.js";
import type { UsageReader } from "./features/usage/usage.reader.js";
import { usageRoutes } from "./features/usage/usage.routes.js";
import { createUsageService } from "./features/usage/usage.service.js";
import type { Clock } from "./shared/clock.js";
import { errorHandler, rejectInvalidUtf8 } from "./shared/errors.js";
import { compressText } from "./shared/compress.js";
import { hostGuard } from "./shared/hosts.js";
import { createSharedReads } from "./shared/reads.js";
import { stripApiPrefix, webRoutes } from "./shared/web.js";

export interface AppContext {
  db: Database;
  clock: Clock;
  // The selo ops export folder, read on each request; written only for the phone mode and the answers to the waits (`session` BR-01).
  opsDir: string;
  // Claude Code's status files of running processes, read on each list, never written.
  claudeSessionsDir: string;
  // Claude Code's transcripts, read for the sessions outside selo, the permission waits and a session's conversation, never written.
  claudeProjectsDir: string;
  // Claude Code's list of installed plugins, read on each list for the selo plugins' versions, never written.
  claudePluginsFile: string;
  // Claude Code's user settings file: read when the settings window opens, its `env` block's SELO_ keys written on a save.
  claudeSettingsFile: string;
  // `project` BR-65, BR-66: Claude Code's own configuration, the folders it trusts: read before each launch, one mark written
  // on the person's click. Never a default: the tests and the demo give a temporary one.
  claudeConfigFile: string;
  // Estimates a to-do item's size (`todo` BR-02): Claude Code on Haiku with no tool in the server, a fake in the tests and the demo.
  todoEstimator: QuestionRunner;
  // `todo` BR-02: 60 s unless a test says otherwise.
  todoEstimateTimeoutMs?: number;
  // `session` BR-110: 3 minutes unless a test says otherwise.
  guidedListTimeoutMs?: number;
  // Starts a session in the background (`session` BR-24): Claude Code in the server, a fake in the tests and the demo.
  sessionLauncher: SessionLauncher;
  // Stops a CLI session (`session` BR-26): Claude Code in the server, a fake in the tests and the demo.
  sessionStopper: SessionStopper;
  // Sends the web pushes (app FR-15): web-push in the server, a fake in the tests and the demo.
  pusher: Pusher;
  // Transcribes a dictation (app FR-19): whisper.cpp in the server, a fake in the tests and the demo.
  transcriber: Transcriber;
  // Reads the account's usage quotas (sessions-live FR-104): Claude's usage endpoint in the server, a fake in the tests and the demo.
  usageReader: UsageReader;
  // `project` BR-74: the last folder proposed for a new project; the person's home in the server, a temporary one elsewhere.
  homeDir: string;
  // Opens the bug list's folder (`workbench` FR-06): the system's file explorer in the server, a fake in the tests and the demo.
  folderOpener: FolderOpener;
  // `app` FR-47: « Ouvrir Claude Code ici », a terminal window of the machine in the server, a fake in the tests and the demo.
  claudeTerminal: ClaudeTerminal;
  // `session` BR-29: how often, and how many times, a reply checks that the stopped process ended; 100 ms x 200, then 500 ms more,
  // unless a test says otherwise.
  replyStopPoll?: StopPoll;
  // `session` BR-80: how often a recreation reads the session writing its handover; 1 s unless a test says otherwise.
  handoverPollMs?: number;
  // `apps` FR-07: how long the frame check waits for the app's answer; 3 s unless a test says otherwise.
  appFrameTimeoutMs?: number;
  // `apps` FR-07: the proxies that show a refusing app; their own unless a test says otherwise.
  appFrameProxies?: FrameProxies;
  // `session` BR-42: the wait before a recipient's events go; 30 s quiet, 2 min at most, unless a test says otherwise.
  eventDebounce?: EventDebounce;
  // `dev-agent` BR-06: how long a dev agent's reset waits for what is on its way to it; `SETTLE_POLL` unless a test says otherwise.
  settlePoll?: SettlePoll;
  // `session` BR-29: whether a stopped session's process still exists; the system's unless a test says otherwise.
  isProcessAlive?: (pid: number) => boolean;
  // `project` BR-10: whether an export file's folder no longer exists; the system's unless a test says otherwise.
  isFolderGone?: (path: string) => boolean;
  // `app` FR-14: the names answered besides the machine's own (SELO_OPS_ALLOWED_HOSTS).
  allowedHosts?: string[];
  // `session` BR-39: the API's address an orchestrator posts its children to.
  apiUrl: string;
  // `desktop` FR-02: the built interface, served on the API's address when the server passes its folder (« Build »).
  webDir?: string | undefined;
  // `app` FR-22: the rebuild script's state file, read on each request; none (the demo): nothing pending.
  rebuildStateFile?: string | undefined;
  // `app` FR-27: the checkout's `dist/`, whose newest installer is read on each request; none: no installer.
  distDir?: string | undefined;
  // `app` FR-28: the app's own changelog, read on each request; none: an empty text.
  appChangelogFile?: string | undefined;
  // `app` FR-29: restarts this API through the desktop app, which gives its program in « Build »; none: refused.
  apiRestarter?: ApiRestarter | undefined;
  // `bug-monitor` BR-01, BR-06: Selo Ops' own checkout the monitor starts in, and the bug list's folder.
  bugMonitor: BugMonitorConfig;
  // `session` BR-55: the files attached to messages, stored and served by Selo Ops; absolute.
  attachmentsDir: string;
  // `server` BR-02: the installed selo plugin's manifest reader and run.mjs in the server, a fake in the tests and the demo.
  serverRunner: ServerRunner;
  // `server` BR-05, BR-09: the machine's ports and processes in the server, a fake in the tests and the demo.
  serverSystem: ServerSystem;
  // `server` BR-12: the installed plugin's `instance.mjs`, its own unless the demo says otherwise.
  instanceTool?: InstanceTool;
  // How long the polls share one read of the sessions and of the export (`shared/reads.ts`): 1 s in the server, none unless said.
  sharedReadsMs?: number;
  // `server` BR-05: how long the lists keep the process found on a port; the server gives 30 s, 0 (never) elsewhere.
  processKeptMs?: number;
  // `project` BR-31: lists a selo project through the installed selo-feed's scan; the plugin's own unless the demo says otherwise.
  projectScanner?: ProjectScanner;
  // `project` BR-67, BR-68: Claude Code found, git's identity, and what installs a selo plugin. Never a default: the tests and
  // the demo give a fake.
  prerequisiteTools: PrerequisiteTools;
  // `project` BR-81: the pushes this API may do. Never a default: the tests and the demo push to folders of this machine alone.
  pushReach: PushReach;
  // `project` BR-32: a project's settings, read through the installed selo-feed and git; a fixed one in the demo.
  settingsOverview?: SettingsOverviewService;
  // stats FR-12: the database's, builds', installers' and local files' folders to measure; none (tests, the demo): not shown.
  diskFolders?: DiskFolders | undefined;
}

// No sign-in: a local dashboard of the developer's own sessions, every route is public.
export function createApp({ db, clock, opsDir, claudeSessionsDir, claudeProjectsDir, claudePluginsFile, claudeSettingsFile, claudeConfigFile, todoEstimator, todoEstimateTimeoutMs, guidedListTimeoutMs, sessionLauncher, sessionStopper, pusher, transcriber, usageReader, homeDir, folderOpener, claudeTerminal, replyStopPoll, handoverPollMs, appFrameTimeoutMs, appFrameProxies, eventDebounce, settlePoll, isProcessAlive, isFolderGone, allowedHosts = [], webDir, rebuildStateFile, distDir, appChangelogFile, apiRestarter, apiUrl, bugMonitor, attachmentsDir, serverRunner, serverSystem, instanceTool = createInstanceTool({ pluginsFile: claudePluginsFile, apiUrl }), projectScanner = createProjectScanner({ pluginsFile: claudePluginsFile, opsDir }), prerequisiteTools, pushReach, settingsOverview, diskFolders = {}, sharedReadsMs = 0, processKeptMs = 0 }: AppContext) {
  const app = express();
  app.use(hostGuard(allowedHosts));
  if (webDir) app.use(stripApiPrefix);
  // `session` BR-98: a guided review's file of 512 KB goes past the default 100 KB body; the other routes keep the default.
  app.use("/v1/sessions/:id/guided-review", express.json({ limit: GUIDED_BODY_MAX, verify: rejectInvalidUtf8 }));
  app.use(express.json({ verify: rejectInvalidUtf8 }));
  // An action checks the export as it is now, never as a poll of the same turn read it (`oncePerTurn`).
  app.use((req, _res, next) => (req.method === "GET" ? next() : setImmediate(next)));
  const sharedReads = createSharedReads({ clock, forMs: sharedReadsMs });
  app.use(sharedReads.requests);
  app.use(compressText);
  const builds = createBuildService({ stateFile: rebuildStateFile, distDir, changelogFile: appChangelogFile, restarter: apiRestarter });
  // `app` FR-30: `tailscale serve` publishes the front over HTTPS under the machine's tailnet name (docs/phone-access.md).
  app.use(healthRoutes({ clock, builds, phoneUrl: allowedHosts[0] === undefined ? null : `https://${allowedHosts[0]}` }));
  const trust = createTrustService({ file: createTrustFile(claudeConfigFile), terminal: claudeTerminal });
  app.use(trustRoutes({ trust }));
  const exportOfTurn = oncePerTurn(createOpsExportReader(opsDir, isFolderGone));
  const opsExport = { read: () => sharedReads.read("export", exportOfTurn.read) };
  const attachments = createAttachmentService({ dir: attachmentsDir });
  app.use(attachmentsRoutes({ attachments }));
  const questionRepository = createQuestionRepository(db);
  const qaRunRepository = createQaRunRepository(db);
  const sessionLinks = createSessionLinkRepository(db);
  const sessionLaunches = createSessionLaunchRepository(db);
  const sessionNextLaunches = createSessionNextLaunchRepository(db);
  const appSettings = createAppSettingsRepository(db);
  const sessionNames = createSessionNameRepository(db);
  const sessionNotes = createSessionNoteRepository(db);
  const sessionParents = createSessionParentRepository(db);
  const sessionOrchestrators = createSessionOrchestratorRepository(db);
  const sessionStops = createSessionStopRepository(db);
  const slots = createSlotReader();
  // `todo` BR-02: the estimates' runs, hidden from the sessions outside selo as the questions' are.
  const estimateRuns = new Set<string>();
  const landingReader = createLandingReader();
  // `project` BR-64: what landed, read from the base branch during a test.
  const landed = createLandedReader({ landings: landingReader, git: createGitDiffReader() });
  const sessionLandings = createSessionLandingRepository(db);
  // Claude Code's user settings: the settings window's file (`settings` BR-01), and each model's auto-compact threshold (`session` BR-52).
  const claudeSettings = createSettingsFile(claudeSettingsFile);
  // `session` BR-93, BR-94, `project` BR-20: the reviews validated, their passes and line comments.
  const reviewStore = createReviewStore({ appSettings, clock });
  const installedPlugins = createInstalledPluginReader(claudePluginsFile);
  const fileReadings = createSessionFileReadingRepository(db);
  const ticketLinks = createTicketLinkReader();
  const launchedReviewRows = createSessionLaunchedReviewRepository(db);
  // `session` BR-68: the quota guard of every start and of the ticks' sends.
  const usage = createUsageService({ reader: usageReader, clock, threshold: async () => quotaThresholdOf(await appSettings.read(QUOTA_THRESHOLD_KEY)) });
  const isQuotaHeld = async () => (await usage.hold()) !== null;
  // `session` BR-116: the tickets and the projects reached at call time, built after.
  const disabledAgentIds = async () => {
    const monitorId = (await isAgentDisabled(appSettings, projects.projectIdOf(bugMonitor.root), "bugMonitor")) ? await bugMonitorIdOf(appSettings) : null;
    return new Set([...(await disabledDevAgentIdsOf(appSettings)), ...(monitorId === null ? [] : [monitorId])]);
  };
  const quotaWaits = createQuotaWaits({ appSettings, hold: usage.hold, isReplaced: (sessionId) => tickets.isReplaced(sessionId), disabledAgentIds, clock });
  // `server` BR-12 to BR-16: the one instance of a project's app, its record read and changed through the plugin alone.
  const instanceReader = createInstanceReader({ slots, landings: landingReader });
  const instanceWaits = createInstanceWaits({ reader: instanceReader, tool: instanceTool });
  const onBase = createOnBaseReader({ landings: sessionLandings, opsExport, clock });
  const sessionSteps = createSessionStepRepository(db);
  const consultations = createSessionConsultationRepository(db);
  const sessions = createSessionService({
    onBase,
    mergedSteps: async (ids) => new Set((await sessionSteps.list(ids)).flatMap((r) => (r.step === "merged" ? [r.sessionId] : []))),
    opsExport,
    sharedReads,
    fileReadings,
    launchedReviews: launchedReviewRows,
    guidedPlugin: (root) => pluginOf(claudePluginsFile, root)?.version ?? null,
    // Reached at call time, built after.
    onArchived: (id) => launchedReviews.forget(id),
    assertArchivable: (id) => launchedReviews.assertArchivable(id),
    quotaWaits,
    instanceWaits,
    outsideSessions: createOutsideSessionReader(claudeSessionsDir, claudeProjectsDir),
    archives: createSessionArchiveRepository(db),
    consultations,
    notes: sessionNotes,
    names: sessionNames,
    stops: sessionStops,
    stopper: sessionStopper,
    linkReader: createSessionLinkReader(claudeSessionsDir),
    links: sessionLinks,
    launches: sessionLaunches,
    nextLaunches: sessionNextLaunches,
    parents: sessionParents,
    orchestrators: sessionOrchestrators,
    installedPlugins,
    claudeSettings,
    git: createGitDiffReader(),
    conversations: createConversationReader(attachmentsDir),
    attachments,
    questionRuns: { runSessionIds: async () => new Set([...(await questionRepository.runSessionIds()), ...estimateRuns]) },
    launcher: sessionLauncher,
    appSettings,
    waitFiles: createWaitFiles(opsDir),
    slots,
    landingReader,
    landingLinks: sessionLandings,
    ticketLinks,
    // Built below: reached at call time.
    testQueue: { entryTests: (paths) => testQueue.entryTests(paths), restoreFor: (folder) => testQueue.restoreFor(folder), assertCheckoutFree: (folder, sessionId) => testQueue.assertCheckoutFree(folder, sessionId) },
    landed,
    reviews: reviewStore,
    // `session` BR-22, `researcher` BR-05: the questions are reached at call time, once built.
    tasks: async () => ({ research: await questionRepository.agentSessionIds(), follows: await questionRepository.successions(), recette: await qaRunRepository.agentSessionIds(), proposals: await questions.pendingBySession(), answered: await questionRepository.answeredBySession() }),
    // Reached at call time, the sheets built after.
    discussionFilter: () => questionSheets.discussionFilter(),
    ...(replyStopPoll === undefined ? {} : { replyStopPoll }),
    ...(isProcessAlive === undefined ? {} : { isProcessAlive }),
    clock,
  });
  const remote = createRemoteService({ opsDir, clock });
  app.use(remoteRoutes({ remote }));
  // `project` BR-18: the last pass of each project's own cleanup that removed worktrees, in memory, since the API started.
  const autoCleanups = new Map<string, AutoCleanup>();
  const projects = createProjectService({ opsExport, planning: createPlanningReader(), slots, landings: landingReader, folderOpener, lastAutoCleanup: (id) => autoCleanups.get(id) ?? null, landed });
  const journal = createJournalService({ projects, opsExport, git: createGitDiffReader(), landings: sessionLandings, landedRefOf: landed.refOf });
  // app FR-44: the selo plugins' versions against the developed ones (`project` BR-38).
  const seloUpdates = createSeloUpdateStore(appSettings);
  const pluginVersions = createPluginVersionService({ projects, sessions, installed: installedPlugins, reference: createReferenceReader(), openUpdates: (list) => seloUpdates.open(list) });
  app.use(pluginVersionsRoutes({ pluginVersions }));
  const serverSettings = createServerSettingsStore(appSettings);
  const isFixedPortsForced = async (projectId: string) => (await serverSettings.read()).projects[projectId]?.isFixedPortsForced === true;
  app.use(projectsRoutes({ projects, journal, scratchpads: createProjectScratchpadService({ projects, scratchpads: createProjectScratchpadRepository(db) }), settingsOverview: settingsOverview ?? createSettingsOverviewService({ projects, git: createGitDiffReader(), manifests: createSeloFeedManifestReader({ pluginsFile: claudePluginsFile }), isFixedPortsForced }) }));
  // `server` BR-01 to BR-11: the dev servers of each project's checkouts; the keeper's tick runs in the server alone.
  const servers = createServerService({
    projects,
    slots,
    instances: instanceReader,
    runner: serverRunner,
    system: serverSystem,
    settings: serverSettings,
    processKeptMs,
    // `servers` FR-03: a session's title (`session` BR-75), the list's; open while neither ended nor archived, linked while not archived.
    sessions: async (withTitles) => {
      const titles = withTitles ? new Map((await sessions.all()).sessions.map((s) => [s.id, s.title])) : new Map<string, string>();
      // An archive covers the run it was made on (`session` BR-09).
      const archivedRuns = new Map((await createSessionArchiveRepository(db).list()).map((a) => [a.sessionId, a.runId]));
      return new Map(
        opsExport.read().sessions.map((s) => {
          const currentRun = (s.current ?? s.runs.find((r) => !r.agentId))?.id;
          const isArchived = currentRun !== undefined && archivedRuns.get(s.sessionId) === currentRun;
          return [s.sessionId, { title: titles.get(s.sessionId) ?? null, isOpen: s.status !== "ended" && !isArchived, isLinkable: !isArchived }];
        }),
      );
    },
    changedFiles: createChangedFiles(),
    ownRoot: bugMonitor.root,
    clock,
  });
  app.use(serversRoutes({ servers }));
  // `apps` FR-01 to FR-06: the fronts of the base checkouts, started and stopped through the servers' own start and stop.
  app.use(appsRoutes({ apps: createAppService({ servers, settings: createAppSettingsStore(appSettings), ...(appFrameTimeoutMs === undefined ? {} : { frameTimeoutMs: appFrameTimeoutMs }), ...(appFrameProxies === undefined ? {} : { proxies: appFrameProxies }) }) }));
  app.use(
    statsRoutes({
      stats: createStatsService({ opsExport, questions: questionRepository, titles: async () => new Map((await sessions.all()).sessions.map((s) => [s.id, s.title])), clock }),
      disk: createDiskUsageService({ folders: () => ({ ...diskFolders, attachments: [attachmentsDir], worktrees: projects.worktreeRoots() }) }),
    }),
  );
  // `life` BR-01 to BR-08: LifeOS; its notes in the vault folder of « Coffre » (`settings` BR-37), its reminders through the push service.
  const lifeRepository = createLifeRepository(db);
  const vault = createVault({ appSettings, catalog: async () => ({ areas: await lifeRepository.areas(), projects: await lifeRepository.projects() }), clock });
  const testBranches = createProjectTestBranchRepository(db);
  const abandonedMigrations = createAbandonedMigrationRepository(db);
  const leavingTest = new Map<string, string>();
  const underTest = createUnderTest({ projects, branches: testBranches, leaving: leavingTest });
  const settings = createSettingsService({
    file: claudeSettings,
    // `settings` BR-08: the project's own file, personal and never versioned, in its base checkout.
    projectFile: (id) => createSettingsFile(join(projects.rootOf(id), ".claude", "settings.local.json"), { isLinkRefused: true }),
    isProjectFileIgnored: (id) => isIgnoredByGit(projects.rootOf(id), ".claude/settings.local.json"),
    installedPlugin: (id) => pluginOf(claudePluginsFile, projects.rootOf(id))?.version ?? null,
    underTest,
    appSettings,
    remote,
    vault,
  });
  app.use(settingsRoutes({ settings }));
  app.use(dictationRoutes({ dictation: createDictationService({ appSettings, transcriber }) }));
  const bugs = createBugService({ bugsDir: bugMonitor.bugsDir, root: bugMonitor.root, appSettings, projects, clock });
  // `project` BR-55: the worktrees held by a launched guided review.
  const guidedHolds = async () => guidedHoldsOf(await launchedReviewRows.states(), opsExport.read().sessions);
  // `dev-agent` BR-19: the project of this checkout, or of the base checkout of its worktree when the export does not list it;
  // never a project whose folder merely holds this one.
  const seloOpsProjectId = () => projects.projectIdOf(bugMonitor.root) ?? projects.projectIdOf(mainOf(bugMonitor.root));
  const launches = createLaunchService({ projects, trust, guidedHolds, sessions, appSettings, launcher: sessionLauncher, links: sessionLinks, launches: sessionLaunches, nextLaunches: sessionNextLaunches, parents: sessionParents, landings: sessionLandings, orchestrators: sessionOrchestrators, names: sessionNames, notes: sessionNotes, bugs, attachments, apiUrl, tickets: { sessionLaunched: (projectId, ticketId, sessionId, workProjectId) => tickets.sessionLaunched(projectId, ticketId, sessionId, workProjectId), childLaunched: (projectId, parentId, sessionId) => tickets.childLaunched(projectId, parentId, sessionId), nextLaunched: (projectId, parentId, sessionId, workProjectId) => tickets.nextLaunched(projectId, parentId, sessionId, workProjectId), createdWithSession: (projectId, sessionId, title, request) => tickets.createdWithSession(projectId, sessionId, title, request) }, chooseTest: (sessionId, isTested) => testQueue.choose(sessionId, isTested), checkout: { assertCheckoutFree: (folder) => testQueue.assertCheckoutFree(folder), restoreForLaunch: (projectId, folder, command) => testQueue.restoreForLaunch(projectId, folder, command) }, usage, specQueue: { holderOf: (...a) => orchestratorEvents.holderOf(...a), hold: (...a) => orchestratorEvents.hold(...a), recordTouches: (...a) => orchestratorEvents.recordTouches(...a), forgetLaunches: (...a) => orchestratorEvents.forgetLaunches(...a) }, seloOpsProjectId, clock, ...(handoverPollMs === undefined ? {} : { handoverPollMs }) });

  // `project` BR-20: the reviews the person validated.
  const validatedReviews = async () => new Set((await reviewStore.read()).validated);
  // `session` BR-49: a landing session of the project running or starting.
  const isLandingRunning = async (id: string, list?: SessionsResponse) => launches.isLandingStarting(id) || (await launches.runningLandingSession(id, list)) !== null;
  // `project` BR-56, `ticket` BR-31: « File de test », and each work's choice to be tested or not.
  const testChoices = createSessionTestChoiceRepository(db);
  const migrationsOf = createMigrationReader();
  // `server` BR-14, `project` BR-78: the instance lent on the person's click, and what the branch under test misses meanwhile.
  const instanceOfBranch = (root: string, branch: string) => branchInstanceOf(instanceReader.read(gitDirOf(root)), branch);
  const instanceLoans = createInstanceLoans({ reader: instanceReader, tool: instanceTool, slots, sessions, servers, appSettings, assertSendable: () => launches.assertSetupLaunchable(false), isGiver: () => isBaseCheckout(bugMonitor.root), clock });
  const landingTool = createLandingTool({ pluginsFile: claudePluginsFile, apiUrl });
  const testQueue = createTestQueueService({
    projects,
    projectIds: () => projects.ids(),
    sessions,
    files: () => opsExport.read().sessions,
    stateOf: settings.testQueueOf,
    underTest,
    branches: testBranches,
    abandoned: abandonedMigrations,
    appSettings,
    launches,
    choices: testChoices,
    ticketLinks,
    chooseTicket: (projectId, ticketId, isTested) => tickets.choose(projectId, ticketId, isTested),
    tool: landingTool,
    migrationsOf,
    validatedReviews,
    guidedHolds,
    isLandingRunning,
    instances: { ofBranch: instanceOfBranch, hasPlaces: (root) => (instanceReader.read(gitDirOf(root))?.places.length ?? 0) > 0, restartFailure: instanceLoans.restartFailure },
    clock,
  });

  const push = createPushService({ appSettings, devices: createPushDeviceRepository(db), notifications: createNotificationRepository(db), pusher, reminders: reviewStore, clock });
  app.use(pushRoutes({ push }));
  const life = createLifeService({ life: lifeRepository, vault, remind: (r) => push.remind(r), clock });
  app.use(lifeRoutes({ life, vault }));
  app.use(usageRoutes({ usage }));
  app.use(buildsRoutes({ builds }));
  const bugMonitors = createBugMonitor({ appSettings, stops: sessionStops, sessions, projects, launches, launcher: sessionLauncher, links: sessionLinks, parents: sessionParents, names: sessionNames, notes: sessionNotes, config: bugMonitor, apiUrl, clock, debounce: eventDebounce, isHeld: isQuotaHeld });
  // `workbench` FR-11, FR-35: the Dashboard Projet's landings, the only ones.
  const land = createLandService({ projects, onBase, launch: (projectId, input, flags) => launches.launch(projectId, input, flags), launchedLandings: launches.launchedLandings, isLandingStarting: launches.isLandingStarting, runningLandingSession: launches.runningLandingSession, stopInWorktrees: (paths) => sessions.stopInWorktrees(paths), validatedReviews, guidedHolds, testQueue, migrationsOf, clock });
  // `project` BR-58 to BR-62: the branch tested in the main checkout, fixed there, merged or abandoned, and those that skip their test.
  const testRuns = createTestRunService({ projects, projectIds: () => projects.ids(), sessions, launches, land, leaving: leavingTest, testQueue, underTest, branches: testBranches, abandoned: abandonedMigrations, tickets: { fixLaunched: (...a) => tickets.fixLaunched(...a), abandonedMark: (...a) => tickets.abandonedMark(...a) }, attachments, tool: landingTool, instanceOfBranch, isMergeAuto: (id) => settings.isAutoLanding(id), clock });
  // `workbench` FR-58: refused while a landing runs or starts, as the queue says (`session` BR-49).
  const baseBranch = createBaseBranchService({ projects, git: createGitDiffReader(), isLandingRunning, underTest });
  // `workbench` FR-59: refused while a landing runs or starts, as the base branch's save.
  const cleanup = createCleanupService({
    projects,
    onBase,
    // A question sheet's discussion holds its folder too; a session ended, open for its work alone (`session` BR-117), none.
    liveFolders: async () => (await sessions.all()).sessions.filter(isLive).map((s) => s.folder),
    isLandingRunning,
    guidedHolds,
    clock,
  });
  // `project` BR-18: a fresh pass of the cleanup on its own, whose tick the server runs on a timer and the tests by hand.
  const worktreeSweep = () =>
    createWorktreeSweep({
      cleanup,
      projectIds: () => projects.ids(),
      isOn: async () => isAutoCleanupOf(await appSettings.read(AUTO_CLEANUP_KEY)),
      landingProjects: async (ids) => {
        const list = await sessions.list();
        const running = await Promise.all(ids.map(async (id) => ((await isLandingRunning(id, list)) ? [id] : [])));
        return new Set(running.flat());
      },
      record: (id, last) => autoCleanups.set(id, last),
      clock,
    });
  // `settings` BR-35: Selo Ops' own landings, a fresh loop per call, whose tick the server runs on a timer and the tests by hand.
  const autoLanding = () =>
    createAutoLanding({
      land,
      projectIds: () => projects.ids(),
      isMergeAuto: (id) => settings.isAutoLanding(id),
      isLandingRunning,
    });
  // `workbench` FR-86 to FR-88: a base branch pushed; no launch, timer nor agent's tool is given it (`project` BR-81).
  const projectPush = createProjectPushService({ projects, isLandingRunning, scanner: projectScanner, ownRoot: bugMonitor.root, reach: pushReach });
  app.use(landRoutes({ land, baseBranch, cleanup, projectPush, testQueue, testRuns }));
  app.use(launchesRoutes({ launches }));
  const prerequisites = createPrerequisiteService({ tools: prerequisiteTools, plugins: createSeloPluginReader({ pluginsFile: claudePluginsFile, settingsFile: claudeSettingsFile, mainCheckout: mainOf(bugMonitor.root) }) });
  app.use(prerequisitesRoutes({ prerequisites }));
  const newProjectParents = createNewProjectParentStore(appSettings);
  const projectSetups = createProjectSetupService({ appSettings, projects, sessions, launches, prerequisites, git: createGitDiffReader(), clock });
  app.use(addProjectRoutes({ adds: createProjectAddService({ projects, launches, prerequisites, git: createGitDiffReader(), scanner: projectScanner, parents: newProjectParents, setups: projectSetups }), setups: projectSetups, folders: createFolderService({ projects, parents: newProjectParents, homeDir }), updates: createSeloUpdateService({ projects, sessions, launches, pluginVersions, installedFor: (root) => pluginOf(claudePluginsFile, root)?.version ?? null, isLandingRunning, updates: seloUpdates }) }));
  const orchestratorEvents = createOrchestratorEvents({ appSettings, orchestrators: sessionOrchestrators, parents: sessionParents, stops: sessionStops, sessions, devAgents: { ids: () => devAgentIdsOf(appSettings), disabledIds: () => disabledDevAgentIdsOf(appSettings), footer: DEV_AGENT_EVENTS_REMINDER }, apiUrl, clock, debounce: eventDebounce, isHeld: isQuotaHeld, sheetParts: (projectId, sheet) => readSheetParts(projects.rootOf(projectId), sheet), startLaunch: (orchestratorId, args) => launches.startHeld(orchestratorId, args), settlePoll });
  const devAgents = createDevAgents({ appSettings, projects, launches, launcher: sessionLauncher, links: sessionLinks, names: sessionNames, notes: sessionNotes, parents: sessionParents, orchestrators: sessionOrchestrators, nextLaunches: sessionNextLaunches, orchestratorEvents, bugs, notify: push, sessions, assertCheckoutFree: testQueue.assertCheckoutFree, clock });
  const todos = createTodoService({ projects, runner: todoEstimator, devAgents, clock, estimateRuns, ...(todoEstimateTimeoutMs === undefined ? {} : { estimateTimeoutMs: todoEstimateTimeoutMs }) });
  // `researcher` BR-04: Selo Ops' own project, whose « Bug » proposals go to the bug list.
  const seloOps = () => {
    const id = projects.projectIdOf(bugMonitor.root);
    return id === null ? null : { id, name: projects.launchTarget(id, bugMonitor.root).name, folder: bugMonitor.root };
  };
  const questions = createQuestionService({
    questions: questionRepository,
    projects,
    launches,
    sessions,
    appSettings,
    devAgents,
    ideas: todos,
    bugs,
    seloOps,
    tickets: { reported: (projectId, bug) => tickets.reported(projectId, bug), update: (projectId, id, patch, researchSessionId) => void tickets.update(projectId, id, patch, researchSessionId).catch(() => undefined), revised: (projectId, researchId, fiche, researchSessionId) => void tickets.revised(projectId, researchId, fiche, researchSessionId).catch(() => undefined) },
    apiUrl,
    usage,
    clock,
  });
  app.use(questionsRoutes({ questions }));
  // `ticket` BR-01 to BR-10: the board's tickets, read from the project's files and its bug list, moved by its sessions.
  const tickets = createTicketService({
    sharedReads,
    projects,
    bugs,
    links: (projectId) => journal.changelogLinks(projectId),
    // `session` BR-91: with its main run's lane and skill, whether its blueprint is committed (no longer « Brouillon » in any
    // checkout's export), and its work's commits.
    sessionsById: () => {
      const exported = opsExport.read();
      // `session` BR-93: the review a « Job done » run asks while it waits on the person (not `none`, not validated).
      const validatedRuns = new Set(reviewStore.snapshot().validated);
      const pendingReviewOf = (sessionId: string, run: ExportRun) => (run.phase === "job-done" && run.review != null && run.review.kind !== "none" && !validatedRuns.has(runKeyOf(sessionId, run.id)) ? run.review : null);
      const committed = new Set(exported.projects.flatMap((p) => p.blueprints.flatMap((b) => (b.state === "draft" ? [] : [b.file.replace(/\\/g, "/").replace(/^.*\//, "")]))));
      return new Map(
        exported.sessions.map((s): [string, SessionFacts] => {
          const run = s.current ?? s.runs.find((r) => !r.agentId);
          // `session` BR-92: its newest main run, so that a run id never flips between two reads of the same run.
          const latest = s.current ?? s.runs.filter((r) => !r.agentId).sort((a, b) => Date.parse(b.since) - Date.parse(a.since))[0];
          // `session` BR-116: at work until its quota's reset, its process ended or not.
          // BR-118: the same while it waits for the app's one instance, or asking the person.
          const waitState = quotaWaits.isWaiting(s.sessionId) ? "working" : instanceWaits.stateOf(s.sessionId);
          return [
            s.sessionId,
            {
              state: s.status === "ended" && waitState === null ? "ended" : "live",
              worktree: worktreeKeyOf(s.root),
              phase: waitState ?? run?.phase ?? null,
              run: latest == null ? null : { id: latest.id, flow: latest.flow ?? "free", skill: latest.skill ?? null, isBlueprintCommitted: latest.blueprint != null && committed.has(`${latest.blueprint}.md`), review: pendingReviewOf(s.sessionId, latest) },
              commits: workCommitsOf(s),
            },
          ];
        }),
      );
    },
    isWorkOnBase: (projectId, sessionId, commits) => {
      try {
        const { root, baseBranch } = projects.baseOf(projectId);
        return onBase.isWorkOnBase(root, baseBranch ?? "main", sessionId, commits);
      } catch {
        // A project gone from the export.
        return Promise.resolve(null);
      }
    },
    devAgents,
    research: (projectId, text, followsSessionId, subject) => questions.research(projectId, { text }, followsSessionId, subject),
    deepen: (projectId, sessionId, text) => questions.deepen(projectId, sessionId, text),
    runner: todoEstimator,
    appSettings,
    attachments,
    // `ticket` BR-24, BR-25: its orchestrator started, resumed through a reply while it is not gone, busy while its events or chains wait.
    orchestrators: {
      launch: (projectId, input) => launches.launch(projectId, input),
      resume: async (sessionId, prompt) => {
        const session = (await sessions.list()).sessions.find((s) => s.id === sessionId);
        if (session === undefined || session.replyBlock === "archived" || session.replyBlock === "gone") return false;
        await sessions.reply(sessionId, { prompt, runId: session.runId });
        return true;
      },
      isBusy: async (sessionId) => (await orchestratorEvents.hasQueued(sessionId)) || (await orchestratorEvents.chainsOf(sessionId)).length > 0,
    },
    projectIds: () => projects.ids(),
    // `ticket` BR-27, BR-30: the sessions list's, archived ones included; BR-29: « Arrêter ».
    listed: async () => (await sessions.list()).sessions,
    stopSession: (sessionId) => sessions.stop(sessionId),
    steps: sessionSteps,
    // `project` BR-20, `ticket` BR-29.
    reviews: { validated: () => reviewStore.snapshot().validated, correct: async (id, text) => reviews.corrections(id, { runId: (await sessions.one(id)).runId, points: [], text }, false) },
    testQueue: { isOn: settings.isTestQueueOn, locksOf: testQueue.locksOf, choices: testChoices, underTest, report: (projectId, worktree, text) => testRuns.report(projectId, worktree, text) },
    clock,
    estimateRuns,
    ...(todoEstimateTimeoutMs === undefined ? {} : { estimateTimeoutMs: todoEstimateTimeoutMs }),
  });
  app.use(ticketsRoutes({ tickets }));
  const qa = createQaService({ projects, sessions, launches, runs: qaRunRepository, handoffs: createQaHandoffRepository(db), devAgents, clock });
  // `session` BR-59: the messages typed while a session works, sent on the watch's tick.
  // `session` BR-94: validation and corrections, the tickets' corrections included (`ticket` BR-29).
  const reviews = createReviewService({ store: reviewStore, sessions, reply: (id, body) => replyQueue.reply(id, body), land, askMerge: testRuns.askMerge, projects });
  // `session` BR-97 to BR-100: a guided review, the person's reading kept, their word as replies.
  const guidedReviews = createGuidedReviewService({ sessions, launched: { sourceOf: (...a) => launchedReviews.sourceOf(...a), edits: (id) => launchedReviews.edits(id), end: (id) => launchedReviews.end(id), send: (...a) => launchedReviews.send(...a) }, readings: fileReadings, reply: (id, body) => replyQueue.reply(id, body), git: createGitDiffReader(), clock, isFormatOn: async () => editorOf(await appSettings.read(EDITOR_KEY)).isFormatOnValidate });
  // `session` BR-109, BR-110: a guided review launched on a finished session, its list prepared by one headless run.
  const launchedReviews = createLaunchedReviewService({
    sessions,
    reviews: launchedReviewRows,
    archives: createSessionArchiveRepository(db),
    readings: fileReadings,
    isLanding: async (folder) => {
      const worktree = WORKTREE_ROOT.exec(folder.replace(/\\/g, "/"))?.[0];
      const projectId = worktree === undefined ? undefined : projects.projectIdsHolding([worktree])[0];
      return worktree !== undefined && projectId != null && (await land.isLandingWorktree(projectId, worktree));
    },
    isTesting: async (folder) => {
      const worktree = WORKTREE_ROOT.exec(folder.replace(/\\/g, "/"))?.[0];
      return worktree !== undefined && (await testQueue.entryTests([worktree])).get(worktreeKeyOf(worktree) ?? "")?.isUnderTest === true;
    },
    restoreFor: (folder) => testQueue.restoreFor(folder),
    // `session` BR-111.
    corrections: createCorrectionsSender({ reviews: launchedReviewRows, readings: fileReadings, git: createGitDiffReader(), reply: (id, body) => replyQueue.reply(id, body), launches, projects, sessions, parents: sessionParents, names: sessionNames, clock }),
    git: createGitDiffReader(),
    manifests: createSeloFeedManifestReader({ pluginsFile: claudePluginsFile }),
    runner: todoEstimator,
    hiddenRuns: estimateRuns,
    clock,
    ...(guidedListTimeoutMs === undefined ? {} : { timeoutMs: guidedListTimeoutMs }),
  });
  const replyQueue = createReplyQueue({ appSettings, sessions: { list: sessions.all, reply: sessions.reply }, stops: sessionStops, attachments, quotaWaits, clock, isHeld: isQuotaHeld, onSettled: (id, itemIds, isSent) => questionSheets.queueSettled(id, itemIds, isSent), isRotating: (id) => orchestratorEvents.isRotating(id) });
  const instanceTurns = createInstanceTurns({ waits: instanceWaits, reader: instanceReader, tool: instanceTool, sessions, replyQueue, loans: instanceLoans, roots: projects.roots, appSettings, isHeld: isQuotaHeld, isGiver: () => isBaseCheckout(bugMonitor.root), disabledAgentIds,
    isLive: (id) => readStatusFiles(claudeSessionsDir).some((f) => f.sessionId === id && isPidAlive(f.pid)),
    hasRunningTask: (id) => opsExport.read().sessions.find((f) => f.sessionId === id)?.backgroundTasks?.some((t) => t.status === "running") === true,
    clock });
  // After the monitor, whose row they serve (sessions-live FR-103).
  const agents = createAgents({ appSettings, projects, sessions, bugMonitor: bugMonitors, devAgents, devAgentResume: { prompt: devAgentResumePromptOf(apiUrl), given: (id) => orchestratorEvents.apiUrlGiven(id) }, pendingProposals: () => questions.pendingProposals(), lastRecettes: () => qa.lastRecettes(), replies: replyQueue, assertTrusted: trust.assertTrusted, whileReplaced: orchestratorEvents.whileReplaced });
  const questionSheets = createQuestionSheetService({ sheets: createQuestionSheetRepository(db), sessions, opsExport, replyQueue, launches, projects, apiUrl, clock });
  app.use(questionSheetsRoutes({ questionSheets }));
  app.use(sessionsRoutes({ sessions, devAgents, agents, replyQueue, orchestratorEvents, questionSheets, logos: createProjectLogoService({ appSettings }), reviews, guidedReviews, launchedReviews, testQueue, instanceTurns, instanceLoans }));
  // `session` BR-76: the tools of the orchestrators and dev agents, relayed by the selo plugin's proxy.
  app.use(agentToolsRoutes({ agentTools: createAgentToolService({ appSettings, orchestrators: sessionOrchestrators, parents: sessionParents, sessions, replyQueue, launches, projects, orchestratorEvents, devAgents, questions, tickets, land, cleanup, removeLanding: testQueue.removeEntry, pinnedIds: async () => new Set((await push.readChoice()).flagged), seloOpsProjectId }) }));
  app.use(todosRoutes({ todos }));
  app.use(bugsRoutes({ bugs }));
  app.use(qaRoutes({ qa }));
  if (webDir) app.use(webRoutes(webDir));
  app.use(trustStepOpened({ trust }));
  app.use(errorHandler);
  // app FR-15: a new watch of the sessions, whose tick the server runs on a timer and the tests by hand; one read of the
  // sessions per tick for the pushes, the orchestrators' events (`session` BR-42), the bug monitor (`bug-monitor` BR-02,
  // BR-03) and the children done (BR-40).
  const pinnedIds = async () => new Set((await push.readChoice()).flagged);
  // `session` BR-119, `settings` BR-42: read off the list first, so that a tick with nothing merged reads no project's file.
  const mergedToArchive = async (list: Session[]) => {
    const merged = autoArchivedOf(list, await pinnedIds(), new Map((await consultations.list()).map((c) => [c.sessionId, c.runId])));
    const holders = merged.length === 0 ? [] : projects.projectIdsHolding(merged.map((s) => s.folder));
    const on = new Set([...new Set(holders)].filter((id) => id !== null && settings.isAutoArchiveOn(id)));
    return merged.filter((_, i) => on.has(holders[i] ?? null));
  };
  // `session` BR-59: in this order, so that a message whose send starts meanwhile is seen on its way.
  const isMessaged = async (id: string) => (await replyQueue.list(id)).length > 0 || replyQueue.isReplying(id);
  const watch = () => {
    const pushes = push.watch();
    // `dev-agent` BR-15: its rotation is the person's reset (BR-06).
    // Messages queued while it worked go to it on this tick's queue send, as a reply on its way: never rotated under them.
    const events = orchestratorEvents.watch(
      async (devAgentId) => {
        const projectId = Object.entries(await devAgentsByProjectOf(appSettings)).find(([, id]) => id === devAgentId)?.[0];
        if (projectId !== undefined) await agents.reset(projectId, "devAgent");
      },
      async (devAgentId) => replyQueue.isReplying(devAgentId) || (await replyQueue.list(devAgentId)).length > 0,
    );
    // `bug-monitor` BR-14: its fresh start is the person's reset (BR-12).
    const monitor = bugMonitors.watch(async () => {
      const projectId = projects.projectIdOf(bugMonitor.root);
      if (projectId !== null) await agents.reset(projectId, "bugMonitor");
    });
    const devAgentWatch = devAgents.watch();
    const questionWatch = questions.watch();
    const qaWatch = qa.watch();
    return {
      async tick(): Promise<void> {
        // `session` BR-110: a request a restart cut starts again.
        await launchedReviews.tick();
        // `question-sheet` BR-13: a discussion reaches its sheet and its queued messages alone.
        const { list, all } = await sessions.both();
        const changed = await pushes.tick(list);
        // `dev-agent` BR-02, BR-05: its successor and its forgetting first, so that its events go to the right session.
        await devAgentWatch.tick(list);
        // `researcher` BR-06, `qa` BR-05: the researches' answers and the recettes' reports.
        await questionWatch.tick(list);
        await qaWatch.tick(list);
        await events.tick(list, changed);
        // `question-sheet` BR-03: the turn that ended, read before the queue starts another.
        await questionSheets.tick({ list, all });
        await replyQueue.tick(all);
        await monitor.tick(list, changed);
        await sessions.archiveDoneChildren(list.sessions, isMessaged);
        // After the events, so that a work chained after a session goes to its dev agent first (`session` BR-71).
        await sessions.archiveMerged(list.sessions, mergedToArchive, isMessaged);
        // `ticket` BR-27, `session` BR-91: the sessions waiting for a ticket attached, its sessions' steps kept, with the board shut.
        await tickets.attachTick(list.sessions);
      },
    };
  };
  // `life` BR-03, BR-06: the reminders' and the vault's ticks, which the server runs on timers and the tests by hand.
  return Object.assign(app, { pushWatch: watch, serverKeeper: servers, instanceQueue: { tick: instanceTurns.tick }, worktreeSweep, autoLanding, testQueue: { tick: async () => { await testRuns.tick(); await testQueue.freeTick(); } }, lifeReminders: { tick: () => life.remindersTick() }, vaultSync: { tick: () => vault.sync() } });
}
