import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Clock } from "../../shared/clock.js";
import { WAIT_SECONDS_DEFAULT, WAIT_SECONDS_MAX, WAIT_SECONDS_MIN } from "./remote.schema.js";

// `session` BR-32: the phone mode as read, with its delay (`settings` BR-06); `at` when it was set, null while off.
export interface RemoteState {
  phone: boolean;
  at: string | null;
  waitSeconds: number;
}

type RemoteFile = Record<string, unknown> | null;

const isWait = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= WAIT_SECONDS_MIN && (v as number) <= WAIT_SECONDS_MAX;

// Absent, unreadable or phone not true: off; `settings` BR-06: a delay absent or invalid reads as the default.
function stateOf(data: RemoteFile): RemoteState {
  const waitSeconds = isWait(data?.waitSeconds) ? data.waitSeconds : WAIT_SECONDS_DEFAULT;
  if (data?.phone !== true) return { phone: false, at: null, waitSeconds };
  const at = typeof data.at === "string" && !Number.isNaN(Date.parse(data.at)) ? new Date(data.at).toISOString() : null;
  return { phone: true, at, waitSeconds };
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

    // Only what is given changes, the other kept as read (an unreadable file reads as off); `at` moves with the phone mode only.
    save({ phone, waitSeconds }: { phone?: boolean | undefined; waitSeconds?: number | undefined }): RemoteState {
      const data = readFile();
      const current = stateOf(data);
      const at = phone === undefined && typeof data?.at === "string" ? data.at : clock.now().toISOString();
      const next = { schemaVersion: 1, phone: phone ?? current.phone, at, waitSeconds: waitSeconds ?? current.waitSeconds };
      mkdirSync(opsDir, { recursive: true });
      const temp = `${file}.${process.pid}.tmp`;
      writeFileSync(temp, JSON.stringify(next));
      renameSync(temp, file);
      return stateOf(next);
    },

    // `session` BR-32: on until the person turns it off; an existing file, even unreadable, is the person's and stays.
    turnOnWhenAbsent(): void {
      if (!existsSync(file)) this.save({ phone: true });
    },
  };
}

export type RemoteService = ReturnType<typeof createRemoteService>;
