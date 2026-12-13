import { spawn as nodeSpawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { z } from "zod";
import { killTree, runEnvOf, type Spawn } from "../../shared/claude.js";
import type { tokensSchema } from "../sessions/sessions.schema.js";

// `question` BR-01, BR-02: a headless Claude Code run that only reads, with no hook, skill nor MCP server, so that it is
// no selo session (the selo plugins' hooks never see it) and leaves the project as it found it.

export const QUESTION_MODEL = "sonnet";
const READ_TOOLS = "Read,Grep,Glob";

export type RunErrorCode = "missing-binary" | "run-failed";

export class RunError extends Error {
  constructor(
    readonly code: RunErrorCode,
    readonly detail: string | null,
  ) {
    super(detail ?? code);
    this.name = "RunError";
  }
}

export type JsonSchema = Record<string, unknown>;

// What the model is asked for, from the zod schema that validates its answer; the CLI refuses a schema holding `$schema`.
export function jsonSchemaOf(schema: z.ZodType): JsonSchema {
  const json: JsonSchema = z.toJSONSchema(schema, { io: "input" });
  delete json.$schema;
  return json;
}

export interface RunInput {
  // The checkout the run reads.
  cwd: string;
  prompt: string;
  // A UUID given by Selo Ops: the run's Claude Code session id.
  sessionId: string;
  // Aborted on a timeout or a deletion: the run is stopped.
  signal: AbortSignal;
  // `ticket` BR-03: this run's model, in place of the runner's.
  model?: string;
  // `ticket` BR-03: the only files this run may read, absolute paths; its one tool then is Read.
  files?: string[];
  // The JSON schema the run's answer must match (`jsonSchemaOf`).
  jsonSchema?: JsonSchema;
}

export type Tokens = z.infer<typeof tokensSchema>;

export interface RunResult {
  answer: string;
  // The object a run with a JSON schema gives, not validated here; absent when the model could not satisfy the schema.
  structuredOutput?: unknown;
  model: string;
  durationMs: number;
  // All the run's models together; null when the result gives no usage.
  tokens: Tokens | null;
}

export interface QuestionRunner {
  run(input: RunInput): Promise<RunResult>;
}

// `todo` BR-02: the size estimate runs on Haiku with no tool at all (`tools: ""`).
export interface RunOptions {
  model?: string;
  tools?: string;
  files?: string[];
  jsonSchema?: JsonSchema;
}

// Claude Code's rule for one absolute path: `//` then its POSIX form, a Windows drive written `/c`.
const readRuleOf = (path: string) => `Read(/${path.replace(/\\/g, "/").replace(/^([A-Za-z]):/, (_, drive: string) => `/${drive.toLowerCase()}`)})`;

export function claudeArgsOf(sessionId: string, { model = QUESTION_MODEL, tools = READ_TOOLS, files, jsonSchema }: RunOptions = {}): string[] {
  const isReadingFiles = files !== undefined && files.length > 0;
  return [
    "-p",
    ...["--model", model],
    ...["--output-format", "json"],
    ...(jsonSchema === undefined ? [] : ["--json-schema", JSON.stringify(jsonSchema)]),
    ...["--session-id", sessionId],
    // The only tools it has, all of them approved: nothing writes, nothing runs a command, no subagent.
    ...["--tools", isReadingFiles ? "Read" : tools],
    ...(tools === "" || isReadingFiles ? [] : ["--allowedTools", tools]),
    // `todo` BR-02: an estimate leaves no transcript behind.
    ...(tools === "" ? ["--no-session-persistence"] : []),
    ...["--permission-mode", "dontAsk"],
    // No hook, the plugins' included; no skill nor slash command; no MCP server. `ticket` BR-03: Read allowed on the
    // files given alone, as settings so that a comma or a space in a path never splits its rule; dontAsk denies the rest.
    ...["--settings", JSON.stringify({ disableAllHooks: true, ...(isReadingFiles ? { permissions: { allow: files.map(readRuleOf) } } : {}) })],
    // Nor any allow rule of the person's own settings: only the project's, of the empty folder it runs in.
    ...(isReadingFiles ? ["--setting-sources", "project"] : []),
    "--disable-slash-commands",
    "--strict-mcp-config",
  ];
}

const resultSchema = z.looseObject({
  is_error: z.boolean().optional(),
  result: z.string().optional(),
  structured_output: z.unknown().optional(),
  duration_ms: z.number().nonnegative().optional(),
  modelUsage: z
    .record(
      z.string(),
      z.looseObject({
        inputTokens: z.number().optional(),
        outputTokens: z.number().optional(),
        cacheReadInputTokens: z.number().optional(),
        cacheCreationInputTokens: z.number().optional(),
      }),
    )
    .optional(),
});

type ModelUsage = NonNullable<z.infer<typeof resultSchema>["modelUsage"]>;

// The model that wrote the most: a run may also call a small model on the side.
function modelOf(usage: ModelUsage | undefined): string {
  const entries = Object.entries(usage ?? {});
  const [first, ...rest] = entries;
  if (first === undefined) return QUESTION_MODEL;
  return rest.reduce((best, cur) => ((cur[1].outputTokens ?? 0) > (best[1].outputTokens ?? 0) ? cur : best), first)[0];
}

// `question` BR-04: every model of the run, a small one on the side included.
function tokensOf(usage: ModelUsage | undefined): Tokens | null {
  const entries = Object.values(usage ?? {});
  if (entries.length === 0) return null;
  const sum = (pick: (u: ModelUsage[string]) => number | undefined) => Math.round(entries.reduce((total, u) => total + (pick(u) ?? 0), 0));
  return {
    input: sum((u) => u.inputTokens),
    cacheRead: sum((u) => u.cacheReadInputTokens),
    cacheWrite: sum((u) => u.cacheCreationInputTokens),
    output: sum((u) => u.outputTokens),
  };
}

export function parseResult(stdout: string, elapsedMs: number): RunResult {
  let value: unknown;
  try {
    value = JSON.parse(stdout);
  } catch {
    throw new RunError("run-failed", "Claude Code's output is not JSON");
  }
  const parsed = resultSchema.safeParse(value);
  if (!parsed.success || parsed.data.result === undefined) throw new RunError("run-failed", "Claude Code's output holds no result");
  if (parsed.data.is_error === true) throw new RunError("run-failed", parsed.data.result);
  return {
    answer: parsed.data.result,
    ...(parsed.data.structured_output === undefined ? {} : { structuredOutput: parsed.data.structured_output }),
    model: modelOf(parsed.data.modelUsage),
    durationMs: Math.round(parsed.data.duration_ms ?? elapsedMs),
    tokens: tokensOf(parsed.data.modelUsage),
  };
}

const OUTPUT_CAP = 4 * 1024 * 1024;
// A stopped run frees its place once its process is gone, or after this delay if it never says so.
const KILL_GRACE_MS = 5000;
const STDERR_TAIL = 2000;

// The JSON result's own error, when the output holds one.
function resultError(stdout: string): RunError | null {
  try {
    parseResult(stdout, 0);
    return null;
  } catch (error) {
    return error instanceof RunError && error.detail !== null && !error.detail.startsWith("Claude Code's output") ? error : null;
  }
}

// `bin`: `claude` on the PATH, else CLAUDE_BIN. No shell: the prompt goes on stdin, the arguments as they are. On Windows
// a `claude.cmd` cannot start without a shell: CLAUDE_BIN then names the executable.
export function createClaudeRunner({ bin, spawn = nodeSpawn, env = process.env, options = {} }: { bin: string; spawn?: Spawn; env?: NodeJS.ProcessEnv; options?: RunOptions }): QuestionRunner {
  return {
    run: ({ cwd, prompt, sessionId, signal, model, files, jsonSchema }) =>
      new Promise<RunResult>((resolve, reject) => {
        const startedAt = performance.now();
        let child: ChildProcessWithoutNullStreams;
        try {
          child = spawn(bin, claudeArgsOf(sessionId, { ...options, ...(model === undefined ? {} : { model }), ...(files === undefined ? {} : { files }), ...(jsonSchema === undefined ? {} : { jsonSchema }) }), { cwd, env: runEnvOf(env), shell: false, windowsHide: true });
        } catch (error) {
          reject(new RunError("missing-binary", error instanceof Error ? error.message : String(error)));
          return;
        }
        let stdout = "";
        let stderr = "";
        let isSettled = false;
        const settle = (fn: () => void) => {
          if (isSettled) return;
          isSettled = true;
          signal.removeEventListener("abort", onAbort);
          fn();
        };
        let isStopping = false;
        const onAbort = () => {
          if (isStopping) return;
          isStopping = true;
          killTree(child);
          // Rejected once the process is gone (its close event), so that a new run never starts beside a dying one.
          setTimeout(() => settle(() => reject(new RunError("run-failed", "stopped"))), KILL_GRACE_MS).unref();
        };
        signal.addEventListener("abort", onAbort);
        child.stdout.setEncoding("utf8");
        child.stderr.setEncoding("utf8");
        child.stdout.on("data", (chunk: string) => {
          if (stdout.length < OUTPUT_CAP) stdout += chunk;
        });
        child.stderr.on("data", (chunk: string) => {
          stderr = (stderr + chunk).slice(-STDERR_TAIL);
        });
        child.on("error", (error: NodeJS.ErrnoException) => {
          const code = error.code === "ENOENT" || error.code === "EINVAL" || error.code === "EACCES" ? "missing-binary" : "run-failed";
          settle(() => reject(new RunError(code, error.message)));
        });
        child.on("close", (exitCode) => {
          settle(() => {
            if (isStopping) {
              reject(new RunError("run-failed", "stopped"));
              return;
            }
            if (exitCode !== 0) {
              // An API error exits non-zero with its words in the JSON result, stderr empty.
              reject(resultError(stdout) ?? new RunError("run-failed", stderr.trim() || `exit code ${String(exitCode)}`));
              return;
            }
            try {
              resolve(parseResult(stdout, performance.now() - startedAt));
            } catch (error) {
              reject(error instanceof Error ? error : new RunError("run-failed", String(error)));
            }
          });
        });
        // A run that dies before reading its prompt breaks the pipe: its close event says why.
        child.stdin.on("error", () => undefined);
        child.stdin.end(prompt);
        if (signal.aborted) onAbort();
      }),
  };
}
