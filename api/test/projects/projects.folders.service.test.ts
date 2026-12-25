import { describe, expect, it, vi } from "vitest";
import { createFolderService, type FolderDisk } from "../../src/features/projects/projects.folders.js";

// `project` BR-75: what a real disk does not show on demand: a drive that never answers, a folder that cannot be read, a share.

const HOME = process.platform === "win32" ? "C:\\home" : "/home";
const isWindows = process.platform === "win32";
const systemError = (code: string) => Object.assign(new Error(code), { code });

const service = (disk: Partial<FolderDisk>, { last = null, roots = [] }: { last?: string | null; roots?: string[] } = {}) => {
  const fake = {
    isFolder: vi.fn<FolderDisk["isFolder"]>(disk.isFolder ?? (() => Promise.resolve(true))),
    entries: vi.fn<FolderDisk["entries"]>(disk.entries ?? (() => Promise.resolve([]))),
    linkTarget: vi.fn<FolderDisk["linkTarget"]>(disk.linkTarget ?? (() => Promise.reject(systemError("EINVAL")))),
  };
  return { disk: fake, folders: createFolderService({ projects: { roots: () => roots }, parents: { read: () => Promise.resolve(last) }, homeDir: HOME, disk: fake, answerMs: 20 }) };
};

describe("the folders of one folder", () => {
  it.runIf(isWindows)("lists the drives at the top, leaving out one that never answers and asking it no second time meanwhile", async () => {
    // Arrange
    const isFolder = vi.fn<FolderDisk["isFolder"]>((path) => (path === "Z:\\" ? new Promise(() => {}) : path === "C:\\" || path === "D:\\" ? Promise.resolve(true) : Promise.reject(systemError("ENOENT"))));
    const { folders } = service({ isFolder });

    // Act
    const first = await folders.list("");
    const second = await folders.list("");

    // Assert
    const drives = [{ name: "C:\\", path: "C:\\" }, { name: "D:\\", path: "D:\\" }];
    expect(first).toEqual({ path: "", parent: null, folders: drives, isCut: false });
    expect(second).toEqual(first);
    expect(isFolder.mock.calls.filter(([path]) => path === "Z:\\")).toHaveLength(1);
  });

  it.runIf(isWindows)("goes up from a drive to the list of drives", async () => {
    // Act
    const list = await service({}).folders.list("C:\\");

    // Assert
    expect([list.path, list.parent]).toEqual(["C:\\", ""]);
  });

  it.each(["\\\\server\\share", "//server/share", "\\/server\\share", "\\\\?\\UNC\\server\\share", "\\\\.\\C:\\", "\\\\?\\GLOBALROOT\\Device\\Mup\\server\\share", "//?/GLOBALROOT/Device/Mup/server/share"])("refuses the network path %s without any access to the disk", async (path) => {
    // Arrange
    const { disk, folders } = service({});

    // Act
    const refused = folders.list(path);

    // Assert
    await expect(refused).rejects.toMatchObject({ status: 422, code: "network_path" });
    expect(disk.isFolder).not.toHaveBeenCalled();
    expect(disk.entries).not.toHaveBeenCalled();
  });

  it.runIf(isWindows)("lists a folder of a drive given in its long form, never one that climbs out of its drive", async () => {
    // Arrange
    const { disk, folders } = service({});

    // Act
    const list = await folders.list("\\\\?\\C:\\code");
    const climbing = folders.list("\\\\?\\C:\\..\\UNC\\server\\share");

    // Assert
    expect(list.path).toBe("\\\\?\\C:\\code");
    await expect(climbing).rejects.toMatchObject({ status: 422 });
    expect(disk.isFolder.mock.calls).toEqual([["\\\\?\\C:\\code"]]);
  });

  it.each(["\\\\server\\share", "\\\\?\\GLOBALROOT\\Device\\Mup\\server\\share"])("leaves out a link to the network share %s without following it", async (target) => {
    // Arrange
    const { disk, folders } = service({
      entries: () => Promise.resolve([{ name: "share", isFolder: false, isLink: true }]),
      linkTarget: () => Promise.resolve(target),
    });

    // Act
    const list = await folders.list(HOME);

    // Assert
    expect(list.folders).toEqual([]);
    expect(disk.isFolder.mock.calls).toEqual([[HOME]]);
  });

  it.each(["EACCES", "EPERM"])("refuses a folder the system does not let it read (%s)", async (code) => {
    // Arrange
    const { folders } = service({ entries: () => Promise.reject(systemError(code)) });

    // Act
    const refused = folders.list(HOME);

    // Assert
    await expect(refused).rejects.toMatchObject({ status: 403, code: "folder_unreadable" });
  });

  it("proposes neither a last parent on a network share, never contacted, nor one that never answers", async () => {
    // Arrange
    const shared = service({}, { last: "\\\\server\\share" });
    const dead = isWindows ? "Z:\\code" : "/mnt/dead";
    const hung = service({ isFolder: (path) => (path === dead ? new Promise(() => {}) : Promise.resolve(true)) }, { last: dead });

    // Act
    const lists = [await shared.folders.list(undefined), await hung.folders.list(undefined)];

    // Assert
    expect(lists.map((l) => l.path)).toEqual([HOME, HOME]);
    expect(shared.disk.isFolder.mock.calls).toEqual([[HOME]]);
  });
});
