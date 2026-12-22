import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Database } from "../db/client.js";
import { BUG_REPORT_FENCE } from "../features/launches/launches.prompt.js";
import { createQuestionRepository } from "../features/questions/questions.repository.js";
import type { Proposal } from "../features/questions/questions.schema.js";
import type { Question } from "../features/questions/questions.table.js";
import type { SessionFile } from "../features/sessions/sessions.export.js";
import type { StoredTicket } from "../features/tickets/tickets.schema.js";
import { createAppSettingsRepository } from "../features/settings/settings.repository.js";
import { TICKETS_FILE } from "../features/tickets/tickets.service.js";

// The demo never starts Claude Code: its questions are seeded, answered by a research session of ledger-api, which the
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
// an answered one on the project kept without its tokens; the proposals under two of them. `researcher` BR-11: one answered
// research of `dev`, the project with a dev agent, in its own research session, so that « Lancer un dev » goes through from
// the panel and from that session; the newest answered one of `researcherId` sent already (sessions-live FR-231).
export async function seedQuestions(db: Database, now: number, projectId: string, researcherId: string, dev: { projectId: string; researcherId: string }): Promise<void> {
  const repo = createQuestionRepository(db);
  const at = (secondsAgo: number) => new Date(now - secondsAgo * 1000);
  const settled = (status: "accepted" | "refused", secondsAgo: number) => ({ status, settledAt: at(secondsAgo).toISOString() });
  const base = {
    projectId, error: null, errorDetail: null, preset: null, text: null, answer: null, model: null, durationMs: null, ...columnsOf(null),
    runSessionId: null, isResearch: false, followsSessionId: null, agentSessionId: researcherId, sentFromRunId: null, startedAt: null, proposals: [], developedAt: null,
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
      text: "Quelles pages restent sans spec ?", state: "answered", model: DEMO_MODEL, durationMs: 73_000, askedAt: at(5400), answeredAt: at(5400 - 73), developedAt: at(3600),
      answer: "Toutes les pages ont une spec. **Monthly balance** vient d'être amorcée (`docs(balance): bootstrap spec`) et ne compte qu'une exigence.",
      proposals: [
        proposal("idea", "Compléter la spec du solde mensuel", "Décrire ses zones restantes : filtres, export et totaux.", settled("accepted", 3600)),
        proposal("development", "Supprimer la page « Brouillons »", "Elle n'est plus liée depuis le menu.", settled("refused", 3600)),
      ],
    },
    {
      ...base, projectId: dev.projectId, agentSessionId: dev.researcherId, isResearch: true, id: randomUUID(), targetKind: "project", path: null,
      text: "Comment rendre la synchronisation des tournées plus rapide ?", state: "answered", model: DEMO_MODEL, durationMs: 58_000, askedAt: at(2 * 3600), answeredAt: at(2 * 3600 - 58),
      answer: "La synchronisation relit **toutes les tournées** à chaque ouverture. Ne relire que celles modifiées depuis la dernière synchro diviserait le trafic par dix.",
      proposals: [
        proposal("development", "Synchroniser les tournées modifiées seulement", "Envoyer la date de dernière synchro et ne recevoir que les tournées changées depuis."),
        proposal("idea", "Afficher l'heure de la dernière synchro", "Montrer « Synchronisé il y a 5 min » en haut de la liste des tournées."),
      ],
    },
  ];
  for (const row of rows) await repo.insert(row);
}

const BUG_RESEARCH_TITLE = "Le tri des arrêts se perd au rafraîchissement";
// The done research's report, the same in its transcript and on its ticket.
const BUG_RESEARCH_FIELDS = {
  steps: "1. Ouvrir une tournée.\n2. Trier les arrêts par ordre de passage.\n3. Tirer pour rafraîchir.",
  expected: "Les arrêts restent dans l'ordre de passage.",
  observed: "Les arrêts reviennent à l'ordre alphabétique.",
  where: "Écran Tournée · `StopList`",
  evidence: "La session signalée trie bien au premier affichage ; `useStops` relit la liste sans son tri après le rafraîchissement.",
};

// `sessions-live` FR-152: the done bug research's transcript, its reply ending on the report its ticket was made from.
export function seedBugResearchTranscript(projectsDir: string, file: SessionFile, now: number, age: number): void {
  const at = (secondsAgo: number) => new Date(now - secondsAgo * 1000).toISOString();
  const report = { title: BUG_RESEARCH_TITLE, ...BUG_RESEARCH_FIELDS };
  const text = `Bug qualifié : ${BUG_RESEARCH_TITLE.toLowerCase()}.\n\n\`\`\`${BUG_REPORT_FENCE}\n${JSON.stringify(report, null, 2)}\n\`\`\``;
  const lines = [
    { type: "user", timestamp: at(age + 240), sessionId: file.sessionId, message: { role: "user", content: "Retour de bug sur une session de harbor-mobile." } },
    { type: "assistant", timestamp: at(age), sessionId: file.sessionId, message: { id: "msg_bug", model: file.model, role: "assistant", content: [{ type: "text", text }], stop_reason: "end_turn" } },
  ];
  const dir = join(projectsDir, file.rootKey);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${file.sessionId}.jsonl`), lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
}

// `researcher` BR-07, `ticket` BR-12: a bug reported from a session, its research done and its « Bug · Accepté » ticket
// with its links (made before tickets went to Selo Ops' own project, left where they are), beside a report whose research
// still runs, in Selo Ops' own project where its ticket goes.
// `ticket` BR-24: `orchestrated`, a dev handed to an orchestrator 25 minutes ago, with the children it started, and one
// whose orchestrator waits on the person (BR-25).
// `session` BR-91: the session of harbor-mobile's ticket #13, landed two days ago, gone from the export since.
const SYNC_DONE_MERGED = "2c4e6a80-1d3f-4b5a-8e79-d0f2a4c6e813";

export async function seedBugReports(
  db: Database,
  now: number,
  project: { id: string; root: string },
  seloOpsId: string,
  sessions: { reported: string; done: string; running: string },
  orchestrated: { orchestrator: string; children: readonly string[]; title: string; waiting: { orchestrator: string; title: string } },
  launched: { running: string; done: string; devAgent: string },
  steps: { framing: string; review: string; second: string },
): Promise<void> {
  const at = (secondsAgo: number) => new Date(now - secondsAgo * 1000);
  const report = (text: string, agentSessionId: string, askedAgo: number, answer: string | null, projectId = project.id): Question => ({
    id: randomUUID(), projectId, targetKind: "session", path: sessions.reported, preset: null, text, error: null, errorDetail: null,
    model: answer === null ? null : DEMO_MODEL, durationMs: answer === null ? null : 240_000, ...columnsOf(null), runSessionId: null, isResearch: true,
    agentSessionId, followsSessionId: null, sentFromRunId: null, startedAt: at(askedAgo), proposals: [], developedAt: null, askedAt: at(askedAgo),
    state: answer === null ? "running" : "answered", answer, answeredAt: answer === null ? null : at(askedAgo - 240),
  });
  const done = report("Le tri des arrêts revient à l'ordre alphabétique après un rafraîchissement", sessions.done, 3 * 3600, BUG_RESEARCH_TITLE);
  const repo = createQuestionRepository(db);
  await repo.insert(done);
  await repo.insert(report("La carte reste vide hors connexion", sessions.running, 120, null, seloOpsId));
  const created = at(3 * 3600 - 240).toISOString();
  const ticket: StoredTicket = {
    id: 1, type: "bug", status: "accepted", isStatusManual: false, title: done.answer ?? "",
    fields: { ...BUG_RESEARCH_FIELDS },
    estimate: null, intake: "import", rawText: done.text, suggestedType: null, source: { kind: "report", key: done.id }, createdAt: created,
    handedAt: null, sessionId: null, landed: null, researchSessionId: sessions.done, reportedSessionId: sessions.reported,
    // `ticket` BR-16: refined by its research on the person's request.
    history: [{ at: created, kind: "created", from: null, to: "accepted" }, { at: created, kind: "research", from: null, to: sessions.done }, { at: at(3 * 3600 - 600).toISOString(), kind: "edited", from: "research", to: sessions.done }],
  };
  // `ticket` BR-15: a dev handed two hours ago that no session took up, stalled.
  const handed = at(2 * 3600).toISOString();
  const stalled: StoredTicket = {
    id: 2, type: "dev", status: "in_progress", isStatusManual: false, title: "Exporter la tournée en PDF", fields: { description: "Un bouton « Exporter » sur l'écran Tournée." },
    estimate: null, intake: "manual", rawText: null, suggestedType: null, source: null, createdAt: handed,
    handedAt: handed, sessionId: null, landed: null, researchSessionId: null,
    history: [{ at: handed, kind: "created", from: null, to: "new" }, { at: handed, kind: "launched", from: "new", to: "in_progress" }],
  };
  // `ticket` BR-15: a dev handed 20 minutes ago, set back by hand to « Accepté » before any session started, stalled there.
  const handedBack = at(20 * 60).toISOString();
  const setBack: StoredTicket = {
    id: 3, type: "dev", status: "accepted", isStatusManual: true, title: "Revoir l'ordre des arrêts du jour", fields: { description: "Les arrêts du matin d'abord." },
    estimate: null, intake: "manual", rawText: null, suggestedType: null, source: null, createdAt: handedBack,
    handedAt: handedBack, sessionId: null, landed: null, researchSessionId: null,
    history: [{ at: handedBack, kind: "created", from: null, to: "new" }, { at: handedBack, kind: "launched", from: "new", to: "in_progress" }, { at: at(13 * 60).toISOString(), kind: "status", from: "in_progress", to: "accepted" }],
  };
  const handedOrchestrator = at(25 * 60).toISOString();
  const childStarted = at(22 * 60).toISOString();
  const withOrchestrator: StoredTicket = {
    id: 4, type: "dev", status: "in_progress", isStatusManual: false, title: orchestrated.title, fields: { description: "Le livreur prend une photo du colis déposé ; elle part avec la livraison." },
    estimate: null, intake: "manual", rawText: null, suggestedType: null, source: null, createdAt: handedOrchestrator,
    handedAt: handedOrchestrator, sessionId: orchestrated.orchestrator, launchMode: "orchestrator", landed: null, researchSessionId: null,
    history: [
      { at: handedOrchestrator, kind: "created", from: null, to: "new" },
      { at: handedOrchestrator, kind: "session", from: null, to: orchestrated.orchestrator },
      { at: handedOrchestrator, kind: "launched", from: "new", to: "in_progress", mode: "orchestrator" },
      ...orchestrated.children.map((child) => ({ at: childStarted, kind: "session" as const, from: orchestrated.orchestrator, to: child })),
    ],
  };
  // BR-25: a second one whose orchestrator waits on the person.
  const handedWaiting = at(40 * 60).toISOString();
  const waiting: StoredTicket = {
    ...withOrchestrator,
    id: 5, title: orchestrated.waiting.title, fields: { description: "Le livreur signale un retard ; le client le voit dans le suivi." }, createdAt: handedWaiting, handedAt: handedWaiting, sessionId: orchestrated.waiting.orchestrator,
    history: [
      { at: handedWaiting, kind: "created", from: null, to: "new" },
      { at: handedWaiting, kind: "session", from: null, to: orchestrated.waiting.orchestrator },
      { at: handedWaiting, kind: "launched", from: "new", to: "in_progress", mode: "orchestrator" },
    ],
  };
  // `workbench` FR-73, `ticket` BR-26: a ticket « Livré » for « Archiver les livrés », and one already archived.
  const deliveredAt = at(5 * 86_400).toISOString();
  const delivered: StoredTicket = {
    ...setBack,
    id: 6, status: "done", title: "Afficher le nombre de colis par arrêt", fields: { description: "Un badge sur chaque arrêt de la tournée." }, createdAt: deliveredAt, handedAt: null,
    history: [{ at: deliveredAt, kind: "created", from: null, to: "accepted" }, { at: deliveredAt, kind: "status", from: "accepted", to: "done" }],
  };
  const put: StoredTicket = {
    ...delivered,
    id: 7, status: "archived", title: "Ancien écran de connexion", fields: { description: "Remplacé par la connexion par lien." },
    history: [...delivered.history, { at: deliveredAt, kind: "status", from: "done", to: "archived" }],
  };
  // `ticket` BR-27, BR-30: #8 whose session works (another session citing it waits to attach), #9 whose session is « Job
  // done » with nothing to land; #6 above, « Livré » by hand with no merge, is the third kind of gap.
  const handedRunning = at(10 * 60).toISOString();
  const running: StoredTicket = {
    ...stalled,
    id: 8, title: "Purger le cache des photos de tournée", fields: { description: "Au démarrage, au-delà de 200 Mo." }, createdAt: handedRunning, handedAt: handedRunning, sessionId: launched.running,
    history: [{ at: handedRunning, kind: "created", from: null, to: "new" }, { at: handedRunning, kind: "launched", from: "new", to: "in_progress" }, { at: handedRunning, kind: "session", from: null, to: launched.running }],
  };
  const handedDone = at(3 * 86_400).toISOString();
  const ended: StoredTicket = {
    ...running,
    id: 9, title: "Icône de l'app en mode sombre", fields: { description: "Pour iOS et Android." }, createdAt: handedDone, handedAt: handedDone, sessionId: launched.done,
    history: [{ at: handedDone, kind: "created", from: null, to: "new" }, { at: handedDone, kind: "launched", from: "new", to: "in_progress" }, { at: handedDone, kind: "session", from: null, to: launched.done }],
  };
  // `session` BR-91, BR-92: one ticket per step of its session: « Cadrage », « Review », « Construction · 2e passage », and
  // « Mergé », its work landed.
  const handedStep = (n: number, title: string, description: string, sessionId: string, handedAgo: number): StoredTicket => {
    const handedAt = at(handedAgo).toISOString();
    return {
      ...running, id: n, title, fields: { description }, createdAt: handedAt, handedAt, sessionId,
      history: [{ at: handedAt, kind: "created", from: null, to: "new" }, { at: handedAt, kind: "launched", from: "new", to: "in_progress" }, { at: handedAt, kind: "session", from: null, to: sessionId }],
    };
  };
  const framing = handedStep(10, "Choisir un créneau de livraison", "À la commande, le client choisit un créneau parmi ceux des tournées du jour.", steps.framing, 300);
  const review = handedStep(11, "Zoomer sur une photo de preuve", "Un toucher sur la photo l'agrandit en plein écran.", steps.review, 1500);
  const second = handedStep(12, "Filtrer les arrêts de la tournée", "Un filtre « avec colis » sur la liste des arrêts.", steps.second, 2 * 3600);
  // `ticket` BR-15: #14 handed 30 minutes ago, its launch held behind #8's session, which holds the same spec sheet.
  const handedQueued = at(30 * 60).toISOString();
  const queued: StoredTicket = {
    ...stalled,
    id: 14, title: "Compresser les photos avant l'envoi", fields: { description: "Au-delà de 2 Mo, avant de quitter l'arrêt." }, createdAt: handedQueued, handedAt: handedQueued,
    history: [{ at: handedQueued, kind: "created", from: null, to: "new" }, { at: handedQueued, kind: "launched", from: "new", to: "in_progress" }],
  };
  // #15 never handed from the board, its launch made by the dev agent and held the same.
  const unhanded: StoredTicket = {
    ...queued,
    id: 15, title: "Recadrer une photo avant l'envoi", status: "accepted", isStatusManual: true, fields: { description: "Un cadre à ajuster au doigt." }, handedAt: null,
    history: [{ at: handedQueued, kind: "created", from: null, to: "accepted" }],
  };
  const workOf = (t: StoredTicket) => `launch_child ${JSON.stringify({ projectId: project.id, folder: project.root, command: `/selo-flow:pilot #${String(t.id)} ${t.title} --worktree --questions none`, title: t.title, name: `#${String(t.id)} ${t.title}`, isAutoMode: true, ticketId: t.id, touches: ["photos"] })}`;
  await createAppSettingsRepository(db).write("orchestratorChains", { [launched.devAgent]: [queued, unhanded].map((t) => ({ afterSessionId: launched.running, work: workOf(t), touches: ["photos"], at: handedQueued })) });
  const mergedAt = at(2 * 86_400).toISOString();
  const merged: StoredTicket = { ...handedStep(13, "Rappel la veille de la livraison", "Une notification au client la veille.", SYNC_DONE_MERGED, 3 * 86_400), landed: { sha: "e1f3a5c", at: mergedAt } };
  mkdirSync(join(project.root, ".planning"), { recursive: true });
  writeFileSync(join(project.root, TICKETS_FILE), `${JSON.stringify({ next: 16, tickets: [ticket, stalled, setBack, withOrchestrator, waiting, delivered, put, running, ended, framing, review, second, merged, queued, unhanded] }, null, 2)}\n`);
}
