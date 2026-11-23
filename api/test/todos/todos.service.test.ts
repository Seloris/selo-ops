import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { QuestionRunner, RunInput, RunResult } from "../../src/features/questions/questions.runner.js";
import { itemsOf, readTodos } from "../../src/features/todos/todos.file.js";
import { parseEstimate } from "../../src/features/todos/todos.estimate.js";
import { createTodoService } from "../../src/features/todos/todos.service.js";
import { createTestClock } from "../setup.js";

// `todo` BR-02, BR-03: the size of a new item, from one headless run the test settles by hand (never the real `claude`).

const result = (answer: string): RunResult => ({ answer, model: "haiku", durationMs: 10, tokens: null });

describe("parseEstimate", () => {
  it("reads the JSON answer, fenced or not, and nothing out of the scale", () => {
    expect(parseEstimate('{"size":"M","weekly":2,"fiveHour":30}')).toEqual({ size: "M", weeklyPercent: 2, fiveHourPercent: 30 });
    expect(parseEstimate('```json\n{"size": "XL", "weekly": 15, "fiveHour": 300}\n```')).toEqual({ size: "XL", weeklyPercent: 15, fiveHourPercent: 300 });
    expect(parseEstimate('{"size":"XXL","weekly":2,"fiveHour":30}')).toBeNull();
    expect(parseEstimate('{"size":"S","weekly":1}')).toBeNull();
    expect(parseEstimate('{"size":"S","duration":"30 min"}')).toBeNull();
    expect(parseEstimate("Une heure environ.")).toBeNull();
  });

  it("keeps one decimal, and refuses a share of zero, a weekly share over 100 % or a 5-hour one over 1000 % (BR-02)", () => {
    expect(parseEstimate('{"size":"S","weekly":0.25,"fiveHour":4.04}')).toEqual({ size: "S", weeklyPercent: 0.3, fiveHourPercent: 4 });
    expect(parseEstimate('{"size":"S","weekly":0.01,"fiveHour":1}')).toEqual({ size: "S", weeklyPercent: 0.1, fiveHourPercent: 1 });
    expect(parseEstimate('{"size":"S","weekly":0,"fiveHour":5}')).toBeNull();
    expect(parseEstimate('{"size":"XL","weekly":120,"fiveHour":500}')).toBeNull();
    expect(parseEstimate('{"size":"XL","weekly":40,"fiveHour":1200}')).toBeNull();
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
      devAgents: { handOff: () => Promise.resolve({ devAgentId: "dev", isHeld: false }) },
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
    runs[0]?.resolve(result('{"size":"M","weekly":2,"fiveHour":30}'));

    // Assert
    expect(added.isEstimating).toBe(true);
    expect(during?.isEstimating).toBe(true);
    expect(runs[0]?.input.prompt).toContain("Filtre");
    expect(runs[0]?.input.prompt).toContain("Par branche");
    expect(runs[0]?.input.prompt).toContain("weekly");
    expect(runs[0]?.input.prompt).toContain("5-hour");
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
    runs[0]?.resolve(result('{"size":"XXL","weekly":2,"fiveHour":30}'));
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
    runs[0]?.resolve(result('{"size":"S","weekly":1,"fiveHour":10}'));

    // Assert
    expect(chosen).toMatchObject({ size: "L", weeklyPercent: null, fiveHourPercent: null, duration: null, isSizeChosen: true });
    await vi.waitFor(() => expect(todos.list("p").items[0]?.isEstimating).toBe(false));
    expect(onDisk()[0]).toMatchObject({ size: "L", isSizeChosen: true });
  });

  it("keeps the shares already estimated when the person chooses a size (BR-03)", async () => {
    // Arrange
    const todos = service();
    const added = todos.add("p", { title: "Filtre" });
    runs[0]?.resolve(result('{"size":"M","weekly":2,"fiveHour":30}'));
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
          return Promise.resolve({ devAgentId: "dev", isHeld: false });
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
