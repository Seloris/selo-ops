import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ProjectScanner } from "../features/projects/projects.scanner.js";

const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=Demo", "-c", "user.email=demo@example.com", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();

interface DemoRemote {
  project: string;
  branch: string;
  // Commits made for the push, and how many of the branch's the remote lacks.
  subjects: string[];
  toPush: number;
  kind?: "ahead" | "protected";
}
const REMOTES: DemoRemote[] = [
  { project: "ledger-api", branch: "main", toPush: 3, subjects: ["fix(invoices): round each line to the cent", "feat(invoices): due date on an invoice", "feat(invoices): export the month as CSV"] },
  { project: "harbor-mobile", branch: "develop", toPush: 1, subjects: ["fix(stops): keep the photo's zoom"], kind: "ahead" },
  { project: "atelier-web", branch: "main", toPush: 0, subjects: [] },
  { project: "selo-ops", branch: "main", toPush: 1, subjects: [], kind: "protected" },
];
export const demoUnpushedOf = (project: string): number | null => REMOTES.find((r) => r.project === project)?.toPush ?? null;

const PROTECTED_HOOK = `#!/bin/sh
echo 'error: GH006: Protected branch update failed for refs/heads/main.'
echo 'error: Changes must be made through a pull request.'
exit 1
`;

// `workbench` FR-86 to FR-88: a bare remote per project in the demo's own folder, made by cloning, its branch then set back;
// nothing is ever pushed here. Without git, nothing: « Push » then reads git as failing.
export function seedDemoRemotes(root: string, remotesDir: string): void {
  mkdirSync(remotesDir, { recursive: true });
  for (const { project, branch, toPush, subjects, kind } of REMOTES) {
    try {
      const folder = `${root}/${project}`;
      const remote = join(remotesDir, `${project}.git`).replace(/\\/g, "/");
      for (const subject of subjects) git(folder, "commit", "-q", "--allow-empty", "--only", "-m", subject);
      git(folder, "clone", "-q", "--bare", "--single-branch", "--no-tags", "--branch", branch, "--template=", folder, remote);
      git(remote, "update-ref", `refs/heads/${branch}`, `refs/heads/${branch}~${String(toPush)}`);
      git(folder, "remote", "add", "origin", remote);
      git(folder, "fetch", "-q", "origin");
      // A colleague's commit, which the project does not know yet.
      if (kind === "ahead") git(remote, "update-ref", `refs/heads/${branch}`, git(remote, "commit-tree", "-p", branch, "-m", "feat(stops): sort by distance", `${branch}^{tree}`));
      if (kind === "protected") {
        const hooks = join(remote, "hooks");
        mkdirSync(hooks, { recursive: true });
        writeFileSync(join(hooks, "pre-receive"), PROTECTED_HOOK, { mode: 0o755 });
        // Whatever hooks folder the person's own git configuration names.
        git(remote, "config", "core.hooksPath", hooks);
      }
    } catch {
      // Without git, no remote.
    }
  }
}

// `project` BR-31: the demo's plugins are no install, so a rescan lists nothing new; after a push it alone brings the
// project's « commits non poussés » up to date (`workbench` FR-88), as selo-feed's scan does.
export function createDemoScanner(opsDir: string): ProjectScanner {
  return {
    scan: async (folder) => {
      const file = join(opsDir, "projects", `${folder.replace(/[^A-Za-z0-9]/g, "-")}.json`);
      const project = JSON.parse(readFileSync(file, "utf8")) as { baseBranch: string };
      const branch = project.baseBranch;
      const unpushedCount = Number(git(folder, "rev-list", "--count", `refs/remotes/origin/${branch}..refs/heads/${branch}`));
      writeFileSync(file, JSON.stringify({ ...project, unpushedCount }, null, 2) + "\n");
    },
  };
}
