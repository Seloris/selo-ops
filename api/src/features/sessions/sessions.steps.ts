import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { z } from "zod";
import { BusinessRuleError, ConflictError, ValidationError } from "../../shared/errors.js";
import type { AppSettingsRepository } from "../settings/settings.repository.js";
import type { ExportStepByStep, ExportStepFile } from "./sessions.export.js";
import type { GitDiffReader } from "./sessions.git.js";
import { storeOf } from "./sessions.orchestrators.js";
import { STEP_FILE_MAX, type ReplyBody, type Session, type SessionStepByStep, type StepFile, type StepFileBody } from "./sessions.schema.js";

// `session` BR-96 to BR-100: a step-by-step session's plan and steps, and the person's word on them, sent as replies that
// selo-flow's rules-step-by-step.md reads (« The replies »).

// `session` BR-10: a run whose request opens with it is never the session's request.
export const STEP_REPLY_TITLE = "Step-by-step:";

const toFileView = (f: ExportStepFile): SessionStepByStep["files"][number] => ({
  n: f.n,
  path: f.path,
  component: f.component ?? null,
  isTest: f.test,
  kind: f.kind,
  line: f.line,
  state: f.state,
  feedbacks: f.feedbacks,
  isEdited: f.edited,
  isAdded: f.added,
});

// `session` BR-97: the step the session waits on, only once its turn ended on it.
export function stepViewOf(mark: ExportStepByStep, isTurnOver: boolean): SessionStepByStep {
  const { plan } = mark;
  return {
    wait: isTurnOver && mark.step !== "done" ? mark.step : null,
    step: mark.step,
    lane: plan.lane ?? null,
    stage: plan.stage ?? null,
    files: plan.files.map(toFileView),
    reused: plan.reused,
    current: plan.current ?? null,
    version: plan.version,
    change:
      plan.change == null
        ? null
        : { before: plan.change.before ?? null, reason: plan.change.reason, added: plan.change.added, removed: plan.change.removed, renamed: plan.change.renamed, files: plan.change.files.map(toFileView) },
    at: mark.at,
  };
}

// The one reply's bound (`session` BR-29); a diff past it is refused, never cut.
const PROMPT_MAX = 20_000;
const sha256 = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");
const slash = (path: string) => path.replace(/\\/g, "/");

// The person's pending edits as one unified hunk: the lines between the common head and tail, removed then added.
// shortcut: one hunk for every edit of the file, no context lines; a line diff (LCS) if the session ever misreads it.
export function editsDiff(path: string, before: string, after: string): string {
  const a = before.split("\n");
  const b = after.split("\n");
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const removed = a.slice(head, a.length - tail);
  const added = b.slice(head, b.length - tail);
  const range = (start: number, count: number) => `${String(count === 0 ? start : start + 1)},${String(count)}`;
  return [`--- a/${path}`, `+++ b/${path}`, `@@ -${range(head, removed.length)} +${range(head, added.length)} @@`, ...removed.map((l) => `-${l}`), ...added.map((l) => `+${l}`)].join("\n");
}

// sessions-live FR-226: each session's file shown and its versions, the newest two, for « Depuis ta lecture ».
const VERSIONS_KEY = "stepVersions";
// shortcut: the newest 10 sessions keep their versions, 512 KB each at most; an older one reads no « Depuis ta lecture ».
const SESSIONS_KEPT = 10;
const versionSchema = z.object({ version: z.number().int(), hash: z.string(), content: z.string() });
const versionsSchema = z.record(z.string(), z.object({ path: z.string(), versions: z.array(versionSchema) }));
type Versions = z.infer<typeof versionsSchema>;

function recorded(store: Versions, id: string, path: string, shown: z.infer<typeof versionSchema>): Versions {
  const before = store[id];
  const kept = before?.path === path ? before.versions.filter((v) => v.version !== shown.version) : [];
  // The session moved last, so that the newest kept are the sessions shown last.
  const others = Object.entries(store).filter(([key]) => key !== id);
  const sessions = [...others, [id, { path, versions: [...kept, shown].sort((x, y) => x.version - y.version).slice(-2) }] as const];
  return Object.fromEntries(sessions.slice(-SESSIONS_KEPT));
}

const notWaiting = () => new ConflictError("step_not_waiting", "The session waits on no such step");

export function createStepService({
  sessions,
  reply,
  appSettings,
  git,
  isFormatOn,
}: {
  sessions: { one: (id: string) => Promise<Session> };
  reply: (id: string, body: ReplyBody) => Promise<void>;
  appSettings: Pick<AppSettingsRepository, "read" | "write">;
  git: Pick<GitDiffReader, "fileAt">;
  // `settings` BR-36: « Formater à la validation ».
  isFormatOn: () => Promise<boolean>;
}) {
  const versions = storeOf(appSettings, VERSIONS_KEY, versionsSchema, {});

  // The run the page showed, still the session's, waiting on one of `waits`.
  const waitingOf = async (id: string, runId: string | null, waits: readonly NonNullable<SessionStepByStep["wait"]>[]) => {
    const s = await sessions.one(id);
    if (runId !== null && s.runId !== runId) throw new ConflictError("run_changed", "The session moved on to another run");
    const step = s.stepByStep;
    if (step?.wait == null || !waits.includes(step.wait)) throw notWaiting();
    return { s, step };
  };
  const currentFileOf = (step: SessionStepByStep) => {
    const current = step.files.find((f) => f.n === step.current);
    if (current === undefined) throw notWaiting();
    return current;
  };
  // `session` BR-98: only the plan's file, inside the session's folder, no link leading out of it.
  const diskOf = (folder: string, path: string) => {
    const full = resolve(folder, path);
    const isInside = (root: string, target: string) => {
      const rel = relative(root, target);
      const isUp = rel === ".." || rel.startsWith("../") || rel.startsWith("..\\");
      return rel !== "" && !isUp && !isAbsolute(rel);
    };
    if (!isInside(folder, full)) throw new ConflictError("step_file_outside", "The file is outside the session's folder");
    if (!existsSync(full) || !statSync(full).isFile()) throw new ConflictError("step_file_missing", "The file is not on disk");
    const real = realpathSync(full);
    if (!isInside(realpathSync(folder), real)) throw new ConflictError("step_file_outside", "The file leads outside the session's folder");
    if (statSync(real).size > STEP_FILE_MAX) throw new BusinessRuleError("step_file_too_large", "The file is over 512 KB");
    const bytes = readFileSync(real);
    return { real, content: bytes.toString("utf8"), hash: sha256(bytes) };
  };
  // The file the person read, unchanged on disk since, else the content they send is already there.
  const checkedFile = (s: Session, step: SessionStepByStep, file: StepFileBody) => {
    const current = currentFileOf(step);
    if (slash(file.path) !== slash(current.path)) throw new ConflictError("step_file_not_current", "The session waits on another file");
    if (file.content !== undefined && Buffer.byteLength(file.content, "utf8") > STEP_FILE_MAX) throw new BusinessRuleError("step_file_too_large", "The file is over 512 KB");
    const disk = diskOf(s.folder, current.path);
    if (file.content !== disk.content && disk.hash !== file.hash) throw new ConflictError("step_file_changed", "The file changed on disk since it was shown");
    return { current, disk, isEdited: file.content !== undefined && sha256(file.content) !== file.hash };
  };
  // `session` BR-99: the next file is the first not validated, never a number's successor (a plan revised, a file reopened).
  const nextOf = (step: SessionStepByStep, except: number | null) =>
    step.files.filter((f) => f.n !== except && f.state !== "validated").sort((x, y) => x.n - y.n)[0] ?? null;
  const nextLine = (step: SessionStepByStep, except: number | null) => {
    const next = nextOf(step, except);
    return next === null ? "It was the last file: mark done, then go on as the lane does." : `Write file ${String(next.n)} (${next.path}) next (file).`;
  };

  return {
    // sessions-live FR-225, FR-226: recorded as shown, so that the next version opens on what changed since.
    async file(id: string): Promise<StepFile> {
      const { s, step } = await waitingOf(id, null, ["file"]);
      const current = currentFileOf(step);
      const disk = diskOf(s.folder, current.path);
      const base = current.kind === "changed" ? await git.fileAt(s.folder, "HEAD", `./${current.path}`) : null;
      const after = await versions((store) => recorded(store, id, current.path, { version: step.version, hash: disk.hash, content: disk.content }));
      const seen = (after[id]?.versions ?? []).filter((v) => v.version < step.version).at(-1);
      return { n: current.n, path: current.path, kind: current.kind, version: step.version, content: disk.content, hash: disk.hash, base, seen: seen === undefined ? null : { version: seen.version, content: seen.content } };
    },

    // `session` BR-98: the person's edits written first, then the reply naming them.
    async validate(id: string, { runId, file }: { runId: string; file?: StepFileBody | undefined }): Promise<void> {
      const { s, step } = await waitingOf(id, runId, ["plan", "file"]);
      if (step.wait === "plan") {
        if (file !== undefined) throw new ConflictError("step_file_not_current", "The session waits on its plan, no file");
        await reply(id, { runId, prompt: `${STEP_REPLY_TITLE} plan validated. ${nextLine(step, null)}` });
        return;
      }
      if (file === undefined) throw new ValidationError({ "body.file": ["A file's validation takes its file"] });
      const { current, disk, isEdited } = checkedFile(s, step, file);
      if (file.content !== undefined && file.content !== disk.content) {
        // Written beside it then renamed: a crash never leaves the person's file half written.
        const tmp = `${disk.real}.${String(process.pid)}.tmp`;
        writeFileSync(tmp, file.content, "utf8");
        renameSync(tmp, disk.real);
      }
      const isFormat = isEdited && (await isFormatOn());
      const parts = [
        `${STEP_REPLY_TITLE} file ${String(current.n)} validated (${current.path}).`,
        ...(isEdited ? ["The person edited it: it is on disk as they left it; keep their edits as they are, never rewrite them (edited: true)."] : []),
        ...(isFormat ? ["Format that file alone with the project's own formatter; leave it as it is when the project has none."] : []),
        nextLine(step, current.n),
      ];
      await reply(id, { runId, prompt: parts.join(" ") });
    },

    // `session` BR-98, BR-99: on the plan, or on the file with the person's pending edits as a diff, the file unwritten.
    async feedback(id: string, { runId, text, file }: { runId: string; text: string; file?: StepFileBody | undefined }): Promise<void> {
      const { s, step } = await waitingOf(id, runId, ["plan", "file"]);
      if (step.wait === "plan") {
        if (file !== undefined) throw new ConflictError("step_file_not_current", "The session waits on its plan, no file");
        await reply(id, { runId, prompt: `${STEP_REPLY_TITLE} feedback on the plan: « ${text} ». Answer with the revised plan, to validate again (plan).` });
        return;
      }
      const current = currentFileOf(step);
      const checked = file === undefined ? null : checkedFile(s, step, file);
      const edits = checked === null || file?.content === undefined || file.content === checked.disk.content ? null : editsDiff(current.path, checked.disk.content, file.content);
      const prompt = [
        `${STEP_REPLY_TITLE} feedback on file ${String(current.n)} (${current.path}): « ${text} ».`,
        ...(edits === null ? [] : ["The person's pending edits, not written: apply this diff to the file as it is, then the feedback.", "```diff", edits, "```"]),
        "Rewrite the file with it (version + 1, file); a feedback that renames, removes, adds or reorders files is answered with the revised plan (plan).",
      ].join("\n");
      if (prompt.length > PROMPT_MAX) throw new BusinessRuleError("step_edits_too_large", "The edits are too long for a reply");
      await reply(id, { runId, prompt });
    },

    // sessions-live FR-227.
    async change(id: string, { runId, isAccepted }: { runId: string; isAccepted: boolean }): Promise<void> {
      await waitingOf(id, runId, ["change"]);
      const prompt = isAccepted
        ? `${STEP_REPLY_TITLE} plan change accepted. Take the new plan, then write the file you stopped before (file).`
        : `${STEP_REPLY_TITLE} plan change refused: keep the plan as it was, then write the file you stopped before (file).`;
      await reply(id, { runId, prompt });
    },

    // `session` BR-100: « Finir sans moi ».
    async finish(id: string, { runId }: { runId: string }): Promise<void> {
      await waitingOf(id, runId, ["plan", "file", "change"]);
      await reply(id, { runId, prompt: `${STEP_REPLY_TITLE} finish without me. Write the files left without stopping, the mode off (done), then go on as the lane does.` });
    },
  };
}

export type StepService = ReturnType<typeof createStepService>;
