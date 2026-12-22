import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { BlameLine, CommitHead, FileCommit, GitDiffReader } from "../sessions/sessions.git.js";
import type { OpsExportReader, SessionFile } from "../sessions/sessions.export.js";
import type { SessionLandingRepository } from "../sessions/sessions.repository.js";
import type { SessionLanding } from "../sessions/sessions.table.js";
import { codeOf, companionOf, planningHome, seloPath } from "./projects.home.js";
import { BRANCH, type LandedReader } from "./projects.landed.js";
import { committingSessionOf, developingSessionOf, pathKey, sameCommit } from "./projects.landings.js";
import type { ChangelogLink, DeliveriesResponse, LandedPrDetail, LandedPrsResponse, PrFilesResponse } from "./projects.schema.js";
import { CHANGELOG_FILE, type ProjectService } from "./projects.service.js";

const BULLET = /^[-*+]\s+/;
// A changelog line with the commit that wrote it, and, for one a rewrite rewrote (`project` BR-13), the text it replaced.
type JournalLine = BlameLine & { was?: string };
// An entry as the Journal and landing.mjs both write it: its bullet line, without the bullet, trimmed.
export const entryKeyOf = (line: string) => line.trim().replace(BULLET, "").trim();

// `projects` FR-18: each entry's landing commit, the one that wrote its line, and the session that developed its work:
// the one the landing Selo Ops launched for that entry recorded (`session` BR-47), else the session whose commits hold
// the landing commit, or, when that one is a recorded landing, the developer it recorded.
// shortcut: a landing the person ran by hand in their own session, never recorded, shows that session as the developer;
// upgrade if the export ever flags landing sessions.
export function changelogLinksOf(lines: JournalLine[], rows: SessionLanding[], files: SessionFile[]): ChangelogLink[] {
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
    const row = byEntry.get(line.was === undefined ? entry : entryKeyOf(line.was));
    let sessionId: string | null = null;
    if (row !== undefined) sessionId = row.developingSessionId ?? developingSessionOf(files, row.worktreePath, row.sha);
    else if (line.sha !== null) {
      const committing = committingSessionOf(files, line.sha);
      sessionId = committing === null ? null : byLanding.has(committing) ? (byLanding.get(committing)?.developingSessionId ?? null) : committing;
    }
    if (line.sha === null && sessionId === null) continue;
    links.push({ entry, sha: line.sha, subject: line.subject, sessionId, at: line.at });
  }
  return links;
}

// `deliveries` FR-03: each entry's version, the `## {version} — ` heading it sits under (null under another heading), the
// first line of an entry written twice winning, as in changelogLinksOf.
export function versionsOf(lines: { text: string }[]): Map<string, string | null> {
  const versions = new Map<string, string | null>();
  let version: string | null = null;
  for (const { text } of lines) {
    if (text.startsWith("## ")) version = VERSION_HEADING.exec(text)?.[1] ?? null;
    else if (BULLET.test(text) && entryKeyOf(text) !== "" && !versions.has(entryKeyOf(text))) versions.set(entryKeyOf(text), version);
  }
  return versions;
}

// `workbench` FR-26: 30 PRs per page.
export const LANDED_PAGE = 30;
const VERSION_LINE = /^Version:\s*(\d+\.\d+)\s*$/m;
const VERSION_HEADING = /^## (\d+\.\d+) — /;

// `project` BR-13: a commit removing entry lines rewrites the changelog (a translation; selo rewrites none otherwise).
const isRewrite = (c: FileCommit) => c.removed.some((r) => BULLET.test(r));

// The entry lines a commit adds as its own: all of them, but a rewrite's: those under a version heading it adds too, walking
// up its contiguous added lines (a landing's new version).
function ownEntryLines(c: FileCommit): FileCommit["added"] {
  const bullets = c.added.filter((a) => BULLET.test(a.text));
  if (!isRewrite(c)) return bullets;
  const added = new Map(c.added.map((a) => [a.line, a.text]));
  return bullets.filter((b) => {
    for (let n = b.line - 1; added.has(n); n--) if ((added.get(n) ?? "").startsWith("## ")) return true;
    return false;
  });
}

// The entries a commit adds: its own top-level bullet lines, without the bullet.
const entriesOf = (c: FileCommit) => ownEntryLines(c).map((a) => entryKeyOf(a.text)).filter((e) => e !== "");

// Each entry line's place in a changelog, its version heading (with its occurrence, so that two equal headings never
// collide) and its rank under it, to its line index.
function placesOf(texts: string[]): Map<string, number> {
  const places = new Map<string, number>();
  const seen = new Map<string, number>();
  let heading = "";
  let rank = 0;
  texts.forEach((text, i) => {
    if (text.startsWith("## ")) {
      const name = VERSION_HEADING.exec(text)?.[1] ?? text.trim();
      const n = (seen.get(name) ?? 0) + 1;
      seen.set(name, n);
      heading = `${name}#${n}`;
      rank = 0;
    } else if (BULLET.test(text)) places.set(`${heading}\n${rank++}`, i);
  });
  return places;
}

// shortcut: the rewrites are looked for among the newest 1000 first-parent commits of the changelog, fewer when their -U0
// log passes git()'s 1 MB output cap (MAX_BUFFER, sessions.git.ts: the log is cut, older rewrites then unseen); upgrade
// past that history.
const REWRITE_SCAN = 1000;

// `project` BR-14: a worktree's changelog fragments, which a release train's landings add and its release commit folds.
const FRAGMENTS = ".planning/changelog.d";

// `project` BR-14: each release commit (one removing fragment entry lines), the entries it folded to the commit that added
// each one's fragment, and each such commit to its release; `log` newest first, as fileLog gives it.
export function releasesOf(log: FileCommit[]): { folded: Map<string, Map<string, FileCommit>>; releaseOf: Map<string, string> } {
  const folded = new Map<string, Map<string, FileCommit>>();
  const releaseOf = new Map<string, string>();
  const adders = new Map<string, FileCommit>();
  for (const c of [...log].reverse()) {
    const removed = c.removed.filter((r) => BULLET.test(r)).map(entryKeyOf).filter((e) => e !== "");
    if (removed.length > 0) {
      const byEntry = new Map<string, FileCommit>();
      for (const entry of removed) {
        const adder = adders.get(entry);
        if (adder === undefined) continue;
        byEntry.set(entry, adder);
        releaseOf.set(adder.sha, c.sha);
      }
      if (byEntry.size > 0) folded.set(c.sha, byEntry);
    }
    for (const a of c.added) if (BULLET.test(a.text) && entryKeyOf(a.text) !== "") adders.set(entryKeyOf(a.text), c);
  }
  return { folded, releaseOf };
}

export function createJournalService({
  projects,
  opsExport,
  git: gitReader,
  landings,
  landedRefOf,
}: {
  projects: Pick<ProjectService, "list" | "rootOf" | "baseOf" | "landingEntry">;
  opsExport: OpsExportReader;
  git: Pick<GitDiffReader, "blame" | "fileLog" | "fileCommit" | "fileAt" | "commitFiles" | "branchFiles" | "commitsOf">;
  landings: Pick<SessionLandingRepository, "list">;
  // `project` BR-64.
  landedRefOf: LandedReader["refOf"];
}) {
  // What git says of HEAD, or of the base branch during a test, kept while neither that branch nor the changelog moves: the
  // tickets ask for the links every 5 s.
  // The branch's own reflog, which tells a move made from another worktree too, and its ref, which git moves just after. A
  // failure is never kept, nor anything in a repository with no reflog.
  const atHead = new Map<string, { stamp: string; results: Map<string, Promise<unknown>> }>();
  const keptAtHead = <T>(root: string, key: string, run: () => Promise<T>, tested?: string): Promise<T> => {
    let stamp: string;
    try {
      const head = tested === undefined ? readFileSync(join(root, ".git", "HEAD"), "utf8").trim() : `ref: ${tested}`;
      const ref = /^ref: (.+)$/.exec(head)?.[1] ?? "HEAD";
      // No file for a packed ref: its next move writes one.
      const stats = [statSync(join(root, ".git", "logs", ref)), statSync(join(root, CHANGELOG_FILE)), statSync(join(root, ".git", ref), { throwIfNoEntry: false })];
      stamp = [head, ...stats.map((s) => (s === undefined ? "" : `${s.mtimeMs}:${s.size}:${s.ino}`))].join();
    } catch {
      return run();
    }
    const place = `${root} ${tested ?? ""}`;
    let held = atHead.get(place);
    if (held?.stamp !== stamp) atHead.set(place, (held = { stamp, results: new Map() }));
    const { results } = held;
    const known = results.get(key) as Promise<T> | undefined;
    if (known !== undefined) return known;
    const result = run();
    results.set(key, result);
    result.catch(() => results.delete(key));
    return result;
  };
  const testedRef = (rev?: string) => (rev?.startsWith("refs/heads/") === true ? rev : undefined);
  const git: typeof gitReader = {
    ...gitReader,
    blame: (root, file, rev) => keptAtHead(root, `blame ${file} ${rev ?? ""}`, () => gitReader.blame(root, file, rev), testedRef(rev)),
    fileAt: (root, sha, file) => keptAtHead(root, `show ${sha} ${file}`, () => gitReader.fileAt(root, sha, file)),
    fileLog: (root, ref, file, skip, count) => keptAtHead(root, `log ${file} ${skip} ${count}`, () => gitReader.fileLog(root, ref, file, skip, count), testedRef(ref)),
  };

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
      file = await git.fileAt(root, c.sha, `./${CHANGELOG_FILE}`);
    } catch {
      // A changelog git cannot show (too long, a timeout) costs this PR its version, never the list.
      return null;
    }
    const heading = (file ?? "").split(/\r?\n/).slice(0, first.line - 1).reverse().find((l) => l.startsWith("## "));
    return VERSION_HEADING.exec(heading ?? "")?.[1] ?? null;
  };

  // `project` BR-13: the changelog's lines with their commit, each line a rewrite wrote (its own entries aside) taking the
  // commit of the line at the same place (the same version heading, the same rank) in the file before it, itself followed
  // back the same way; a rewrite git cannot read back keeps its lines. git failing on the blame throws.
  // shortcut: a rewrite merging two entries of one heading into one pairs the next lines with their neighbours' commits; a
  // translation never does.
  // `project` BR-64: `ref`, the base branch while the checkout is on a branch under test, null its working tree.
  const linesOf = async (root: string, ref: string | null): Promise<JournalLine[]> => {
    const head = await (ref === null ? git.blame(root, CHANGELOG_FILE) : git.blame(root, CHANGELOG_FILE, ref));
    let log: FileCommit[];
    try {
      log = await git.fileLog(root, ref ?? "HEAD", CHANGELOG_FILE, 0, REWRITE_SCAN);
    } catch {
      return head;
    }
    const rewrites = new Map(log.filter(isRewrite).map((c) => [c.sha, c]));
    const replaced = new Map<string, Promise<Map<number, JournalLine>>>();
    const follow = (lines: BlameLine[]): Promise<JournalLine[]> =>
      Promise.all(
        lines.map(async (l) => {
          const c = l.sha === null ? undefined : rewrites.get(l.sha);
          if (c === undefined || !BULLET.test(l.text)) return l;
          let byLine = replaced.get(c.sha);
          if (byLine === undefined) replaced.set(c.sha, (byLine = replacedBy(c)));
          const was = (await byLine).get(l.line);
          return was === undefined ? l : { ...l, sha: was.sha, subject: was.subject, at: was.at, was: was.was ?? was.text };
        }),
      );
    // A rewrite's lines, by their number in the file it left, to the line each replaced.
    const replacedBy = async (c: FileCommit): Promise<Map<number, JournalLine>> => {
      let after: string | null;
      let before: JournalLine[];
      try {
        after = await git.fileAt(root, c.sha, `./${CHANGELOG_FILE}`);
        before = await follow(await git.blame(root, CHANGELOG_FILE, `${c.sha}^`));
      } catch {
        return new Map();
      }
      const own = new Set(ownEntryLines(c).map((a) => a.line));
      const beforePlaces = placesOf(before.map((l) => l.text));
      // A line it only moved (a conflict's markers dropped) keeps its own text: found by it first.
      const byText = new Map(before.filter((l) => BULLET.test(l.text)).map((l) => [entryKeyOf(l.text), l]));
      const afterLines = (after ?? "").split(/\r?\n/);
      const byLine = new Map<number, JournalLine>();
      for (const [place, i] of placesOf(afterLines)) {
        const j = beforePlaces.get(place);
        const was = byText.get(entryKeyOf(afterLines[i] ?? "")) ?? (j === undefined ? undefined : before[j]);
        if (was !== undefined && !own.has(i + 1)) byLine.set(i + 1, was);
      }
      return byLine;
    };
    return rewrites.size === 0 ? head : follow(head);
  };

  // shortcut: the fragments are looked for among the newest 1000 first-parent commits touching them, as the rewrites are;
  // git failing on them leaves a release commit as one PR.
  const releases = async (root: string, ref: string) => {
    try {
      return releasesOf(await git.fileLog(root, ref, FRAGMENTS, 0, REWRITE_SCAN));
    } catch {
      return releasesOf([]);
    }
  };

  // `project` BR-14: each line a release commit wrote takes the commit that added its entry's fragment.
  const linkedLinesOf = async (root: string) => {
    const home = planningHome(root);
    const ref = landedRefOf(root, home);
    const { folded } = await releases(home, ref ?? "HEAD");
    const companionLines = (await linesOf(home, ref)).map((l) => {
      const adder = l.sha === null || !BULLET.test(l.text) ? undefined : folded.get(l.sha)?.get(entryKeyOf(l.text));
      return adder === undefined ? l : { ...l, sha: adder.sha, subject: adder.subject, at: adder.date };
    });
    const lines = await asProjectLines(root, home, companionLines);
    return { lines, links: changelogLinksOf(lines, await landingsIn(root), opsExport.read().sessions) };
  };
  const linksOf = async (root: string) => (await linkedLinesOf(root)).links;
  // `project` BR-28: a detached project's base branch in its companion, `{folder}/{baseBranch}` in a shared one; in the
  // vault (BR-37) the branch it has checked out, its HEAD when on none.
  const refOf = (root: string, baseBranch: string | null) => {
    // `project` BR-41: a changelog kept in the project's repository is read on the project's base branch.
    const companion = baseBranch === null || planningHome(root) === root ? null : companionOf(root, baseBranch);
    const branch = companion === null ? baseBranch : companion.branch;
    return branch !== null && BRANCH.test(branch) ? `refs/heads/${branch}` : "HEAD";
  };

  // `project` BR-21, BR-22: a detached project's changelog is read in its companion repository (`home`; the project's own
  // under BR-41, its commits then standing for themselves), and each of its commits stands for the project's commit its `Code:` line names; a companion commit without one (a work that changed
  // no project file) stands for itself. A commit never changes: each is kept once resolved, by repository.
  const resolved = new Map<string, CommitHead | null>();
  const projectCommitsOf = async (root: string, home: string, shas: string[]): Promise<Map<string, CommitHead | null>> => {
    const keyOf = (sha: string) => `${pathKey(home)}@${sha.toLowerCase()}`;
    const heads = new Map<string, CommitHead | null>();
    const missing: string[] = [];
    for (const sha of new Set(shas)) {
      const known = resolved.get(keyOf(sha));
      if (known === undefined) missing.push(sha);
      else heads.set(sha, known);
    }
    if (missing.length === 0) return heads;
    const companion = await git.commitsOf(home, missing);
    const codes = new Map([...companion].map(([sha, c]) => [sha, codeOf(c.body)]));
    const project = await git.commitsOf(root, [...codes.values()].filter((code): code is string => code !== null));
    for (const [sha, c] of companion) {
      const code = codes.get(sha) ?? null;
      const head = code === null ? null : project.get(code);
      // A project commit git does not have yet (not fetched): its hash with the companion's words, read again next time.
      if (head === undefined) heads.set(sha, { ...c, sha: code ?? c.sha });
      else {
        resolved.set(keyOf(sha), head);
        heads.set(sha, head);
      }
    }
    return heads;
  };
  // Each line's commit as the project's.
  const asProjectLines = async (root: string, home: string, lines: JournalLine[]): Promise<JournalLine[]> => {
    if (home === root) return lines;
    const heads = await projectCommitsOf(root, home, lines.flatMap((l) => (l.sha === null ? [] : [l.sha])));
    return lines.map((l) => {
      const head = l.sha === null ? null : heads.get(l.sha);
      return head == null ? l : { ...l, sha: head.sha, subject: head.subject, at: head.date };
    });
  };
  const asProjectPrs = async (root: string, home: string, prs: LandedPrsResponse["prs"]): Promise<LandedPrsResponse["prs"]> => {
    if (home === root) return prs;
    const heads = await projectCommitsOf(root, home, prs.map((p) => p.sha));
    return prs.map((p) => {
      const head = heads.get(p.sha);
      return head == null ? p : { ...p, sha: head.sha, subject: head.subject, date: head.date };
    });
  };
  // `project` BR-22: the companion commit whose `Code:` line names the project's commit, among the newest first-parent
  // commits of its changelog, then of its fragments. shortcut: as many as REWRITE_SCAN; an older landing reads as none.
  const namingCommitOf = async (home: string, ref: string, sha: string): Promise<FileCommit | null> => {
    for (const file of [CHANGELOG_FILE, FRAGMENTS]) {
      let log: FileCommit[];
      try {
        log = await git.fileLog(home, ref, file, 0, REWRITE_SCAN);
      } catch {
        continue;
      }
      const found = log.find((c) => {
        const code = codeOf(c.body);
        return code !== null && sameCommit(code, sha);
      });
      if (found !== undefined) return found;
    }
    return null;
  };

  return {
    // `workbench` FR-26: git failing (no repository, no base branch, a timeout) is a 502, the page then saying so.
    async landedPrs(id: string, skip: number): Promise<LandedPrsResponse> {
      const { root, baseBranch } = projects.baseOf(id);
      const home = planningHome(root);
      const ref = refOf(root, baseBranch);
      const { folded } = await releases(home, ref);
      const prs: LandedPrsResponse["prs"] = [];
      // `nextSkip` counts the git commits read before the 31st PR, so that a changelog commit adding no entry never shortens a page.
      let read = skip;
      for (;;) {
        const commits = await git.fileLog(home, ref, CHANGELOG_FILE, read, LANDED_PAGE + 1);
        // Empty rather than short: a cut log returns fewer commits than asked while older ones remain.
        if (commits.length === 0) return { prs: await asProjectPrs(root, home, prs), nextSkip: null };
        for (const c of commits) {
          // `project` BR-14: a release commit is one PR per commit adding a fragment it folded, newest first.
          const foldedHere = folded.get(c.sha);
          const adders = [...new Map([...(foldedHere?.values() ?? [])].map((a) => [a.sha, a])).values()].sort((a, b) => b.date.localeCompare(a.date));
          // Its own entries, beside those it folded, keep it a PR of its own.
          const isOwn = entriesOf(c).some((e) => foldedHere?.has(e) !== true);
          const count = adders.length + (isOwn ? 1 : 0);
          // Past the page: the next page starts on it, a release's PRs kept together; « Voir plus » shows only while one remains.
          if (count > 0 && prs.length > 0 && prs.length + count > LANDED_PAGE) return { prs: await asProjectPrs(root, home, prs), nextSkip: read };
          read++;
          if (count === 0) continue;
          const version = await versionOf(home, c);
          if (isOwn) prs.push({ sha: c.sha, subject: c.subject, version, date: c.date });
          prs.push(...adders.map((a) => ({ sha: a.sha, subject: a.subject, version, date: a.date })));
        }
      }
    },

    // `workbench` FR-27, `project` BR-11: its entries and session as the Journal links them to this commit, else its own
    // added lines, their session found the same way.
    async landedPr(id: string, sha: string): Promise<LandedPrDetail> {
      const { root, baseBranch } = projects.baseOf(id);
      const home = planningHome(root);
      const ref = refOf(root, baseBranch);
      // `project` BR-14: a release train's landing commit changes its fragment alone. `project` BR-22: a detached
      // project's PR is the project's commit, the companion's commit naming it holding its entries.
      const c = (await git.fileCommit(home, sha, CHANGELOG_FILE)) ?? (await git.fileCommit(home, sha, FRAGMENTS)) ?? (home === root ? null : await namingCommitOf(home, ref, sha));
      if (c === null) return { pr: null, files: null };
      const shown = home === root ? c : ((await projectCommitsOf(root, home, [c.sha])).get(c.sha) ?? c);
      // `project` BR-14: a commit adding a fragment a release folded takes its entries and the release's version.
      const { folded, releaseOf } = await releases(home, ref);
      const releaseSha = releaseOf.get(c.sha);
      const release = releaseSha === undefined ? null : await git.fileCommit(home, releaseSha, CHANGELOG_FILE);
      const foldedEntries = releaseSha === undefined ? [] : [...(folded.get(releaseSha) ?? [])].filter(([, a]) => a.sha === c.sha).map(([entry]) => entry);
      let links: ChangelogLink[] = [];
      try {
        links = (await linksOf(root)).filter((l) => l.sha === shown.sha);
      } catch {
        // git failing on the blame: the commit's own lines below.
      }
      let entries = links.map((l) => l.entry);
      if (links.length === 0) {
        entries = release === null ? entriesOf(c).filter((e) => folded.get(c.sha)?.has(e) !== true) : foldedEntries;
        const lines = entries.map((e) => ({ text: `- ${e}`, sha: shown.sha, subject: shown.subject, at: shown.date, line: 0 }));
        links = changelogLinksOf(lines, await landingsIn(root), opsExport.read().sessions);
      }
      // A companion commit standing for itself shows its own files.
      const files = await git.commitFiles(shown === c || shown.sha === c.sha ? home : root, shown.sha);
      return {
        pr: { sha: shown.sha, subject: shown.subject, version: await versionOf(home, release ?? c), date: shown.date, body: shown.body, entries, sessionId: links.find((l) => l.sessionId !== null)?.sessionId ?? null },
        files,
      };
    },

    // `workbench` FR-03, `project` BR-15: the entry's branch against its merge base with the project's base branch today (the
    // entry's own when none is known), in the base checkout: the landing reads the manifest, not the entry.
    async entryFiles(id: string, worktree: string): Promise<PrFilesResponse> {
      const entry = projects.landingEntry(id, worktree);
      const { root, baseBranch } = projects.baseOf(id);
      const base = baseBranch ?? entry.baseBranch;
      if (!BRANCH.test(entry.branch) || !BRANCH.test(base)) return { files: null };
      return { files: await git.branchFiles(root, `refs/heads/${base}`, `refs/heads/${entry.branch}`) };
    },

    // `deliveries` FR-01, FR-03, FR-05: every project's entries with a landing commit, the Journal's links (`projects` FR-18)
    // with their version; a project without a changelog has none, one whose git fails gives its error, the others still read.
    async deliveries(): Promise<DeliveriesResponse> {
      const files = opsExport.read().projects;
      return {
        projects: await Promise.all(
          projects.list().projects.map(async ({ id: projectId, name, root }) => {
            // `sessions-live` FR-05 orders the projects by their id in Sessions live: the repository the export names.
            const file = files.find((f) => pathKey(f.root) === pathKey(root));
            const project = { id: projectId, sessionsProjectId: file?.repo ?? file?.root ?? root, name };
            if (!existsSync(seloPath(root, CHANGELOG_FILE))) return { ...project, error: null, entries: [] };
            try {
              const { lines, links } = await linkedLinesOf(root);
              const versions = versionsOf(lines);
              const entries = links.flatMap((l) => (l.sha === null || l.at === null ? [] : [{ entry: l.entry, sha: l.sha, at: new Date(l.at).toISOString(), version: versions.get(l.entry) ?? null, sessionId: l.sessionId }]));
              return { ...project, error: null, entries };
            } catch (error) {
              return { ...project, error: error instanceof Error ? error.message : String(error), entries: [] };
            }
          }),
        ),
      };
    },

    // Only the project's base checkout and its changelog reach git; git failing (no repository, a timeout) gives no link.
    async changelogLinks(id: string): Promise<ChangelogLink[]> {
      const root = projects.rootOf(id);
      try {
        return await linksOf(root);
      } catch {
        return [];
      }
    },
  };
}

export type JournalService = ReturnType<typeof createJournalService>;
