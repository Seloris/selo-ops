import { isUtf8 } from "node:buffer";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { AppError } from "../../shared/errors.js";

// `session` BR-01: git runs read-only in a session's folder, when the person asks for its files, never on the 5 s poll; the
// exceptions are `followRewrite` (BR-46), a single log of an open worktree session's folder, and `commitPaths` (BR-82),
// each recorded commit read once, a worktree's in its base checkout; their failure is never an error there.

const TIMEOUT_MS = 5000;
// A worktree writes every file of the repository.
const WORKTREE_TIMEOUT_MS = 120_000;
// A recorded sha as git prints it; anything else never reaches git.
const SHA = /^[0-9a-f]{4,40}$/i;
// What git may print before it is stopped; the diff the response carries is cut shorter.
const MAX_BUFFER = 1024 * 1024;
export const DIFF_MAX = 200_000;

// git did not answer (timed out, missing, killed): never mistaken for a commit gone or a file with no change.
export class GitFailedError extends AppError {
  constructor() {
    super(502, "git_failed", "git could not read the diff");
  }
}

// git's exit code for a revision it does not have.
const UNKNOWN_REVISION = 128;

export interface DiffText {
  diff: string;
  isCut: boolean;
}

// What one commit, or the uncommitted changes, did to one file: its status letter and its lines, null for a binary file.
export interface FileStat {
  file: string;
  status: "A" | "M" | "D";
  added: number | null;
  removed: number | null;
}

export interface GitDiffReader {
  // False when the folder is gone or is no git checkout.
  isCheckout(root: string): Promise<boolean>;
  // "" when the commit does not change the file; null when git does not have the commit.
  commitDiff(root: string, sha: string, file: string): Promise<DiffText | null>;
  // The file against HEAD, an untracked file in full; null when it has no uncommitted change.
  uncommittedDiff(root: string, file: string): Promise<DiffText | null>;
  // `session` BR-82: each sha's files, relative to `root`, or to its subfolder `within` (then `root` is the repository's top),
  // a merge's only where it differs from all its parents; none for a commit git does not have.
  commitPaths(root: string, shas: readonly string[], within?: string): Promise<Map<string, string[]>>;
  // The files of `files` the commit changes; null when git does not have the commit.
  commitStats(root: string, sha: string, files: readonly string[]): Promise<FileStat[] | null>;
  // The files of `files` changed against HEAD (or `base`, a commit git has), then those git does not track yet, counted in full.
  uncommittedStats(root: string, files: readonly string[], base?: string): Promise<FileStat[]>;
  // The recorded commits no longer on HEAD's branch (a rebase rewrote them), old sha to the sha of the branch's commit of the same subject, each used once.
  followRewrite(root: string, commits: readonly { sha: string; subject: string }[]): Promise<Map<string, string>>;
  // `session` BR-56: the latest 500 first-parent commits of `ref` (a full ref or HEAD), newest first, each with its committer time.
  firstParentLog(root: string, ref: string): Promise<{ sha: string; subject: string; at: string }[]>;
  // `projects` FR-18: each line of a file in the working tree, or at `rev` (a hex sha, then `^`s, or a branch's full ref), with the commit that wrote it.
  blame(root: string, file: string, rev?: string): Promise<BlameLine[]>;
  // `workbench` FR-26: `count` first-parent commits of `ref` changing `file`, newest first, after `skip` of them, each with
  // the lines it adds to the file.
  fileLog(root: string, ref: string, file: string, skip: number, count: number): Promise<FileCommit[]>;
  // `workbench` FR-27: one commit with the lines it adds to `file`; null when git does not have the commit.
  fileCommit(root: string, sha: string, file: string): Promise<FileCommit | null>;
  // The file as the commit left it; null when the commit or the file is not there.
  fileAt(root: string, sha: string, file: string): Promise<string | null>;
  // `session` BR-96: the file as a guided review shows it before the work; null when the commit or the file is not there, or
  // when it is no text or over `max` bytes.
  textAt(root: string, sha: string, file: string, max: number): Promise<string | null>;
  // `session` BR-110: a file's blob in a commit, from the repository's top; null when the commit has no such file.
  blobAt(root: string, sha: string, file: string): Promise<{ hash: string; size: number } | null>;
  // `workbench` FR-28: the files a commit changes against its first parent, each with its patch; null when git does not have it.
  commitFiles(root: string, sha: string): Promise<PatchedFile[] | null>;
  // `workbench` FR-03: the files `branch` changes against its merge base with `base` (both full refs); null when git lacks one.
  branchFiles(root: string, base: string, branch: string): Promise<PatchedFile[] | null>;
  // `workbench` FR-58: the repository's local branches, shared by its worktrees, by name.
  localBranches(root: string): Promise<string[]>;
  // `project` BR-22: each hex sha's commit (any abbreviation), keyed on the sha asked; one git lacks is left out.
  commitsOf(root: string, shas: readonly string[]): Promise<Map<string, CommitHead>>;
  // `project` BR-30: the absolute git common dir of the repository holding the folder; null when none holds it.
  commonDir(root: string): Promise<string | null>;
  // `session` BR-110: the full hash of the commit `rev` names; null when git has none.
  commitAt(root: string, rev: string): Promise<string | null>;
  // The common ancestor of two commits; null when they share none or git lacks one.
  mergeBase(root: string, a: string, b: string): Promise<string | null>;
  isAncestor(root: string, sha: string, of: string): Promise<boolean>;
  // The top of the checkout holding the folder, and the folder's path in it (`api/`, "" at the top); null outside git.
  checkoutOf(folder: string): Promise<{ top: string; prefix: string } | null>;
  // The files of `files` that differ between two commits.
  rangeStats(root: string, from: string, to: string, files: readonly string[]): Promise<FileStat[]>;
  // Each file's patch from `from` to the commit `to`, or to the working tree when null; "" for a file git does not track.
  rangePatches(root: string, from: string, to: string | null, files: readonly string[]): Promise<Map<string, DiffText>>;
  // `session` BR-111: a worktree at `path` on a new `branch` from the commit `sha`, on the person's request; nothing left of one that failed.
  addWorktree(root: string, path: string, branch: string, sha: string): Promise<void>;
  // Every path that differs from HEAD, the untracked ones included.
  dirtyPaths(root: string): Promise<string[]>;
  // `project` BR-30: `git init` of the folder on `branch`, on the person's request.
  init(root: string, branch: string): Promise<void>;
  // `project` BR-32: the files the local `branch` holds, under `folder` when given, from the repository's top; null when
  // git has no such branch.
  branchTree(root: string, branch: string, folder?: string): Promise<string[] | null>;
  // `projects` FR-33: the remote's address; null when the repository has no such remote.
  remoteUrl(root: string, name: string): Promise<string | null>;
}

export interface CommitHead {
  sha: string;
  // ISO 8601, the committer's date.
  date: string;
  subject: string;
  body: string;
}

export interface FileCommit {
  sha: string;
  // ISO 8601, the committer's date.
  date: string;
  subject: string;
  body: string;
  // Each line the commit adds to the file, with its number in the new file.
  added: { line: number; text: string }[];
  // Each line the commit removes from the file.
  removed: string[];
}

export interface PatchedFile extends FileStat, DiffText {}

export interface BlameLine {
  text: string;
  // null for a line no commit holds yet.
  sha: string | null;
  subject: string | null;
  // ISO 8601, the commit's committer time; null with no commit.
  at: string | null;
  // The line's number in the file as its commit left it.
  line: number;
}

interface GitResult<T = string> {
  code: number | null;
  stdout: T;
  isCut: boolean;
}

// No shell: arguments go to git as they are. Paths are literal (a `[slug]` folder is no glob). No pager, colour,
// external diff, textconv driver nor fsmonitor hook; no optional lock, so a read never writes the shared checkout's index.
// Text by default; `buffer` for a file whose encoding is to be checked.
function git(cwd: string, args: string[], encoding?: "utf8", timeout?: number): Promise<GitResult>;
function git(cwd: string, args: string[], encoding: "buffer"): Promise<GitResult<Buffer>>;
function git(cwd: string, args: string[], encoding: "utf8" | "buffer" = "utf8", timeout = TIMEOUT_MS): Promise<GitResult<string | Buffer>> {
  return new Promise((resolve) => {
    execFile(
      "git",
      ["-c", "core.quotepath=off", "-c", "core.fsmonitor=false", "--no-pager", "--literal-pathspecs", ...args],
      { cwd, timeout, maxBuffer: MAX_BUFFER, windowsHide: true, encoding, env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" } },
      (error, stdout) => {
        if (!error) return resolve({ code: 0, stdout, isCut: false });
        const code = (error as { code?: unknown }).code;
        if (code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") return resolve({ code: 0, stdout, isCut: true });
        resolve({ code: typeof code === "number" ? code : null, stdout, isCut: false });
      },
    );
  });
}

const failed = (res: GitResult) => res.code === null;

const DIFF_FLAGS = ["--no-color", "--no-ext-diff", "--no-textconv"];

// `--raw` lines (`:100644 100644 abc def M<tab>path`) give each file's status, `--numstat` lines (`3<tab>1<tab>path`, `-` for a
// binary file) its lines. Renames are off: a moved file reads as one deleted and one added.
const STAT_FLAGS = ["--raw", "--numstat", "--no-renames", "--relative", ...DIFF_FLAGS];

function parseStats(stdout: string): FileStat[] {
  const statuses = new Map<string, FileStat["status"]>();
  const stats: FileStat[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const tab = line.indexOf("\t");
    if (tab < 0) continue;
    if (line.startsWith(":")) {
      const letter = line.slice(0, tab).trim().split(/\s+/).pop() ?? "";
      statuses.set(line.slice(tab + 1), letter === "A" ? "A" : letter === "D" ? "D" : "M");
      continue;
    }
    const match = /^(\d+|-)\t(\d+|-)\t(.*)$/.exec(line);
    if (!match) continue;
    const [, added = "-", removed = "-", file = ""] = match;
    stats.push({ file, status: "M", added: added === "-" ? null : Number(added), removed: removed === "-" ? null : Number(removed) });
  }
  return stats.map((s) => ({ ...s, status: statuses.get(s.file) ?? "M" }));
}

// The same files and renames as STAT_FLAGS, so that each patch matches its counts.
const PATCH_FLAGS = ["--patch", "--no-renames", "--relative", ...DIFF_FLAGS];

// The patch split on each file's `diff --git a/{p} b/{p}` header (no rename, so both paths are the same, spaces and all),
// each part cut at DIFF_MAX; a file with no part (past a cut output, a path git still quotes) reads as cut.
function patchedFiles(stats: FileStat[], patch: GitResult): PatchedFile[] {
  const headers = new Map(stats.map((s) => [`diff --git a/${s.file} b/${s.file}`, s.file]));
  const parts = new Map<string, string[]>();
  let current: string[] | null = null;
  let last = "";
  for (const line of wholeLines(patch).split("\n")) {
    const file = line.startsWith("diff --git ") ? headers.get(line) : undefined;
    if (file !== undefined) {
      current = [];
      parts.set(file, current);
      last = file;
    }
    current?.push(line);
  }
  return stats.map((s) => {
    const part = parts.get(s.file);
    // Past a cut output, or a path git C-quotes (a tab, a quote, a non-ASCII byte) that no header spells as is.
    if (part === undefined) return { ...s, diff: "", isCut: true };
    const text = toText({ stdout: `${part.join("\n").replace(/\n+$/, "")}\n`, isCut: patch.isCut && s.file === last, code: 0 });
    return { ...s, ...text };
  });
}

// One record per commit: `\x1e` then its fields separated by `\x1f`, then its patch with no context line.
const COMMIT_FORMAT = "--format=%x1e%H%x1f%cI%x1f%s%x1f%b%x1f";

function parseFileCommits(stdout: string): FileCommit[] {
  return stdout
    .split("\x1e")
    .filter((record) => record.includes("\x1f"))
    .map((record) => {
      const [sha = "", date = "", subject = "", body = "", patch = ""] = record.split("\x1f");
      const added: FileCommit["added"] = [];
      const removed: string[] = [];
      let next = 0;
      let inHunk = false;
      for (const line of patch.split(/\r?\n/)) {
        const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(line);
        if (hunk?.[1] !== undefined) {
          next = Number(hunk[1]);
          inHunk = true;
        } else if (line.startsWith("diff --git ")) inHunk = false;
        else if (inHunk && line.startsWith("+")) added.push({ line: next++, text: line.slice(1) });
        else if (inHunk && line.startsWith(" ")) next++;
        else if (inHunk && line.startsWith("-")) removed.push(line.slice(1));
      }
      return { sha: sha.trim(), date, subject, body: body.trim(), added, removed };
    });
}

// The touched files as pathspec, so a large commit or a busy shared checkout prints only them; past what a command
// line holds on Windows, none, the output then filtered by name.
const PATHSPEC_MAX = 16_000;
const pathspec = (files: readonly string[]) => (files.length > 0 && files.join(" ").length <= PATHSPEC_MAX ? ["--", ...files] : []);

// A cut output ends on a partial line: it is never read.
const wholeLines = ({ stdout, isCut }: GitResult) => (isCut ? stdout.slice(0, stdout.lastIndexOf("\n") + 1) : stdout);

const toText = ({ stdout, isCut }: GitResult): DiffText =>
  stdout.length > DIFF_MAX || isCut ? { diff: stdout.slice(0, DIFF_MAX), isCut: true } : { diff: stdout, isCut: false };

async function commitPaths(root: string, shas: readonly string[], within = ""): Promise<Map<string, string[]>> {
  const relative = within === "" ? "--relative" : `--relative=${within}/`;
  const res = await git(root, ["log", "--no-walk=unsorted", "--ignore-missing", "--no-show-signature", "--format=%x1e%H", "--name-only", "--cc", "--no-renames", relative, ...DIFF_FLAGS, ...shas, "--"]);
  if (res.code !== 0) throw new GitFailedError();
  // Cut, the output misses commits, and the last one's paths: read again by halves. shortcut: one commit past 1 MB of
  // paths keeps its first ones.
  if (res.isCut && shas.length > 1) {
    const half = Math.ceil(shas.length / 2);
    return new Map([...(await commitPaths(root, shas.slice(0, half), within)), ...(await commitPaths(root, shas.slice(half), within))]);
  }
  const paths = new Map<string, string[]>(shas.map((sha) => [sha, []]));
  for (const record of wholeLines(res).split("\x1e")) {
    const [full = "", ...files] = record.split(/\r?\n/).filter((line) => line !== "");
    // A path git still quotes (a tab, a quote) is none that the diff could ask for.
    for (const sha of shas) if (full.startsWith(sha.toLowerCase())) paths.set(sha, files.filter((file) => !file.startsWith('"')));
  }
  return paths;
}

export function createGitDiffReader(): GitDiffReader {
  return {
    async isCheckout(root) {
      if (!existsSync(root)) return false;
      const res = await git(root, ["rev-parse", "--is-inside-work-tree"]);
      if (failed(res)) throw new GitFailedError();
      return res.code === 0 && res.stdout.trim() === "true";
    },

    async commitDiff(root, sha, file) {
      const res = await git(root, ["show", "--format=", ...DIFF_FLAGS, sha, "--", file]);
      if (res.code === 0) return toText(res);
      if (res.code === UNKNOWN_REVISION) return null;
      throw new GitFailedError();
    },

    async uncommittedDiff(root, file) {
      // A repository with no commit yet has no HEAD (exit 128): every file of it is untracked.
      const tracked = await git(root, ["diff", ...DIFF_FLAGS, "HEAD", "--", file]);
      if (tracked.code === 0 && tracked.stdout !== "") return toText(tracked);
      if (tracked.code !== 0 && tracked.code !== UNKNOWN_REVISION) throw new GitFailedError();
      const untracked = await git(root, ["ls-files", "--others", "--exclude-standard", "--", file]);
      if (untracked.code !== 0) throw new GitFailedError();
      if (untracked.stdout.trim() === "") return null;
      // `--no-index` exits with 1 when the files differ; `--literal-pathspecs` does not apply to its two paths.
      const added = await git(root, ["diff", "--no-index", ...DIFF_FLAGS, "--", "/dev/null", file]);
      if (added.code !== 0 && added.code !== 1) throw new GitFailedError();
      return added.stdout === "" ? null : toText(added);
    },

    commitPaths,

    async commitStats(root, sha, files) {
      const res = await git(root, ["show", "--format=", ...STAT_FLAGS, sha, ...pathspec(files)]);
      if (res.code === 0) return parseStats(wholeLines(res));
      if (res.code === UNKNOWN_REVISION) return null;
      throw new GitFailedError();
    },

    async uncommittedStats(root, files, base = "HEAD") {
      const tracked = await git(root, ["diff", ...STAT_FLAGS, base, ...pathspec(files)]);
      if (tracked.code !== 0 && tracked.code !== UNKNOWN_REVISION) throw new GitFailedError();
      const stats = tracked.code === 0 ? parseStats(wholeLines(tracked)) : [];
      const listed = await git(root, ["ls-files", "--others", "--exclude-standard", ...pathspec(files)]);
      if (listed.code !== 0) throw new GitFailedError();
      const wanted = new Set(files);
      const untracked = wholeLines(listed).split(/\r?\n/).filter((file) => file !== "" && wanted.has(file));
      for (const file of untracked) {
        const added = await git(root, ["diff", "--no-index", "--numstat", ...DIFF_FLAGS, "--", "/dev/null", file]);
        if (added.code !== 0 && added.code !== 1) throw new GitFailedError();
        const [stat] = parseStats(added.stdout);
        stats.push({ file, status: "A", added: stat ? stat.added : 0, removed: stat ? stat.removed : 0 });
      }
      return stats;
    },

    async followRewrite(root, commits) {
      const moved = new Map<string, string>();
      // Only a hex sha reaches the log's comparison; the log itself takes no recorded text.
      const recorded = commits.filter((c) => SHA.test(c.sha));
      if (recorded.length === 0) return moved;
      // shortcut: the branch's latest 500 commits, a rewrite older than that is not followed.
      const log = await git(root, ["log", "-n", "500", "--format=%h%x09%s", "HEAD"]);
      if (log.code !== 0) throw new GitFailedError();
      const lines = wholeLines(log).split(/\r?\n/).filter((l) => l !== "").map((l) => ({ sha: l.slice(0, l.indexOf("\t")), subject: l.slice(l.indexOf("\t") + 1), isTaken: false }));
      const hasSha = (line: { sha: string }, sha: string) => sha.toLowerCase().startsWith(line.sha) || line.sha.startsWith(sha.toLowerCase());
      // A recorded commit still on the branch holds its line, so that no other one takes it.
      const off = recorded.filter((c) => {
        const line = lines.find((l) => !l.isTaken && hasSha(l, c.sha));
        if (line) line.isTaken = true;
        return line === undefined;
      });
      // Newest first, each log line used once: two recorded commits never show the same sha.
      for (const c of [...off].reverse()) {
        const line = lines.find((l) => !l.isTaken && l.subject === c.subject);
        if (!line) continue;
        line.isTaken = true;
        moved.set(c.sha, line.sha);
      }
      return moved;
    },

    async firstParentLog(root, ref) {
      const log = await git(root, ["log", "--first-parent", "-n", "500", "--abbrev=8", "--format=%h%x09%cI%x09%s", ref, "--"]);
      if (log.code !== 0) throw new GitFailedError();
      return wholeLines(log).split(/\r?\n/).filter((l) => l !== "").map((l) => {
        const [sha = "", at = "", ...subject] = l.split("\t");
        return { sha, at, subject: subject.join("\t") };
      });
    },

    async blame(root, file, rev) {
      if (rev !== undefined && !/^(?:[0-9a-f]{4,40}\^*|refs\/heads\/(?!.*\.\.)[\w./-]+)$/i.test(rev)) throw new GitFailedError();
      const res = await git(root, ["blame", "--porcelain", ...(rev === undefined ? [] : [rev]), "--", file]);
      if (res.code !== 0) throw new GitFailedError();
      return parseBlame(wholeLines(res));
    },

    async fileLog(root, ref, file, skip, count) {
      const res = await git(root, ["log", "--first-parent", "--diff-merges=first-parent", `-n${count}`, `--skip=${skip}`, COMMIT_FORMAT, "--patch", "-U0", "--no-renames", ...DIFF_FLAGS, ref, "--", file]);
      if (res.code !== 0) throw new GitFailedError();
      const commits = parseFileCommits(wholeLines(res));
      // A cut log's last record is partial: its added lines are never all there.
      return res.isCut ? commits.slice(0, -1) : commits;
    },

    async fileCommit(root, sha, file) {
      // Peeled, so that a tree's or a blob's sha never reads as a commit.
      const res = await git(root, ["show", "--diff-merges=first-parent", COMMIT_FORMAT, "--patch", "-U0", "--no-renames", ...DIFF_FLAGS, `${sha}^{commit}`, "--", file]);
      if (res.code === UNKNOWN_REVISION) return null;
      if (res.code !== 0) throw new GitFailedError();
      return parseFileCommits(wholeLines(res))[0] ?? null;
    },

    async fileAt(root, sha, file) {
      const res = await git(root, ["show", `${sha}:${file}`]);
      if (res.code === UNKNOWN_REVISION) return null;
      if (res.code !== 0 || res.isCut) throw new GitFailedError();
      return res.stdout;
    },

    async textAt(root, sha, file, max) {
      const res = await git(root, ["show", `${sha}:${file}`], "buffer");
      if (res.code === UNKNOWN_REVISION || res.isCut) return null;
      if (res.code !== 0) throw new GitFailedError();
      return res.stdout.length > max || res.stdout.includes(0) || !isUtf8(res.stdout) ? null : res.stdout.toString("utf8");
    },

    async blobAt(root, sha, file) {
      const res = await git(root, ["ls-tree", "-l", "--full-tree", sha, "--", file]);
      if (failed(res)) throw new GitFailedError();
      const [, hash, size] = /^\d+ blob ([0-9a-f]+) +(\d+)\t/.exec(res.stdout) ?? [];
      return hash === undefined ? null : { hash, size: Number(size) };
    },

    async commitFiles(root, sha) {
      const range = ["--format=", "--diff-merges=first-parent", `${sha}^{commit}`];
      const stats = await git(root, ["show", ...STAT_FLAGS, ...range]);
      if (stats.code === UNKNOWN_REVISION) return null;
      if (stats.code !== 0) throw new GitFailedError();
      const patch = await git(root, ["show", ...PATCH_FLAGS, ...range]);
      if (patch.code !== 0) throw new GitFailedError();
      return patchedFiles(parseStats(wholeLines(stats)), patch);
    },

    async commitsOf(root, shas) {
      const found = new Map<string, CommitHead>();
      const asked = [...new Set(shas.filter((sha) => SHA.test(sha)))];
      if (asked.length === 0) return found;
      const res = await git(root, ["log", "--no-walk=unsorted", "--ignore-missing", "--no-show-signature", "--format=%x1e%H%x1f%cI%x1f%s%x1f%b", ...asked, "--"]);
      if (res.code !== 0 || res.isCut) throw new GitFailedError();
      for (const record of res.stdout.split("\x1e")) {
        const [full = "", date = "", subject = "", body = ""] = record.split("\x1f");
        const head = { sha: full.trim(), date, subject, body: body.trim() };
        if (head.sha === "") continue;
        for (const sha of asked) if (head.sha.startsWith(sha.toLowerCase())) found.set(sha, head);
      }
      return found;
    },

    async commonDir(root) {
      const res = await git(root, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
      if (failed(res)) throw new GitFailedError();
      return res.code === 0 ? res.stdout.trim() : null;
    },

    async commitAt(root, rev) {
      const res = await git(root, ["rev-parse", "--quiet", "--verify", "--end-of-options", `${rev}^{commit}`]);
      if (failed(res)) throw new GitFailedError();
      return res.code === 0 ? res.stdout.trim() : null;
    },

    async mergeBase(root, a, b) {
      const res = await git(root, ["merge-base", a, b]);
      if (failed(res)) throw new GitFailedError();
      return res.code === 0 ? res.stdout.trim() : null;
    },

    async isAncestor(root, sha, of) {
      const res = await git(root, ["merge-base", "--is-ancestor", sha, of]);
      if (failed(res)) throw new GitFailedError();
      return res.code === 0;
    },

    async checkoutOf(folder) {
      if (!existsSync(folder)) return null;
      const res = await git(folder, ["rev-parse", "--show-toplevel", "--show-prefix"]);
      if (failed(res)) throw new GitFailedError();
      const [top = "", prefix = ""] = res.stdout.split(/\r?\n/);
      return res.code === 0 && top !== "" ? { top, prefix } : null;
    },

    async rangeStats(root, from, to, files) {
      const res = await git(root, ["diff", ...STAT_FLAGS, from, to, ...pathspec(files)]);
      if (res.code !== 0) throw new GitFailedError();
      const wanted = new Set(files);
      return parseStats(wholeLines(res)).filter((s) => wanted.has(s.file));
    },

    async rangePatches(root, from, to, files) {
      const res = await git(root, ["diff", ...PATCH_FLAGS, from, ...(to === null ? [] : [to]), ...pathspec(files)]);
      if (res.code !== 0) throw new GitFailedError();
      return new Map(patchedFiles(files.map((file) => ({ file, status: "M", added: null, removed: null })), res).map(({ file, diff, isCut }) => [file, { diff, isCut }]));
    },

    async addWorktree(root, path, branch, sha) {
      const res = await git(root, ["worktree", "add", "--quiet", "-b", branch, path, sha], "utf8", WORKTREE_TIMEOUT_MS);
      if (res.code === 0) return;
      await git(root, ["worktree", "remove", "--force", path], "utf8", WORKTREE_TIMEOUT_MS);
      // Only the branch `-b` made, still where it started.
      await git(root, ["update-ref", "-d", `refs/heads/${branch}`, sha]);
      throw new GitFailedError();
    },

    async dirtyPaths(root) {
      const res = await git(root, ["status", "--porcelain", "-z", "--no-renames", "--untracked-files=all"]);
      if (res.code !== 0 || res.isCut) throw new GitFailedError();
      return res.stdout.split("\0").filter((entry) => entry !== "").map((entry) => entry.slice(3));
    },

    async init(root, branch) {
      const res = await git(root, ["init", "--quiet", `--initial-branch=${branch}`]);
      if (res.code !== 0) throw new AppError(502, "git_init_failed", `git init failed in ${root}`);
    },

    async branchTree(root, branch, folder) {
      // `-z`: every path as it is, none quoted.
      const res = await git(root, ["ls-tree", "-r", "-z", "--full-tree", "--name-only", `refs/heads/${branch}`, "--", ...(folder === undefined ? [] : [`${folder}/`])]);
      if (res.code === UNKNOWN_REVISION) return null;
      if (res.code !== 0 || res.isCut) throw new GitFailedError();
      return res.stdout.split("\0").filter((path) => path !== "");
    },

    async remoteUrl(root, name) {
      const res = await git(root, ["remote", "get-url", name]);
      if (failed(res)) throw new GitFailedError();
      return res.code === 0 ? res.stdout.trim() || null : null;
    },

    async localBranches(root) {
      const res = await git(root, ["for-each-ref", "--format=%(refname:short)", "--sort=refname", "refs/heads/"]);
      if (res.code !== 0 || res.isCut) throw new GitFailedError();
      return res.stdout.split(/\r?\n/).filter((name) => name !== "");
    },

    async branchFiles(root, base, branch) {
      const range = `${base}...${branch}`;
      const stats = await git(root, ["diff", ...STAT_FLAGS, range]);
      if (stats.code === UNKNOWN_REVISION) return null;
      if (stats.code !== 0) throw new GitFailedError();
      const patch = await git(root, ["diff", ...PATCH_FLAGS, range]);
      if (patch.code !== 0) throw new GitFailedError();
      return patchedFiles(parseStats(wholeLines(stats)), patch);
    },
  };
}

// `git blame --porcelain`: a `{sha} {orig} {final} [{count}]` header per line, the commit's `summary` the first time it
// shows (with its `committer-time`, epoch seconds), then the line's text after a tab; an all-zero sha is a line not
// committed yet.
export function parseBlame(stdout: string): BlameLine[] {
  const subjects = new Map<string, string>();
  const times = new Map<string, string>();
  const lines: BlameLine[] = [];
  let sha = "";
  let orig = 0;
  for (const line of stdout.split(/\r?\n/)) {
    if (line.startsWith("\t")) {
      const isCommitted = !/^0+$/.test(sha);
      lines.push({ text: line.slice(1), sha: isCommitted ? sha : null, subject: isCommitted ? (subjects.get(sha) ?? null) : null, at: isCommitted ? (times.get(sha) ?? null) : null, line: orig });
      continue;
    }
    const header = /^([0-9a-f]{40}) (\d+) \d+/.exec(line);
    if (header?.[1]) {
      sha = header[1];
      orig = Number(header[2]);
    }
    else if (line.startsWith("summary ")) subjects.set(sha, line.slice("summary ".length));
    else if (/^committer-time \d+$/.test(line)) times.set(sha, new Date(Number(line.slice("committer-time ".length)) * 1000).toISOString());
  }
  return lines;
}
