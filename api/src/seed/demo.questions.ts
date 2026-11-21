import { randomUUID } from "node:crypto";
import type { Database } from "../db/client.js";
import { createQuestionRepository } from "../features/questions/questions.repository.js";
import type { Proposal } from "../features/questions/questions.schema.js";
import type { Question } from "../features/questions/questions.table.js";

// The demo never starts Claude Code: its questions are seeded, answered by ledger-api's researcher (asleep), which the
// demo never wakes (the CLI mode is off).
const DEMO_MODEL = "claude-sonnet-5-5";
interface Tokens {
  input: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
}
const columnsOf = (tokens: Tokens | null) => ({
  inputTokens: tokens?.input ?? null,
  cacheReadTokens: tokens?.cacheRead ?? null,
  cacheWriteTokens: tokens?.cacheWrite ?? null,
  outputTokens: tokens?.output ?? null,
});

// `researcher` BR-04: two proposals waiting, and one settled of each outcome a project other than Selo Ops gives.
const proposal = (kind: Proposal["kind"], title: string, text: string, settled: Pick<Proposal, "status" | "settledAt"> = { status: "waiting", settledAt: null }): Proposal => ({ kind, title, text, bugId: null, ...settled });

// The questions the browser tests read: an answered and a failed one on a blueprint, an answered one on all the specs, and
// an answered one on the project kept without its tokens; the project's researcher's proposals under two of them.
export async function seedQuestions(db: Database, now: number, projectId: string, researcherId: string): Promise<void> {
  const repo = createQuestionRepository(db);
  const at = (secondsAgo: number) => new Date(now - secondsAgo * 1000);
  const settled = (status: "accepted" | "refused", secondsAgo: number) => ({ status, settledAt: at(secondsAgo).toISOString() });
  const base = {
    projectId, error: null, errorDetail: null, preset: null, text: null, answer: null, model: null, durationMs: null, ...columnsOf(null),
    runSessionId: null, isResearch: false, agentSessionId: researcherId, sentFromRunId: null, startedAt: null, proposals: [],
  };
  const rows: Question[] = [
    {
      ...base, id: randomUUID(), targetKind: "blueprint", path: ".planning/blueprints/2026-10-20-monthly-balance.md",
      preset: "explain", state: "answered", model: DEMO_MODEL, durationMs: 41_000, askedAt: at(3 * 3600), answeredAt: at(3 * 3600 - 41),
      ...columnsOf({ input: 9, cacheRead: 27_300, cacheWrite: 4_210, output: 640 }),
      answer: "Ce blueprint ajoute un **solde mensuel par compte** : solde d'ouverture, débits, crédits, solde de clôture. Il se construit en deux étapes, `api` puis `web`, et garde la TVA arrondie par ligne (`invoice` BR-04).",
    },
    {
      ...base, id: randomUUID(), targetKind: "specs", path: null,
      text: "Quelles règles se contredisent entre les specs ?", state: "answered", model: DEMO_MODEL, durationMs: 96_000, askedAt: at(4 * 3600), answeredAt: at(4 * 3600 - 96),
      ...columnsOf({ input: 31, cacheRead: 152_800, cacheWrite: 21_400, output: 1_730 }),
      answer: "Aucune contradiction franche. Un point à surveiller : **`invoice` BR-04** arrondit la TVA par ligne, alors que la page **monthly-balance** totalise les montants avant d'arrondir.",
      proposals: [
        proposal("development", "Arrondir la TVA du solde mensuel par ligne", "Aligner monthly-balance sur `invoice` BR-04 : arrondir la TVA de chaque ligne avant de totaliser."),
        proposal("idea", "Signaler les arrondis divergents", "Afficher un avertissement quand deux pages arrondissent la même somme différemment."),
        proposal("development", "Tester le total TVA de bout en bout", "Ajouter un test qui compare le total de la facture et celui du solde mensuel.", settled("accepted", 3 * 3600)),
      ],
    },
    {
      ...base, id: randomUUID(), targetKind: "blueprint", path: ".planning/blueprints/2026-10-20-monthly-balance.md",
      text: "Pourquoi deux étapes et pas une seule ?", state: "failed", error: "timeout", askedAt: at(2 * 3600), answeredAt: at(2 * 3600 - 900),
    },
    {
      ...base, id: randomUUID(), targetKind: "project", path: null,
      text: "Quelles pages restent sans spec ?", state: "answered", model: DEMO_MODEL, durationMs: 73_000, askedAt: at(5 * 3600), answeredAt: at(5 * 3600 - 73),
      answer: "Toutes les pages ont une spec. **Monthly balance** vient d'être amorcée (`docs(balance): bootstrap spec`) et ne compte qu'une exigence.",
      proposals: [
        proposal("idea", "Compléter la spec du solde mensuel", "Décrire ses zones restantes : filtres, export et totaux.", settled("accepted", 4 * 3600)),
        proposal("development", "Supprimer la page « Brouillons »", "Elle n'est plus liée depuis le menu.", settled("refused", 4 * 3600)),
      ],
    },
  ];
  for (const row of rows) await repo.insert(row);
}
