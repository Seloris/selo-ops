import { existsSync, mkdirSync, rmSync, statSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { AppError, BusinessRuleError, ConflictError } from "../../shared/errors.js";
import type { LaunchService } from "../launches/launches.service.js";
import type { PrerequisiteService } from "../prerequisites/prerequisites.service.js";
import type { GitDiffReader } from "../sessions/sessions.git.js";
import { isDetached } from "./projects.home.js";
import type { NewProjectParentStore } from "./projects.folders.js";
import { DEFAULT_BASE_BRANCH, MANIFEST_FILE } from "./projects.manifest.js";
import { FolderNotTrustedError } from "../trust/trust.service.js";
import type { ProjectScanner } from "./projects.scanner.js";
import type { AddedProject, AddProject, FolderCheck, FolderKind } from "./projects.schema.js";
import type { ProjectService } from "./projects.service.js";
import { type ProjectSetupService, setupCommandOf } from "./projects.setups.js";

// On Windows, a path rooted on the current drive (`\code`) is no absolute path of this machine: a drive or a UNC share.
export const isMachinePath = (path: string) => isAbsolute(path) && (process.platform !== "win32" || /^(?:[A-Za-z]:[\\/]|\\\\)/.test(path));

// `project` BR-30, BR-31: « Ajouter un projet », a folder of this machine checked, created and initialised, then set up by a
// selo session in it, or listed by selo-feed's scan; never a selo file written by Selo Ops.
export function createProjectAddService({
  projects,
  launches,
  prerequisites,
  git,
  scanner,
  parents,
  setups,
}: {
  projects: Pick<ProjectService, "isRepoListed" | "projectIdOf">;
  launches: Pick<LaunchService, "assertSetupLaunchable" | "launchSetup">;
  prerequisites: Pick<PrerequisiteService, "assertMet" | "assertIdentity">;
  git: Pick<GitDiffReader, "commonDir" | "init">;
  scanner: ProjectScanner;
  parents: Pick<NewProjectParentStore, "save">;
  setups: Pick<ProjectSetupService, "hold" | "assertFree" | "follow" | "started" | "rescanned">;
}) {
  // A missing folder's nearest existing parent: the repository it would land in.
  function existingParentOf(folder: string): string {
    let parent = dirname(folder);
    while (!existsSync(parent) && dirname(parent) !== parent) parent = dirname(parent);
    return parent;
  }

  // `project` BR-30: the refusals that hold whatever is asked of the folder; nothing written before them.
  async function check(path: string): Promise<FolderCheck> {
    if (!isMachinePath(path)) throw new BusinessRuleError("path_not_absolute", "The path is not an absolute path of this machine");
    const folder = resolve(path);
    // A share that does not answer, or a folder the system refuses: said so, never taken as a missing one to create.
    const unreadable = (at: string) => new AppError(403, "folder_unreadable", `${at} cannot be read`);
    let isFolder: boolean | null;
    try {
      isFolder = (await stat(folder)).isDirectory();
    } catch (error) {
      const code = error instanceof Error && "code" in error ? error.code : undefined;
      if (code !== "ENOENT" && code !== "ENOTDIR") throw unreadable(folder);
      isFolder = null;
    }
    if (isFolder === false) throw new BusinessRuleError("not_a_folder", `${folder} is a file`);
    const parent = isFolder === null ? existingParentOf(folder) : folder;
    if (isFolder === null) {
      let isParentFolder: boolean;
      try {
        isParentFolder = statSync(parent).isDirectory();
      } catch {
        // No existing parent at all: a drive or a share that is not there.
        throw unreadable(parent);
      }
      if (!isParentFolder) throw new BusinessRuleError("not_a_folder", `${parent} is a file`);
    }
    const repo = await git.commonDir(parent);
    if (repo !== null && projects.isRepoListed(repo)) throw new ConflictError("already_listed", `Selo Ops already lists the repository of ${folder}`);
    if (isFolder === null) return { path: folder, kind: "missing", isInRepo: repo !== null };
    if (repo === null) {
      const names = await readdir(folder).catch(() => {
        throw unreadable(folder);
      });
      return { path: folder, kind: names.length === 0 ? "empty" : "plain", isInRepo: false };
    }
    // `project` BR-21, BR-28, BR-37: attached when the folder holds the manifest, detached when only its selo home does.
    const kind: FolderKind = existsSync(join(folder, MANIFEST_FILE)) ? "attached" : isDetached(folder) ? "detached" : "git";
    return { path: folder, kind, isInRepo: true };
  }

  async function add(input: AddProject): Promise<AddedProject> {
    if (!isMachinePath(input.path)) throw new BusinessRuleError("path_not_absolute", "The path is not an absolute path of this machine");
    // Two adds of one folder at once would start two setup sessions: the second is refused while the first runs.
    return setups.hold(resolve(input.path), "add", async () => {
      // `project` BR-74: the next one's proposal, never worth failing an add whose session runs.
      const keepParent = async () => {
        if (input.kind === "new") await parents.save(dirname(resolve(input.path))).catch(() => undefined);
      };
      try {
        const added = await addFolder(input);
        if (added.session !== null) await setups.started(added.setupId, added.session.sessionId);
        await keepParent();
        return added;
      } catch (error) {
        // Its folder is kept, and goes on as an existing one: that add would never say its parent.
        if (error instanceof FolderNotTrustedError) await keepParent();
        throw error;
      }
    });
  }

  async function addFolder({ path, kind: asked, mode, isAutoMode, isQuotaOverride = false }: AddProject): Promise<AddedProject> {
    const { path: folder, kind, isInRepo } = await check(path);
    const isNew = asked === "new";
    if (isNew && ((kind !== "missing" && kind !== "empty") || isInRepo)) throw new BusinessRuleError("folder_not_new", `${folder} is not empty, or lies in a git repository`);
    if (!isNew && kind === "missing") throw new BusinessRuleError("folder_missing", `${folder} does not exist`);
    // `project` BR-31: a detached project never turns back to attached.
    if (kind === "detached" && mode === "attached") throw new BusinessRuleError("detached_to_attached", "A detached project is never turned back to attached");
    await setups.assertFree(folder);
    if ((kind === "attached" && mode === "attached") || (kind === "detached" && mode === "detached")) {
      await prerequisites.assertMet("rescan", folder);
      await scanner.scan(folder);
      return { outcome: "rescanned", session: null, projectId: projects.projectIdOf(folder), setupId: await setups.rescanned(folder, mode) };
    }
    await prerequisites.assertMet("setup", folder);
    await launches.assertSetupLaunchable(isQuotaOverride);
    // What this call writes, undone when the setup does not start for another reason than trust: the folders it created, else the repository it initialised.
    let undo = () => {};
    if (kind === "missing" || kind === "empty" || kind === "plain") {
      let created: string | undefined;
      try {
        created = mkdirSync(folder, { recursive: true });
      } catch (error) {
        throw new AppError(502, "folder_create_failed", error instanceof Error ? error.message : String(error));
      }
      undo = created === undefined ? () => rmSync(join(folder, ".git"), { recursive: true, force: true }) : () => rmSync(created, { recursive: true, force: true });
    }
    let unfollow: () => Promise<unknown> = () => Promise.resolve();
    try {
      if (kind === "missing" || kind === "empty" || kind === "plain") {
        await git.init(folder, DEFAULT_BASE_BRANCH);
        await prerequisites.assertIdentity(folder);
      }
      // `project` BR-76: before the launch, so that an add whose launch waits for the person's trust is followed too.
      const followed = await setups.follow(folder, mode);
      unfollow = followed.undo;
      // Checked just above: the launch asks the quota no second time.
      const session = await launches.launchSetup(folder, { command: setupCommandOf(mode), isAutoMode, isQuotaOverride: true });
      return { outcome: "setup", session, projectId: null, setupId: followed.id };
    } catch (error) {
      // `project` BR-30: trust is kept on the folder as it is on disk, and the person's next add goes on from it, as « Reprendre ».
      if (error instanceof FolderNotTrustedError) throw error;
      // A follow left behind by a failed write shows stopped, and « Retirer » drops it.
      await unfollow().catch(() => undefined);
      try {
        undo();
      } catch {
        // The failure the person sees is the launch's; a leftover is theirs to remove.
      }
      throw error;
    }
  }

  return { check, add };
}

export type ProjectAddService = ReturnType<typeof createProjectAddService>;
