import { readdir, readlink, stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { AppError, BusinessRuleError } from "../../shared/errors.js";
import type { AppSettingsRepository } from "../settings/settings.repository.js";
import { isMachinePath } from "./projects.add.js";
import { createDiskProbe } from "./projects.probe.js";
import type { FolderList } from "./projects.schema.js";
import type { ProjectService } from "./projects.service.js";

const PARENT_KEY = "newProjectParent";
const FOLDERS_MAX = 500;
const DRIVES = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].map((letter) => `${letter}:\\`);

// Any path of two separators may reach a share (`\\?\UNC\…`, `\\?\GLOBALROOT\Device\Mup\…`) or a device (`\\.\NUL`): only
// `\\?\C:\…`, as a link's target may read, is this machine's.
const isNetworkPath = (path: string) => /^[\\/]{2}/.test(path) && !/^\\\\\?\\[a-z]:\\/i.test(path);

// `project` BR-74: the parent folder of the last « Nouveau projet » added, kept in `app_settings`.
export function createNewProjectParentStore(appSettings: Pick<AppSettingsRepository, "read" | "write">) {
  return {
    async read(): Promise<string | null> {
      const parent = await appSettings.read(PARENT_KEY);
      return typeof parent === "string" ? parent : null;
    },
    save: (parent: string): Promise<void> => appSettings.write(PARENT_KEY, parent),
  };
}

export type NewProjectParentStore = ReturnType<typeof createNewProjectParentStore>;

// What the list reads of the disk; a failure rejects with the system's error.
export interface FolderDisk {
  isFolder(path: string): Promise<boolean>;
  entries(path: string): Promise<{ name: string; isFolder: boolean; isLink: boolean }[]>;
  linkTarget(path: string): Promise<string>;
}

export const systemDisk: FolderDisk = {
  isFolder: async (path) => (await stat(path)).isDirectory(),
  entries: async (path) => (await readdir(path, { withFileTypes: true })).map((e) => ({ name: e.name, isFolder: e.isDirectory(), isLink: e.isSymbolicLink() })),
  linkTarget: (path) => readlink(path),
};

function refusalOf(error: unknown, folder: string): AppError {
  const code = error instanceof Error && "code" in error ? error.code : undefined;
  if (code === "ENOENT") return new AppError(404, "folder_missing", `${folder} does not exist`);
  if (code === "ENOTDIR") return new BusinessRuleError("not_a_folder", `${folder} is not a folder`);
  return new AppError(403, "folder_unreadable", `${folder} cannot be read`);
}

// `project` BR-74, BR-75: the folder proposed for a new project, and the folders of one folder, by their names alone.
export function createFolderService({
  projects,
  parents,
  homeDir,
  disk = systemDisk,
  answerMs,
}: {
  projects: Pick<ProjectService, "roots">;
  parents: Pick<NewProjectParentStore, "read">;
  homeDir: string;
  disk?: FolderDisk;
  answerMs?: number;
}) {
  const isFolderNow = createDiskProbe((path) => disk.isFolder(path), answerMs);

  async function proposed(): Promise<string> {
    const isProposable = async (folder: string) => !isNetworkPath(folder) && (await isFolderNow(folder));
    const last = await parents.read();
    if (last !== null && (await isProposable(last))) return last;
    const counts = new Map<string, { folder: string; count: number }>();
    for (const root of projects.roots()) {
      const folder = dirname(resolve(root));
      const key = process.platform === "win32" ? folder.toLowerCase() : folder;
      counts.set(key, { folder, count: (counts.get(key)?.count ?? 0) + 1 });
    }
    const holders = [...counts.values()].sort((a, b) => b.count - a.count || a.folder.localeCompare(b.folder));
    for (const { folder } of holders) if (await isProposable(folder)) return folder;
    return homeDir;
  }

  async function drives(): Promise<FolderList> {
    const folders: FolderList["folders"] = [];
    for (const drive of DRIVES) if (await isFolderNow(drive)) folders.push({ name: drive, path: drive });
    return { path: "", parent: null, folders, isCut: false };
  }

  async function isLinkToFolder(path: string): Promise<boolean> {
    const target = await disk.linkTarget(path).catch(() => null);
    return target !== null && !isNetworkPath(target) && isFolderNow(path);
  }

  async function foldersOf(path: string): Promise<FolderList> {
    if (isNetworkPath(path)) throw new BusinessRuleError("network_path", "A network share's folders are not listed");
    if (!isMachinePath(path)) throw new BusinessRuleError("path_not_absolute", "The path is not an absolute path of this machine");
    const folder = resolve(path);
    // Windows' device names (`C:\NUL`) resolve to `\\.\NUL`.
    if (isNetworkPath(folder)) throw new BusinessRuleError("not_a_folder", `${path} is not a folder`);
    let entries: Awaited<ReturnType<FolderDisk["entries"]>>;
    try {
      if (!(await disk.isFolder(folder))) throw new BusinessRuleError("not_a_folder", `${folder} is a file`);
      entries = await disk.entries(folder);
    } catch (error) {
      throw error instanceof AppError ? error : refusalOf(error, folder);
    }
    const folders: FolderList["folders"] = [];
    let isCut = false;
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const entryPath = join(folder, entry.name);
      if (!entry.isFolder && !(entry.isLink && (await isLinkToFolder(entryPath)))) continue;
      if (folders.length === FOLDERS_MAX) {
        isCut = true;
        break;
      }
      folders.push({ name: entry.name, path: entryPath });
    }
    const parent = dirname(folder);
    return { path: folder, parent: parent !== folder ? parent : process.platform === "win32" ? "" : null, folders, isCut };
  }

  return {
    // No path: the folder proposed; an empty one: the top, Windows' drives.
    async list(path: string | undefined): Promise<FolderList> {
      if (path === undefined) return foldersOf(await proposed());
      if (path === "") return process.platform === "win32" ? drives() : foldersOf("/");
      return foldersOf(path);
    },
  };
}

export type FolderService = ReturnType<typeof createFolderService>;
