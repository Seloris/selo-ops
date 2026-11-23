import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AppError, ConflictError, NotFoundError } from "../../shared/errors.js";
import type { Clock } from "../../shared/clock.js";
import { ideaLinesOf, withIdea } from "../projects/projects.landings.js";
import type { Idea } from "../projects/projects.schema.js";
import type { ProjectService } from "../projects/projects.service.js";
import { IDEAS_FILE } from "../projects/projects.service.js";
import type { QuestionRunner } from "../questions/questions.runner.js";
import type { DevAgentWork } from "../sessions/sessions.schema.js";
import { appended, itemsOf, readTodos, withItem, withoutItem, writeAtomically, writeTodos, type TodoDoc, type TodoItem } from "./todos.file.js";
import { ESTIMATE_TIMEOUT_MS, estimatePromptOf, parseEstimate } from "./todos.estimate.js";
import type { IdeaInput, IdeaToConvert, LaunchedTodo, TodoInput, TodoItemView, TodoPatch } from "./todos.schema.js";

const TITLE_CUT = 80;
// `project` BR-09: the ideas file's whole-app scope.
const IDEA_SCOPE = "app";

// BR-05: an idea with no title takes its text, cut at a word before 80 characters.
function titleOfIdea(idea: IdeaToConvert): string {
  if (idea.title !== null && idea.title.trim() !== "") return idea.title.trim().slice(0, 200);
  const text = idea.text.trim();
  return text === "" ? `Idée du ${idea.date}` : cutTitle(text);
}

// `project` BR-09, `todo` BR-05: a text of more than 80 characters cut at a word before them.
function cutTitle(text: string): string {
  if (text.length <= TITLE_CUT) return text;
  const cut = text.slice(0, TITLE_CUT - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > TITLE_CUT / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

export function createTodoService({
  projects,
  runner,
  devAgents,
  clock,
  estimateRuns,
  estimateTimeoutMs = ESTIMATE_TIMEOUT_MS,
}: {
  projects: Pick<ProjectService, "rootOf">;
  // `todo` BR-02: Claude Code on Haiku with no tool in the server, a fake in the tests and the demo.
  runner: QuestionRunner;
  devAgents: { handOff(projectId: string, input: DevAgentWork): Promise<{ devAgentId: string; isHeld: boolean }> };
  clock: Clock;
  // The session ids of the estimates running, so that Sessions live never lists their process as a session outside selo.
  estimateRuns: Set<string>;
  estimateTimeoutMs?: number;
}) {
  // shortcut: in memory, so an estimate cut by a restart reads « Taille ? » at once; enough for one API process.
  const estimating = new Set<string>();
  const launching = new Set<string>();
  const keyOf = (root: string, id: string) => `${root}\u0000${id}`;
  const view = (root: string, item: TodoItem): TodoItemView => ({ ...item, isEstimating: estimating.has(keyOf(root, item.id)) });
  // Read again before each write, read and write in one synchronous step: an edit made meanwhile by hand or by an agent,
  // or by another request, is kept.
  const update = (root: string, change: (doc: TodoDoc) => TodoDoc) => {
    const doc = readTodos(root);
    const next = change(doc);
    if (next !== doc) writeTodos(root, next);
  };
  const find = (root: string, id: string): TodoItem => {
    const item = itemsOf(readTodos(root)).find((i) => i.id === id);
    if (item === undefined) throw new NotFoundError("To-do item", id);
    return item;
  };
  const replace = (root: string, item: TodoItem) => update(root, (doc) => (itemsOf(doc).some((i) => i.id === item.id) ? withItem(doc, item) : doc));

  // BR-02, BR-03: outside the project (no CLAUDE.md read), written by id once it answers, unless the person chose a size.
  const estimate = async (root: string, item: TodoItem): Promise<void> => {
    const key = keyOf(root, item.id);
    const sessionId = randomUUID();
    estimating.add(key);
    estimateRuns.add(sessionId);
    try {
      const { answer } = await runner.run({ cwd: tmpdir(), prompt: estimatePromptOf(item.title, item.description), sessionId, signal: AbortSignal.timeout(estimateTimeoutMs) });
      const estimated = parseEstimate(answer);
      if (estimated === null) return;
      update(root, (doc) => {
        const current = itemsOf(doc).find((i) => i.id === item.id);
        return current === undefined || current.isSizeChosen ? doc : withItem(doc, { ...current, ...estimated, duration: null, isSizeChosen: false });
      });
    } catch (error) {
      console.error(`todo ${item.id} not estimated:`, error instanceof Error ? error.message : error);
    } finally {
      estimating.delete(key);
      estimateRuns.delete(sessionId);
    }
  };

  const addTo = (root: string, input: { title: string; description: string | null }): TodoItemView => {
    const item: TodoItem = { id: randomBytes(4).toString("hex"), title: input.title, description: input.description, size: null, weeklyPercent: null, fiveHourPercent: null, duration: null, isSizeChosen: false, launchedOn: null };
    update(root, (doc) => appended(doc, item));
    void estimate(root, item);
    return view(root, item);
  };

  // No file reads as empty: no idea to convert, a file to create. Any other failure refuses: an empty read would overwrite the ideas.
  const ideasText = (file: string): string => {
    try {
      return readFileSync(file, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
      throw new AppError(503, "ideas_unreadable", `${IDEAS_FILE} cannot be read: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  return {
    list: (projectId: string): { items: TodoItemView[] } => {
      const root = projects.rootOf(projectId);
      return { items: itemsOf(readTodos(root)).map((i) => view(root, i)) };
    },

    // `workbench` FR-20.
    add: (projectId: string, input: TodoInput): TodoItemView => addTo(projects.rootOf(projectId), { title: input.title, description: input.description || null }),

    // `workbench` FR-21; BR-02: an edit never estimates again; BR-03: a chosen size keeps the shares already estimated.
    update: (projectId: string, id: string, patch: TodoPatch): TodoItemView => {
      const root = projects.rootOf(projectId);
      const current = find(root, id);
      const next: TodoItem = {
        ...current,
        ...(patch.title === undefined ? {} : { title: patch.title }),
        ...(patch.description === undefined ? {} : { description: patch.description || null }),
        ...(patch.size === undefined ? {} : { size: patch.size, isSizeChosen: true }),
      };
      replace(root, next);
      return view(root, next);
    },

    remove: (projectId: string, id: string): void => {
      const root = projects.rootOf(projectId);
      find(root, id);
      update(root, (doc) => withoutItem(doc, id));
    },

    // BR-04: handed once, then the day recorded; a launch in flight counts as launched; `isHeld` from the hand-off.
    launch: async (projectId: string, id: string): Promise<LaunchedTodo> => {
      const root = projects.rootOf(projectId);
      const item = find(root, id);
      const key = keyOf(root, id);
      if (item.launchedOn !== null || launching.has(key)) throw new ConflictError("already_launched", `To-do item ${id} was already handed to the dev agent`);
      launching.add(key);
      try {
        const origin = { kind: "todo" as const, key: id };
        const { isHeld } = await devAgents.handOff(projectId, item.description === null ? { request: item.title, origin } : { title: item.title, request: item.description, origin });
        const launchedOn = clock.now().toISOString().slice(0, 10);
        try {
          update(root, (doc) => {
            const current = itemsOf(doc).find((i) => i.id === id);
            return current === undefined ? doc : withItem(doc, { ...current, launchedOn });
          });
        } catch (error) {
          // The dev agent has it already: a refusal now would invite a second hand-off (BR-04).
          console.error(`todo ${id} launch not recorded:`, error instanceof Error ? error.message : error);
        }
        return { ...view(root, { ...item, launchedOn }), isHeld };
      } finally {
        launching.delete(key);
      }
    },

    // BR-04: the items whose event was dropped unsent (their dev agent archived or forgotten) read not launched again; a
    // project or an item gone is skipped.
    release: (items: { projectId: string; key: string }[]): void => {
      for (const { projectId, key } of items) {
        try {
          update(projects.rootOf(projectId), (doc) => {
            const current = itemsOf(doc).find((i) => i.id === key);
            return current === undefined || current.launchedOn === null ? doc : withItem(doc, { ...current, launchedOn: null });
          });
        } catch (error) {
          console.error(`todo ${key} not released:`, error instanceof Error ? error.message : error);
        }
      }
    },

    // BR-05: the item written first, then the idea's line removed, so that a failure duplicates the idea, never loses it.
    convertIdea: (projectId: string, idea: IdeaToConvert): TodoItemView => {
      const root = projects.rootOf(projectId);
      const file = join(root, IDEAS_FILE);
      const text = ideasText(file);
      const line = ideaLinesOf(text).find(({ idea: i }) => i.scope === idea.scope && i.date === idea.date && i.title === idea.title && i.text === idea.text);
      if (line === undefined) throw new NotFoundError("Idea", `${idea.date} ${idea.title ?? idea.text}`);
      const item = addTo(root, { title: titleOfIdea(idea), description: idea.text.trim() || null });
      const lines = text.split("\n");
      lines.splice(line.index, 1);
      writeAtomically(file, lines.join("\n"), "idea_remove_failed");
      return item;
    },

    // `project` BR-09: one line under `## app`, read and written in one synchronous step; given back as a read gives it.
    appendIdea: (projectId: string, input: IdeaInput): Idea => {
      const file = join(projects.rootOf(projectId), IDEAS_FILE);
      const text = input.text.replace(/\s*[\r\n]+\s*/g, " ");
      const date = clock.now().toISOString().slice(0, 10);
      const line = text.length <= TITLE_CUT ? `- ${date} — ${text}` : `- ${date} — **${cutTitle(text)}:** ${text}`;
      writeAtomically(file, withIdea(ideasText(file), IDEA_SCOPE, line), "idea_write_failed");
      const parsed = ideaLinesOf(`## ${IDEA_SCOPE}\n${line}`)[0]?.idea;
      return parsed ?? { scope: IDEA_SCOPE, date, title: null, text };
    },
  };
}

export type TodoService = ReturnType<typeof createTodoService>;
