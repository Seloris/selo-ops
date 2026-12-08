import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { WAIT_SECONDS } from "../features/remote/remote.schema.js";
import type { PendingFile } from "../features/sessions/sessions.export.js";
import type { RunningStatusFile } from "../features/sessions/sessions.outside.js";

// sessions-live FR-73 to FR-75: the phone mode on, and the waits the selo-feed hook would write, each on a session of the
// demo. The waiting ones end 30 min after the demo starts, so a browser test never races them; no hook reads an answer, so
// a second answer to the same wait reads « Déjà résolue ».

const WAIT_MS = 30 * 60_000;

type DemoWait = Omit<PendingFile, "schemaVersion" | "cwd" | "at" | "waitUntil"> & {
  // Seconds ago; `until`: seconds from now (negative: past), absent when the hook did not wait.
  age: number;
  until?: number;
};

const WAITS: DemoWait[] = [
  // A single-select question, its options described.
  { stamp: "a1f3c2d4-5b6e-4f70-8a91-b2c3d4e5f601", sessionId: "3f9c2a71-5b0e-4d8a-9c1f-a2e7b6d40c13", kind: "question", agentId: null, waiting: true, age: 95,
    questions: [{ question: "Le statut « remboursé » compte-t-il dans le solde du mois ?", header: "Solde", multiSelect: false, options: [
      { label: "Oui, en négatif", description: "Recommandé : le solde suit l'argent réellement reçu." },
      { label: "Non", description: "Le remboursement n'apparaît que dans le détail des avoirs." },
      { label: "Seulement si partiel", description: null },
    ] }] },
  // Three questions, the second a multi-select, the third with labels only.
  { stamp: "b2e4d3c5-6c7f-4a81-9b02-c3d4e5f6a702", sessionId: "c2d94f10-37a8-4e5b-a1c6-90e4b7d3f285", kind: "question", agentId: null, waiting: true, age: 21,
    questions: [
      { question: "Je relis aussi les tests de la synchro ?", header: "Tests", multiSelect: false, options: [
        { label: "Oui", description: "Une passe de plus, environ 5 minutes." },
        { label: "Non", description: null },
      ] },
      { question: "Quels points vérifier en priorité ?", header: "Priorités", multiSelect: true, options: [
        { label: "Reprise après coupure", description: "La synchro reprend où elle s'était arrêtée." },
        { label: "Doublons", description: "Une photo envoyée deux fois." },
        { label: "Batterie", description: null },
      ] },
      { question: "Je lance la synchro sur le téléphone de test ensuite ?", header: "Essai", multiSelect: false, options: [
        { label: "Oui", description: null },
        { label: "Non", description: null },
        { label: "Plus tard", description: null },
      ] },
    ] },
  // A second AskUserQuestion of the same message, pending at the same time: one set with the call above (sessions-live FR-75).
  { stamp: "b8f0e9d1-c2d5-4e17-9b68-c9daebfc0d08", sessionId: "c2d94f10-37a8-4e5b-a1c6-90e4b7d3f285", kind: "question", agentId: null, waiting: true, age: 20,
    questions: [{ question: "Je mets à jour le changelog ?", header: "Changelog", multiSelect: false, options: [
      { label: "Oui", description: null },
      { label: "Non", description: null },
    ] }] },
  // A subagent's Bash permission, with its description.
  { stamp: "c3f5e4d6-7d80-4b92-8c13-d4e5f6a7b803", sessionId: "7c3a9e51-0f2b-4d84-a6e7-b19d4c2f8a03", kind: "permission", agentId: "agent-0", waiting: true, age: 4,
    toolName: "Bash", summary: "npm run build && npx eslint src/features/sessions", description: "Construire le front et linter la feature sessions" },
  // The main session's own permission on the same session, newer: several waits show oldest first.
  { stamp: "a7d9c8b0-b1c4-4fd6-8a57-b8c9daebfc07", sessionId: "7c3a9e51-0f2b-4d84-a6e7-b19d4c2f8a03", kind: "permission", agentId: null, waiting: true, age: 2,
    toolName: "Edit", summary: "web/src/features/sessions/ui/SessionRow.tsx", description: null },
  // Read-only: the permission dialog Claude Code shows (the session's seeded permission wait, `session` BR-16).
  { stamp: "d4a6f5e7-8e91-4ca3-9d24-e5f6a7b8c904", sessionId: "6d1f8b3a-4c27-4e95-a0b6-3e9c5d2f7a18", kind: "permission", agentId: null, waiting: false, age: 240,
    toolName: "Bash", summary: "rm -rf android/app/build/intermediates/photo-cache && npx react-native run-android --variant=debug",
    description: "Purger le cache des photos puis relancer l'app" },
  // Read-only: a question past its deadline, then one asked while the phone mode was off (Claude Code awaits the answer, `session` BR-17).
  { stamp: "e5b7a6f8-9fa2-4db4-8e35-f6a7b8c9da05", sessionId: "b81e0c44-6a2f-4c19-8d3e-5f07a9c2e611", kind: "question", agentId: "agent-0", waiting: true, age: 700, until: -130,
    questions: [{ question: "Je garde la validation côté serveur en plus ?", header: null, multiSelect: false, options: [
      { label: "Oui", description: null },
      { label: "Non", description: null },
    ] }] },
  { stamp: "f6c8b7a9-a0b3-4ec5-9f46-a7b8c9daeb06", sessionId: "b81e0c44-6a2f-4c19-8d3e-5f07a9c2e611", kind: "question", agentId: null, waiting: false, age: 60,
    questions: [{ question: "Le récapitulatif reste-t-il fixe sur tablette ?", header: "Tablette", multiSelect: false, options: [
      { label: "Fixe", description: "Comme sur grand écran." },
      { label: "Sous le formulaire", description: "Comme sur téléphone." },
    ] }] },
];

// The session Claude Code says awaits an answer, so that its read-only questions show.
const AWAITING_ANSWER = "b81e0c44-6a2f-4c19-8d3e-5f07a9c2e611";

function writeJson(dir: string, name: string, data: unknown) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, name), JSON.stringify(data, null, 2) + "\n");
}

export function seedWaits(opsDir: string, claudeSessionsDir: string, cwdOf: (sessionId: string) => string, now: number): void {
  writeJson(opsDir, "remote.json", { schemaVersion: 1, phone: true, at: new Date(now - 3_600_000).toISOString(), waitSeconds: WAIT_SECONDS });
  for (const { age, until, ...wait } of WAITS) {
    const file: PendingFile = {
      schemaVersion: 1,
      ...wait,
      cwd: cwdOf(wait.sessionId),
      at: new Date(now - age * 1000).toISOString(),
      waitUntil: wait.waiting ? new Date(now + (until === undefined ? WAIT_MS : until * 1000)).toISOString() : null,
    };
    writeJson(join(opsDir, "pending"), `${wait.stamp}.json`, file);
  }
  const since = now - 60_000;
  const status: RunningStatusFile = {
    pid: process.pid, sessionId: AWAITING_ANSWER, cwd: cwdOf(AWAITING_ANSWER), startedAt: since - 1_800_000, entrypoint: "cli", kind: "bg",
    hostSessionId: null, name: null, status: "waiting", waitingFor: "input needed", statusUpdatedAt: since, updatedAt: since,
  };
  writeJson(claudeSessionsDir, `${AWAITING_ANSWER}.json`, status);
}
