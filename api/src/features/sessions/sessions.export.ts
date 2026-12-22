import { readdirSync, readFileSync, renameSync, statSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { z } from "zod";
import { createContextReader, createImagePromptReader, createRelayedPromptReader, createTranscriptStartReader, createWorkedTimeReader, type WorkedTime } from "./sessions.transcript.js";

// The files the selo plugin's hooks write (its scripts/ops.mjs, schema version 1). Only the fields this
// application reads are declared; a file that does not match is skipped, never fatal.

export const PHASES = ["awaiting-answer", "awaiting-commit", "stopped", "working", "turn-ended", "job-done"] as const;

// `at`: when the commit was made, as git gives it (an offset, not always UTC); absent in an older export.
// `companion`: a detached project's companion commit (`project` BR-21), whose sha the project's repository lacks.
const commitSchema = z.object({ sha: z.string(), subject: z.string(), at: z.string().nullish().catch(null), companion: z.boolean().nullish().catch(null) });

// `session` BR-18: what a run, or the whole session, consumed. Read leniently: a usage that does not match becomes null,
// never a reason to skip the file; a run before its first stop has no `usage` key at all.
const tokensSchema = z.object({ input: z.number(), cacheRead: z.number(), cacheWrite: z.number(), output: z.number() });
const usageFields = {
  calls: z.number(),
  tokens: tokensSchema,
  byModel: z.array(z.object({ model: z.string(), calls: z.number(), tokens: tokensSchema })),
};
const usageSchema = z.object(usageFields);
const runUsageSchema = z.object({
  ...usageFields,
  tools: z.array(z.object({ name: z.string(), count: z.number() })),
  // `how` kept as any string: a way of loading a later export adds stays readable.
  skills: z.array(z.object({ name: z.string(), count: z.number(), how: z.string() })),
  prompts: z.array(z.object({ at: z.string().nullable(), calls: z.number(), tokens: tokensSchema })),
  settled: z.boolean(),
  partial: z.boolean(),
});

// Each item parsed on its own: one that does not match is dropped, never its siblings nor the file.
const lenientArray = <T>(item: z.ZodType<T>) =>
  z
    .array(z.unknown())
    .nullish()
    .catch(null)
    .transform((items) => (items ?? []).flatMap((i) => {
      const parsed = item.safeParse(i);
      return parsed.success ? [parsed.data] : [];
    }));

// `session` BR-22: one entry at each change of the run's skill, step, substep or phase.
const trailEntrySchema = z.object({
  at: z.iso.datetime(),
  skill: z.string().nullable(),
  step: z.string().nullable(),
  substep: z.string().nullable(),
  phase: z.enum(PHASES),
});

const nextStepSchema = z.object({ text: z.string(), prompt: z.string() });

// `session` BR-93: the review a done footer asks, its `Review:` line; `none` reads « Terminé ».
export const REVIEW_KINDS = ["none", "functional", "code", "functional+code", "plan"] as const;
export const exportReviewSchema = z.object({ kind: z.enum(REVIEW_KINDS), reason: z.string().nullable() });

// `session` BR-96: the list a guided review's session writes (selo-flow's rules-guided-review.md), each field read leniently so
// that a later plugin's additions never cost the review.
const guidedFileSchema = z.object({
  path: z.string().min(1),
  from: z.string().nullish().catch(null),
  component: z.string().nullish().catch(null),
  test: z.boolean().catch(false),
  kind: z.enum(["new", "changed", "deleted"]).catch("changed"),
  line: z.string().catch(""),
  answer: z.string().nullish().catch(null),
});
const guidedCheckSchema = z.object({ ok: z.boolean(), line: z.string().catch("") }).nullish().catch(null);
const guidedListSchema = z.object({
  lane: z.string().nullish().catch(null),
  // A commit's hash only, never a name git would resolve nor an option.
  base: z.string().regex(/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i).nullish().catch(null),
  checks: z.object({ tests: guidedCheckSchema, browser: guidedCheckSchema }).nullish().catch(null),
  files: lenientArray(guidedFileSchema),
});
// The run's last guided review mark, its list as selo-feed copied it; absent on a run that marked none.
const exportGuidedReviewSchema = z.object({ step: z.enum(["open", "done"]), file: z.string(), list: guidedListSchema, at: z.iso.datetime() });

const runSchema = z.object({
  id: z.string(),
  agentId: z.string().nullish(),
  // A subagent's type (`general-purpose`, `selo-flow:runner`); its `request` turns into a selo skill's request once it runs
  // one. Absent from older exports, which held the type in `request` alone.
  agentType: z.string().nullish(),
  flow: z.string().nullish(),
  skill: z.string().nullish(),
  // `session` BR-22: the prompt's option, `iterate` (a fastlane's iterate mode) or `autonomous` (a pilot's), else null.
  mode: z.string().nullish(),
  // sessions-live FR-48: the `Next:` lines of the run's done footer, in order.
  next: lenientArray(nextStepSchema),
  trail: lenientArray(trailEntrySchema),
  trailCut: z.boolean().nullish().catch(null),
  request: z.string().nullish(),
  task: z.string().nullish(),
  blueprint: z.string().nullish(),
  step: z.string().nullish(),
  substep: z.string().nullish(),
  error: z.string().nullish(),
  phase: z.enum(PHASES),
  pendingCommit: z.object({ subject: z.string(), body: z.string().nullish() }).nullish(),
  question: z.string().nullish(),
  recap: z.object({ text: z.string().nullish(), commits: z.array(commitSchema).nullish() }).nullish(),
  // `session` BR-93: set on a job-done run whose footer has a known `Review:` line; absent from an older export (read null).
  review: exportReviewSchema.nullish().catch(null),
  guidedReview: exportGuidedReviewSchema.nullish().catch(null),
  commits: z.array(commitSchema).nullish(),
  resumePrompt: z.string().nullish(),
  usage: runUsageSchema.nullish().catch(null),
  // Where the run's prompt starts in the transcript, in bytes.
  transcriptFrom: z.number().nullish().catch(null),
  since: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const sessionFileSchema = z.object({
  schemaVersion: z.literal(1),
  writtenAt: z.iso.datetime(),
  // The version of the selo-feed plugin that wrote the file; absent from older exports.
  writtenBy: z.string().nullish().catch(null),
  // `session` BR-101: the selo plugins' versions the session loaded, `{ "{name}": "{version}" }`, recorded at its start;
  // absent from a session started before selo-feed recorded them.
  plugins: z.record(z.string(), z.string()).nullish().catch(null),
  sessionId: z.string(),
  root: z.string(),
  rootKey: z.string(),
  repo: z.string().nullish(),
  status: z.string(),
  transcriptPath: z.string().nullish(),
  model: z.string().nullish(),
  permissionMode: z.string().nullish(),
  effort: z.string().nullish(),
  touchedFiles: z.array(z.string()).nullish(),
  close: z.object({ ok: z.boolean(), blockers: z.array(z.string()) }).nullish(),
  // Claude Code's background tasks at the main run's last stop (subagents, shells, monitors); absent from older exports.
  backgroundTasks: z.array(z.object({ id: z.string(), type: z.string(), status: z.string(), description: z.string() })).nullish().catch(null),
  runs: z.array(runSchema),
  current: runSchema.nullish(),
  // Every run summed, subagents and runs the export dropped included.
  usage: usageSchema.nullish().catch(null),
});

// `session` BR-30: a question asked through Claude Code's dialog, or a permission prompt, that the selo-feed plugin's hook
// writes to `pending/{stamp}.json` (its scripts/remote.mjs, ops-export §9.2); schema version 1 only.
const pendingQuestionSchema = z.object({
  question: z.string(),
  header: z.string().nullish(),
  options: z.array(z.object({ label: z.string(), description: z.string().nullish() })),
  multiSelect: z.boolean().nullish(),
});

export const pendingFileSchema = z.object({
  schemaVersion: z.literal(1),
  // A UUID, as the answer route takes it: a wait no answer could reach is not listed.
  stamp: z.uuid(),
  kind: z.enum(["question", "permission"]),
  sessionId: z.string(),
  agentId: z.string().nullish(),
  cwd: z.string().nullish(),
  at: z.iso.datetime(),
  // True while the hook waits for Selo Ops' answer (phone mode on), until `waitUntil`.
  waiting: z.boolean(),
  waitUntil: z.iso.datetime().nullish(),
  questions: z.array(pendingQuestionSchema).nullish(),
  toolName: z.string().nullish(),
  summary: z.string().nullish(),
  description: z.string().nullish(),
});

export const BLUEPRINT_STATES = ["draft", "ready", "building", "review", "merging", "done", "legacy"] as const;

const sheetSchema = z.object({
  kind: z.enum(["page", "domain", "app"]),
  slug: z.string(),
  component: z.string().nullish(),
  file: z.string(),
  title: z.string(),
  route: z.string().nullish(),
  ids: z.object({ fr: z.number(), br: z.number(), next: z.object({ fr: z.string(), br: z.string() }) }),
  lastCommit: z.object({ sha: z.string(), subject: z.string(), at: z.string() }).nullish(),
  openBlueprints: z.array(z.string()).nullish(),
});

const blueprintSchema = z.object({
  name: z.string(),
  file: z.string(),
  title: z.string(),
  sheets: z.array(z.string()),
  components: z.array(z.string()),
  state: z.enum(BLUEPRINT_STATES),
  delta: z.array(z.object({ sheet: z.string(), op: z.string(), id: z.string(), text: z.string() })),
  decisions: z.array(z.string()).nullish(),
  stages: z.array(z.object({ number: z.number(), component: z.string(), commit: z.string(), sha: z.string().nullish(), done: z.boolean() })),
  progress: z.object({ reviewDone: z.boolean(), specMerged: z.boolean() }),
  next: z.object({ prompt: z.string() }).nullish().catch(null),
  sessions: z.array(z.string()).nullish().catch(null),
  modifiedAt: z.string().nullish().catch(null),
});

// A file of `.planning/mockups/` (sessions-live FR-50): whether it carries selo's validated meta, whether git tracks it unchanged.
const mockupSchema = z.object({
  file: z.string(),
  title: z.string(),
  validated: z.boolean(),
  committed: z.boolean(),
});

// The fields the projects page reads (`project` BR-01) are read leniently: a mismatch never drops the file sessions read.
export const projectFileSchema = z.object({
  schemaVersion: z.literal(1),
  root: z.string(),
  repo: z.string().nullish(),
  branch: z.string().nullish(),
  changedCount: z.number().nullish(),
  // `project` BR-40: the manifest's `selo:` version, absent from an older export.
  manifest: z.object({ name: z.string(), selo: z.string().nullish().catch(null) }).nullish(),
  // The selo-feed version that wrote the file.
  selo: z.string().nullish().catch(null),
  // `project` BR-21: its selo files under `.selo/`, the export's paths from the checkout (`.selo/.planning/…`); absent
  // from an older export.
  detached: z.boolean().nullish().catch(null),
  baseBranch: z.string().nullish().catch(null),
  aheadCount: z.number().nullish().catch(null),
  unpushedCount: z.number().nullish().catch(null),
  error: z.string().nullish().catch(null),
  sheets: lenientArray(sheetSchema),
  blueprints: lenientArray(blueprintSchema),
  mockups: lenientArray(mockupSchema),
});

export type ExportRun = z.infer<typeof runSchema>;
export type ExportReview = z.infer<typeof exportReviewSchema>;
export type ExportGuidedReview = z.infer<typeof exportGuidedReviewSchema>;
export type ExportGuidedFile = z.infer<typeof guidedFileSchema>;
export type ExportTrailEntry = z.infer<typeof trailEntrySchema>;
export type ExportUsage = z.infer<typeof usageSchema>;
export type ExportRunUsage = z.infer<typeof runUsageSchema>;
export type SessionFile = z.infer<typeof sessionFileSchema>;
export type PendingFile = z.infer<typeof pendingFileSchema>;
export type ProjectFile = z.infer<typeof projectFileSchema>;
// What a test or the demo writes: the planning fields may be left out, as an older export does.
export type ProjectFileInput = z.input<typeof projectFileSchema>;
export type ExportSheet = z.infer<typeof sheetSchema>;
export type ExportBlueprint = z.infer<typeof blueprintSchema>;
export type ExportMockup = z.infer<typeof mockupSchema>;

export interface OpsExport {
  sessions: SessionFile[];
  projects: ProjectFile[];
  // `project` BR-10: the project files whose folder is gone, out of `projects`, yet still naming their sessions' branch and repository.
  goneProjects: ProjectFile[];
  // Sessions whose file stays but whose transcript is gone: out of `sessions`, yet still the export's (`session` BR-14).
  deletedSessionIds: Set<string>;
  // When each session's transcript starts, by session id: only the sessions whose transcript gives a date.
  transcriptStarts: Map<string, number>;
  // `session` BR-45: the tokens each session's context holds, by session id: only the sessions whose transcript gives it.
  contextTokens: Map<string, number>;
  // `session` BR-103: the time Claude worked, by session id: only the sessions whose transcript gives it.
  workedTimes: Map<string, WorkedTime>;
  // The main runs whose request is empty because their prompt is an image with no text, by run id (`session` BR-10).
  imageRequestRunIds: Set<string>;
  // `session` BR-30: every wait the hook wrote, whatever its session.
  pending: PendingFile[];
}

export interface OpsExportReader {
  read(): OpsExport;
}

// `*.json` only: the plugin writes `{file}.{pid}.tmp` first and renames it, and may leave one behind.
const jsonNamesOf = (dir: string): string[] => {
  try {
    return readdirSync(dir).filter((name) => name.endsWith(".json"));
  } catch {
    return [];
  }
};

// Each file parsed once and kept by path until its mtime or size changes: the export weighs tens of MB and is read
// several times per poll. What it returns is shared between reads: never mutated by a caller.
function createFolderReader<T>(dir: string, schema: z.ZodType<T>): () => T[] {
  const known = new Map<string, { stamp: string; value: T | null }>();
  return () => {
    const paths = new Set(jsonNamesOf(dir).map((name) => join(dir, name)));
    for (const path of known.keys()) if (!paths.has(path)) known.delete(path);
    const files: T[] = [];
    for (const path of paths) {
      let stamp: string;
      try {
        // The inode too: the plugin writes a temporary file then renames it, so a same-size rewrite on a coarse-mtime disk still shows.
        const { mtimeMs, size, ino } = statSync(path);
        stamp = `${String(mtimeMs)}:${String(size)}:${String(ino)}`;
      } catch {
        continue; // removed between the listing and its stat
      }
      let entry = known.get(path);
      if (entry?.stamp !== stamp) {
        let value: T | null = null;
        try {
          const parsed = schema.safeParse(JSON.parse(readFileSync(path, "utf8")));
          if (parsed.success) value = parsed.data;
        } catch {
          // unreadable or half-written: skipped until the next write changes its stamp
        }
        entry = { stamp, value };
        known.set(path, entry);
      }
      if (entry.value !== null) files.push(entry.value);
    }
    return files;
  };
}

// `project` BR-10: a folder is gone only when the system says it does not exist; any other failure (permission, network)
// counts as present, so that it is neither skipped nor deleted.
// shortcut: one stat per project root on each read; an unreachable network root may block it, cache the answer if one shows.
export function isFolderGone(path: string): boolean {
  try {
    statSync(path);
    return false;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return code === "ENOENT" || code === "ENOTDIR";
  }
}

const DEAD_PROJECT_FILE_MS = 24 * 60 * 60 * 1000;
const STALE_LIVE_SESSION_MS = 7 * 24 * 60 * 60 * 1000;

// `session` BR-66, at the API's start and once a day: a session file still `live` that no live process names and that no
// hook wrote for more than 7 days is rewritten `ended`, from the raw file so that every other key stays, its mtime kept.
export function endStaleLiveSessions(opsDir: string, now: Date, liveSessionIds: ReadonlySet<string>): { ended: number } {
  const dir = join(opsDir, "sessions");
  let ended = 0;
  for (const name of jsonNamesOf(dir)) {
    const path = join(dir, name);
    const tmp = `${path}.${String(process.pid)}.tmp`;
    try {
      const before = statSync(path);
      if (now.getTime() - before.mtimeMs <= STALE_LIVE_SESSION_MS) continue;
      const raw: unknown = JSON.parse(readFileSync(path, "utf8"));
      if (typeof raw !== "object" || raw === null || !("status" in raw) || raw.status !== "live") continue;
      if ("sessionId" in raw && typeof raw.sessionId === "string" && liveSessionIds.has(raw.sessionId)) continue;
      writeFileSync(tmp, `${JSON.stringify({ ...raw, status: "ended" }, null, 2)}\n`);
      utimesSync(tmp, before.atime, before.mtime);
      // A hook that wrote meanwhile wins: its file is left as it wrote it. shortcut: a hook's rename between this stat and
      // ours is lost (the plugin's locks/{sessionId} not taken); take that lock if it ever shows.
      const current = statSync(path);
      if (current.mtimeMs !== before.mtimeMs || current.size !== before.size || current.ino !== before.ino) {
        unlinkSync(tmp);
        continue;
      }
      renameSync(tmp, path);
      ended++;
    } catch {
      // unreadable, half-written, removed or held meanwhile: left as it is, its temporary file removed
      try {
        unlinkSync(tmp);
      } catch {
        // none written
      }
    }
  }
  return { ended };
}

// `project` BR-10, at the API's start and once a day: a project file whose folder is gone and that no hook wrote for more
// than 24 hours is deleted; one gone more recently stays, skipped by the reader.
export function pruneDeadProjectFiles(opsDir: string, now: Date, folderGone: (path: string) => boolean = isFolderGone): { skipped: number; deleted: number } {
  const dir = join(opsDir, "projects");
  let skipped = 0;
  let deleted = 0;
  for (const name of jsonNamesOf(dir)) {
    const path = join(dir, name);
    try {
      const parsed = projectFileSchema.safeParse(JSON.parse(readFileSync(path, "utf8")));
      if (!parsed.success || !folderGone(parsed.data.root)) continue;
      if (now.getTime() - statSync(path).mtimeMs > DEAD_PROJECT_FILE_MS) {
        unlinkSync(path);
        deleted++;
      } else skipped++;
    } catch {
      // unreadable, half-written or removed meanwhile: left to the reader
    }
  }
  return { skipped, deleted };
}

// Checked for every session on each read: on Windows `existsSync` costs three times this `stat`.
const isThere = (path: string): boolean => {
  try {
    return statSync(path, { throwIfNoEntry: false }) !== undefined;
  } catch {
    return false;
  }
};

// `session` BR-14: deleting a session in Claude Code, or its cleanup of old transcripts, removes the transcript
// but runs no hook, so the file stays as it was; a file that names no transcript is kept.
// A session that entered a worktree may keep the transcript under the worktree's folder of Claude Code's projects
// (`{folder}--claude-worktrees-{name}`) while its file still names the folder it started in, and one that left the
// worktree moves it back to that folder while its file still names the worktree's: found there, it is not gone.
const WORKTREE_FOLDER = "--claude-worktrees-";
// `foldersOf`: Claude Code's projects folder listed, once per read of the export whatever the sessions missing.
function transcriptOf(path: string, foldersOf: (projectsDir: string) => string[]): string | null {
  if (isThere(path)) return path;
  const projectsDir = dirname(dirname(path));
  const named = basename(dirname(path));
  const base = named.includes(WORKTREE_FOLDER) ? named.slice(0, named.indexOf(WORKTREE_FOLDER)) : named;
  for (const sibling of foldersOf(projectsDir)) {
    if (sibling === named || (sibling !== base && !sibling.startsWith(`${base}${WORKTREE_FOLDER}`))) continue;
    const moved = join(projectsDir, sibling, basename(path));
    if (isThere(moved)) return moved;
  }
  return null;
}

const listFolders = (dir: string): string[] => {
  try {
    return readdirSync(dir);
  } catch {
    return []; // no projects folder: gone
  }
};

// `folderGone`: the system's check unless a test says otherwise (`project` BR-10).
export function createOpsExportReader(opsDir: string, folderGone: (path: string) => boolean = isFolderGone): OpsExportReader {
  const readSessions = createFolderReader(join(opsDir, "sessions"), sessionFileSchema);
  const readProjects = createFolderReader(join(opsDir, "projects"), projectFileSchema);
  const readPending = createFolderReader(join(opsDir, "pending"), pendingFileSchema);
  const transcriptStartOf = createTranscriptStartReader();
  const isImagePrompt = createImagePromptReader();
  const relayedOf = createRelayedPromptReader();
  const contextOf = createContextReader();
  const workedOf = createWorkedTimeReader();
  // Per parsed file: the path found, or the one recorded, checked on each read. A live session's miss is looked for again
  // on each read (its transcript may be moving between its folders, #286); an ended one's stays a miss until its file changes.
  const transcripts = new WeakMap<SessionFile, string | null>();
  const transcriptPathOf = (file: SessionFile, path: string, foldersOf: (projectsDir: string) => string[]): string | null => {
    const known = transcripts.get(file);
    let found: string | null;
    if (known === null && file.status === "ended") found = isThere(path) ? path : null;
    else if (known) found = isThere(known) ? known : transcriptOf(path, foldersOf);
    else found = transcriptOf(path, foldersOf);
    transcripts.set(file, found);
    return found;
  };
  return {
    read: () => {
      const files: SessionFile[] = [];
      const deleted: SessionFile[] = [];
      const listed = new Map<string, string[]>();
      const foldersOf = (projectsDir: string) => listed.get(projectsDir) ?? listed.set(projectsDir, listFolders(projectsDir)).get(projectsDir) ?? [];
      for (const file of readSessions()) {
        const path = file.transcriptPath == null ? null : transcriptPathOf(file, file.transcriptPath, foldersOf);
        if (file.transcriptPath != null && path === null) deleted.push(file);
        else files.push(path === null || path === file.transcriptPath ? file : { ...file, transcriptPath: path });
      }
      // `session` BR-10: a main run the plugin left without a request because another session's message opened it
      // reads as that message, its origin named; cut as the plugin cuts a request, so the cut mark follows. A copy:
      // the cached file stays as parsed.
      const sessions = files.map((file) => {
        const path = file.transcriptPath;
        if (path == null) return file;
        const runs = file.runs.map((run) => {
          const from = run.transcriptFrom;
          const relayed = !run.agentId && !run.request && from != null ? relayedOf(path, from) : null;
          return relayed === null ? run : { ...run, request: `Message de la session « ${relayed.from} » : ${relayed.text}`.slice(0, 200) };
        });
        const current = file.current == null ? file.current : (runs.find((r) => r.id === file.current?.id) ?? file.current);
        return { ...file, runs, current };
      });
      const transcriptStarts = new Map<string, number>();
      for (const file of sessions) {
        const start = file.transcriptPath == null ? null : transcriptStartOf(file.transcriptPath);
        if (start !== null) transcriptStarts.set(file.sessionId, start);
      }
      const contextTokens = new Map<string, number>();
      for (const file of sessions) {
        const tokens = file.transcriptPath == null ? null : contextOf(file.transcriptPath);
        if (tokens !== null) contextTokens.set(file.sessionId, tokens);
      }
      const workedTimes = new Map<string, WorkedTime>();
      for (const file of sessions) {
        const worked = file.transcriptPath == null ? null : workedOf(file.transcriptPath);
        if (worked !== null) workedTimes.set(file.sessionId, worked);
      }
      const projects: ProjectFile[] = [];
      const goneProjects: ProjectFile[] = [];
      for (const file of readProjects()) (folderGone(file.root) ? goneProjects : projects).push(file);
      const imageRequestRunIds = new Set<string>();
      for (const file of sessions) {
        const path = file.transcriptPath;
        if (path == null) continue;
        for (const run of file.runs) {
          if (!run.agentId && !run.request && run.transcriptFrom != null && isImagePrompt(path, run.transcriptFrom)) imageRequestRunIds.add(run.id);
        }
      }
      return {
        sessions,
        projects,
        goneProjects,
        deletedSessionIds: new Set(deleted.map((file) => file.sessionId)),
        transcriptStarts,
        contextTokens,
        workedTimes,
        imageRequestRunIds,
        pending: readPending(),
      };
    },
  };
}

// One read for every caller of the same event loop turn: a request, a tick or the polls that arrive together ask for the
// export many times over, each read checking every file on the disk; the next turn reads again, so nothing shows later.
// The database, in-process, never ends a turn: a check made again before an action awaits `nextTurn` first.
export const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve));

export function oncePerTurn(reader: OpsExportReader): OpsExportReader {
  let held: OpsExport | null = null;
  return {
    read: () => {
      if (held === null) {
        held = reader.read();
        setImmediate(() => (held = null));
      }
      return held;
    },
  };
}
