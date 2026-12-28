import { z } from "zod";
import { problemDetailsSchema } from "../../shared/errors.js";
import { registry } from "../../shared/openapi.js";
import { attachmentIdsSchema } from "../attachments/attachments.schema.js";
import { BUG_ID_PATTERN } from "../bugs/bugs.schema.js";
import { sheetSummarySchema } from "../question-sheets/question-sheets.schema.js";
import { agentModelSchema, launchEffortSchema, launchModelSchema } from "../settings/settings.models.js";
import { TODO_ID } from "../todos/todos.file.js";
import { REVIEW_KINDS, type ExportRun } from "./sessions.export.js";
import { LAUNCHED_FAILURES } from "./sessions.table.js";

type Phase = ExportRun["phase"];

// The export's phases, plus a wait on a permission dialog, which only Claude Code's status file tells (`session` BR-16).
export const SESSION_STATES = [
  "awaiting-answer",
  "awaiting-permission",
  "awaiting-commit",
  // `session` BR-35: a launch the export has not seen yet, past 30 s, then under 30 s.
  "start-blocked",
  "stopped",
  "working",
  "starting",
  "turn-ended",
  "job-done",
] as const satisfies readonly (Phase | "awaiting-permission" | "start-blocked" | "starting")[];

export const sessionStateSchema = z.enum(SESSION_STATES).meta({ id: "SessionState" });

// `session` BR-54: archived, CLI mode off, at work, waiting on the person, held outside the background, replied, else
// its folder gone or a state no reply takes.
export const replyBlockSchema = z.enum(["archived", "cli_off", "working", "waiting", "held", "replied", "gone"]).meta({ id: "ReplyBlock" });

export type ReplyBlock = z.infer<typeof replyBlockSchema>;

export const closeBlockerSchema = z
  .enum(["not-done", "pending-commit", "question", "dirty-files", "background-tasks", "subagents"])
  .meta({ id: "CloseBlocker" });

const commitSchema = z.object({ sha: z.string(), subject: z.string() });

export const trailEntrySchema = z
  .object({ at: z.iso.datetime(), skill: z.string().nullable(), step: z.string().nullable(), substep: z.string().nullable(), phase: sessionStateSchema })
  .meta({ id: "TrailEntry" });

// `session` BR-18: what the export says a session or a run consumed; Selo Ops never counts it.
export const tokensSchema = z
  .object({ input: z.number().int(), cacheRead: z.number().int(), cacheWrite: z.number().int(), output: z.number().int() })
  .meta({ id: "Tokens" });

const usageFields = {
  calls: z.number().int(),
  tokens: tokensSchema,
  // Most tokens first; calls with no model count in the totals only.
  byModel: z.array(z.object({ model: z.string(), calls: z.number().int(), tokens: tokensSchema })),
};

export const usageSchema = z.object(usageFields).meta({ id: "Usage" });

export const runUsageSchema = z
  .object({
    ...usageFields,
    // Most called first; the advisor as `advisor`.
    tools: z.array(z.object({ name: z.string(), count: z.number().int() })),
    // `how`: `tool`, `command` or `preloaded`, any other value a later export may add kept as is.
    skills: z.array(z.object({ name: z.string(), count: z.number().int(), how: z.string() })),
    // The latest 50 prompts of the run, oldest first; `at` null when the transcript gives no time.
    prompts: z.array(z.object({ at: z.string().nullable(), calls: z.number().int(), tokens: tokensSchema })),
    // `session` BR-19: false while the figures may still grow; true when they cover only the transcript's last 32 MB.
    settled: z.boolean(),
    partial: z.boolean(),
  })
  .meta({ id: "RunUsage" });

// `model`: the subagent's real model, the top one of its own usage (`session` BR-20); null with no usage (stopped by Esc).
const subagentSchema = z.object({
  type: z.string(),
  task: z.string().nullable(),
  state: sessionStateSchema,
  // When it started and when the export last saw it: the turn's timeline places it and gives its duration (sessions-live FR-41).
  since: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  model: z.string().nullable(),
  usage: usageSchema.nullable(),
});

const runSummarySchema = z.object({
  since: z.iso.datetime(),
  request: z.string(),
  isRequestCut: z.boolean(),
  isRequestImage: z.boolean(),
  usage: runUsageSchema.nullable(),
});

// `session` BR-30: a question or a permission the selo-feed hook wrote for the session, as Claude Code gave it.
export const sessionWaitSchema = z
  .object({
    // The wait's id, a UUID: its answer is sent to it (`session` BR-33).
    stamp: z.string(),
    kind: z.enum(["question", "permission"]),
    // Set when a subagent asked.
    agentId: z.string().nullable(),
    at: z.iso.datetime(),
    // « en attente »: the hook waits for Selo Ops' answer and `waitUntil` is still ahead by the API's clock; false: read-only.
    isWaiting: z.boolean(),
    // When the hook stops waiting; null when it never waited (phone mode off), past once the deadline passed.
    waitUntil: z.iso.datetime().nullable(),
    // `question` only: its 1 to 4 questions.
    questions: z
      .array(
        z.object({
          question: z.string(),
          header: z.string().nullable(),
          options: z.array(z.object({ label: z.string(), description: z.string().nullable() })),
          multiSelect: z.boolean(),
        }),
      )
      .nullable(),
    // `permission` only: the tool, a readable line of its input, and Bash's description of the command.
    toolName: z.string().nullable(),
    summary: z.string().nullable(),
    description: z.string().nullable(),
  })
  .meta({ id: "SessionWait" });

// `session` BR-61: what a session asks of the person (a question, a permission, a commit to validate, a research's proposals
// waiting, a guided review, BR-97), read once every wait, run or proposal it holds is marked read.
export const sessionAttentionSchema = z
  .object({ kind: z.enum(["question", "permission", "commit", "proposals", "guided-review"]), isRead: z.boolean() })
  .meta({ id: "SessionAttention" });
export type SessionAttention = z.infer<typeof sessionAttentionSchema>;

// sessions-live FR-156: one worktree a landing session lands: its work's session (the one that developed it, else the
// one landed; null when none is known), its step, its landing commit once merged and the landing's commits hold it, and
// the entry's reason when it is left for later.
export const landingWorkSchema = z
  .object({
    worktree: z.string(),
    sessionId: z.string().nullable(),
    step: z.enum(["waiting", "merging", "conflict", "merged", "later"]),
    commit: z.object({ sha: z.string(), subject: z.string(), at: z.iso.datetime().nullable() }).nullable(),
    reason: z.string().nullable(),
  })
  .meta({ id: "LandingWork" });

export const landingReleaseSchema = z
  .object({ sha: z.string(), version: z.string(), at: z.iso.datetime().nullable() })
  .meta({ id: "LandingRelease" });

// `session` BR-93, BR-94: the review the current run's done footer asks, on a « Job done » run only. « Review attendue »
// while its kind is not `none` and it is not validated; `none` reads « Terminé », its reason saying why.
export const sessionReviewSchema = z
  .object({
    kind: z.enum(REVIEW_KINDS),
    reason: z.string().nullable(),
    // `project` BR-20: the choices taken without the person, from its worktree's landing entry; empty without one.
    points: z.array(z.string()),
    isValidated: z.boolean(),
    // sessions-live FR-217: 1, then 2 after the first corrections sent (« 2e passage »), and so on.
    pass: z.number().int().min(1),
    // sessions-live FR-217: the session's last commit when the latest corrections were sent (« depuis ta review »); null before.
    reviewedSha: z.string().nullable(),
  })
  .meta({ id: "SessionReview" });
export type SessionReview = z.infer<typeof sessionReviewSchema>;

// `session` BR-96 to BR-99: a session's guided review under way, from the newest main run that marked one, with the person's
// reading Selo Ops keeps.
const guidedCheckViewSchema = z.object({ isOk: z.boolean(), line: z.string() }).nullable();
const guidedFileViewSchema = z.object({
  path: z.string(),
  // The former path of a renamed file.
  from: z.string().nullable(),
  // Null for a file outside every component.
  component: z.string().nullable(),
  isTest: z.boolean(),
  kind: z.enum(["new", "changed", "deleted"]),
  line: z.string(),
  // The session's answer to the person's last comment on the file.
  answer: z.string().nullable(),
  // `validated` as read; `commented`: a comment waits or is under way, validated or not; `changed` since the person
  // validated or commented it; else `to-read`.
  state: z.enum(["validated", "commented", "to-read", "changed"]),
  // The person validated it with edits, in this review.
  isEdited: z.boolean(),
  // The person's last comment: `kept` (not sent yet), `sent` (the session works on it), `answered` (the session came back
  // since). `hasEdits`: it carries pending edits.
  comment: z.object({ text: z.string(), state: z.enum(["kept", "sent", "answered"]), hasEdits: z.boolean() }).nullable(),
});
export const sessionGuidedReviewSchema = z
  .object({
    // `session` BR-97: « Code à relire »: the turn ended on the review; the person's word is taken only then.
    isWaiting: z.boolean(),
    // sessions-live FR-228: « reprend tes retours »: comments sent, the session not back yet.
    isResuming: z.boolean(),
    lane: z.string().nullable(),
    // The commit the files are compared with, its full hash; null when the session gave none.
    base: z.string().nullable(),
    // `session` BR-110: the one Selo Ops launched, not one the session came to.
    isLaunched: z.boolean(),
    checks: z.object({ tests: guidedCheckViewSchema, browser: guidedCheckViewSchema }),
    files: z.array(guidedFileViewSchema),
    at: z.iso.datetime(),
  })
  .meta({ id: "SessionGuidedReview" });
export type SessionGuidedReview = z.infer<typeof sessionGuidedReviewSchema>;

// `session` BR-109, sessions-live FR-245: why « Lancer une relecture guidée » is offered but disabled, the first reason that
// holds: the reply's own reasons for a work not merged (BR-54), its worktree gone before its merge, a merge of it under
// way, its branch under test in the main checkout (`project` BR-58), a selo-flow without `guided`.
export const guidedLaunchBlockSchema = z.enum(["cli_off", "held", "replied", "gone", "worktree_gone", "landing", "testing", "plugin_old"]).meta({ id: "GuidedLaunchBlock" });
export type GuidedLaunchBlock = z.infer<typeof guidedLaunchBlockSchema>;

// `session` BR-110, sessions-live FR-246: the guided review Selo Ops launched on the session.
export const launchedReviewSchema = z
  .object({
    // `sent`: the corrections reached a session (BR-111), the review going on there.
    state: z.enum(["preparing", "ready", "sent", "failed"]),
    // `failed` only: why, with the failure's own words when it gave some.
    failure: z.enum(LAUNCHED_FAILURES).nullable(),
    detail: z.string().nullable(),
    // The files read, those of the session until git gave the work's.
    fileCount: z.number().int().nonnegative(),
    // The files are the base branch's: the corrections go to a new worktree (BR-111).
    isMerged: z.boolean(),
    // A merged work's `sent` only: the session started for its corrections, null when its id is not known.
    followUpId: z.string().nullable(),
    at: z.iso.datetime(),
  })
  .meta({ id: "LaunchedReview" });

export type LandingWork = z.infer<typeof landingWorkSchema>;
export type LandingRelease = z.infer<typeof landingReleaseSchema>;

// `session` BR-118: its place in the queue of the project's one instance of the app, and who holds it: a branch under test, another
// session's browser test, an app the person runs (`branch`: its checkout's) or a program outside selo; `holder` null: nobody
// known yet; `since` null: not known.
export const instanceWaitSchema = z
  .object({
    rank: z.number().int().positive(),
    since: z.iso.datetime(),
    isForPerson: z.boolean(),
    holder: z.object({ kind: z.enum(["session", "branch", "app", "foreign"]), sessionId: z.string().nullable(), branch: z.string().nullable(), ticketId: z.number().int().nullable(), since: z.iso.datetime().nullable() }).nullable(),
  })
  .meta({ id: "InstanceWait" });

export const sessionSchema = z
  .object({
    id: z.string(),
    projectId: z.string(),
    branch: z.string().nullable(),
    folder: z.string(),
    // sessions-live FR-97: the slot of the live run of the session's worktree, null outside a worktree or with none.
    slot: z.number().int().nullable(),
    // sessions-live FR-159: whether the session's worktree is still there (its folder on disk and in git's record), null
    // outside a worktree.
    worktreeState: z.enum(["present", "removed"]).nullable(),
    // `session` BR-22: how the current run is driven (`free`, `fastlane`, `blueprint`, `pilot`) and the selo skill
    // running now, null when none.
    flow: z.string(),
    skill: z.string().nullable(),
    // `session` BR-22: `iterate` for a fastlane run in its iterate mode, `autonomous` for an autonomous pilot, else null.
    mode: z.string().nullable(),
    // `session` BR-22: a fastlane in its iterate mode still in its loop (no mark past `code` in the current run).
    isIterating: z.boolean(),
    // sessions-live FR-41: the current run's history, oldest first; empty outside selo and before the run's first change.
    trail: z.array(trailEntrySchema),
    // True once the export dropped the trail's oldest entries.
    isTrailCut: z.boolean(),
    request: z.string(),
    isRequestCut: z.boolean(),
    // `session` BR-10: the request is empty because its prompt is an image with no text; false outside selo.
    isRequestImage: z.boolean(),
    blueprint: z.string().nullable(),
    step: z.string().nullable(),
    substep: z.string().nullable(),
    state: sessionStateSchema,
    isClosed: z.boolean(),
    // `session` BR-117: its work, registered or its ticket's, is not merged; `ended`: closed in Claude Code, the session is
    // open for that work alone. Null otherwise, and once archived.
    pendingWork: z.enum(["open", "ended"]).nullable(),
    isArchived: z.boolean(),
    archivedAt: z.iso.datetime().nullable(),
    canArchive: z.boolean(),
    // `session` BR-21: the person's note on the session, null when none.
    note: z.string().nullable(),
    // `session` BR-37: the name the person gave the session, null when none.
    name: z.string().nullable(),
    // `session` BR-75: its title wherever Selo Ops names it, computed on each read.
    title: z.string(),
    // `session` BR-38: the session whose launch started this one, null when none.
    parentId: z.string().nullable(),
    // `session` BR-41: Selo Ops launched the session as an orchestrator.
    isOrchestrator: z.boolean(),
    // `bug-monitor` BR-01: the session is the recorded bug monitor, always pinned (sessions-live FR-42).
    isBugMonitor: z.boolean(),
    // `dev-agent` BR-01: the session is a project's recorded dev agent, always pinned (sessions-live FR-42).
    isDevAgent: z.boolean(),
    // `session` BR-22: the session answers a question (`researcher` BR-06) or runs a recette (`qa` BR-01).
    isResearch: z.boolean(),
    isRecette: z.boolean(),
    // `ticket` BR-10, sessions-live FR-160: the earlier research of its ticket this research follows, gone when it started,
    // and the research that follows this one; null otherwise.
    researchFollows: z.string().nullable(),
    researchFollowedBy: z.string().nullable(),
    // `researcher` BR-05: a research's proposals waiting for the person's yes; 0 for any other session.
    pendingProposals: z.number().int().nonnegative(),
    // `researcher` BR-11, sessions-live FR-231: a research's newest question once « Répondu », and when « Lancer un dev »
    // sent it to the dev agent (null until then); null for any other session.
    researchQuestion: z.object({ id: z.string(), developedAt: z.string().nullable() }).nullable(),
    // `session` BR-61: what the session asks of the person, and whether the person marked it read (« J'ai lu »); null
    // when it asks nothing.
    attention: sessionAttentionSchema.nullable(),
    // `session` BR-47: Selo Ops launched the session as the landing of a worktree's work, and the session it lands, null
    // until the export shows it.
    isLanding: z.boolean(),
    landingOf: z.string().nullable(),
    // sessions-live FR-105: the landing session of this one, newest first launched; null when none.
    landedBy: z.string().nullable(),
    // sessions-live FR-105: the « Prêt » or « Échec » entry of the session's worktree, landed or not (a landing that failed
    // keeps its « Échec »); null otherwise.
    // `isHeld`: « Retenu » by its review (`project` BR-20), `review` that review, `sha` its commit, which a validation
    // names (`session` BR-94): the review panel shows a held entry whatever the session's run says.
    landingEntry: z
      .object({
        worktree: z.string(),
        status: z.enum(["ready", "failed"]),
        isHeld: z.boolean(),
        sha: z.string(),
        review: z.object({ kind: z.enum(REVIEW_KINDS), reason: z.string().nullable(), points: z.array(z.string()) }).nullable(),
        // `project` BR-20: held for a review it cannot read (« review illisible »).
        isReviewUnreadable: z.boolean(),
        // `project` BR-56: « Prêt » but in its project's « File de test », waiting or under test: nobody lands it.
        isAwaitingTest: z.boolean(),
        // `project` BR-63: its migrations when it skips that test, asked about before « Valider et merger »; empty otherwise.
        untestedMigrations: z.array(z.string()),
        // `project` BR-55: held by a launched guided review of its worktree, whatever `isHeld` says.
        isInGuidedReview: z.boolean(),
      })
      .nullable(),
    // sessions-live FR-105: the version the landing gives, on the landing session and the session it lands once linked; planned
    // until the landing wrote its changelog heading; null when the entry has no changelog line or VERSION cannot be read.
    landingVersion: z.object({ version: z.string(), isPlanned: z.boolean() }).nullable(),
    // sessions-live FR-156: a landing session's worktrees, in the order it lands them, each with its step; empty for any other.
    landingWorks: z.array(landingWorkSchema),
    // sessions-live FR-158: a release train's release commit (`session` BR-56), once its commits hold it; null otherwise.
    landingRelease: landingReleaseSchema.nullable(),
    // `session` BR-58: ended in « Job done » or « Tour terminé », even once a stop of Selo Ops, its archive's included, made it
    // « Arrêtée »: tells a landing that ended from one that failed or was stopped midway.
    hasEnded: z.boolean(),
    question: z.string().nullable(),
    // `awaiting-permission` only: the oldest wait's readable line, else the shell command to allow, else the tool's name;
    // null when neither names one.
    permissionTool: z.string().nullable(),
    // `session` BR-31: the waits shown, oldest first: those the hook holds, and a read-only one while Claude Code says the
    // session waits on it (BR-16, BR-17); empty for a closed or stopped session, and outside selo.
    waits: z.array(sessionWaitSchema),
    pendingCommit: z.object({ subject: z.string(), body: z.string() }).nullable(),
    error: z.string().nullable(),
    // `session` BR-116: the usage limit stopped it and Selo Ops resumes it by itself after that reset (null: not known yet);
    // its state reads `working` until then. Null for any other session.
    quotaWait: z.object({ resetsAt: z.iso.datetime().nullable() }).nullable(),
    // `session` BR-118: it waits for its project's one instance of the app, and Selo Ops resumes it at its turn; its state reads
    // `awaiting-answer` while the person alone can free the instance (`isForPerson`), else `working`. Null for any other session.
    instanceWait: instanceWaitSchema.nullable(),
    recap: z.string().nullable(),
    review: sessionReviewSchema.nullable(),
    // `session` BR-96: null without a guided review, once it is over, or archived.
    guidedReview: sessionGuidedReviewSchema.nullable(),
    // `session` BR-109: null where « Lancer une relecture guidée » is not offered, or once one is under way.
    guidedLaunch: z.object({ block: guidedLaunchBlockSchema.nullable() }).nullable(),
    launchedReview: launchedReviewSchema.nullable(),
    commits: z.array(commitSchema),
    // sessions-live FR-21: the resume prompt, else the first next step's command.
    nextAction: z.string().nullable(),
    // sessions-live FR-48: the `Next:` lines of the current run's done footer, in order; empty outside selo.
    nextSteps: z.array(z.object({ summary: z.string(), command: z.string() })),
    // sessions-live FR-89: the commands of « Action suivante » Selo Ops launched from the current run, in this session
    // (`here`, its reply) or a new one (`new`), with the latest launch's time; empty outside selo.
    nextLaunches: z.array(z.object({ command: z.string(), place: z.enum(["here", "new"]), launchedAt: z.iso.datetime() })),
    // `session` BR-20: the export's, else the top model of its latest main run with usage.
    model: z.string().nullable(),
    effort: z.string().nullable(),
    permissionMode: z.string().nullable(),
    blockers: z.array(closeBlockerSchema),
    subagents: z.array(subagentSchema),
    // `session` BR-18: the session's totals, and its current main run's; null for a session outside selo or a run before
    // its first stop.
    usage: usageSchema.nullable(),
    runUsage: runUsageSchema.nullable(),
    // `session` BR-45: the tokens the session's context holds, from its transcript's last main call; null when unknown.
    contextTokens: z.number().int().nonnegative().nullable(),
    // `session` BR-103: the time Claude worked over the turns written to its transcript, in milliseconds, null when unknown;
    // `workingSince`: its turn under way adds the time since then, null while none counts.
    workedMs: z.number().int().nonnegative().nullable(),
    workingSince: z.iso.datetime().nullable(),
    // `session` BR-52: the auto-compact threshold of its model in Claude Code's user settings; null when it has none.
    autoCompactWindow: z.number().positive().nullable(),
    // Every main run the export keeps, oldest first: its request, cleaned (`session` BR-10), "" when unreadable, and its
    // usage with what it did (tools, skills, prompts), null before its first stop.
    // Empty for a session outside selo.
    runs: z.array(runSummarySchema),
    // True once the export holds its 100 runs, subagents included: the oldest ones may be gone.
    isRunListCut: z.boolean(),
    // `session` BR-82: the files it wrote, then those of its recorded commits, each once.
    touchedFiles: z.array(z.string()),
    // `claude://claude.ai/epitaxy/local_{uuid}`, opening the session in the Claude desktop app; null for a session
    // the desktop app did not start, or that Selo Ops never saw running (`session` BR-11).
    desktopLink: z.string().nullable(),
    // `session` BR-25: `cli` for a background session of Claude Code, `app` for one the desktop app started, null for a
    // terminal session or one Selo Ops never saw running.
    origin: z.enum(["cli", "app"]).nullable(),
    // `claude://claude.ai/code/{id}`, opening the session in the Claude app through Remote Control; null when its Remote
    // Control session is unknown.
    remoteControlLink: z.string().nullable(),
    // `session` BR-26: Selo Ops stopped the session on its current run; it reads « Arrêtée » until a new run starts.
    isStopped: z.boolean(),
    // sessions-live FR-64: « Arrêter » offers only what the stop accepts: an open CLI session, its job id known, not
    // stopped yet.
    canStop: z.boolean(),
    // `session` BR-34: what « Arrêter » accepts, and its background process runs.
    isInBackground: z.boolean(),
    // The current run's id, sent back with a reply so that it never lands on a run the page did not show (`session` BR-28).
    runId: z.string(),
    // sessions-live FR-71, FR-126: « Répondre » offers only what a reply accepts, the CLI mode aside (`session` BR-28): a
    // session of the export, open or closed while its folder exists, or a background one outside selo, not archived,
    // « Commit à valider », « Tour terminé », « Job done » or « Arrêtée », that no live process holds outside the
    // background, and whose current run got no reply yet.
    canReply: z.boolean(),
    // `session` BR-54, sessions-live FR-127: why a reply is refused, the first reason that holds, the CLI mode included;
    // null when a reply goes.
    replyBlock: replyBlockSchema.nullable(),
    // A running Claude Code process with no file in the ops export (`session` BR-12): its flow is `free`, and it has no
    // recap, commits, blockers, subagents, files touched, effort nor permissions, which only the export gives.
    isOutsideSelo: z.boolean(),
    // The version of the selo-feed plugin that wrote the session's export file; null outside selo or in an older export.
    writtenBy: z.string().nullable(),
    // `session` BR-101: the selo plugins' versions the session loaded, by name; null outside selo, for a launch the export
    // has not seen yet, or in an export that recorded none.
    plugins: z.record(z.string(), z.string()).nullable(),
    // `session` BR-15: the first dated line of its transcript, else its oldest run kept, else its process's start.
    createdAt: z.iso.datetime(),
    // sessions-live FR-237: when the time elapsed since its creation stopped counting; null while it counts.
    settledAt: z.iso.datetime().nullable(),
    updatedAt: z.iso.datetime(),
  })
  .meta({ id: "Session" });

export const projectSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    branch: z.string().nullable(),
    // Null for a project only sessions outside selo show: its count needs a git process, never run on the poll.
    changedCount: z.number().int().nullable(),
  })
  .meta({ id: "Project" });

// `session` BR-01: a selo plugin Claude Code lists as installed, its distinct versions highest first (several for a
// plugin installed per project at different versions).
export const installedPluginSchema = z
  .object({ name: z.enum(["selo-flow", "selo-feed"]), versions: z.array(z.string()).min(1) })
  .meta({ id: "InstalledPlugin" });

export const sessionsResponseSchema = z.object({
  sessions: z.array(sessionSchema),
  projects: z.array(projectSchema),
  // Empty when Claude Code's list of installed plugins is missing or unreadable.
  plugins: z.array(installedPluginSchema),
});

// sessions-live FR-103: one agent of a project, its session recorded (null: never launched or forgotten) and its switch.
export const agentKindSchema = z.enum(["bugMonitor", "devAgent", "researcher", "qaTester"]).meta({ id: "AgentKind" });
export const agentSchema = z
  .object({
    // The project as the sessions name it.
    projectId: z.string(),
    // The project as `/v1/projects` and the agent routes name it.
    targetId: z.string(),
    kind: agentKindSchema,
    sessionId: z.string().nullable(),
    isEnabled: z.boolean(),
    // `settings` BR-12: « default » while never set.
    model: agentModelSchema,
    // `researcher` BR-05: « Recherche »'s proposals waiting for the person's yes, the project's; 0 for the other kinds.
    pendingProposals: z.number().int().nonnegative(),
    // sessions-live FR-132: « Recette »'s latest, the project's; null for the other kinds and before its first one.
    lastRecette: z
      .object({
        mode: z.enum(["targeted", "free"]),
        request: z.string().nullable(),
        launchedAt: z.iso.datetime(),
        state: z.enum(["running", "reported", "no-report"]),
        counts: z.object({ passed: z.number().int(), failed: z.number().int(), blocked: z.number().int() }).nullable(),
      })
      .nullable(),
  })
  .meta({ id: "Agent" });
// `session` BR-64: a session as the list sends it, without what only its detail shows (its runs, trail and subagents,
// read by `GET /v1/sessions/{id}`), nor `pendingWork`, whose effect on `isClosed` is all a page needs.
export const SESSION_DETAIL_ONLY = { runs: true, isRunListCut: true, runUsage: true, subagents: true, trail: true, isTrailCut: true, pendingWork: true } as const;
export const sessionRowSchema = sessionSchema.omit(SESSION_DETAIL_ONLY).meta({ id: "SessionRow" });
// `ticket` BR-31: whether a work goes through its project's « File de test », and why that is fixed: its branch is under
// test, its merge started or done.
export const testChoiceSchema = z.object({ isTested: z.boolean(), lock: z.enum(["under_test", "merging"]).nullable() }).meta({ id: "TestChoice" });
export type TestChoice = z.infer<typeof testChoiceSchema>;
export const testChoiceBodySchema = z.strictObject({ isTested: z.boolean() });
export const sessionsListSchema = sessionsResponseSchema.extend({
  sessions: z.array(sessionRowSchema),
  agents: z.array(agentSchema),
  // Each question sheet's state and counts (sessions-live FR-166, FR-168), whatever its session's.
  questionSheets: z.array(sheetSummarySchema),
  // sessions-live FR-249: by session id, the sessions that have the choice alone.
  testChoices: z.record(z.string(), testChoiceSchema),
  // `session` BR-64: per project, the archived sessions older than « Archivées récentes » (`settings` BR-18), left out.
  olderArchived: z.array(z.object({ projectId: z.string(), count: z.number().int().positive() })),
});
export const olderArchivedSchema = z.object({ sessions: z.array(sessionRowSchema) }).meta({ id: "OlderArchivedSessions" });
export type SessionRow = z.infer<typeof sessionRowSchema>;
export type SessionsList = Omit<z.infer<typeof sessionsListSchema>, "agents" | "questionSheets" | "testChoices">;
export type Agent = z.infer<typeof agentSchema>;
export type AgentKind = z.infer<typeof agentKindSchema>;
export const agentParamsSchema = z.object({ id: z.string().min(1), kind: agentKindSchema });
// Its switch, its model (`settings` BR-12), or both.
export const agentSwitchBodySchema = z
  .object({ isEnabled: z.boolean().optional(), model: agentModelSchema.optional() })
  .refine((body) => body.isEnabled !== undefined || body.model !== undefined, "isEnabled or model");

export const sessionParamsSchema = z.object({ id: z.string().min(1) });

export const NOTE_MAX = 280;
// Trimmed before the length check; an empty text removes the note.
export const noteBodySchema = z.object({ text: z.string().trim().max(NOTE_MAX) });

export const NAME_MAX = 80;
// `session` BR-37: trimmed before the length check; an empty text clears the name.
export const nameBodySchema = z.object({ text: z.string().trim().max(NAME_MAX) });

// `dev-agent` BR-12, `workbench` FR-53: the launch choices the person made in a dev launch button's menu, each absent while
// untouched; `model` null for « Selon Claude Code »; `checkout` for « Sur le checkout », the work run with no worktree;
// `grill` for « Me griller avant », `--questions business`.
export const devLaunchSchema = z
  .strictObject({
    lane: z.enum(["fastlane", "blueprint"]).optional(),
    mockup: z.literal(true).optional(),
    model: launchModelSchema.optional(),
    effort: launchEffortSchema.optional(),
    singleCommit: z.literal(true).optional(),
    noBrowser: z.literal(true).optional(),
    checkout: z.literal(true).optional(),
    grill: z.literal(true).optional(),
  })
  .meta({ id: "DevLaunch" });
export type DevLaunch = z.infer<typeof devLaunchSchema>;

export const REPLY_MAX = 2000;
// `session` BR-29: trimmed, never an option for Claude Code; the run id the page showed (`session` BR-28).
export const replyBodySchema = z.object({
  prompt: z
    .string()
    .trim()
    .min(1)
    .max(REPLY_MAX)
    .refine((prompt) => !prompt.startsWith("-"), "A reply never starts with « - »"),
  runId: z.string().min(1).max(200),
  // sessions-live FR-89: the prompt is the run's « Action suivante », launched « Dans cette session »; never inferred from
  // the prompt, so a free reply is never marked.
  isNextAction: z.boolean().optional(),
  // `session` BR-55: the files attached, their references after the text.
  attachments: attachmentIdsSchema.optional(),
});
export type ReplyBody = z.infer<typeof replyBodySchema>;

// sessions-live FR-111, `session` BR-40: the run the detail showed in « Job done ».
export const consultBodySchema = z.object({ runId: z.string().min(1).max(200) });
// sessions-live FR-153, `session` BR-61: the run and the waits' stamps the detail showed, so that a wait come since stays unread.
export const attentionReadBodySchema = consultBodySchema.extend({ stamps: z.array(z.uuid()).max(100) });

// `session` BR-33: the stamp names a file, so it is a UUID, nothing else.
export const waitParamsSchema = z.object({ id: z.string().min(1), stamp: z.uuid() });

export const ANSWER_MAX = 2000;
const answerTextSchema = z.string().trim().min(1).max(ANSWER_MAX);
// A question's answer: each question's text to an option's label or a free text, or for a multi-select its labels; a
// permission's: allow, or deny with an optional message to Claude; either may be released to Claude Code's dialog instead.
// Checked against the wait's pending file by the service.
export const waitAnswerBodySchema = z.union([
  z.strictObject({ answers: z.record(z.string(), z.union([answerTextSchema, z.array(answerTextSchema).min(1)])) }),
  z.strictObject({ behavior: z.enum(["allow", "deny"]), message: z.string().trim().max(ANSWER_MAX).optional() }),
  z.strictObject({ release: z.literal(true) }),
]);
export type WaitAnswerBody = z.infer<typeof waitAnswerBodySchema>;

export const fileDiffQuerySchema = z.object({ file: z.string().min(1).max(1000) });
// sessions-live FR-217: « depuis ta review », the recorded commits after this one only (`reviewedSha`).
export const fileSummaryQuerySchema = z.object({ since: z.string().regex(/^[0-9a-f]{4,40}$/i).optional() });

// A byte offset into the transcript, as a query parameter: digits only (no sign, exponent nor space), a safe integer.
const offsetSchema = z
  .string()
  .regex(/^\d{1,15}$/, "Expected a non-negative integer")
  .transform(Number);

// `session` BR-27: the path is never the caller's; only offsets, checked against the file once it is resolved.
export const conversationQuerySchema = z
  .object({
    // The older page: the messages before this offset, the `before` of the oldest page shown.
    before: offsetSchema.optional(),
    // The refresh: every message from this offset on.
    from: offsetSchema.optional(),
  })
  .refine((q) => q.before === undefined || q.from === undefined, { message: "Give before or from, not both", path: ["from"] });

// A message's content in the order it was written: the person's text, a paste folded, an image; Claude's text and tool calls.
const conversationPartSchema = z
  .discriminatedUnion("kind", [
    z.object({ kind: z.literal("text"), text: z.string() }),
    z.object({ kind: z.literal("pasted"), text: z.string() }),
    z.object({ kind: z.literal("image") }),
    // `session` BR-55: a file attached from Selo Ops, its reference not shown.
    z.object({ kind: z.literal("attachment"), id: z.string(), name: z.string(), isImage: z.boolean() }),
    // `target`: the file, the command's first line, the pattern, the URL, the subagent's task or the skill; null when none.
    z.object({ kind: z.literal("tool"), name: z.string(), target: z.string().nullable() }),
  ])
  .meta({ id: "ConversationPart" });

// sessions-live FR-162: what the person did not type, recognised from the transcript's structure.
const receivedMessageSchema = z.object({
  // A subagent's final report, a message of an agent of this session, another session's message, a prompt of Selo Ops.
  kind: z.enum(["report", "agent", "session", "selo-ops"]),
  // The subagent's or the session's name; null when the line gives none, and for Selo Ops.
  sender: z.string().nullable(),
  // The one session Selo Ops knows the sender's id names; null when none does.
  sessionId: z.string().nullable(),
  // A report whose task failed or was killed, or a runner's that opens with « Result: FAILED ».
  isFailed: z.boolean(),
  // The useful text, and the technical frame left out of it.
  text: z.string(),
  frame: z.string(),
  // What the person typed in the same message.
  typed: z.array(conversationPartSchema),
});

export const conversationMessageSchema = z
  .object({
    // The byte offset of its first line in the transcript: unique, oldest first.
    offset: z.number().int(),
    role: z.enum(["person", "claude"]),
    // When Claude Code wrote its first line; null when the line has no date.
    at: z.string().nullable(),
    // As the launches read them (`session` BR-43): a received message's text stays in them.
    parts: z.array(conversationPartSchema),
    // Null for what the person typed and for Claude's messages.
    received: receivedMessageSchema.nullable(),
  })
  .meta({ id: "ConversationMessage" });

// `session` BR-27, sessions-live FR-67 to FR-70: a session's transcript read as messages.
export const conversationSchema = z
  .object({
    // False when the transcript is missing or unreadable: nothing else is read.
    isAvailable: z.boolean(),
    // Oldest first.
    messages: z.array(conversationMessageSchema),
    // The offset of the oldest message given, to read the older ones before it; null when none lies before it.
    before: z.number().int().nullable(),
  })
  .meta({ id: "Conversation" });

// A part of a diff, cut at 200 000 characters.
const diffTextSchema = z.object({ diff: z.string(), isCut: z.boolean() });

// What one of the session's files (`session` BR-82) went through, read from git on a click (`session` BR-01).
export const fileDiffSchema = z
  .object({
    file: z.string(),
    // False when the session's folder is gone or is no git checkout: nothing else is read.
    isAvailable: z.boolean(),
    // The commits the export recorded for the session's runs that change the file, oldest first; `diff` null when git
    // no longer has the commit (a worktree landed, then removed).
    commits: z.array(z.object({ sha: z.string(), subject: z.string(), diff: z.string().nullable(), isCut: z.boolean() })),
    // The file against HEAD, null when unchanged; on a shared checkout it may hold other sessions' edits.
    uncommitted: diffTextSchema.nullable(),
  })
  .meta({ id: "FileDiff" });

// What each of the session's files (`session` BR-82) went through, summed over the session's recorded commits and its
// uncommitted part, read from git when the person asks for the files (`session` BR-01).
export const fileSummarySchema = z
  .object({
    // False when the session's folder is gone or is no git checkout: nothing else is read.
    isAvailable: z.boolean(),
    // One entry per file, in the order of the session's `touchedFiles`.
    files: z.array(
      z.object({
        file: z.string(),
        // Deleted when its last part removes it, added when its first part creates it; null when no part changes it.
        status: z.enum(["added", "modified", "deleted"]).nullable(),
        // Null when a part of it is binary.
        added: z.number().int().nullable(),
        removed: z.number().int().nullable(),
        isUncommitted: z.boolean(),
      }),
    ),
  })
  .meta({ id: "FileSummary" });

export type Session = z.infer<typeof sessionSchema>;
export type SessionWait = z.infer<typeof sessionWaitSchema>;
export type Project = z.infer<typeof projectSchema>;
export type InstalledPlugin = z.infer<typeof installedPluginSchema>;
export type SessionsResponse = z.infer<typeof sessionsResponseSchema>;
export type SessionState = z.infer<typeof sessionStateSchema>;
export type CloseBlocker = z.infer<typeof closeBlockerSchema>;
export type Usage = z.infer<typeof usageSchema>;
export type FileDiff = z.infer<typeof fileDiffSchema>;
export type SessionTrails = z.infer<typeof sessionTrailsSchema>;
export type FileSummary = z.infer<typeof fileSummarySchema>;
export type Conversation = z.infer<typeof conversationSchema>;
export type ConversationQuery = z.infer<typeof conversationQuerySchema>;
export type ConversationMessage = z.infer<typeof conversationMessageSchema>;
export type ConversationPart = ConversationMessage["parts"][number];
export type ReceivedMessage = z.infer<typeof receivedMessageSchema>;

const problem = (description: string) => ({
  description,
  content: { "application/problem+json": { schema: problemDetailsSchema } },
});

// sessions-live FR-41: the session's earlier main runs, oldest first, each with its history and the subagents started
// before the next main run; read when the detail shows the session, never on the 5 s refresh.
export const sessionTrailsSchema = z
  .object({
    runs: z.array(
      runSummarySchema.omit({ usage: true }).extend({
        // `session` BR-22: `iterate` or `autonomous`, else null.
        mode: z.string().nullable(),
        trail: z.array(trailEntrySchema),
        // True once the export dropped the trail's oldest entries.
        isTrailCut: z.boolean(),
        subagents: z.array(subagentSchema),
      }),
    ),
  })
  .meta({ id: "SessionTrails" });

registry.registerPath({
  method: "get",
  path: "/v1/sessions",
  summary: "Every session of the ops export and every running session outside selo, with its derived state, and their projects",
  responses: {
    200: { description: "The sessions, projects, each project's agents and each question sheet's counts", content: { "application/json": { schema: sessionsListSchema } } },
  },
});

registry.registerPath({
  method: "get",
  path: "/v1/sessions/archived",
  summary: "The archived sessions older than « Archivées récentes », left out of GET /v1/sessions, read when « Archivées » is unfolded",
  responses: { 200: { description: "Those sessions, as the list sends them", content: { "application/json": { schema: olderArchivedSchema } } } },
});

registry.registerPath({
  method: "get",
  path: "/v1/sessions/{id}",
  summary: "One session whole, its runs, trail and subagents included, archived or not",
  request: { params: sessionParamsSchema },
  responses: {
    200: { description: "The session", content: { "application/json": { schema: sessionSchema } } },
    404: problem("No such session"),
  },
});

registry.registerPath({
  method: "put",
  path: "/v1/sessions/{id}/test-choice",
  summary: "Send the session's work through its project's « File de test », or not: the same choice as its ticket's",
  request: { params: sessionParamsSchema, body: { content: { "application/json": { schema: testChoiceBodySchema } } } },
  responses: {
    200: { description: "The choice", content: { "application/json": { schema: testChoiceSchema } } },
    404: problem("No such session"),
    409: problem("The session has no such choice (no_test_choice), its branch is under test (branch_under_test), or its merge started (merge_started)"),
  },
});

registry.registerPath({
  method: "put",
  path: "/v1/sessions/{id}/archive",
  summary: "Archive a session, whatever its state; an open CLI session not stopped yet is stopped first, and a failed stop archives nothing",
  request: { params: sessionParamsSchema },
  responses: {
    204: { description: "Archived" },
    404: problem("The session is neither in the export, nor running outside selo, nor launched by Selo Ops in the last hour"),
    409: problem("A session Selo Ops launched that the export has not seen yet (launch_not_seen), or one whose launched guided review holds the person's edits in the work's files, not committed (guided_edited), or whose corrections are on their way (guided_sending)"),
    502: problem("Claude Code was not found, or failed to stop the session: its own words as the detail"),
    504: problem("Claude Code did not stop the session within 30 s"),
  },
});

registry.registerPath({
  method: "put",
  path: "/v1/sessions/{id}/consulted",
  summary: "Record that the person consulted this run of the session; a child its parent named in a worktree and « Job done », or a merged session of a project that archives them, is then archived on the watch's next tick (`session` BR-40, BR-119)",
  request: { params: sessionParamsSchema, body: { content: { "application/json": { schema: consultBodySchema } } } },
  responses: {
    204: { description: "Recorded" },
    404: problem("The session is neither in the export, nor running outside selo, nor launched by Selo Ops in the last hour"),
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/sessions/{id}/stop",
  summary: "Stop a CLI session through Claude Code's stop of its background job; it reads « Arrêtée » until a new run starts",
  request: { params: sessionParamsSchema },
  responses: {
    204: { description: "Stopped" },
    404: problem("The session is neither in the export, nor running outside selo, nor launched by Selo Ops in the last hour"),
    409: problem("The session is no CLI one (not_cli_session), is already stopped (already_stopped), has no known job id (no_job_id) or ended in Claude Code (session_closed)"),
    502: problem("Claude Code was not found, or failed to stop the session: its own words as the detail"),
    504: problem("Claude Code did not stop the session within 30 s"),
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/sessions/{id}/reply",
  summary: "Resume an idle CLI session with the person's reply, under its own id; its background process, still running, is stopped first",
  request: { params: sessionParamsSchema, body: { content: { "application/json": { schema: replyBodySchema } } } },
  responses: {
    204: { description: "The session resumed under its own id" },
    400: problem("The prompt is blank, longer than 2000 characters or starts with « - », the run id is missing, more than 5 files are attached, or one Selo Ops does not hold (attachment_unknown)"),
    404: problem("The session is neither in the export, nor running outside selo, nor launched by Selo Ops in the last hour"),
    409: problem(
      "« Lancer les sessions en CLI » is off (cli_launch_off), the current run is not the one sent (run_changed), the session can no longer be resumed (not_resumable), the main checkout on a branch under test (checkout_under_test, the branch in the detail), its job id is unknown (no_job_id), a stop of it is under way (already_stopped), or a reply to its current run is under way or was sent (reply_in_progress)",
    ),
    502: problem("Claude Code was not found (claude_not_found), failed to stop (stop_failed) or to resume the session (reply_failed), its own words as the detail, or started a copy under another id, left running (reply_copy)"),
    504: problem("The session's process did not end within 20 s of its stop (stop_not_landed), or Claude Code did not stop (stop_timeout) or resume it (reply_timeout) within 30 s"),
  },
});

// `session` BR-59: a message the person typed while the session works, sent as its reply once its turn ends.
export const QUEUED_MAX = 5;
export const queuedReplyBodySchema = replyBodySchema.pick({ prompt: true, attachments: true });
export type QueuedReplyBody = z.infer<typeof queuedReplyBodySchema>;
export const queuedReplySchema = z
  // `sheet`: the question sheet's own message (`question-sheet` BR-02, BR-08, BR-10), its request, the person's answers or a discussion's.
  .object({ id: z.uuid(), prompt: z.string(), attachments: z.array(z.uuid()), queuedAt: z.iso.datetime(), sheet: z.enum(["request", "answers", "discussion"]).optional() })
  .meta({ id: "QueuedReply" });
export type QueuedReply = z.infer<typeof queuedReplySchema>;
export const queuedRepliesResponseSchema = z.object({ items: z.array(queuedReplySchema) }).meta({ id: "QueuedReplies" });
export const queuedReplyParamsSchema = z.object({ id: z.string().min(1), itemId: z.uuid() });

registry.registerPath({
  method: "get",
  path: "/v1/sessions/{id}/queue",
  summary: "The messages queued for a session, oldest first, not sent yet",
  request: { params: sessionParamsSchema },
  responses: { 200: { description: "The queued messages", content: { "application/json": { schema: queuedRepliesResponseSchema } } } },
});

registry.registerPath({
  method: "post",
  path: "/v1/sessions/{id}/queue",
  summary: "Queue a message for a CLI session at work in the background; sent as its reply once its turn ends, with those queued before it",
  request: { params: sessionParamsSchema, body: { content: { "application/json": { schema: queuedReplyBodySchema } } } },
  responses: {
    201: { description: "The message queued", content: { "application/json": { schema: queuedReplySchema } } },
    400: problem("The prompt is blank, longer than 2000 characters or starts with « - », more than 5 files are attached, or one Selo Ops does not hold (attachment_unknown)"),
    404: problem("The session is not listed"),
    409: problem("The session is not at work in the background (not_queueable), or already holds 5 queued messages or 5 queued files (queue_full)"),
  },
});

registry.registerPath({
  method: "delete",
  path: "/v1/sessions/{id}/queue/{itemId}",
  summary: "Cancel a queued message not sent yet",
  request: { params: queuedReplyParamsSchema },
  responses: {
    204: { description: "The message is no longer queued" },
    404: problem("No such queued message: sent or cancelled already"),
    409: problem("The session's queued messages are being sent (queue_sending)"),
  },
});

registry.registerPath({
  method: "delete",
  path: "/v1/sessions/{id}/quota-wait",
  summary: "Give up resuming a session the usage limit stopped: « Arrêtée » from now on",
  request: { params: sessionParamsSchema },
  responses: {
    204: { description: "Selo Ops no longer resumes the session" },
    404: problem("The session waits for no reset: resumed, cancelled or given up already"),
    409: problem("The session is being resumed (queue_sending)"),
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/sessions/{id}/queue/send",
  summary: "Send a session's queued messages now, then the one given, as one reply: a turn in progress is interrupted (its background job stopped first)",
  request: { params: sessionParamsSchema, body: { required: false, content: { "application/json": { schema: queuedReplyBodySchema } } } },
  responses: {
    204: { description: "The messages went as the session's reply" },
    400: problem("The message given is blank, longer than 2000 characters or starts with « - », has more than 5 files, or one Selo Ops does not hold (attachment_unknown)"),
    404: problem("No message is queued for the session nor given, or no such session"),
    409: problem("The files of the messages are more than 5 (queue_full), the queued messages are being sent already (queue_sending), the session takes no reply nor works in the background (not_queueable), or the reply refused (cli_launch_off, run_changed, not_resumable, no_job_id, reply_in_progress, held_elsewhere)"),
    502: problem("Claude Code failed to stop or to resume the session (stop_failed, reply_failed, claude_not_found) or started a copy (reply_copy); the queued messages stay queued, the one given is not queued"),
    504: problem("The session's process did not end after its stop (stop_not_landed), or Claude Code timed out (stop_timeout, reply_timeout); the queued messages stay queued, the one given is not queued"),
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/sessions/{id}/turn/stop",
  summary: "Cut the turn in progress of a session at work in the background (its job stopped); the session waits for the person's next message, never « Arrêtée »",
  request: { params: sessionParamsSchema },
  responses: {
    204: { description: "The turn is cut" },
    404: problem("No such session"),
    409: problem("The session has no turn in progress in the background, or is a launch or a session outside selo (no_turn), a reply to it is under way (reply_in_progress), a stop of it is (already_stopped), or its job id is unknown (no_job_id)"),
    502: problem("Claude Code was not found, or failed to stop the session: its own words as the detail"),
    504: problem("Claude Code did not stop the session within 30 s (stop_timeout), or its process did not end within 20 s of the stop, the turn cut all the same (stop_not_landed)"),
  },
});

// `dev-agent` BR-02: the project's dev agent, the recorded one or the one just started.
export const devAgentSchema = z.object({ sessionId: z.string() }).meta({ id: "DevAgent" });
export type DevAgent = z.infer<typeof devAgentSchema>;

registry.registerPath({
  method: "post",
  path: "/v1/projects/{id}/dev-agent",
  summary: "The project's dev agent: the recorded one, else one started in the project's checkout, an orchestrator named « dev » in auto mode",
  request: { params: sessionParamsSchema },
  responses: {
    200: { description: "The recorded or new dev agent's session id", content: { "application/json": { schema: devAgentSchema } } },
    404: problem("No such project"),
    409: problem("« Lancer les sessions en CLI » is off (cli_launch_off)"),
    502: problem("Claude Code was not found (claude_not_found), failed to start the session (launch_failed), its own words as the detail, or started it without naming its session (dev_agent_unnamed)"),
    504: problem("Claude Code did not start the session within 30 s (launch_timeout)"),
  },
});

// sessions-live FR-103, `bug-monitor` BR-02: the bug monitor, the recorded one or the one just started.
export const bugMonitorSessionSchema = z.object({ sessionId: z.string() }).meta({ id: "BugMonitorSession" });

registry.registerPath({
  method: "post",
  path: "/v1/projects/{id}/bug-monitor",
  summary: "Selo Ops' bug monitor, from its row: the recorded one, else one started in Selo Ops' checkout while « Moniteur de bugs : écoute des sessions » is on",
  request: { params: sessionParamsSchema },
  responses: {
    200: { description: "The recorded or new monitor's session id", content: { "application/json": { schema: bugMonitorSessionSchema } } },
    404: problem("No such project, or a project other than Selo Ops' own"),
    409: problem("The monitor's row switch is off (agent_disabled), « Lancer les sessions en CLI » is off (cli_launch_off), or none is recorded while « Moniteur de bugs : écoute des sessions » is off (bug_monitor_not_listening)"),
    502: problem("Claude Code was not found (claude_not_found), failed to start the session (launch_failed), its own words as the detail, or started it without naming it (bug_monitor_unnamed)"),
    504: problem("Claude Code did not start the session within 30 s (launch_timeout)"),
  },
});

// `dev-agent` BR-10: a request bounded so that, the title before it, it reaches the dev agent whole (an event's work is
// cut past 10 000 characters).
export const devAgentWorkBodySchema = z
  .strictObject({
    title: z.string().trim().max(NAME_MAX).optional(),
    request: z.string().trim().min(1).max(9_900),
    // `workbench` FR-16, `bug-monitor` BR-17, `todo` BR-04: the idea, the bug or the to-do item it was made from.
    origin: z
      .discriminatedUnion("kind", [
        z.strictObject({ kind: z.literal("idea"), key: z.string().regex(/^[A-Za-z0-9-]{1,100}$/) }),
        z.strictObject({ kind: z.literal("bug"), key: z.string().regex(BUG_ID_PATTERN) }),
        z.strictObject({ kind: z.literal("todo"), key: z.string().regex(TODO_ID) }),
      ])
      .optional(),
    // `ticket` BR-06: the ticket the work is, so that its session moves the ticket on the board.
    ticketId: z.number().int().positive().optional(),
    // `ticket` BR-14: a ticket's files, their references already ending the request.
    attachments: attachmentIdsSchema.optional(),
    launch: devLaunchSchema.optional(),
    // `dev-agent` BR-14: handed on from another project (its `/v1/projects` id), which holds the ticket when one is named.
    originProjectId: z.string().min(1).max(200).optional(),
    // `sessions-live` FR-183: an « Action suivante » handed from its session's run, recorded as launched (FR-89).
    source: z.strictObject({ sessionId: z.string().min(1).max(200), runId: z.string().min(1).max(200) }).optional(),
    // `dev-agent` BR-10: the checkout or worktree the work continues in, the folder of the session it was handed from.
    folder: z.string().trim().min(1).max(1_000).optional(),
  })
  .meta({ id: "DevAgentWork" });
export type DevAgentWork = z.infer<typeof devAgentWorkBodySchema>;
// `dev-agent` BR-10: the dev agent a work was handed to.
export const handedWorkSchema = z.object({ devAgentId: z.string() }).meta({ id: "HandedWork" });

registry.registerPath({
  method: "post",
  path: "/v1/projects/{id}/dev-agent/work",
  summary: "Hand a work to the project's dev agent (an idea, a bug's fix, any request) as an event: it starts it as its child",
  request: { params: sessionParamsSchema, body: { content: { "application/json": { schema: devAgentWorkBodySchema } } } },
  responses: {
    202: { description: "The work handed to the dev agent", content: { "application/json": { schema: handedWorkSchema } } },
    400: problem("An empty or too long request, a too long title, or an invalid origin"),
    404: problem("No such project, no such origin project, or no such bug"),
    409: problem("The project has no dev agent (no_dev_agent, never for a work handed on from another project: its dev agent is started), its dev agent is switched off for a work handed on (agent_disabled), a fix of that bug already waits for the dev agent (already_queued), the bug is not open (bug_not_open), the main checkout on a branch under test (checkout_under_test, the branch in the detail), or the dev agent's start was refused (cli_launch_off among others)"),
    422: problem("A bug's fix handed in another project than the bug's own (bug_fix_elsewhere), or a work handed on to its own project (handoff_same_project)"),
    502: problem("Claude Code failed to start the dev agent of a work handed on"),
  },
});

// `session` BR-71: a work an orchestrator chains after one of its children, held by Selo Ops and sent with that child's end.
export const chainedWorkBodySchema = z.object({ afterSessionId: z.string().min(1).max(200), work: z.string().trim().min(1).max(10_000) });
export type ChainedWorkBody = z.infer<typeof chainedWorkBodySchema>;

registry.registerPath({
  method: "post",
  path: "/v1/sessions/{id}/chained",
  summary: "Chain a work after one of the orchestrator's children: Selo Ops holds it and sends it with that child's « Job done » or failure, so that the orchestrator launches it then",
  request: { params: sessionParamsSchema, body: { content: { "application/json": { schema: chainedWorkBodySchema } } } },
  responses: {
    202: { description: "The work is chained" },
    400: problem("A blank or too long work, or no child named"),
    409: problem("The session is no orchestrator (not_an_orchestrator), the named session is not its open child (not_a_child), or it already holds 20 chained works (chain_full)"),
  },
});

registry.registerPath({
  method: "put",
  path: "/v1/projects/{id}/agents/{kind}",
  summary: "Switch a project's agent off (its session stopped, nothing sent nor started) or on (its stopped session resumed, else a new one started), and/or save its model for its next start",
  request: { params: agentParamsSchema, body: { content: { "application/json": { schema: agentSwitchBodySchema } } } },
  responses: {
    204: { description: "Switched" },
    400: problem("The kind is neither bugMonitor nor devAgent, or neither isEnabled nor model is given"),
    404: problem("No such project, or the bug monitor of a project other than Selo Ops' own"),
    409: problem("The stop or the resume was refused, « Lancer les sessions en CLI » being off (cli_launch_off) among others, or the bug monitor switched on while « Moniteur de bugs : écoute des sessions » is off, its switch saved (bug_monitor_not_listening)"),
    502: problem("Claude Code failed to stop, resume or start the session"),
    504: problem("Claude Code did not answer within 30 s"),
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/projects/{id}/agents/{kind}/reset",
  summary: "Reset a project's agent: its session archived (stopped first) and a new one started, never resumed",
  request: { params: agentParamsSchema },
  responses: {
    204: { description: "Reset" },
    400: problem("The kind is neither bugMonitor nor devAgent"),
    404: problem("No such project, or the bug monitor of a project other than Selo Ops' own"),
    409: problem("The agent is switched off (agent_disabled), « Lancer les sessions en CLI » is off (cli_launch_off), or a reply to the dev agent never ends (reply_in_progress)"),
    502: problem("Claude Code failed to stop or start the session"),
    504: problem("Claude Code did not answer within 30 s"),
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/sessions/{id}/attention/read",
  summary: "Mark read (« J'ai lu ») what the session asks of the person (its question, permission, commit or proposals): it no longer counts as waiting on the person for it; nothing is sent to the session nor written to the export, so that it still takes its answer",
  request: { params: sessionParamsSchema, body: { content: { "application/json": { schema: attentionReadBodySchema } } } },
  responses: {
    204: { description: "Kept by its waits (those sent only), its run or its proposals" },
    400: problem("The body is not valid"),
    404: problem("No such session"),
    409: problem("The current run is not the one sent (run_changed), the session asks nothing of the person (no_attention), or none of its waits is one sent (attention_changed)"),
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/sessions/{id}/waits/{stamp}/answer",
  summary: "Answer a question or a permission the session's hook waits on, or release it to Claude Code's dialog: the answer written to the export's answers folder for the hook to read",
  request: { params: waitParamsSchema, body: { content: { "application/json": { schema: waitAnswerBodySchema } } } },
  responses: {
    204: { description: "Written; the hook hands it to Claude Code" },
    400: problem("The stamp is no UUID, a text is blank or longer than 2000 characters, or the answer does not fit the wait: a question unknown or left unanswered, several answers or a label no option holds, the wrong kind, or a release sent with an answer or a behavior"),
    409: problem("The wait is answered, gone, not held by its hook, past its deadline, another session's, or answered meanwhile (wait_resolved)"),
  },
});

registry.registerPath({
  method: "delete",
  path: "/v1/sessions/{id}/archive",
  summary: "Unarchive a session",
  request: { params: sessionParamsSchema },
  responses: {
    204: { description: "Back in the list" },
    404: problem("The session is neither in the export, nor running outside selo, nor launched by Selo Ops in the last hour"),
  },
});

registry.registerPath({
  method: "put",
  path: "/v1/sessions/{id}/note",
  summary: "Save the session's note, kept across runs; an empty text removes it",
  request: { params: sessionParamsSchema, body: { content: { "application/json": { schema: noteBodySchema } } } },
  responses: {
    204: { description: "Saved, or removed" },
    400: problem("The text is missing or longer than 200 characters"),
    404: problem("The session is neither in the export, nor running outside selo, nor launched by Selo Ops in the last hour"),
  },
});

registry.registerPath({
  method: "put",
  path: "/v1/sessions/{id}/name",
  summary: "Save the session's name, kept across runs; an empty text clears it",
  request: { params: sessionParamsSchema, body: { content: { "application/json": { schema: nameBodySchema } } } },
  responses: {
    204: { description: "Saved, or cleared" },
    400: problem("The text is missing or longer than 80 characters"),
    404: problem("The session is neither in the export, nor running outside selo, nor launched by Selo Ops in the last hour"),
  },
});

registry.registerPath({
  method: "get",
  path: "/v1/sessions/{id}/files",
  summary: "Each of the session's files (those it wrote and those of its recorded commits), with its status and lines added and removed over its recorded commits and its uncommitted part, read from git; with `since`, a reviewed commit, its tree against the working tree (isAvailable false when it is not recorded or gone)",
  request: { params: sessionParamsSchema, query: fileSummaryQuerySchema },
  responses: {
    200: { description: "The files, or isAvailable false when the session's folder holds no git checkout", content: { "application/json": { schema: fileSummarySchema } } },
    404: problem("The session is not in the export"),
    502: problem("git did not answer: timed out, missing or killed"),
  },
});

registry.registerPath({
  method: "get",
  path: "/v1/sessions/{id}/trails",
  summary: "The history of each earlier main run of the session, oldest first, with its subagents",
  request: { params: sessionParamsSchema },
  responses: {
    200: { description: "The earlier runs, none when the session has one run", content: { "application/json": { schema: sessionTrailsSchema } } },
    404: problem("The session is not in the export"),
  },
});

registry.registerPath({
  method: "get",
  path: "/v1/sessions/{id}/diff",
  summary: "The diff of one of the session's files: each recorded commit's part, then the uncommitted part, read from git",
  request: { params: sessionParamsSchema, query: fileDiffQuerySchema },
  responses: {
    200: { description: "The file's diff, or isAvailable false when the session's folder holds no git checkout", content: { "application/json": { schema: fileDiffSchema } } },
    400: problem("The file is missing"),
    404: problem("The session is not in the export, or the file is none of its files"),
    502: problem("git did not answer: timed out, missing or killed"),
  },
});

// `server` BR-16: asked by the selo plugin's `instance.mjs` before it takes a place (its docs/runs.md): a contract.
export const instanceQueueQuerySchema = z.object({ session: z.string().min(1).optional() });
export const instanceQueueSchema = z.object({ canResume: z.boolean() }).meta({ id: "InstanceQueue" });

registry.registerPath({
  method: "get",
  path: "/v1/instance-queue",
  summary: "Whether this Selo Ops can resume the session when its turn on the app's one instance comes",
  request: { query: instanceQueueQuerySchema },
  responses: {
    200: { description: "False for a session it cannot resume, one it does not know, or with none named", content: { "application/json": { schema: instanceQueueSchema } } },
    400: problem("The session is empty"),
  },
});

// sessions-live FR-257: the programs « Lancé ailleurs » the person confirmed, as the instance_confirmation refusal named them.
export const instanceHandOverSchema = z.object({ programs: z.array(z.object({ port: z.number().int().positive(), pid: z.number().int().positive() })).max(30).optional() });
export const instanceHandedOverSchema = z.object({ action: z.enum(["given", "next"]) }).meta({ id: "InstanceHandedOver" });
export type InstanceHandOver = z.infer<typeof instanceHandOverSchema>;
export type InstanceHandedOver = z.infer<typeof instanceHandedOverSchema>;

registry.registerPath({
  method: "post",
  path: "/v1/sessions/{id}/instance",
  summary: "« Tu peux prendre la main », the person's click alone: stop the app that holds the project's one instance and give the waiting session its turn, `given`; behind a browser test, `next`: its place put first, nothing stopped",
  request: { params: sessionParamsSchema, body: { required: false, content: { "application/json": { schema: instanceHandOverSchema } } } },
  responses: {
    200: { description: "Given, or the next one", content: { "application/json": { schema: instanceHandedOverSchema } } },
    400: problem("Programs that are not valid"),
    403: problem("No Origin: not a page of Selo Ops, or a Host or an Origin that is not allowed"),
    404: problem("No such session"),
    409: problem("The session not waiting for the instance (not_waiting) or taking no message (session_not_resumable), « Lancer les sessions en CLI » off (cli_launch_off), the quota at or above « Seuil de quota » (quota_near), programs « Lancé ailleurs » to confirm, given in `programs` (instance_confirmation), changed since (pid_changed) or that Selo Ops cannot place in the lender's checkout (port_held, with `held`), a worktree's Selo Ops (instance_not_given_here), or the plugin's own refusal (instance_not_lent): nothing given"),
  },
});

registry.registerPath({
  method: "get",
  path: "/v1/sessions/{id}/conversation",
  summary: "The session's conversation read from its own transcript: the latest 200 messages, the 200 before an offset, or every message from an offset",
  request: { params: sessionParamsSchema, query: conversationQuerySchema },
  responses: {
    200: { description: "The messages, oldest first, or isAvailable false when the transcript is missing or unreadable", content: { "application/json": { schema: conversationSchema } } },
    400: problem("before or from is not a non-negative integer, both are given, or the offset is past the transcript's end or not at a line start"),
    404: problem("The session is neither in the export nor running outside selo"),
  },
});

// sessions-live FR-118, FR-119: a project's logo the person customised, by the sessions list's project id.
// Strict: the colours go into a style attribute.
const hexSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, "A #rrggbb colour");
export const projectLogoSchema = z
  .strictObject({
    initials: z.string().regex(/^[\p{L}\p{N}]{1,2}$/u, "One or two letters or digits"),
    background: hexSchema,
    // Null: « Auto », white or black, whichever contrasts more with the background.
    foreground: hexSchema.nullable(),
  })
  .meta({ id: "ProjectLogo" });
export const projectLogosSchema = z.object({ logos: z.record(z.string(), projectLogoSchema) }).meta({ id: "ProjectLogos" });
// Null removes the project's logo (« Réinitialiser »); a union, since `.nullable()` on a component makes OpenAPI an allOf.
export const projectLogoChangeSchema = z.strictObject({ projectId: z.string().min(1).max(1000), logo: z.union([projectLogoSchema, z.null()]) }).meta({ id: "ProjectLogoChange" });
export type ProjectLogos = z.infer<typeof projectLogosSchema>["logos"];

const logosResponse = { description: "Every logo saved, by project id", content: { "application/json": { schema: projectLogosSchema } } };
registry.registerPath({ method: "get", path: "/v1/project-logos", summary: "The projects' logos the person customised, by the sessions list's project id", responses: { 200: logosResponse } });
registry.registerPath({
  method: "put",
  path: "/v1/project-logos",
  summary: "Save a project's logo, or remove it (null) so that the page draws its default one",
  request: { body: { content: { "application/json": { schema: projectLogoChangeSchema } } } },
  responses: { 200: logosResponse, 400: problem("Initials, a colour or a key not allowed") },
});

// `session` BR-117: open with a process of its own, not for its work alone: what every rule on a session at work reads, `isClosed`
// alone being for the lists and the counts.
export const isLive = (s: Pick<Session, "isArchived" | "isClosed" | "pendingWork">): boolean => !s.isArchived && !s.isClosed && s.pendingWork !== "ended";

// `session` BR-93: a review waits while its kind is not `none` and it is not validated.
export const isReviewPending = (s: Pick<Session, "review">): boolean => s.review !== null && s.review.kind !== "none" && !s.review.isValidated;

// sessions-live FR-216: a comment of the person on one changed line of the work's diff, Selo Ops' own, cleared once sent.
// `side`: `new`, a line numbered in the new file; `old`, a removed line, numbered in the old one.
const commentSideSchema = z.enum(["old", "new"]);
export const reviewCommentSchema = z
  .object({ id: z.uuid(), file: z.string(), side: commentSideSchema, line: z.number().int().positive(), text: z.string(), createdAt: z.iso.datetime() })
  .meta({ id: "ReviewComment" });
export type ReviewComment = z.infer<typeof reviewCommentSchema>;
export const reviewCommentsSchema = z.object({ comments: z.array(reviewCommentSchema) }).meta({ id: "ReviewComments" });
const commentTextSchema = z.string().trim().min(1).max(1000);
export const reviewCommentBodySchema = z.object({ file: z.string().trim().min(1).max(1000), side: commentSideSchema.default("new"), line: z.number().int().positive(), text: commentTextSchema });
export const reviewCommentPatchSchema = z.object({ text: commentTextSchema });
export const reviewCommentParamsSchema = z.object({ id: z.string().min(1), commentId: z.uuid() });
export const runIdSchema = z.object({ runId: z.string().min(1).max(200) });
// `session` BR-94: the run the review was shown on, so that a click never lands on a later run; `sha`, the entry's commit
// shown, refused `409 entry_changed` once the entry was registered again.
export const reviewValidateBodySchema = runIdSchema.extend({ sha: z.string().regex(/^[0-9a-f]{4,40}$/i).optional() });
// `session` BR-94: the points checked, the free text; the line comments are the stored ones. A plan's takes the text alone.
// sessions-live FR-216: a point checked, with its « Plutôt… » text (empty when none was typed).
const correctionPointSchema = z.object({ text: z.string().trim().min(1).max(500), instead: z.string().trim().max(1000).default("") });
export type CorrectionPoint = z.infer<typeof correctionPointSchema>;
export const reviewCorrectionsBodySchema = runIdSchema.extend({
  points: z.array(correctionPointSchema).max(20).default([]),
  text: z.string().trim().max(4000).default(""),
});
// `session` BR-94: `started`, the landing of its entry launched; `queued`, launched once the branch under test leaves the
// checkout (`project` BR-60); `refused`, the launch refused (`refusal` its code, the review
// still validated); `none`, no entry « Prêt » or a plan (its build sent as a reply).
export const reviewValidatedSchema = z
  .object({ landing: z.enum(["started", "queued", "refused", "none"]), refusal: z.string().nullable() })
  .meta({ id: "ReviewValidated" });

const reviewNotPending = "The session's current run is not that run (run_changed), or no review waits on it (review_not_pending)";
registry.registerPath({
  method: "post",
  path: "/v1/sessions/{id}/review/validate",
  summary: "« Valider et merger »: record the review validated, then launch the landing of its worktree's « Prêt » entry; a plan's sends its build as a reply (`session` BR-94)",
  request: { params: sessionParamsSchema, body: { content: { "application/json": { schema: reviewValidateBodySchema } } } },
  responses: {
    200: { description: "Validated", content: { "application/json": { schema: reviewValidatedSchema } } },
    404: problem("No such session"),
    409: problem(`${reviewNotPending}, or the entry was registered again since the commit sent (entry_changed), or its work is in a launched guided review (landing_guided_review); a held entry takes a validation whatever its session's run`),
  },
});
registry.registerPath({
  method: "post",
  path: "/v1/sessions/{id}/review/corrections",
  summary: "« Demander des corrections »: send the points checked (each with its « Plutôt… »), the line comments and the text as `/selo-flow:pilot fix …` (a plan: `/selo-flow:blueprint revise …`), then clear the comments (`session` BR-94)",
  request: { params: sessionParamsSchema, body: { content: { "application/json": { schema: reviewCorrectionsBodySchema } } } },
  responses: { 204: { description: "Sent" }, 404: problem("No such session"), 409: problem(reviewNotPending), 422: problem("Nothing to send (corrections_empty)") },
});
const commentsResponse = { description: "The session's line comments, oldest first", content: { "application/json": { schema: reviewCommentsSchema } } };
registry.registerPath({ method: "get", path: "/v1/sessions/{id}/review/comments", summary: "The person's line comments on the session's review (sessions-live FR-216)", request: { params: sessionParamsSchema }, responses: { 200: commentsResponse } });
registry.registerPath({
  method: "post",
  path: "/v1/sessions/{id}/review/comments",
  summary: "Comment one changed line",
  request: { params: sessionParamsSchema, body: { content: { "application/json": { schema: reviewCommentBodySchema } } } },
  responses: { 201: { description: "The comment", content: { "application/json": { schema: reviewCommentSchema } } }, 400: problem("A file, a line or a text not allowed"), 404: problem("No such session") },
});
registry.registerPath({
  method: "patch",
  path: "/v1/sessions/{id}/review/comments/{commentId}",
  summary: "« Modifier »: a comment's new text",
  request: { params: reviewCommentParamsSchema, body: { content: { "application/json": { schema: reviewCommentPatchSchema } } } },
  responses: { 200: { description: "The comment", content: { "application/json": { schema: reviewCommentSchema } } }, 404: problem("No such comment") },
});
registry.registerPath({
  method: "delete",
  path: "/v1/sessions/{id}/review/comments/{commentId}",
  summary: "« Retirer »: a comment removed",
  request: { params: reviewCommentParamsSchema },
  responses: { 204: { description: "Removed" }, 404: problem("No such comment") },
});

// `session` BR-97 to BR-100: the person's word on a guided review.
// 512 KB at most for a file's content, shown or edited.
export const GUIDED_FILE_MAX = 512 * 1024;
// The guided review routes' own body bound: the content's JSON escapes (quotes, backslashes, line ends) may double it.
export const GUIDED_BODY_MAX = 2 * GUIDED_FILE_MAX + 64 * 1024;
const guidedPathSchema = z.string().trim().min(1).max(1000);
// The file as shown (its hash as served), and the person's edited content when they changed it.
const guidedFileBodySchema = z.object({
  path: guidedPathSchema,
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  // UTF-16 units, never more than the UTF-8 bytes: the bytes are checked by the service (guided_file_too_large). No NUL: it
  // would no longer be a text, which PostgreSQL refuses too.
  content: z.string().max(GUIDED_FILE_MAX).refine((text) => !text.includes("\0"), "Not a text").optional(),
});
export const guidedFileQuerySchema = z.object({ path: guidedPathSchema });
export const guidedValidateBodySchema = runIdSchema.extend({ file: guidedFileBodySchema });
export const guidedCommentBodySchema = runIdSchema.extend({ text: z.string().trim().min(1).max(4000), file: guidedFileBodySchema });
export const guidedReplyBodySchema = runIdSchema;
export type GuidedFileBody = z.infer<typeof guidedFileBodySchema>;

// sessions-live FR-225, FR-226.
export const guidedReviewFileSchema = z
  .object({
    path: z.string(),
    kind: z.enum(["new", "changed", "deleted"]),
    // The file on disk; null when it has none to show, `unreadable` saying why: read-only, validated without it.
    content: z.string().nullable(),
    unreadable: z.enum(["deleted", "binary", "too-large"]).nullable(),
    // sha256 of the file's bytes, hex (a fixed one for a deleted file): a validation or a comment sends it back.
    hash: z.string(),
    // The file as before the work, under its former path when renamed; null for a new file, or one with no text to show.
    base: z.string().nullable(),
    // « Depuis ta lecture »: the content the person validated or commented, when the file changed since; else null.
    seen: z.string().nullable(),
  })
  .meta({ id: "GuidedReviewFile" });
export type GuidedReviewFile = z.infer<typeof guidedReviewFileSchema>;

registry.registerPath({
  method: "put",
  path: "/v1/sessions/{id}/launched-review",
  summary: "« Lancer une relecture guidée » and « Réessayer »: the review's list prepared in the background, one already under way joined (`session` BR-109, BR-110)",
  request: { params: sessionParamsSchema, body: { content: { "application/json": { schema: runIdSchema } } } },
  responses: {
    202: { description: "Under way: the session's `launchedReview` says where it stands" },
    404: problem("No such session"),
    409: problem("The session's current run is not that run (run_changed), it takes no guided review (guided_not_offered), or its corrections could not be sent (guided_launch_blocked, the block in the detail)"),
  },
});
registry.registerPath({
  method: "delete",
  path: "/v1/sessions/{id}/launched-review",
  summary: "« Annuler », « Fermer »: the launched review dropped, its request stopped, the session archived again when it was (`session` BR-110)",
  request: { params: sessionParamsSchema },
  responses: { 204: { description: "Dropped" }, 404: problem("No launched review on that session"), 409: problem("The person's edits are already in the work's files: « Finir sans moi » ends it (guided_edited), its corrections are sent (guided_sent), or on their way (guided_sending)") },
});

const guidedNotWaiting = "The session's current run is not that run (run_changed), or it waits on no guided review (guided_not_waiting)";
const guidedFileRefusals = "the file is not one of the review (guided_file_unknown), changed on disk since it was shown (guided_file_changed), missing (guided_file_missing) or outside the session's folder (guided_file_outside)";
// `session` BR-111: a launched review's word goes to its session as the first prompt of the corrections, or for a merged work
// to a new session in a new worktree.
const guidedSend = "the reply's own refusals (session BR-28), or for a launched review of a merged work the base checkout not listed (guided_no_checkout) or « Lancer les sessions en CLI » off (cli_launch_off)";
const guidedSendFailures = {
  502: problem("The reply or the new session failed (claude_not_found, reply_failed, reply_copy, launch_failed), or git could not make its worktree (git_failed): the review stays open"),
  504: problem("Claude Code did not return in time (stop_not_landed: nothing sent; reply_timeout, launch_timeout: for a launched review, whether its corrections went is read from the sessions, the review not waiting meanwhile, 3 minutes at most)"),
};
const guidedBody = <T extends z.ZodType>(schema: T) => ({ body: { content: { "application/json": { schema } } } });
registry.registerPath({
  method: "get",
  path: "/v1/sessions/{id}/guided-review/file",
  summary: "A file of the session's guided review, as before the work and as the person last read it (sessions-live FR-225, FR-226)",
  request: { params: sessionParamsSchema, query: guidedFileQuerySchema },
  responses: {
    200: { description: "The file", content: { "application/json": { schema: guidedReviewFileSchema } } },
    404: problem("No such session"),
    409: problem(`The session has no guided review under way (guided_not_open), or ${guidedFileRefusals}`),
    502: problem("git could not read the file as before the work"),
  },
});
registry.registerPath({
  method: "post",
  path: "/v1/sessions/{id}/guided-review/validate",
  summary: "« Valider et passer au suivant »: the person's edits written to the file, the validation kept, nothing sent (`session` BR-97, BR-98)",
  request: { params: sessionParamsSchema, ...guidedBody(guidedValidateBodySchema) },
  responses: {
    204: { description: "Validated" },
    404: problem("No such session"),
    409: problem(`${guidedNotWaiting}, or ${guidedFileRefusals}, or it takes no edit (guided_file_read_only)`),
    422: problem("The content is over 512 KB (guided_file_too_large)"),
  },
});
registry.registerPath({
  method: "put",
  path: "/v1/sessions/{id}/guided-review/comment",
  summary: "« Garder le retour »: the file's comment kept, replacing the one there, pending edits kept with it as a diff, nothing written nor sent (`session` BR-97, BR-98)",
  request: { params: sessionParamsSchema, ...guidedBody(guidedCommentBodySchema) },
  responses: {
    204: { description: "Kept" },
    404: problem("No such session"),
    409: problem(`${guidedNotWaiting}, or ${guidedFileRefusals}, or it takes no edit (guided_file_read_only)`),
    422: problem("The content is over 512 KB (guided_file_too_large), or the comment with its edits too long for a reply (guided_comments_too_large)"),
  },
});
registry.registerPath({
  method: "delete",
  path: "/v1/sessions/{id}/guided-review/comment",
  summary: "The file's comment dropped before it is sent",
  request: { params: sessionParamsSchema, query: guidedFileQuerySchema },
  responses: { 204: { description: "Dropped" }, 404: problem("No such session, or no comment waits on that file"), 409: problem("The session waits on no guided review (guided_not_waiting)") },
});
registry.registerPath({
  method: "post",
  path: "/v1/sessions/{id}/guided-review/comments/send",
  summary: "« Envoyer {n} retours »: every comment kept, sent as one reply (`session` BR-99)",
  request: { params: sessionParamsSchema, ...guidedBody(guidedReplyBodySchema) },
  responses: {
    204: { description: "Sent" },
    404: problem("No such session"),
    409: problem(`${guidedNotWaiting}, no comment waits (guided_no_comment), or a file commented with edits changed on disk since (guided_file_changed); ${guidedSend}`),
    422: problem("The comments are too long for a reply (guided_comments_too_large)"),
    ...guidedSendFailures,
  },
});
registry.registerPath({
  method: "post",
  path: "/v1/sessions/{id}/guided-review/finish",
  summary: "« Terminer la relecture »: the session goes on to its commit, the edited files named; a launched review with no edit ends, nothing sent (`session` BR-98, BR-100, BR-112)",
  request: { params: sessionParamsSchema, ...guidedBody(guidedReplyBodySchema) },
  responses: { 204: { description: "Sent" }, 404: problem("No such session"), 409: problem(`${guidedNotWaiting}, or files are left to read or comments to send (guided_unfinished); ${guidedSend}`), ...guidedSendFailures },
});
registry.registerPath({
  method: "post",
  path: "/v1/sessions/{id}/guided-review/finish-alone",
  summary: "« Finir sans moi »: the files left are not read, the comments not sent dropped; a launched review with no edit ends, nothing sent (`session` BR-100, BR-112)",
  request: { params: sessionParamsSchema, ...guidedBody(guidedReplyBodySchema) },
  responses: { 204: { description: "Sent" }, 404: problem("No such session"), 409: problem(`${guidedNotWaiting}; ${guidedSend}`), ...guidedSendFailures },
});
