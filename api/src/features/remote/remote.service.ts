import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Clock } from "../../shared/clock.js";
import type { Remote } from "./remote.schema.js";

// `session` BR-32: `remote.json` in the export's folder, which the selo-feed hook reads (ops-export §9.1); only Selo Ops
// writes it, to `remote.json.{pid}.tmp` then renamed, as the export writes its own files.
export function createRemoteService({ opsDir, clock }: { opsDir: string; clock: Clock }) {
  const file = join(opsDir, "remote.json");
  return {
    read(): Remote {
      try {
        const data: unknown = JSON.parse(readFileSync(file, "utf8"));
        if (typeof data !== "object" || data === null || !("phone" in data) || data.phone !== true) return { phone: false, at: null };
        return { phone: true, at: "at" in data && typeof data.at === "string" && !Number.isNaN(Date.parse(data.at)) ? new Date(data.at).toISOString() : null };
      } catch {
        return { phone: false, at: null };
      }
    },

    save(phone: boolean): Remote {
      const at = clock.now().toISOString();
      mkdirSync(opsDir, { recursive: true });
      const temp = `${file}.${process.pid}.tmp`;
      writeFileSync(temp, JSON.stringify({ schemaVersion: 1, phone, at }));
      renameSync(temp, file);
      return { phone, at: phone ? at : null };
    },

    // `session` BR-32: on until the person turns it off; an existing file, even unreadable, is the person's and stays.
    turnOnWhenAbsent(): void {
      if (!existsSync(file)) this.save(true);
    },
  };
}

export type RemoteService = ReturnType<typeof createRemoteService>;
