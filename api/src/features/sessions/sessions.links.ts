import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { SessionLink } from "./sessions.table.js";

// Claude Code writes one status file per running process in `{config dir}/sessions/{pid}.json`. It names what no
// session log nor the ops export holds: the desktop app's own session (`hostSessionId`, `session` BR-11) and, for a
// background session, its job id and its Remote Control session (`session` BR-25). The file goes when the process ends:
// what it gave is kept in the database from the first read.

export const DESKTOP_ENTRYPOINT = "claude-desktop";
export const BACKGROUND_KIND = "bg";

const DESKTOP_SESSION_ID = /^local_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// A job id is an argument of `claude stop` and a Remote Control id opens a link: only a plain token of each is kept.
const JOB_ID = /^[A-Za-z0-9_-]{1,64}$/;
const BRIDGE_SESSION_ID = /^session_[A-Za-z0-9]{1,64}$/;

const statusFileSchema = z.object({
  sessionId: z.string(),
  kind: z.string().nullish(),
  entrypoint: z.string().nullish(),
  hostSessionId: z.string().nullish(),
  jobId: z.string().nullish(),
  bridgeSessionId: z.string().nullish(),
});

export type ClaudeStatusFile = z.infer<typeof statusFileSchema>;

export type SeenLink = Omit<SessionLink, "sessionId">;

export interface SessionLinkReader {
  // What each running process's status file gives its session, by Claude Code session id; a file giving nothing is left out.
  read(): Map<string, SeenLink>;
}

const tokenOf = (value: string | null | undefined, pattern: RegExp) => (value != null && pattern.test(value) ? value : null);

export const jobIdOf = (value: string | null | undefined) => tokenOf(value, JOB_ID);

// `session` BR-25: a background session whoever started it, else one the desktop app started, else none (a terminal session).
export function originOf(status: Pick<ClaudeStatusFile, "kind" | "entrypoint">): SessionLink["origin"] {
  if (status.kind === BACKGROUND_KIND) return "cli";
  return status.entrypoint === DESKTOP_ENTRYPOINT ? "app" : null;
}

export function linkOf(status: ClaudeStatusFile): SeenLink {
  return {
    origin: originOf(status),
    jobId: jobIdOf(status.jobId),
    bridgeSessionId: tokenOf(status.bridgeSessionId, BRIDGE_SESSION_ID),
    desktopSessionId: status.entrypoint === DESKTOP_ENTRYPOINT ? tokenOf(status.hostSessionId, DESKTOP_SESSION_ID) : null,
  };
}

const isEmpty = (link: SeenLink) => Object.values(link).every((value) => value === null);

// Built only from a checked id: the page opens these strings as links.
export function toDesktopLink(desktopSessionId: string | null | undefined): string | null {
  return desktopSessionId != null && DESKTOP_SESSION_ID.test(desktopSessionId) ? `claude://claude.ai/epitaxy/${desktopSessionId}` : null;
}

export function toRemoteControlLink(bridgeSessionId: string | null | undefined): string | null {
  return bridgeSessionId != null && BRIDGE_SESSION_ID.test(bridgeSessionId) ? `claude://claude.ai/code/${bridgeSessionId}` : null;
}

export function createSessionLinkReader(statusDir: string): SessionLinkReader {
  return {
    read: () => {
      const links = new Map<string, SeenLink>();
      let names: string[];
      try {
        // `*.json` only: the folder also holds `{pid}.{hash}.key` files.
        names = readdirSync(statusDir).filter((name) => name.endsWith(".json"));
      } catch {
        return links;
      }
      for (const name of names) {
        try {
          const parsed = statusFileSchema.safeParse(JSON.parse(readFileSync(join(statusDir, name), "utf8")));
          if (!parsed.success) continue;
          const link = linkOf(parsed.data);
          if (!isEmpty(link)) links.set(parsed.data.sessionId, link);
        } catch {
          // unreadable or half-written: skipped until the next read
        }
      }
      return links;
    },
  };
}
