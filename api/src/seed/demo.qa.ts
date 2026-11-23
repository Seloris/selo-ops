import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Database } from "../db/client.js";
import { QA_REPORT_FENCE } from "../features/launches/launches.prompt.js";
import { createQaHandoffRepository, createQaRunRepository } from "../features/qa/qa.repository.js";
import type { QaCheck } from "../features/qa/qa.schema.js";
import type { SessionFile } from "../features/sessions/sessions.export.js";

// `workbench` FR-29 to FR-32: harbor-mobile's recettes (its dev agent recorded, so that « Confier la correction » shows
// enabled), one per state of `qa` BR-05, a report with each verdict and severity, one « KO » handed; the demo starts none.

export const QA_REPORTED = "a1f4c7e2-3b6d-4e81-9c25-7d0b8e3f1a64";
export const QA_RUNNING = "b2e5d8f3-4c7a-4f92-8d36-8e1c9f4a2b75";
export const QA_NO_REPORT = "c3f6e9a4-5d8b-4a03-9e47-9f2d0a5b3c86";
export const QA_MALFORMED = "d4a7f0b5-6e9c-4b14-8f58-0a3e1b6c4d97";

const check = (title: string, verdict: string, observed: string, severity: string | null = null, evidence = "Capture : `qa/screens/tournees.png`") => ({
  title,
  verdict,
  steps: ["Se connecter avec le compte livreur", "Ouvrir « Tournées »"],
  expected: "La liste des tournées du jour s’affiche",
  observed,
  evidence,
  severity,
});

const REPORT = {
  summary: "Recette libre de l’app : la connexion et la liste des tournées fonctionnent ; trois KO, dont un bloquant sur la synchronisation.",
  checks: [
    check("Connexion du livreur", "passed", "La liste des tournées du jour s’affiche"),
    check("Synchronisation au retour du réseau", "failed", "Les arrêts cochés hors-ligne sont perdus", "blocker", "Console :\n\n```\nTypeError: Cannot read properties of undefined (reading 'stops')\n    at syncQueue (sync.ts:42)\n```"),
    check("Tri des arrêts", "failed", "Les arrêts sont triés par nom, pas par ordre de passage", "major"),
    check("Libellé du bouton « Terminer »", "failed", "Le bouton déborde à 390 px", "minor"),
    check("Photo de livraison", "blocked", "Pas d’appareil photo dans le navigateur de test"),
  ],
};

const reportText = (body: string) => `Recette terminée : trois KO.\n\n\`\`\`${QA_REPORT_FENCE}\n${body}\n\`\`\`\n\n---\n## ✅ JOB DONE\n> Recette libre de harbor-mobile terminée, rapport prêt.`;

// The last message of Claude each recette's session ends on; none for the one still at work.
const LAST_TEXT: Record<string, string> = {
  [QA_REPORTED]: reportText(JSON.stringify(REPORT, null, 2)),
  [QA_NO_REPORT]: "La démo ne démarre pas sur le créneau du worktree qa ; j’arrête la recette.",
  [QA_MALFORMED]: reportText(`{ "summary": "Recette ciblée", "checks": [{ "title": "Code promo", "verdict": "KO" }] }`),
};

export function seedQaTranscript(projectsDir: string, file: SessionFile, now: number, age: number): void {
  const at = (secondsAgo: number) => new Date(now - secondsAgo * 1000).toISOString();
  const text = LAST_TEXT[file.sessionId];
  const lines: unknown[] = [{ type: "user", timestamp: at(age + 600), sessionId: file.sessionId, message: { role: "user", content: "/selo-flow:try Recette" } }];
  if (text !== undefined) lines.push({ type: "assistant", timestamp: at(age), sessionId: file.sessionId, message: { id: "msg_qa", model: file.model, role: "assistant", content: [{ type: "text", text }], stop_reason: "end_turn" } });
  const dir = join(projectsDir, file.rootKey);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${file.sessionId}.jsonl`);
  writeFileSync(path, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  utimesSync(path, new Date(now - age * 1000), new Date(now - age * 1000));
}

// `qa` BR-06: the qa-tester's recette, settled with its report kept.
const QA_TESTER_RUN = "e5b8a1c6-7f0d-4c25-9a69-1b4f2c7d5ea8";

export async function seedQaRuns(db: Database, projectId: string, now: number, qaTesterId: string): Promise<void> {
  const runs = createQaRunRepository(db);
  const ago = (seconds: number) => new Date(now - seconds * 1000);
  const legacy = { agentSessionId: null, sentFromRunId: null, outcome: null, isMalformed: false, report: null, worktree: null };
  await runs.save({ ...legacy, sessionId: QA_RUNNING, projectId, mode: "free", request: null, launchedAt: ago(600) });
  await runs.save({ ...legacy, sessionId: QA_REPORTED, projectId, mode: "free", request: null, launchedAt: ago(5400) });
  await runs.save({ ...legacy, sessionId: QA_MALFORMED, projectId, mode: "targeted", request: "Le code promo reste appliqué après un retour au panier", launchedAt: ago(9000) });
  await runs.save({ ...legacy, sessionId: QA_NO_REPORT, projectId, mode: "targeted", request: "Tester la connexion avec le compte livreur", launchedAt: ago(14400) });
  await runs.save({
    sessionId: QA_TESTER_RUN, projectId, mode: "targeted", request: "Le tri des arrêts suit l’ordre de passage", launchedAt: ago(2700),
    agentSessionId: qaTesterId, sentFromRunId: null, outcome: "reported", isMalformed: false, worktree: "qa",
    report: { summary: "Le tri des arrêts suit l’ordre de passage ; un KO mineur sur le libellé.", checks: [REPORT.checks[0]!, REPORT.checks[3]!] as QaCheck[] },
  });
  // The minor « KO » handed already, the others still to hand.
  await createQaHandoffRepository(db).claim({ sessionId: QA_REPORTED, checkIndex: 3, handedAt: ago(1200) });
}
