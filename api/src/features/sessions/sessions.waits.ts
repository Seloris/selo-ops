import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pendingFileSchema, type PendingFile } from "./sessions.export.js";

// The answer to a wait, as the selo-feed hook reads it (ops-export §9.3). A release holds neither `answers` nor `behavior`:
// selo-feed 3.1.0's hook then prints nothing and Claude Code shows its own dialog (`session` BR-33).
export type WaitAnswer =
  | { stamp: string; answers: Record<string, string | string[]> }
  | { stamp: string; behavior: "allow" | "deny"; message?: string }
  | { stamp: string; release: true };

// `session` BR-33: the one place Selo Ops writes into the export's folder for a wait. The stamp is a UUID (checked by the
// route) before it names a file.
export interface WaitFiles {
  // The wait's pending file read now, null when absent, unreadable or of another schema version.
  pending(stamp: string): PendingFile | null;
  hasAnswer(stamp: string): boolean;
  // Written to `{stamp}.json.tmp`, then renamed: the hook's sweep removes any `answers/*.json` with no pending file.
  write(answer: WaitAnswer): void;
}

export function createWaitFiles(opsDir: string): WaitFiles {
  const answersDir = join(opsDir, "answers");
  return {
    pending: (stamp) => {
      try {
        const parsed = pendingFileSchema.safeParse(JSON.parse(readFileSync(join(opsDir, "pending", `${stamp}.json`), "utf8")));
        return parsed.success ? parsed.data : null;
      } catch {
        return null;
      }
    },
    hasAnswer: (stamp) => existsSync(join(answersDir, `${stamp}.json`)),
    write: (answer) => {
      mkdirSync(answersDir, { recursive: true });
      const target = join(answersDir, `${answer.stamp}.json`);
      writeFileSync(`${target}.tmp`, JSON.stringify(answer));
      renameSync(`${target}.tmp`, target);
    },
  };
}
