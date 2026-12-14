import { join } from "node:path";
import express from "express";
import type { Database } from "./db/client.js";
import { agentToolsRoutes } from "./features/agent-tools/agent-tools.routes.js";
import { createAgentToolService } from "./features/agent-tools/agent-tools.service.js";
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
import { createPlanningReader } from "./features/projects/projects.planning.js";
import { createBaseBranchService } from "./features/projects/projects.basebranch.js";
import { createCleanupService, createWorktreeSweep } from "./features/projects/projects.cleanup.js";
import type { AutoCleanup } from "./features/projects/projects.schema.js";
import { createAutoLanding, createLandService } from "./features/projects/projects.land.js";
import { createJournalService } from "./features/projects/projects.journal.js";
import { createLandingReader } from "./features/projects/projects.landings.js";
import { DEFAULT_BASE_BRANCH } from "./features/projects/projects.manifest.js";
import type { Pusher } from "./features/push/push.pusher.js";
import { createNotificationRepository, createPushDeviceRepository } from "./features/push/push.repository.js";
import { pushRoutes } from "./features/push/push.routes.js";
import { createPushService } from "./features/push/push.service.js";
import { landRoutes, projectsRoutes } from "./features/projects/projects.routes.js";
import { createProjectService } from "./features/projects/projects.service.js";
import { createQuestionRepository } from "./features/questions/questions.repository.js";
import { createQuestionSheetRepository } from "./features/question-sheets/question-sheets.repository.js";
import { questionSheetsRoutes } from "./features/question-sheets/question-sheets.routes.js";
import { createQuestionSheetService } from "./features/question-sheets/question-sheets.service.js";
import { questionsRoutes } from "./features/questions/questions.routes.js";
import type { QuestionRunner } from "./features/questions/questions.runner.js";
import { createQuestionService } from "./features/questions/questions.service.js";
import { ticketsRoutes } from "./features/tickets/tickets.routes.js";
import { createTicketLinkReader, createTicketService } from "./features/tickets/tickets.service.js";
import { todosRoutes } from "./features/todos/todos.routes.js";
import { createTodoService } from "./features/todos/todos.service.js";
import { createSlotReader } from "./features/projects/projects.slots.js";
import { createChangedFiles } from "./features/servers/servers.files.js";
import { serversRoutes } from "./features/servers/servers.routes.js";
import type { ServerRunner } from "./features/servers/servers.runner.js";
import { createServerService } from "./features/servers/servers.service.js";
import { createServerSettingsStore } from "./features/servers/servers.settings.js";
import type { ServerSystem } from "./features/servers/servers.system.js";
import { createOpsExportReader } from "./features/sessions/sessions.export.js";
import { createConversationReader } from "./features/sessions/sessions.conversation.js";
import { createGitDiffReader } from "./features/sessions/sessions.git.js";
import { createSessionLinkReader } from "./features/sessions/sessions.links.js";
import { createInstalledPluginReader } from "./features/sessions/sessions.plugins.js";
import { createOutsideSessionReader } from "./features/sessions/sessions.outside.js";
import { createSessionArchiveRepository, createSessionConsultationRepository, createSessionLandingRepository, createSessionLaunchRepository, createSessionNextLaunchRepository, createSessionLinkRepository, createSessionNameRepository, createSessionNoteRepository, createSessionOrchestratorRepository, createSessionParentRepository, createSessionStopRepository } from "./features/sessions/sessions.repository.js";
import { createBugMonitor, type BugMonitorConfig } from "./features/sessions/sessions.bugmonitor.js";
import { createAgents, devAgentResumePromptOf } from "./features/sessions/sessions.agents.js";
import { createDevAgents, devAgentIdsOf, devAgentsByProjectOf, disabledDevAgentIdsOf } from "./features/sessions/sessions.devagents.js";
import { createOrchestratorEvents, type EventDebounce } from "./features/sessions/sessions.orchestrators.js";
import { createReplyQueue } from "./features/sessions/sessions.queue.js";
import { createReflections } from "./features/sessions/sessions.reflection.js";
import { createReviewService, createReviewStore } from "./features/sessions/sessions.review.js";
import { DEV_AGENT_EVENTS_REMINDER } from "./features/launches/launches.prompt.js";
import { createProjectLogoService } from "./features/sessions/sessions.logos.js";
import { sessionsRoutes } from "./features/sessions/sessions.routes.js";
import { createSessionService, worktreeKeyOf } from "./features/sessions/sessions.service.js";
import { createWaitFiles } from "./features/sessions/sessions.waits.js";
import { remoteRoutes } from "./features/remote/remote.routes.js";
import { createRemoteService } from "./features/remote/remote.service.js";
import type { SessionScreenReader } from "./features/sessions/sessions.screen.js";
import type { SessionStopper } from "./features/sessions/sessions.stopper.js";
import { createSettingsFile, isIgnoredByGit } from "./features/settings/settings.file.js";
import { createAppSettingsRepository } from "./features/settings/settings.repository.js";
import { settingsRoutes } from "./features/settings/settings.routes.js";
import { createSettingsService } from "./features/settings/settings.service.js";
import { AUTO_CLEANUP_KEY, isAutoCleanupOf, QUOTA_THRESHOLD_KEY, quotaThresholdOf } from "./features/settings/settings.models.js";
import { createDiskUsageService, type DiskFolders } from "./features/stats/stats.disk.js";
import { statsRoutes } from "./features/stats/stats.routes.js";
import { createStatsService } from "./features/stats/stats.service.js";
import type { UsageReader } from "./features/usage/usage.reader.js";
import { usageRoutes } from "./features/usage/usage.routes.js";
import { createUsageService } from "./features/usage/usage.service.js";
import type { Clock } from "./shared/clock.js";
import { errorHandler, rejectInvalidUtf8 } from "./shared/errors.js";
import { hostGuard } from "./shared/hosts.js";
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
  // Estimates a to-do item's size (`todo` BR-02): Claude Code on Haiku with no tool in the server, a fake in the tests and the demo.
  todoEstimator: QuestionRunner;
  // `todo` BR-02: 60 s unless a test says otherwise.
  todoEstimateTimeoutMs?: number;
  // Starts a session in the background (`session` BR-24): Claude Code in the server, a fake in the tests and the demo.
  sessionLauncher: SessionLauncher;
  // Stops a CLI session (`session` BR-26): Claude Code in the server, a fake in the tests and the demo.
  sessionStopper: SessionStopper;
  // Reads a CLI session's screen through its job's log (`session` BR-34): Claude Code in the server, a fake in the tests and the demo.
  sessionScreenReader: SessionScreenReader;
  // Sends the web pushes (app FR-15): web-push in the server, a fake in the tests and the demo.
  pusher: Pusher;
  // Transcribes a dictation (app FR-19): whisper.cpp in the server, a fake in the tests and the demo.
  transcriber: Transcriber;
  // Reads the account's usage quotas (sessions-live FR-104): Claude's usage endpoint in the server, a fake in the tests and the demo.
  usageReader: UsageReader;
  // Opens the bug list's folder (`workbench` FR-06): the system's file explorer in the server, a fake in the tests and the demo.
  folderOpener: FolderOpener;
  // `session` BR-29: how often, and how many times, a reply checks that the stopped process ended; 500 ms x 40 unless a test says otherwise.
  replyStopPoll?: { intervalMs: number; attempts: number };
  // `session` BR-80: how often a recreation reads the session writing its handover; 1 s unless a test says otherwise.
  handoverPollMs?: number;
  // `session` BR-42: the wait before a recipient's events go; 30 s quiet, 2 min at most, unless a test says otherwise.
  eventDebounce?: EventDebounce;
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
  // stats FR-12: the database's, builds', installers' and local files' folders to measure; none (tests, the demo): not shown.
  diskFolders?: DiskFolders | undefined;
}

// No sign-in: a local dashboard of the developer's own sessions, every route is public.
export function createApp({ db, clock, opsDir, claudeSessionsDir, claudeProjectsDir, claudePluginsFile, claudeSettingsFile, todoEstimator, todoEstimateTimeoutMs, sessionLauncher, sessionStopper, sessionScreenReader, pusher, transcriber, usageReader, folderOpener, replyStopPoll, handoverPollMs, eventDebounce, isProcessAlive, isFolderGone, allowedHosts = [], webDir, rebuildStateFile, distDir, appChangelogFile, apiRestarter, apiUrl, bugMonitor, attachmentsDir, serverRunner, serverSystem, diskFolders = {} }: AppContext) {
  const app = express();
  app.use(hostGuard(allowedHosts));
  if (webDir) app.use(stripApiPrefix);
  app.use(express.json({ verify: rejectInvalidUtf8 }));
  const builds = createBuildService({ stateFile: rebuildStateFile, distDir, changelogFile: appChangelogFile, restarter: apiRestarter });
  // `app` FR-30: `tailscale serve` publishes the front over HTTPS under the machine's tailnet name (docs/phone-access.md).
  app.use(healthRoutes({ clock, builds, phoneUrl: allowedHosts[0] === undefined ? null : `https://${allowedHosts[0]}` }));
  const opsExport = createOpsExportReader(opsDir, isFolderGone);
  const attachments = createAttachmentService({ dir: attachmentsDir });
  app.use(attachmentsRoutes({ attachments }));
  const questionRepository = createQuestionRepository(db);
  const qaRunRepository = createQaRunRepository(db);
  const sessionLinks = createSessionLinkRepository(db);
  const sessionLaunches = createSessionLaunchRepository(db);
  const sessionNextLaunches = createSessionNextLaunchRepository(db);
  const appSettings = createAppSettingsRepository(db);
  const sessionNames = createSessionNameRepository(db);
  const sessionParents = createSessionParentRepository(db);
  const sessionOrchestrators = createSessionOrchestratorRepository(db);
  const sessionStops = createSessionStopRepository(db);
  const slots = createSlotReader();
  // `todo` BR-02: the estimates' runs, hidden from the sessions outside selo as the questions' are.
  const estimateRuns = new Set<string>();
  const landingReader = createLandingReader();
  const sessionLandings = createSessionLandingRepository(db);
  // Claude Code's user settings: the settings window's file (`settings` BR-01), and each model's auto-compact threshold (`session` BR-52).
  const claudeSettings = createSettingsFile(claudeSettingsFile);
  // `session` BR-87, BR-88, `project` BR-19: the reviews validated, their passes and line comments.
  const reviewStore = createReviewStore({ appSettings, clock });
  const sessions = createSessionService({
    opsExport,
    outsideSessions: createOutsideSessionReader(claudeSessionsDir, claudeProjectsDir),
    archives: createSessionArchiveRepository(db),
    consultations: createSessionConsultationRepository(db),
    notes: createSessionNoteRepository(db),
    names: sessionNames,
    stops: sessionStops,
    stopper: sessionStopper,
    screenReader: sessionScreenReader,
    linkReader: createSessionLinkReader(claudeSessionsDir),
    links: sessionLinks,
    launches: sessionLaunches,
    nextLaunches: sessionNextLaunches,
    parents: sessionParents,
    orchestrators: sessionOrchestrators,
    installedPlugins: createInstalledPluginReader(claudePluginsFile),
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
    ticketLinks: createTicketLinkReader(),
    reviews: reviewStore,
    // `session` BR-22, `researcher` BR-05: the questions are reached at call time, once built.
    tasks: async () => ({ research: await questionRepository.agentSessionIds(), follows: await questionRepository.successions(), recette: await qaRunRepository.agentSessionIds(), proposals: await questions.pendingBySession() }),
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
  const projects = createProjectService({ opsExport, planning: createPlanningReader(), slots, landings: landingReader, folderOpener, lastAutoCleanup: (id) => autoCleanups.get(id) ?? null });
  const journal = createJournalService({ projects, opsExport, git: createGitDiffReader(), landings: sessionLandings });
  app.use(projectsRoutes({ projects, journal }));
  // `server` BR-01 to BR-11: the dev servers of each project's checkouts; the keeper's tick runs in the server alone.
  const servers = createServerService({
    projects,
    slots,
    runner: serverRunner,
    system: serverSystem,
    settings: createServerSettingsStore(appSettings),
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
  app.use(
    statsRoutes({
      stats: createStatsService({ opsExport, questions: questionRepository, titles: async () => new Map((await sessions.all()).sessions.map((s) => [s.id, s.title])), clock }),
      disk: createDiskUsageService({ folders: () => ({ ...diskFolders, attachments: [attachmentsDir], worktrees: projects.worktreeRoots() }) }),
    }),
  );
  const settings = createSettingsService({
    file: claudeSettings,
    // `settings` BR-08: the project's own file, personal and never versioned, in its base checkout.
    projectFile: (id) => createSettingsFile(join(projects.rootOf(id), ".claude", "settings.local.json"), { isLinkRefused: true }),
    isProjectFileIgnored: (id) => isIgnoredByGit(projects.rootOf(id), ".claude/settings.local.json"),
    baseBranchOf: (id) => projects.baseOf(id).baseBranch,
    appSettings,
    remote,
  });
  app.use(settingsRoutes({ settings }));
  app.use(dictationRoutes({ dictation: createDictationService({ appSettings, transcriber }) }));
  const bugs = createBugService({ bugsDir: bugMonitor.bugsDir, root: bugMonitor.root, appSettings, projects, clock });
  // `session` BR-68: the quota guard of every start and of the ticks' sends.
  const usage = createUsageService({ reader: usageReader, clock, threshold: async () => quotaThresholdOf(await appSettings.read(QUOTA_THRESHOLD_KEY)) });
  const isQuotaHeld = async () => (await usage.hold()) !== null;
  const launches = createLaunchService({ projects, sessions, appSettings, launcher: sessionLauncher, links: sessionLinks, launches: sessionLaunches, nextLaunches: sessionNextLaunches, parents: sessionParents, landings: sessionLandings, orchestrators: sessionOrchestrators, names: sessionNames, bugs, attachments, apiUrl, tickets: { sessionLaunched: (projectId, ticketId, sessionId, workProjectId) => tickets.sessionLaunched(projectId, ticketId, sessionId, workProjectId), childLaunched: (projectId, parentId, sessionId) => tickets.childLaunched(projectId, parentId, sessionId) }, usage, specQueue: { holderOf: (...a) => orchestratorEvents.holderOf(...a), hold: (...a) => orchestratorEvents.hold(...a), recordTouches: (...a) => orchestratorEvents.recordTouches(...a) }, clock, ...(handoverPollMs === undefined ? {} : { handoverPollMs }) });

  const push = createPushService({ appSettings, devices: createPushDeviceRepository(db), notifications: createNotificationRepository(db), pusher, reminders: reviewStore, clock });
  app.use(pushRoutes({ push }));
  // `life` BR-01 to BR-08: LifeOS; its notes in the vault folder of `app_settings`, its reminders through the push service.
  const lifeRepository = createLifeRepository(db);
  const vault = createVault({ appSettings, catalog: async () => ({ areas: await lifeRepository.areas(), projects: await lifeRepository.projects() }), clock });
  const life = createLifeService({ life: lifeRepository, vault, remind: (r) => push.remind(r), clock });
  app.use(lifeRoutes({ life, vault }));
  app.use(usageRoutes({ usage }));
  app.use(buildsRoutes({ builds }));
  const bugMonitors = createBugMonitor({ appSettings, stops: sessionStops, sessions, projects, launches, launcher: sessionLauncher, links: sessionLinks, parents: sessionParents, names: sessionNames, config: bugMonitor, apiUrl, clock, debounce: eventDebounce, isHeld: isQuotaHeld });
  // `workbench` FR-11, FR-35: the Dashboard Projet's landings, the only ones.
  const land = createLandService({ projects, launch: (projectId, input) => launches.launch(projectId, input), launchedLandings: launches.launchedLandings, isLandingStarting: launches.isLandingStarting, runningLandingSession: launches.runningLandingSession, stopInWorktrees: (paths) => sessions.stopInWorktrees(paths, (s) => reflections.keepsAlive(s)), validatedReviews: async () => new Set((await reviewStore.read()).validated), clock });
  // `session` BR-49: a landing session of the project running or starting.
  const isLandingRunning = async (id: string) => launches.isLandingStarting(id) || (await launches.runningLandingSession(id)) !== null;
  // `workbench` FR-58: refused while a landing runs or starts, as the queue says (`session` BR-49).
  const baseBranch = createBaseBranchService({ projects, git: createGitDiffReader(), isLandingRunning });
  // `workbench` FR-59: refused while a landing runs or starts, as the base branch's save.
  const cleanup = createCleanupService({
    projects,
    // A question sheet's discussion holds its folder too.
    // `reflection` BR-02: a work's folder whose reflection is due or running too.
    liveFolders: async () => [...(await sessions.all()).sessions.filter((s) => !s.isArchived && !s.isClosed).map((s) => s.folder), ...(await reflections.dueFolders())],
    isLandingRunning,
  });
  // `project` BR-18: a fresh pass of the cleanup on its own, whose tick the server runs on a timer and the tests by hand.
  const worktreeSweep = () =>
    createWorktreeSweep({
      cleanup,
      projectIds: () => projects.list().projects.map((p) => p.id),
      isOn: async () => isAutoCleanupOf(await appSettings.read(AUTO_CLEANUP_KEY)),
      isLandingRunning,
      record: (id, last) => autoCleanups.set(id, last),
      clock,
    });
  // `settings` BR-30: Selo Ops' own landings, a fresh loop per call, whose tick the server runs on a timer and the tests by hand.
  const autoLanding = () =>
    createAutoLanding({
      land,
      projectIds: () => projects.list().projects.map((p) => p.id),
      isMergeAuto: (id) => settings.isAutoLanding(id),
      isLandingRunning,
    });
  app.use(landRoutes({ land, baseBranch, cleanup }));
  app.use(launchesRoutes({ launches }));
  const orchestratorEvents = createOrchestratorEvents({ appSettings, orchestrators: sessionOrchestrators, parents: sessionParents, stops: sessionStops, sessions, devAgents: { ids: () => devAgentIdsOf(appSettings), disabledIds: () => disabledDevAgentIdsOf(appSettings), footer: DEV_AGENT_EVENTS_REMINDER }, apiUrl, clock, debounce: eventDebounce, isHeld: isQuotaHeld });
  const devAgents = createDevAgents({ appSettings, projects, launches, launcher: sessionLauncher, links: sessionLinks, names: sessionNames, parents: sessionParents, orchestrators: sessionOrchestrators, nextLaunches: sessionNextLaunches, orchestratorEvents, bugs, notify: push, sessions, clock });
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
    tickets: { reported: (projectId, bug) => tickets.reported(projectId, bug), update: (projectId, id, patch, researchSessionId) => void tickets.update(projectId, id, patch, researchSessionId).catch(() => undefined) },
    apiUrl,
    usage,
    clock,
  });
  app.use(questionsRoutes({ questions }));
  // `ticket` BR-07, `session` BR-90: the works a landing merged into a target other than the base, which the base's
  // changelog never shows: the landing rows on another branch whose entry is gone (landing.mjs removes it once its commit
  // is made, as `landingWorksOf` reads it), from the database and the entry files, never the polled sessions list.
  const targetLinksOf = async (projectId: string) => {
    const base = projects.baseOf(projectId).baseBranch ?? DEFAULT_BASE_BRANCH;
    const rows = (await sessionLandings.list()).filter((r) => r.baseBranch !== null && r.baseBranch !== base);
    const holders = projects.projectIdsHolding(rows.map((r) => r.worktreePath));
    const { entries, skippedFiles } = projects.landings(projectId);
    return rows
      .filter((r, i) => holders[i] === projectId && !entries.some((e) => e.worktree === r.worktree) && !skippedFiles.includes(`${r.worktree}.json`))
      .map((r) => ({ sha: r.sha, sessionId: r.developingSessionId ?? r.landedSessionId, at: r.linkedAt.toISOString(), branch: r.baseBranch ?? base }));
  };
  // `ticket` BR-01 to BR-10: the board's tickets, read from the project's files and its bug list, moved by its sessions.
  const tickets = createTicketService({
    projects,
    bugs,
    links: async (projectId) => {
      const own = await journal.changelogLinks(projectId);
      return own === null ? null : [...own, ...(await targetLinksOf(projectId))];
    },
    sessionsById: () => new Map(opsExport.read().sessions.map((s) => [s.sessionId, { state: s.status === "ended" ? "ended" : "live", worktree: worktreeKeyOf(s.root), phase: (s.current ?? s.runs.find((r) => !r.agentId))?.phase ?? null }])),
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
    projectIds: () => projects.list().projects.map((p) => p.id),
    clock,
    estimateRuns,
    ...(todoEstimateTimeoutMs === undefined ? {} : { estimateTimeoutMs: todoEstimateTimeoutMs }),
  });
  app.use(ticketsRoutes({ tickets }));
  const qa = createQaService({ projects, sessions, launches, runs: qaRunRepository, handoffs: createQaHandoffRepository(db), devAgents, clock });
  // `session` BR-59: the messages typed while a session works, sent on the watch's tick.
  const replyQueue = createReplyQueue({ appSettings, sessions: { list: sessions.all, reply: sessions.reply }, stops: sessionStops, attachments, clock, isHeld: isQuotaHeld, onSettled: (id, itemIds, isSent) => questionSheets.queueSettled(id, itemIds, isSent), isRotating: (id) => orchestratorEvents.isRotating(id) });
  // After the monitor, whose row they serve (sessions-live FR-103).
  const agents = createAgents({ appSettings, projects, sessions, bugMonitor: bugMonitors, devAgents, devAgentResume: { prompt: devAgentResumePromptOf(apiUrl), given: (id) => orchestratorEvents.apiUrlGiven(id) }, pendingProposals: () => questions.pendingProposals(), lastRecettes: () => qa.lastRecettes(), replies: replyQueue });
  // `reflection` BR-01 to BR-05: a merged work's reflection, sent to its own session, its proposals settled by the person.
  const reflections = createReflections({
    appSettings,
    opsExport,
    sessions,
    projectIdOf: (folder) => projects.projectIdOf(folder),
    reflectionOf: async (id) => (await settings.readProject(id)).effective.SELO_REFLECTION,
    devAgents,
    tickets,
    seloOps,
    selfStops: async () => new Set((await sessionStops.list()).filter((s) => s.isBeforeReply || s.reason === "landing").map((s) => `${s.sessionId}:${s.runId}`)),
    notify: (row) => push.note({ ...row, projectName: projects.list().projects.find((p) => p.id === row.projectId)?.name ?? row.projectId }),
    isHeld: isQuotaHeld,
    clock,
  });
  const questionSheets = createQuestionSheetService({ sheets: createQuestionSheetRepository(db), sessions, opsExport, replyQueue, launches, projects, apiUrl, clock });
  app.use(questionSheetsRoutes({ questionSheets }));
  app.use(sessionsRoutes({ sessions, devAgents, agents, replyQueue, orchestratorEvents, questionSheets, logos: createProjectLogoService({ appSettings }), reviews: createReviewService({ store: reviewStore, sessions, reply: (id, body) => replyQueue.reply(id, body), land, projects }), reflections }));
  // `session` BR-76: the tools of the orchestrators and dev agents, relayed by the selo plugin's proxy.
  app.use(agentToolsRoutes({ agentTools: createAgentToolService({ appSettings, orchestrators: sessionOrchestrators, parents: sessionParents, sessions, replyQueue, launches, projects, orchestratorEvents, devAgents, questions, tickets, land, cleanup, pinnedIds: async () => new Set((await push.readChoice()).flagged) }) }));
  app.use(todosRoutes({ todos }));
  app.use(bugsRoutes({ bugs }));
  app.use(qaRoutes({ qa }));
  if (webDir) app.use(webRoutes(webDir));
  app.use(errorHandler);
  // app FR-15: a new watch of the sessions, whose tick the server runs on a timer and the tests by hand; one read of the
  // sessions per tick for the pushes, the orchestrators' events (`session` BR-42), the bug monitor (`bug-monitor` BR-02,
  // BR-03) and the children done (BR-40).
  const watch = () => {
    const pushes = push.watch();
    // `dev-agent` BR-15: its rotation is the person's reset (BR-06).
    // Messages queued while it worked go to it on this tick's queue send: not idle, never rotated under them.
    const events = orchestratorEvents.watch(
      async (devAgentId) => {
        const projectId = Object.entries(await devAgentsByProjectOf(appSettings)).find(([, id]) => id === devAgentId)?.[0];
        if (projectId !== undefined) await agents.reset(projectId, "devAgent");
      },
      async (devAgentId) => (await replyQueue.list(devAgentId)).length > 0,
    );
    // `bug-monitor` BR-14: its fresh start is the person's reset (BR-12).
    const monitor = bugMonitors.watch(async () => {
      const projectId = projects.projectIdOf(bugMonitor.root);
      if (projectId !== null) await agents.reset(projectId, "bugMonitor");
    });
    const devAgentWatch = devAgents.watch();
    const questionWatch = questions.watch();
    const qaWatch = qa.watch();
    // `reflection` BR-02: the sessions whose reflection is due or sent, as the last tick left them.
    let reflecting = new Set<string>();
    return {
      async tick(): Promise<void> {
        // `question-sheet` BR-13: a discussion reaches its sheet and its queued messages alone.
        const { list, all } = await sessions.both();
        // `reflection` BR-05: a reflection's run raises no push nor child's event; its end, its centre row alone. Left out
        // of the read, a session keeps its last state there.
        const changed = await pushes.tick({ ...list, sessions: list.sessions.filter((s) => !reflecting.has(s.id)) });
        // `dev-agent` BR-02, BR-05: its successor and its forgetting first, so that its events go to the right session.
        await devAgentWatch.tick(list);
        // `researcher` BR-06, `qa` BR-05: the researches' answers and the recettes' reports.
        await questionWatch.tick(list);
        await qaWatch.tick(list);
        await events.tick(list, changed);
        // `question-sheet` BR-03: the turn that ended, read before the queue starts another.
        await questionSheets.tick({ list, all });
        // `reflection` BR-02: a merged work's reflection sent, a sent one read.
        reflecting = await reflections.tick(list);
        await replyQueue.tick(all);
        await monitor.tick(list, changed);
        // `reflection` BR-02: a child whose reflection is due or sent is kept, so that its session gets it.
        await sessions.archiveDoneChildren(list.sessions.filter((s) => !reflecting.has(s.id)));
      },
    };
  };
  // `life` BR-03, BR-06: the reminders' and the vault's ticks, which the server runs on timers and the tests by hand.
  return Object.assign(app, { pushWatch: watch, serverKeeper: servers, worktreeSweep, autoLanding, lifeReminders: { tick: () => life.remindersTick() }, vaultSync: { tick: () => vault.sync() } });
}
