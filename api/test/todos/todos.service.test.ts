import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { QuestionRunner, RunInput, RunResult } from "../../src/features/questions/questions.runner.js";
import { itemsOf, readTodos } from "../../src/features/todos/todos.file.js";
import { ESTIMATE_JSON_SCHEMA, estimatePromptOf, parseEstimate } from "../../src/features/todos/todos.estimate.js";
import { createTodoService } from "../../src/features/todos/todos.service.js";
import { createTestClock } from "../setup.js";

// `todo` BR-02, BR-03: the size of a new item, from one headless run the test settles by hand (never the real `claude`).

const result = (structuredOutput: unknown): RunResult => ({ answer: "", structuredOutput, model: "haiku", durationMs: 10, tokens: null });

describe("parseEstimate", () => {
  it("reads the structured output, and nothing out of the scale", () => {
    expect(parseEstimate({ size: "M", weekly: 2, fiveHour: 30 })).toEqual({ size: "M", weeklyPercent: 2, fiveHourPercent: 30 });
    expect(parseEstimate({ size: "XL", weekly: 15, fiveHour: 300 })).toEqual({ size: "XL", weeklyPercent: 15, fiveHourPercent: 300 });
    expect(parseEstimate({ size: "XXL", weekly: 2, fiveHour: 30 })).toBeNull();
    expect(parseEstimate({ size: "S", weekly: 1 })).toBeNull();
    expect(parseEstimate({ size: "S", duration: "30 min" })).toBeNull();
    expect(parseEstimate("Une heure environ.")).toBeNull();
    expect(parseEstimate('{"size":"M","weekly":2,"fiveHour":30}')).toBeNull();
    expect(parseEstimate(undefined)).toBeNull();
  });

  it("keeps one decimal, and refuses a share of zero, a weekly share over 100 % or a 5-hour one over 1000 % (BR-02)", () => {
    expect(parseEstimate({ size: "S", weekly: 0.25, fiveHour: 4.04 })).toEqual({ size: "S", weeklyPercent: 0.3, fiveHourPercent: 4 });
    expect(parseEstimate({ size: "S", weekly: 0.01, fiveHour: 1 })).toEqual({ size: "S", weeklyPercent: 0.1, fiveHourPercent: 1 });
    expect(parseEstimate({ size: "S", weekly: 0, fiveHour: 5 })).toBeNull();
    expect(parseEstimate({ size: "XL", weekly: 120, fiveHour: 500 })).toBeNull();
    expect(parseEstimate({ size: "XL", weekly: 40, fiveHour: 1200 })).toBeNull();
  });
});

describe("ESTIMATE_JSON_SCHEMA", () => {
  it("asks for the scale and its bounds, with no `$schema` key, which the CLI refuses", () => {
    expect(ESTIMATE_JSON_SCHEMA).toEqual({
      type: "object",
      properties: { size: { type: "string", enum: ["S", "M", "L", "XL"] }, weekly: { type: "number", exclusiveMinimum: 0, maximum: 100 }, fiveHour: { type: "number", exclusiveMinimum: 0, maximum: 1000 } },
      required: ["size", "weekly", "fiveHour"],
    });
  });
});

describe("estimatePromptOf", () => {
  it("gives the sizes as agents' working time and the shares of the guide (BR-02)", () => {
    const prompt = estimatePromptOf("Filtre", null);
    expect(prompt).toContain("S under 15 minutes, M 15 to 30 minutes, L 30 minutes to an hour, XL over an hour");
    expect(prompt).toContain("S about 0.4 % weekly and 10 % 5-hour, M about 0.7 % and 30 %, L about 1.3 % and 100 %, XL 2 % or more and 200 % or more");
  });
});

describe("todo estimate", () => {
  let root: string;
  let runs: { input: RunInput; resolve: (r: RunResult) => void; reject: (e: unknown) => void }[];
  const runner: QuestionRunner = {
    run: (input) =>
      new Promise((resolve, reject) => {
        runs.push({ input, resolve, reject });
        input.signal.addEventListener("abort", () => reject(new Error("aborted")));
      }),
  };
  const estimateRuns = new Set<string>();
  const service = (estimateTimeoutMs = 60_000) =>
    createTodoService({
      projects: { rootOf: () => root },
      runner,
      devAgents: { handOff: () => Promise.resolve({ devAgentId: "dev" }) },
      clock: createTestClock(),
      estimateRuns,
      estimateTimeoutMs,
    });
  const onDisk = () => itemsOf(readTodos(root));

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "selo-ops-todo-"));
    runs = [];
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("asks Haiku with the title and description outside the project, and writes the size it answers as estimated", async () => {
    // Arrange
    const todos = service();

    // Act
    const added = todos.add("p", { title: "Filtre", description: "Par branche" });
    const during = todos.list("p").items[0];
    runs[0]?.resolve(result({ size: "M", weekly: 2, fiveHour: 30 }));

    // Assert
    expect(added.isEstimating).toBe(true);
    expect(during?.isEstimating).toBe(true);
    expect(runs[0]?.input.prompt).toContain("Filtre");
    expect(runs[0]?.input.prompt).toContain("Par branche");
    expect(runs[0]?.input.prompt).toContain("weekly");
    expect(runs[0]?.input.prompt).toContain("5-hour");
    expect(runs[0]?.input.jsonSchema).toBe(ESTIMATE_JSON_SCHEMA);
    expect(runs[0]?.input.cwd).not.toBe(root);
    expect(estimateRuns.has(runs[0]?.input.sessionId ?? "")).toBe(true);
    await vi.waitFor(() => expect(onDisk()[0]).toMatchObject({ size: "M", weeklyPercent: 2, fiveHourPercent: 30, duration: null, isSizeChosen: false }));
    expect(todos.list("p").items[0]?.isEstimating).toBe(false);
    expect(estimateRuns.size).toBe(0);
  });

  it("leaves no size for an answer out of the scale, a failed run or one past the time limit", async () => {
    // Arrange
    const todos = service(20);

    // Act
    todos.add("p", { title: "Un" });
    todos.add("p", { title: "Deux" });
    todos.add("p", { title: "Trois" });
    runs[0]?.resolve(result({ size: "XXL", weekly: 2, fiveHour: 30 }));
    runs[1]?.reject(new Error("run-failed"));

    // Assert
    await vi.waitFor(() => expect(todos.list("p").items.every((i) => !i.isEstimating)).toBe(true));
    expect(onDisk().map((i) => i.size)).toEqual([null, null, null]);
  });

  it("never replaces a size the person chose with an estimate that arrives later", async () => {
    // Arrange
    const todos = service();
    const added = todos.add("p", { title: "Filtre" });

    // Act
    const chosen = todos.update("p", added.id, { size: "L" });
    runs[0]?.resolve(result({ size: "S", weekly: 1, fiveHour: 10 }));

    // Assert
    expect(chosen).toMatchObject({ size: "L", weeklyPercent: null, fiveHourPercent: null, duration: null, isSizeChosen: true });
    await vi.waitFor(() => expect(todos.list("p").items[0]?.isEstimating).toBe(false));
    expect(onDisk()[0]).toMatchObject({ size: "L", isSizeChosen: true });
  });

  it("keeps the shares already estimated when the person chooses a size (BR-03)", async () => {
    // Arrange
    const todos = service();
    const added = todos.add("p", { title: "Filtre" });
    runs[0]?.resolve(result({ size: "M", weekly: 2, fiveHour: 30 }));
    await vi.waitFor(() => expect(onDisk()[0]?.size).toBe("M"));

    // Act
    const chosen = todos.update("p", added.id, { size: "XL" });

    // Assert
    expect(chosen).toMatchObject({ size: "XL", weeklyPercent: 2, fiveHourPercent: 30, isSizeChosen: true });
    expect(onDisk()[0]).toMatchObject({ size: "XL", weeklyPercent: 2, fiveHourPercent: 30, isSizeChosen: true });
  });

  it("never estimates again on an edit", () => {
    // Arrange
    const todos = service();
    const added = todos.add("p", { title: "Filtre" });

    // Act
    todos.update("p", added.id, { title: "Filtre par branche", description: "Détail" });

    // Assert
    expect(runs).toHaveLength(1);
    expect(onDisk()[0]).toMatchObject({ title: "Filtre par branche", description: "Détail" });
  });

  it("answers the launch as made when the hand-off went but its day cannot be written (BR-04)", async () => {
    // Arrange
    const file = join(root, ".planning/todo.md");
    const todos = createTodoService({
      projects: { rootOf: () => root },
      runner,
      // The file turned into a folder once handed: the write of `- Launched:` fails.
      devAgents: {
        handOff: () => {
          rmSync(file);
          mkdirSync(file);
          return Promise.resolve({ devAgentId: "dev" });
        },
      },
      clock: createTestClock(),
      estimateRuns,
    });
    const added = todos.add("p", { title: "Filtre" });
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);

    // Act
    const launched = await todos.launch("p", added.id);

    // Assert
    expect(launched.launchedOn).not.toBeNull();
    expect(errors).toHaveBeenCalledOnce();
    errors.mockRestore();
  });
});

// `project` BR-08: a research's accepted idea (`researcher` BR-04), appended under `## app`, dated the day.
describe("idea append", () => {
  let root: string;
  const LONG = "just a sentence with no title at all, long enough to be cut somewhere before its end for sure.";
  const ideas = () =>
    createTodoService({
      projects: { rootOf: () => root },
      runner: { run: () => new Promise(() => undefined) },
      devAgents: { handOff: () => Promise.resolve({ devAgentId: "dev" }) },
      clock: createTestClock(),
      estimateRuns: new Set<string>(),
    });
  const file = () => join(root, ".planning/ideas.md");
  const writeIdeas = (text: string) => {
    mkdirSync(join(root, ".planning"), { recursive: true });
    writeFileSync(file(), text);
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "selo-ops-idea-"));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("appends a short text at the end of the app section, the rest of the file and its line endings kept", () => {
    // Arrange
    writeIdeas("# Ideas\r\n\r\n## app\r\n\r\n- 2026-10-20 — **Dark theme:** a dark theme.\r\n\r\n## web\r\n\r\n- 2026-10-22 — **Other:** kept.\r\n");

    // Act
    const idea = ideas().appendIdea("p", { text: "a quick idea" });

    // Assert
    expect(idea).toEqual({ scope: "app", date: "2026-01-01", title: null, text: "a quick idea" });
    expect(readFileSync(file(), "utf8")).toBe("# Ideas\r\n\r\n## app\r\n\r\n- 2026-10-20 — **Dark theme:** a dark theme.\r\n- 2026-01-01 — a quick idea\r\n\r\n## web\r\n\r\n- 2026-10-22 — **Other:** kept.\r\n");
  });

  it("titles a long text with its cut, folds its newlines, and adds the app section at the bottom when absent", () => {
    // Arrange
    writeIdeas("# Ideas\n\n## web\n\n- 2026-10-22 — **Other:** kept.\n");

    // Act
    const idea = ideas().appendIdea("p", { text: LONG.replace("title at all, ", "title at all,\r\n\r\n") });

    // Assert
    const title = "just a sentence with no title at all, long enough to be cut somewhere before…";
    expect(idea).toEqual({ scope: "app", date: "2026-01-01", title, text: LONG });
    expect(readFileSync(file(), "utf8")).toBe(`# Ideas\n\n## web\n\n- 2026-10-22 — **Other:** kept.\n\n## app\n\n- 2026-01-01 — **${title}:** ${LONG}\n`);
  });

  it("fills an empty app section under its heading", () => {
    // Arrange
    writeIdeas("# Ideas\n\n## app\n\n## web\n");

    // Act
    ideas().appendIdea("p", { text: "second" });

    // Assert
    expect(readFileSync(file(), "utf8")).toBe("# Ideas\n\n## app\n\n- 2026-01-01 — second\n\n## web\n");
  });

  it("creates the file with its heading when absent", () => {
    // Act
    ideas().appendIdea("p", { text: "first" });

    // Assert
    expect(readFileSync(file(), "utf8")).toBe("# Ideas\n\n## app\n\n- 2026-01-01 — first\n");
  });

  it("refuses with 503 ideas_unreadable a file that exists but cannot be read, never writing over it", () => {
    // Arrange: a folder in the file's place fails the read with EISDIR, not ENOENT
    mkdirSync(file(), { recursive: true });

    // Act
    const act = () => ideas().appendIdea("p", { text: "lost?" });

    // Assert
    expect(act).toThrow(expect.objectContaining({ status: 503, code: "ideas_unreadable" }));
    expect(statSync(file()).isDirectory()).toBe(true);
  });
});
