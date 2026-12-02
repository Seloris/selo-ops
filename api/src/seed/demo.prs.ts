import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

// `workbench` FR-26 to FR-28: selo-ops' demo repository, once its changelog is committed, gets landed PRs past one page of
// « Validées » (one with a lockfile and a file beyond 500 lines changed) and a worktree whose « Prêt » entry shows its
// branch's diff. Without git, nothing: « Validées » then reads its history as unreadable. Gives the real sha of the
// statistics PR's commit and of the open PR's, by the demo shas its sessions hold (`project` BR-11).
const LANDED = 32;
export const STATS_PR_SHA = "5e7a0c2";
export const OPEN_PR_SHA = "b3d9f41";
export const STATS_ENTRY = "Added — « Statistiques » shows the sessions of the week.";

export function seedPrs(root: string, readyAt: string): Map<string, string> {
  try {
    const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    const write = (base: string, file: string, content: string) => {
      mkdirSync(dirname(join(base, file)), { recursive: true });
      writeFileSync(join(base, file), content);
    };
    const changelog = join(root, ".planning", "changelog.md");
    // Each landing's entry under a version heading of its own, above the others, as a landing writes it.
    const withEntry = (heading: string, entry: string) => {
      const text = readFileSync(changelog, "utf8");
      const at = text.indexOf("\n## ") + 1;
      return `${text.slice(0, at)}## ${heading}\n\n- ${entry}\n\n${text.slice(at)}`;
    };

    const lock = JSON.stringify({ name: "selo-ops", lockfileVersion: 3, packages: Object.fromEntries(Array.from({ length: 150 }, (_, n) => [`node_modules/demo-${n}`, { version: `1.${n}.0` }])) }, null, 2);
    const fixtures = Array.from({ length: 600 }, (_, n) => `export const sample${n} = ${n};`).join("\n");
    write(root, "package-lock.json", `${lock}\n`);
    write(root, "api/src/features/stats/stats.fixtures.ts", `${fixtures}\n`);
    write(root, "web/src/features/stats/ui/StatsPage.tsx", 'export function StatsPage() {\n  return <h1>Statistiques</h1>;\n}\n');
    writeFileSync(changelog, withEntry("0.5 — 2026-11-02", STATS_ENTRY));
    git(root, "add", "--", "package-lock.json", "api/src/features/stats/stats.fixtures.ts", "web/src/features/stats/ui/StatsPage.tsx", ".planning/changelog.md");
    git(root, "commit", "-q", "-m", "feat(stats): statistics page", "-m", "Stages:\n- **api** — the week's sessions\n- **web** — « Statistiques »\n\nSpec: stats +FR-01\nVersion: 0.5");
    const statsSha = git(root, "rev-parse", "--short", "HEAD");

    for (let n = 1; n <= LANDED; n++) {
      const version = `0.${n + 5}`;
      writeFileSync(changelog, withEntry(`${version} — 2026-11-${String(Math.min(n, 28) + 2).padStart(2, "0")}`, `Fixed — Demo fix number ${n}.`));
      // Every other one without its `Version:` line: its version then comes from its heading.
      git(root, "commit", "-q", "-m", `fix(demo): fix number ${n}`, "-m", n % 2 === 0 ? `Spec: none (demo)\nVersion: ${version}` : "Spec: none (demo)", "--", ".planning/changelog.md");
    }

    // An open PR: its branch leaves the base branch three commits back, so that its diff stands against the merge base.
    const worktree = "landed-prs";
    const path = `${root}/.claude/worktrees/${worktree}`;
    git(root, "worktree", "add", "-q", "-b", `claude/${worktree}`, path, "HEAD~3");
    write(path, "web/src/features/workbench/ui/LandedList.tsx", 'export function LandedList() {\n  return <ul aria-label="Validées" />;\n}\n');
    write(path, "package.json", readFileSync(join(path, "package.json"), "utf8").replace('"private": true,', '"private": true,\n  "version": "0.40.0",'));
    git(path, "add", "--", "web/src/features/workbench/ui/LandedList.tsx", "package.json");
    const subject = "feat(landed-prs): « Validées » list";
    const body = "Stages:\n- **web** — the « Validées » list\n\nSpec: workbench +FR-26";
    git(path, "commit", "-q", "-m", subject, "-m", body);
    const openSha = git(path, "rev-parse", "--short", "HEAD");
    write(root, `.git/selo/landings/${worktree}.json`, JSON.stringify({
      worktree, path, branch: `claude/${worktree}`, baseBranch: "main", sha: openSha, subject, body,
      files: ["web/src/features/workbench/ui/LandedList.tsx", "package.json"], changelog: "- Added — « Validées » lists the landed PRs.", blueprint: null,
      readyAt, status: "ready", reason: null,
    }, null, 2));
    return new Map([[STATS_PR_SHA, statsSha], [OPEN_PR_SHA, openSha]]);
  } catch {
    // Without git the demo goes on: no landed PR, no open one.
    return new Map();
  }
}

// `workbench` FR-59, `project` BR-16: worktrees whose work landed, for « Nettoyer »: one merged, one squash-landed (its
// commit's subject on the base branch), one left with a change not committed. Without git, none.
export function seedLandedWorktrees(root: string, interruptedAt: Date): void {
  try {
    const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    const add = (name: string, from: string) => {
      const path = `${root}/.claude/worktrees/${name}`;
      git(root, "worktree", "add", "-q", "-b", `claude/${name}`, path, from);
      return path;
    };
    add("merged-tags", "HEAD");
    const squashed = add("squashed-fix", "HEAD");
    // The same change under the same subject in both: the worktree's squash, then its landing commit.
    for (const cwd of [squashed, root]) {
      writeFileSync(join(cwd, "squash.txt"), "fix\n");
      git(cwd, "add", "--", "squash.txt");
      git(cwd, "commit", "-q", "-m", "fix(demo): squashed fix");
    }
    writeFileSync(join(add("draft-notes", "HEAD"), "notes.txt"), "draft\n");
    // `project` BR-17: a landing interrupted after its commit, its entry left « landing ».
    const landed = add("landed-fix", "HEAD");
    for (const cwd of [landed, root]) {
      writeFileSync(join(cwd, "landed.txt"), "fix\n");
      git(cwd, "add", "--", "landed.txt");
      git(cwd, "commit", "-q", "-m", "fix(demo): landed fix");
    }
    const entry = join(root, ".git", "selo", "landings", "landed-fix.json");
    mkdirSync(dirname(entry), { recursive: true });
    writeFileSync(entry, JSON.stringify({ worktree: "landed-fix", path: landed, branch: "claude/landed-fix", baseBranch: "main", sha: git(landed, "rev-parse", "--short", "HEAD"), subject: "fix(demo): landed fix", files: ["landed.txt"], readyAt: interruptedAt.toISOString(), status: "landing" }, null, 2));
    utimesSync(entry, interruptedAt, interruptedAt);
  } catch {
    // Without git « Nettoyer » finds none.
  }
}
