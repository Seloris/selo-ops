// A throwaway detached project (rules-detached.md): the project's repository, with the team's own
// CLAUDE.md and no selo file, and its selo home `.selo/`, a repository of its own left out by `.git/info/exclude`.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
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
  write(join(home, "components", "api.md"), "# api\n\n```component\nkind: api\ncommands:\n  build: node -e 0\n  test: t\n```\n");
  write(join(home, ".planning", "domain", "todo.md"), "# Todo\n\n## Rules\n\n- **BR-01** — A todo has a title.\n");
  write(join(home, ".planning", "changelog.md"), "# Changelog\n");
  git(home, "add", ".");
  git(home, "commit", "-q", "-m", "init");
  return { dir, home };
};

// A partially detached project (`planning: project`, `project` BR-41): as detachedProject, its `.planning/` (a domain
// sheet, the changelog) at the root, tracked in the project's repository; the home holds selo's own files only.
export const partialProject = ({ manifest = "name: d\nplanning: project\nchangelog: fragments\ncomponents:\n  - {name: api, path: api}\n" } = {}) => {
  const { dir, home } = detachedProject({ manifest });
  git(home, "rm", "-rq", ".planning");
  git(home, "commit", "-q", "-m", "planning: project");
  write(join(dir, ".planning", "domain", "todo.md"), "# Todo\n\n## Rules\n\n- **BR-01** — A todo has a title.\n");
  write(join(dir, ".planning", "changelog.md"), "# Changelog\n");
  git(dir, "add", ".planning");
  git(dir, "commit", "-q", "-m", "planning");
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

// A detached project whose companion is a project's folder of a shared one (`project` BR-28): a bare `remote` holding
// another project's branch (`other/main`, its folder `other/`) and a default `main` holding `old/`; `.selo/` its clone,
// on the orphan branch `{folder}/main` holding `{folder}/` only, the project's selo files there. `home` the folder,
// `companion` the clone's top. `planning: "project"` (BR-41): its `.planning/` at the project's root, tracked there.
export const sharedProject = ({ folder = "d", planning = null, manifest = `name: d\n${planning ? `planning: ${planning}\n` : ""}changelog: fragments\ncomponents:\n  - {name: api, path: api}\n` } = {}) => {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "selo-shared-")));
  const remote = join(dir, ".remote.git");
  git(dir, "init", "-q", "-b", "main");
  write(join(dir, ".git", "info", "exclude"), ".selo/\n.remote.git/\n.claude/worktrees/\n.claude/local/\n");
  write(join(dir, "api", "index.js"), "export default 1;\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "init");
  git(dir, "init", "-q", "--bare", "-b", "main", remote);
  const seed = join(dir, ".seed");
  git(dir, "clone", "-q", remote, seed);
  write(join(seed, "old", "selo.yaml"), "name: old\ncomponents:\n  - {name: a, path: a}\n");
  git(seed, "add", ".");
  git(seed, "commit", "-q", "-m", "old");
  git(seed, "push", "-q", "origin", "HEAD:refs/heads/main");
  git(seed, "checkout", "-q", "--orphan", "other/main");
  git(seed, "rm", "-rqf", ".");
  write(join(seed, "other", "selo.yaml"), "name: other\ncomponents:\n  - {name: b, path: b}\n");
  git(seed, "add", ".");
  git(seed, "commit", "-q", "-m", "other");
  git(seed, "push", "-q", "origin", "other/main");
  rmSync(seed, { recursive: true, force: true });
  const companion = join(dir, ".selo");
  git(dir, "clone", "-q", remote, companion);
  git(companion, "checkout", "-q", "--orphan", `${folder}/main`);
  git(companion, "rm", "-rqf", "--ignore-unmatch", ".");
  const home = join(companion, folder);
  write(join(home, "selo.yaml"), manifest);
  write(join(home, "components", "api.md"), "# api\n\n```component\nkind: api\ncommands:\n  build: node -e 0\n  test: t\n```\n");
  const specs = planning === "project" ? dir : home;
  write(join(specs, ".planning", "domain", "todo.md"), "# Todo\n\n## Rules\n\n- **BR-01** — A todo has a title.\n");
  write(join(specs, ".planning", "changelog.md"), "# Changelog\n");
  git(companion, "add", ".");
  git(companion, "commit", "-q", "-m", "init");
  if (specs === dir) git(dir, "add", ".planning"), git(dir, "commit", "-q", "-m", "planning");
  return { dir, home, companion, remote };
};

// A selo worktree of a shared-companion project: as detachedWorktree, the companion's branch made from `{folder}/main`.
export const sharedWorktree = (dir, name, folder = "d") => {
  const wt = join(dir, ".claude", "worktrees", name);
  git(dir, "worktree", "add", "-q", wt, "-b", name, "refs/heads/main");
  git(join(dir, ".selo"), "worktree", "add", "-q", join(wt, ".selo"), "-b", name, `refs/heads/${folder}/main`);
  return wt;
};

// A detached project whose selo home is its folder of the person's vault (`project` BR-37): the project's repository
// and, beside it, `vault`, a repository holding a LifeOS note and another project's folder `Artefacts/other/`; the home
// `{vault}/Artefacts/{folder}`, recorded in the project's git folder (`selo/home.json`). `parent` holds both: remove it.
// `planning` as sharedProject's.
export const vaultProject = ({ folder = "d", planning = null, manifest = `name: d\n${planning ? `planning: ${planning}\n` : ""}changelog: fragments\ncomponents:\n  - {name: api, path: api}\n` } = {}) => {
  const parent = realpathSync.native(mkdtempSync(join(tmpdir(), "selo-vault-")));
  const dir = join(parent, "project");
  const vault = join(parent, "vault");
  mkdirSync(dir);
  mkdirSync(vault);
  git(dir, "init", "-q", "-b", "main");
  write(join(dir, ".git", "info", "exclude"), ".selo/\n.claude/worktrees/\n.claude/local/\n");
  write(join(dir, "api", "index.js"), "export default 1;\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "init");
  git(vault, "init", "-q", "-b", "main");
  write(join(vault, "Daily", "note.md"), "# A LifeOS note\n");
  write(join(vault, "Artefacts", "other", "selo.yaml"), "name: other\ncomponents:\n  - {name: b, path: b}\n");
  const home = join(vault, "Artefacts", folder);
  write(join(home, "selo.yaml"), manifest);
  write(join(home, "components", "api.md"), "# api\n\n```component\nkind: api\ncommands:\n  build: node -e 0\n  test: t\n```\n");
  const specs = planning === "project" ? dir : home;
  write(join(specs, ".planning", "domain", "todo.md"), "# Todo\n\n## Rules\n\n- **BR-01** — A todo has a title.\n");
  write(join(specs, ".planning", "changelog.md"), "# Changelog\n");
  git(vault, "add", ".");
  git(vault, "commit", "-q", "-m", "init");
  if (specs === dir) git(dir, "add", ".planning"), git(dir, "commit", "-q", "-m", "planning");
  write(join(dir, ".git", "selo", "home.json"), JSON.stringify({ vault: vault.replace(/\\/g, "/"), folder }) + "\n");
  return { parent, dir, vault, home };
};

// A selo worktree of a vault-home project: the project's worktree on `name` and, at `{worktree}/.selo`, the vault's on
// `{folder}/{name}`, made from the vault's `main`.
export const vaultWorktree = (dir, vault, name, folder = "d") => {
  const wt = join(dir, ".claude", "worktrees", name);
  git(dir, "worktree", "add", "-q", wt, "-b", name, "refs/heads/main");
  git(vault, "worktree", "add", "-q", join(wt, ".selo"), "-b", `${folder}/${name}`, "refs/heads/main");
  return wt;
};
