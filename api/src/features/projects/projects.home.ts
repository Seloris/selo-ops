import { existsSync, readdirSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { MANIFEST_FILE } from "./projects.manifest.js";

// `project` BR-21: a detached project's companion, a clone nested in each of its checkouts.
export const HOME_DIR = ".selo";

// The selo homes a checkout may have, as the plugin's `manifest.mjs` reads them: the checkout itself when it holds the
// manifest (a stray `.selo/` never changes an attached project), else its `.selo/` when that holds it (a companion of
// its own, folder-less), else every folder of `.selo/` holding one (`project` BR-28: its folder of a shared companion).
function homesOf(root: string): string[] {
  if (existsSync(join(root, MANIFEST_FILE))) return [root];
  const top = join(root, HOME_DIR);
  if (existsSync(join(top, MANIFEST_FILE))) return [top];
  try {
    return readdirSync(top, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith("."))
      .map((d) => d.name)
      .sort()
      .filter((n) => existsSync(join(top, n, MANIFEST_FILE)))
      .map((n) => join(top, n));
  } catch {
    return [];
  }
}

// Where a checkout's selo files live (homesOf), else the checkout; two folders of a shared companion checked out at once
// (a broken clone, which the plugin refuses) read as none: the checkout. A worktree reads its own `.selo/`. Read on each
// call, as the files themselves are.
export function seloHome(root: string): string {
  const homes = homesOf(root);
  return homes.length === 1 ? (homes[0] ?? root) : root;
}

export const isDetached = (root: string): boolean => seloHome(root) !== root;

// A detached checkout's companion: the clone's top (`.selo/`, where its git runs), its project's folder (null for a
// companion of its own) and the companion's base branch, `{folder}/{baseBranch}` (else `{baseBranch}`). Null attached.
export function companionOf(root: string, baseBranch: string): { top: string; folder: string | null; branch: string } | null {
  const home = seloHome(root);
  if (home === root) return null;
  const top = join(root, HOME_DIR);
  const folder = home === top ? null : basename(home);
  return { top, folder, branch: folder === null ? baseBranch : `${folder}/${baseBranch}` };
}

// The home's path from the checkout, with a trailing slash (`.selo/`, `.selo/{folder}/`), or "" attached.
export function homePrefix(root: string): string {
  const rel = relative(root, seloHome(root)).replace(/\\/g, "/");
  return rel === "" ? "" : `${rel}/`;
}

// A selo file of the checkout as another rule names it at the root (`.planning/…`, `selo.yaml`, `VERSION`), at the same
// path under its home; a path the export already gives from the checkout (`.selo/{folder}/.planning/…`) is kept as it is.
export function seloPath(root: string, file: string): string {
  const rel = file.replace(/\\/g, "/");
  if (rel === HOME_DIR || rel.startsWith(`${HOME_DIR}/`)) return join(root, file);
  return join(seloHome(root), file);
}

// `project` BR-22: the project's commit a companion commit stands for, the last `Code: {hash}` line of its body.
const CODE_LINE = /^Code:[ \t]*([0-9a-f]{4,40})[ \t]*$/gim;
export const codeOf = (body: string): string | null => [...body.matchAll(CODE_LINE)].pop()?.[1] ?? null;

// What an agent's prompt adds to a `.planning/…` path it names, so that a detached project's files are found.
export const HOME_NOTE = "under .selo/{folder}/ in a detached project whose checkout holds .selo/{folder}/selo.yaml (its folder of a shared companion), under .selo/ when it holds .selo/selo.yaml";
