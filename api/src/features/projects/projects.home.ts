import { existsSync } from "node:fs";
import { join } from "node:path";
import { MANIFEST_FILE } from "./projects.manifest.js";

// `project` BR-21: a detached project's selo home, a repository of its own nested in each of its checkouts.
export const HOME_DIR = ".selo";

// `project` BR-21: where a checkout's selo files live: its `.selo/` when that holds the manifest and the checkout itself
// holds none (a stray `.selo/` never changes an attached project), else the checkout; a worktree reads its own `.selo/`.
// Read on each call, as the files themselves are.
export function seloHome(root: string): string {
  if (existsSync(join(root, MANIFEST_FILE))) return root;
  const home = join(root, HOME_DIR);
  return existsSync(join(home, MANIFEST_FILE)) ? home : root;
}

export const isDetached = (root: string): boolean => seloHome(root) !== root;

// A selo file of the checkout as another rule names it at the root (`.planning/…`, `selo.yaml`, `VERSION`), at the same
// path under its home; a path the export already gives from the checkout (`.selo/.planning/…`) is kept as it is.
export function seloPath(root: string, file: string): string {
  const rel = file.replace(/\\/g, "/");
  if (rel === HOME_DIR || rel.startsWith(`${HOME_DIR}/`)) return join(root, file);
  return join(seloHome(root), file);
}

// `project` BR-22: the project's commit a companion commit stands for, the last `Code: {hash}` line of its body.
const CODE_LINE = /^Code:[ \t]*([0-9a-f]{4,40})[ \t]*$/gim;
export const codeOf = (body: string): string | null => [...body.matchAll(CODE_LINE)].pop()?.[1] ?? null;

// What an agent's prompt adds to a `.planning/…` path it names, so that a detached project's files are found.
export const HOME_NOTE = "under .selo/ in a detached project, whose checkout holds .selo/selo.yaml";
