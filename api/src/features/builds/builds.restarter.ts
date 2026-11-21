import { spawn as nodeSpawn } from "node:child_process";

// `app` FR-29: has the desktop app restart this API: its program in the server, a fake in the tests, none in the demo.
export type ApiRestarter = () => Promise<void>;

type Spawn = (command: string, args: string[], options: { detached: boolean; stdio: "ignore"; windowsHide: boolean }) => {
  once(event: "spawn", listener: () => void): unknown;
  once(event: "error", listener: (error: Error) => void): unknown;
  unref(): void;
};

// The desktop app's program with `--restart` (`desktop` FR-04) hands the restart to the running app and exits; detached, so
// that it outlives this API, which the restart stops. Resolved once it started: the restart itself is not awaited.
export function createDesktopRestarter({ exe, spawn = nodeSpawn as Spawn }: { exe: string; spawn?: Spawn }): ApiRestarter {
  return () =>
    new Promise((resolve, reject) => {
      const child = spawn(exe, ["--restart"], { detached: true, stdio: "ignore", windowsHide: true });
      child.once("error", reject);
      child.once("spawn", () => {
        child.unref();
        resolve();
      });
    });
}
