import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { claudeArgsOf, createClaudeRunner, jsonSchemaOf, RunError } from "../../src/features/questions/questions.runner.js";
import { runEnvOf, type Spawn } from "../../src/shared/claude.js";

// `question` BR-01, BR-02: how Claude Code is started, read on a fake child process: never the real `claude`.

interface FakeChild {
  child: ChildProcessWithoutNullStreams;
  stdin: string[];
  isKilled: () => boolean;
}

function fakeChild(): FakeChild {
  const emitter = new EventEmitter();
  const stdin = new PassThrough();
  const written: string[] = [];
  stdin.on("data", (chunk: Buffer) => written.push(chunk.toString()));
  let isKilled = false;
  Object.assign(emitter, {
    stdin,
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    kill: () => {
      isKilled = true;
      return true;
    },
  });
  return { child: emitter as unknown as ChildProcessWithoutNullStreams, stdin: written, isKilled: () => isKilled };
}

function runnerWith(fake: FakeChild, env: NodeJS.ProcessEnv = {}) {
  const calls: { command: string; args: string[]; options: Parameters<Spawn>[2] }[] = [];
  const spawn: Spawn = (command, args, options) => {
    calls.push({ command, args, options });
    return fake.child;
  };
  return { runner: createClaudeRunner({ bin: "claude", spawn, env }), calls };
}

const SESSION = "11111111-2222-4333-8444-555555555555";
const input = (signal = new AbortController().signal) => ({ cwd: "C:/code/ledger-api", prompt: "Explain", sessionId: SESSION, signal });
const out = (fake: FakeChild) => fake.child.stdout as PassThrough;
const err = (fake: FakeChild) => fake.child.stderr as PassThrough;
const flush = () => new Promise((resolve) => setImmediate(resolve));

describe("claudeArgsOf", () => {
  it("starts a headless, read-only run on Sonnet, with no hook, skill nor MCP server", () => {
    // Act
    const args = claudeArgsOf(SESSION);

    // Assert
    const after = (flag: string) => args[args.indexOf(flag) + 1];
    expect(args).toContain("-p");
    expect(after("--model")).toBe("sonnet");
    expect(after("--output-format")).toBe("json");
    expect(after("--session-id")).toBe(SESSION);
    expect(after("--tools")).toBe("Read,Grep,Glob");
    expect(after("--allowedTools")).toBe("Read,Grep,Glob");
    expect(after("--permission-mode")).toBe("dontAsk");
    expect(JSON.parse(after("--settings") ?? "{}")).toEqual({ disableAllHooks: true });
    expect(args).toContain("--disable-slash-commands");
    expect(args).toContain("--strict-mcp-config");
    expect(args.join(" ")).not.toMatch(/Bash|Edit|Write|dangerously/);
    expect(args).not.toContain("--json-schema");
  });

  it("gives the JSON schema as one argument, whatever the tools", () => {
    // Arrange
    const jsonSchema = jsonSchemaOf(z.object({ name: z.string().describe('a "quoted" word').transform((v) => v.length) }));

    // Act
    const runs = [{ tools: "" }, { tools: "", files: ["/srv/a.png"] }].map((options) => claudeArgsOf(SESSION, { ...options, jsonSchema }));

    // Assert
    for (const args of runs) {
      expect(JSON.parse(args[args.indexOf("--json-schema") + 1] ?? "")).toEqual({ type: "object", properties: { name: { type: "string", description: 'a "quoted" word' } }, required: ["name"] });
    }
  });

  it("starts a run with no tool at all on the model given (`todo` BR-02)", () => {
    // Act
    const args = claudeArgsOf(SESSION, { model: "haiku", tools: "" });

    // Assert
    const after = (flag: string) => args[args.indexOf(flag) + 1];
    expect(after("--model")).toBe("haiku");
    expect(after("--tools")).toBe("");
    expect(args).not.toContain("--allowedTools");
    expect(args).toContain("--no-session-persistence");
    expect(JSON.parse(after("--settings") ?? "{}")).toEqual({ disableAllHooks: true });
    expect(args).toContain("--strict-mcp-config");
  });

  it("gives a run with files the Read tool on exactly those files, its transcript still dropped (`ticket` BR-03)", () => {
    // Act
    const args = claudeArgsOf(SESSION, { model: "haiku", tools: "", files: ["C:\\data\\a1\\shot (1).png", "/srv/b2/c,d.png"] });

    // Assert
    const after = (flag: string) => args[args.indexOf(flag) + 1];
    expect(after("--tools")).toBe("Read");
    expect(args).not.toContain("--allowedTools");
    expect(args).toContain("--no-session-persistence");
    expect(after("--permission-mode")).toBe("dontAsk");
    expect(after("--setting-sources")).toBe("project");
    expect(JSON.parse(after("--settings") ?? "{}")).toEqual({ disableAllHooks: true, permissions: { allow: ["Read(//c/data/a1/shot (1).png)", "Read(//srv/b2/c,d.png)"] } });
  });
});

describe("runEnvOf", () => {
  it("drops the variables of the session Selo Ops may run in", () => {
    // Act
    const env = runEnvOf({ PATH: "x", CLAUDECODE: "1", CLAUDE_CODE_ENTRYPOINT: "cli" });

    // Assert
    expect(env).toEqual({ PATH: "x" });
  });

  it("never says a session was started by Selo Ops: an API started from « Serveurs » has it", () => {
    // Act
    const env = runEnvOf({ PATH: "x", SELO_STARTED_BY: "selo-ops" });

    // Assert
    expect(env).toEqual({ PATH: "x" });
  });

  it("keeps the phone's port to Selo Ops: an API a session starts never takes it", () => {
    // Act
    const env = runEnvOf({ PATH: "x", PHONE_PORT: "4901" });

    // Assert
    expect(env).toEqual({ PATH: "x" });
  });
});

describe("createClaudeRunner", () => {
  it("spawns the binary without a shell in the checkout, the prompt on stdin, and reads the JSON result", async () => {
    // Arrange
    const fake = fakeChild();
    const { runner, calls } = runnerWith(fake, { CLAUDECODE: "1", PATH: "p" });

    // Act
    const pending = runner.run(input());
    await flush();
    out(fake).write(
      JSON.stringify({
        type: "result",
        is_error: false,
        result: "Réponse",
        duration_ms: 1234,
        modelUsage: {
          "claude-haiku-5-5": { inputTokens: 100, outputTokens: 10, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 },
          "claude-sonnet-5-5": { inputTokens: 5, outputTokens: 900, cacheReadInputTokens: 20_000, cacheCreationInputTokens: 3_000 },
        },
      }),
    );
    fake.child.emit("close", 0);

    // Assert
    await expect(pending).resolves.toEqual({
      answer: "Réponse",
      model: "claude-sonnet-5-5",
      durationMs: 1234,
      tokens: { input: 105, cacheRead: 20_000, cacheWrite: 3_000, output: 910 },
    });
    expect(calls[0]).toMatchObject({ command: "claude", options: { cwd: "C:/code/ledger-api", shell: false, env: { PATH: "p" } } });
    expect(fake.stdin.join("")).toBe("Explain");
  });

  it.each([
    ["the object", { size: "M" }, { structuredOutput: { size: "M" } }],
    ["a value of another shape as it is, the caller validating it", "M", { structuredOutput: "M" }],
    ["nothing when the model could not satisfy the schema", undefined, {}],
  ])("sends the run's JSON schema and gives its structured output: %s", async (_, structured, expected) => {
    // Arrange
    const fake = fakeChild();
    const { runner, calls } = runnerWith(fake);

    // Act
    const pending = runner.run({ ...input(), jsonSchema: { type: "object" } });
    await flush();
    out(fake).write(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "Texte", structured_output: structured, duration_ms: 10 }));
    fake.child.emit("close", 0);

    // Assert
    await expect(pending).resolves.toEqual({ answer: "Texte", model: "sonnet", durationMs: 10, tokens: null, ...expected });
    expect(calls[0]?.args).toContain('{"type":"object"}');
  });

  it("keeps no tokens when the result gives no usage", async () => {
    // Arrange
    const fake = fakeChild();
    const { runner } = runnerWith(fake);

    // Act
    const pending = runner.run(input());
    await flush();
    out(fake).write(JSON.stringify({ type: "result", is_error: false, result: "Réponse", duration_ms: 10 }));
    fake.child.emit("close", 0);

    // Assert
    await expect(pending).resolves.toMatchObject({ answer: "Réponse", tokens: null });
  });

  it("fails with missing-binary when the executable is not found", async () => {
    // Arrange
    const fake = fakeChild();
    const { runner } = runnerWith(fake);

    // Act
    const pending = runner.run(input());
    fake.child.emit("error", Object.assign(new Error("spawn claude ENOENT"), { code: "ENOENT" }));

    // Assert
    await expect(pending).rejects.toMatchObject({ code: "missing-binary" });
  });

  it("fails with its error output on a non-zero exit", async () => {
    // Arrange
    const fake = fakeChild();
    const { runner } = runnerWith(fake);

    // Act
    const pending = runner.run(input());
    await flush();
    err(fake).write("Not logged in");
    await flush();
    fake.child.emit("close", 1);

    // Assert
    await expect(pending).rejects.toEqual(new RunError("run-failed", "Not logged in"));
  });

  it("keeps the result's words when an API error exits non-zero", async () => {
    // Arrange
    const fake = fakeChild();
    const { runner } = runnerWith(fake);

    // Act
    const pending = runner.run(input());
    await flush();
    out(fake).write(JSON.stringify({ is_error: true, result: "API Error: 401 invalid key" }));
    await flush();
    fake.child.emit("close", 1);

    // Assert
    await expect(pending).rejects.toMatchObject({ code: "run-failed", detail: "API Error: 401 invalid key" });
  });

  it("fails with the result's text when Claude Code reports an error", async () => {
    // Arrange
    const fake = fakeChild();
    const { runner } = runnerWith(fake);

    // Act
    const pending = runner.run(input());
    await flush();
    out(fake).write(JSON.stringify({ is_error: true, result: "API Error: 529" }));
    fake.child.emit("close", 0);

    // Assert
    await expect(pending).rejects.toMatchObject({ code: "run-failed", detail: "API Error: 529" });
  });

  it("kills the process when the run is aborted", async () => {
    // Arrange
    const fake = fakeChild();
    const { runner } = runnerWith(fake);
    const controller = new AbortController();

    // Act
    const pending = runner.run(input(controller.signal));
    controller.abort("timeout");
    let isSettled = false;
    void pending.catch(() => (isSettled = true));
    await flush();
    const isSettledBeforeClose = isSettled;
    fake.child.emit("close", null);

    // Assert
    await expect(pending).rejects.toBeInstanceOf(RunError);
    expect(fake.isKilled()).toBe(true);
    expect(isSettledBeforeClose).toBe(false);
  });
});
