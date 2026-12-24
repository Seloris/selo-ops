import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { gitCommonDir } from "../projects/projects.home.js";

const slash = (path: string) => path.replace(/\\/g, "/");

// The one spelling Claude Code reads its marks under: the disk's own case, `/` between the names.
export const diskPathOf = (path: string): string => slash(realpathSync.native(path)).replace(/^[a-z]:/, (drive) => drive.toUpperCase());

// A folder reached through a mapped drive or a link: Claude Code may key either path. Another case alone is no other path.
const spellingsOf = (folder: string): string[] => {
  const real = diskPathOf(folder);
  const given = slash(folder);
  return given.toLowerCase() === real.toLowerCase() ? [real] : [real, given];
};

// The main checkout of a worktree, which its repository must name back: a `.git` file alone could point at any repository.
function mainCheckoutOf(top: string): string | null {
  const common = gitCommonDir(top);
  if (common === null || basename(common) !== ".git" || dirname(common) === top) return null;
  try {
    const own = diskPathOf(join(top, ".git"));
    const isNamedBack = readdirSync(join(common, "worktrees")).some((name) => {
      try {
        const folder = join(common, "worktrees", name);
        return diskPathOf(resolve(folder, readFileSync(join(folder, "gitdir"), "utf8").trim())) === own;
      } catch {
        // A worktree removed by hand.
        return false;
      }
    });
    return isNamedBack ? dirname(common) : null;
  } catch {
    return null;
  }
}

export interface TrustRoot {
  // The repository's root (a worktree's main checkout), or the folder itself outside git, as the disk writes it.
  root: string;
  // The folders whose mark covers a session started there.
  covering: string[];
}

// `project` BR-65: the folder Claude Code's trust is kept on, read from the files. A folder not there yet (a worktree freed
// for a test) reads from its nearest parent; null when nothing can be said.
export function trustRootOf(folder: string): TrustRoot | null {
  try {
    const asked = resolve(folder);
    let place = asked;
    while (!existsSync(place)) {
      if (dirname(place) === place) return null;
      place = dirname(place);
    }
    let top = place;
    while (!existsSync(join(top, ".git"))) {
      if (dirname(top) === top) return place === asked ? { root: diskPathOf(place), covering: spellingsOf(place) } : null;
      top = dirname(top);
    }
    const main = mainCheckoutOf(top);
    return { root: diskPathOf(main ?? top), covering: [...(main === null ? [] : spellingsOf(main)), ...spellingsOf(top)] };
  } catch {
    return null;
  }
}
