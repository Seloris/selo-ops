import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Database } from "../db/client.js";
import { discussionPromptOf } from "../features/question-sheets/question-sheets.discussions.prompt.js";
import type { SheetMessage } from "../features/question-sheets/question-sheets.discussions.table.js";
import { mergeUpdate, type PointInput } from "../features/question-sheets/question-sheets.points.js";
import { createQuestionSheetRepository } from "../features/question-sheets/question-sheets.repository.js";
import type { QuestionSheet, SheetPoint } from "../features/question-sheets/question-sheets.table.js";
import type { SessionFile } from "../features/sessions/sessions.export.js";

// sessions-live FR-166 to FR-174: an open sheet with a point of each kind and two discussions, a closed one, one whose first reply is unreadable,
// and a dev agent's that gathers a sub-session's questions; a made-up bakery's texts.

const MAIN = "7c2f9d10-4b6e-4a83-95d1-0e8b3a7f6c20";
const APART = "e15a8b47-d3c9-4f72-8b06-92f4c7d1a530";

const point = (number: string, title: string, context: string, proposal: string | null, source: { id: string; name: string } | null = null): PointInput => ({
  number, title, context, proposal, sourceSessionId: source?.id ?? null, sourceSessionName: source?.name ?? null,
});

const HOURS = point("D1", "Horaires de retrait", "La boutique ouvre à 6 h 30 ; le site ne propose rien avant 8 h, et certains clients arrivent avant que le pain soit prêt.", "Retrait de 7 h à 19 h, par tranches de 30 minutes.");
const REGULARS = point("D2", "Remise des habitués", "Une case sur le client et sur son entreprise.", "Il faut la case **et** une carte de fidélité, donnée en boutique.");
const PACKAGING = point("D3", "Emballage des gâteaux fragiles", "Trois gâteaux s’abîment pendant la livraison.", "Une boîte rigide, sans supplément.");
const CATALOGUE = point("D4", "Produits affichés", "En vente et retirés de la vente.", "Seul ce que le fournil prépare le jour même est affiché.");
const SEASONAL = point("Q1", "Faut-il afficher les 12 recettes de saison ?", "12 recettes ne se vendent qu’une partie de l’année. 80 commandes sont déjà passées dessus.", "Non, ne pas les afficher.");
const CODES = point("Q2", "Quel format pour le code des produits ?", "La caisse écrit `PAIN7`. L’ancien site écrivait `BOUL-7-PAIN-SEIGLE`.", "Vérifier si ce code est utilisé ailleurs avant de choisir.");
const TOWNS = point("Q3", "Comment livrer les communes de Valbrune et Orsigny ?", "La tournée du matin ne dessert que le centre.", null);

export async function seedQuestionSheets(db: Database, now: number, folders: { opsDir: string; claudeProjectsDir: string }, ids: { open: string; closed: string; unreadable: string; devAgent: string; child: { id: string; name: string } }): Promise<void> {
  const sheets = createQuestionSheetRepository(db);
  const ago = (minutes: number) => new Date(now - minutes * 60_000);
  const seed = async (sessionId: string, fields: Partial<QuestionSheet>, inputs: PointInput[], answers: Record<string, Partial<SheetPoint>> = {}) => {
    await sheets.insert({
      sessionId, id: `sheet-${sessionId}`, createdAt: ago(60), preparedAt: ago(40), closedAt: null, isWithSubSessions: false, request: null, unreadable: null, readOffset: 0, lastSend: null, ...fields,
    });
    await sheets.change(sessionId, () => mergeUpdate(sessionId, [], inputs, ago(40).toISOString()).map((p) => ({ ...p, ...answers[p.number] })));
  };
  const agreed = (minutes: number | null): Partial<SheetPoint> => ({ isAgreed: true, sent: minutes === null ? null : { isAgreed: true, text: "", at: ago(minutes).toISOString() } });

  await seed(ids.open, { preparedAt: ago(5), lastSend: { count: 2, openCount: 5, at: ago(20).toISOString() } }, [HOURS, REGULARS, PACKAGING, CATALOGUE, SEASONAL, CODES, TOWNS], {
    D1: agreed(20),
    D3: agreed(null),
    D4: { isReopened: true, previous: { title: CATALOGUE.title, context: CATALOGUE.context, proposal: "Tous affichés, retirés compris.", at: ago(5).toISOString(), status: "validated" } },
    Q2: { text: "Garder PAIN7 si rien d’autre ne lit l’ancien code.", sent: { isAgreed: false, text: "Garder PAIN7.", at: ago(20).toISOString() } },
    Q1: { discussionId: APART },
    Q3: { isNew: true, text: "Les communes à moins de 10 km.", discussionId: MAIN },
  });
  // `question-sheet` BR-10, BR-11: « Fiche », its conclusion beside a text of the person's, and one opened apart, its own waiting too.
  const discuss = async (id: string, sessionId: string, isMain: boolean, minutes: number, number: string, asked: string, reply: string, conclusion: string) => {
    const message: SheetMessage = { id: sessionId, text: asked, numbers: [number], at: ago(minutes + 1).toISOString(), isQueued: false, isSeen: true, moved: [] };
    const points = (await sheets.points(ids.open)).filter((p) => p.number === number);
    const prompt = discussionPromptOf({ discussionId: id, sessionId: ids.open, apiUrl: "http://127.0.0.1:3101", isMain, message, points, removed: [], isFirst: true });
    const block = `\`\`\`question-sheet-conclusion\n${JSON.stringify({ discussionId: id, conclusions: [{ number, text: conclusion }] })}\n\`\`\``;
    const first = `${JSON.stringify({ type: "user", timestamp: message.at, sessionId, message: { role: "user", content: prompt } })}\n`;
    const second = `${JSON.stringify({ type: "assistant", timestamp: ago(minutes).toISOString(), sessionId, message: { id: "msg_1", role: "assistant", content: [{ type: "text", text: `${reply}\n\n${block}` }] } })}\n`;
    const sessionsDir = join(folders.opsDir, "sessions");
    const parent = JSON.parse(readFileSync(join(sessionsDir, `${ids.open}.json`), "utf8")) as SessionFile;
    const dir = join(folders.claudeProjectsDir, parent.rootKey);
    mkdirSync(dir, { recursive: true });
    const transcriptPath = join(dir, `${sessionId}.jsonl`);
    writeFileSync(transcriptPath, first + second);
    const at = ago(minutes).toISOString();
    const current = { id: `${sessionId}-1`, phase: "turn-ended", since: message.at, updatedAt: at, request: prompt.slice(0, 200), trail: [] };
    writeFileSync(join(sessionsDir, `${sessionId}.json`), JSON.stringify({ ...parent, sessionId, transcriptPath, writtenAt: at, touchedFiles: [], backgroundTasks: [], current, runs: [current] }));
    const offset = Buffer.byteLength(first);
    await sheets.insertDiscussion({
      id, sheetSessionId: ids.open, isMain, sessionId, startedAt: ago(minutes + 1), endedAt: null, readOffset: offset, messages: [message], unreadable: [], told: {},
      conclusions: [{ id: `${id.slice(0, -1)}f`, number, text: conclusion, at, offset, state: "waiting", settledAt: null }],
    });
  };
  await discuss(MAIN, "4d1c7a52-93be-4f06-8a17-6c2e5b90d3a1", true, 4, "Q3", "Et les communes plus loin ?", "Le livreur revient après 11 h au-delà de 10 km : le pain du matin serait livré froid.", "Livraison jusqu’à 10 km, retrait en boutique au-delà.");
  await discuss(APART, "b86f0e39-21d7-4c5a-9e48-d07a3f6c1b25", false, 3, "Q1", "Que deviennent les 80 commandes déjà passées ?", "Elles gardent leur recette : seule la page d’achat change.", "Ne pas afficher les recettes hors saison ; les commandes passées gardent la leur.");
  await seed(ids.closed, { closedAt: ago(30), lastSend: { count: 2, openCount: 0, at: ago(31).toISOString() } }, [HOURS, SEASONAL], {
    D1: agreed(31),
    Q1: { text: "Ne pas les afficher.", sent: { isAgreed: false, text: "Ne pas les afficher.", at: ago(31).toISOString() } },
  });
  await seed(ids.unreadable, {
    preparedAt: null,
    unreadable: { reason: "Q2 : le contexte manque.", raw: '{ "number": "Q2",\n  "title": "Quel format pour le code des <b>produits</b> ?" }', at: ago(10).toISOString() },
  }, []);
  await seed(ids.devAgent, { isWithSubSessions: true }, [{ ...REGULARS, number: "D1" }, { ...CODES, number: "Q1" }, { ...TOWNS, number: "Q2", sourceSessionId: ids.child.id, sourceSessionName: ids.child.name }], { D1: agreed(null) });
}
