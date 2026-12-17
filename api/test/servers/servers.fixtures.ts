import { mkdirSync, writeFileSync } from "node:fs";
import { uptime } from "node:os";
import { join } from "node:path";
import type { RunManifest } from "../../src/features/servers/servers.runner.js";
import { buildProjectFile, rootKeyOf } from "../factories.js";
import type { createTestContext } from "../setup.js";

export type Ctx = Awaited<ReturnType<typeof createTestContext>>;

export const fwd = (path: string) => path.replace(/\\/g, "/");
export const BOOT = () => Date.now() - uptime() * 1000;
export const MANIFEST: RunManifest = {
  fixedPorts: false,
  services: [{ name: "mailpit", port: 8025, start: "mailpit" }],
  components: [
    { name: "api", path: "api", port: 3000, serve: "npm start", reloads: false, services: ["mailpit"], kind: "api", needs: [] },
    { name: "web", path: "web", port: 5173, serve: "npx vite", reloads: false, services: [], kind: "front", needs: ["api"] },
    { name: "lib", path: "lib", port: null, serve: null, reloads: false, services: [], kind: null, needs: [] },
  ],
};

// A project of the export with a selo.yaml in its base checkout, its worktrees beside it, each read with `manifest`.
export function seedProject(ctx: Ctx, name: string, { worktrees = [] as string[], manifest = MANIFEST, folder = name } = {}) {
  const root = fwd(ctx.code.repo(folder));
  ctx.seed.project(buildProjectFile({ root, manifest: { name } }));
  writeFileSync(join(root, "selo.yaml"), `name: ${name}\n`);
  ctx.servers.manifest(root, manifest);
  const worktreeRoots = worktrees.map((w) => {
    const wt = fwd(join(root, ".claude", "worktrees", w));
    mkdirSync(wt, { recursive: true });
    writeFileSync(join(wt, ".git"), `gitdir: ${root}/.git/worktrees/${w}\n`);
    ctx.seed.project(buildProjectFile({ root: wt, repo: `${root}/.git`, branch: `claude/${w}`, manifest: { name } }));
    ctx.servers.manifest(wt, manifest);
    return wt;
  });
  return { id: rootKeyOf(root), root, worktrees: worktreeRoots };
}

export function writeRecord(root: string, sub: "slots" | "services", name: string, rec: object) {
  const dir = join(root, ".git", "selo", sub);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${name}.json`), JSON.stringify({ v: 2, ...rec }));
}

export function writeLog(root: string, file: string, lines: string[]) {
  const path = fwd(join(root, ".git", "selo", "logs", file));
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, lines.map((l) => `${l}\n`).join(""));
  return path;
}

// A run that holds a live slot: this test process's pid, recorded since this boot.
export const liveSlot = (root: string, slot: number, components: object[], exited: object[] = []) => ({ slot, root, pid: process.pid, boot: BOOT(), startedAt: "2026-01-01T09:00:00.000Z", stoppedAt: null, components, exited });
export const entry = (name: string, port: number, extra: object = {}) => ({ name, mode: "dev", url: `http://localhost:${String(port)}`, pid: process.pid, supervisor: process.pid, startedAt: "2026-01-01T09:00:01.000Z", readyAt: "2026-01-01T09:00:03.000Z", startedBy: { kind: "selo-ops" }, ...extra });

