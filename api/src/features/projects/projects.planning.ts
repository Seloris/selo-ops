import { readFileSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { seloHome, seloPath } from "./projects.home.js";

// The `.planning` files of a project's checkout, read on request, never written here (`session` BR-01; the to-do list
// and the ideas' conversion and append write theirs, `todo` BR-01, BR-05, `project` BR-08); a detached project's under
// its selo home (`project` BR-21).
export interface PlanningReader {
  // The file's text, or null when it is outside the root or cannot be read.
  read(root: string, path: string): string | null;
}

export function createPlanningReader(): PlanningReader {
  return {
    read: (root, path) => {
      const full = resolve(seloPath(root, path));
      // Inside the checkout, or inside its selo home when that lies outside it (the vault's, `project` BR-37).
      const isUnder = (dir: string) => {
        const rel = relative(resolve(dir), full);
        return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
      };
      if (!isUnder(root) && !isUnder(seloHome(root))) return null;
      try {
        return readFileSync(full, "utf8");
      } catch {
        return null;
      }
    },
  };
}
