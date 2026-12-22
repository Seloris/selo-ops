import { statSync } from "node:fs";
import { join } from "node:path";
import type { GitDiffReader } from "../sessions/sessions.git.js";
import { companionOf, headBranch, planningHome, seloHome } from "./projects.home.js";
import { landingBaseOf, readLandingBase, type LandingBase, type LandingReader } from "./projects.landings.js";

// A branch name as a file spells it; anything else never reaches git, and `refs/heads/` keeps it from reading as an option.
export const BRANCH = /^(?!-)(?!.*\.\.)[A-Za-z0-9._/-]+$/;
const CHANGELOG = ".planning/changelog.md";

// `project` BR-64: while a main checkout is on a branch under test, what landed is read from the base branch, never from its
// files. Under test: its HEAD is the branch of one of its landing entries, whatever Selo Ops' own rows say.
export function createLandedReader({ landings, git }: { landings: Pick<LandingReader, "read">; git: Pick<GitDiffReader, "fileAt"> }) {
  // The base branch's ref in the repository of `home` (the checkout, or a detached project's companion) and that
  // repository's top, null when its files are what landed: nothing under test, or the vault, whose branch no test changes.
  const baseOf = (root: string, home: string): { ref: string; top: string } | null => {
    const head = headBranch(root);
    if (head === null) return null;
    const entry = landings.read(join(root, ".git")).entries.find((e) => e.branch === head && e.baseBranch !== head);
    if (entry === undefined) return null;
    const companion = home === root ? null : companionOf(root, entry.baseBranch);
    if (companion?.prefix !== undefined) return null;
    const branch = home === root ? entry.baseBranch : (companion?.branch ?? null);
    return branch !== null && BRANCH.test(branch) ? { ref: `refs/heads/${branch}`, top: companion?.top ?? root } : null;
  };
  const refOf = (root: string, home: string): string | null => baseOf(root, home)?.ref ?? null;
  // Asked every 5 s by the lists: one git per file until the base branch moves. No file for a packed ref: its next move writes one.
  const kept = new Map<string, { stamp: string; text: Promise<string | null> }>();
  const textAt = (home: string, { ref, top }: { ref: string; top: string }, file: string): Promise<string | null> => {
    const stat = statSync(join(top, ".git", ref), { throwIfNoEntry: false });
    const stamp = `${ref} ${stat === undefined ? "" : `${String(stat.mtimeMs)}:${String(stat.ino)}`}`;
    const key = `${home} ${file}`;
    const known = kept.get(key);
    if (known?.stamp === stamp) return known.text;
    const text = git.fileAt(home, ref, `./${file}`);
    kept.set(key, { stamp, text });
    text.catch(() => kept.delete(key));
    return text;
  };
  return {
    refOf,
    // The changelog as it landed; undefined: the checkout's own file is it.
    changelog: async (root: string): Promise<string | null | undefined> => {
      const home = planningHome(root);
      const base = baseOf(root, home);
      return base === null ? undefined : textAt(home, base, CHANGELOG);
    },
    // sessions-live FR-105: the changelog and VERSION a landing's version is read from; git failing reads as neither.
    landingBase: async (root: string): Promise<LandingBase> => {
      const read = async (home: string, file: string) => {
        const base = baseOf(root, home);
        return base === null ? null : ((await textAt(home, base, file).catch(() => null)) ?? "");
      };
      const own = readLandingBase(root);
      const changelog = await read(planningHome(root), CHANGELOG);
      const version = await read(seloHome(root), "VERSION");
      const landed = landingBaseOf(changelog ?? "", version ?? "");
      return { lines: changelog === null ? own.lines : landed.lines, version: version === null ? own.version : landed.version };
    },
  };
}

export type LandedReader = ReturnType<typeof createLandedReader>;
