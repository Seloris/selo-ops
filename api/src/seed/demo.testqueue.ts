import { execFile, execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Database } from "../db/client.js";
import type { SessionLauncher } from "../features/launches/launches.launcher.js";
import { projectAbandonedMigrations, projectTestBranches, type ProjectTestBranch } from "../features/projects/projects.table.js";
import type { ExportRun, ProjectFileInput, SessionFile } from "../features/sessions/sessions.export.js";
import { INSTANCE_TURN_PROMPT } from "../features/sessions/sessions.instance.js";
import { normRoot } from "../features/sessions/sessions.outside.js";
import { sessionLandings, sessionLinks, sessionTestChoices } from "../features/sessions/sessions.table.js";
import { MIN_TEST_QUEUE_PLUGIN } from "../features/settings/settings.service.js";
import { INSTANCE_FILES, type DemoInstance, type DemoInstances } from "./demo.instance.js";
import { seedProcess, type DemoFolders } from "./demo.js";

// `project` BR-56 to BR-64, BR-78, `workbench` FR-77 to FR-83, FR-85: one project per state of « File de test », each a real repository
// where this checkout's own `landing.mjs` runs, so that « Tester », « Validé », « Signaler un problème » and « Abandonner »
// work in the browser. Its launcher does a landing's, a fix's and an update's git work itself, never Claude.

const PLUGIN = resolve(dirname(fileURLToPath(import.meta.url)), "../../../plugins/selo-flow");
const LANDING = join(PLUGIN, "scripts", "landing.mjs");
// Long enough to be seen at work in the browser.
const DEMO_WORK_MS = 6_000;
const keyOf = (root: string) => root.replace(/[^A-Za-z0-9]/g, "-");
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
const write = (root: string, path: string, text: string) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};
const json = (root: string, path: string, data: unknown) => write(root, path, `${JSON.stringify(data, null, 2)}\n`);

const FILTER = "src/date-filter.ts";
// The branches of every project, oldest first; `dark-mode` skips its test, with a migration.
const WORKS = [
  { name: "date-filter", subject: "feat(home): filter deliveries by date", recap: "Les livraisons se filtrent par date", files: { [FILTER]: "export const precision = 0;\n", "drizzle/0002_delivery_date.sql": 'ALTER TABLE "deliveries" ADD COLUMN "delivered_on" date;\n' } },
  { name: "csv-export", subject: "feat(home): export deliveries as CSV", recap: "Les livraisons s'exportent en CSV", files: { "src/csv-export.ts": 'export const separator = ";";\n' } },
  { name: "dark-mode", subject: "feat(app): dark mode", recap: "Le thème sombre suit celui du système", files: { "src/theme.ts": 'export const theme = "dark";\n', "drizzle/0002_theme.sql": 'ALTER TABLE "users" ADD COLUMN "theme" text;\n' } },
] as const;
const [TESTED] = WORKS;
// Each branch's changelog entry, which its landing folds: what the board and the Journal read a merged work from.
const entryOf = (work: (typeof WORKS)[number]) => `Ajouté — ${work.recap}.`;
const filesOf = (work: (typeof WORKS)[number]): Record<string, string> => ({ ...work.files, [`.planning/changelog.d/${work.name}.md`]: `- ${entryOf(work)}\n` });
const branchOf = (name: string) => `claude/${name}`;
const PROBLEM = "Les heures de livraison perdent leurs minutes quand on filtre par date.";

type Row = Pick<ProjectTestBranch, "state"> & Partial<ProjectTestBranch>;
interface DemoQueue {
  name: string;
  row?: Row;
  // The request of the test's own session and where it stands, in the main checkout.
  agent?: { request: string; phase: ExportRun["phase"]; recap?: string };
  // `server` BR-12: the project has one instance of its app: whether it runs, a session testing on it, those waiting.
  instance?: { runs: DemoInstance["runs"]; isTesting?: boolean; waiting: { name: string; request: string }[] };
}
const FIX = `/selo-flow:pilot ${PROBLEM} --fastlane --questions unforeseen`;
const LAND = `Land the worktree ${TESTED.name} on the base branch`;
export const DEMO_QUEUES: readonly DemoQueue[] = [
  { name: "queue-waiting" },
  // Its checkout holds a file not committed: « Tester » names it.
  { name: "queue-dirty" },
  { name: "queue-testing", row: { state: "testing", passes: 1 } },
  { name: "queue-updating", row: { state: "updating", conflicts: [FILTER] }, agent: { request: `The branch ${branchOf(TESTED.name)} is taken in this main checkout for the person's test: settle its conflicts`, phase: "working" } },
  { name: "queue-correcting", row: { state: "correcting", passes: 1, problem: PROBLEM }, agent: { request: FIX, phase: "working" } },
  { name: "queue-retest", row: { state: "retest", passes: 2, problem: PROBLEM }, agent: { request: FIX, phase: "job-done", recap: "Les heures gardent leurs minutes, filtrées ou non" } },
  { name: "queue-merging", row: { state: "merging", passes: 1 }, agent: { request: LAND, phase: "working" } },
  { name: "queue-merge-failed", row: { state: "merge-failed", passes: 1, failure: { code: "landing_failed", message: "Les tests échouent sur la branche de base" } } },
  { name: "queue-abandoned" },
  // « Tu peux prendre la main » on a ticket under test, its app started again after.
  { name: "instance-ticket", row: { state: "testing", passes: 1 }, instance: { runs: "app", waiting: [{ name: "tags", request: "Filtrer les livraisons par étiquette" }, { name: "print-label", request: "Imprimer l'étiquette d'une livraison" }] } },
  // « Passer en premier » behind a browser test, and « Tester » that waits its turn.
  { name: "instance-test", instance: { runs: null, isTesting: true, waiting: [{ name: "tags", request: "Filtrer les livraisons par étiquette" }, { name: "print-label", request: "Imprimer l'étiquette d'une livraison" }] } },
  // An app « Lancé ailleurs », to confirm.
  { name: "instance-outside", instance: { runs: "outside", waiting: [{ name: "tags", request: "Filtrer les livraisons par étiquette" }] } },
];

function runOf(request: string, phase: ExportRun["phase"], at: string, more: Partial<ExportRun> = {}): ExportRun {
  return { id: randomUUID(), agentId: null, flow: "free", skill: null, mode: null, trail: [], next: [], request, task: null, blueprint: null, step: "free", substep: null, error: null, phase, pendingCommit: null, question: null, recap: null, commits: [], resumePrompt: null, since: at, updatedAt: at, ...more };
}

function writeTemplate(root: string, files: Record<string, string> = {}) {
  git(root, "init", "-q", "-b", "main", "--template=");
  for (const [key, value] of [["user.email", "demo@example.com"], ["user.name", "Demo"], ["commit.gpgsign", "false"], ["core.autocrlf", "false"]] as const) git(root, "config", key, value);
  const commit = (files: Record<string, string>, subject: string) => {
    for (const [path, text] of Object.entries(files)) write(root, path, text);
    git(root, "add", ".");
    git(root, "commit", "-q", "-m", subject);
  };
  commit({ "selo.yaml": "name: queue\nchangelog: fragments\ncomponents:\n  - name: api\n    path: src\n", ".planning/changelog.md": "# Changelog\n", ".gitignore": ".claude/\n.planning/tickets.json\n", "drizzle/0001_deliveries.sql": 'CREATE TABLE "deliveries" ("id" text);\n', "src/deliveries.ts": "export const deliveries = [];\n", ...files }, "chore(tooling): start");
  for (const work of WORKS) {
    git(root, "switch", "-q", "-c", branchOf(work.name));
    commit(filesOf(work), work.subject);
    git(root, "switch", "-q", "main");
  }
}

export async function seedDemoTestQueue(db: Database, now: number, folders: DemoFolders, base: SessionLauncher, instances: DemoInstances, workMs = DEMO_WORK_MS): Promise<{ launcher: SessionLauncher }> {
  const at = (secondsAgo: number) => new Date(now - secondsAgo * 1000).toISOString();
  const ROOT = normRoot(folders.codeDir);
  const roots = DEMO_QUEUES.map((q) => `${ROOT}/${q.name}`);
  const env = { ...process.env, SELO_CLAUDE_HOME: dirname(folders.claudeSessionsDir) };
  const landing = (root: string, ...args: string[]) => new Promise<void>((done, fail) => execFile(process.execPath, [LANDING, ...args], { cwd: root, env, windowsHide: true }, (error) => (error === null ? done() : fail(error))));
  const seedSession = async (sessionId: string, folder: string, repository: string, current: ExportRun, isRunning = false, status = "live", earlier: ExportRun[] = []) => {
    const file: SessionFile = {
      schemaVersion: 1, writtenAt: current.updatedAt, sessionId, root: folder, rootKey: keyOf(folder), repo: `${repository}/.git`, status, model: "claude-opus-5-5", permissionMode: "auto", effort: "high",
      touchedFiles: [], close: { ok: current.phase === "job-done", blockers: current.phase === "job-done" ? [] : ["not-done"] }, runs: [current, ...earlier], current,
    };
    json(folders.opsDir, `sessions/${sessionId}.json`, file);
    // Its process runs, so that the session never reads as gone however long the demo stays open.
    if (isRunning) seedProcess(folders, file, Date.parse(current.updatedAt), sessionId.slice(0, 8));
    await db.insert(sessionLinks).values({ sessionId, origin: "cli", jobId: sessionId.slice(0, 8), bridgeSessionId: null, desktopSessionId: null }).onConflictDoNothing();
  };

  mkdirSync(ROOT, { recursive: true });
  const template = mkdtempSync(join(ROOT, ".queue-template-"));
  writeTemplate(template);
  const instanceTemplate = mkdtempSync(join(ROOT, ".queue-template-"));
  writeTemplate(instanceTemplate, INSTANCE_FILES);
  const shasOf = (from: string) => new Map(WORKS.map((w) => [w.name, git(from, "rev-parse", "--short", branchOf(w.name))]));
  const [queueShas, instanceShas] = [shasOf(template), shasOf(instanceTemplate)];
  // The sessions that wait for an instance, and their project.
  const testers = new Map<string, { folder: string; root: string; run: ExportRun }>();
  for (const [index, { name, row, agent, instance }] of DEMO_QUEUES.entries()) {
    const root = `${ROOT}/${name}`;
    const projectId = keyOf(root);
    const shas = instance === undefined ? queueShas : instanceShas;
    cpSync(instance === undefined ? template : instanceTemplate, root, { recursive: true });
    json(root, ".claude/settings.local.json", { env: { SELO_TEST_QUEUE: "on" } });
    const project: ProjectFileInput = { schemaVersion: 1, root, repo: `${root}/.git`, branch: "main", changedCount: 0, manifest: { name }, baseBranch: "main", aheadCount: null, unpushedCount: null, error: null };
    json(folders.opsDir, `projects/${projectId}.json`, project);
    // An abandoned branch keeps its ref alone, out of the queue.
    const works = name === "queue-abandoned" ? WORKS.slice(1) : WORKS;
    for (const [rank, work] of works.entries()) {
      const path = `${root}/.claude/worktrees/${work.name}`;
      const sessionId = randomUUID();
      const sha = shas.get(work.name) ?? "";
      const readyAt = at(7200 - rank * 1800);
      const status = work === TESTED && row?.state === "merging" ? "landing" : work === TESTED && row?.state === "merge-failed" ? "failed" : "ready";
      // Held for its review: « Valider et merger » asks about its migration first (`project` BR-63).
      const review = name === "queue-abandoned" && work.name === "dark-mode" ? { kind: "functional" as const, reason: "1 choix pris sans toi" } : null;
      json(root, `.git/selo/landings/${work.name}.json`, {
        worktree: work.name, path, branch: branchOf(work.name), baseBranch: "main", sha, subject: work.subject, body: "", files: Object.keys(filesOf(work)), changelog: entryOf(work), blueprint: null,
        readyAt, status, reason: status === "failed" ? (row?.failure?.message ?? null) : null, freedAt: readyAt, ...(review === null ? {} : { review: { ...review, points: ["Le thème suit le système, sans réglage"] } }),
      });
      const commits = [{ sha, subject: work.subject }];
      // Stopped when its worktree was freed, open until its work is merged (`session` BR-117).
      await seedSession(sessionId, path, root, runOf(`/selo-flow:fastlane ${work.recap} --worktree ${work.name}`, "job-done", readyAt, { flow: "fastlane", skill: "fastlane", commits, recap: { text: work.recap, commits }, review }), false, "ended");
      if (work.name === "dark-mode") await db.insert(sessionTestChoices).values({ sessionId, isTested: false });
      if (work === TESTED && name === "queue-testing") {
        json(root, ".planning/tickets.json", {
          next: 2,
          tickets: [{ id: 1, type: "dev", status: "in_progress", isStatusManual: false, title: "Filtrer les livraisons par date", fields: { description: "Retrouver les livraisons d'un jour donné." }, estimate: null, intake: "manual", rawText: null, suggestedType: null, source: null, createdAt: at(10_800), handedAt: at(10_000), sessionId, landed: null, researchSessionId: null, history: [{ at: at(10_000), kind: "launched", from: "accepted", to: "framing" }, { at: at(9_900), kind: "session", from: null, to: sessionId }] }],
        });
      }
    }
    if (name === "queue-dirty") write(root, "src/deliveries.ts", "export const deliveries = [1];\n");
    if (name === "queue-abandoned") await db.insert(projectAbandonedMigrations).values({ projectId, branch: branchOf(TESTED.name), worktree: TESTED.name, migrations: ["0002_delivery_date"], abandonedAt: new Date(at(3600)) });
    const seedInstance = async () => {
      if (instance === undefined) return;
      const seedTester = async (work: string, request: string, phase: ExportRun["phase"], secondsAgo: number) => {
        const [sessionId, folder] = [randomUUID(), `${root}/.claude/worktrees/${work}`];
        mkdirSync(folder, { recursive: true });
        const run = runOf(`/selo-flow:fastlane ${request} --worktree ${work}`, phase, at(secondsAgo), { flow: "fastlane", skill: "fastlane" });
        await seedSession(sessionId, folder, root, run, phase === "working");
        testers.set(sessionId, { folder, root, run });
        return { sessionId, root: folder };
      };
      const turn = instance.isTesting === true ? await seedTester("invoices", "Afficher les factures d'un client", "working", 200) : null;
      const places: DemoInstance["places"] = [];
      for (const [i, w] of instance.waiting.entries()) places.push(await seedTester(w.name, w.request, "turn-ended", 410 - i * 120));
      instances.seed(root, { runs: instance.runs, turn, places }, at);
    };
    if (row === undefined) {
      await seedInstance();
      continue;
    }
    if (row.state === "updating") {
      write(root, FILTER, "export const precision = 1;\n");
      git(root, "add", FILTER);
      git(root, "commit", "-q", "-m", "fix(home): one decimal");
      // Exits on its conflicts, left in the checkout.
      await landing(root, "test", TESTED.name).catch(() => undefined);
    } else if (row.state !== "merging" && row.state !== "merge-failed") git(root, "switch", "-q", branchOf(TESTED.name));
    const sessionId = agent === undefined ? null : randomUUID();
    if (agent !== undefined && sessionId !== null) {
      await seedSession(sessionId, root, root, runOf(agent.request, agent.phase, at(120 + index), agent.recap === undefined ? {} : { recap: { text: agent.recap, commits: [] } }), agent.phase === "working");
      if (row.state === "merging") await db.insert(sessionLandings).values({ sessionId, worktree: TESTED.name, worktreePath: `${root}/.claude/worktrees/${TESTED.name}`, sha: shas.get(TESTED.name) ?? "", subject: TESTED.subject, linkedAt: new Date(at(120)) });
    }
    await db.insert(projectTestBranches).values({ projectId, branch: branchOf(TESTED.name), since: new Date(at(600)), sessionId, ...row });
    await seedInstance();
  }
  rmSync(instanceTemplate, { recursive: true, force: true });
  rmSync(template, { recursive: true, force: true });

  // This checkout's own plugin for these projects alone, the version « File de test » needs even before its release.
  const installs = JSON.parse(readFileSync(folders.claudePluginsFile, "utf8")) as { plugins: Record<string, unknown[]> };
  (installs.plugins["selo-flow@selo"] ??= []).push(...roots.map((projectPath) => ({ scope: "project", projectPath, installPath: PLUGIN, version: MIN_TEST_QUEUE_PLUGIN })));
  writeFileSync(folders.claudePluginsFile, JSON.stringify(installs));

  // The git work the session's request asks, then its recap.
  const workOf = async (root: string, command: string): Promise<string> => {
    if (command.startsWith("Land the worktree")) {
      const names = WORKS.map((w) => w.name).filter((n) => command.includes(n));
      for (const name of names) await landing(root, "land", name, "--yes");
      return `Mergé : ${names.join(", ")}`;
    }
    if (command.startsWith(INSTANCE_TURN_PROMPT)) return "Test navigateur passé";
    const isUpdate = command.startsWith("The branch ");
    if (!isUpdate && !command.endsWith(" --fastlane --questions unforeseen")) return "Fait";
    write(root, FILTER, `export const precision = 2; // ${at(0)} ${randomUUID().slice(0, 8)}\n`);
    git(root, "add", FILTER);
    if (isUpdate) return "Les conflits sont réglés";
    git(root, "commit", "-q", "-m", "fix(home): keep the minutes");
    await landing(root, "add", root, "--base", "main");
    return "Les heures gardent leurs minutes, filtrées ou non";
  };
  const work = async (sessionId: string, root: string, command: string, folder = root, forMs = workMs, earlier: ExportRun[] = []): Promise<void> => {
    const started = runOf(command, "working", new Date().toISOString());
    await seedSession(sessionId, folder, root, started, false, "live", earlier);
    setTimeout(() => {
      void workOf(root, command)
        .then((recap) => ({ phase: "job-done" as const, recap: { text: recap, commits: [] } }))
        .catch((error: unknown) => ({ phase: "stopped" as const, error: error instanceof Error ? error.message : String(error) }))
        .then((end) => seedSession(sessionId, folder, root, { ...started, ...end, updatedAt: new Date().toISOString() }, false, "live", earlier))
        .catch((error: unknown) => console.error("demo test queue:", error));
    }, forMs).unref();
  };
  const launcher: SessionLauncher = {
    ...base,
    launch: async (input) => {
      const job = await base.launch(input);
      const root = roots.find((r) => r.toLowerCase() === normRoot(input.cwd).toLowerCase());
      if (root !== undefined && job.sessionId !== null) await work(job.sessionId, root, input.command);
      return job;
    },
    resume: async (input) => {
      const job = await base.resume(input);
      const tester = testers.get(input.sessionId);
      // Long enough for the instance to be seen lent.
      if (tester !== undefined) await work(input.sessionId, tester.root, input.prompt, tester.folder, workMs * 3, [tester.run]);
      return job;
    },
  };
  return { launcher };
}
