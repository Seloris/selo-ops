import type { Bug } from "../src/features/bugs/bugs.schema.js";
import type { QaRun } from "../src/features/qa/qa.table.js";
import type { PointInput } from "../src/features/question-sheets/question-sheets.points.js";
import type { SheetPoint } from "../src/features/question-sheets/question-sheets.table.js";
import type { Question } from "../src/features/questions/questions.table.js";
import type { ClaudeStatusFile } from "../src/features/sessions/sessions.links.js";
import type { ExportBlueprint, ExportMockup, ExportRun, ExportRunUsage, ExportSheet, ExportUsage, PendingFile, ProjectFileInput, SessionFile } from "../src/features/sessions/sessions.export.js";
import type { RunningStatusFile } from "../src/features/sessions/sessions.outside.js";

// One `build{Entity}(overrides)` per entity: the only way a test builds a row.

const EPOCH = "2026-01-01T00:00:00.000Z";
let counter = 0;

const keyOf = (root: string) => root.replace(/[^A-Za-z0-9]/g, "-");

export function buildRun(overrides: Partial<ExportRun> = {}): ExportRun {
  counter += 1;
  return {
    id: `run-${counter}`,
    agentId: null,
    flow: "free",
    skill: null,
    mode: null,
    trail: [],
    next: [],
    request: "Fix the build",
    task: null,
    blueprint: null,
    step: "free",
    substep: null,
    error: null,
    phase: "working",
    pendingCommit: null,
    question: null,
    recap: null,
    commits: [],
    resumePrompt: null,
    since: EPOCH,
    updatedAt: EPOCH,
    ...overrides,
  };
}

// `current` is the session's main run; `runs` defaults to it alone (the export keeps it first).
export function buildSessionFile(overrides: Partial<SessionFile> = {}): SessionFile {
  counter += 1;
  const root = overrides.root ?? "C:/code/ledger-api";
  const current = overrides.current === undefined ? buildRun() : overrides.current;
  return {
    schemaVersion: 1,
    writtenAt: EPOCH,
    sessionId: `00000000-0000-4000-8000-${String(counter).padStart(12, "0")}`,
    root,
    rootKey: keyOf(root),
    repo: `${root}/.git`,
    status: "live",
    model: "claude-opus-5-5",
    permissionMode: "auto",
    effort: "high",
    touchedFiles: [],
    // An ended session seeded with no close is a closed one (`session` BR-03); its close refused is given explicitly.
    close: overrides.status === "ended" ? { ok: true, blockers: [] } : { ok: false, blockers: ["not-done"] },
    runs: current ? [current] : [],
    ...overrides,
    current,
  };
}

// `session` BR-30: a single-select question its hook waits on, from EPOCH to 570 s later; a UUID stamp, as the hook's.
export function buildPendingFile(overrides: Partial<PendingFile> = {}): PendingFile {
  counter += 1;
  return {
    schemaVersion: 1,
    stamp: `5e1c0d2a-7b3f-4c91-8a6e-${String(counter).padStart(12, "0")}`,
    kind: "question",
    sessionId: "00000000-0000-4000-8000-000000000000",
    agentId: null,
    cwd: null,
    at: EPOCH,
    waiting: true,
    waitUntil: "2026-01-01T00:09:30.000Z",
    questions: [
      {
        question: "Which colour?",
        header: "Colour",
        options: [
          { label: "Blue", description: "The brand's" },
          { label: "Red", description: null },
        ],
        multiSelect: false,
      },
    ],
    ...overrides,
  };
}

export function buildTokens(overrides: Partial<ExportRunUsage["tokens"]> = {}): ExportRunUsage["tokens"] {
  return { input: 1200, cacheRead: 340000, cacheWrite: 21000, output: 8800, ...overrides };
}

// A session's totals, as the export sums them over every run.
export function buildUsage(overrides: Partial<ExportUsage> = {}): ExportUsage {
  const tokens = overrides.tokens ?? buildTokens();
  return { calls: 42, tokens, byModel: [{ model: "claude-opus-5-5", calls: 42, tokens }], ...overrides };
}

// A run's usage, settled and read whole, with one prompt.
export function buildRunUsage(overrides: Partial<ExportRunUsage> = {}): ExportRunUsage {
  const tokens = overrides.tokens ?? buildTokens();
  return {
    calls: 12,
    tokens,
    byModel: [{ model: "claude-opus-5-5", calls: 12, tokens }],
    tools: [{ name: "Read", count: 9 }, { name: "advisor", count: 1 }],
    skills: [{ name: "selo-flow:build", count: 1, how: "command" }],
    prompts: [{ at: EPOCH, calls: 12, tokens }],
    settled: true,
    partial: false,
    ...overrides,
  };
}

export function buildProjectFile(overrides: Partial<ProjectFileInput> = {}): ProjectFileInput {
  const root = overrides.root ?? "C:/code/ledger-api";
  return {
    schemaVersion: 1,
    root,
    repo: `${root}/.git`,
    branch: "main",
    changedCount: 0,
    manifest: { name: "ledger-api" },
    ...overrides,
  };
}

// A status file Claude Code writes for a running process, as the desktop app starts it; a background one has
// `kind: "bg"`, its job id and its Remote Control session (`session` BR-25).
export function buildStatusFile(overrides: Partial<ClaudeStatusFile> = {}): ClaudeStatusFile {
  counter += 1;
  return {
    sessionId: `00000000-0000-4000-8000-${String(counter).padStart(12, "0")}`,
    kind: "interactive",
    entrypoint: "claude-desktop",
    hostSessionId: null,
    jobId: null,
    bridgeSessionId: null,
    ...overrides,
  };
}

// A status file of a running process outside selo: this test process's own pid, so it counts as alive.
export function buildRunningStatusFile(overrides: Partial<RunningStatusFile> = {}): RunningStatusFile {
  counter += 1;
  return {
    pid: process.pid,
    sessionId: `00000000-0000-4000-9000-${String(counter).padStart(12, "0")}`,
    cwd: "C:/code/outside",
    startedAt: Date.parse(EPOCH),
    entrypoint: "cli",
    hostSessionId: null,
    name: null,
    status: "busy",
    statusUpdatedAt: Date.parse(EPOCH),
    ...overrides,
  };
}

// The folder Claude Code names a session's transcripts after: every character but a letter or a digit becomes `-`.
export const transcriptFolderOf = (cwd: string) => cwd.replace(/[^A-Za-z0-9]/g, "-");

export const rootKeyOf = keyOf;

// A spec sheet as the export lists it in a project file.
export function buildExportSheet(overrides: Partial<ExportSheet> = {}): ExportSheet {
  const slug = overrides.slug ?? "home";
  return {
    kind: "page",
    slug,
    component: null,
    file: `.planning/pages/${slug}.md`,
    title: "Home",
    route: "/",
    ids: { fr: 3, br: 0, next: { fr: "FR-04", br: "BR-01" } },
    lastCommit: { sha: "a1b2c3d", subject: "feat(home): list", at: EPOCH },
    openBlueprints: [],
    ...overrides,
  };
}

// A blueprint as the export lists it in a project file: two stages, the first one committed.
export function buildExportBlueprint(overrides: Partial<ExportBlueprint> = {}): ExportBlueprint {
  const name = overrides.name ?? "2026-01-01-due-date";
  const file = `.planning/blueprints/${name}.md`;
  return {
    name,
    file,
    title: "Due date",
    sheets: ["home"],
    components: ["api", "web"],
    state: "building",
    delta: [{ sheet: "home", op: "+", id: "FR-04", text: "A due date." }],
    decisions: ["Format → day only (no time)"],
    stages: [
      { number: 1, component: "api", commit: "feat(due-date): api — due date", sha: "1111111", done: true },
      { number: 2, component: "web", commit: "feat(due-date): web — due date", sha: null, done: false },
    ],
    progress: { reviewDone: false, specMerged: false },
    next: { prompt: `/selo-flow:build ${file}` },
    sessions: [],
    modifiedAt: EPOCH,
    ...overrides,
  };
}

// A mockup as the export lists it in a project file: validated, not committed yet.
export function buildExportMockup(overrides: Partial<ExportMockup> = {}): ExportMockup {
  return {
    file: ".planning/mockups/2026-01-03-due-date.html",
    title: "Due date",
    validated: true,
    committed: false,
    ...overrides,
  };
}

// A question answered with its tokens, as the questions table keeps it (`question` BR-04).
export function buildQuestion(overrides: Partial<Question> = {}): Question {
  counter += 1;
  return {
    id: `question-${counter}`,
    projectId: keyOf("C:/code/ledger-api"),
    targetKind: "project",
    path: null,
    preset: null,
    text: "Quelles pages restent sans spec ?",
    state: "answered",
    answer: "Aucune.",
    error: null,
    errorDetail: null,
    model: "claude-sonnet-5-5",
    durationMs: 30_000,
    inputTokens: 10,
    cacheReadTokens: 20_000,
    cacheWriteTokens: 3_000,
    outputTokens: 500,
    runSessionId: null,
    isResearch: false,
    followsSessionId: null,
    agentSessionId: `00000000-0000-4000-a000-${String(counter).padStart(12, "0")}`,
    sentFromRunId: null,
    startedAt: new Date(EPOCH),
    proposals: [],
    askedAt: new Date(EPOCH),
    answeredAt: new Date(EPOCH),
    developedAt: null,
    ...overrides,
  };
}

// `bug-monitor` BR-06: an entry of the bug list, as the monitor writes it.
export function buildBug(overrides: Partial<Bug> = {}): Bug {
  counter += 1;
  return {
    id: `20260101-000000-${String(counter)}`,
    status: "open",
    project: { name: "ledger-api", folder: "C:/code/ledger-api" },
    sessionId: "5e1b9d70-2c4a-4f83-8d6e-a9f0c3b7e214",
    title: "Le solde ignore les avoirs",
    description: "The balance leaves out credit notes.",
    evidence: "balance.test.ts fails on a credit note.",
    fixPrompt: "Count credit notes in the monthly balance.",
    createdAt: EPOCH,
    updatedAt: EPOCH,
    ...overrides,
  };
}

// `question-sheet` BR-02: a point as the session's shape gives it, the same texts as `buildSheetPoint`'s.
export function buildPointInput(overrides: Partial<PointInput> = {}): PointInput {
  return { number: "D1", title: "Horaires de retrait", context: "La boulangerie ouvre à 6 h 30.", proposal: "Retrait de 7 h à 19 h.", sourceSessionId: null, sourceSessionName: null, ...overrides };
}

// A point « à traiter » of a sheet already there.
export function buildSheetPoint(overrides: Partial<SheetPoint> = {}): SheetPoint {
  return {
    ...buildPointInput(),
    sessionId: "s1",
    position: 0,
    presence: "active",
    previous: null,
    isNew: false,
    text: "",
    isAgreed: false,
    isReopened: false,
    discussionId: null,
    sent: null,
    pending: [],
    ...overrides,
  };
}

// `qa` BR-01: a recette of an old « {project}/qa » session, recorded at its launch.
export function buildQaRun(overrides: Partial<QaRun> = {}): QaRun {
  counter += 1;
  return {
    sessionId: `00000000-0000-4000-9000-${String(counter).padStart(12, "0")}`,
    projectId: keyOf("C:/code/ledger-api"),
    mode: "targeted",
    request: "Le panier garde le code promo",
    launchedAt: new Date(EPOCH),
    agentSessionId: null,
    sentFromRunId: null,
    outcome: null,
    isMalformed: false,
    report: null,
    worktree: null,
    ...overrides,
  };
}
