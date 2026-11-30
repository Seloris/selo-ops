import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Clock } from "../../shared/clock.js";
import { WAIT_SECONDS } from "./remote.schema.js";

// `session` BR-32: the phone mode as read; `at` when it was set, null while off.
export interface RemoteState {
  phone: boolean;
  at: string | null;
}

type RemoteFile = Record<string, unknown> | null;

// Absent, unreadable or phone not true: off.
function stateOf(data: RemoteFile): RemoteState {
  if (data?.phone !== true) return { phone: false, at: null };
  const at = typeof data.at === "string" && !Number.isNaN(Date.parse(data.at)) ? new Date(data.at).toISOString() : null;
  return { phone: true, at };
}

// `session` BR-32: `remote.json` in the export's folder, which the selo-feed hook reads (ops-export §9.1); only Selo Ops
// writes it, to `remote.json.{pid}.tmp` then renamed, as the export writes its own files.
export function createRemoteService({ opsDir, clock }: { opsDir: string; clock: Clock }) {
  const file = join(opsDir, "remote.json");
  const readFile = (): RemoteFile => {
    try {
      const data: unknown = JSON.parse(readFileSync(file, "utf8"));
      return typeof data === "object" && data !== null && !Array.isArray(data) ? (data as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  };

  return {
    read: (): RemoteState => stateOf(readFile()),

    // The phone mode given, else kept as read (an unreadable file reads as off); `at` moves with the phone mode only;
    // `settings` BR-06: the wait asked is always the hook's longest.
    save({ phone }: { phone?: boolean | undefined }): RemoteState {
      const data = readFile();
      const at = phone === undefined && typeof data?.at === "string" ? data.at : clock.now().toISOString();
      const next = { schemaVersion: 1, phone: phone ?? stateOf(data).phone, at, waitSeconds: WAIT_SECONDS };
      mkdirSync(opsDir, { recursive: true });
      const temp = `${file}.${process.pid}.tmp`;
      writeFileSync(temp, JSON.stringify(next));
      renameSync(temp, file);
      return stateOf(next);
    },

    // At start. `session` BR-32: on until the person turns it off; `settings` BR-06: a readable file asking another wait
    // (a delay saved before) is rewritten, its phone mode and `at` kept; an unreadable file is never touched here.
    prepare(): void {
      if (!existsSync(file)) {
        this.save({ phone: true });
        return;
      }
      const data = readFile();
      if (data !== null && data.waitSeconds !== WAIT_SECONDS) this.save({});
    },
  };
}

export type RemoteService = ReturnType<typeof createRemoteService>;
