import { RunError, type QuestionRunner } from "../features/questions/questions.runner.js";
import { appended, readTodos, writeTodos, type TodoItem } from "../features/todos/todos.file.js";

// The demo never starts Claude Code: its estimator answers a fixed size after 2 s, long enough to show « Estimation… ».
const DEMO_ESTIMATE_DELAY_MS = 2000;

export function createDemoEstimator(delayMs = DEMO_ESTIMATE_DELAY_MS): QuestionRunner {
  return {
    run: ({ signal }) =>
      new Promise((resolve, reject) => {
        const onAbort = () => {
          clearTimeout(timer);
          reject(new RunError("run-failed", "stopped"));
        };
        const timer = setTimeout(() => {
          signal.removeEventListener("abort", onAbort);
          resolve({ answer: '{"size":"M","duration":"3 h"}', model: "claude-haiku-4-5", durationMs: delayMs, tokens: null });
        }, delayMs);
        signal.addEventListener("abort", onAbort, { once: true });
      }),
  };
}

const ITEMS: TodoItem[] = [
  { id: "d3m0a001", title: "Filtrer la liste par branche", description: "Un sélecteur de branche au-dessus de la liste.", size: "M", duration: "3 h", isSizeChosen: false, launchedOn: null },
  { id: "d3m0a002", title: "Exporter les statistiques en CSV", description: null, size: "L", duration: "~1 j", isSizeChosen: true, launchedOn: "2026-10-20" },
  { id: "d3m0a003", title: "Revoir les libellés des erreurs", description: "Certains messages restent en anglais.", size: null, duration: null, isSizeChosen: false, launchedOn: null },
];

// `todo` BR-01: every demo project's `.planning/todo.md`.
export function seedTodos(root: string): void {
  writeTodos(root, ITEMS.reduce(appended, readTodos(root)));
}
