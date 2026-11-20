import type { BlameLine, FileCommit, GitDiffReader } from "../sessions/sessions.git.js";
import type { OpsExportReader, SessionFile } from "../sessions/sessions.export.js";
import type { SessionLandingRepository } from "../sessions/sessions.repository.js";
import type { SessionLanding } from "../sessions/sessions.table.js";
import { committingSessionOf, developingSessionOf, pathKey } from "./projects.landings.js";
import type { ChangelogLink, LandedPrDetail, LandedPrsResponse, PrFilesResponse } from "./projects.schema.js";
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

// `workbench` FR-26: 30 PRs per page.
export const LANDED_PAGE = 30;
// A branch name as a file spells it; anything else never reaches git, and `refs/heads/` keeps it from reading as an option.
const BRANCH = /^(?!-)(?!.*\.\.)[A-Za-z0-9._/-]+$/;
const VERSION_LINE = /^Version:\s*(\d+\.\d+)\s*$/m;
const VERSION_HEADING = /^## (\d+\.\d+) — /;

// The entries a commit adds: its top-level bullet lines, without the bullet.
const entriesOf = (c: FileCommit) => c.added.filter((a) => BULLET.test(a.text)).map((a) => entryKeyOf(a.text)).filter((e) => e !== "");

export function createJournalService({
  projects,
  opsExport,
  git,
  landings,
}: {
  projects: Pick<ProjectService, "rootOf" | "baseOf" | "landingEntry">;
  opsExport: OpsExportReader;
  git: Pick<GitDiffReader, "blame" | "fileLog" | "fileCommit" | "fileAt" | "commitFiles" | "branchFiles">;
  landings: Pick<SessionLandingRepository, "list">;
}) {
  // Only this project's landings: another project's entry may read the same.
  const landingsIn = async (root: string) => (await landings.list()).filter((r) => pathKey(r.worktreePath).startsWith(`${pathKey(root)}/`));

  // The commit's `Version:` line (a landing's), else the `## {version} — ` heading its first entry sits under: one the
  // commit added right above it (a version bump), else the one of the file as the commit left it.
  const versionOf = async (root: string, c: FileCommit): Promise<string | null> => {
    const line = VERSION_LINE.exec(c.body)?.[1];
    if (line !== undefined) return line;
    const first = c.added.find((a) => BULLET.test(a.text));
    if (first === undefined) return null;
    const added = new Map(c.added.map((a) => [a.line, a.text]));
    for (let n = first.line - 1; added.has(n); n--) {
      const text = added.get(n) ?? "";
      if (text.startsWith("## ")) return VERSION_HEADING.exec(text)?.[1] ?? null;
    }
    let file: string | null;
    try {
      file = await git.fileAt(root, c.sha, CHANGELOG_FILE);
    } catch {
      // A changelog git cannot show (too long, a timeout) costs this PR its version, never the list.
      return null;
    }
    const heading = (file ?? "").split(/\r?\n/).slice(0, first.line - 1).reverse().find((l) => l.startsWith("## "));
    return VERSION_HEADING.exec(heading ?? "")?.[1] ?? null;
  };

  return {
    // `workbench` FR-26: git failing (no repository, no base branch, a timeout) is a 502, the page then saying so.
    async landedPrs(id: string, skip: number): Promise<LandedPrsResponse> {
      const { root, baseBranch } = projects.baseOf(id);
      const ref = baseBranch !== null && BRANCH.test(baseBranch) ? `refs/heads/${baseBranch}` : "HEAD";
      const prs: LandedPrsResponse["prs"] = [];
      // `nextSkip` counts the git commits read before the 31st PR, so that a changelog commit adding no entry never shortens a page.
      let read = skip;
      for (;;) {
        const commits = await git.fileLog(root, ref, CHANGELOG_FILE, read, LANDED_PAGE + 1);
        // Empty rather than short: a cut log returns fewer commits than asked while older ones remain.
        if (commits.length === 0) return { prs, nextSkip: null };
        for (const c of commits) {
          const isPr = entriesOf(c).length > 0;
          // A 31st PR: the next page starts on it; « Voir plus » shows only while one remains.
          if (isPr && prs.length === LANDED_PAGE) return { prs, nextSkip: read };
          read++;
          if (isPr) prs.push({ sha: c.sha, subject: c.subject, version: await versionOf(root, c), date: c.date });
        }
      }
    },

    // `workbench` FR-27: the session found as the Journal finds each entry's (`changelogLinksOf`), on this one commit.
    async landedPr(id: string, sha: string): Promise<LandedPrDetail> {
      const { root } = projects.baseOf(id);
      const c = await git.fileCommit(root, sha, CHANGELOG_FILE);
      if (c === null) return { pr: null, files: null };
      const entries = entriesOf(c);
      const lines = entries.map((e) => ({ text: `- ${e}`, sha: c.sha, subject: c.subject }));
      const links = changelogLinksOf(lines, await landingsIn(root), opsExport.read().sessions);
      const files = await git.commitFiles(root, c.sha);
      return {
        pr: { sha: c.sha, subject: c.subject, version: await versionOf(root, c), date: c.date, body: c.body, entries, sessionId: links.find((l) => l.sessionId !== null)?.sessionId ?? null },
        files,
      };
    },

    // `workbench` FR-03: the entry's branch against its merge base with the entry's base branch, in the base checkout.
    async entryFiles(id: string, worktree: string): Promise<PrFilesResponse> {
      const entry = projects.landingEntry(id, worktree);
      const { root } = projects.baseOf(id);
      if (!BRANCH.test(entry.branch) || !BRANCH.test(entry.baseBranch)) return { files: null };
      return { files: await git.branchFiles(root, `refs/heads/${entry.baseBranch}`, `refs/heads/${entry.branch}`) };
    },

    // Only the project's base checkout and its changelog reach git; git failing (no repository, a timeout) gives no link.
    async changelogLinks(id: string): Promise<ChangelogLink[]> {
      const root = projects.rootOf(id);
      let lines: BlameLine[];
      try {
        lines = await git.blame(root, CHANGELOG_FILE);
      } catch {
        return [];
      }
      return changelogLinksOf(lines, await landingsIn(root), opsExport.read().sessions);
    },
  };
}

export type JournalService = ReturnType<typeof createJournalService>;
