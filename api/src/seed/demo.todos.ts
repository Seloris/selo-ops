import { RunError, type QuestionRunner } from "../features/questions/questions.runner.js";
import { intakePromptOf } from "../features/tickets/tickets.intake.js";
import { demoListAnswerOf } from "./demo.guided.js";
import { appended, readTodos, writeTodos, type TodoItem } from "../features/todos/todos.file.js";

// The demo never starts Claude Code: its estimator answers a fixed size after 2 s, long enough to show « Estimation… ».
const DEMO_ESTIMATE_DELAY_MS = 2000;
const INTAKE_MARK = intakePromptOf("").slice(0, 40);
const DEMO_INTAKE_TOKENS = { input: 9, cacheRead: 12_480, cacheWrite: 3_215, output: 286 };
const DEMO_SUGGESTION = {
  type: "bug",
  reason: "Un comportement observé différent de l’attendu.",
  title: "Le compteur de bugs reste à 0 après un retour bug",
  fields: {
    steps: ["1. Ouvrir une session terminée dans Sessions live.", "2. « Faire un retour » › « Bug », écrire le retour, envoyer.", "3. Regarder la pastille du bug-monitor."].join("\n"),
    expected: "La pastille passe à 1.", observed: "Elle reste à 0 jusqu’au rechargement de la page.", where: "Sessions live · ligne du bug-monitor" },
};
const DEMO_SIZE = { size: "M", weekly: 0.7, fiveHour: 30 };

export function createDemoEstimator(delayMs = DEMO_ESTIMATE_DELAY_MS): QuestionRunner {
  return {
    run: ({ signal, prompt }) =>
      new Promise((resolve, reject) => {
        const onAbort = () => {
          clearTimeout(timer);
          reject(new RunError("run-failed", "stopped"));
        };
        const timer = setTimeout(() => {
          signal.removeEventListener("abort", onAbort);
          // `ticket` BR-03: Auto's suggestion, always a bug with its fiche, as the validated mockup shows it.
          const isIntake = prompt.startsWith(INTAKE_MARK);
          resolve({ answer: "", structuredOutput: isIntake ? DEMO_SUGGESTION : (demoListAnswerOf(prompt) ?? DEMO_SIZE), model: "claude-haiku-4-5", durationMs: delayMs, tokens: isIntake ? DEMO_INTAKE_TOKENS : null });
        }, delayMs);
        signal.addEventListener("abort", onAbort, { once: true });
      }),
  };
}

const ITEMS: TodoItem[] = [
  { id: "d3m0a001", title: "Filtrer la liste par branche", description: "Un sélecteur de branche au-dessus de la liste.", size: "M", weeklyPercent: 0.7, fiveHourPercent: 30, duration: null, isSizeChosen: false, launchedOn: null },
  // An item sized before the quota shares: its duration stays, shown as it is.
  { id: "d3m0a002", title: "Exporter les statistiques en CSV", description: null, size: "L", weeklyPercent: null, fiveHourPercent: null, duration: "~1 j", isSizeChosen: true, launchedOn: "2026-10-20" },
  { id: "d3m0a003", title: "Revoir les libellés des erreurs", description: "Certains messages restent en anglais.", size: null, weeklyPercent: null, fiveHourPercent: null, duration: null, isSizeChosen: false, launchedOn: null },
];

// `todo` BR-01: every demo project's `.planning/todo.md`.
export function seedTodos(root: string): void {
  writeTodos(root, ITEMS.reduce(appended, readTodos(root)));
}
