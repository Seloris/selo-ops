import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { ClaudeProcessError, runClaude, type Spawn } from "../../shared/claude.js";
import { jobIdOf } from "../sessions/sessions.links.js";
import type { LaunchEffort } from "../settings/settings.models.js";

// `session` BR-24: a Claude Code session started in the background with Remote Control on, in the folder it starts in,
// under the session id Claude Code gives it; the selo plugins' hooks export it like any other session.

export type LaunchErrorCode = "missing-binary" | "launch-failed" | "timeout";

export class LaunchError extends Error {
  constructor(
    readonly code: LaunchErrorCode,
    readonly detail: string | null,
  ) {
    super(detail ?? code);
    this.name = "LaunchError";
  }
}

export interface LaunchInput {
  // The checkout the session starts in.
  cwd: string;
  // The Remote Control name.
  name: string;
  // The session's first prompt.
  command: string;
  // Claude Code's auto mode instead of the person's own permission settings.
  isAutoMode: boolean;
  // sessions-live FR-143: plain Claude Code, bypass mode and selo-flow off, in place of the auto mode.
  isRaw?: boolean;
  // `session` BR-50: the model alias `--model` takes, null for none (Claude Code's own `model` setting, else its default).
  model: string | null;
  // `session` BR-50: the level `--effort` takes for the whole session, absent for none (Claude Code's own settings).
  effort?: LaunchEffort;
  // `researcher` BR-03: Claude Code's tools refused to the session (`--disallowedTools`), none by default.
  disallowedTools?: string[];
}

export interface ResumeInput {
  // The session's own folder: Claude Code finds a session by its folder.
  cwd: string;
  sessionId: string;
  // The person's reply, checked never to start with « - » (`session` BR-29).
  prompt: string;
}

// The job id `claude --bg` prints, and the session id of that job, so that the session is known before the export sees
// it; each null when unknown.
export interface BackgroundJob {
  id: string | null;
  sessionId: string | null;
}

export interface SessionLauncher {
  launch(input: LaunchInput): Promise<BackgroundJob>;
  // `session` BR-29: a session id other than the one resumed is a copy Claude Code started.
  resume(input: ResumeInput): Promise<BackgroundJob>;
  // `bug-monitor` BR-10: the session a job goes on in now (another one after a `/clear`), null when unreadable.
  currentSessionOf(jobId: string): Promise<string | null>;
}

export const NAME_MAX = 40;

// « {projet} · {demande} », the request on one line and cut to 40 characters.
export function remoteControlNameOf(project: string, request: string): string {
  const line = request.replace(/\s+/g, " ").trim();
  const cut = line.length > NAME_MAX ? `${line.slice(0, NAME_MAX - 1).trimEnd()}…` : line;
  return `${project} · ${cut}`;
}

// Claude Code moves a background session to a worktree of its own before its first edit unless told otherwise: the
// session edits the folder it starts in, as the person chose it.
const ISOLATION = { worktree: { bgIsolation: "none" } };
const NO_ISOLATION = JSON.stringify(ISOLATION);

// sessions-live FR-143: selo-flow off (its skills and hooks), selo-feed's export kept so the session is listed; the
// one-time bypass warning skipped, since a background session has no one to accept it.
// shortcut: the plugin's key is the one selo's marketplace gives it here (`selo`); upgrade if a project names it otherwise.
const RAW = JSON.stringify({ ...ISOLATION, enabledPlugins: { "selo-flow@selo": false }, skipDangerousModePermissionPrompt: true });

// `--bg` picks the session id itself and ignores `--session-id`.
export function launchArgsOf({ name, command, isAutoMode, isRaw = false, model, effort, disallowedTools = [] }: Omit<LaunchInput, "cwd">): string[] {
  return [
    "--bg",
    ...["--remote-control", name],
    ...["--settings", isRaw ? RAW : NO_ISOLATION],
    ...(isRaw ? ["--permission-mode", "bypassPermissions"] : isAutoMode ? ["--permission-mode", "auto"] : []),
    ...(model === null ? [] : ["--model", model]),
    ...(effort === undefined ? [] : ["--effort", effort]),
    // `--disallowedTools` is variadic: as a separate argument it would take the command as one more tool, the session
    // then starting idle with no prompt (« Bloquée au démarrage », a research never answered).
    ...(disallowedTools.length === 0 ? [] : [`--disallowedTools=${disallowedTools.join(",")}`]),
    command,
  ];
}

// `session` BR-29: no other option, or Claude Code starts a copy under a new id.
export const resumeArgsOf = ({ sessionId, prompt }: Omit<ResumeInput, "cwd">): string[] => ["--bg", "--resume", sessionId, prompt];

// `--bg` returns at once; past this delay the start is a failure.
export const LAUNCH_TIMEOUT_MS = 30_000;
const ID_MAX = 200;
const SESSION_ID = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
// `sessionId`: the session the job started with; `resumeSessionId`: the one it goes on in, another after a `/clear`.
const jobStateSchema = z.object({ sessionId: SESSION_ID, resumeSessionId: SESSION_ID.optional().catch(undefined) });

// `claude --bg` prints `backgrounded · {job id}`, then hints that name the job again.
const printedIdOf = (stdout: string) => /^backgrounded\s+·\s+(\S+)/m.exec(stdout)?.[1]?.slice(0, ID_MAX) ?? null;

// The job's state file also holds the session's environment: only its session ids are kept.
async function jobStateOf(jobsDir: string, id: string | null): Promise<z.infer<typeof jobStateSchema> | null> {
  const jobId = jobIdOf(id);
  if (jobId === null) return null;
  try {
    return jobStateSchema.safeParse(JSON.parse(await readFile(join(jobsDir, jobId, "state.json"), "utf8"))).data ?? null;
  } catch {
    return null;
  }
}

export function createClaudeLauncher({
  bin,
  jobsDir,
  spawn,
  env = process.env,
  apiUrl,
  timeoutMs = LAUNCH_TIMEOUT_MS,
}: {
  bin: string;
  // Claude Code's background jobs, one folder per job id.
  jobsDir: string;
  spawn?: Spawn;
  env?: NodeJS.ProcessEnv;
  // `session` BR-76: the API's own address, given to every session it starts or resumes as SELO_OPS_URL, which the selo
  // plugin's tools proxy reads; never PORT, inherited from unrelated parents.
  apiUrl?: string;
  timeoutMs?: number;
}): SessionLauncher {
  const runEnv = apiUrl === undefined ? env : { ...env, SELO_OPS_URL: apiUrl };
  const runInBackground = async (args: string[], cwd: string): Promise<BackgroundJob> => {
    let run;
    try {
      run = await runClaude({ bin, args, cwd, env: runEnv, spawn, timeoutMs });
    } catch (error) {
      if (error instanceof ClaudeProcessError) throw new LaunchError(error.code === "spawn-failed" ? "launch-failed" : error.code, error.detail);
      throw error;
    }
    if (run.exitCode !== 0) throw new LaunchError("launch-failed", run.stderr.trim() || run.stdout.trim() || `exit code ${String(run.exitCode)}`);
    const id = printedIdOf(run.stdout);
    return { id, sessionId: (await jobStateOf(jobsDir, id))?.sessionId ?? null };
  };
  return {
    launch: ({ cwd, ...input }) => runInBackground(launchArgsOf(input), cwd),
    resume: ({ cwd, ...input }) => runInBackground(resumeArgsOf(input), cwd),
    currentSessionOf: async (jobId) => {
      const state = await jobStateOf(jobsDir, jobId);
      return state === null ? null : (state.resumeSessionId ?? state.sessionId);
    },
  };
}
