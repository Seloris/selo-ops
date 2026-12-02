import { spawn as nodeSpawn } from "node:child_process";

// Opens a folder in this machine's file explorer (`workbench` FR-06): the system's in the server, a fake in the tests and the demo.
export type FolderOpener = (folder: string) => Promise<void>;

type Spawn = (command: string, args: string[], options: { detached: boolean; stdio: "ignore" }) => {
  once(event: "spawn", listener: () => void): unknown;
  once(event: "error", listener: (error: Error) => void): unknown;
  unref(): void;
};

const COMMANDS: Partial<Record<NodeJS.Platform, string>> = { win32: "explorer.exe", darwin: "open" };

// Explorer answers exit code 1 even when the window opens: only a start that failed is an error. No hidden window: it is
// the point.
export function createSystemFolderOpener({ spawn = nodeSpawn as Spawn, platform = process.platform }: { spawn?: Spawn; platform?: NodeJS.Platform } = {}): FolderOpener {
  const command = COMMANDS[platform] ?? "xdg-open";
  return (folder) =>
    new Promise((resolve, reject) => {
      const child = spawn(command, [folder], { detached: true, stdio: "ignore" });
      child.once("error", reject);
      child.once("spawn", () => {
        child.unref();
        resolve();
      });
    });
}
