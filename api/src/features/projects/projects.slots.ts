import { readdirSync, readFileSync } from "node:fs";
import { uptime } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { isPidAlive } from "../sessions/sessions.outside.js";

// The selo plugin's run records (its docs/runs.md): {git-common-dir}/selo/slots/{n}.json and selo/services/{name}.json.
// Any field may be absent (a record of before selo-flow 3.13.0, or an older entry); unknown fields are ignored.
const startedBySchema = z
  .object({ kind: z.string(), sessionId: z.string().nullish() })
  .nullish()
  .catch(null);
const entrySchema = z.object({
  name: z.string(),
  mode: z.string(),
  url: z.string(),
  pid: z.number().nullish(),
  supervisor: z.number().nullish(),
  startedAt: z.string().nullish(),
  readyAt: z.string().nullish(),
  startedBy: startedBySchema,
  log: z.string().nullish(),
  exitedAt: z.string().nullish(),
  exitCode: z.union([z.number(), z.string()]).nullish(),
  asked: z.boolean().nullish(),
  stoppedBy: startedBySchema,
});
const slotFileSchema = z.object({
  slot: z.number().int(),
  root: z.string(),
  pid: z.number().nullish(),
  boot: z.number().nullish(),
  startedAt: z.string().nullish(),
  stoppedAt: z.string().nullish(),
  components: z.array(entrySchema).nullish().catch(null),
  exited: z.array(entrySchema).nullish().catch(null),
});
const serviceFileSchema = z.object({
  name: z.string(),
  port: z.number().nullish(),
  pid: z.number().nullish(),
  boot: z.number().nullish(),
  startedAt: z.string().nullish(),
  readyAt: z.string().nullish(),
  startedBy: startedBySchema,
  log: z.string().nullish(),
  exitedAt: z.string().nullish(),
  exitCode: z.union([z.number(), z.string()]).nullish(),
  asked: z.boolean().nullish(),
  stoppedBy: startedBySchema,
});

export type RunEntry = z.infer<typeof entrySchema>;
export type RunRecord = z.infer<typeof slotFileSchema> & { components: RunEntry[]; exited: RunEntry[]; isLive: boolean };
export type ServiceRecord = z.infer<typeof serviceFileSchema> & { isLive: boolean };

export interface SlotRun {
  slot: number;
  root: string;
  startedAt: string | null;
  isRunning: boolean;
  components: { name: string; mode: string; url: string }[];
}

export interface SlotReader {
  // The slot files of a repository, from its git common dir; never written (`project` BR-05).
  read(gitDir: string): SlotRun[];
  // The same files whole (`server` BR-01).
  runs(gitDir: string): RunRecord[];
  // The repository's service records (`server` BR-01); never written.
  services(gitDir: string): ServiceRecord[];
}

const isSameBoot = (boot: number | null | undefined, bootTime: number) => boot != null && Math.abs(boot - bootTime) < 120_000;

// `project` BR-05, as the plugin's slots.mjs isLive: not stopped, recorded since this boot (Windows reuses pids fast),
// its supervisor or one of its components alive.
export const isLiveRun = (rec: z.infer<typeof slotFileSchema>, bootTime: number, alive: (pid: number) => boolean) =>
  rec.stoppedAt == null &&
  isSameBoot(rec.boot, bootTime) &&
  [rec.pid, ...(rec.components ?? []).map((c) => c.pid)].some((pid) => pid != null && alive(pid));

// A file that does not parse is being written: skipped until the next read.
function readJsonFiles<T>(dir: string, pattern: RegExp, schema: z.ZodType<T>): T[] {
  let files: string[];
  try {
    files = readdirSync(dir).filter((f) => pattern.test(f));
  } catch {
    return [];
  }
  // Read without the lock: a file caught mid-write is read once more before it is skipped (the plugin's docs/runs.md).
  const parse = (f: string) => schema.parse(JSON.parse(readFileSync(join(dir, f), "utf8")));
  return files.flatMap((f) => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        return [parse(f)];
      } catch {
        // read again, then skipped
      }
    }
    return [];
  });
}

export function createSlotReader({ alive = isPidAlive, bootTime = () => Date.now() - uptime() * 1000 } = {}): SlotReader {
  const runs = (gitDir: string): RunRecord[] => {
    const boot = bootTime();
    return readJsonFiles(join(gitDir, "selo", "slots"), /^\d+\.json$/, slotFileSchema).map((rec) => ({
      ...rec,
      components: rec.components ?? [],
      exited: rec.exited ?? [],
      isLive: isLiveRun(rec, boot, alive),
    }));
  };
  return {
    read: (gitDir) =>
      runs(gitDir).map((rec) => ({
        slot: rec.slot,
        root: rec.root,
        startedAt: rec.startedAt ?? null,
        isRunning: rec.isLive,
        components: rec.components.map(({ name, mode, url }) => ({ name, mode, url })),
      })),
    runs,
    services: (gitDir) => {
      const boot = bootTime();
      return readJsonFiles(join(gitDir, "selo", "services"), /\.json$/, serviceFileSchema).map((rec) => ({
        ...rec,
        isLive: rec.exitedAt == null && isSameBoot(rec.boot, boot) && rec.pid != null && alive(rec.pid),
      }));
    },
  };
}
