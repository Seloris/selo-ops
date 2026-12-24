import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { trustRootOf } from "../../src/features/trust/trust.root.js";
import { initRepository } from "../setup.js";

// `project` BR-65: real repositories, in a temporary folder.
const slash = (path: string) => path.replace(/\\/g, "/");

describe("trustRootOf", () => {
  let dir: string;
  let repo: string;

  beforeEach(() => {
    dir = realpathSync.native(mkdtempSync(join(tmpdir(), "selo-ops-trust-root-")));
    repo = join(dir, "App");
    mkdirSync(repo);
    initRepository(repo);
  });

  it("is the repository's root from its own folder and from a subfolder", () => {
    // Arrange
    mkdirSync(join(repo, "api", "src"), { recursive: true });

    // Act, Assert
    const expected = { root: slash(repo), covering: [slash(repo)] };
    expect(trustRootOf(repo)).toEqual(expected);
    expect(trustRootOf(join(repo, "api", "src"))).toEqual(expected);
  });

  it.runIf(process.platform === "win32")("is spelt as the disk writes it, whatever the case asked", () => {
    // Act, Assert
    expect(trustRootOf(repo.toLowerCase())).toEqual({ root: slash(repo), covering: [slash(repo)] });
  });

  it("is a worktree's main checkout, its own root covering it too", () => {
    // Arrange
    execFileSync("git", ["commit", "-q", "--allow-empty", "-m", "first"], { cwd: repo });
    const worktree = join(repo, ".claude", "worktrees", "tag");
    execFileSync("git", ["worktree", "add", "-q", "-b", "tag", worktree], { cwd: repo, stdio: "ignore" });

    // Act
    const place = trustRootOf(worktree);
    rmSync(worktree, { recursive: true });
    const freed = trustRootOf(worktree);

    // Assert
    expect(place).toEqual({ root: slash(repo), covering: [slash(repo), slash(worktree)] });
    // Freed for a test, its folder gone: its launch makes it again.
    expect(freed).toEqual({ root: slash(repo), covering: [slash(repo)] });
  });

  it("is a folder's own root when its .git file points at a repository that does not know it", () => {
    // Arrange
    const forged = join(dir, "forged");
    mkdirSync(forged);
    mkdirSync(join(repo, ".git", "worktrees", "x"), { recursive: true });
    writeFileSync(join(repo, ".git", "worktrees", "x", "commondir"), "../..\n");
    writeFileSync(join(forged, ".git"), `gitdir: ${join(repo, ".git", "worktrees", "x")}\n`);

    // Act, Assert
    expect(trustRootOf(forged)).toEqual({ root: slash(forged), covering: [slash(forged)] });
  });

  it("is the folder itself outside git, and unknown when it is not there", () => {
    // Arrange
    const plain = join(dir, "plain");
    mkdirSync(plain);

    // Act, Assert
    expect(trustRootOf(plain)).toEqual({ root: slash(plain), covering: [slash(plain)] });
    expect(trustRootOf(join(dir, "absent"))).toBeNull();
  });
});
