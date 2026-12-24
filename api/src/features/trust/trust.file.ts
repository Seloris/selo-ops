import { lstatSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { ConflictError } from "../../shared/errors.js";

// `project` BR-65, BR-66: Claude Code's own configuration (`.claude.json`), where it keeps the folders it trusts: read
// before a launch, one mark of it written on the person's click alone.

export type JsonObject = Record<string, unknown>;
export const isObject = (v: unknown): v is JsonObject => typeof v === "object" && v !== null && !Array.isArray(v);

const MARK = "hasTrustDialogAccepted";

type Loaded = { state: "missing" } | { state: "unreadable" } | { state: "ok"; bytes: Buffer; root: JsonObject; projects: JsonObject };

export interface TrustFile {
  // Whether Claude Code trusts one of these folders, each spelt as the disk writes it; null when its configuration cannot say.
  isTrusted(folders: string[]): boolean | null;
  trust(folder: string): Promise<void>;
}

export interface LockWait {
  intervalMs: number;
  attempts: number;
}
// 5 s at most: Claude Code holds its lock for the time of one write.
const LOCK_WAIT: LockWait = { intervalMs: 50, attempts: 100 };
// A write of another program in between, or a file held open (Windows refuses the rename), starts the change again.
const WRITE_TRIES = 10;
const RETRY_MS = 20;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const codeOf = (error: unknown) => (error as NodeJS.ErrnoException).code;

const missing = () => new ConflictError("trust_config_missing", "Claude Code has no configuration file yet");
const unreadable = () => new ConflictError("trust_config_unreadable", "Claude Code's configuration cannot be read, or has a shape Selo Ops does not know: left as it is");

const entryOf = (projects: JsonObject, folder: string): unknown => (Object.hasOwn(projects, folder) ? projects[folder] : undefined);
const isMarked = (projects: JsonObject, folder: string) => {
  const entry = entryOf(projects, folder);
  return isObject(entry) && entry[MARK] === true;
};

export function createTrustFile(file: string, { lockWait = LOCK_WAIT, writeTemp = writeFileSync, removeLock = rmSync }: { lockWait?: LockWait; writeTemp?: typeof writeFileSync; removeLock?: typeof rmSync } = {}): TrustFile {
  const load = (): Loaded => {
    try {
      const bytes = readFileSync(file);
      // `fatal`: a byte that is no UTF-8 would be written back as another one.
      const root: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
      const projects = isObject(root) ? (root.projects ?? {}) : null;
      return isObject(root) && isObject(projects) ? { state: "ok", bytes, root, projects } : { state: "unreadable" };
    } catch (error) {
      return { state: codeOf(error) === "ENOENT" ? "missing" : "unreadable" };
    }
  };
  const loadToWrite = () => {
    const loaded = load();
    if (loaded.state === "missing") throw missing();
    // A link (a dotfiles manager): the rename would replace it, and Claude Code's lock may sit beside its target.
    if (loaded.state === "unreadable" || lstatSync(file).isSymbolicLink()) throw unreadable();
    return loaded;
  };

  // Claude Code's own lock folder, never broken: one left by a program that died is Claude Code's to take back.
  const locked = async (run: () => Promise<void>): Promise<void> => {
    const lock = `${file}.lock`;
    for (let attempt = 0; ; attempt += 1) {
      try {
        mkdirSync(lock);
        break;
      } catch {
        if (attempt >= lockWait.attempts) throw new ConflictError("trust_config_busy", "Another program holds Claude Code's configuration");
        await sleep(lockWait.intervalMs);
      }
    }
    try {
      await run();
    } finally {
      // The change is made whatever its removal does (Windows refuses it while an antivirus reads the folder): Claude Code
      // takes back a lock left there.
      try {
        removeLock(lock, { recursive: true, force: true });
      } catch (error) {
        console.warn("lock of Claude Code's configuration not removed:", error instanceof Error ? error.message : error);
      }
    }
  };

  // False when another program wrote the file since it was read: nothing written then.
  const replace = (before: Extract<Loaded, { state: "ok" }>, folder: string): boolean => {
    const entry = entryOf(before.projects, folder) ?? {};
    if (!isObject(entry)) throw unreadable();
    const next = { ...before.root, projects: { ...before.projects, [folder]: { ...entry, [MARK]: true } } };
    const temp = `${file}.${randomUUID()}.tmp`;
    try {
      writeTemp(temp, JSON.stringify(next, null, 2), { mode: statSync(file).mode, flush: true });
      if (!readFileSync(file).equals(before.bytes)) return false;
      renameSync(temp, file);
      return true;
    } finally {
      rmSync(temp, { force: true });
    }
  };

  return {
    isTrusted(folders) {
      const loaded = load();
      return loaded.state === "ok" ? folders.some((folder) => isMarked(loaded.projects, folder)) : null;
    },

    async trust(folder) {
      // Before the lock, so that nothing is written beside a file left as it is.
      if (isMarked(loadToWrite().projects, folder)) return;
      await locked(async () => {
        let failure: unknown = null;
        for (let attempt = 0; attempt < WRITE_TRIES; attempt += 1) {
          if (attempt > 0) await sleep(RETRY_MS);
          // Read back after each write: a program that ignores the lock may have written over it.
          const before = loadToWrite();
          if (isMarked(before.projects, folder)) return;
          try {
            replace(before, folder);
          } catch (error) {
            if (error instanceof ConflictError) throw error;
            failure = error;
          }
        }
        if (isMarked(loadToWrite().projects, folder)) return;
        throw new ConflictError("trust_not_recorded", failure instanceof Error ? failure.message : "Claude Code's configuration kept changing");
      });
    },
  };
}
