import { execFileSync } from "node:child_process";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Database } from "../db/client.js";
import { keyOf } from "../features/projects/projects.service.js";
import type { ExportRun, ProjectFileInput, SessionFile } from "../features/sessions/sessions.export.js";
import { normRoot } from "../features/sessions/sessions.outside.js";
import { sessionLinks } from "../features/sessions/sessions.table.js";
import { createAppSettingsRepository } from "../features/settings/settings.repository.js";
import { DEMO_SELO_FEED_VERSION, DEMO_SELO_FLOW_VERSION, type DemoFolders } from "./demo.js";

// `project` BR-76: four adds followed, one per state of the guide the browser test needs: a question waiting, a setup
// stopped with no manifest, a commit to validate, and a project listed with an app (`demo.servers.ts`) and no dev agent.
interface DemoSetup {
  name: string;
  sessionId: string;
  minutesAgo: number;
  run: Pick<ExportRun, "phase"> & Partial<ExportRun>;
  manifest: "none" | "written" | "committed";
}
export const DEMO_SETUPS: readonly DemoSetup[] = [
  { name: "bakery-orders", sessionId: "a4d1c7e2-3b58-4f96-8c0a-71e5d2b9f301", minutesAgo: 4, manifest: "none", run: { phase: "awaiting-answer", question: "Quels composants l'application aura-t-elle ? Une API et un front, ou un front seul ?" } },
  { name: "fleet-tracker", sessionId: "b5e2d8f3-4c69-4a07-9d1b-82f6e3c0a412", minutesAgo: 95, manifest: "none", run: { phase: "turn-ended" } },
  { name: "wine-cellar", sessionId: "c6f3e9a4-5d7a-4b18-8e2c-93a7f4d1b523", minutesAgo: 22, manifest: "written", run: { phase: "awaiting-commit", pendingCommit: { subject: "chore(tooling): selo setup", body: "Spec: none (tooling)" } } },
  { name: "parcel-desk", sessionId: "d7a4f0b5-6e8b-4c29-9f3d-a4b8a5e2c634", minutesAgo: 48, manifest: "committed", run: { phase: "job-done", recap: { text: "parcel-desk est un projet selo : une API et un front", commits: [] } } },
];

export async function seedDemoSetups(db: Database, now: number, folders: DemoFolders): Promise<void> {
  const write = (path: string, text: string) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  };
  const json = (path: string, data: unknown) => write(path, `${JSON.stringify(data, null, 2)}\n`);
  const follows: Record<string, object> = {};
  for (const { name, sessionId, minutesAgo, manifest, run } of DEMO_SETUPS) {
    const at = new Date(now - minutesAgo * 60_000).toISOString();
    mkdirSync(join(folders.codeDir, name), { recursive: true });
    // As an add gives it: the system's own separators.
    const folder = realpathSync.native(join(folders.codeDir, name));
    const root = normRoot(folder);
    const git = (...args: string[]) => execFileSync("git", args, { cwd: folder, stdio: "ignore" });
    git("init", "-q", "-b", "main");
    if (manifest !== "none") write(join(folder, "selo.yaml"), `selo: ${DEMO_SELO_FLOW_VERSION}\nname: ${name}\n`);
    if (manifest === "committed") {
      git("add", "selo.yaml");
      git("-c", "user.name=Demo", "-c", "user.email=demo@example.com", "-c", "commit.gpgsign=false", "commit", "-q", "-m", "chore(tooling): selo setup");
      const project: ProjectFileInput = { schemaVersion: 1, root, repo: `${root}/.git`, branch: "main", changedCount: 0, manifest: { name, selo: DEMO_SELO_FLOW_VERSION }, selo: DEMO_SELO_FEED_VERSION, baseBranch: "main", aheadCount: null, unpushedCount: null, error: null };
      json(join(folders.opsDir, "projects", `${keyOf(root)}.json`), project);
    }
    const current: ExportRun = {
      id: `${sessionId}:run`, agentId: null, flow: "free", skill: "setup", mode: null, trail: [], next: [], request: "/selo-flow:setup", task: null, blueprint: null, step: "free", substep: null, error: null,
      pendingCommit: null, question: null, recap: null, commits: [], resumePrompt: null, since: at, updatedAt: at, ...run,
    };
    const isDone = run.phase === "job-done";
    const file: SessionFile = {
      schemaVersion: 1, writtenAt: at, sessionId, root, rootKey: keyOf(root), repo: `${root}/.git`, status: "live", model: "claude-opus-5-5", permissionMode: "auto", effort: "high",
      touchedFiles: [], close: { ok: isDone, blockers: isDone ? [] : ["not-done"] }, runs: [current], current,
    };
    json(join(folders.opsDir, "sessions", `${sessionId}.json`), file);
    await db.insert(sessionLinks).values({ sessionId, origin: "cli", jobId: sessionId.slice(0, 8), bridgeSessionId: null, desktopSessionId: null }).onConflictDoNothing();
    follows[keyOf(folder)] = { folder, kind: "setup", mode: "attached", sessionId, isStarted: true, startedAt: at };
  }
  await createAppSettingsRepository(db).write("projectSetups", follows);
}
