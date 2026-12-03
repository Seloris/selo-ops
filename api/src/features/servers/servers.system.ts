import { execFile } from "node:child_process";
import { connect } from "node:net";
import { promisify } from "node:util";
import { z } from "zod";

const run = promisify(execFile);

// A process listening on a port (`server` BR-05).
export interface ListeningProcess {
  port: number;
  pid: number;
  // Its program's name (`node.exe`), path and command line, when the system tells them.
  name: string | null;
  path: string | null;
  commandLine: string | null;
}

// `server` BR-09: what Selo Ops reads of a service « vu seulement »: whether it runs, never more.
export interface SeenTarget {
  port?: number | undefined;
  windowsService?: string | undefined;
  processName?: string | undefined;
}

// The machine as the servers page sees it: in the server the system's, fakes in the tests and the demo.
export interface ServerSystem {
  // Whether something answers on the port, on either loopback stack.
  answers(port: number): Promise<boolean>;
  // The processes listening on these ports.
  listeners(ports: number[]): Promise<ListeningProcess[]>;
  // Stops a process and its children (`server` BR-05, a take-over on the person's confirmation).
  killTree(pid: number): Promise<void>;
  // Whether a Windows service runs, or a process of that name; read, never controlled.
  isRunning(target: SeenTarget): Promise<boolean>;
}

const knock = (port: number, host: string) =>
  new Promise<boolean>((done) => {
    const socket = connect({ port, host });
    socket.setTimeout(500, () => (socket.destroy(), done(false)));
    socket.once("connect", () => (socket.destroy(), done(true)));
    socket.once("error", () => done(false));
  });

const listenerSchema = z.object({ port: z.number(), pid: z.number(), name: z.string().nullish(), path: z.string().nullish(), commandLine: z.string().nullish() });

const powershell = async (command: string) =>
  (await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command], { windowsHide: true, timeout: 15_000, maxBuffer: 4 * 1024 * 1024 })).stdout.trim();
// Only names a Windows service or a process may have: the setting is the person's text.
const safeName = (name: string) => /^[\w .-]{1,100}$/.test(name);

// shortcut: Windows only; elsewhere no listener is found, so no « Lancé ailleurs » nor take-over and no port-held process.
export function createSystem(): ServerSystem {
  const isWindows = process.platform === "win32";
  return {
    answers: async (port) => (await knock(port, "127.0.0.1")) || (await knock(port, "::1")),
    listeners: async (ports) => {
      const wanted = ports.filter((p) => Number.isInteger(p) && p > 0 && p < 65536);
      if (!isWindows || wanted.length === 0) return [];
      const out = await powershell(
        `$ports = @(${wanted.join(",")}); $c = Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $ports -contains $_.LocalPort } | Sort-Object LocalPort -Unique; ` +
          `ConvertTo-Json -Compress -InputObject @(foreach ($x in $c) { $p = Get-CimInstance Win32_Process -Filter "ProcessId=$($x.OwningProcess)"; [pscustomobject]@{ port = [int]$x.LocalPort; pid = [int]$x.OwningProcess; name = $p.Name; path = $p.ExecutablePath; commandLine = $p.CommandLine } })`,
      ).catch(() => "[]");
      let json: unknown = [];
      try {
        json = JSON.parse(out || "[]");
      } catch {
        // a warning in the output: nothing found
      }
      const parsed = z.array(listenerSchema).safeParse(json);
      return parsed.success ? parsed.data.map((l) => ({ port: l.port, pid: l.pid, name: l.name ?? null, path: l.path ?? null, commandLine: l.commandLine ?? null })) : [];
    },
    // Only reached on Windows: elsewhere no listener is found, so nothing is ever taken over.
    killTree: async (pid) => {
      await run("taskkill", ["/PID", String(pid), "/T", "/F"], { windowsHide: true, timeout: 15_000 });
    },
    isRunning: async (target) => {
      if (target.port !== undefined) return (await knock(target.port, "127.0.0.1")) || (await knock(target.port, "::1"));
      if (!isWindows) return false;
      if (target.windowsService !== undefined && safeName(target.windowsService))
        return (await powershell(`(Get-Service -Name '${target.windowsService}' -ErrorAction SilentlyContinue).Status`).catch(() => "")) === "Running";
      if (target.processName !== undefined && safeName(target.processName))
        return (await powershell(`@(Get-Process -Name '${target.processName.replace(/\.exe$/i, "")}' -ErrorAction SilentlyContinue).Count`).catch(() => "0")) !== "0";
      return false;
    },
  };
}
