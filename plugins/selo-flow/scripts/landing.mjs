#!/usr/bin/env node
// The landing queue (rules-landing.md, Who lands): a worktree that squashed its work registers it, a session
// in the base checkout lands it. {git-common-dir}/selo/landings/{worktree name}.json, one per worktree, shared by every
// worktree, never versioned; each read-modify-write, and land's merge and commit, under withLock on that folder.
// Selo Ops reads the entries.
//   add {worktree path} --base {baseBranch} [--blueprint {path}] [--changelog {line}] [--review "{kind} — {reason}"
//       [--review-point {text}]…]
//       the entry from the worktree's HEAD (the squashed commit), status ready; overwrites the worktree's entry,
//       keeping its blueprint, changelog and review when the flag is absent (a re-squash registers again with no flag);
//       review: {kind (none, functional, code, functional+code, plan), reason, points}, the footer's Review line, a
//       new one replacing the old with its points; an unknown kind, or a point without --review: exit 2;
//       under the manifest's `changelog: fragments | fragments-keep`, the changelog is the entries of the worktree's
//       fragment (.planning/changelog.d/{worktree}.md) at HEAD when it has one; refused on the checkout of the base branch
//   list                      every entry, as a JSON array
//   show {worktree}           the entry, read only (a worktree checks its own entry with it); none: exit 6, the
//       existing entries named
//   landing {worktree}        status landing, refused outside the checkout of the entry's base branch (as land)
//   remove {worktree}         the entry deleted
//   fail {worktree} {reason}  status failed, with the reason
//   prune                     removes the entries nothing will land: branch gone, or its work already in its base
//       branch (merged, or squash-landed: merging it changes nothing); prints them. A worktree folder gone is kept:
//       land works from the branch (and then deletes the branch only)
//   resync {worktree} [--note {text}]  from the checkout of the base branch: the worktree's HEAD at the entry's sha (or
//       a merge concluded on it), else exit 4; tracked edits other than those `spec-check --renumber` logged: exit 5.
//       Merges the base branch into the worktree's branch (a conflict: exit 3, the files, the worktree left mid-merge
//       to resolve and `git add`; run it again after), then squashes the branch again onto the base (`reset --soft` +
//       one commit: the entry's subject and body, the ids `spec-check --renumber` moved renamed in its Spec: line, the
//       note appended; the files it wrote staged) and registers it again as `add` does
//   land {worktree}… [--yes]  step 4, run from the checkout of the base branch, each name (a worktree, or its branch)
//       in order, stopping at the first failure; `prune` first (without --yes: what it would prune, on stderr).
//       Checks: the entry exists, its branch is still at its sha, its files (and, under `changelog: fragments`,
//       changelog.md) are clean in this checkout, `git merge-tree --write-tree` is clean, no spec sheet of the merged
//       tree (`.planning/pages/**`, `.planning/domain/*`) among its files holds a duplicate id, and its changelog
//       fragment, if any, holds entry lines only. Without --yes: prints what would land, writes nothing; each name is
//       checked against the tree the names before it would leave (commit objects only, no ref moved). With --yes:
//       status landing, a failed check `fail`s the entry; then `merge --squash`, under `changelog: fragments` the
//       fragment folded into changelog.md (under today's heading) and deleted, each touched component's `land` command
//       (read from the base checkout before the squash; none when the entry's base is a target branch, not the
//       manifest's base branch) run in its folder with the entry's files under it as arguments
//       (the files it prints staged; one another session had dirty before: exit 5, their content put back), and
//       `commit --only` of the entry's files it staged (and changelog.md, and the land commands' files), with the
//       entry's message, checks included in one lock (a failed merge or commit: those staged files restored from HEAD,
//       nothing else touched), the entry removed, the worktree unlocked
//       (worktree-unlock.mjs) and removed, its branch deleted; a worktree with a live session, a lock kept or a refused
//       remove is kept, said, not an error.
//       Prints a JSON array, one result per name tried; exit 3 conflict (duplicate ids included), 4 branch moved,
//       5 dirty files, 6 missing entry, 1 any other error (a malformed fragment included).
// Prints the entry (list: the array) as JSON; exit 1 on an unknown worktree or a git error, 2 on bad arguments.
import { execFileSync, execSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findRoot, readManifest } from "./manifest.mjs";
import { checkBranch } from "./settings.mjs";
import { normRoot, seloDir, withLock } from "./slots.mjs";
import { checkSpec, renumberLine } from "./spec-check.mjs";
import { liveSession, normalize, worktreeUnlock } from "./worktree-unlock.mjs";

const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const tryGit = (cwd, ...args) => spawnSync("git", args, { cwd, encoding: "utf8" });

const landingsDir = (cwd) => join(seloDir(cwd), "landings");
// Every lock on the landings folder: a waiter judges staleness by age, so a live landing's merge must outlast it.
const lock = (dir, fn) => withLock(dir, fn, { timeoutMs: 120000, staleMs: 600000 });
const file = (dir, worktree) => join(dir, `${worktree}.json`);

const read = (dir, worktree) => {
  if (!existsSync(file(dir, worktree))) throw new Error(`no landing entry for ${worktree}`);
  return JSON.parse(readFileSync(file(dir, worktree), "utf8"));
};

const write = (dir, entry) => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(file(dir, entry.worktree), JSON.stringify(entry, null, 2) + "\n");
  return entry;
};

export const list = (cwd = process.cwd()) => {
  const dir = landingsDir(cwd);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json")) // skips the lock folder
    .map((f) => {
      try {
        return JSON.parse(readFileSync(join(dir, f), "utf8"));
      } catch {
        return null; // a file being written
      }
    })
    .filter(Boolean);
};

// The project's changelog mode (the manifest of the project holding `cwd`) and its paths from the repository's top,
// with the components that have a `land` command (`path` from the top, `dir` absolute).
const changelogOf = (top, cwd) => {
  const root = findRoot(cwd);
  const at = (p) => [relative(top, root ?? top).replace(/\\/g, "/"), p].filter(Boolean).join("/");
  const manifest = root ? readManifest(root) : null;
  const land = (manifest?.components ?? []).filter((c) => c.commands.land).map((c) => ({ name: c.name, path: at(c.path), dir: join(root, c.path), command: c.commands.land }));
  return { mode: manifest?.changelog ?? "file", file: at(".planning/changelog.md"), fragment: (worktree) => at(`.planning/changelog.d/${worktree}.md`), land, base: manifest?.baseBranch };
};

// The `land` commands of the components the entry's files touch; none on a target branch other than the base (a
// version is the base branch's).
// shortcut: a fragment a land command would fold rides to the base unfolded with the target's merge, and no later
// landing folds it (land commands get their entry's files only); fold it by hand on the base until one does.
const landHooks = (entry, cl) => (entry.baseBranch !== cl.base ? [] : cl.land.filter((h) => entry.files.some((f) => f.startsWith(`${h.path}/`))));

// A fragment holds entry lines only, `- {Kind} — {text}` (any kind word: Added, Ajouté…), blank lines allowed, one
// entry at least. Its entries, without their "- "; a malformed fragment throws.
const ENTRY = /^- \p{L}+ — \S.*$/u;
export const fragmentEntries = (text, name = "the fragment") => {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const bad = lines.find((l) => !ENTRY.test(l));
  if (bad !== undefined) throw new Error(`malformed changelog fragment ${name}: not an entry: ${bad}`);
  if (!lines.length) throw new Error(`malformed changelog fragment ${name}: no entry`);
  return lines.map((l) => l.slice(2));
};

// The entries put first under the heading `## {day}`: today's when it is the newest heading, else a new one above it
// (no heading yet: at the end, after the intro).
export const foldEntries = (text, entries, day) => {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  const items = entries.map((e) => `- ${e}`);
  const at = lines.findIndex((l) => l.startsWith("## "));
  if (at >= 0 && lines[at].trim() === `## ${day}`) lines.splice(at + 1, lines[at + 1] === "" ? 1 : 0, "", ...items);
  else if (at >= 0) lines.splice(at, 0, `## ${day}`, "", ...items, "");
  else {
    while (lines.length && lines.at(-1) === "") lines.pop();
    lines.push("", `## ${day}`, "", ...items, "");
  }
  return lines.join(eol);
};
const today = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
const TEMPLATE = fileURLToPath(new URL("../templates/changelog.md", import.meta.url));

export const add = (path, { base, blueprint, changelog, review }) => {
  // The entry's base goes into git commands here and in every later landing step, and Selo Ops' landing request.
  const refused = checkBranch(base);
  if (refused !== null) throw new Error(`--base ${refused}`);
  const top = git(path, "rev-parse", "--show-toplevel");
  const branch = git(top, "branch", "--show-current");
  if (!branch) throw new Error(`${path} has no branch checked out`);
  if (branch === base) throw new Error(`${top} is the checkout of ${base}: register a worktree's branch`);
  const dir = landingsDir(top);
  const entry = {
    worktree: basename(top),
    path: normRoot(top),
    branch,
    baseBranch: base,
    sha: git(top, "rev-parse", "--short", "HEAD"),
    subject: git(top, "log", "-1", "--format=%s"),
    body: git(top, "log", "-1", "--format=%b"),
    // refs/heads: a remote or tag named like the base branch makes the bare name ambiguous.
    files: git(top, "diff", "--name-only", "--no-renames", `refs/heads/${base}...HEAD`).split(/\r?\n/).filter(Boolean),
    readyAt: new Date().toISOString(),
    status: "ready",
    reason: null,
  };
  const cl = changelogOf(top, path);
  const fragment = cl.mode === "file" ? null : tryGit(top, "show", `HEAD:${cl.fragment(entry.worktree)}`);
  const fromFragment = fragment?.status === 0 ? fragmentEntries(fragment.stdout, cl.fragment(entry.worktree)).join("\n") : null;
  return lock(dir, () => {
    const old = existsSync(file(dir, entry.worktree)) ? read(dir, entry.worktree) : {};
    return write(dir, { ...entry, changelog: fromFragment ?? changelog ?? old.changelog ?? null, blueprint: blueprint ?? old.blueprint ?? null, review: review ?? old.review ?? null });
  });
};

const update = (worktree, change, cwd = process.cwd()) => {
  const dir = landingsDir(cwd);
  return lock(dir, () => write(dir, { ...read(dir, worktree), ...change }));
};

// Status landing is the landing session's mark: from a worktree it would leave the entry `landing` with nothing landing.
const inBase = (top, entry) => {
  const current = git(top, "branch", "--show-current");
  if (current !== entry.baseBranch) throw new Error(`run from the checkout of ${entry.baseBranch}, not ${current || "a detached HEAD"}`);
};

export const setLanding = (worktree, cwd = process.cwd()) => {
  const top = git(cwd, "rev-parse", "--show-toplevel");
  inBase(top, read(landingsDir(top), worktree));
  return update(worktree, { status: "landing", reason: null }, top);
};
export const fail = (worktree, reason, cwd) => update(worktree, { status: "failed", reason }, cwd);
export const remove = (worktree, cwd = process.cwd()) => {
  const dir = landingsDir(cwd);
  return lock(dir, () => {
    const entry = read(dir, worktree);
    rmSync(file(dir, worktree));
    return entry;
  });
};

// land: step 4, from the checkout that holds the base branch. Each failed check is a LandError with its exit code.
export const EXIT = { conflict: 3, moved: 4, dirty: 5, missing: 6 };
class LandError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    Object.assign(this, { exitCode: EXIT[code], ...extra });
  }
}

const SHEET = /(?:^|\/)\.planning\/(?:pages\/.+|domain\/[^/]+)\.md$/;

// The checks of step 4, nothing written: the branch where the entry left it, its files (and the changelog it will
// fold into) clean in the base checkout, a clean merge onto `base` (the base branch, or in a dry run the commit the
// names before would leave), no duplicate id in a spec sheet of the merged tree (two works that took the same id), and
// a well-formed changelog fragment. Returns the merged tree.
const checkLanding = (entry, top, cl, base = `refs/heads/${entry.baseBranch}`) => {
  const head = tryGit(top, "rev-parse", `refs/heads/${entry.branch}`).stdout.trim();
  if (!head || !head.startsWith(entry.sha)) throw new LandError("moved", "branch moved since the entry");
  const files = cl.mode === "fragments" ? [...entry.files, cl.file] : entry.files;
  const dirty = files.length ? tryGit(top, "status", "--porcelain", "--", ...files).stdout.split(/\r?\n/).filter(Boolean) : [];
  if (dirty.length) throw new LandError("dirty", `dirty files in the base checkout: ${dirty.map((l) => l.slice(3)).join(", ")}`);
  const merge = tryGit(top, "merge-tree", "--write-tree", "--name-only", "--no-messages", base, `refs/heads/${entry.branch}`);
  const [tree, ...conflicts] = merge.stdout.split(/\r?\n/).filter(Boolean);
  if (merge.status === 1) throw new LandError("conflict", `conflicts: ${conflicts.join(", ")}`, { conflicts });
  if (merge.status !== 0) throw new Error(merge.stderr.trim() || "git merge-tree failed");
  const duplicates = entry.files
    .filter((f) => SHEET.test(f))
    .map((file) => ({ file, show: tryGit(top, "show", `${tree}:${file}`) }))
    .filter(({ show }) => show.status === 0) // deleted by the merge: nothing to check
    .map(({ file, show }) => ({ file, ids: checkSpec(show.stdout).duplicates }))
    .filter((d) => d.ids.length);
  if (duplicates.length) throw new LandError("conflict", `duplicate ids: ${duplicates.map((d) => `${d.file} ${d.ids.join(" ")}`).join(" · ")}`, { duplicates });
  const fragment = cl.mode === "file" ? null : tryGit(top, "show", `${tree}:${cl.fragment(entry.worktree)}`);
  if (fragment?.status === 0) fragmentEntries(fragment.stdout, cl.fragment(entry.worktree));
  return tree;
};

// Under `changelog: fragments`, after the squash: the worktree's fragment folded into changelog.md and deleted, both staged.
const foldFragment = (entry, top, cl) => {
  const fragment = cl.fragment(entry.worktree);
  if (cl.mode !== "fragments" || !existsSync(join(top, fragment))) return;
  const path = join(top, cl.file);
  const current = existsSync(path) ? readFileSync(path, "utf8") : readFileSync(TEMPLATE, "utf8");
  writeFileSync(path, foldEntries(current, fragmentEntries(readFileSync(join(top, fragment), "utf8"), fragment), today()));
  git(top, "add", "--", cl.file);
  git(top, "rm", "-q", "-f", "--", fragment);
};

// Before the squash: the files other sessions left dirty in the land commands' folders, with their content (null:
// deleted), so a land command that wrote one is refused and their edit put back.
const dirtyIn = (top, hooks) => {
  if (!hooks.length) return new Map();
  const out = tryGit(top, "status", "--porcelain", "-uall", "--no-renames", "--", ...hooks.map((h) => h.path)).stdout;
  return new Map(out.split(/\r?\n/).filter(Boolean).map((l) => l.slice(3).replace(/^"|"$/g, "")).map((f) => [f, existsSync(join(top, f)) ? readFileSync(join(top, f)) : null]));
};

// After the squash: each touched component's `land` command, in its folder, given the entry's files under it (from
// that folder); the files it prints (one per line, from its folder) are staged and pushed to `printed` (from the top).
const runLand = (entry, top, hooks, printed) => {
  for (const h of hooks) {
    const args = entry.files.filter((f) => f.startsWith(`${h.path}/`)).map((f) => ` "${f.slice(h.path.length + 1)}"`).join("");
    const out = execSync(h.command + args, { cwd: h.dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    const files = out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((f) => `${h.path}/${f.replace(/\\/g, "/")}`);
    printed.push(...files);
    if (files.length) git(top, "add", "-A", "--", ...files);
  }
};

const findEntry = (top, name) => list(top).find((e) => e.worktree === name) ?? list(top).find((e) => e.branch === name);

// The entries nothing will land: the branch gone, or its work already in its base branch (merged into it, or
// squash-landed: merging the branch leaves the base's tree as it is). A worktree folder gone is no reason: land works
// from the branch. Every status: a `landing` entry left by a dead session too (a live landing removes its own entry
// afterwards, gone or not).
export const prune = (cwd = process.cwd(), { dryRun = false } = {}) => {
  const top = git(cwd, "rev-parse", "--show-toplevel");
  const dir = landingsDir(top);
  const reasonOf = (e) => {
    const branch = `refs/heads/${e.branch}`;
    const base = `refs/heads/${e.baseBranch}`;
    if (tryGit(top, "rev-parse", "-q", "--verify", branch).status !== 0) return "branch gone";
    if (tryGit(top, "merge-base", "--is-ancestor", branch, base).status === 0) return "already in base";
    const merged = tryGit(top, "merge-tree", "--write-tree", base, branch);
    const baseTree = tryGit(top, "rev-parse", `${base}^{tree}`).stdout.trim();
    return merged.status === 0 && baseTree && merged.stdout.split(/\r?\n/)[0] === baseTree ? "already in base" : null;
  };
  const stale = () => list(top).map((e) => ({ worktree: e.worktree, branch: e.branch, reason: reasonOf(e) })).filter((r) => r.reason);
  if (dryRun) return stale(); // reads only: no wait on a landing that holds the lock
  return lock(dir, () => stale().map((r) => (rmSync(file(dir, r.worktree), { force: true }), r)));
};

// resync: from the base checkout, the worktree's branch brought up to its base branch and squashed again (rules-landing.md,
// Conflicts and Duplicate ids), git run in the worktree. A conflict leaves the worktree mid-merge: resolved and
// `git add`ed there, then resync again concludes it.
export const resync = async (name, { note, cwd = process.cwd() } = {}) => {
  const top = git(cwd, "rev-parse", "--show-toplevel");
  const entry = findEntry(top, name);
  if (!entry) throw new LandError("missing", `no landing entry for ${name}`);
  inBase(top, entry);
  const wt = entry.path;
  if (!existsSync(wt)) throw new Error(`the worktree ${wt} is gone`);
  const base = `refs/heads/${entry.baseBranch}`;
  const lines = (out) => out.split(/\r?\n/).filter(Boolean);
  const unmerged = () => lines(git(wt, "diff", "--name-only", "--diff-filter=U"));
  const contains = () => tryGit(wt, "merge-base", "--is-ancestor", base, "HEAD").status === 0;
  const rev = (r) => tryGit(wt, "rev-parse", "-q", "--verify", r);
  // The ids and files spec-check --renumber logged: the Spec: line's renames, and the only edits staged here.
  const log = join(git(wt, "rev-parse", "--absolute-git-dir"), "selo-renumbered.json");
  const renumbers = existsSync(log) ? JSON.parse(readFileSync(log, "utf8")) : [];
  const written = new Set(renumbers.flatMap((r) => r.files ?? []));
  const merging = rev("MERGE_HEAD").status === 0;
  // The branch must be the registered one: at the entry's sha, or a merge concluded on top of it.
  const isSha = (r) => rev(r).stdout.trim().startsWith(entry.sha);
  if (!isSha("HEAD") && !(!merging && rev("HEAD^2").status === 0 && isSha("HEAD^1"))) throw new LandError("moved", `${entry.branch} moved since the entry: the worktree session squashes and registers again`);
  if (merging) {
    const files = unmerged();
    if (files.length) throw new LandError("conflict", `unresolved conflicts: ${files.join(", ")}`, { conflicts: files });
  }
  // Other tracked edits in the worktree are not this landing's: never swept into the squash.
  const dirty = [...lines(git(wt, "diff", "--name-only")), ...(merging ? [] : lines(git(wt, "diff", "--cached", "--name-only")))].filter((f) => !written.has(f));
  if (dirty.length) throw new LandError("dirty", `dirty files in the worktree: ${[...new Set(dirty)].join(", ")}`);
  if (merging) git(wt, "commit", "--no-edit");
  else if (!contains()) {
    const merge = tryGit(wt, "merge", "--no-edit", base);
    if (merge.status !== 0) {
      const files = unmerged();
      if (files.length) throw new LandError("conflict", `conflicts: ${files.join(", ")}`, { conflicts: files });
      throw new Error(merge.stderr.trim() || merge.stdout.trim() || "git merge failed");
    }
  }
  // step 3's reset --soft onto a base the branch does not contain would silently revert the other work
  if (!contains()) throw new Error(`${entry.branch} does not contain ${entry.baseBranch}`);
  // The renamed ids, one map per sheet (a later run chains on an earlier one).
  const maps = {};
  for (const { slug, from, to } of renumbers) {
    const map = (maps[slug] ??= {});
    const chained = Object.keys(map).filter((k) => map[k] === from);
    for (const k of chained) map[k] = to;
    if (!chained.length) map[from] = to;
  }
  const body = Object.entries(maps).reduce((text, [slug, map]) => text.split("\n").map((l) => (/^\s*Spec:/.test(l) ? renumberLine(l, map, slug) : l)).join("\n"), entry.body ?? "");
  const message = [body, note].filter(Boolean).join("\n\n");
  const toStage = [...written].filter((f) => existsSync(join(wt, f)));
  if (toStage.length) git(wt, "add", "--", ...toStage);
  git(wt, "reset", "--soft", base);
  git(wt, "commit", "-m", entry.subject, ...(message ? ["-m", message] : []));
  rmSync(log, { force: true });
  return add(wt, { base: entry.baseBranch });
};

// The worktree and its branch removed after the landing, never forced; kept, with the reason, when a session still
// runs there, its lock is not provably stale, or git refuses.
const removeWorktree = (entry, top, home) => {
  if (!existsSync(entry.path)) {
    // the folder already gone: git forgets the worktree, then the branch goes
    tryGit(top, "worktree", "prune");
    const br = tryGit(top, "branch", "-D", entry.branch);
    return br.status === 0 ? "removed: branch (worktree folder already gone)" : `branch kept: ${br.stderr.trim()}`;
  }
  let real = entry.path;
  try {
    real = realpathSync.native(entry.path);
  } catch {
    // gone from disk: git still lists it
  }
  const live = liveSession(normalize(real), home);
  if (live) return `kept: live session (${live})`;
  try {
    const unlock = worktreeUnlock(entry.path, { cwd: top, home });
    if (unlock.message.startsWith("kept:")) return unlock.message;
  } catch (e) {
    return `kept: ${e.message}`;
  }
  const rm = tryGit(top, "worktree", "remove", entry.path);
  if (rm.status !== 0) return `kept: ${rm.stderr.trim()}`;
  const br = tryGit(top, "branch", "-D", entry.branch);
  return br.status === 0 ? "removed: worktree and branch" : `worktree removed, branch kept: ${br.stderr.trim()}`;
};

// `chain` (a dry run of several names): per base branch, the commit the names checked before would leave.
export const landOne = async (name, { yes = false, cwd = process.cwd(), home = process.env.SELO_CLAUDE_HOME || join(homedir(), ".claude"), chain = {} } = {}) => {
  const top = git(cwd, "rev-parse", "--show-toplevel");
  const entry = findEntry(top, name);
  if (!entry) throw new LandError("missing", `no landing entry for ${name}`);
  inBase(top, entry);
  name = entry.worktree;
  const cl = changelogOf(top, cwd);
  const hooks = landHooks(entry, cl);
  const plan = { worktree: name, branch: entry.branch, sha: entry.sha, subject: entry.subject, body: entry.body, files: entry.files, land: hooks.map((h) => h.name) };
  if (!yes) {
    const base = chain[entry.baseBranch] ?? `refs/heads/${entry.baseBranch}`;
    const tree = checkLanding(entry, top, cl, base);
    // shortcut: the chained tree leaves the fragment unfolded; folding never conflicts, so the next checks hold.
    chain[entry.baseBranch] = git(top, "-c", "user.name=selo", "-c", "user.email=selo@localhost", "commit-tree", tree, "-p", base, "-p", `refs/heads/${entry.branch}`, "-m", `dry run: ${name}`);
    return { ...plan, action: "would land", checks: "ok" };
  }
  await setLanding(name, top);
  const candidates = cl.mode === "fragments" ? [...entry.files, cl.file] : entry.files;
  const stagedOfEntry = () => {
    const staged = new Set(tryGit(top, "diff", "--cached", "--name-only", "--no-renames").stdout.split(/\r?\n/).filter(Boolean));
    return [...new Set(candidates)].filter((f) => staged.has(f));
  };
  // The checks, the squash and the commit in one lock, so no other landing moves the base between them. Only the
  // entry's files the squash staged are committed: a file deleted on both sides is not, and `--only` would refuse it.
  // On a failure, only those files go back to HEAD: other sessions' staged and unstaged changes in this shared
  // checkout stay as they were.
  // shortcut: a holder past the lock's stale time (a pre-commit hook over 10 min) can be stolen from; lengthen it if one bites.
  const squash = () => {
    try {
      checkLanding(entry, top, cl);
    } catch (e) {
      return e;
    }
    const before = dirtyIn(top, hooks);
    const printed = [];
    try {
      git(top, "merge", "--squash", `refs/heads/${entry.branch}`);
      foldFragment(entry, top, cl);
      runLand(entry, top, hooks, printed);
      candidates.push(...printed);
      const clash = printed.filter((f) => before.has(f));
      if (clash.length) throw new LandError("dirty", `dirty files in the base checkout that a land command wrote: ${clash.join(", ")}`);
      const files = stagedOfEntry();
      if (!files.length) throw new Error("the squash staged none of the entry's files");
      git(top, "commit", "--only", "-m", entry.subject, ...(entry.body ? ["-m", entry.body] : []), "--", ...files);
      return null;
    } catch (e) {
      candidates.push(...printed);
      const files = stagedOfEntry();
      if (files.length) tryGit(top, "restore", "--source=HEAD", "--staged", "--worktree", "--", ...files);
      // The fold may have failed between writing changelog.md and staging it: both files back to HEAD, staged or not
      // (the dirty check proved them clean before, so nothing of another session's is lost).
      if (cl.mode === "fragments")
        for (const f of [cl.file, cl.fragment(name)]) {
          if (tryGit(top, "cat-file", "-e", `HEAD:${f}`).status === 0) tryGit(top, "restore", "--source=HEAD", "--staged", "--worktree", "--", f);
          else tryGit(top, "rm", "-q", "-f", "--cached", "--ignore-unmatch", "--", f), rmSync(join(top, f), { force: true });
        }
      // Another session's edit a land command wrote over: their content back (unstaged).
      // shortcut: a land command that fails after writing leaves its writes; its contract is to write nothing on failure.
      for (const f of printed.filter((p) => before.has(p))) {
        const content = before.get(f);
        if (content === null) rmSync(join(top, f), { force: true });
        else writeFileSync(join(top, f), content);
      }
      return e instanceof LandError ? e : new Error(e.stderr?.toString().trim() || e.message);
    }
  };
  const error = await lock(landingsDir(top), squash);
  if (error) {
    await fail(name, error.message, top);
    throw error;
  }
  const commit = git(top, "rev-parse", "--short", "HEAD");
  await remove(name, top).catch(() => {}); // already pruned by another session: landed all the same
  return { ...plan, action: "landed", checks: "ok", commit, worktreeRemoval: removeWorktree(entry, top, home) };
};

// Several names land in order, after `prune`; the first failure stops the rest. A name prune removed (a dry run: would
// remove) is reported `pruned` and the train goes on. Results so far, the pruned entries, and the failure's exit code.
export const land = async (names, options = {}) => {
  const results = [];
  let pruned = [];
  try {
    pruned = await prune(options.cwd, { dryRun: !options.yes });
  } catch (e) {
    process.stderr.write(`landing: prune skipped: ${e.message}\n`); // a stale entry is only noise: land anyway
  }
  const chain = {};
  for (const name of names) {
    const gone = pruned.find((p) => p.worktree === name || p.branch === name);
    if (gone) {
      results.push({ worktree: gone.worktree, action: "pruned", reason: gone.reason });
      continue;
    }
    try {
      results.push(await landOne(name, { ...options, chain }));
    } catch (e) {
      results.push({ worktree: name, action: "failed", reason: e.stderr?.toString().trim() || e.message, ...(e.conflicts && { conflicts: e.conflicts }), ...(e.duplicates && { duplicates: e.duplicates }) });
      return { results, pruned, exitCode: e.exitCode ?? 1 };
    }
  }
  return { results, pruned, exitCode: 0 };
};

const usage = () => {
  process.stderr.write("usage: node landing.mjs add {worktree path} --base {baseBranch} [--blueprint {path}] [--changelog {line}] [--review \"{kind} — {reason}\" [--review-point {text}]…] | list | show {worktree} | landing {worktree} | remove {worktree} | fail {worktree} {reason} | prune | resync {worktree} [--note {text}] | land {worktree}… [--yes]\n");
  process.exit(2);
};

// The footer's Review line without its "Review: ", `{kind}[ — {reason}]`, the dash read as selo-feed's footer.mjs reads it.
const REVIEW = /^(none|functional|code|functional\+code|plan)(?:\s+[—–-]\s*(.*?))?\s*$/;

const options = (args) => {
  const o = {};
  const points = [];
  for (let i = 0; i < args.length; i += 2) {
    const key = { "--base": "base", "--blueprint": "blueprint", "--changelog": "changelog", "--review": "review", "--review-point": "point" }[args[i]];
    if (!key || args[i + 1] === undefined) usage();
    if (key === "point") points.push(args[i + 1]);
    else o[key] = args[i + 1];
  }
  if (!o.base || (points.length && !o.review)) usage();
  if (o.review) {
    const m = REVIEW.exec(o.review.trim());
    if (!m) usage();
    o.review = { kind: m[1], reason: m[2]?.trim() || null, points };
  }
  return o;
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, arg, ...rest] = process.argv.slice(2);
  if (command === "land") {
    const names = [arg, ...rest].filter((a) => a && a !== "--yes");
    if (!names.length || names.some((n) => n.startsWith("-"))) usage();
    const yes = rest.includes("--yes") || arg === "--yes";
    const { results, pruned, exitCode } = await land(names, { yes });
    for (const p of pruned) process.stderr.write(`landing: ${yes ? "pruned" : "would prune"} ${p.worktree} (${p.reason})\n`);
    process.stdout.write(JSON.stringify(results, null, 2) + "\n");
    if (exitCode) process.stderr.write(`landing: ${results.at(-1).worktree}: ${results.at(-1).reason}\n`);
    process.exit(exitCode);
  }
  if (command === "resync") {
    const note = rest[0] === "--note" && rest.length === 2 ? rest[1] : null;
    if (!arg || arg.startsWith("-") || (rest.length && note === null)) usage();
    try {
      process.stdout.write(JSON.stringify(await resync(arg, { note }), null, 2) + "\n");
    } catch (e) {
      if (e.conflicts) process.stdout.write(JSON.stringify({ worktree: arg, action: "conflict", conflicts: e.conflicts }, null, 2) + "\n");
      process.stderr.write(`landing: ${e.stderr?.toString().trim() || e.message}\n`);
      process.exit(e.exitCode ?? 1);
    }
    process.exit(0);
  }
  if (command === "show") {
    if (!arg || rest.length) usage();
    const entries = list();
    const entry = entries.find((e) => e.worktree === arg);
    if (!entry) {
      const names = entries.map((e) => `${e.worktree} (${e.status})`);
      process.stderr.write(`landing: no landing entry for ${arg}; entries: ${names.join(", ") || "none"}\n`);
      process.exit(EXIT.missing);
    }
    process.stdout.write(JSON.stringify(entry, null, 2) + "\n");
    process.exit(0);
  }
  const run = {
    add: () => arg && add(arg, options(rest)),
    list: () => !arg && list(),
    prune: () => !arg && prune(),
    landing: () => arg && !rest.length && setLanding(arg),
    remove: () => arg && !rest.length && remove(arg),
    fail: () => arg && rest.length === 1 && fail(arg, rest[0]),
  }[command];
  if (!run) usage();
  try {
    const result = await run();
    if (!result) usage();
    process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  } catch (e) {
    process.stderr.write(`landing: ${e.stderr?.toString().trim() || e.message}\n`);
    process.exit(1);
  }
}
