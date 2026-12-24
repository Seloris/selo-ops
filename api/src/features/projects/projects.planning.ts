import { readFileSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { seloPaths } from "./projects.home.js";

// The `.planning` files of a project's checkout, read on request, never written here (`session` BR-01; the to-do list
// and the ideas' conversion and append write theirs, `todo` BR-01, BR-05, `project` BR-08); a detached project's under
// its selo home (`project` BR-21).
export interface PlanningReader {
  // The file's text, or null when it is outside the root or cannot be read.
  read(root: string, path: string): string | null;
  // The same for several files of one checkout, its selo home looked for once: never kept beyond the request.
  at(root: string): CheckoutReader;
}
export type CheckoutReader = (path: string) => string | null;

const isUnder = (dir: string, full: string) => {
  const rel = relative(resolve(dir), full);
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
};

export function createPlanningReader(): PlanningReader {
  // By file, as long as its time and its size stand: the projects list reads every sheet again on each poll.
  const kept = new Map<string, { mtimeMs: number; size: number; text: string }>();
  const textOf = (full: string): string | null => {
    try {
      // Looked at before the read: a file written between the two is read again next time.
      const { mtimeMs, size } = statSync(full);
      const found = kept.get(full);
      if (found !== undefined && found.mtimeMs === mtimeMs && found.size === size) return found.text;
      const text = readFileSync(full, "utf8");
      kept.set(full, { mtimeMs, size, text });
      return text;
    } catch {
      kept.delete(full);
      return null;
    }
  };
  const at = (root: string): CheckoutReader => {
    const paths = seloPaths(root);
    return (path) => {
      const full = resolve(paths.pathOf(path));
      // Inside the checkout, or inside its selo home when that lies outside it (the vault's, `project` BR-37).
      return isUnder(root, full) || isUnder(paths.home(), full) ? textOf(full) : null;
    };
  };
  return { at, read: (root, path) => at(root)(path) };
}
