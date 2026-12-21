// A throwaway detached project (rules.md, A detached project): the project's repository, with the team's own
// CLAUDE.md and no selo file, and its selo home `.selo/`, a repository of its own left out by `.git/info/exclude`.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const git = (cwd, ...args) => {
  const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
};

const write = (path, text) => {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, text);
};

// `manifest`: the companion's selo.yaml.
export const detachedProject = ({ manifest = "name: d\nchangelog: fragments\ncomponents:\n  - {name: api, path: api}\n" } = {}) => {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "selo-detached-")));
  const home = join(dir, ".selo");
  git(dir, "init", "-q", "-b", "main");
  write(join(dir, ".git", "info", "exclude"), ".selo/\n.claude/worktrees/\n.claude/local/\n");
  write(join(dir, "api", "index.js"), "export default 1;\n");
  write(join(dir, "api", "CLAUDE.md"), "# The team's api\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "init");
  mkdirSync(home);
  git(home, "init", "-q", "-b", "main");
  write(join(home, "selo.yaml"), manifest);
  write(join(home, "components", "api.md"), "# api\n\n```component\nkind: api\ncommands:\n  build: b\n  test: t\n```\n");
  write(join(home, ".planning", "domain", "todo.md"), "# Todo\n\n## Rules\n\n- **BR-01** — A todo has a title.\n");
  write(join(home, ".planning", "changelog.md"), "# Changelog\n");
  git(home, "add", ".");
  git(home, "commit", "-q", "-m", "init");
  return { dir, home };
};

// A selo worktree of a detached project: the project's worktree and, at `{worktree}/.selo`, the companion's, both on
// the branch `name`.
export const detachedWorktree = (dir, name) => {
  const wt = join(dir, ".claude", "worktrees", name);
  git(dir, "worktree", "add", "-q", wt, "-b", name, "refs/heads/main");
  git(join(dir, ".selo"), "worktree", "add", "-q", join(wt, ".selo"), "-b", name, "refs/heads/main");
  return wt;
};
