import { execFile } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { pluginOf, runEnv } from "../servers/servers.runner.js";
import { headBranch } from "./projects.home.js";
import { pathKey, type LandingReader } from "./projects.landings.js";
import { mainRootOf } from "./projects.service.js";
import type { SlotReader } from "./projects.slots.js";

// `server` BR-12 to BR-16: the one instance of the app of a project with `fixed_ports: true`, as the selo plugin records it
// ({git-common-dir}/selo/instance.json, its docs/runs.md): read here, written by the plugin's `instance.mjs` alone.
const turnSchema = z.object({ sessionId: z.string(), root: z.string(), since: z.string(), given: z.string().nullish() });
const placeSchema = z.object({ kind: z.enum(["session", "branch"]), sessionId: z.string().nullish(), branch: z.string().nullish(), root: z.string(), since: z.string() });
const holderFields = { sessionId: z.string().nullish(), branch: z.string().nullish(), root: z.string().nullish(), since: z.string().nullish() };
const recordSchema = z.object({
  turn: turnSchema.nullish().catch(null),
  tested: z.object({ branch: z.string(), since: z.string().nullish() }).nullish().catch(null),
  loan: z
    .object({
      from: z.object({ kind: z.string(), ...holderFields }),
      to: z.string().nullish(),
      by: z.string().nullish(),
      returningSince: z.string().nullish(),
      servers: z.array(z.object({ name: z.string(), mode: z.string() })).nullish(),
    })
    .nullish()
    .catch(null),
  places: z.array(placeSchema).nullish().catch(null),
});
const answerSchema = z.object({ action: z.string(), reason: z.string().nullish(), ports: z.array(z.number()).nullish().catch(null), holder: z.object({ kind: z.string() }).nullish().catch(null) });

export type InstanceTurn = z.infer<typeof turnSchema>;
export type InstancePlace = z.infer<typeof placeSchema>;
export type InstanceLoan = NonNullable<z.infer<typeof recordSchema>["loan"]>;
export interface InstanceRecord {
  turn: InstanceTurn | null;
  // Its servers stopped for a turn, or not started again yet.
  loan: InstanceLoan | null;
  places: InstancePlace[];
  holder: InstanceHolder | null;
}
export interface InstanceHolder {
  kind: "session" | "branch" | "app" | "foreign";
  sessionId: string | null;
  branch: string | null;
  root: string | null;
  since: string | null;
  // A loan over, whose servers start again.
  isReturning: boolean;
}

export interface InstanceReader {
  // From a repository's git common dir; null with no record. The holder as the plugin says it, but for a program outside
  // selo, which only its ports tell.
  read(gitDir: string): InstanceRecord | null;
}

const KINDS: ReadonlySet<string> = new Set(["session", "branch", "app", "foreign"]);

export function createInstanceReader({ slots, landings }: { slots: Pick<SlotReader, "runs">; landings: Pick<LandingReader, "read"> }): InstanceReader {
  const recordOf = (gitDir: string) => {
    // Read without the plugin's lock: a file caught mid-write is read once more.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        return recordSchema.parse(JSON.parse(readFileSync(join(gitDir, "selo", "instance.json"), "utf8")));
      } catch {
        // read again, then none
      }
    }
    return null;
  };
  const holderOf = (gitDir: string, { turn, tested, loan, places }: z.infer<typeof recordSchema>): InstanceHolder | null => {
    const none = { sessionId: null, branch: null, root: null, since: null, isReturning: false };
    if (turn != null) return { ...none, kind: "session", sessionId: turn.sessionId, root: turn.root, since: turn.since };
    if (loan != null) {
      const { kind, sessionId = null, branch = null, root = null, since = null } = loan.from;
      return { kind: KINDS.has(kind) ? (kind as InstanceHolder["kind"]) : "app", sessionId, branch, root, since, isReturning: true };
    }
    const root = mainRootOf(gitDir);
    const head = headBranch(root);
    const run = slots.runs(gitDir).find((r) => r.slot === 0 && r.isLive);
    const isElsewhere = run !== undefined && !isSamePlace(run.root, root);
    const isTested = !isElsewhere && head !== null && landings.read(gitDir).entries.some((e) => e.branch === head && e.baseBranch !== head);
    if (isTested && places?.some((p) => p.kind === "branch" && p.branch === head) !== true) return { ...none, kind: "branch", branch: head, root, since: tested?.branch === head ? (tested.since ?? null) : null };
    return run === undefined ? null : { ...none, kind: "app", branch: headBranch(run.root), root: run.root, since: run.startedAt ?? null };
  };
  return {
    read: (gitDir) => {
      const rec = recordOf(gitDir);
      return rec === null ? null : { turn: rec.turn ?? null, loan: rec.loan ?? null, places: rec.places ?? [], holder: holderOf(gitDir, rec) };
    },
  };
}

export const gitDirOf = (root: string) => `${root.replace(/\\/g, "/").replace(/\/+$/, "")}/.git`;

// `project` BR-78: why the branch under test has not the instance: it waits for it, or lent it to a session's test.
export type BranchInstance = { state: "waiting"; rank: number; sessionId: null } | { state: "lent"; rank: null; sessionId: string | null };
export const branchInstanceOf = (rec: InstanceRecord | null, branch: string): BranchInstance | null => {
  const at = rec?.places.findIndex((p) => p.kind === "branch" && p.branch === branch) ?? -1;
  if (at >= 0) return { state: "waiting", rank: at + 1, sessionId: null };
  return rec?.loan?.from.kind === "branch" && rec.loan.from.branch === branch ? { state: "lent", rank: null, sessionId: rec.loan.to ?? null } : null;
};

export type InstanceAnswer = z.infer<typeof answerSchema>;
export interface InstanceTool {
  // The installed plugin's `instance.mjs {args}` on the repository's main checkout: its answer, a refusal's included.
  run(gitDir: string, ...args: string[]): Promise<InstanceAnswer>;
}

// Its lock waits 15 s; a turn that ends stops its servers.
const TIMEOUT_MS = 60_000;

export function createInstanceTool({ pluginsFile, apiUrl }: { pluginsFile: string; apiUrl: string }): InstanceTool {
  return {
    run: async (gitDir, ...args) => {
      const root = mainRootOf(gitDir);
      const plugin = pluginOf(pluginsFile, root);
      if (plugin === null) throw new Error(`selo-flow is not installed for ${root}`);
      return new Promise((resolve, reject) => {
        execFile(process.execPath, [join(plugin.path, "scripts", "instance.mjs"), ...args], { cwd: root, env: runEnv(process.env, apiUrl), windowsHide: true, timeout: TIMEOUT_MS, encoding: "utf8" }, (error, stdout, stderr) => {
          try {
            resolve(answerSchema.parse(JSON.parse(stdout)));
          } catch {
            reject(new Error(`instance.mjs ${args.join(" ")}: ${stderr.trim() || (error?.message ?? "no answer")}`));
          }
        });
      });
    },
  };
}

// The API of Selo Ops' base checkout (`.git` a folder): it alone lands, frees worktrees and gives the turns, a worktree's
// API having its own data.
export const isBaseCheckout = (root: string): boolean => statSync(join(root, ".git"), { throwIfNoEntry: false })?.isDirectory() === true;

export const isSamePlace = (a: string | null, b: string) => a !== null && pathKey(a) === pathKey(b);
