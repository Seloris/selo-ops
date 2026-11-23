import { z } from "zod";
import type { Clock } from "../../shared/clock.js";
import { AppError, BusinessRuleError, NotFoundError } from "../../shared/errors.js";
import type { SessionLauncher } from "../launches/launches.launcher.js";
import { BRIEF_REPLIES } from "../launches/launches.prompt.js";
import type { LaunchService } from "../launches/launches.service.js";
import type { ProjectService } from "../projects/projects.service.js";
import type { LaunchModel } from "../settings/settings.models.js";
import type { AppSettingsRepository } from "../settings/settings.repository.js";
import { jobIdOf } from "./sessions.links.js";
import { isAgentDisabled } from "./sessions.agents.js";
import { afterSent, AGENT_RESUME_TITLE, cut, EVENTS_PROMPT_MAX, eventSender, field, messageOf, NO_RUN_YET, storeOf, type EventDebounce, type Recipient } from "./sessions.orchestrators.js";
import type { SessionLinkRepository, SessionNameRepository, SessionParentRepository, SessionStopRepository } from "./sessions.repository.js";
import type { Session, SessionsResponse } from "./sessions.schema.js";
import type { SessionService } from "./sessions.service.js";

// `bug-monitor` BR-01 to BR-06: one session, kept for good, sent each « Job done » as an event and writing the bug list.

export interface BugMonitorConfig {
  // Selo Ops' own checkout: the repository the running API comes from.
  root: string;
  // `bug-monitor` BR-06: the bug list, one JSON file per bug, in Selo Ops' git-ignored local folder.
  bugsDir: string;
}

// `bug-monitor` BR-01, `session` BR-37: its role, its launch's request, and its name, « {owner project}/{role} ».
export const BUG_MONITOR_ROLE = "bug-monitor";
export const BUG_MONITOR_NAME = `selo-ops/${BUG_MONITOR_ROLE}`;
// `session` BR-10: a run whose request opens with it is never the monitor's row request.
export const BUG_EVENTS_TITLE = "Selo Ops : de nouvelles sessions « Job done » à analyser";

const STATE = "bugMonitorState";
const eventSchema = z.object({
  sessionId: z.string(),
  project: z.string(),
  folder: z.string(),
  request: z.string().nullable(),
  recap: z.string().nullable(),
  // `bug-monitor` BR-03: the run whose « Job done » it is; absent from an event queued before it.
  runId: z.string().optional(),
});
export type BugEvent = z.infer<typeof eventSchema>;
// A bug sent to the monitor (`POST /v1/bugs/{id}/send`, no caller left: technical-debt.md), queued with its events; `kind`
// tells it from a session event (those recorded before it have none).
const fixSchema = z.object({ kind: z.literal("fix"), bugId: z.string(), file: z.string() });
export type BugFixRequest = z.infer<typeof fixSchema>;
type QueuedEvent = BugEvent | BugFixRequest;
const kindOf = (e: QueuedEvent) => ("kind" in e ? e.kind : "event");
// The monitor recorded and its events not sent yet, oldest first, kept across restarts; an analysis request queued before
// BR-08 started its own session reads as a plain event, its extra keys stripped. `predecessors`: the sessions it went on
// from after a `/clear` (BR-10); `analyses`: the analysis sessions started for it (BR-08); neither is ever an event
// (BR-03), and both are absent from a state recorded before them.
const stateSchema = z.object({
  sessionId: z.string().nullable(),
  events: z.array(z.union([fixSchema, eventSchema])),
  predecessors: z.array(z.string()).default([]),
  // shortcut: the list only grows; trim it if it ever matters.
  analyses: z.array(z.string()).default([]),
  // BR-03: the runs whose « Job done » the monitor was sent (`runKeyOf`), the latest `DELIVERED_MAX`.
  delivered: z.array(z.string()).default([]),
  // BR-14: when Selo Ops started the recorded monitor; null for one recorded before it was kept, never fresh-started daily.
  startedAt: z.iso.datetime().nullable().default(null),
  // BR-16: when the last start failed, `wake` refusing with its error for a minute after it.
  failedAt: z.iso.datetime().nullable().default(null),
});
type BugMonitorState = z.infer<typeof stateSchema>;

// `bug-monitor` BR-14: the context past which, or the local hour after which each day, an idle monitor starts fresh.
export const FRESH_START_TOKENS = 150_000;
export const FRESH_START_HOUR = 4;
// Idle: its turn ended, no event pending (the caller checks the queue). Daily: started before the latest 04:00 local.
export function isFreshStartDue(monitor: Pick<Session, "state" | "contextTokens">, startedAt: Date | null, now: Date): boolean {
  if (monitor.state !== "turn-ended" && monitor.state !== "job-done") return false;
  if (monitor.contextTokens !== null && monitor.contextTokens > FRESH_START_TOKENS) return true;
  if (startedAt === null) return false;
  const boundary = new Date(now.getFullYear(), now.getMonth(), now.getDate(), FRESH_START_HOUR);
  if (boundary > now) boundary.setDate(boundary.getDate() - 1);
  return startedAt < boundary;
}
// shortcut: only the latest 500 runs remembered (a re-entry comes right after a reply); raise if a late one is ever seen.
const DELIVERED_MAX = 500;
// `bug-monitor` BR-03: a session's run, the key an event is sent once by; none for a fix request or an event queued before.
const runKeyOf = (e: QueuedEvent) => ("runId" in e && e.runId !== undefined ? `${e.sessionId} ${e.runId}` : null);

// `session` BR-28: the recorded monitor, resumed open or closed.
export const bugMonitorIdOf = async (appSettings: Pick<AppSettingsRepository, "read">): Promise<string | null> => stateSchema.safeParse(await appSettings.read(STATE)).data?.sessionId ?? null;
// The recorded monitor and the sessions that were it (BR-10, a reset, a forget): none of them has a parent (`session` BR-38).
export const bugMonitorIdsOf = async (appSettings: Pick<AppSettingsRepository, "read">): Promise<Set<string>> => {
  const state = stateSchema.safeParse(await appSettings.read(STATE)).data;
  return new Set([...(state?.sessionId == null ? [] : [state.sessionId]), ...(state?.predecessors ?? [])]);
};
// `bug-monitor` BR-08: the analysis sessions started for « Faire un retour » « Bug ».
export const bugAnalysisIdsOf = async (appSettings: Pick<AppSettingsRepository, "read">): Promise<Set<string>> => new Set(stateSchema.safeParse(await appSettings.read(STATE)).data?.analyses ?? []);

export { NO_RUN_YET };

// A monitor missing from one read (a file locked for a moment) is still there: gone after two reads in a row.
const MISSING_TICKS = 2;
// A failed start is tried again a minute later, never on every tick.
const RETRY_MS = 60_000;
// `bug-monitor` BR-10: a successor the job names is never missing for a minute, its export file still to come.
const FOLLOW_GRACE_MS = 60_000;
const ID_MAX = 200;
const REQUEST_MAX = 300;
const TEXT_MAX = 1_500;

interface Place {
  bugsDir: string;
  apiUrl: string;
  // Selo Ops' own checkout, where every fix runs (`bug-monitor` BR-06).
  root: string;
}

// `bug-monitor` BR-05: how a session is analysed, shared by the monitor's prompts and an analysis session's (BR-08);
// `starts`: the sessions it may start.
const stepsOf = ({ bugsDir, apiUrl }: Omit<Place, "root">, starts: string) => `1. Read the session and its conversation through Selo Ops, read-only, with curl in Bash: GET ${apiUrl}/v1/sessions (its entry whose \`id\` matches; GET ${apiUrl}/v1/projects lists the projects) and GET ${apiUrl}/v1/sessions/{id}/conversation.
2. Look for functional bugs of Selo Ops or selo only, whatever the session's project: a defect of Selo Ops the session met and left unfixed, or a failure of selo or Selo Ops while it ran (a wrong state, a hook or export failure, a broken step). Never a defect of another project's own application (its features, pages, data, tests or build), even one the session met and left unfixed, or one the person's text points to: a session of a project other than Selo Ops and selo is yours only for what Selo Ops or selo did wrong while it ran. Before adding an entry, check that its fix lies in Selo Ops' checkout or in selo, never in another project's code. A session that went well adds none.
3. Read the bug list first: one JSON file per bug in ${bugsDir}. A bug the list already holds with \`status\` "open" or "launched" is not added again.
4. Add one file per new bug, ${bugsDir}/{id}.json, an object with the keys \`id\` (\`{YYYYMMDD-HHmmss}-{n}\`, the file's name), \`status\` ("open"; Selo Ops and the person set the others: "launched", "fixed", "dismissed"), \`project\` ({ "name", "folder" } of the analysed session's project, as Selo Ops lists it, for information only; null when none), \`sessionId\` (the analysed session's id, so that a fix can read that session's data again), \`title\`, \`description\`, \`evidence\`, \`fixPrompt\` (a request for /selo-flow:pilot that would fix it in Selo Ops' checkout: what goes wrong, where, and what the fix must achieve, naming that session's id), \`createdAt\` and \`updatedAt\` (ISO 8601). Write \`title\`, \`description\`, \`evidence\` and \`fixPrompt\` in French, even when the session and its conversation are in English; keep code, paths, commands and ids as they are. Then name each new bug's id in your reply, so that Selo Ops shows its fix button under it.
5. Write nothing but new bug files: never rewrite nor delete one, fix nothing yourself, ${starts}, commit nothing.`;

// Restated in each prompt: the monitor's context may be compacted or cleared between two of them.
function rulesOf({ bugsDir, apiUrl, root }: Place): string {
  const folder = root.replace(/\\/g, "/");
  return `You are Selo Ops' bug monitor (« ${BUG_MONITOR_ROLE} »). Talk to the person in French. Selo Ops sends you the sessions that entered « Job done »; for each one:

${stepsOf({ bugsDir, apiUrl }, "start no session: every fix goes to Selo Ops' dev agent")}

Selo Ops also sends you fix requests: bugs the person sent you to fix. For each one, read the bug's file, then ${handOffOf(apiUrl, folder)}. Never one the person did not send you.

${BRIEF_REPLIES}`;
}

// `bug-monitor` BR-01: its first prompt.
export const bugMonitorInstructionsOf = (place: Place): string => `${rulesOf(place)}

Wait for Selo Ops' events; between them, answer the person.`;

const eventLines = (e: BugEvent, index: number) =>
  [`${String(index + 1)}. Session ${cut(e.sessionId, ID_MAX)} · project ${cut(e.project, ID_MAX)} · folder ${cut(e.folder, ID_MAX)}`, field("Request", e.request, REQUEST_MAX), field("Recap", e.recap, TEXT_MAX)].join("\n");

const fixLines = (e: BugFixRequest, index: number) => `${String(index + 1)}. Bug ${cut(e.bugId, ID_MAX)} · file ${cut(e.file, ID_MAX)}`;

// `bug-monitor` BR-08: an analysis session's request, the analysed session named by its name, else its request.
export const bugAnalysisRequestOf = (s: Pick<Session, "id" | "name" | "request">) => `Retour bug sur la session ${cut(s.id, ID_MAX)} (« ${cut(s.name ?? s.request, REQUEST_MAX)} ») :`;

// `bug-monitor` BR-07, `dev-agent` BR-10: a fix handed to Selo Ops' dev agent, which starts it at once as its child;
// never a session the monitor or an analysis starts.
const handOffOf = (apiUrl: string, folder: string) =>
  `hand its fix to Selo Ops' dev agent: POST ${apiUrl}/v1/projects/{project id}/dev-agent/work, Content-Type: application/json, body {"request":"{fixPrompt} Read the session {sessionId} it was found in through Selo Ops (its entry and its conversation), reproduce the bug first, then fix it.","origin":{"kind":"bug","key":"{bug id}"}} (with curl in Bash, --data-binary @- <<'EOF', the body as plain JSON on the lines after it, then EOF, so that the shell expands nothing of it); {project id}: the \`id\` of the project of GET ${apiUrl}/v1/projects whose \`root\` is ${folder}; {bug id}, {fixPrompt} and {sessionId}: the bug's, JSON-escaped (\\" \\\\ and \\n). An answer no_dev_agent: tell the person to start Selo Ops' dev agent (« Agent dev ») and to launch the fix from « Bugs »; already_queued: its fix already waits, nothing more`;

// `bug-monitor` BR-08: on the person's yes, a simple bug's fix handed to Selo Ops' dev agent (BR-07).
function fixProposalOf({ apiUrl, root }: Place): string {
  const folder = root.replace(/\\/g, "/");
  return `6. Once your bug files are written, first explain each new bug to the person in your text, in a few lines: its id, what goes wrong, its cause and its consequences; only then, for each new bug you judged simple: its fix on one page or one component, adding no page, entity nor business rule, ask the person through the AskUserQuestion tool, never in your text alone, so that Selo Ops shows you waiting on their answer: the question « Confier la correction de « {title} » à l'agent dev ? », the options « Oui » first, then « Non ». A bug not simple gets no question. On « Oui », ${handOffOf(apiUrl, folder)}. On « Non », nothing more. After their answer, whichever it is, do not repeat that explanation: only say what you did.`;
}

// `bug-monitor` BR-08: its first prompt, the person's text right after the request, then the session as read now, the
// monitor's steps and the fix proposal; every part bounded, so that it stays within the first prompt's size (`FIRST_PROMPT_MAX`).
export const bugAnalysisPromptOf = (place: Place, request: string, text: string, e: BugEvent) =>
  [
    text === "" ? request : `${request}\n${text}`,
    `You analyse this session for Selo Ops' bug list, as Selo Ops' bug monitor (« ${BUG_MONITOR_ROLE} ») does: the person sent it as a bug report, whatever its state, even one analysed before; their text above, when there is one, is your lead: they saw something wrong there, but step 2's scope holds: when it points only to a defect of another project's own application, not of Selo Ops or selo, add no entry and tell them so. Talk to the person in French. ${BRIEF_REPLIES}\n\n${eventLines(e, 0)}`,
    `${stepsOf(place, "start no session: a fix the person accepts goes to Selo Ops' dev agent (step 6)")}\n${fixProposalOf(place)}`,
  ].join("\n\n");

// `bug-monitor` BR-15: a bug noted from the Dashboard Projet, on the person's text alone, analysed as BR-08's.
export const BUG_NOTE_REQUEST = "Bug noté depuis le Dashboard Projet :";
export const bugNotePromptOf = (place: Place, text: string) =>
  [
    `${BUG_NOTE_REQUEST}\n${text}`,
    `You analyse this bug for Selo Ops' bug list, as Selo Ops' bug monitor (« ${BUG_MONITOR_ROLE} ») does: the person noted it from the Dashboard Projet, naming no session; search the sessions and the code for the bug their text describes, then follow the steps below for what you find, step 2's scope holding: when it points only to a defect of another project's own application, not of Selo Ops or selo, add no entry and tell them so. Its entry's \`sessionId\` is the session that shows the bug; when none shows it, your own session's id ($CLAUDE_CODE_SESSION_ID in Bash). Talk to the person in French. ${BRIEF_REPLIES}`,
    `${stepsOf(place, "start no session: a fix the person accepts goes to Selo Ops' dev agent (step 6)")}\n${fixProposalOf(place)}`,
  ].join("\n\n");

// `bug-monitor` BR-04: the oldest queued items that fit within the bound, in queue order (only a prefix is ever
// sent, `afterSent`), the session events, then the fix requests under their own heading; those left over wait.
export function bugEventsPromptOf(place: Place, events: QueuedEvent[]): { prompt: string; sent: number } {
  const promptOf = (batch: QueuedEvent[]) => {
    const sessions = batch.filter((e): e is BugEvent => kindOf(e) === "event");
    const fixes = batch.filter((e): e is BugFixRequest => kindOf(e) === "fix");
    return [
      `${BUG_EVENTS_TITLE}\n\n${rulesOf(place)}`,
      ...(sessions.length > 0 ? [`Events, oldest first:\n${sessions.map(eventLines).join("\n")}`] : []),
      ...(fixes.length > 0 ? [`Fix requests, oldest first:\n${fixes.map(fixLines).join("\n")}`] : []),
    ].join("\n\n");
  };
  let sent = 0;
  while (sent < events.length && promptOf(events.slice(0, sent + 1)).length <= EVENTS_PROMPT_MAX) sent += 1;
  return { prompt: promptOf(events.slice(0, sent)), sent };
}

const eventOf = (s: Session, projectNames: Map<string, string>): BugEvent => ({
  sessionId: s.id,
  project: projectNames.get(s.projectId) ?? s.projectId,
  folder: s.folder,
  request: s.request || null,
  recap: s.recap,
  runId: s.runId,
});

// `bug-monitor` BR-10, BR-11, `dev-agent` BR-05: the session a kept session's job goes on in after a `/clear`, null when
// none, the predecessor's name, children and job moved to it. Every write is safe to run again; a chain of clears is
// followed in one step.
export function successorMover({
  links,
  launcher,
  names,
  parents,
}: {
  links: Pick<SessionLinkRepository, "list" | "saveMany">;
  launcher: Pick<SessionLauncher, "currentSessionOf">;
  names: Pick<SessionNameRepository, "list" | "save" | "remove">;
  parents: Pick<SessionParentRepository, "moveChildren">;
}) {
  return async (current: string, predecessors: string[]): Promise<string | null> => {
    const jobId = jobIdOf((await links.list()).find((l) => l.sessionId === current)?.jobId);
    if (jobId === null) return null;
    const next = await launcher.currentSessionOf(jobId);
    if (next === null || next === current || predecessors.includes(next)) return null;
    const name = (await names.list()).find((n) => n.sessionId === current);
    if (name !== undefined) {
      await names.save({ ...name, sessionId: next });
      await names.remove(current);
    }
    await parents.moveChildren(current, next);
    await links.saveMany([{ sessionId: next, origin: "cli", jobId, bridgeSessionId: null, desktopSessionId: null }]);
    return next;
  };
}

// `bug-monitor` BR-01, `dev-agent` BR-01: a kept session still named by its bare role, as before « {project}/{role} »,
// takes its typed name; a name the person gave is kept. shortcut: checked once per session id and API run; drop once every
// install has run it.
export function legacyNameFixer(names: Pick<SessionNameRepository, "list" | "save">, clock: Clock) {
  const checked = new Set<string>();
  return async (sessionId: string, role: string, nameOf: () => string): Promise<void> => {
    if (checked.has(sessionId)) return;
    const found = (await names.list()).find((n) => n.sessionId === sessionId);
    if (found?.name === role) await names.save({ sessionId, name: nameOf(), updatedAt: clock.now() });
    checked.add(sessionId);
  };
}

// `bug-monitor` BR-02, `dev-agent` BR-02: the id of a launched kept session, null when Claude Code did not name it or
// gave no job id (never listed before the export sees it, so it could be forgotten as missing): it is then not recorded.
export const keptSessionIdOf = (launched: { id: string | null; sessionId: string | null }): string | null =>
  launched.sessionId !== null && jobIdOf(launched.id) !== null ? launched.sessionId : null;

// `bug-monitor` BR-02, `dev-agent` BR-02: whether a kept session is forgotten on this read: archived, or missing two reads
// in a row, a successor with no run yet (BR-11) or just followed (BR-10, its export file still to come) never missing.
export function presenceOf(clock: Clock) {
  let missing = 0;
  let followedAt = -Infinity;
  return {
    reset(isFollowed = false) {
      missing = 0;
      if (isFollowed) followedAt = clock.now().getTime();
    },
    isForgotten(found: Pick<Session, "isArchived"> | undefined, isRunless: boolean): boolean {
      const isFollowing = clock.now().getTime() < followedAt + FOLLOW_GRACE_MS;
      missing = found === undefined && !isRunless && !isFollowing ? missing + 1 : 0;
      return found?.isArchived === true || missing >= MISSING_TICKS;
    },
  };
}

export function createBugMonitor({
  appSettings,
  stops,
  sessions,
  projects,
  launches,
  launcher,
  links,
  parents,
  names,
  config,
  apiUrl,
  clock,
  debounce,
}: {
  appSettings: Pick<AppSettingsRepository, "read" | "write" | "isCliLaunch" | "isBugMonitor">;
  stops: Pick<SessionStopRepository, "list">;
  sessions: Pick<SessionService, "reply" | "list" | "runlessRootOf">;
  projects: Pick<ProjectService, "projectIdOf">;
  launches: Pick<LaunchService, "launch">;
  launcher: Pick<SessionLauncher, "currentSessionOf">;
  links: Pick<SessionLinkRepository, "list" | "saveMany">;
  parents: Pick<SessionParentRepository, "moveChildren">;
  names: Pick<SessionNameRepository, "list" | "save" | "remove">;
  config: BugMonitorConfig;
  apiUrl: string;
  clock: Clock;
  debounce?: EventDebounce | undefined;
}) {
  const update = storeOf<BugMonitorState>(appSettings, STATE, stateSchema, { sessionId: null, events: [], predecessors: [], analyses: [], delivered: [], startedAt: null, failedAt: null });

  const toSuccessor = successorMover({ links, launcher, names, parents });
  // `bug-monitor` BR-10, BR-11: the recorded monitor's job goes on in another session after a `/clear`: that successor
  // becomes the monitor, the state written last, so that a failure is tried again on the next tick.
  const follow = async (): Promise<boolean> => {
    const { sessionId: current, predecessors } = await update((state) => state);
    if (current === null) return false;
    const next = await toSuccessor(current, predecessors);
    if (next === null) return false;
    const after = await update((state) => (state.sessionId === current ? { ...state, sessionId: next, predecessors: [...state.predecessors, current] } : state));
    return after.sessionId === next;
  };
  const place = { bugsDir: config.bugsDir, apiUrl, root: config.root };
  const inFlight = new Set<string>();
  const isRowOn = async () => !(await isAgentDisabled(appSettings, projects.projectIdOf(config.root), "bugMonitor"));

  // `bug-monitor` BR-01, BR-02: through the launch, as any CLI session; a monitor that cannot be kept (`keptSessionIdOf`)
  // is not recorded.
  const launchMonitor = async (): Promise<string> => {
    const projectId = projects.projectIdOf(config.root);
    if (projectId === null) throw new AppError(404, "checkout_not_found", "No project of the export holds Selo Ops' checkout");
    const launched = await launches.launch(projectId, { folder: config.root, command: bugMonitorInstructionsOf(place), title: BUG_MONITOR_ROLE, isAutoMode: true }, { isBugMonitor: true });
    const sessionId = keptSessionIdOf(launched);
    if (sessionId === null) throw new AppError(502, "bug_monitor_unnamed", "Claude Code started the bug monitor without naming its session or its job");
    await update((state) => ({ ...state, sessionId, startedAt: clock.now().toISOString() }));
    // `session` BR-37: written to the store directly, the monitor not being listed yet; a failure leaves it unnamed.
    await names.save({ sessionId, name: BUG_MONITOR_NAME, updatedAt: clock.now() }).catch((error: unknown) => console.error("bug monitor not named:", messageOf(error)));
    return sessionId;
  };
  // `bug-monitor` BR-16: the recorded monitor, else one started; one start at a time (a launch takes up to 30 s), a
  // concurrent caller awaiting the same one. A failed start refuses every caller with its error for a minute: an unnamed
  // one may still run, so that the watch and the requests never start one per call. shortcut: an unnamed monitor is not
  // followed, another starts a minute later; upgrade if seen.
  let starting: Promise<string> | null = null;
  let lastError: unknown = null;
  const wake = async (): Promise<string> => {
    const { sessionId, failedAt } = await update((state) => state);
    if (sessionId !== null) return sessionId;
    if (starting === null && lastError !== null && failedAt !== null && clock.now().getTime() < Date.parse(failedAt) + RETRY_MS) throw lastError;
    starting ??= launchMonitor()
      .catch(async (error: unknown) => {
        lastError = error;
        await update((state) => ({ ...state, failedAt: clock.now().toISOString() })).catch((failure: unknown) => console.error("bug monitor failed start not recorded:", messageOf(failure)));
        throw error;
      })
      .finally(() => {
        starting = null;
      });
    return starting;
  };

  // `bug-monitor` BR-08, BR-15, BR-16: an analysis session started at once, the monitor, woken first, named as its parent
  // (`session` BR-38), while its row's switch and the CLI mode are on.
  const startAnalysis = async (command: string, title: string, model?: LaunchModel): Promise<void> => {
    if (!(await isRowOn())) throw new BusinessRuleError("bug_monitor_off", "The bug monitor is switched off");
    if (!(await appSettings.isCliLaunch())) throw new BusinessRuleError("cli_launch_off", "« Lancer les sessions en CLI » is off");
    const projectId = projects.projectIdOf(config.root);
    if (projectId === null) throw new AppError(404, "checkout_not_found", "No project of the export holds Selo Ops' checkout");
    const monitorId = await wake();
    const launched = await launches.launch(projectId, { folder: config.root, command, title, isAutoMode: true, parentSessionId: monitorId, ...(model === undefined ? {} : { model }) });
    const analysisId = launched.sessionId;
    // BR-03: never an event; one Claude Code did not name cannot be told apart.
    if (analysisId !== null) await update((state) => ({ ...state, analyses: [...state.analyses, analysisId] }));
  };
  return {
    // sessions-live FR-103, `bug-monitor` BR-12: the row's agent, its reset and the prompt resuming it switched on again.
    root: config.root,
    recordedId: () => bugMonitorIdOf(appSettings),
    wake,
    // The old monitor never an event (BR-03); the next one gets the events not sent (BR-02).
    forget: (old: string | null) => update((state) => (state.sessionId === old ? { ...state, sessionId: null, predecessors: old === null ? state.predecessors : [...state.predecessors, old] } : state)),
    resumePrompt: `${AGENT_RESUME_TITLE}\n\n${bugMonitorInstructionsOf(place)}`,

    // A sent bug: queued through the tick's own store, so that neither overwrites the other; sent with the
    // events, to a new monitor too (BR-02).
    queueFix: (fix: Omit<BugFixRequest, "kind">) => update((state) => ({ ...state, events: [...state.events, { kind: "fix" as const, ...fix }] })),

    // `bug-monitor` BR-08: for a session of the export but the monitor, whatever its state and however often, one analysis
    // session started at once, the recorded monitor named as its parent (`session` BR-38).
    async analyse(id: string, text: string | undefined): Promise<void> {
      const list = await sessions.list();
      const session = list.sessions.find((s) => s.id === id && !s.isOutsideSelo && s.flow !== "launch");
      if (session === undefined) throw new NotFoundError("Session", id);
      if (session.isBugMonitor) throw new BusinessRuleError("is_bug_monitor", "The bug monitor does not analyse itself");
      const request = bugAnalysisRequestOf(session);
      // Within what the launch route takes as a title.
      await startAnalysis(bugAnalysisPromptOf(place, request, text ?? "", eventOf(session, new Map(list.projects.map((p) => [p.id, p.name])))), cut(text ? `${request} ${text}` : request, 2_000));
    },

    // `bug-monitor` BR-15: a bug noted on the person's text alone, analysed as BR-08's on the model chosen.
    note: (text: string, model: LaunchModel | undefined) => startAnalysis(bugNotePromptOf(place, text), cut(`${BUG_NOTE_REQUEST} ${text}`, 2_000), model),

    // On the watch's tick: `changed` are the sessions whose state the watch saw change, none at its baseline (BR-03).
    // `fresh`: the agents' reset of the monitor (BR-12), reached at call time (BR-14).
    watch(fresh?: () => Promise<unknown>) {
      const presence = presenceOf(clock);
      const sender = eventSender({ sessions, stops, clock, inFlight, label: "bug monitor", debounce });
      const fixLegacyName = legacyNameFixer(names, clock);
      // BR-14: one reset at a time; a failed one tried again a minute later, never on every tick.
      let isResetting = false;
      let resetAt = 0;
      const freshStart = async (reset: () => Promise<unknown>) => {
        if (isResetting || clock.now().getTime() < resetAt) return;
        isResetting = true;
        try {
          await reset();
        } catch (error) {
          resetAt = clock.now().getTime() + RETRY_MS;
          console.error("bug monitor not started fresh:", messageOf(error));
        } finally {
          isResetting = false;
        }
      };

      // `bug-monitor` BR-02: not awaited by the tick; a failure logged once, `wake` refusing with it until its retry.
      let logged: unknown = null;
      const start = () => {
        void wake().catch((error: unknown) => {
          if (error === logged) return;
          logged = error;
          console.error("bug monitor not started:", messageOf(error));
        });
      };
      // The monitor the missing reads were counted for: a new one, whoever started it, starts from none.
      let counted: string | null = null;

      return {
        async tick(list: SessionsResponse, changed: Session[]): Promise<void> {
          // A failure never costs the tick its other work.
          try {
            // `bug-monitor` BR-10: before the missing reads are counted, so that a predecessor gone never starts another;
            // whatever the switches, so that a monitor cleared while off is still the one once on (BR-02).
            if (await follow().catch((error: unknown) => console.error("bug monitor successor not recorded:", messageOf(error)))) presence.reset(true);
            // `bug-monitor` BR-03, BR-12: events while listening and its row's switch are on; anything sent, or started,
            // while its row's switch and the CLI mode are.
            const isRowOnNow = await isRowOn();
            const isListening = isRowOnNow && (await appSettings.isBugMonitor());
            const isOn = isRowOnNow && (await appSettings.isCliLaunch());
            const projectNames = new Map(list.projects.map((p) => [p.id, p.name]));
            let monitor: Recipient | undefined;
            const state = await update((before) => {
              if (before.sessionId !== counted) {
                presence.reset();
                counted = before.sessionId;
              }
              const found = list.sessions.find((s) => s.id === before.sessionId);
              // `bug-monitor` BR-11: a successor with no run yet is not listed, yet is there.
              const runlessRoot = found === undefined && before.sessionId !== null ? sessions.runlessRootOf(before.sessionId) : null;
              // `bug-monitor` BR-02: forgotten once the person archived it or once missing two reads in a row; its events
              // go to the next one.
              const sessionId = before.sessionId !== null && presence.isForgotten(found, runlessRoot !== null) ? null : before.sessionId;
              monitor = sessionId === null ? undefined : (found ?? (runlessRoot === null ? undefined : { id: sessionId, runId: NO_RUN_YET, canReply: true }));
              // `bug-monitor` BR-03: switched off, no event; the CLI mode off still queues them, sent once it is on (BR-04);
              // the sessions it went on from and the analysis sessions started for it (BR-08) are no events either.
              const isMonitor = (id: string) => id === before.sessionId || before.predecessors.includes(id) || before.analyses.includes(id);
              // BR-03: a run sent or queued already is no event, its state entering « Job done » again (a reply's stop lifted).
              const known = new Set([...before.delivered, ...before.events.flatMap((e) => runKeyOf(e) ?? [])]);
              const added = isListening ? changed.filter((s) => s.state === "job-done" && !isMonitor(s.id)).map((s) => eventOf(s, projectNames)).filter((e) => !known.has(runKeyOf(e) ?? "")) : [];
              return { ...before, sessionId, events: [...before.events, ...added] };
            });
            if (state.sessionId !== null) await fixLegacyName(state.sessionId, BUG_MONITOR_ROLE, () => BUG_MONITOR_NAME).catch((error: unknown) => console.error("bug monitor not renamed:", messageOf(error)));
            // `bug-monitor` BR-02: switched off, the recorded monitor stays as it is and is sent nothing; started by the
            // watch only while listening, else on request (BR-16).
            if (!isOn) return;
            if (state.sessionId === null) {
              if (isListening) start();
              return;
            }
            // BR-14: listening, idle, nothing pending nor on its way, past its context or its day: started fresh through
            // BR-12's reset.
            const listed = list.sessions.find((s) => s.id === state.sessionId);
            if (isListening && fresh !== undefined && listed !== undefined && state.events.length === 0 && !inFlight.has(listed.id) && isFreshStartDue(listed, state.startedAt === null ? null : new Date(state.startedAt), clock.now())) {
              void freshStart(fresh);
              return;
            }
            if (monitor === undefined || state.events.length === 0 || !(await sender.readiness())(monitor, state.events)) return;
            const { prompt, sent } = bugEventsPromptOf(place, state.events);
            const sentEvents = state.events.slice(0, sent);
            // BR-03: each event sent marked delivered by its run, in the write that takes it out of the queue.
            const sentKeys = sentEvents.flatMap((e) => runKeyOf(e) ?? []);
            void sender.send(monitor, prompt, () => update((s) => ({ ...s, events: afterSent(s.events, sentEvents), delivered: [...s.delivered, ...sentKeys].slice(-DELIVERED_MAX) })));
          } catch (error) {
            console.error("bug monitor failed:", messageOf(error));
          }
        },
      };
    },
  };
}

export type BugMonitor = ReturnType<typeof createBugMonitor>;
