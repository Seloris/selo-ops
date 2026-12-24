import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import { isProjectPlanning, MANIFEST_FILE } from "./projects.manifest.js";

// `project` BR-21: a detached project's companion, a clone nested in each of its checkouts.
export const HOME_DIR = ".selo";
const PLANNING_DIR = ".planning";
// `project` BR-37: a detached project's home in the person's vault, `{vault}/Artefacts/{folder}`, which the project's git
// common dir records (`selo/home.json`, `{vault, folder}`), never a file of its checkout.
export const VAULT_HOME_DIR = "Artefacts";
const HOME_RECORD = ["selo", "home.json"];

// A checkout's git common dir, read from the files as the plugin's `manifest.mjs` does: its `.git` folder, or for a
// worktree the folder its `.git` file and `commondir` name. Null for a folder that is no checkout's top.
export function gitCommonDir(top: string): string | null {
  const dotGit = join(top, ".git");
  try {
    if (statSync(dotGit).isDirectory()) return dotGit;
    const own = /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync(dotGit, "utf8"))?.[1];
    if (own === undefined) return null;
    const gitdir = resolve(top, own);
    const common = existsSync(join(gitdir, "commondir")) ? readFileSync(join(gitdir, "commondir"), "utf8").trim() : ".";
    return resolve(gitdir, common);
  } catch {
    return null;
  }
}

// The branch a repository has checked out, from its HEAD; null on a detached HEAD (a rebase) or no repository.
export function headBranch(top: string): string | null {
  let gitdir = join(top, ".git");
  try {
    if (!statSync(gitdir).isDirectory()) {
      const own = /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync(gitdir, "utf8"))?.[1];
      if (own === undefined) return null;
      gitdir = resolve(top, own);
    }
    return /^ref:\s*refs\/heads\/(.+?)\s*$/m.exec(readFileSync(join(gitdir, "HEAD"), "utf8"))?.[1] ?? null;
  } catch {
    return null;
  }
}

// `project` BR-37: the home a checkout's record names: in the base checkout (its `.git` a folder) the vault's own
// `Artefacts/{folder}`, in a worktree its companion's (`{worktree}/.selo`, a worktree of the vault). Null without a
// record, or a malformed one.
function vaultOf(root: string): { vault: string; folder: string; companion: string; home: string } | null {
  const common = gitCommonDir(root);
  if (common === null) return null;
  let record: unknown;
  try {
    record = JSON.parse(readFileSync(join(common, ...HOME_RECORD), "utf8"));
  } catch {
    return null;
  }
  if (typeof record !== "object" || record === null) return null;
  const { vault, folder } = record as { vault?: unknown; folder?: unknown };
  if (typeof vault !== "string" || vault === "" || typeof folder !== "string" || folder === "") return null;
  const isBase = statSync(join(root, ".git"), { throwIfNoEntry: false })?.isDirectory() === true;
  const companion = isBase ? resolve(vault) : join(root, HOME_DIR);
  return { vault: resolve(vault), folder, companion, home: join(companion, VAULT_HOME_DIR, folder) };
}

// The selo homes a checkout may have, as the plugin's `manifest.mjs` reads them: the checkout itself when it holds the
// manifest (a stray `.selo/` never changes an attached project), else its `.selo/` when that holds it (a companion of
// its own, folder-less), else every folder of `.selo/` holding one (`project` BR-28: its folder of a shared companion),
// else the home in the vault its git folder records, when that holds one (`project` BR-37).
function homesOf(root: string): string[] {
  if (existsSync(join(root, MANIFEST_FILE))) return [root];
  const top = join(root, HOME_DIR);
  if (existsSync(join(top, MANIFEST_FILE))) return [top];
  let homes: string[] = [];
  try {
    homes = readdirSync(top, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith("."))
      .map((d) => d.name)
      .sort()
      .filter((n) => existsSync(join(top, n, MANIFEST_FILE)))
      .map((n) => join(top, n));
  } catch {
    // no `.selo/`
  }
  if (homes.length > 0) return homes;
  const vault = vaultOf(root);
  return vault !== null && existsSync(join(vault.home, MANIFEST_FILE)) ? [vault.home] : [];
}

// Where a checkout's selo files live (homesOf), else the checkout; two folders of a shared companion checked out at once
// (a broken clone, which the plugin refuses) read as none: the checkout. A worktree reads its own `.selo/`. Read on each
// call, as the files themselves are.
export function seloHome(root: string): string {
  const homes = homesOf(root);
  return homes.length === 1 ? (homes[0] ?? root) : root;
}

export const isDetached = (root: string): boolean => seloHome(root) !== root;

// `project` BR-41: the folder holding a checkout's `.planning/`: the checkout itself when attached, or when its home's
// `selo.yaml` says `planning: project`; else its selo home. Read on each call, as the manifest is.
export const planningHome = (root: string): string => planningHomeOf(root, seloHome(root));

function planningHomeOf(root: string, home: string): string {
  if (home === root) return root;
  try {
    return isProjectPlanning(readFileSync(join(home, MANIFEST_FILE), "utf8")) ? root : home;
  } catch {
    return home;
  }
}

// A detached checkout holding its own `.planning/` (BR-41): the export gives its `.planning/…` paths from the root.
export const isPlanningInProject = (root: string): boolean => {
  const home = seloHome(root);
  return home !== root && planningHome(root) === root;
};

// A detached checkout's companion: the clone's top (`.selo/`, where its git runs), its project's folder (null for a
// companion of its own) and the companion's base branch, `{folder}/{baseBranch}` (else `{baseBranch}`). Null attached.
// A home in the vault (`project` BR-37): the vault (a worktree's `.selo/`), `Artefacts/{folder}`, the vault's checked-out
// branch (null on a detached HEAD), and `prefix`, the folder naming its worktrees' branches (`{prefix}/{branch}`).
export interface Companion {
  top: string;
  folder: string | null;
  branch: string | null;
  prefix?: string;
}
export function companionOf(root: string, baseBranch: string): Companion | null {
  const home = seloHome(root);
  if (home === root) return null;
  const vault = vaultOf(root);
  if (vault !== null && home === vault.home) return { top: vault.companion, folder: `${VAULT_HOME_DIR}/${vault.folder}`, branch: headBranch(vault.vault), prefix: vault.folder };
  const top = join(root, HOME_DIR);
  const folder = home === top ? null : basename(home);
  return { top, folder, branch: folder === null ? baseBranch : `${folder}/${baseBranch}` };
}

// The companion's branch of a selo worktree on `branch`: the same name in a `.selo/` clone, `{folder}/{branch}` in the
// vault, which every project's worktrees share (`project` BR-37).
export const companionBranchOf = (companion: Companion, branch: string): string => (companion.prefix === undefined ? branch : `${companion.prefix}/${branch}`);

// The home's path from the checkout, with a trailing slash (`.selo/`, `.selo/{folder}/`), or "" attached; a home outside
// the checkout (the vault's, from the base checkout) absolute, with forward slashes, as the export gives its files.
export function homePrefix(root: string): string {
  const home = seloHome(root);
  const rel = relative(root, home).replace(/\\/g, "/");
  if (rel === "") return "";
  return rel.startsWith("../") || rel === ".." || isAbsolute(rel) ? `${home.replace(/\\/g, "/")}/` : `${rel}/`;
}

// A selo file of the checkout as another rule names it at the root (`.planning/…`, `selo.yaml`, `VERSION`), at the same
// path under its home (`.planning/…` under planningHome, `project` BR-41); a path the export already gives from the
// checkout (`.selo/{folder}/.planning/…`) is kept as it is, and so is an absolute one (a vault home's file, BR-37).
export const seloPath = (root: string, file: string): string => seloPaths(root).pathOf(file);

// The same for several files of one checkout, its homes looked for once: kept for one request at most.
export function seloPaths(root: string): { home: () => string; pathOf: (file: string) => string } {
  let home: string | undefined;
  let planning: string | undefined;
  const homeOnce = () => (home ??= seloHome(root));
  const pathOf = (file: string): string => {
    if (isAbsolute(file)) return resolve(file);
    const rel = file.replace(/\\/g, "/");
    if (rel === HOME_DIR || rel.startsWith(`${HOME_DIR}/`)) return join(root, file);
    if (rel === PLANNING_DIR || rel.startsWith(`${PLANNING_DIR}/`)) return join((planning ??= planningHomeOf(root, homeOnce())), file);
    return join(homeOnce(), file);
  };
  return { home: homeOnce, pathOf };
}

// `project` BR-22: the project's commit a companion commit stands for, the last `Code: {hash}` line of its body.
const CODE_LINE = /^Code:[ \t]*([0-9a-f]{4,40})[ \t]*$/gim;
export const codeOf = (body: string): string | null => [...body.matchAll(CODE_LINE)].pop()?.[1] ?? null;

// What an agent's prompt adds to a `.planning/…` path it names, so that a detached project's files are found.
export const HOME_NOTE =
  "in a detached project under its selo home: the folder {vault}/Artefacts/{folder} its git common dir's selo/home.json names ({worktree}/.selo/Artefacts/{folder} in a worktree), else .selo/{folder}/ when its checkout holds .selo/{folder}/selo.yaml (its folder of a shared companion), else .selo/ when it holds .selo/selo.yaml; but when that selo.yaml says planning: project, .planning/ stays at the checkout's root, tracked in the project's repository";
