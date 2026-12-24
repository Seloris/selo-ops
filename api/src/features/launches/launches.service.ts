import { randomUUID } from "node:crypto";
import { AppError, ConflictError } from "../../shared/errors.js";
import { assertNotInGuidedReview } from "../projects/projects.landings.js";
import type { ProjectService } from "../projects/projects.service.js";
import type { TestQueueService } from "../projects/projects.testqueue.js";
import { jobIdOf } from "../sessions/sessions.links.js";
import type { SessionLandingRepository, SessionLaunchRepository, SessionLinkRepository, SessionNameRepository, SessionNoteRepository, SessionNextLaunchRepository, SessionOrchestratorRepository, SessionParentRepository } from "../sessions/sessions.repository.js";
import type { Clock } from "../../shared/clock.js";
import type { AttachmentService } from "../attachments/attachments.service.js";
import type { BugService } from "../bugs/bugs.service.js";
import type { AppSettingsRepository } from "../settings/settings.repository.js";
import { DEFAULT_BASE_BRANCH } from "../projects/projects.manifest.js";
import type { OrchestratorEvents } from "../sessions/sessions.orchestrators.js";
import { LaunchError, remoteControlNameOf, type SessionLauncher } from "./launches.launcher.js";
import type { SessionService } from "../sessions/sessions.service.js";
import type { Session, SessionsResponse } from "../sessions/sessions.schema.js";
import { agentModelOf, isAgentDisabled } from "../sessions/sessions.agents.js";
import { devAgentsByProjectOf } from "../sessions/sessions.devagents.js";
import { argLengthOf, devAgentInstructionsOf, devAgentOpeningOf, type DevAgentHandover, EXCHANGE_MAX, EXCHANGE_MIN, exchangeOf, FIRST_PROMPT_MAX, handoverOf, handoverPartOf, handoverRequestOf, optionsApart, orchestratorInstructionsOf } from "./launches.prompt.js";
import type { TrustService } from "../trust/trust.service.js";
import type { SessionParent } from "../sessions/sessions.table.js";
import { launchSessionSchema, publicLaunchSessionSchema, WORK_COMMAND, type LaunchedSession, type LaunchSession, type RecreateSession } from "./launches.schema.js";
import { launchEffortSchema, MODELS } from "../settings/settings.models.js";
import type { UsageService } from "../usage/usage.service.js";

// `session` BR-78: the worktree a follow-up goes on in (its folder, or `--worktree {name}` in its command) is that of the
// session it follows, which never holds it back; the base checkout is no one's own.
const WORKTREE_NAME_OF = /\/\.claude\/worktrees\/([^/]+)$/;
const slashed = (path: string) => path.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
export function isOwnWorktree(holderFolder: string, folder: string, command: string): boolean {
  const name = WORKTREE_NAME_OF.exec(slashed(holderFolder))?.[1];
  if (name === undefined) return false;
  return slashed(folder) === slashed(holderFolder) || command.toLowerCase().split(/\s+/).some((word, i, words) => word === "--worktree" && words[i + 1] === name);
}

// `session` BR-78: what launch_child takes again for a held launch: never a key it refuses, nor the person's quota override.
const NOT_RELAUNCHED = new Set(["parentSessionId", "isOrchestrator", "source", "freeSessionId", "landing", "isQuotaOverride"]);
// The bound of a work given back in an events prompt (`sessions.orchestrators.ts`' WORK_MAX).
const HELD_WORK_MAX = 10_000;
const relaunchOf = (input: LaunchSession) => Object.fromEntries(Object.entries(input).filter(([key]) => !NOT_RELAUNCHED.has(key)));

// `session` BR-80: how long the handover's turn may take, and how often the session is read meanwhile.
const HANDOVER_WAIT_MS = 5 * 60_000;
const HANDOVER_POLL_MS = 1_000;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// The detail is Claude Code's own words alone: the page gives the cause in its own language (FR-62).
function launchFailureOf(error: unknown, notTrusted: () => AppError | null): AppError {
  // `project` BR-65: Claude Code's own refusal, when its configuration could not say it before.
  if (error instanceof LaunchError && error.code === "launch-failed" && /workspace not trusted/i.test(error.detail ?? "")) {
    const refusal = notTrusted();
    if (refusal !== null) return refusal;
  }
  if (error instanceof LaunchError && error.code === "missing-binary") return new AppError(502, "claude_not_found", error.detail ?? "");
  if (error instanceof LaunchError && error.code === "timeout") return new AppError(504, "launch_timeout", "");
  return new AppError(502, "launch_failed", error instanceof LaunchError ? (error.detail ?? "") : error instanceof Error ? error.message : String(error));
}

// `project` BR-31: the request a project's setup session carries in its name.
export const SETUP_TITLE = "setup selo";
const lastSegment = (path: string) => path.replace(/\\/g, "/").replace(/\/+$/, "").split("/").pop() ?? path;

// `session` BR-49, `project` BR-44: a session open, not archived, neither « Job done » nor « Arrêtée »; one launched and not
// yet seen by the export counts (BR-35), one at « Tour terminé » only while a live process runs it (`isInBackground`; BR-23's crash).
export const isRunningSession = (s: Session) => !s.isArchived && !s.isClosed && s.state !== "job-done" && s.state !== "stopped" && (s.state !== "turn-ended" || s.isInBackground);

// `session` BR-115: a command that lands a work, selo's own.
const LAND_COMMAND = /^\s*\/selo-flow:pilot\s+land\s/;

// `session` BR-113: a command that takes a worktree of its own, new or named (sessions-live FR-46).
const hasOwnWorktree = (command: string) => /(?:^| )--worktree(?: |$)/.test(optionsApart(command).options ?? "");

// A session that takes over from another one starts with its mode, model family and effort.
export const sessionOptionsOf = (old: Pick<Session, "permissionMode" | "model" | "effort">): Pick<LaunchSession, "isAutoMode" | "model" | "effort"> => {
  const model = MODELS.find((m) => old.model?.includes(m) === true);
  const effort = launchEffortSchema.safeParse(old.effort).data;
  return { isAutoMode: old.permissionMode === "auto", ...(model === undefined ? {} : { model }), ...(effort === undefined ? {} : { effort }) };
};

interface LaunchFlags {
  isDevAgent?: boolean;
  // `dev-agent` BR-15: what a dev agent takes from the one it replaces, in its first request.
  handover?: DevAgentHandover;
  isBugMonitor?: boolean;
  // `researcher` BR-06, `qa` BR-01: a research's or a recette's launch, on its kind's model (`settings` BR-12, `session` BR-50).
  agent?: "researcher" | "qaTester";
  disallowedTools?: string[];
  // sessions-live FR-182: a session recreated keeps the parent it had and how it had it, none included (never the dev
  // agent's of `dev-agent` BR-08).
  isRecreate?: boolean;
  parentHow?: SessionParent["how"];
  // `project` BR-60: « Validé » starts again the landing of a commit whose first one ended without landing it.
  isLandingAgain?: boolean;
  // `session` BR-113, `ticket` BR-28: a session on the branch under test in the main checkout (`project` BR-59, BR-61).
  isTestSession?: boolean;
  // `session` BR-78: a held launch Selo Ops starts, which stays held where it is when its sheets are taken again.
  isHeldStart?: boolean;
  // `ticket` BR-28: the description of the ticket it gets, for a command Selo Ops wrote; the command by default.
  ticketRequest?: string;
}

interface SetupLaunch {
  command: string;
  // The request its name carries, « setup selo » by default.
  title?: string;
  isAutoMode: boolean;
  isQuotaOverride: boolean;
}

export function createLaunchService({
  projects,
  trust,
  sessions,
  appSettings,
  launcher,
  links,
  launches,
  nextLaunches,
  parents,
  landings,
  orchestrators,
  names,
  notes,
  bugs,
  attachments,
  apiUrl,
  tickets,
  chooseTest,
  checkout,
  usage,
  specQueue,
  guidedHolds = () => Promise.resolve(new Set()),
  seloOpsProjectId,
  clock,
  handoverPollMs = HANDOVER_POLL_MS,
}: {
  projects: Pick<ProjectService, "launchTarget" | "baseOf" | "holdsCheckout" | "landingEntry" | "projectIdsHolding" | "developingSession">;
  // `project` BR-65: whether Claude Code trusts the folder; it never gives trust (BR-66).
  trust: Pick<TrustService, "assertTrusted" | "refusedByClaude">;
  sessions: Pick<SessionService, "lastExchange" | "list" | "one" | "firstPrompt" | "archive" | "reply" | "conversation">;
  appSettings: Pick<AppSettingsRepository, "isCliLaunch" | "read" | "sessionModel">;
  launcher: SessionLauncher;
  links: Pick<SessionLinkRepository, "saveMany">;
  launches: Pick<SessionLaunchRepository, "save">;
  nextLaunches: Pick<SessionNextLaunchRepository, "save">;
  parents: Pick<SessionParentRepository, "save" | "list">;
  landings: Pick<SessionLandingRepository, "save" | "list">;
  orchestrators: Pick<SessionOrchestratorRepository, "save" | "list">;
  names: Pick<SessionNameRepository, "save">;
  notes: Pick<SessionNoteRepository, "list" | "save">;
  bugs: Pick<BugService, "assertFixable" | "fixLaunched">;
  // `session` BR-55: the references the command must carry for its attached files.
  attachments: Pick<AttachmentService, "referencesOf">;
  // The API's own address, for an orchestrator's launches of its children (`session` BR-39).
  apiUrl: string;
  // `ticket` BR-06: the ticket a session works on records it; reached at call time, the tickets built after.
  // BR-24: a child of a ticket's orchestrator recorded on its ticket, true when it was one.
  tickets?: {
    sessionLaunched(projectId: string, ticketId: number, sessionId: string, workProjectId: string): void;
    childLaunched(projectId: string, parentId: string, sessionId: string): Promise<boolean>;
    nextLaunched(projectId: string, parentId: string, sessionId: string, workProjectId: string): Promise<boolean>;
    createdWithSession(projectId: string, sessionId: string, title: string, request: string): void;
  };
  // `ticket` BR-31: the choice made at the launch, on the session's ticket once recorded, else on the session.
  chooseTest?: (sessionId: string, isTested: boolean) => Promise<void>;
  // `session` BR-113, `project` BR-57: the main checkout refused while a branch is under test there, a worktree freed for a
  // test made again.
  checkout?: Pick<TestQueueService, "assertCheckoutFree" | "restoreForLaunch">;
  // `session` BR-68: the quota guard.
  usage: Pick<UsageService, "assertBelow">;
  // `session` BR-78: the queue per spec sheet, reached at call time, the orchestrator events built after.
  specQueue?: Pick<OrchestratorEvents, "holderOf" | "hold" | "recordTouches" | "forgetLaunches">;
  // `project` BR-55: the worktrees (`pathKey`) held by a launched guided review.
  guidedHolds?: () => Promise<ReadonlySet<string>>;
  // `dev-agent` BR-19: Selo Ops' own project, null while the export lists none.
  seloOpsProjectId: () => string | null;
  clock: Clock;
  handoverPollMs?: number;
}) {
  // The project's recorded dev agent, none when its row's switch is off (`dev-agent` BR-06).
  const devAgentOf = async (projectId: string): Promise<string | null> =>
    (await isAgentDisabled(appSettings, projectId, "devAgent")) ? null : ((await devAgentsByProjectOf(appSettings))[projectId] ?? null);

  const isRunningLanding = (s: Session) => s.isLanding && isRunningSession(s);
  const runningLandingSession = async (projectId: string, list?: SessionsResponse): Promise<string | null> =>
    (list ?? (await sessions.list())).sessions.find((s) => isRunningLanding(s) && projects.projectIdsHolding([s.folder]).includes(projectId))?.id ?? null;

  // `session` BR-49, BR-56: the landings launched, a release train's entries only while it runs, so that an entry still
  // « Prêt » once its train ended can be landed again.
  const launchedLandings = async (list?: SessionsResponse) => {
    const rows = await landings.list();
    const counts = new Map<string, number>();
    for (const r of rows) counts.set(r.sessionId, (counts.get(r.sessionId) ?? 0) + 1);
    if (rows.every((r) => counts.get(r.sessionId) === 1)) return rows;
    const running = new Set((list ?? (await sessions.list())).sessions.filter(isRunningLanding).map((s) => s.id));
    return rows.filter((r) => counts.get(r.sessionId) === 1 || running.has(r.sessionId));
  };

  // `session` BR-49: the projects whose landing launch is under way, with its worktrees, marked before its first await, so that two launches
  // racing past launchSession's checks (the person's and the dev agent's) never both start.
  const startingLandings = new Map<string, string[]>();

  // `session` BR-24: only while the CLI mode is on, only in a checkout of the project the export lists.
  // `isDevAgent`: Selo Ops' own launch of a project's dev agent (`dev-agent` BR-02), `isBugMonitor` of the bug monitor
  // (`bug-monitor` BR-01), never a route's.
  async function launchSession(projectId: string, input: LaunchSession, { isDevAgent = false, handover, isBugMonitor = false, agent: sleepingAgent, disallowedTools, isRecreate = false, parentHow, isLandingAgain = false, isTestSession = false, isHeldStart = false, ticketRequest }: LaunchFlags = {}): Promise<LaunchedSession> {
    if (!(await appSettings.isCliLaunch())) throw new ConflictError("cli_launch_off", "« Lancer les sessions en CLI » is off");
    // `session` BR-68: whoever asks, unless the person said « lancer quand même ».
    if (input.isQuotaOverride !== true) await usage.assertBelow();
    // `session` BR-115: a landing never starts in the worktree it has to remove.
    const target = projects.launchTarget(projectId, LAND_COMMAND.test(input.command) ? projects.baseOf(projectId).root : input.folder);
    // `session` BR-113: a read-only agent, an orchestrator and a landing, held by its own rule (`project` BR-56), go on.
    if (!isTestSession && input.landing === undefined && !isDevAgent && !isBugMonitor && sleepingAgent === undefined && disallowedTools === undefined && input.isOrchestrator !== true && !hasOwnWorktree(input.command)) await checkout?.assertCheckoutFree(target.root);
    const name = remoteControlNameOf(target.name, input.title);
    if (input.bugId !== undefined) bugs.assertFixable(input.bugId, projectId);
    // `session` BR-55: the page writes each reference into the command (sessions-live FR-47 shows what runs); each one checked there.
    for (const reference of attachments.referencesOf(input.attachments ?? [])) {
      if (!input.command.includes(reference)) throw new AppError(400, "attachment_not_in_command", `The command lacks ${reference}`);
    }
    // `session` BR-47: only a worktree the project's entries name; several for a release train (BR-56).
    const isTrain = Array.isArray(input.landing);
    const landed = (input.landing === undefined ? [] : typeof input.landing === "string" ? [input.landing] : input.landing).map((w) => projects.landingEntry(projectId, w));
    // `project` BR-55: read once the landing is marked starting, as a guided review's launch reads that mark once its hold is
    // recorded, so that the two never both pass.
    if (landed.length > 0) assertNotInGuidedReview(landed, await guidedHolds());
    // `session` BR-49: one landing session per worktree and commit, whoever asks.
    // shortcut: one that ended before landing keeps its commit refused until a re-squash (a train's aside, BR-56), and one
    // launched with no session id known is not recorded, so not refused, and its entry reads interrupted while it lands
    // (`project` BR-17); upgrade if seen.
    const launched = landed.length === 0 || isLandingAgain ? [] : await launchedLandings();
    // An entry « landing » gets here only once interrupted (the land service's check, `project` BR-17): its landing ended. That
    // of a « Échec » one ended too, or still runs, refused below.
    const taken = landed.find((e) => e.status === "ready" && launched.some((l) => l.worktreePath === e.path && l.sha === e.sha));
    if (taken !== undefined) throw new ConflictError("landing_launched", `A landing session was already launched for the commit of ${taken.worktree}`);
    // So that two landings never write the project's checkout at once.
    if (landed.length > 0 && (await runningLandingSession(projectId)) !== null) throw new ConflictError("landing_running", "Another landing session of this project is running");
    // `project` BR-65: whoever asks, before anything is held or started.
    trust.assertTrusted(target.root, name);
    // `session` BR-38: the parent the launch named, else the « Action suivante »'s session. A bug's fix included
    // (`bug-monitor` BR-07: the monitor starts no session).
    // `dev-agent` BR-08: selo work of a project with a dev agent, started with no parent, goes under it, not free in its checkout.
    // shortcut: any command naming a work skill counts, the person's own « Nouvelle session » included; upgrade if seen.
    const isFreeWork = !isDevAgent && !isRecreate && !input.parentSessionId && input.source === undefined && input.landing === undefined && WORK_COMMAND.test(input.command);
    // `session` BR-38, BR-56: a landing, single or a release train, goes under the dev agent before any parent its launch
    // names, which it then sends its events to (BR-41); with no dev agent, or one switched off, the named parent.
    const isLanding = input.landing !== undefined;
    const devAgentParent = isFreeWork || isLanding ? await devAgentOf(projectId) : null;
    const parentId = (isLanding ? devAgentParent : null) || input.parentSessionId || input.source?.sessionId || devAgentParent || undefined;
    // An orchestrator stays open: sheets it declared would be held for good.
    const touches = isLanding || input.isOrchestrator === true ? [] : (input.touches ?? []);
    // `session` BR-78: a work whose sheet another work of the project holds waits behind it, then starts under the
    // orchestrator it would go under; with none, refused.
    if (touches.length > 0) {
      const holder = await specQueue?.holderOf(projectId, touches, (s) => isOwnWorktree(s.folder, target.root, input.command));
      if (holder != null && isHeldStart) return { id: null, sessionId: null, name, folder: target.root, queuedAfter: holder };
      if (holder != null) {
        if (parentId === undefined || !(await orchestrators.list()).some((o) => o.sessionId === parentId)) throw new ConflictError("sheet_held", `A spec sheet of this work is held by session ${holder}`);
        const work = `launch_child ${JSON.stringify({ projectId, ...relaunchOf(input) })}`;
        // Given back whole or not at all: a cut JSON could not be launched again.
        if (work.length > HELD_WORK_MAX) throw new ConflictError("sheet_held", `A spec sheet of this work is held by session ${holder}, and the launch is too long to hold`);
        await specQueue?.hold(parentId, holder, work, touches);
        return { id: null, sessionId: null, name, folder: target.root, queuedAfter: holder };
      }
    }
    const launchCommand = input.command;
    const instructionsOf = (place: { projectId: string; folder: string; baseBranch: string }) =>
      isDevAgent ? devAgentInstructionsOf({ ...place, isSeloOps: seloOpsProjectId() === projectId }) : orchestratorInstructionsOf(place);
    const rules = input.isOrchestrator === true ? instructionsOf({ projectId, folder: target.root, baseBranch: projects.baseOf(projectId).baseBranch ?? DEFAULT_BASE_BRANCH }) : null;
    const instructions = rules !== null && isDevAgent ? `${rules}\n${devAgentOpeningOf(handover, FIRST_PROMPT_MAX - argLengthOf(launchCommand) - argLengthOf(rules) - 3)}` : rules;
    // `session` BR-43: the free session's exchange after the request (before a selo command's options), then the
    // orchestrator's instructions when there are any, within the first prompt's size; whatever the session started.
    let exchange: string | null = null;
    if (input.freeSessionId !== undefined) {
      const { folder, page } = await sessions.lastExchange(input.freeSessionId);
      if (!projects.holdsCheckout(projectId, folder)) throw new AppError(400, "exchange_other_project", "The free session belongs to another project");
      if (page === null) throw new AppError(400, "exchange_unreadable", "The free session's exchange cannot be read");
      const budget = Math.min(EXCHANGE_MAX, FIRST_PROMPT_MAX - argLengthOf(launchCommand) - argLengthOf(instructions ?? "") - 6);
      // Below this, no text of the exchange would fit beside its header.
      if (budget < EXCHANGE_MIN) throw new AppError(400, "exchange_no_room", "The request leaves no room for the free session's exchange");
      exchange = exchangeOf({ apiUrl, sessionId: input.freeSessionId, messages: page.messages, before: page.before, budget, isOrchestrator: input.isOrchestrator === true });
    }
    // `session` BR-50: the model named, else the agent's own, else « Modèle des sessions ».
    const agent = isDevAgent ? "devAgent" : isBugMonitor ? "bugMonitor" : (sleepingAgent ?? null);
    const agentModel = agent === null ? "default" : await agentModelOf(appSettings, projectId, agent);
    const model = input.model !== undefined ? input.model : agentModel !== "default" ? agentModel : await appSettings.sessionModel();
    let id: string | null;
    let sessionId: string | null;
    try {
      const { request, options } = exchange === null ? { request: launchCommand, options: null } : optionsApart(launchCommand);
      const command = [request, exchange, options, instructions].filter((part) => part !== null).join("\n\n");
      if (input.landing === undefined) await checkout?.restoreForLaunch(projectId, target.root, input.command);
      ({ id, sessionId } = await launcher.launch({ cwd: target.root, name, command, isAutoMode: input.isAutoMode, ...(input.isRaw === true ? { isRaw: true } : {}), model, ...(input.effort === undefined ? {} : { effort: input.effort }), ...(disallowedTools === undefined ? {} : { disallowedTools }) }));
    } catch (error) {
      throw error instanceof AppError ? error : launchFailureOf(error, () => trust.refusedByClaude(target.root, name));
    }
    // `session` BR-25: a session Selo Ops launched is a CLI one from its launch; its status file completes the rest once
    // seen, and gives it all when Claude Code's session id was not known yet.
    const jobId = jobIdOf(id);
    if (sessionId !== null) await links.saveMany([{ sessionId, origin: "cli", jobId, bridgeSessionId: null, desktopSessionId: null }]);
    // `session` BR-35: listed from now until the export sees it; with no job id it could be neither stopped nor read.
    if (sessionId !== null && jobId !== null) await launches.save({ sessionId, jobId, folder: target.root, request: input.title, launchedAt: clock.now() });
    // sessions-live FR-89: the source's « Action suivante » launched; the session started whatever the record does.
    if (input.source !== undefined) {
      try {
        await nextLaunches.save({ ...input.source, command: input.command, place: "new", launchedAt: clock.now() });
      } catch (error) {
        console.error("next action launch not recorded:", error instanceof Error ? error.message : error);
      }
    }
    // `session` BR-38: the session started whatever the record does.
    if (sessionId !== null && parentId !== undefined) {
      try {
        await parents.save({ sessionId, parentId, how: parentHow ?? (input.parentSessionId || devAgentParent ? "named" : "next"), linkedAt: clock.now() });
      } catch (error) {
        console.error("parent link not recorded:", error instanceof Error ? error.message : error);
      }
    }
    // `session` BR-43: the free session listed under the session it handed its exchange to, unless it has a parent
    // already or is that session's own parent; the session started whatever the record does.
    if (sessionId !== null && exchange !== null && input.freeSessionId !== undefined && input.freeSessionId !== parentId) {
      try {
        await parents.save({ sessionId: input.freeSessionId, parentId: sessionId, how: "embedded", linkedAt: clock.now() });
      } catch (error) {
        console.error("free session link not recorded:", error instanceof Error ? error.message : error);
      }
    }
    // `session` BR-41: an orchestrator is sent its children's states (BR-42); the session started whatever the record does.
    if (sessionId !== null && input.isOrchestrator === true) {
      try {
        await orchestrators.save({ sessionId, request: input.title, launchedAt: clock.now() });
      } catch (error) {
        console.error("orchestrator not recorded:", error instanceof Error ? error.message : error);
      }
    }
    // `session` BR-47: the landing, the session it lands, that one looked up at later reads while the export does not
    // show it, and the session that developed the work, its parent on the list, the launcher's link above kept for its
    // events (BR-41); a train one record per entry, its parent the dev agent's or the one its launch named (BR-56); the session started
    // whatever the record does.
    if (sessionId !== null) {
      for (const [index, e] of landed.entries()) {
        try {
          const developingSessionId = isTrain ? null : projects.developingSession(e);
          // One millisecond apart, so that a train's rows read back in the order it lands them (`workbench` FR-25).
          const linkedAt = new Date(clock.now().getTime() + index);
          await landings.save({ sessionId, worktree: e.worktree, worktreePath: e.path, sha: e.sha, landedSessionId: e.sessionId, developingSessionId, changelog: e.changelog, subject: e.subject, linkedAt });
        } catch (error) {
          console.error("landing link not recorded:", error instanceof Error ? error.message : error);
        }
      }
    }
    // `session` BR-78: the sheets it holds from now; the session started whatever the record does.
    if (sessionId !== null && touches.length > 0) {
      try {
        await specQueue?.recordTouches(sessionId, projectId, touches);
      } catch (error) {
        console.error("touched sheets not recorded:", error instanceof Error ? error.message : error);
      }
    }
    // `session` BR-37: written to the store directly, the session not being listed yet; a failure leaves it unnamed.
    if (sessionId !== null && input.name) {
      try {
        await names.save({ sessionId, name: input.name, updatedAt: clock.now() });
      } catch (error) {
        console.error("session name not recorded:", error instanceof Error ? error.message : error);
      }
    }
    // `bug-monitor` BR-09: the bug turns « lancé » with its fix session; the session started whatever the record does.
    if (input.bugId !== undefined) {
      try {
        await bugs.fixLaunched(input.bugId, { sessionId, title: input.title });
      } catch (error) {
        console.error("bug fix launch not recorded:", error instanceof Error ? error.message : error);
      }
    }
    // `ticket` BR-24: a child of a ticket's orchestrator recorded on that ticket, never as its session; the session started
    // whatever the record does.
    let isTicketChild = false;
    if (sessionId !== null && parentId !== undefined) {
      try {
        isTicketChild = (await tickets?.childLaunched(projectId, parentId, sessionId)) ?? false;
      } catch (error) {
        console.error("ticket child not recorded:", error instanceof Error ? error.message : error);
      }
    }
    // `ticket` BR-06: the ticket moves with its session, in the project it was handed on from (`dev-agent` BR-14); the
    // session started whatever the record does.
    if (input.ticketId !== undefined && sessionId !== null && !isTicketChild) {
      try {
        tickets?.sessionLaunched(input.ticketProjectId ?? projectId, input.ticketId, sessionId, projectId);
      } catch (error) {
        console.error("ticket session not recorded:", error instanceof Error ? error.message : error);
      }
    }
    // `session` BR-78: its ticket's launch still held is this one, which Selo Ops would otherwise start a second time.
    if (input.ticketId !== undefined && sessionId !== null) {
      try {
        await specQueue?.forgetLaunches(input.ticketProjectId ?? projectId, [input.ticketId]);
      } catch (error) {
        console.error("held launch not forgotten:", error instanceof Error ? error.message : error);
      }
    }
    // `ticket` BR-28: a development launched with no ticket, neither a child an orchestrator named (its dev agent taking
    // free work under it, `dev-agent` BR-08, aside), a landing, an agent, a research, a recette nor a recreation, is
    // recorded on the ticket that recorded the session it follows (« Action suivante »), else gets its own; the session
    // started whatever the record does.
    const namedParent = input.parentSessionId || input.source?.sessionId || null;
    const isDevelopment = WORK_COMMAND.test(input.command) || input.isOrchestrator === true;
    if (sessionId !== null && input.ticketId === undefined && !isTicketChild && isDevelopment && !isLanding && !isDevAgent && !isBugMonitor && sleepingAgent === undefined && !isRecreate && !isTestSession) {
      try {
        const isFollowed = namedParent !== null && ((await tickets?.nextLaunched(projectId, namedParent, sessionId, projectId)) ?? false);
        if (!isFollowed && (namedParent === null || !(await orchestrators.list()).some((o) => o.sessionId === namedParent))) tickets?.createdWithSession(projectId, sessionId, input.name || input.title, ticketRequest ?? input.command);
      } catch (error) {
        console.error("ticket of the session not created:", error instanceof Error ? error.message : error);
      }
    }
    if (sessionId !== null && input.isTested !== undefined) {
      try {
        await chooseTest?.(sessionId, input.isTested);
      } catch (error) {
        console.error("test choice not recorded:", error instanceof Error ? error.message : error);
      }
    }
    return { id, sessionId, name, folder: target.root };
  }

  // sessions-live FR-182: the old session archived (a CLI one stopped first), then its first prompt started again in its
  // folder with its options and parent; what the launch would refuse is checked before the archive, so that it archives nothing.
  const recreating = new Set<string>();

  // `session` BR-80: the old session asked for its handover through a reply (BR-28), its turn awaited (its prompt shown, then
  // a reply taken again or a wait on the person), its last text read; nothing archived nor started on a failure.
  async function askHandover(old: Session): Promise<string> {
    // BR-54: refused as a reply is, with its reason.
    if (old.replyBlock !== null) throw new ConflictError("not_resumable", old.replyBlock);
    const from = (await sessions.lastExchange(old.id)).page?.messages.at(-1)?.offset ?? 0;
    const requestId = randomUUID();
    await sessions.reply(old.id, { prompt: handoverRequestOf(requestId), runId: old.runId });
    const deadline = clock.now().getTime() + HANDOVER_WAIT_MS;
    for (;;) {
      await sleep(handoverPollMs);
      const messages = (await sessions.conversation(old.id, { from })).messages.filter((m) => m.offset > from);
      const asked = messages.findIndex((m) => m.role === "person" && m.parts.some((p) => p.kind === "text" && p.text.includes(requestId)));
      // Before its prompt shows, the session's state is still the one before the request.
      const block = asked < 0 ? null : (await sessions.one(old.id)).replyBlock;
      if (asked >= 0 && block !== "working" && block !== "replied") {
        // The handover's turn alone: a person's message queued meanwhile (BR-59) starts another one.
        const next = messages.findIndex((m, i) => i > asked && m.role === "person");
        const turn = messages.slice(asked + 1, next < 0 ? undefined : next);
        const last = turn.filter((m) => m.role === "claude" && m.parts.some((p) => p.kind === "text")).at(-1);
        // The export may show the turn's end before the transcript holds its text: read again, until the deadline.
        if (block === "waiting" || last !== undefined || next >= 0) {
          const handover = block === "waiting" || last === undefined ? null : handoverOf(last.parts.flatMap((p) => (p.kind === "text" ? [p.text] : [])).join("\n\n"));
          if (handover === null) throw new ConflictError("handover_missing", "The session's turn ended without its handover");
          return handover;
        }
      }
      if (clock.now().getTime() >= deadline) throw new ConflictError("handover_timeout", "The session wrote no handover within 5 minutes");
    }
  }

  async function recreateSession(id: string, isQuotaOverride: boolean, mode: RecreateSession["mode"]): Promise<LaunchedSession> {
    const old = await sessions.one(id);
    // An agent has its « Réinitialiser », an orchestrator's first prompt holds its instructions, a landing is the Dashboard
    // Projet's, a research or a recette runs on its kind's model and tools, which its first prompt does not carry.
    if (!old.canArchive || old.isOrchestrator || old.isDevAgent || old.isBugMonitor || old.isLanding || old.isResearch || old.isRecette) throw new ConflictError("not_recreatable", "This session cannot be recreated");
    const projectId = projects.projectIdsHolding([old.folder])[0];
    if (projectId == null) throw new ConflictError("not_recreatable", "No project holds the session's folder");
    const first = await sessions.firstPrompt(id);
    // The export cuts the request: only a whole one stands for a transcript that cannot be read.
    const raw = first === null ? (old.isRequestCut ? "" : old.request) : (first.text ?? "");
    // As a launch takes it: a first message the person did not type, or one no launch would take, is none.
    const command = launchSessionSchema.shape.command.safeParse(raw);
    if (!command.success) throw new ConflictError("first_prompt_unreadable", "The session's first prompt cannot be read");
    if (!(await appSettings.isCliLaunch())) throw new ConflictError("cli_launch_off", "« Lancer les sessions en CLI » is off");
    if (!isQuotaOverride) await usage.assertBelow();
    const target = projects.launchTarget(projectId, old.folder);
    if (!hasOwnWorktree(command.data)) await checkout?.assertCheckoutFree(old.folder);
    trust.assertTrusted(target.root, `recreate ${id}`);
    // `project` BR-57: refused before the archive when its branch is under test.
    await checkout?.restoreForLaunch(projectId, old.folder, command.data);
    // `session` BR-80: after the request, before a selo command's options, within the first prompt's size; checked before
    // the handover is asked, so that a first prompt leaving no room asks nothing and archives nothing.
    const budget = Math.min(EXCHANGE_MAX, FIRST_PROMPT_MAX - argLengthOf(command.data) - 4);
    if (mode === "continue" && budget < EXCHANGE_MIN) throw new ConflictError("handover_no_room", "The first prompt leaves no room for the handover");
    const handover = mode === "continue" ? await askHandover(old) : null;
    await sessions.archive(id);
    const { request, options } = optionsApart(command.data);
    const input: LaunchSession = {
      folder: old.folder,
      command: handover === null ? command.data : [request, handoverPartOf({ apiUrl, sessionId: id, handover, budget }), options].filter((part) => part !== null).join("\n\n"),
      title: old.request === "" ? command.data.slice(0, 2_000) : old.request,
      ...sessionOptionsOf(old),
      ...(old.name === null ? {} : { name: old.name }),
      ...(old.parentId === null ? {} : { parentSessionId: old.parentId }),
      // Checked above: the old session is archived already.
      isQuotaOverride: true,
    };
    const parentHow = (await parents.list()).find((p) => p.sessionId === id && p.parentId === old.parentId)?.how;
    const launched = await tracked(launchSession(projectId, input, { isRecreate: true, ...(parentHow === undefined ? {} : { parentHow }) }));
    // `session` BR-21: read now, the handover having taken minutes; the session started whatever the record does.
    try {
      const note = (await notes.list()).find((n) => n.sessionId === id);
      if (note !== undefined && launched.sessionId !== null) await notes.save({ ...note, sessionId: launched.sessionId });
    } catch (error) {
      console.error("session note not copied:", error instanceof Error ? error.message : error);
    }
    return launched;
  }

  // `session` BR-78: per project, the last launch declaring sheets, the next one chained after it.
  const sheetLaunches = new Map<string, Promise<unknown>>();
  const oneAtATime = <T>(projectId: string, run: () => Promise<T>): Promise<T> => {
    const next = (sheetLaunches.get(projectId) ?? Promise.resolve()).then(run);
    const settled = next.catch(() => undefined);
    sheetLaunches.set(projectId, settled);
    void settled.then(() => sheetLaunches.get(projectId) === settled && sheetLaunches.delete(projectId));
    return next;
  };

  // `session` BR-76: the launches under way, so that a session asking for its tools as it starts waits for its record.
  const inFlight = new Set<Promise<unknown>>();
  async function launchSetupSession(folder: string, { command, title = SETUP_TITLE, isAutoMode, isQuotaOverride }: SetupLaunch): Promise<LaunchedSession> {
    await assertSetupLaunchable(isQuotaOverride);
    await checkout?.assertCheckoutFree(folder);
    const name = remoteControlNameOf(lastSegment(folder), title);
    trust.assertTrusted(folder, name);
    let id: string | null;
    let sessionId: string | null;
    try {
      ({ id, sessionId } = await launcher.launch({ cwd: folder, name, command, isAutoMode, model: await appSettings.sessionModel() }));
    } catch (error) {
      throw launchFailureOf(error, () => trust.refusedByClaude(folder, name));
    }
    // `session` BR-25, BR-35: as any launch, a CLI session listed from now until the export sees it.
    const jobId = jobIdOf(id);
    if (sessionId !== null) await links.saveMany([{ sessionId, origin: "cli", jobId, bridgeSessionId: null, desktopSessionId: null }]);
    if (sessionId !== null && jobId !== null) await launches.save({ sessionId, jobId, folder, request: title, launchedAt: clock.now() });
    return { id, sessionId, name, folder };
  }

  const tracked = <T>(launching: Promise<T>): Promise<T> => {
    inFlight.add(launching);
    void launching.catch(() => undefined).finally(() => inFlight.delete(launching));
    return launching;
  };

  // `session` BR-24, `project` BR-31: what a project's setup launch refuses, checked before the folder is written. `place`:
  // where the launch will start, when something changes before it (`project` BR-65), and its name for `app` FR-48's « Masquer ».
  const assertSetupLaunchable = async (isQuotaOverride: boolean, place?: { folder: string; ask: string }): Promise<void> => {
    if (!(await appSettings.isCliLaunch())) throw new ConflictError("cli_launch_off", "« Lancer les sessions en CLI » is off");
    if (!isQuotaOverride) await usage.assertBelow();
    if (place !== undefined) trust.assertTrusted(place.folder, place.ask);
  };

  async function launch(projectId: string, input: LaunchSession, flags: LaunchFlags = {}): Promise<LaunchedSession> {
    // `session` BR-78: a project's launches declaring sheets run one at a time, check to record, so that two at once never both pass.
    if (input.landing === undefined && (input.touches?.length ?? 0) > 0) return tracked(oneAtATime(projectId, () => launchSession(projectId, input, flags)));
    if (input.landing === undefined) return tracked(launchSession(projectId, input, flags));
    if (startingLandings.has(projectId)) throw new ConflictError("landing_running", "Another landing session of this project is starting");
    startingLandings.set(projectId, [input.landing].flat());
    try {
      return await launchSession(projectId, input, flags);
    } finally {
      startingLandings.delete(projectId);
    }
  }

  return {
    launch,

    // `session` BR-78: a held launch, started under its orchestrator with the arguments it was held with; the session it
    // waits behind when its sheets were taken again meanwhile, else null.
    async startHeld(orchestratorId: string, args: Record<string, unknown> | null): Promise<string | null> {
      const { projectId, ...rest } = args ?? {};
      const input = publicLaunchSessionSchema.safeParse(rest).data;
      if (typeof projectId !== "string" || input === undefined) throw new AppError(400, "held_launch_unreadable", "Its arguments are not a launch's");
      return (await launch(projectId, { ...input, parentSessionId: orchestratorId }, { isHeldStart: true })).queuedAfter ?? null;
    },

    // `session` BR-76: resolves once the launches under way at the call have settled, or after `maxMs`.
    async settled(maxMs: number): Promise<void> {
      if (inFlight.size === 0) return;
      let timer: NodeJS.Timeout | undefined;
      await Promise.race([Promise.allSettled([...inFlight]), new Promise((resolve) => (timer = setTimeout(resolve, maxMs)))]);
      clearTimeout(timer);
    },

    // `workbench` FR-11: a landing starting counts as running, its session not known yet.
    // `project` BR-17: of that worktree, when named.
    isLandingStarting: (projectId: string, worktree?: string) => (worktree === undefined ? startingLandings.has(projectId) : (startingLandings.get(projectId)?.includes(worktree) ?? false)),
    runningLandingSession,
    launchedLandings,

    // sessions-live FR-182. shortcut: whether the session is outdated (FR-39) is the page's to say: recreating a current
    // one only restarts it.
    async recreate(id: string, { isQuotaOverride, mode }: RecreateSession): Promise<LaunchedSession> {
      // One recreation per session at a time: a second click would start a second copy.
      if (recreating.has(id)) throw new ConflictError("recreate_in_progress", "This session is being recreated");
      recreating.add(id);
      try {
        return await recreateSession(id, isQuotaOverride === true, mode);
      } finally {
        recreating.delete(id);
      }
    },

    assertSetupLaunchable,

    // `session` BR-24, `project` BR-31: a project's setup, in the folder its add checked, the one folder outside the
    // projects' checkouts a session starts in, or its update in its main checkout (`project` BR-44); on « Modèle des
    // sessions », named « {dossier} · {title} ».
    // `session` BR-76: tracked as any launch, so that `settled` waits for it.
    launchSetup: (folder: string, launch: SetupLaunch): Promise<LaunchedSession> => tracked(launchSetupSession(folder, launch)),
  };
}

export type LaunchService = ReturnType<typeof createLaunchService>;
