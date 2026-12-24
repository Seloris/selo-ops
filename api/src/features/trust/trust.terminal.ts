import { spawn as nodeSpawn } from "node:child_process";
import { existsSync } from "node:fs";
import { win32 } from "node:path";
import { runEnvOf } from "../../shared/claude.js";

// `app` FR-47: « Ouvrir Claude Code ici », Claude Code's own trust dialog in a terminal window of this machine: the system's
// in the server, a fake in the tests and the demo.
export interface ClaudeTerminal {
  // Rejects where no window can be opened.
  open(folder: string): Promise<void>;
  // What the person types instead.
  commandOf(folder: string): string;
}

type Spawn = (command: string, args: string[], options: { cwd: string; env: NodeJS.ProcessEnv; stdio: "ignore"; windowsHide: boolean; windowsVerbatimArguments: boolean }) => {
  once(event: "exit", listener: (code: number | null) => void): unknown;
  once(event: "error", listener: (error: Error) => void): unknown;
};

const envValue = (env: NodeJS.ProcessEnv, name: string) => Object.entries(env).find(([key]) => key.toUpperCase() === name)?.[1];

// The program's full path, looked for in PATH alone: Windows looks in the working directory first, and the folder not trusted
// yet could hold a `claude.exe` of its own.
function programOf(bin: string, env: NodeJS.ProcessEnv): string {
  if (/[\\/]/.test(bin)) return win32.resolve(bin);
  const names = win32.extname(bin) === "" ? [".exe", ".cmd", ".bat"].map((extension) => bin + extension) : [bin];
  const folders = (envValue(env, "PATH") ?? "").split(";").map((folder) => folder.replace(/"/g, "").trim());
  const found = folders.filter((folder) => win32.isAbsolute(folder)).flatMap((folder) => names.map((name) => win32.join(folder, name))).find((path) => existsSync(path));
  if (found === undefined) throw new Error(`${bin} is not on the PATH`);
  return found;
}

// PowerShell, Windows' own terminal, also ends a quoted text on a typographic quote (`L’atelier`).
const powershellQuoted = (text: string) => `'${text.replace(/['‘’‚‛]/g, "$&$&")}'`;
const shellQuoted = (text: string) => `'${text.replace(/'/g, "'\\''")}'`;

export function createClaudeTerminal({ bin, env = process.env, platform = process.platform, spawn = nodeSpawn as Spawn }: { bin: string; env?: NodeJS.ProcessEnv; platform?: NodeJS.Platform; spawn?: Spawn }): ClaudeTerminal {
  const isBare = /^[\w.-]+$/.test(bin);
  return {
    async open(folder) {
      if (platform !== "win32") throw new Error("No terminal window is opened on this system");
      const cwd = win32.normalize(folder);
      // cmd.exe would start in Windows' own folder instead.
      if (cwd.startsWith("\\\\")) throw new Error("No terminal window is opened in a network folder");
      const program = programOf(bin, env);
      // `start` gives Claude Code a console window of its own, which a detached child has not; the folder is the working
      // directory, never a part of the command line. npm's `claude.cmd` calls `node` by its bare name: the variable, handed
      // down to that window, keeps cmd.exe from looking for it in the folder first.
      const child = spawn(win32.join(envValue(env, "SYSTEMROOT") ?? "C:\\Windows", "System32", "cmd.exe"), ["/d", "/s", "/c", `"start "" "${program}""`], { cwd, env: { ...runEnvOf(env), NoDefaultCurrentDirectoryInExePath: "1" }, stdio: "ignore", windowsHide: true, windowsVerbatimArguments: true });
      await new Promise<void>((resolve, reject) => {
        child.once("error", reject);
        child.once("exit", (code) => (code === 0 ? resolve() : reject(new Error(`cmd.exe answered ${String(code)}`))));
      });
    },
    commandOf: (folder) =>
      platform === "win32"
        ? `Set-Location -LiteralPath ${powershellQuoted(win32.normalize(folder))}; ${isBare ? bin : `& ${powershellQuoted(bin)}`}`
        : `cd ${shellQuoted(folder)} && ${isBare ? bin : shellQuoted(bin)}`,
  };
}
