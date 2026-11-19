import type { BlameLine, GitDiffReader } from "../sessions/sessions.git.js";
import type { OpsExportReader, SessionFile } from "../sessions/sessions.export.js";
import type { SessionLandingRepository } from "../sessions/sessions.repository.js";
import type { SessionLanding } from "../sessions/sessions.table.js";
import { committingSessionOf, developingSessionOf, pathKey } from "./projects.landings.js";
import type { ChangelogLink } from "./projects.schema.js";
import { CHANGELOG_FILE, type ProjectService } from "./projects.service.js";

const BULLET = /^[-*+]\s+/;
// An entry as the Journal and landing.mjs both write it: its bullet line, without the bullet, trimmed.
export const entryKeyOf = (line: string) => line.trim().replace(BULLET, "").trim();

// `projects` FR-18: each entry's landing commit, the one that wrote its line, and the session that developed its work:
// the one the landing Selo Ops launched for that entry recorded (`session` BR-47), else the session whose commits hold
// the landing commit, or, when that one is a recorded landing, the developer it recorded.
// shortcut: a landing the person ran by hand in their own session, never recorded, shows that session as the developer;
// upgrade if the export ever flags landing sessions.
export function changelogLinksOf(lines: BlameLine[], rows: SessionLanding[], files: SessionFile[]): ChangelogLink[] {
  const byEntry = new Map<string, SessionLanding>();
  for (const r of [...rows].sort((a, b) => a.linkedAt.getTime() - b.linkedAt.getTime())) if (r.changelog) byEntry.set(entryKeyOf(r.changelog), r);
  const byLanding = new Map(rows.map((r) => [r.sessionId, r]));
  const links: ChangelogLink[] = [];
  const seen = new Set<string>();
  for (const line of lines) {
    if (!BULLET.test(line.text)) continue;
    const entry = entryKeyOf(line.text);
    if (entry === "" || seen.has(entry)) continue;
    seen.add(entry);
    const row = byEntry.get(entry);
    let sessionId: string | null = null;
    if (row !== undefined) sessionId = row.developingSessionId ?? developingSessionOf(files, row.worktreePath, row.sha);
    else if (line.sha !== null) {
      const committing = committingSessionOf(files, line.sha);
      sessionId = committing === null ? null : byLanding.has(committing) ? (byLanding.get(committing)?.developingSessionId ?? null) : committing;
    }
    if (line.sha === null && sessionId === null) continue;
    links.push({ entry, sha: line.sha, subject: line.subject, sessionId });
  }
  return links;
}

export function createJournalService({
  projects,
  opsExport,
  git,
  landings,
}: {
  projects: Pick<ProjectService, "rootOf">;
  opsExport: OpsExportReader;
  git: Pick<GitDiffReader, "blame">;
  landings: Pick<SessionLandingRepository, "list">;
}) {
  return {
    // Only the project's base checkout and its changelog reach git; git failing (no repository, a timeout) gives no link.
    async changelogLinks(id: string): Promise<ChangelogLink[]> {
      const root = projects.rootOf(id);
      let lines: BlameLine[];
      try {
        lines = await git.blame(root, CHANGELOG_FILE);
      } catch {
        return [];
      }
      // Only this project's landings: another project's entry may read the same.
      const inProject = (await landings.list()).filter((r) => pathKey(r.worktreePath).startsWith(`${pathKey(root)}/`));
      return changelogLinksOf(lines, inProject, opsExport.read().sessions);
    },
  };
}

export type JournalService = ReturnType<typeof createJournalService>;
