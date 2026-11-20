import type { components } from "../../../api/schema.d.ts";

export type PrFile = components["schemas"]["PrFile"];

// `workbench` FR-28: the lines beyond which a file starts folded.
const BIG = 500;
const LOCKFILES = new Set(["package-lock.json", "pnpm-lock.yaml", "yarn.lock", "Cargo.lock"]);

// `workbench` FR-28: a file beyond 500 lines changed, a binary file (no counts) or a lockfile starts folded.
export function startsFolded(f: Pick<PrFile, "file" | "added" | "removed">): boolean {
  if (f.added === null || f.removed === null || f.added + f.removed > BIG) return true;
  const name = f.file.slice(f.file.lastIndexOf("/") + 1);
  return LOCKFILES.has(name) || name.endsWith(".lock");
}
