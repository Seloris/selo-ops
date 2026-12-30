import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { uptime } from "node:os";
import { basename, dirname, join } from "node:path";
import type { Database } from "../db/client.js";
import type { ExportReview, ExportRun, ExportRunUsage, ExportUsage, ProjectFileInput, SessionFile } from "../features/sessions/sessions.export.js";
import { BACKGROUND_KIND } from "../features/sessions/sessions.links.js";
import { normRoot, type RunningStatusFile } from "../features/sessions/sessions.outside.js";
import { BUG_MONITOR_NAME } from "../features/sessions/sessions.bugmonitor.js";
import { titleOf } from "../features/sessions/sessions.title.js";
import { seedBugs } from "./demo.bugs.js";
import { seedConversation, seedDevAgentExchange, seedFreeExchange, seedMonitorExchange, seedOrchestratorExchange, seedReferencesExchange, seedTurns } from "./demo.conversation.js";
import { seedDemoLife } from "./demo.life.js";
import { seedPlanning } from "./demo.planning.js";
import { QA_MALFORMED, QA_NO_REPORT, QA_REPORTED, QA_RUNNING, seedQaRuns, seedQaTranscript } from "./demo.qa.js";
import { seedBugReports, seedBugResearchTranscript, seedQuestions } from "./demo.questions.js";
import { seedQuestionSheets } from "./demo.sheets.js";
import { seedWaits } from "./demo.waits.js";
import { GUIDED_SESSIONS, guidedMarkOf, LAUNCH_FAILED, LAUNCH_MERGED, LAUNCH_OPEN, seedGuidedReadings, seedLaunchedReview, writeGuidedWorktrees, writeMergedWorks, type DemoGuidedSession } from "./demo.guided.js";
import { historySessions } from "./demo.stats.js";
import { createProjectScratchpadRepository } from "../features/projects/projects.repository.js";
import { createAppSettingsRepository } from "../features/settings/settings.repository.js";
import { createNotificationRepository } from "../features/push/push.repository.js";
import { createSessionArchiveRepository, createSessionFileReadingRepository, createSessionLandingRepository, createSessionLaunchedReviewRepository, createSessionLaunchRepository, createSessionLinkRepository, createSessionNameRepository, createSessionNoteRepository, createSessionOrchestratorRepository, createSessionParentRepository, createSessionStopRepository } from "../features/sessions/sessions.repository.js";
import type { SessionLink } from "../features/sessions/sessions.table.js";
import { createSessionStepRepository } from "../features/tickets/tickets.repository.js";
import type { Clock } from "../shared/clock.js";
import { DEMO_STUCK_JOB_ID } from "./demo.launcher.js";
import { OPEN_PR_SHA, seedLandedWorktrees, seedPrs, STATS_ENTRY, STATS_PR_SHA } from "./demo.prs.js";
import { demoUnpushedOf, seedDemoRemotes } from "./demo.push.js";

// The demo's data, inserted at each start of `npm run demo`: each feature adds the rows its browser
// tests need, through its repository, so the demo shows every screen with something on it.
// Sessions come from files: the demo writes an ops export, its times relative to the clock, to `opsDir`.

type Phase = ExportRun["phase"];

interface DemoSession {
  id: string;
  project: string;
  worktree?: string;
  // A worktree removed by its landing: no project file of its own.
  isWorktreeGone?: boolean;
  // The run's flow, skill and mode: `iterate` for a fastlane's iterate mode, `autonomous` for an autonomous pilot (`session` BR-22).
  flow: string;
  skill?: string;
  mode?: string;
  // The current run's trail: seconds ago, skill, step, substep, phase (sessions-live FR-41).
  trail?: [number, string | null, string | null, string | null, Phase][];
  trailCut?: boolean;
  phase: Phase;
  age: number;
  request: string;
  blueprint?: string;
  step?: string;
  substep?: string;
  question?: string;
  commit?: { subject: string; body: string };
  error?: string;
  // The resume prompt, and the `Next:` lines of the done footer: summary, prompt (sessions-live FR-48).
  next?: string;
  nextSteps?: [string, string][];
  model: string | null;
  effort: string;
  perms: string;
  blockers: string[];
  subagents?: { type: string; task: string; phase: Phase }[];
  files?: string[];
  recap?: string;
  // `ago`: when the commit was made, in seconds ago.
  commits?: { sha: string; subject: string; ago?: number }[];
  isClosed?: boolean;
  archivedAge?: number;
  // How the session was started (`session` BR-25): by the desktop app unless said; a CLI one carries its job id and its
  // Remote Control session, and may have been stopped from Selo Ops `stoppedAge` seconds ago (`session` BR-26).
  origin?: "cli" | "terminal";
  stoppedAge?: number;
  // Its terminal still runs it: a live status file outside the background (`session` BR-28).
  isHeldByTerminal?: boolean;
  // Its background job still runs it: a live status file (sessions-live FR-151, FR-236).
  isInBackground?: boolean;
  // The person's note on the session (`session` BR-21).
  note?: string;
  // The name the person gave the session (`session` BR-37).
  name?: string;
  // The shell command its running process waits on a permission dialog to run (`session` BR-16), since `age`.
  permission?: string;
  // Earlier free prompts, each a main run of its own before the current one (sessions-live FR-36); null when unreadable.
  earlier?: (string | null)[];
  // `session` BR-93: the review its done footer asks.
  review?: ExportReview;
  // `session` BR-96: its guided review (`demo.guided.ts`).
  guided?: DemoGuidedSession;
}

const PROJECTS: Record<string, { branch: string; changed: number }> = {
  "ledger-api": { branch: "main", changed: 2 },
  "harbor-mobile": { branch: "develop", changed: 1 },
  "atelier-web": { branch: "main", changed: 0 },
  "selo-ops": { branch: "main", changed: 5 },
};

const OPUS = "claude-opus-5-5";
const SONNET = "claude-sonnet-5-5";

const ORCHESTRATOR = "4b2e8d10-7c3f-4a95-b6e1-0d9f2a7c5e38";
const LEDGER_ORCHESTRATOR = "6f2a4c80-b3d1-4e57-9a08-e5c2d7f13b49";
// `researcher` BR-06, `qa` BR-01: a research session of ledger-api and a recette session of harbor-mobile, both done.
const LEDGER_RESEARCHER = "8a3d5f17-2c9e-4b60-a1d4-6e7f0b2c9a35";
const HARBOR_QA_TESTER = "9b4e6a28-3d0f-4c71-b2e5-7f8a1c3d0b46";
// `researcher` BR-07: two bug researches of harbor-mobile on one of its sessions, one done (its ticket seeded), one running.
const HARBOR_REPORTED = "48e0a6d1-7b2c-4f39-a5e8-0c9d3f7b2e16";
// `researcher` BR-11, sessions-live FR-231: a research of harbor-mobile answered, not sent to its dev agent yet.
const HARBOR_RESEARCHER = "5e2b8d4f-7a1c-4f93-b6e0-2d9c4a7f1b38";
const HARBOR_BUG_RESEARCH = "a1c7e5f3-2b8d-4e69-9f04-5d3b7a1e8c62";
const HARBOR_BUG_RESEARCH_RUNNING = "f3b9d7c5-4e1a-4c82-8b26-7e5d9c3a1f04";
const REVIEW_FUNCTIONAL = "e2a4c6f8-1b3d-4e5f-8a7b-9c0d1e2f3a41";
const REVIEW_CODE = LAUNCH_OPEN;
const REVIEW_PLAN = "a4c6e8f0-3d5f-4a71-8c9d-1e2f3a4b5c63";
const DONE_WITHOUT_REVIEW = LAUNCH_MERGED;
// `sessions-live` FR-178: the size guide's session, Job done with a « Prêt » landing, shows its end under the orchestrator.
const ORCHESTRATOR_CHILDREN = ["e47c1a08-9d35-4b62-8f0e-1c5a7b93d2f4", "6d1f8b3a-4c27-4e95-a0b6-3e9c5d2f7a18", "5c8e2a71-d4f9-4b36-a0e7-91b3f6d2c845"];

// `ticket` BR-24, `workbench` FR-68: harbor-mobile's ticket #4 handed to an orchestrator, its children done, at work and waiting.
const TICKET_ORCHESTRATOR = "3e7b1d95-a2c4-4f60-8b17-d9e5c3a0f286";
const TICKET_CHILDREN = ["b8d2f4a6-1c3e-4a57-9f80-2e4c6a8b0d13", "d4f6a8c0-3e5a-4c79-b1d2-4a6c8e0f2b35", "f0a2c4e6-5b7d-4e91-a3f4-6c8e0a2b4d57"] as const;
const TICKET_TITLE = "Photo de preuve à chaque livraison";
// `ticket` BR-25: harbor-mobile's ticket #5, its orchestrator waiting on the person.
const WAITING_ORCHESTRATOR = "8c2e4a60-b1d3-4f75-9a26-e0c4b8d2f497";
const WAITING_TITLE = "Prévenir le client d'un retard de livraison";
// `ticket` BR-27, BR-30: harbor-mobile's ticket #8 whose session works, a second session citing it waiting to attach, and #9
// whose session is « Job done » with nothing to land.
const SYNC_RUNNING = "6d1f8b3a-4c27-4e95-a0b6-3e9c5d2f7a18";
const SYNC_CITING = "9a4c6e80-2b1d-4f37-8e59-c0d2e4f6a813";
const SYNC_DONE = "b4e1a8d6-9f0c-4372-a5b8-3d6e2c9f1a70";
// `session` BR-91, BR-92: harbor-mobile's tickets #10 to #12, one session per step: framing its blueprint, its work waiting
// in « File de merge », and back in « Construction » for its 2e passage.
const STEP_FRAMING = "0c6e8a2b-4d1f-4b39-8e57-a2c4e6f8b013";
const STEP_REVIEW = "4e8a0c2d-6f1b-4d5a-9c73-b4d6f8a0c235";
const STEP_SECOND = "8a2c4e6f-0b3d-4f7c-a195-c6e8a0b2d457";

// sessions-live FR-161, FR-181, FR-250 to FR-252: a harbor-mobile session at work whose thread and queued message cite
// tickets and sessions, and a second open session of the same title.
const REFERENCES = "3b6d9f12-5a8c-4e07-b1d4-7c0e2a5f8b69";
const REFERENCES_TWIN = "7e1c4a80-9d2f-4b53-86a7-f5b8d0c3e214";
const REFERENCES_REQUEST = "Relire les textes de l'écran Tournée";

// Three sessions of the « Vérificateur » worker of before, ordinary sessions now: the newest at work, the two before it archived.
const PAST_WORKER_SESSIONS = ["5c8a2e47-1f9d-4b36-a0e5-7d3b9c1f6a82", "9e3f7b21-4a6c-4d08-b5e2-8c1a0f7d3b64", "d2a6c9e8-7b1f-4e53-9a04-6f2e8b5c1d97"];

// `bug-monitor` BR-01: the recorded bug monitor, always pinned at the top of Sessions live (sessions-live FR-42, FR-98).
const BUG_MONITOR = "f1c8a3e5-6d29-4b70-9e14-2a7b5c0d8f63";

// `project` BR-11: the session that developed selo-ops' statistics PR, in a worktree its landing removed, and its landing session.
const STATS_DEVELOPER = "2b7e94d1-6c3a-4f08-9e15-a4d0c8f37b62";
const STATS_LANDING = "f60c3a85-1e9d-4b27-8c46-d3a7e2b05f19";

// `session` BR-56, sessions-live FR-156: a release train launched by harbor-mobile's dev agent, listed under it, landing
// three worktrees' works: the first merged, the second in a conflict (re-squashed), the third waiting, its session gone.
const TRAIN = "9a4c2e71-3b8d-4f06-a5e9-c1d7b0f38e25";
const TRAIN_LANDED = [
  { sessionId: "1f6b9d34-8e2a-4c75-b0d3-6a9e4f2c7b18", worktree: "stop-notes", sha: "6b1e4c9", subject: "feat(stop-notes): free note on each stop" },
  { sessionId: "c8e3a5f0-2d7b-4e91-9f46-b3a0d6c1e852", worktree: "driver-signature", sha: "d27f0a3", subject: "feat(driver-signature): driver signs on delivery" },
  { sessionId: null, worktree: "route-export", sha: "71c0e5b", subject: "feat(route-export): export a round as a PDF" },
] as const;

const TERMINAL_CLOSED = "6e2c9a14-3b7d-4f05-a8c1-d5e0b9f72a36";
const QUOTA_WAITING = "5c9e2b74-1f8d-4a63-b0e7-d42a6f8c3b19";
const TERMINAL_HELD = "a3f8d061-9c2e-4b74-8d15-e7b0c4a92f58";

const SESSIONS: DemoSession[] = [
  { id: BUG_MONITOR, project: "selo-ops", flow: "free", phase: "turn-ended", age: 1800, origin: "cli", name: BUG_MONITOR_NAME,
    request: "You are Selo Ops' bug monitor (« bug-monitor »). Talk to the person in French. Selo Ops sends you the sessions that entered « Job done »; for each one:",
    recap: "Trois sessions analysées, un bug ajouté à la liste.", model: OPUS, effort: "high", perms: "auto", blockers: [] },
  { id: "3f9c2a71-5b0e-4d8a-9c1f-a2e7b6d40c13", project: "ledger-api", flow: "blueprint", skill: "build", phase: "awaiting-answer", age: 95,
    request: "Solde mensuel par client : afficher le solde de chaque mois sur la fiche client, avec le détail des factures et des avoirs",
    blueprint: "2026-10-20-monthly-balance", step: "stage:1", substep: "code",
    question: "Le statut « remboursé » compte-t-il dans le solde du mois ? (A) oui, en négatif — recommandé · (B) non · (C) seulement si le remboursement est partiel",
    model: OPUS, effort: "high", perms: "auto", blockers: ["not-done", "question", "dirty-files"],
    subagents: [{ type: "selo-flow:runner", task: "npm test -- balance", phase: "job-done" }],
    files: ["api/src/billing/balance.ts", "api/src/billing/balance.test.ts", "api/migrations/0012_monthly_balance.sql"] },
  // A CLI session whose turn ended on a commit to validate, its process gone: « Répondre » resumes it (sessions-live FR-71).
  { id: "91d0b7e3-2c4a-4f68-b5e9-7a13c8f20d54", project: "atelier-web", flow: "fastlane", skill: "fastlane", phase: "awaiting-commit", age: 360, origin: "cli",
    request: "Garder le code promo quand on revient au panier",
    // sessions-live FR-66: « Lancer dans cette session » by default, the session taking a reply.
    next: "/selo-flow:review",
    nextSteps: [["Relire le travail avant de valider le commit", "/selo-flow:review"]],
    commit: { subject: "feat(cart): keep promo code across sessions", body: "Spec: cart ~FR-07" },
    model: SONNET, effort: "medium", perms: "acceptEdits", blockers: ["not-done", "pending-commit", "dirty-files"],
    files: ["web/src/features/cart/data/useCartQuery.ts", "web/src/features/cart/ui/PromoField.tsx", ".planning/pages/cart.md"] },
  { id: "5a6e3d92-81bf-4c07-9e2a-d4f1b0c87e36", project: "selo-ops", flow: "free", phase: "stopped", age: 660, origin: "terminal",
    request: "Pourquoi le build du front casse depuis ce matin ?",
    error: "npm run build : TS2322 — Type « string | undefined » non assignable à « string » (web/src/features/sessions/ui/SessionRow.tsx:42)",
    model: OPUS, effort: "high", perms: "default", blockers: ["not-done", "dirty-files"],
    subagents: [{ type: "selo-flow:runner", task: "npm run build", phase: "stopped" }],
    files: ["web/src/features/sessions/ui/SessionRow.tsx"] },
  { id: "e47c1a08-9d35-4b62-8f0e-1c5a7b93d2f4", project: "harbor-mobile", flow: "pilot", skill: "blueprint", mode: "autonomous", phase: "awaiting-answer", age: 2880, origin: "cli",
    request: "Mode hors-ligne pour la liste des tournées : consulter et cocher les arrêts sans réseau, puis synchroniser au retour du réseau",
    blueprint: "2026-10-22-offline-rounds", step: "blueprint",
    // sessions-live FR-66: waiting on the person, « Dans cette session » unavailable, a new session by default.
    next: "/selo-flow:review blueprint .planning/blueprints/2026-10-22-offline-rounds.md",
    question: "Aucune réponse recommandée : cache local en lecture seule, ou file d’attente des modifications rejouée au retour du réseau ?",
    model: OPUS, effort: "xhigh", perms: "auto", blockers: ["not-done", "question"] },
  // `session` BR-39: an orchestrator whose two children (BR-38, `ORCHESTRATOR_CHILDREN`) rank it « à traiter ».
  // `session` BR-10: its latest prompt a short reply, its row keeping its launch's request (seeded below).
  // `dev-agent` BR-13: harbor-mobile's dev agent, its process ended between turns, still an open session.
  { id: ORCHESTRATOR, project: "harbor-mobile", flow: "free", phase: "turn-ended", age: 3000, origin: "cli", isClosed: true,
    request: "oui, go",
    recap: "Deux sous-sessions lancées : le mode hors-ligne attend ta réponse, la purge du cache tourne.",
    model: OPUS, effort: "high", perms: "auto", blockers: [] },
  // `ticket` BR-24: the orchestrator of ticket #4 and its three children (`TICKET_CHILDREN`).
  { id: TICKET_ORCHESTRATOR, project: "harbor-mobile", flow: "free", phase: "turn-ended", age: 1400, origin: "cli", name: `#4 ${TICKET_TITLE}`,
    request: `Ticket #4 ${TICKET_TITLE}`,
    recap: "Trois sous-sessions lancées : l'API des photos est faite, l'écran de capture tourne, la compression attend ta réponse.",
    model: OPUS, effort: "high", perms: "auto", blockers: [] },
  { id: TICKET_CHILDREN[0], project: "harbor-mobile", flow: "pilot", skill: "fastlane", mode: "autonomous", phase: "job-done", age: 900, origin: "cli",
    request: "Stocker une photo de preuve par livraison côté API", recap: "Photo de preuve enregistrée avec la livraison.",
    model: OPUS, effort: "medium", perms: "auto", blockers: [] },
  { id: TICKET_CHILDREN[1], project: "harbor-mobile", flow: "pilot", skill: "fastlane", mode: "autonomous", phase: "working", age: 120, origin: "cli",
    request: "Écran de capture de la photo à la fin de la livraison", substep: "code",
    model: OPUS, effort: "medium", perms: "auto", blockers: ["not-done", "dirty-files"],
    files: ["src/features/delivery/ui/ProofPhoto.tsx"] },
  { id: TICKET_CHILDREN[2], project: "harbor-mobile", flow: "pilot", skill: "fastlane", mode: "autonomous", phase: "awaiting-answer", age: 600, origin: "cli",
    request: "Compresser la photo de preuve avant l'envoi",
    question: "Quelle taille maximale pour la photo envoyée ? (A) 1 Mo — recommandé · (B) 500 Ko · (C) aucune limite",
    model: OPUS, effort: "medium", perms: "auto", blockers: ["not-done", "question"] },
  { id: WAITING_ORCHESTRATOR, project: "harbor-mobile", flow: "free", phase: "awaiting-answer", age: 300, origin: "cli", name: `#5 ${WAITING_TITLE}`,
    request: `Ticket #5 ${WAITING_TITLE}`,
    question: "Le retard part par SMS ou par notification ? (A) Notification — recommandé · (B) SMS · (C) les deux",
    model: OPUS, effort: "high", perms: "auto", blockers: ["not-done", "question"] },
  { id: "2b8f6c15-4e7d-4a91-b3c0-8d2e5f6a1b97", project: "ledger-api", flow: "fastlane", skill: "fastlane", phase: "awaiting-commit", age: 4800,
    request: "Arrondi de la TVA : arrondir ligne par ligne, pas sur le total",
    commit: { subject: "fix(invoices): round VAT per line, not per total", body: "Spec: invoice ~BR-04" },
    model: SONNET, effort: "medium", perms: "acceptEdits", blockers: ["not-done", "pending-commit", "dirty-files"],
    files: ["api/src/invoices/vat.ts", "api/src/invoices/vat.test.ts", ".planning/domain/invoice.md"] },
  { id: "6d1f8b3a-4c27-4e95-a0b6-3e9c5d2f7a18", project: "harbor-mobile", flow: "pilot", skill: "fastlane", phase: "working", age: 240,
    request: "Purger le cache des photos de tournée au démarrage quand il dépasse 200 Mo", substep: "code",
    permission: "rm -rf android/app/build/intermediates/photo-cache && npx react-native run-android --variant=debug",
    model: OPUS, effort: "medium", perms: "default", blockers: ["not-done", "dirty-files"],
    files: ["src/features/rounds/data/photoCache.ts", "src/features/rounds/data/photoCache.test.ts"] },
  { id: "7c3a9e51-0f2b-4d84-a6e7-b19d4c2f8a03", project: "selo-ops", flow: "blueprint", skill: "build", phase: "working", age: 4, trailCut: true,
    trail: [[590, "build", "stage:1", "commit", "awaiting-commit"], [500, "build", "stage:2", "tests", "working"], [300, "build", "stage:2", "code", "working"]],
    request: ".planning/blueprints/2026-10-22-sessions-live.md", blueprint: "2026-10-22-sessions-live", step: "stage:2", substep: "code",
    model: OPUS, effort: "high", perms: "auto", blockers: ["not-done", "dirty-files", "background-tasks", "subagents"],
    subagents: [
      { type: "selo-flow:runner", task: "npm run build && npx eslint src/features/sessions", phase: "working" },
      { type: "selo-flow:reviewer", task: "relecture de l’étape 1 (api)", phase: "job-done" },
    ],
    files: ["web/src/features/sessions/pages/SessionsLivePage.tsx", "web/src/features/sessions/ui/SessionRow.tsx", "web/src/shared/lib/i18n/fr.json"] },
  { id: "b81e0c44-6a2f-4c19-8d3e-5f07a9c2e611", project: "atelier-web", worktree: "one-step-checkout", flow: "pilot", skill: "build", mode: "autonomous", phase: "working", age: 2, origin: "cli",
    trail: [
      [600, "pilot", null, null, "working"], [570, "blueprint", null, null, "working"], [420, "blueprint", null, "commit", "awaiting-commit"],
      [300, "blueprint", null, null, "working"], [240, "build", "stage:1", "tests", "working"],
    ],
    request: "Refaire la page de paiement en une seule étape : adresse, livraison et carte sur le même écran, validation en direct de chaque champ, et un récapitulatif fixe à droite sur grand écran",
    blueprint: "2026-10-22-one-step-checkout", step: "stage:1", substep: "tests",
    model: OPUS, effort: "high", perms: "auto", blockers: ["not-done", "dirty-files", "subagents"],
    note: "Après : vérifier le récap fixe sur iPad, puis demander la relecture à Inès",
    name: "Paiement en une étape",
    subagents: [{ type: "selo-flow:runner", task: "npx vitest run checkout", phase: "working" }],
    files: ["web/src/features/checkout/pages/CheckoutPage.tsx", "web/src/features/checkout/ui/AddressForm.tsx"] },
  { id: SYNC_CITING, project: "harbor-mobile", flow: "fastlane", skill: "fastlane", phase: "turn-ended", age: 90, origin: "cli",
    request: "/selo-flow:fastlane #8 purger aussi les miniatures", model: SONNET, effort: "medium", perms: "auto", blockers: ["not-done"] },
  { id: "c2d94f10-37a8-4e5b-a1c6-90e4b7d3f285", project: "harbor-mobile", flow: "free", skill: "review", phase: "working", age: 21, origin: "cli",
    trail: [[620, null, null, null, "working"], [600, "review", null, null, "working"]],
    request: "Relire le travail d’hier sur la synchro des photos",
    model: OPUS, effort: "medium", perms: "default", blockers: ["not-done", "subagents"],
    subagents: [{ type: "selo-flow:reviewer", task: "relecture de 4 commits", phase: "working" }] },
  // The mockup and iterate colours (help FR-11): a mockup iterated turn by turn, a fastlane's iterate loop (`session` BR-22).
  { id: "e4b7c1d2-8a3f-4e60-b95d-2c1f0a7e6d34", project: "atelier-web", flow: "free", skill: "mockup", phase: "awaiting-answer", age: 90,
    trail: [[1500, "mockup", null, null, "working"], [1320, "mockup", null, null, "awaiting-answer"], [1200, "mockup", null, null, "working"], [1100, "mockup", null, null, "awaiting-answer"], [400, "mockup", null, null, "working"], [90, "mockup", null, null, "awaiting-answer"]],
    request: "Une fiche produit avec la galerie à gauche et le choix de la taille toujours visible",
    question: "Autre chose, ou on valide ?",
    model: OPUS, effort: "medium", perms: "default", blockers: ["not-done", "question", "dirty-files"],
    files: [".planning/mockups/2026-10-24-product-sheet.html"] },
  { id: "5a9d3e17-c240-4b8f-a6d1-7e0b2f94c58a", project: "selo-ops", flow: "fastlane", skill: "fastlane", phase: "awaiting-answer", age: 35,
    mode: "iterate",
    trail: [[900, "fastlane", null, null, "working"], [780, "fastlane", null, "code", "awaiting-answer"], [600, "fastlane", null, "code", "working"], [35, "fastlane", null, "code", "awaiting-answer"]],
    request: "Resserrer les lignes de la liste des sessions", substep: "code",
    question: "Autre chose, ou on valide ?",
    model: OPUS, effort: "medium", perms: "acceptEdits", blockers: ["not-done", "question", "dirty-files"],
    files: ["web/src/features/sessions/ui/SessionList.module.css"] },
  { id: "0d5e8b27-6a1c-4f93-8e42-c7b0a3d9f1e6", project: "selo-ops", flow: "blueprint", skill: "blueprint", phase: "job-done", age: 240,
    request: "Archiver une session à la main quand son travail est fini", blueprint: "2026-10-22-session-archive",
    next: "/selo-flow:build .planning/blueprints/2026-10-22-session-archive.md",
    nextSteps: [
      ["Construire les 2 étapes, de préférence dans une nouvelle session", "/selo-flow:build .planning/blueprints/2026-10-22-session-archive.md"],
      ["Relire le blueprint avant de le construire", "/selo-flow:review blueprint .planning/blueprints/2026-10-22-session-archive.md"],
    ],
    recap: "Blueprint de l’archivage manuel prêt : 2 étapes, api puis web.",
    model: OPUS, effort: "high", perms: "default", blockers: [],
    commits: [{ sha: "a41c9e2", subject: "docs(session-archive): blueprint — manual archive" }],
    files: [".planning/blueprints/2026-10-22-session-archive.md"] },
  { id: LEDGER_ORCHESTRATOR, project: "ledger-api", flow: "free", skill: "grill", phase: "turn-ended", age: 1020, origin: "cli", stoppedAge: 1000,
    request: "Export CSV des factures", model: SONNET, effort: "medium", perms: "default", blockers: ["not-done"] },
  { id: LEDGER_RESEARCHER, project: "ledger-api", flow: "free", phase: "turn-ended", age: 1800, origin: "cli", stoppedAge: 1790,
    request: "Comment la balance mensuelle traite-t-elle les avoirs ?", model: SONNET, effort: "medium", perms: "auto", blockers: [] },
  { id: HARBOR_QA_TESTER, project: "harbor-mobile", flow: "free", skill: "try", phase: "turn-ended", age: 2400, origin: "cli", stoppedAge: 2390,
    request: "Le tri des arrêts suit l’ordre de passage", model: SONNET, effort: "medium", perms: "auto", blockers: [] },
  { id: HARBOR_RESEARCHER, project: "harbor-mobile", flow: "free", phase: "turn-ended", age: 7140, origin: "cli", stoppedAge: 7130,
    request: "Comment rendre la synchronisation des tournées plus rapide ?", model: SONNET, effort: "medium", perms: "auto", blockers: [] },
  { id: HARBOR_BUG_RESEARCH, project: "harbor-mobile", flow: "free", phase: "turn-ended", age: 10800, origin: "cli", stoppedAge: 10560,
    request: "Le tri des arrêts revient à l'ordre alphabétique après un rafraîchissement", model: SONNET, effort: "medium", perms: "auto", blockers: [] },
  { id: HARBOR_BUG_RESEARCH_RUNNING, project: "harbor-mobile", flow: "free", phase: "working", age: 120, origin: "cli",
    request: "La carte reste vide hors connexion", model: SONNET, effort: "medium", perms: "auto", blockers: [] },
  // `workbench` FR-02, sessions-live FR-105: a worktree's work squashed, its landing entry « Prêt » (`project` BR-07).
  { id: "5c8e2a71-d4f9-4b36-a0e7-91b3f6d2c845", project: "atelier-web", worktree: "size-guide", flow: "pilot", skill: "build", mode: "autonomous", phase: "job-done", age: 900, origin: "cli",
    request: "Ajouter un guide des tailles sur la fiche produit", model: OPUS, effort: "high", perms: "auto", blockers: [],
    recap: "Guide des tailles ajouté sur la fiche produit, travail squashé et prêt à merger.",
    // sessions-live FR-183: a child of harbor-mobile's dev agent, its « Action suivante » handed to the dev agent by default.
    next: "/selo-flow:fastlane Guide des tailles : ajouter les mesures en centimètres --worktree size-guide",
    commits: [{ sha: "3e8f1a6", subject: "feat(size-guide): size guide on the product page" }],
    files: ["web/src/features/catalog/ui/SizeGuide.tsx", ".planning/pages/product.md"] },
  // `session` BR-93, sessions-live FR-216 to FR-219: two works « Review attendue » whose entries are « Retenu » (`project`
  // BR-20), one functional with its points, one with its code to read; a plan to read; a « Terminé » saying why.
  { id: REVIEW_FUNCTIONAL, project: "atelier-web", worktree: "tab-color", flow: "pilot", skill: "build", mode: "autonomous", phase: "job-done", age: 540, origin: "cli",
    request: "Couleur de la marque dans l’onglet du navigateur", model: OPUS, effort: "high", perms: "auto", blockers: [],
    recap: "L’onglet du navigateur prend la couleur de la marque.", commits: [{ sha: "6b1e9d4", subject: "feat(tab-color): brand colour in the browser tab" }],
    files: ["web/src/app/favicon.ts", "web/index.html", ".planning/domain/app.md"], review: { kind: "functional", reason: "2 choix pris sans toi" } },
  { id: REVIEW_CODE, project: "atelier-web", worktree: "returns-label", flow: "pilot", skill: "fastlane", mode: "autonomous", phase: "job-done", age: 360, origin: "cli",
    request: "Étiquette de retour imprimable depuis la commande", model: OPUS, effort: "high", perms: "auto", blockers: [],
    recap: "Une étiquette de retour s’imprime depuis le détail de la commande.", commits: [{ sha: "8c2f0a5", subject: "feat(returns-label): printable return label" }],
    files: ["api/drizzle/0007_return_labels.sql", "api/src/features/returns/returns.service.ts", "web/src/features/orders/ui/ReturnLabel.tsx"],
    review: { kind: "code", reason: "Code à relire : migration de base (table des retours)" } },
  { id: REVIEW_PLAN, project: "atelier-web", flow: "blueprint", skill: "blueprint", phase: "job-done", age: 720,
    request: "Points de fidélité sur chaque commande", blueprint: "2026-12-10-loyalty-points", model: OPUS, effort: "high", perms: "auto", blockers: [],
    recap: "Blueprint des points de fidélité prêt : 2 étapes, api puis web.", review: { kind: "plan", reason: "plan à relire, aucun code écrit" } },
  { id: DONE_WITHOUT_REVIEW, project: "atelier-web", flow: "fastlane", skill: "fastlane", phase: "job-done", age: 1320,
    request: "Trier les produits par nouveauté", model: SONNET, effort: "medium", perms: "acceptEdits", blockers: [],
    recap: "Le catalogue se trie par nouveauté, la plus récente d’abord.", commits: [{ sha: "2d7a4e1", subject: "feat(catalog): sort by newest" }],
    files: ["web/src/features/catalog/ui/SortMenu.tsx"], review: { kind: "none", reason: "rien de risqué (1 fichier), aucun choix pris sans toi" } },
  { id: LAUNCH_FAILED, project: "atelier-web", flow: "fastlane", skill: "fastlane", phase: "job-done", age: 540,
    request: "Le filtre par taille se vide quand on revient en arrière", model: SONNET, effort: "medium", perms: "acceptEdits", blockers: [],
    recap: "Le filtre par taille garde la sélection après un retour arrière.",
    commits: [{ sha: "c7d21f0", subject: "fix(catalog): keep size filter on back navigation" }],
    files: ["web/src/features/catalog/ui/SizeFilter.tsx", ".planning/pages/catalog.md"] },
  { id: "d3b16f74-e0a9-4c25-87d1-4f9e2b6c0a58", project: "selo-ops", flow: "free", phase: "job-done", age: 7500,
    earlier: ["Pourquoi cette session n’a qu’une demande ?", null, "fait un .bat stp"],
    request: "Ajouter un script npm run app:demo à la racine", model: null, effort: "low", perms: "acceptEdits", blockers: ["dirty-files"],
    recap: "Script app:demo ajouté : il lance l’API et le web en démo, sur le créneau du worktree.",
    commits: [{ sha: "9b0e4d3", subject: "tools(tooling): add app:demo script" }, { sha: "e5c3a9b", subject: "docs(app): changelog" }], files: ["package.json", "selo-run.mjs"] },
  { id: "48e0a6d1-7b2c-4f39-a5e8-0c9d3f7b2e16", project: "harbor-mobile", flow: "free", skill: "try", phase: "turn-ended", age: 2040,
    request: "Tester la connexion avec le compte livreur", model: SONNET, effort: "low", perms: "default", blockers: ["not-done", "background-tasks"],
    recap: "Connexion du compte livreur vérifiée ; la démo tourne encore sur le port 5191." },
  { id: "f5a2c938-1d6e-4b70-9c3f-8e4b0a7d6c21", project: "ledger-api", flow: "blueprint", skill: "build", phase: "job-done", age: 1500,
    request: ".planning/blueprints/2026-10-19-payment-reminders.md", blueprint: "2026-10-19-payment-reminders",
    model: OPUS, effort: "high", perms: "auto", blockers: ["background-tasks"],
    recap: "Relances à J+15 et J+30 envoyées par la tâche du matin ; spec facture mise à jour.",
    commits: [
      { sha: "3e8a1f6", subject: "feat(payment-reminders): api — reminders job" },
      { sha: "b52c0d9", subject: "feat(payment-reminders): web — reminders on the invoice page" },
      { sha: "7f41e2a", subject: "docs(payment-reminders): spec merged" },
    ] },
  { id: "1e7b3c90-5a4d-4e82-b0f6-d2c8a9e41f37", project: "selo-ops", flow: "fastlane", skill: "fastlane", phase: "job-done", age: 10800, isClosed: true,
    request: "Bouton thème clair / sombre dans l’en-tête", model: SONNET, effort: "medium", perms: "acceptEdits", blockers: [],
    recap: "Le thème se choisit dans l’en-tête et reste mémorisé.", commits: [{ sha: "4c9d2e1", subject: "feat(app): theme switch in the header" }] },
  // `session` BR-28, sessions-live FR-126: a terminal session the person quit, its folder there: it takes a reply.
  { id: TERMINAL_CLOSED, project: "ledger-api", flow: "free", phase: "turn-ended", age: 5400, isClosed: true, origin: "terminal",
    request: "Lister les factures en double du mois dernier", recap: "Trois doublons trouvés, tous du 12 octobre.",
    model: SONNET, effort: "medium", perms: "default", blockers: [] },
  // `session` BR-54: a terminal session still open in its terminal: its « Répondre » greyed with its reason.
  { id: TERMINAL_HELD, project: "atelier-web", flow: "free", phase: "turn-ended", age: 300, origin: "terminal", isHeldByTerminal: true,
    request: "Vérifier les traductions manquantes du panier", recap: "Deux libellés manquent en anglais.",
    model: OPUS, effort: "high", perms: "default", blockers: [] },
  { id: "8a4d0f62-c9e1-4b37-a2d5-6f3b8e0c7a94", project: "atelier-web", flow: "free", phase: "stopped", age: 14400, isClosed: true,
    request: "Essayer Vite 6 sur le front", error: "npm ci : ERESOLVE, impossible de résoudre la dépendance @vitejs/plugin-react",
    model: SONNET, effort: "low", perms: "default", blockers: ["not-done", "dirty-files"], files: ["web/package.json"] },
  // sessions-live FR-254: stopped by the usage limit, its resume planned (`quotaResumes` below); « Quota atteint » once the CLI
  // mode is on, « Arrêtée » while it is off.
  { id: QUOTA_WAITING, project: "ledger-api", flow: "free", phase: "stopped", age: 240, origin: "cli",
    request: "Rapprocher les virements du mois avec les factures", error: "rate_limit",
    model: OPUS, effort: "high", perms: "auto", blockers: ["not-done"] },
  { id: STATS_DEVELOPER, project: "selo-ops", worktree: "stats", isWorktreeGone: true, flow: "blueprint", skill: "build", phase: "job-done", age: 260000, isClosed: true,
    request: ".planning/blueprints/2026-11-01-stats.md", blueprint: "2026-11-01-stats", model: OPUS, effort: "high", perms: "auto", blockers: [],
    recap: "Page « Statistiques » livrée : les sessions de la semaine, api puis web, prête à merger.",
    commits: [{ sha: STATS_PR_SHA, subject: "feat(stats): statistics page" }] },
  { id: TRAIN_LANDED[0].sessionId, project: "harbor-mobile", worktree: TRAIN_LANDED[0].worktree, flow: "pilot", skill: "build", mode: "autonomous", phase: "job-done", age: 1500, origin: "cli",
    request: "Ajouter une note libre sur chaque arrêt de tournée", model: OPUS, effort: "high", perms: "auto", blockers: [],
    recap: "Note libre ajoutée sur chaque arrêt, travail squashé et prêt à merger.",
    commits: [{ sha: TRAIN_LANDED[0].sha, subject: "feat(stop-notes): free note on each stop" }] },
  { id: TRAIN_LANDED[1].sessionId, project: "harbor-mobile", worktree: TRAIN_LANDED[1].worktree, flow: "pilot", skill: "fastlane", phase: "job-done", age: 1200, origin: "cli",
    request: "Faire signer le livreur à la remise du colis", model: SONNET, effort: "medium", perms: "auto", blockers: [],
    recap: "Signature du livreur demandée à la remise, travail squashé et prêt à merger.",
    commits: [{ sha: TRAIN_LANDED[1].sha, subject: "feat(driver-signature): driver signs on delivery" }] },
  { id: STEP_FRAMING, project: "harbor-mobile", worktree: "delivery-slots", flow: "blueprint", skill: "blueprint", phase: "awaiting-answer", age: 240, origin: "cli",
    request: "/selo-flow:blueprint Choisir un créneau de livraison à la commande", question: "Les créneaux suivent-ils les tournées du jour ? (A) oui — recommandé · (B) non",
    model: OPUS, effort: "high", perms: "auto", blockers: ["not-done", "question"] },
  { id: STEP_REVIEW, project: "harbor-mobile", worktree: "stop-photos-zoom", flow: "fastlane", skill: "fastlane", phase: "job-done", age: 1100, origin: "cli",
    request: "/selo-flow:fastlane Zoomer sur une photo de preuve", model: SONNET, effort: "medium", perms: "auto", blockers: [],
    recap: "Zoom sur les photos de preuve, travail squashé et prêt à merger.",
    commits: [{ sha: "a4c6e80", subject: "feat(stop-photos): zoom on a proof photo" }],
    // `workbench` FR-76: its ticket #11 « Review attendue », amber in « Review », with « Relire ».
    review: { kind: "functional", reason: "1 choix pris sans toi" } },
  { id: STEP_SECOND, project: "harbor-mobile", worktree: "tour-filter", flow: "free", phase: "working", age: 60, origin: "cli",
    request: "Le filtre doit aussi garder les arrêts sans colis.", model: SONNET, effort: "medium", perms: "auto", blockers: ["not-done"] },
  { id: TRAIN, project: "harbor-mobile", flow: "free", phase: "working", age: 300, origin: "cli",
    request: "Land the release train stop-notes +2: the worktrees stop-notes, driver-signature, route-export, in this order, on the base branch", model: SONNET, effort: "medium", perms: "auto", blockers: ["not-done"],
    trail: [[300, null, null, null, "working"], [150, null, null, null, "awaiting-answer"], [90, null, null, null, "working"]],
    commits: [{ sha: "e4a90c2", subject: TRAIN_LANDED[0].subject, ago: 200 }] },
  { id: STATS_LANDING, project: "selo-ops", flow: "free", phase: "job-done", age: 259000, isClosed: true, origin: "cli",
    request: "Land the worktree stats on the base branch, following the sections « Who lands » of selo-flow's reference/rules-landing.md and « Where commits go » of its reference/rules-commits.md", model: SONNET, effort: "medium", perms: "auto", blockers: [],
    recap: "Worktree stats mergé sur main en v0.5, worktree et branche supprimés.",
    commits: [{ sha: STATS_PR_SHA, subject: "feat(stats): statistics page" }] },
  // `project` BR-11: the session that developed the open « landed-prs » PR (its landing entry « Prêt »).
  { id: "7d4f1b26-a83e-4c50-b9d7-1e6a2c8f0b35", project: "selo-ops", worktree: "landed-prs", flow: "pilot", skill: "build", mode: "autonomous", phase: "job-done", age: 1300, origin: "cli",
    request: "Lister les PR validées dans le Dashboard Projet", model: OPUS, effort: "high", perms: "auto", blockers: [],
    recap: "Liste « Validées » ajoutée au Dashboard Projet, travail squashé et prêt à merger.",
    commits: [{ sha: OPEN_PR_SHA, subject: "feat(landed-prs): « Validées » list" }],
    files: ["web/src/features/workbench/ui/LandedList.tsx", "package.json"] },
  // sessions-live FR-125: a closed CLI session « Arrêtée » in a folder that exists, « Reprendre » while the CLI mode is on.
  { id: "c06f9b3e-2d7a-4e18-95c4-a8e1d3b70f52", project: "ledger-api", flow: "blueprint", skill: "blueprint", phase: "stopped", age: 20000, isClosed: true, origin: "cli",
    request: "Multi-devises sur les factures", model: OPUS, effort: "high", perms: "default", blockers: ["not-done"] },
  { id: "93b5e7a2-0c4f-4d16-8b9e-2a7d1f6c5e08", project: "selo-ops", flow: "blueprint", skill: "build", phase: "job-done", age: 93000, archivedAge: 90000,
    request: ".planning/blueprints/2026-10-20-ops-export.md", blueprint: "2026-10-20-ops-export",
    model: OPUS, effort: "high", perms: "auto", blockers: [], recap: "L’API lit l’export ops et sert la liste des projets.",
    commits: [{ sha: "e1f7a30", subject: "feat(ops-export): api — read the ops export" }] },
  { id: "27d8c4f1-6b3e-4a05-9f2d-c1e0b8a5d374", project: "ledger-api", flow: "fastlane", skill: "fastlane", phase: "job-done", age: 101000, archivedAge: 100000,
    request: "Corriger le tri des factures par date", model: SONNET, effort: "medium", perms: "acceptEdits", blockers: [],
    recap: "Les factures se trient par date d’émission, la plus récente d’abord.", commits: [{ sha: "5d2b8c7", subject: "fix(invoices): sort by issue date" }] },
  { id: "b4e1a8d6-9f0c-4372-a5b8-3d6e2c9f1a70", project: "harbor-mobile", flow: "fastlane", skill: "fastlane", phase: "job-done", age: 182000, archivedAge: 180000,
    request: "Icône de l’app en mode sombre", model: SONNET, effort: "low", perms: "acceptEdits", blockers: [],
    recap: "Icône sombre ajoutée pour iOS et Android.", commits: [{ sha: "0a9f3e4", subject: "feat(app): dark app icon" }] },
  { id: PAST_WORKER_SESSIONS[0]!, project: "selo-ops", flow: "free", phase: "working", age: 240, origin: "cli", isInBackground: true, name: "Worker Vérificateur",
    request: "Tu es le « Vérificateur » de Selo Ops : vérifie les sessions de ce lot.",
    model: OPUS, effort: "high", perms: "auto", blockers: ["not-done"] },
  { id: PAST_WORKER_SESSIONS[1]!, project: "selo-ops", flow: "free", phase: "turn-ended", age: 7200, archivedAge: 600, origin: "cli", name: "Worker Vérificateur",
    request: "Tu es le « Vérificateur » de Selo Ops : vérifie les sessions de ce lot.",
    recap: "Deux sessions vérifiées, aucune correction à proposer.", model: OPUS, effort: "high", perms: "auto", blockers: [] },
  { id: PAST_WORKER_SESSIONS[2]!, project: "selo-ops", flow: "free", phase: "turn-ended", age: 30000, archivedAge: 7300, origin: "cli", name: "Worker Vérificateur",
    request: "Tu es le « Vérificateur » de Selo Ops : vérifie les sessions de ce lot.",
    recap: "Une correction proposée dans le journal des propositions.", model: OPUS, effort: "high", perms: "auto", blockers: [] },
  // `workbench` FR-29: harbor-mobile's recettes, one per state (`qa` BR-05), their last messages seeded by `seedQaTranscript`.
  { id: QA_RUNNING, project: "harbor-mobile", flow: "free", skill: "try", phase: "working", age: 30, origin: "cli", name: "harbor-mobile/qa",
    request: "/selo-flow:try Recette « Libre »", model: SONNET, effort: "medium", perms: "auto", blockers: ["not-done"] },
  { id: QA_REPORTED, project: "harbor-mobile", flow: "free", skill: "try", phase: "job-done", age: 3600, origin: "cli", name: "harbor-mobile/qa",
    request: "/selo-flow:try Recette « Libre »", recap: "Recette libre de harbor-mobile terminée, rapport prêt.", model: SONNET, effort: "medium", perms: "auto", blockers: [] },
  { id: QA_MALFORMED, project: "harbor-mobile", flow: "free", skill: "try", phase: "job-done", age: 8400, origin: "cli", name: "harbor-mobile/qa",
    request: "/selo-flow:try Recette « Ciblée »", model: SONNET, effort: "medium", perms: "auto", blockers: [] },
  { id: QA_NO_REPORT, project: "harbor-mobile", flow: "free", skill: "try", phase: "stopped", age: 13800, origin: "cli", name: "harbor-mobile/qa",
    request: "/selo-flow:try Recette « Ciblée »", model: SONNET, effort: "medium", perms: "auto", blockers: ["not-done"] },
  // `session` BR-96 to BR-99: atelier-web's guided reviews (`demo.guided.ts`).
  ...GUIDED_SESSIONS.map((s): DemoSession => ({
    id: s.id, project: "atelier-web", worktree: s.worktree, flow: "fastlane", skill: "fastlane", phase: s.phase, age: s.age, origin: "cli",
    request: `/selo-flow:fastlane ${s.request} --guided-review --worktree ${s.worktree}`, model: OPUS, effort: "high", perms: "auto", blockers: s.phase === "working" ? ["not-done"] : ["not-done", "dirty-files"], guided: s,
  })),
  { id: REFERENCES, project: "harbor-mobile", flow: "free", phase: "working", age: 45, origin: "cli", isInBackground: true,
    request: REFERENCES_REQUEST, model: SONNET, effort: "medium", perms: "auto", blockers: ["not-done"] },
  { id: REFERENCES_TWIN, project: "harbor-mobile", flow: "free", phase: "turn-ended", age: 5000, origin: "cli",
    request: REFERENCES_REQUEST, recap: "Première relecture faite, trois libellés à raccourcir.", model: SONNET, effort: "medium", perms: "auto", blockers: [] },
];

// What some sessions consumed (`session` BR-18 to BR-20); the others' files have no `usage` key, as a run before its
// first stop. `scale`: the current run's total tokens; `model`: the one its usage names (the session's
// export model may be null); `prompts`: how many the run lists, 50 being the most the export keeps; `agents`: the real
// model of each subagent, null for one stopped by Esc (no usage).
interface DemoUsage {
  scale: number;
  model: string;
  prompts: number;
  isProvisional?: boolean;
  isPartial?: boolean;
  hasUntimedPrompt?: boolean;
  agents?: (string | null)[];
  // The run's tools, `TOOLS` when absent.
  tools?: string[];
}

const HAIKU = "claude-haiku-5-5";

const USAGE: Record<string, DemoUsage> = {
  "7c3a9e51-0f2b-4d84-a6e7-b19d4c2f8a03": { scale: 1_234_567, model: OPUS, prompts: 6, isProvisional: true, agents: [HAIKU, OPUS] },
  "3f9c2a71-5b0e-4d8a-9c1f-a2e7b6d40c13": { scale: 4_800_000, model: OPUS, prompts: 50, agents: [HAIKU] },
  "5a6e3d92-81bf-4c07-9e2a-d4f1b0c87e36": { scale: 2_600_000, model: OPUS, prompts: 3, isPartial: true, agents: [null] },
  [LAUNCH_FAILED]: { scale: 34_000, model: SONNET, prompts: 2, hasUntimedPrompt: true },
  "d3b16f74-e0a9-4c25-87d1-4f9e2b6c0a58": { scale: 999, model: SONNET, prompts: 1 },
  // sessions-live FR-185: the dev agent's turn, its Selo Ops tools in « Outils » (`seedDevAgentExchange`).
  [ORCHESTRATOR]: {
    scale: 90_000, model: OPUS, prompts: 1,
    tools: ["land", "list_landings", "update_ticket", "hand_off"].map((t) => `mcp__plugin_selo-flow_selo-ops__${t}`).concat("Read"),
  },
};

const TOOLS = ["Read", "Edit", "Bash", "Grep", "advisor", "Write", "Glob"];
const SKILLS: { name: string; how: string }[] = [
  { name: "selo-flow:build", how: "command" },
  { name: "write-api-tests", how: "tool" },
  { name: "caveman", how: "preloaded" },
  { name: "drizzle-migrations", how: "tool" },
  { name: "selo-flow:review", how: "command" },
  { name: "artifact-design", how: "tool" },
  { name: "dataviz", how: "tool" },
];

type Tokens = ExportUsage["tokens"];
const KINDS = ["input", "cacheRead", "cacheWrite", "output"] as const;
// Cache reads dominate a long run, as in a real transcript.
const tokensOf = (total: number): Tokens => {
  const input = Math.round(total * 0.01);
  const cacheWrite = Math.round(total * 0.09);
  const output = Math.round(total * 0.04);
  return { input, cacheRead: total - input - cacheWrite - output, cacheWrite, output };
};
const plus = (a: Tokens, b: Tokens): Tokens => ({
  input: a.input + b.input, cacheRead: a.cacheRead + b.cacheRead, cacheWrite: a.cacheWrite + b.cacheWrite, output: a.output + b.output,
});
const totalOf = (t: Tokens) => KINDS.reduce((n, k) => n + t[k], 0);

// The export sums every run into the session's totals, per model too.
function sumUsage(usages: ExportUsage[]): ExportUsage {
  const byModel = new Map<string, ExportUsage["byModel"][number]>();
  let tokens = tokensOf(0);
  let calls = 0;
  for (const u of usages) {
    calls += u.calls;
    tokens = plus(tokens, u.tokens);
    for (const m of u.byModel) {
      const cur = byModel.get(m.model) ?? { model: m.model, calls: 0, tokens: tokensOf(0) };
      byModel.set(m.model, { model: m.model, calls: cur.calls + m.calls, tokens: plus(cur.tokens, m.tokens) });
    }
  }
  return { calls, tokens, byModel: [...byModel.values()].sort((a, b) => totalOf(b.tokens) - totalOf(a.tokens)) };
}

// A main run's usage, its prompts sharing its calls; a run listing 50 prompts had more, its totals counting them all.
function runUsageOf(u: DemoUsage, at: (secondsAgo: number) => string, age: number): ExportRunUsage {
  const isCut = u.prompts >= 50;
  const promptCalls = 3;
  const calls = u.prompts * promptCalls + (isCut ? 40 : 0);
  const tokens = tokensOf(u.scale);
  const promptTokens = tokensOf(Math.round(u.scale / (u.prompts + (isCut ? 13 : 0))));
  const prompts = Array.from({ length: u.prompts }, (_, i) => ({
    at: u.hasUntimedPrompt && i === 0 ? null : at(age + 600 - i * Math.floor(540 / u.prompts)),
    calls: promptCalls,
    tokens: promptTokens,
  }));
  return {
    calls, tokens,
    byModel: [{ model: u.model, calls, tokens }],
    tools: (u.tools ?? TOOLS).map((name, i) => ({ name, count: Math.max(1, Math.round(calls / (i + 2))) })),
    skills: SKILLS.slice(0, u.prompts > 2 ? SKILLS.length : 2).map((s, i) => ({ ...s, count: Math.max(1, 4 - i) })),
    prompts, settled: !u.isProvisional, partial: u.isPartial ?? false,
  };
}

// An earlier main run: fewer tools than the current one, a skill and a prompt of its own (sessions-live FR-33, FR-38).
function earlierUsageOf(model: string, scale: number, prompt: string): ExportRunUsage {
  const tokens = tokensOf(scale);
  return {
    calls: 7, tokens, byModel: [{ model, calls: 7, tokens }],
    tools: [{ name: "Edit", count: 4 }, { name: "Grep", count: 2 }, { name: "Read", count: 1 }],
    skills: [{ name: "selo-flow:fastlane", count: 1, how: "command" }], prompts: [{ at: prompt, calls: 7, tokens }], settled: true, partial: false,
  };
}

function agentUsageOf(model: string, scale: number): ExportRunUsage {
  const tokens = tokensOf(scale);
  return {
    calls: 9, tokens, byModel: [{ model, calls: 9, tokens }], tools: [{ name: "Bash", count: 6 }, { name: "Read", count: 3 }],
    skills: [], prompts: [], settled: true, partial: false,
  };
}

// Sessions outside selo (`session` BR-12): Claude Code's status files (the demo's own pid, so they count as alive) and
// transcripts. `folder`: a selo project's (joins its block), a worktree of one (through a `.git` file), a repository
// without selo, or a folder in no repository.
interface DemoOutside {
  id: string;
  folder: { project: string; worktree?: string } | { repository: string } | { scratch: string };
  status: "busy" | "waiting" | "idle";
  age: number;
  prompt: string;
  model: string;
}

const OUTSIDE: DemoOutside[] = [
  { id: "4c1e9a27-8b3d-4f60-a2d5-7e0b6c9f3a18", folder: { project: "selo-ops" }, status: "busy", age: 40,
    prompt: "Pourquoi le rafraîchissement rate parfois un changement d’état ?", model: OPUS },
  { id: "e8b2d5f0-3a7c-4e19-9d64-1f0a8c2b7e53", folder: { project: "selo-ops", worktree: "duration-chart" }, status: "waiting", age: 150,
    prompt: "Essayer un graphique des durées de tour par projet", model: SONNET },
  { id: "7a3f0c64-d29e-4b81-b5c7-08e4f1a6d2b9", folder: { repository: "weather-cli" }, status: "idle", age: 420,
    prompt: "Ajouter une option --json à la commande today", model: SONNET },
  { id: "b06d4e81-5c2a-4f37-8e9b-a3c7f2d10e64", folder: { scratch: "notes" }, status: "idle", age: 900,
    prompt: "Résume ces notes de réunion en cinq points", model: OPUS },
];

const keyOf = (root: string) => root.replace(/[^A-Za-z0-9]/g, "-");

function writeJson(dir: string, name: string, data: unknown) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, name), JSON.stringify(data, null, 2) + "\n");
}

// `session` BR-25: a session started in the terminal has no origin nor link, « Ouvrir » copies the resume command; a CLI
// one carries its job id and its Remote Control session; the others were started by the desktop app, their desktop id
// derived from their id.
const linkOf = (s: DemoSession): SessionLink =>
  s.origin === "cli"
    ? { sessionId: s.id, origin: "cli", jobId: s.id.slice(0, 8), bridgeSessionId: `session_01${s.id.replace(/-/g, "").slice(0, 22)}`, desktopSessionId: null }
    : { sessionId: s.id, origin: "app", jobId: null, bridgeSessionId: null, desktopSessionId: `local_${s.id}` };

// A repository's `.git` folder, or a worktree's `.git` file leading to its own git dir in the repository's.
function writeRepository(root: string, branch: string) {
  mkdirSync(join(root, ".git"), { recursive: true });
  writeFileSync(join(root, ".git", "HEAD"), `ref: refs/heads/${branch}\n`);
}

// A project's repository with one empty commit on its branch, so its « Livré » reads an empty history (workbench FR-42)
// rather than git failing; without git, the `.git` folder alone.
function writeProjectRepository(root: string, branch: string) {
  try {
    mkdirSync(root, { recursive: true });
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, stdio: "ignore" });
    git("init", "-q", "-b", branch);
    git("-c", "user.name=Demo", "-c", "user.email=demo@example.com", "-c", "commit.gpgsign=false", "commit", "-q", "--allow-empty", "-m", "chore(tooling): start");
  } catch {
    writeRepository(root, branch);
  }
}

function writeWorktree(repository: string, root: string, name: string) {
  const gitDir = join(repository, ".git", "worktrees", name);
  mkdirSync(gitDir, { recursive: true });
  mkdirSync(root, { recursive: true });
  writeFileSync(join(gitDir, "HEAD"), `ref: refs/heads/claude/${name}\n`);
  writeFileSync(join(gitDir, "commondir"), "../..\n");
  // `project` BR-07: git's record of the worktree's folder.
  writeFileSync(join(gitDir, "gitdir"), `${root}/.git\n`);
  writeFileSync(join(root, ".git"), `gitdir: ${gitDir}\n`);
}

// A real repository, so the « Ajouter un script npm run app:demo » session's files show their diff:
// its commit, then an uncommitted change. Gives the real sha of each demo sha it commits; without git, a plain folder.
const DEMO_RUN_SCRIPT = `import { spawn } from "node:child_process";

const demo = process.argv.includes("--demo");
spawn("node", ["run.mjs", ...(demo ? ["--demo"] : [])], { stdio: "inherit" });
`;

function writeDiffRepository(root: string, branch: string): Map<string, string> {
  try {
    mkdirSync(root, { recursive: true });
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    git("init", "-q", "-b", branch);
    const config: [string, string][] = [["user.name", "Demo"], ["user.email", "demo@example.com"], ["commit.gpgsign", "false"], ["core.autocrlf", "false"]];
    for (const [key, value] of config) git("config", key, value);
    const commit = (subject: string, files: Record<string, string>) => {
      for (const [file, content] of Object.entries(files)) writeFileSync(join(root, file), content);
      git("add", "--", ...Object.keys(files));
      git("commit", "-q", "-m", subject);
      return git("rev-parse", "--short", "HEAD");
    };
    // `workbench` FR-58: the manifest whose base branch the Dashboard Projet's « Réglages » changes.
    commit("chore(tooling): start", { "selo.yaml": "selo: 3.10.0\nname: selo-ops\nbase_branch: main\n", "package.json": `{
  "name": "selo-ops",
  "private": true,
  "scripts": {
    "app": "node selo-run.mjs"
  }
}
` });
    const sha = commit("tools(tooling): add app:demo script", {
      "package.json": `{
  "name": "selo-ops",
  "private": true,
  "scripts": {
    "app": "node selo-run.mjs",
    "app:demo": "node selo-run.mjs --demo"
  }
}
`,
      "selo-run.mjs": DEMO_RUN_SCRIPT,
    });
    writeFileSync(join(root, "selo-run.mjs"), DEMO_RUN_SCRIPT.replace("run.mjs", "scripts/run.mjs"));
    return new Map([["9b0e4d3", sha]]);
  } catch {
    writeRepository(root, branch);
    return new Map();
  }
}

// sessions-live FR-216: the work « Le code » reviews, a real worktree of atelier-web with its commit, so that its diff
// shows and takes line comments. Gives its real sha; null without git (then a recorded worktree with no diff).
const RETURNS_LABEL_FILES: Record<string, string> = {
  "api/drizzle/0007_return_labels.sql": "CREATE TABLE return_labels (\n  id serial PRIMARY KEY,\n  order_id integer NOT NULL REFERENCES orders(id),\n  printed_at timestamptz NOT NULL DEFAULT now()\n);\n",
  "api/src/features/returns/returns.service.ts": "export function createReturnService({ labels }: { labels: { insert(orderId: number): Promise<void> } }) {\n  return {\n    async printLabel(orderId: number) {\n      await labels.insert(orderId);\n      return { orderId, url: `/returns/${orderId}/label.pdf` };\n    },\n  };\n}\n",
  "web/src/features/orders/ui/ReturnLabel.tsx": "export function ReturnLabel({ orderId, onPrint }: { orderId: number; onPrint(id: number): void }) {\n  return (\n    <button type=\"button\" onClick={() => onPrint(orderId)}>\n      Imprimer l’étiquette de retour\n    </button>\n  );\n}\n",
};

function writeReviewWorktree(repository: string, path: string, name: string): string | null {
  try {
    const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=Demo", "-c", "user.email=demo@example.com", "-c", "commit.gpgsign=false", "-c", "core.autocrlf=false", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    git(repository, "worktree", "add", "-q", "-b", `claude/${name}`, path);
    // `project` BR-07: git records the long form of a temporary folder's path (C:/Users/{name}), the demo's root may be its
    // 8.3 form (C:/Users/NAME~1): the record written as the entry's path, so that the entry never reads « Orphelin ».
    writeFileSync(join(repository, ".git", "worktrees", name, "gitdir"), `${path}/.git\n`);
    for (const [file, content] of Object.entries(RETURNS_LABEL_FILES)) {
      mkdirSync(dirname(join(path, file)), { recursive: true });
      writeFileSync(join(path, file), content);
    }
    git(path, "add", "--", ...Object.keys(RETURNS_LABEL_FILES));
    git(path, "commit", "-q", "-m", "feat(returns-label): printable return label");
    return git(path, "rev-parse", "--short", "HEAD");
  } catch {
    return null;
  }
}

export interface DemoFolders {
  // The ops export the demo writes.
  opsDir: string;
  // Claude Code's status files and transcripts the demo writes, for the sessions outside selo.
  claudeSessionsDir: string;
  claudeProjectsDir: string;
  // Claude Code's list of installed plugins the demo writes: selo at two versions across projects.
  claudePluginsFile: string;
  // Claude Code's user settings file, never the person's: other keys beside the defaults, for the settings window to save into.
  claudeSettingsFile: string;
  // The projects' folders, real ones: a session outside selo finds its repository from its folder.
  codeDir: string;
  // A folder in no repository.
  scratchDir: string;
  // `bug-monitor` BR-06: the bug list the demo's API reads.
  bugsDir: string;
  // `session` BR-55: the attachments folder the demo's API serves, a seeded message's files in it.
  attachmentsDir: string;
}

export async function seedDemo(db: Database, clock: Clock, folders: DemoFolders): Promise<void> {
  const { opsDir } = folders;
  const now = clock.now().getTime();
  const at = (secondsAgo: number) => new Date(now - secondsAgo * 1000).toISOString();
  const ROOT = normRoot(folders.codeDir);
  const repoOf = (project: string) => `${ROOT}/${project}/.git`;
  const rootOf = (s: DemoSession) => (s.worktree ? `${ROOT}/${s.project}/.claude/worktrees/${s.worktree}` : `${ROOT}/${s.project}`);
  for (const [name, p] of Object.entries(PROJECTS)) if (name !== "selo-ops") writeProjectRepository(`${ROOT}/${name}`, p.branch);
  // `projects` FR-38's place B: atelier-web's own flow settings, ignored by git as `settings` BR-10 asks.
  writeJson(`${ROOT}/atelier-web/.claude`, "settings.local.json", { env: { SELO_WORKTREE: "always", SELO_CODE_REVIEW: "always" } });
  mkdirSync(`${ROOT}/atelier-web/.git/info`, { recursive: true });
  appendFileSync(`${ROOT}/atelier-web/.git/info/exclude`, "\n.claude/settings.local.json\n");
  const realShas = writeDiffRepository(`${ROOT}/selo-ops`, PROJECTS["selo-ops"]?.branch ?? "main");
  seedMarketplace(`${ROOT}/selo-ops`);

  // `project` BR-01: each project's planning, its worktrees' own blueprints in their folder.
  const worktreeRootOf = (project: string, name: string) => `${ROOT}/${project}/.claude/worktrees/${name}`;
  for (const [demo, real] of writeMergedWorks(`${ROOT}/atelier-web`)) realShas.set(demo, real);
  const returnsLabelSha = writeReviewWorktree(`${ROOT}/atelier-web`, worktreeRootOf("atelier-web", "returns-label"), "returns-label");
  if (returnsLabelSha !== null) realShas.set("8c2f0a5", returnsLabelSha);
  const guidedBases = writeGuidedWorktrees(`${ROOT}/atelier-web`, (name) => worktreeRootOf("atelier-web", name));
  const planning = new Map(Object.keys(PROJECTS).map((name) => [name, seedPlanning(name, `${ROOT}/${name}`, (w) => worktreeRootOf(name, w), at)]));
  // projects FR-18: selo-ops' changelog committed, so that its Journal's entries show their commit and session.
  if (realShas.size > 0) {
    try {
      const git = (...args: string[]) => execFileSync("git", args, { cwd: `${ROOT}/selo-ops`, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
      git("add", "--", ".planning/changelog.md");
      git("commit", "-q", "-m", "docs(app): changelog");
      realShas.set("e5c3a9b", git("rev-parse", "--short", "HEAD"));
      for (const [demo, real] of seedPrs(`${ROOT}/selo-ops`, at(1200))) realShas.set(demo, real);
      seedLandedWorktrees(`${ROOT}/selo-ops`, new Date(at(3600)));
    } catch {
      // Without git the Journal shows no link, as for the other projects.
    }
  }
  // `workbench` FR-86: last, so that each remote is cloned from the history above.
  seedDemoRemotes(ROOT, join(folders.codeDir, "..", "remotes"));
  // projects FR-05: the selo-feed that wrote each export, the developed one but for one project behind.
  const projectFiles: ProjectFileInput[] = [
    ...Object.entries(PROJECTS).map(([name, p], i) => ({
      schemaVersion: 1 as const, root: `${ROOT}/${name}`, repo: repoOf(name), branch: p.branch, changedCount: p.changed, manifest: { name, selo: DEMO_SELO_OF[name] ?? null },
      selo: i === 1 ? "3.12.0" : DEMO_SELO_FEED_VERSION, baseBranch: p.branch, aheadCount: null, unpushedCount: demoUnpushedOf(name), error: null,
      sheets: planning.get(name)?.sheets ?? [], blueprints: planning.get(name)?.blueprints ?? [], mockups: planning.get(name)?.mockups ?? [],
    })),
    ...SESSIONS.filter((s) => s.worktree && !s.isWorktreeGone).map((s) => ({
      schemaVersion: 1 as const, root: rootOf(s), repo: repoOf(s.project), branch: `claude/${s.worktree}`, changedCount: 2, manifest: { name: s.project, selo: DEMO_SELO_FLOW_VERSION },
      selo: DEMO_SELO_FEED_VERSION, baseBranch: PROJECTS[s.project]?.branch ?? "main", aheadCount: 3, unpushedCount: null, error: null,
      blueprints: planning.get(s.project)?.worktrees.get(s.worktree ?? "") ?? [], mockups: planning.get(s.project)?.worktreeMockups(s.worktree ?? "") ?? [],
    })),
    // `project` BR-04: a repository with no selo planning: no project, its session shows on Sessions live alone.
    { schemaVersion: 1 as const, root: `${ROOT}/weather-cli`, repo: repoOf("weather-cli"), branch: "main", changedCount: 1, manifest: null,
      selo: DEMO_SELO_FEED_VERSION, baseBranch: "main", aheadCount: null, unpushedCount: 2, error: null, sheets: [], blueprints: [] },
  ];
  // `project` BR-10: each file's folder exists, or the reader skips it as gone.
  for (const p of projectFiles) {
    mkdirSync(p.root, { recursive: true });
    writeJson(join(opsDir, "projects"), `${keyOf(p.root)}.json`, p);
  }

  // `project` BR-05: atelier-web runs on slot 0, held by the demo's own process so it reads as live; its worktree's run
  // on slot 1 is stopped, its run on slot 2 live.
  const slotsDir = join(`${ROOT}/atelier-web`, ".git", "selo", "slots");
  const boot = Date.now() - uptime() * 1000;
  writeJson(slotsDir, "0.json", {
    slot: 0, root: `${ROOT}/atelier-web`, pid: process.pid, boot, startedAt: at(1800), stoppedAt: null,
    components: [{ name: "api", mode: "dev", url: "http://localhost:3000", pid: process.pid }, { name: "web", mode: "dev", url: "http://localhost:5173", pid: process.pid }],
  });
  writeJson(slotsDir, "1.json", {
    slot: 1, root: worktreeRootOf("atelier-web", "one-step-checkout"), pid: 1, boot, startedAt: at(7200), stoppedAt: at(5400),
    components: [{ name: "web", mode: "demo", url: "http://localhost:5191", pid: 1 }],
  });
  // sessions-live FR-97: the same worktree now runs its demo on slot 2, so its session shows « Slot 2 » beside its tree.
  writeJson(slotsDir, "2.json", {
    slot: 2, root: worktreeRootOf("atelier-web", "one-step-checkout"), pid: process.pid, boot, startedAt: at(600), stoppedAt: null,
    components: [{ name: "api", mode: "demo", url: "http://localhost:3121", pid: process.pid }, { name: "web", mode: "demo", url: "http://localhost:5201", pid: process.pid }],
  });

  // `project` BR-07, `workbench` FR-02: atelier-web's landing entries, one per status shown, an orphan and an unreadable file.
  const landingsDir = join(`${ROOT}/atelier-web`, ".git", "selo", "landings");
  const landing = (worktree: string, rec: object) => writeJson(landingsDir, `${worktree}.json`, {
    worktree, path: worktreeRootOf("atelier-web", worktree), branch: `claude/${worktree}`, baseBranch: "main", changelog: null, blueprint: null, reason: null, ...rec,
  });
  landing("size-guide", {
    sha: "3e8f1a6", subject: "feat(size-guide): size guide on the product page", readyAt: at(840), status: "ready",
    body: "Stages:\n- **api** — the size chart per product\n- **web** — the « Guide des tailles » panel\n\nSpec: product +FR-12 +FR-13",
    files: ["api/src/features/catalog/sizes.ts", "web/src/features/catalog/ui/SizeGuide.tsx", ".planning/pages/product.md", ".planning/changelog.md"],
    changelog: "- Added — A size guide opens from the product page. ([blueprint](blueprints/2026-10-22-size-guide.md))", blueprint: ".planning/blueprints/2026-10-22-size-guide.md",
  });
  landing("one-step-checkout", {
    sha: "b07c4d2", subject: "feat(one-step-checkout): checkout on one screen", readyAt: at(3600), status: "failed",
    body: "Stages:\n- web — one screen", files: ["web/src/features/checkout/pages/CheckoutPage.tsx"],
    reason: "web/src/features/checkout/pages/CheckoutPage.tsx is modified in the checkout",
  });
  landing("wishlist-v1", {
    sha: "9d41e7c", subject: "feat(wishlist): keep products for later", readyAt: at(86_400 * 3), status: "ready", body: "", files: ["web/src/features/wishlist/WishlistPage.tsx"],
  });
  // `workbench` FR-35: two more « Prêt » entries, so that « Tout merger (3) » shows (`session` BR-56).
  landing("gift-cards", {
    sha: "5c2e9b0", subject: "feat(gift-cards): pay with a gift card", readyAt: at(1500), status: "ready", body: "", files: ["web/src/features/checkout/ui/GiftCard.tsx"],
    changelog: "- Ajouté — Une carte cadeau se règle au paiement.",
  });
  landing("dark-mode", {
    sha: "a81d3f4", subject: "feat(dark-mode): dark theme", readyAt: at(2400), status: "ready", body: "", files: ["web/src/app/theme.css"],
    changelog: "- Ajouté — Le site suit le thème sombre de l’appareil.",
  });
  // `project` BR-17: a landing no landing session holds, « Merge interrompu ».
  landing("stock-alerts", {
    sha: "c93f0a7", subject: "feat(stock-alerts): alert when a product is back", readyAt: at(7200), status: "landing", body: "", files: ["web/src/features/catalog/ui/StockAlert.tsx"],
    changelog: "- Ajouté — Une alerte prévient du retour d’un produit en stock.",
  });
  // `project` BR-20: two entries « Retenu » by their review, as landing.mjs writes it.
  landing("tab-color", {
    sha: "6b1e9d4", subject: "feat(tab-color): brand colour in the browser tab", readyAt: at(500), status: "ready", body: "", files: ["web/src/app/favicon.ts", "web/index.html"],
    changelog: "- Modifié — L’onglet du navigateur prend la couleur de la marque.",
    review: { kind: "functional", reason: "2 choix pris sans toi", points: ["L’onglet prend la couleur du logo de la marque, pas celle de l’état de la page", "Sans marque choisie, l’onglet garde l’icône du site"] },
  });
  landing("returns-label", {
    sha: returnsLabelSha ?? "8c2f0a5", subject: "feat(returns-label): printable return label", readyAt: at(320), status: "ready", body: "", files: ["api/drizzle/0007_return_labels.sql", "web/src/features/orders/ui/ReturnLabel.tsx"],
    changelog: "- Ajouté — Une étiquette de retour s’imprime depuis le détail de la commande.",
    review: { kind: "code", reason: "Code à relire : migration de base (table des retours)", points: [] },
  });
  mkdirSync(landingsDir, { recursive: true });
  writeFileSync(join(landingsDir, "broken.json"), "{ \"worktree\": ");
  // git records the worktrees still there; wishlist-v1's is gone, so its entry reads « Orphelin ».
  for (const name of ["size-guide", "one-step-checkout", "gift-cards", "dark-mode", "stock-alerts", "tab-color", ...(returnsLabelSha === null ? ["returns-label"] : [])]) writeWorktree(`${ROOT}/atelier-web`, worktreeRootOf("atelier-web", name), name);
  // `session` BR-91: harbor-mobile's ticket #11, its work waiting in « File de merge », its session « Job done ».
  for (const name of ["delivery-slots", "stop-photos-zoom", "tour-filter"]) writeWorktree(`${ROOT}/harbor-mobile`, worktreeRootOf("harbor-mobile", name), name);
  writeJson(join(`${ROOT}/harbor-mobile`, ".git", "selo", "landings"), "stop-photos-zoom.json", {
    worktree: "stop-photos-zoom", path: worktreeRootOf("harbor-mobile", "stop-photos-zoom"), branch: "claude/stop-photos-zoom", baseBranch: "develop", sha: "a4c6e80",
    subject: "feat(stop-photos): zoom on a proof photo", body: "", files: ["app/src/features/stops/ProofPhoto.tsx"], changelog: "- Ajouté — Un toucher agrandit la photo de preuve.",
    blueprint: null, readyAt: at(1000), status: "ready", reason: null, sessionId: STEP_REVIEW,
    review: { kind: "functional", reason: "1 choix pris sans toi", points: ["Un double toucher agrandit la photo, un seul toucher la ferme"] },
  });
  // `session` BR-92: #12's session back from « Review » once.
  await createSessionStepRepository(db).save([{ sessionId: STEP_SECOND, step: "building", returns: 1, runId: null, since: new Date(now - 120 * 1000) }]);

  // app FR-21: a program and a model saved, so that « Dicter » runs at once: empty files, the demo's transcriber being a fake.
  const whisperDir = join(folders.scratchDir, "whisper");
  mkdirSync(whisperDir, { recursive: true });
  const appSettings = createAppSettingsRepository(db);
  for (const [which, name] of [["whisperProgram", "whisper-cli.exe"], ["whisperModel", "ggml-demo.bin"]] as const) {
    writeFileSync(join(whisperDir, name), "");
    await appSettings.setWhisperPath(which, join(whisperDir, name));
  }
  // `bug-monitor` BR-17: « Moniteur de bugs : écoute des sessions » on, « Lancer les sessions en CLI » off, so that « Lancer la correction » shows why it
  // waits until the person turns the CLI mode on; the demo never starts a monitor, it records one of its sessions.
  await appSettings.setBugMonitor(true);
  await seedGuidedReadings(createSessionFileReadingRepository(db), now);
  await seedLaunchedReview(createSessionLaunchedReviewRepository(db), now);
  await appSettings.write("bugMonitorState", { sessionId: BUG_MONITOR, events: [] });
  const bugIds = seedBugs(folders.bugsDir, ROOT, at);
  // `dev-agent` BR-10: harbor-mobile's orchestrator is its dev agent, so that its Dashboard Projet's ideas offer « Confier au dev ».
  // Selo Ops' own project has none: its bugs' « Lancer la correction » shows disabled.
  await appSettings.write("devAgents", { [keyOf(`${ROOT}/harbor-mobile`)]: { sessionId: ORCHESTRATOR, predecessors: [] } });
  // `settings` BR-33: its former « Merge automatique » on, read as « Merge : Seul quand rien n'attend » until its first save.
  await appSettings.write("automerge", [keyOf(`${ROOT}/harbor-mobile`)]);
  // `project` BR-42: a « Bloc-notes » already written, every other project's empty.
  await createProjectScratchpadRepository(db).save(keyOf(`${ROOT}/harbor-mobile`), "À voir avec Léa\n- le mode hors connexion\n- la maquette de la carte");
  await seedQaRuns(db, keyOf(`${ROOT}/harbor-mobile`), now, HARBOR_QA_TESTER);
  // app FR-35, FR-36: the centre's notifications, the 3 newest unread, the oldest one's session gone from the export; a
  // default choice and one project on « Aucune ».
  const notified = SESSIONS.filter((s) => ["awaiting-answer", "awaiting-commit", "stopped", "job-done"].includes(s.phase)).slice(0, 5);
  const notifications = createNotificationRepository(db);
  const notice = (sessionId: string, project: string, state: string, title: string, secondsAgo: number) =>
    ({ sessionId, projectId: repoOf(project), projectName: project, state, title, createdAt: new Date(now - secondsAgo * 1000) });
  // `session` BR-75: the title the list reads for them (none of them a landing nor a ticket's session).
  const titleOfDemo = (s: DemoSession) => titleOf({
    name: s.name ?? null, ticket: null, landing: null, request: { text: s.request, isImage: false },
    blueprint: planning.get(s.project)?.blueprints.find((b) => b.name === s.blueprint)?.title ?? null,
  });
  await notifications.add([
    notice("0d9e8f7a-6b5c-4d3e-8f2a-1b0c9d8e7f6a", "atelier-web", "job-done", "Nettoyer les vieux worktrees", 86_400 + 3600),
    // `session` BR-93: a review that waits notifies as « Review attendue ».
    ...notified.map((s, i) => notice(s.id, s.project, s.review !== undefined && s.review.kind !== "none" ? "awaiting-review" : s.phase, titleOfDemo(s), (notified.length - i) * 1500)),
  ]);
  for (const { id } of (await notifications.list()).slice(3)) await notifications.markRead(id, new Date(now));
  await appSettings.write("notifyChoice", { states: ["awaiting-answer", "awaiting-permission", "awaiting-commit", "awaiting-review"], flagged: [], notify: [], projects: { [repoOf("harbor-mobile")]: { mode: "none", states: [] } } });

  const archives = createSessionArchiveRepository(db);
  const notes = createSessionNoteRepository(db);
  const names = createSessionNameRepository(db);
  const stops = createSessionStopRepository(db);
  await createSessionLinkRepository(db).saveMany(SESSIONS.filter((s) => s.origin !== "terminal").map(linkOf));
  // `session` BR-35: a launch stuck on a dialog of Claude Code's start, which the export never sees.
  await createSessionLaunchRepository(db).save({
    sessionId: "3c9e1f7a-5b2d-4e80-9f16-a7d4c2b8e053", jobId: DEMO_STUCK_JOB_ID, folder: `${ROOT}/selo-ops`,
    request: "Mode sélection pour archiver plusieurs sessions d'un coup", launchedAt: new Date(now - 200 * 1000),
  });
  for (const [index, s] of SESSIONS.entries()) {
    const since = at(s.age + 600);
    const commits = (s.commits ?? []).map(({ ago, ...c }) => ({ ...c, sha: realShas.get(c.sha) ?? c.sha, ...(ago === undefined ? {} : { at: at(ago) }) }));
    const current: ExportRun = {
      id: `${s.id}:1`, agentId: null, flow: s.flow, skill: s.skill ?? null, mode: s.mode ?? null, request: s.request, task: null, blueprint: s.blueprint ?? null,
      next: (s.nextSteps ?? []).map(([text, prompt]) => ({ text, prompt })),
      trail: (s.trail ?? []).map(([ago, skill, step, substep, phase]) => ({ at: at(ago), skill, step, substep, phase })),
      ...(s.trailCut === undefined ? {} : { trailCut: s.trailCut }),
      step: s.step ?? null, substep: s.substep ?? null, error: s.error ?? null, phase: s.phase,
      pendingCommit: s.commit ?? null, question: s.question ?? null,
      recap: s.recap ? { text: s.recap, commits } : null, commits,
      ...(s.review === undefined ? {} : { review: s.review }),
      ...(s.guided === undefined ? {} : { guidedReview: guidedMarkOf(s.guided, guidedBases.get(s.id) ?? null, `${ROOT}/${s.project}/.git/selo/guided-reviews/${s.guided.worktree}.json`, at(s.age)) }),
      resumePrompt: s.next ?? null, since, updatedAt: at(s.age),
    };
    const usage = USAGE[s.id];
    if (usage) current.usage = runUsageOf(usage, at, s.age);
    const subagents: ExportRun[] = (s.subagents ?? []).map((a, i) => {
      const agentModel = usage?.agents?.[i];
      return {
        ...current, id: `${s.id}:agent-${i}`, agentId: `agent-${i}`, flow: "free", skill: null, mode: null, next: [], request: a.type, task: a.task, phase: a.phase,
        blueprint: null, pendingCommit: null, question: null, error: null, recap: null, commits: [], resumePrompt: null, since: at(s.age + 300 - i),
        ...(usage ? { usage: agentModel ? agentUsageOf(agentModel, 180_000 - i * 70_000) : null } : {}),
      };
    });
    const earlier: ExportRun[] = (s.earlier ?? []).map((request, i, all) => ({
      ...current, id: `${s.id}:0-${i}`, request, phase: "job-done", next: [], blueprint: null, pendingCommit: null, question: null, error: null,
      recap: null, commits: [], resumePrompt: null,
      since: at(s.age + 600 + (all.length - i) * 900), updatedAt: at(s.age + 540 + (all.length - i) * 900),
      ...(usage ? { usage: earlierUsageOf(usage.model, 60_000 + i * 25_000, at(s.age + 590 + (all.length - i) * 900)) } : {}),
    }));
    const root = rootOf(s);
    const file: SessionFile = {
      schemaVersion: 1, writtenAt: at(s.age), sessionId: s.id, root, rootKey: keyOf(root), repo: repoOf(s.project),
      status: s.isClosed ? "ended" : "live", model: s.model, permissionMode: s.perms, effort: s.effort,
      // `session` BR-03: a closed demo session ended with its close ok.
      touchedFiles: s.files ?? [], close: s.isClosed ? { ok: true, blockers: [] } : { ok: s.blockers.length === 0, blockers: s.blockers },
      runs: [...subagents, current, ...[...earlier].reverse()], current,
    };
    file.writtenBy = DEMO_SELO_FEED_VERSION;
    const plugins = demoPluginsOf(index);
    if (plugins !== undefined) file.plugins = plugins;
    // `session` BR-45: the context size reads the transcript the export names.
    if (s.id === CONVERSATION_SESSION) file.transcriptPath = join(folders.claudeProjectsDir, file.rootKey, `${s.id}.jsonl`);
    if (QA_SESSIONS.has(s.id) || s.id === HARBOR_BUG_RESEARCH) file.transcriptPath = join(folders.claudeProjectsDir, file.rootKey, `${s.id}.jsonl`);
    if (TIMED_SESSIONS.has(s.id)) {
      file.transcriptPath = join(folders.claudeProjectsDir, file.rootKey, `${s.id}.jsonl`);
      seedTurns(folders.claudeProjectsDir, file);
    }
    if (usage) file.usage = sumUsage([current, ...subagents, ...earlier].flatMap((r) => (r.usage ? [r.usage] : [])));
    writeJson(join(opsDir, "sessions"), `${s.id}.json`, file);
    if (s.permission !== undefined) seedPermissionWait(folders, file, s.permission, now - s.age * 1000);
    if (s.isHeldByTerminal === true) seedProcess(folders, file, now - s.age * 1000, null);
    if (s.isInBackground === true) seedProcess(folders, file, now - s.age * 1000, linkOf(s).jobId);
    if (s.id === CONVERSATION_SESSION) seedConversation(folders.claudeProjectsDir, file, now, s.age, folders.attachmentsDir);
    if (s.id === FREE_EXCHANGE_SESSION) seedFreeExchange(folders.claudeProjectsDir, file, now, s.age);
    if (s.id === BUG_MONITOR) seedMonitorExchange(folders.claudeProjectsDir, file, now, s.age, bugIds);
    if (s.id === ORCHESTRATOR) seedDevAgentExchange(folders.claudeProjectsDir, file, now, s.age, ORCHESTRATOR_CHILDREN, keyOf(`${ROOT}/ledger-api`));
    if (s.id === LEDGER_ORCHESTRATOR) seedOrchestratorExchange(folders.claudeProjectsDir, file, now, s.age, "Export CSV des factures, un fichier par mois.");
    if (s.id === REFERENCES) seedReferencesExchange(folders.claudeProjectsDir, file, now, s.age, { open: SYNC_RUNNING, twin: REFERENCES_TWIN, archived: SYNC_DONE });
    if (QA_SESSIONS.has(s.id)) seedQaTranscript(folders.claudeProjectsDir, file, now, s.age);
    if (s.id === HARBOR_BUG_RESEARCH) seedBugResearchTranscript(folders.claudeProjectsDir, file, now, s.age);
    if (s.archivedAge !== undefined) await archives.save({ sessionId: s.id, runId: current.id, archivedAt: new Date(now - s.archivedAge * 1000) });
    if (s.stoppedAge !== undefined) await stops.save({ sessionId: s.id, runId: current.id, stoppedAt: new Date(now - s.stoppedAge * 1000), isBeforeReply: false, reason: null });
    if (s.note !== undefined) await notes.save({ sessionId: s.id, text: s.note, updatedAt: new Date(now - s.age * 1000) });
    if (s.name !== undefined) await names.save({ sessionId: s.id, name: s.name, updatedAt: new Date(now - s.age * 1000) });
  }
  // `session` BR-59, BR-114: a message queued for it, its references as the plain text the agent receives.
  await appSettings.write("queuedReplies", {
    [REFERENCES]: [{ id: "c4f7a1d8-2e5b-4936-8d0a-6b9e3c1f7a52", prompt: `Reprends aussi #11 et #7, puis ce que @${REFERENCES_TWIN} et @${SYNC_DONE} ont déjà corrigé ; laisse #404 de côté.`, attachments: [], queuedAt: at(20) }],
  });
  // `session` BR-116: its reset two hours away.
  await appSettings.write("quotaResumes", { [QUOTA_WAITING]: { runId: `${QUOTA_WAITING}:1`, resetsAt: at(-7200), isOver: false } });
  // `session` BR-47: the statistics PR's landing, recorded at its launch with the session that developed it.
  await createSessionLandingRepository(db).save({
    sessionId: STATS_LANDING, worktree: "stats", worktreePath: worktreeRootOf("selo-ops", "stats"), sha: realShas.get(STATS_PR_SHA) ?? STATS_PR_SHA,
    landedSessionId: STATS_DEVELOPER, developingSessionId: STATS_DEVELOPER, changelog: `- ${STATS_ENTRY}`, subject: "feat(stats): statistics page", linkedAt: new Date(now - 259000 * 1000),
  });
  // `session` BR-56: the train's rows, one per entry, no developing session, its launcher the dev agent (below); the entries
  // left: the second re-squashed during its conflict, the third « Prêt ».
  for (const [index, l] of TRAIN_LANDED.entries()) {
    await createSessionLandingRepository(db).save({
      sessionId: TRAIN, worktree: l.worktree, worktreePath: worktreeRootOf("harbor-mobile", l.worktree), sha: l.sha,
      landedSessionId: l.sessionId, developingSessionId: null, changelog: null, subject: l.subject, linkedAt: new Date(now - 300 * 1000 + index),
    });
  }
  const trainDir = join(`${ROOT}/harbor-mobile`, ".git", "selo", "landings");
  for (const [l, sha, status] of [[TRAIN_LANDED[1], "f39b2d8", "landing"], [TRAIN_LANDED[2], TRAIN_LANDED[2].sha, "ready"]] as const) {
    writeJson(trainDir, `${l.worktree}.json`, {
      worktree: l.worktree, path: worktreeRootOf("harbor-mobile", l.worktree), branch: `claude/${l.worktree}`, baseBranch: "develop", sha, subject: l.subject,
      body: "", files: [], changelog: null, blueprint: null, readyAt: at(900), status, reason: null,
    });
  }
  const parents = createSessionParentRepository(db);
  await parents.save({ sessionId: TRAIN, parentId: ORCHESTRATOR, how: "named", linkedAt: new Date(now - 300 * 1000) });
  for (const id of ORCHESTRATOR_CHILDREN) await parents.save({ sessionId: id, parentId: ORCHESTRATOR, how: "named", linkedAt: new Date(now - 900 * 1000) });
  // `session` BR-43: the free session listed under the orchestrator its exchange started, as a launch from it links it.
  await parents.save({ sessionId: FREE_EXCHANGE_SESSION, parentId: ORCHESTRATOR, how: "embedded", linkedAt: new Date(now - 3000 * 1000) });
  await createSessionOrchestratorRepository(db).save({ sessionId: ORCHESTRATOR, request: "Préparer la version 2.4 : le mode hors-ligne des tournées, puis la purge du cache des photos", launchedAt: new Date(now - 3000 * 1000) });
  for (const id of TICKET_CHILDREN) await parents.save({ sessionId: id, parentId: TICKET_ORCHESTRATOR, how: "named", linkedAt: new Date(now - 1300 * 1000) });
  await createSessionOrchestratorRepository(db).save({ sessionId: TICKET_ORCHESTRATOR, request: `Ticket #4 ${TICKET_TITLE}`, launchedAt: new Date(now - 1500 * 1000) });
  await createSessionOrchestratorRepository(db).save({ sessionId: WAITING_ORCHESTRATOR, request: `Ticket #5 ${WAITING_TITLE}`, launchedAt: new Date(now - 2400 * 1000) });
  // `session` BR-39: an orchestrator that is no dev agent, in a project without one.
  await createSessionOrchestratorRepository(db).save({ sessionId: LEDGER_ORCHESTRATOR, request: "Export CSV des factures", launchedAt: new Date(now - 1020 * 1000) });
  for (const h of historySessions({ now, rootOf: (project) => `${ROOT}/${project}`, repoOf, writtenBy: DEMO_SELO_FEED_VERSION })) {
    writeJson(join(opsDir, "sessions"), `${h.file.sessionId}.json`, h.file);
    await archives.save({ sessionId: h.file.sessionId, runId: h.runId, archivedAt: h.archivedAt });
  }
  seedOutside(folders, ROOT, now);
  const sessionOf = (id: string) => SESSIONS.find((s) => s.id === id);
  seedWaits(opsDir, folders.claudeSessionsDir, (id) => { const s = sessionOf(id); return s ? rootOf(s) : ROOT; }, now);
  await seedQuestions(db, now, keyOf(`${ROOT}/ledger-api`), LEDGER_RESEARCHER, { projectId: keyOf(`${ROOT}/harbor-mobile`), researcherId: HARBOR_RESEARCHER });
  await seedBugReports(db, now, { id: keyOf(`${ROOT}/harbor-mobile`), root: `${ROOT}/harbor-mobile` }, keyOf(`${ROOT}/selo-ops`), { reported: HARBOR_REPORTED, done: HARBOR_BUG_RESEARCH, running: HARBOR_BUG_RESEARCH_RUNNING }, { orchestrator: TICKET_ORCHESTRATOR, children: TICKET_CHILDREN, title: TICKET_TITLE, waiting: { orchestrator: WAITING_ORCHESTRATOR, title: WAITING_TITLE } }, { running: SYNC_RUNNING, done: SYNC_DONE, devAgent: ORCHESTRATOR }, { framing: STEP_FRAMING, review: STEP_REVIEW, second: STEP_SECOND });
  await seedQuestionSheets(db, now, folders, {
    open: "d3b16f74-e0a9-4c25-87d1-4f9e2b6c0a58",
    closed: "1e7b3c90-5a4d-4e82-b0f6-d2c8a9e41f37",
    unreadable: HARBOR_REPORTED,
    devAgent: ORCHESTRATOR,
    child: { id: ORCHESTRATOR_CHILDREN[0]!, name: "Mode hors-ligne pour la liste des tournées" },
  });
  seedInstalledPlugins(folders.claudePluginsFile, ROOT);
  await seedDemoLife(db, clock, join(folders.scratchDir, "lifeos"));
  writeJson(dirname(folders.claudeSettingsFile), basename(folders.claudeSettingsFile), {
    model: "opus",
    permissions: { allow: ["Bash(npm test:*)"] },
    env: { CLAUDE_CODE_MAX_OUTPUT_TOKENS: "32000" },
    // `session` BR-52: the Opus sessions' context gauges measured against this threshold.
    modelSettings: { [OPUS]: { autoCompactWindow: 400_000 } },
    // `project` BR-67: both selo plugins on, for « Ajouter un projet ».
    enabledPlugins: { "selo-flow@selo": true, "selo-feed@selo": true },
  });
}

export const DEMO_SELO_FEED_VERSION = "3.13.0";
// `project` BR-38: the versions developed in the demo's selo-ops, which holds the « selo » marketplace.
// `session` BR-109: at least the one whose `guided` takes a launched review's corrections (`GUIDED_PLUGIN_MIN`).
export const DEMO_SELO_FLOW_VERSION = "3.27.0";
// `project` BR-40: each project's selo version; atelier-web's manifest gives none. Two are behind (`project` BR-44): ledger-api's
// update starts, harbor-mobile's is refused while its release train runs.
export const DEMO_SELO_OF: Record<string, string | null> = { "selo-ops": DEMO_SELO_FLOW_VERSION, "ledger-api": "3.10.0", "harbor-mobile": "3.12.0", "atelier-web": null };
// `session` BR-101: one open session in five behind on selo-flow, one on selo-feed, one with no versions recorded.
const demoPluginsOf = (i: number): Record<string, string> | undefined =>
  i % 5 === 1 ? { "selo-flow": "3.21.1", "selo-feed": DEMO_SELO_FEED_VERSION }
    : i % 5 === 2 ? { "selo-flow": DEMO_SELO_FLOW_VERSION, "selo-feed": "3.11.1" }
      : i % 5 === 3 ? undefined
        : { "selo-flow": DEMO_SELO_FLOW_VERSION, "selo-feed": DEMO_SELO_FEED_VERSION };

// `project` BR-38: the marketplace and the plugins' plugin.json in the base checkout of selo-ops.
function seedMarketplace(root: string) {
  writeJson(join(root, ".claude-plugin"), "marketplace.json", {
    name: "selo",
    plugins: [
      { name: "selo-flow", source: "./plugins/selo-flow" },
      { name: "selo-feed", source: "./plugins/selo-feed" },
    ],
  });
  writeJson(join(root, "plugins", "selo-flow", ".claude-plugin"), "plugin.json", { name: "selo-flow", version: DEMO_SELO_FLOW_VERSION });
  writeJson(join(root, "plugins", "selo-feed", ".claude-plugin"), "plugin.json", { name: "selo-feed", version: DEMO_SELO_FEED_VERSION });
}
const QA_SESSIONS = new Set([QA_RUNNING, QA_REPORTED, QA_MALFORMED, QA_NO_REPORT]);
// `session` BR-103: a working time that counts live, and one that stands still while a question waits.
const TIMED_SESSIONS = new Set([TRAIN, "e4b7c1d2-8a3f-4e60-b95d-2c1f0a7e6d34"]);
// The session whose « Conversation » holds over 200 messages (sessions-live FR-68).
const CONVERSATION_SESSION = "3f9c2a71-5b0e-4d8a-9c1f-a2e7b6d40c13";
// sessions-live FR-96: a free session with a short exchange to orchestrate from.
const FREE_EXCHANGE_SESSION = "5a6e3d92-81bf-4c07-9e2a-d4f1b0c87e36";

function seedInstalledPlugins(file: string, root: string) {
  const entry = (version: string, projectPath?: string) => ({
    scope: projectPath ? "project" : "user",
    ...(projectPath ? { projectPath } : {}),
    installPath: `${root}/.plugins/${version}`,
    version,
  });
  const [first, second, third] = Object.keys(PROJECTS);
  writeJson(dirname(file), basename(file), {
    version: 2,
    plugins: {
      "selo-flow@selo": [entry(DEMO_SELO_FLOW_VERSION), entry(DEMO_SELO_FLOW_VERSION, `${root}/${first}`), entry("3.21.1", `${root}/${second}`), entry(DEMO_SELO_FLOW_VERSION, `${root}/${third}`)],
      "selo-feed@selo": [entry(DEMO_SELO_FEED_VERSION)],
    },
  });
}

// A running process of the export's session that waits on a permission dialog since `since`: its status file (the demo's
// pid, so it counts as alive) and its transcript, an answered call then the open one the dialog asks for.
function seedPermissionWait(folders: DemoFolders, file: SessionFile, command: string, since: number) {
  const status: RunningStatusFile = {
    pid: process.pid, sessionId: file.sessionId, cwd: file.root, startedAt: since - 1_800_000, entrypoint: "claude-desktop",
    hostSessionId: `local_${file.sessionId}`, name: null, status: "waiting", waitingFor: "permission prompt", statusUpdatedAt: since,
    updatedAt: since,
  };
  writeJson(folders.claudeSessionsDir, `${file.sessionId}.json`, status);
  const toolUse = (id: string, command: string) => ({
    type: "assistant", sessionId: file.sessionId,
    message: { id: `${id}:msg`, model: file.model, role: "assistant",
      content: [{ type: "tool_use", id, name: "mcp__terminal__run_in_terminal", input: { command } }] },
  });
  const lines = [
    { type: "user", uuid: `${file.sessionId}:prompt`, sessionId: file.sessionId, message: { role: "user", content: file.current?.request } },
    toolUse("toolu_status", "git status --short"),
    { type: "user", uuid: `${file.sessionId}:result`, sessionId: file.sessionId,
      message: { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_status", content: " M src/features/rounds/data/photoCache.ts" }] } },
    toolUse("toolu_purge", command),
  ];
  const transcriptDir = join(folders.claudeProjectsDir, file.rootKey);
  mkdirSync(transcriptDir, { recursive: true });
  const transcript = join(transcriptDir, `${file.sessionId}.jsonl`);
  writeFileSync(transcript, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  utimesSync(transcript, new Date(since), new Date(since));
}

// A live process of the export's session, its status file (the demo's pid, so it counts as alive): a terminal's, idle, or a
// background job's at work, which the demo's stopper removes.
export function seedProcess(folders: DemoFolders, file: SessionFile, since: number, jobId: string | null) {
  const status: RunningStatusFile = {
    pid: process.pid, sessionId: file.sessionId, cwd: file.root, startedAt: since - 600_000, kind: jobId === null ? "interactive" : BACKGROUND_KIND, entrypoint: "cli",
    hostSessionId: null, jobId, name: null, status: jobId === null ? "idle" : "busy", statusUpdatedAt: since, updatedAt: since,
  };
  writeJson(folders.claudeSessionsDir, `${file.sessionId}.json`, status);
}

function seedOutside(folders: DemoFolders, root: string, now: number) {
  for (const o of OUTSIDE) {
    let cwd: string;
    if ("project" in o.folder) {
      const main = `${root}/${o.folder.project}`;
      cwd = o.folder.worktree ? `${main}/.claude/worktrees/${o.folder.worktree}` : main;
      if (o.folder.worktree) writeWorktree(main, cwd, o.folder.worktree);
    } else if ("repository" in o.folder) {
      cwd = `${root}/${o.folder.repository}`;
      writeRepository(cwd, "main");
    } else {
      cwd = normRoot(join(folders.scratchDir, o.folder.scratch));
      mkdirSync(cwd, { recursive: true });
    }
    const updatedAt = now - o.age * 1000;
    const status: RunningStatusFile = {
      pid: process.pid, sessionId: o.id, cwd, startedAt: updatedAt - 3_600_000, entrypoint: "cli", hostSessionId: null, name: null,
      status: o.status, waitingFor: o.status === "waiting" ? "input needed" : null, statusUpdatedAt: updatedAt, updatedAt,
    };
    writeJson(folders.claudeSessionsDir, `${o.id}.json`, status);
    const lines = [
      { type: "user", uuid: `${o.id}:prompt`, timestamp: new Date(updatedAt - 60_000).toISOString(), sessionId: o.id, message: { role: "user", content: o.prompt } },
      { type: "assistant", timestamp: new Date(updatedAt).toISOString(), sessionId: o.id, message: { id: `${o.id}:reply`, model: o.model, role: "assistant", content: [{ type: "text", text: "…" }], usage: { input_tokens: 4, cache_read_input_tokens: 61_000, cache_creation_input_tokens: 1_200, output_tokens: 300 } } },
      { type: "last-prompt", lastPrompt: o.prompt, sessionId: o.id },
    ];
    const transcriptDir = join(folders.claudeProjectsDir, keyOf(cwd));
    mkdirSync(transcriptDir, { recursive: true });
    const transcript = join(transcriptDir, `${o.id}.jsonl`);
    writeFileSync(transcript, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
    utimesSync(transcript, new Date(updatedAt), new Date(updatedAt));
  }
}
