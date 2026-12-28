#!/usr/bin/env node
// The landing queue (rules-landing.md, Who lands): a worktree that squashed its work registers it, a session
// in the base checkout lands it. {git-common-dir}/selo/landings/{worktree name}.json, one per worktree, shared by every
// worktree, never versioned; each read-modify-write, and land's merge and commit, under withLock on that folder.
// Selo Ops reads the entries.
//   add {worktree path} --base {baseBranch} [--blueprint {path}] [--changelog {line}]
//       the entry from the worktree's HEAD (the squashed commit), status ready; overwrites the worktree's entry,
//       keeping its blueprint and changelog when the flag is absent (a re-squash registers again with no flag);
//       under the manifest's `changelog: fragments | fragments-keep`, the changelog is the entries of the worktree's
//       fragment (.planning/changelog.d/{worktree}.md) at HEAD when it has one; refused on the checkout of the base branch
//   finish {worktree path} [--message {file}] [--blueprint {path}] [--changelog {line}]  the end of a work, from its
//       worktree: the base branch merged when it moved, the blueprint's delta checked, the branch squashed under the
//       message (the file's first line the subject, the rest the body) and registered as `add` does; never lands. It
//       squashes only once nothing is left to do; else it prints what is, and is run again after: exit 7 (`todo`), the
//       `suites` the merge made due (the `test` and `build` of the work's components it changed, the `build` of those a
//       contract ties to what it changed), the `delta` still to apply (spec-check --merge's report;
//       `ok` false: a line in conflict or missing), `message: missing`; exit 3, the merge's `conflicts` (the worktree left
//       mid-merge, to resolve and `git add`) or `duplicates`; exit 5, `files` not committed; exit 1, the main checkout,
//       a detached project (two commits: by hand), a message whose `Spec:` line is absent, pending or cites an unknown
//       id, a malformed fragment. It holds no memory: a suite owed is the caller's to run before the second call
//   companion {worktree path}  a detached project's: the companion's worktree at {worktree}/.selo, on the worktree's
//       branch, added from the base checkout's .selo/ (from a worktree's session too); already there: said
//   home {vault} {folder} [--existing]  setup detached's record of a project's home in the person's vault (`project`
//       BR-37): `{vault}/Artefacts/{folder}` made (a git checkout's top, a valid folder name, absent there; --existing:
//       already there with its selo.yaml, the same project on another machine) and recorded in the project's git folder
//       (`{git-common-dir}/selo/home.json`); another home already recorded: refused
//   folder {companion path} {name}  setup detached's check of a project's folder of a shared companion (`project`
//       BR-28): a valid name, free in that clone; taken (a branch under {name}/, or {name}/ on a branch): exit 1, where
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
//       note appended; the files it wrote staged) and registers it again as `add` does. After a build that failed at
//       its landing (`buildFailed`), the fix `git add`ed in the worktree joins the work's commit first
//       (a new file in a component to build, not added: exit 5). A freed worktree's folder still there is made again,
//       unless it holds a file neither git nor its ignore rules know: exit 5
//   free {worktree}           the test queue (rules-under-test.md): its worktree and, detached, its
//       companion's removed, both branches kept, the entry's `freedAt` set, so the main checkout can take the branch.
//       Never forced: a file not committed (exit 5, `files`), a branch moved since its entry (4), a merge under way, a
//       live run or session, a lock not provably stale (1, the reason). Already freed: said
//   restore {worktree}        that worktree made again, at the same path on the same branch, with its companion's
//   test {worktree}           from the main checkout on the base branch: the branch itself taken there (its worktree
//       freed first), a `.selo/` clone on the companion's branch with it, the vault's worktree at `.selo/` when the
//       branch holds selo work or `.planning/` lies in the home (the vault itself never changes branch); then updated:
//       the base merged, squashed again onto it, registered again. A conflict: exit 3, the checkout left mid-merge on
//       the branch; resolved and `git add`ed there, `test` again concludes. Files not committed: exit 5, nothing
//       changed, but those Selo Ops writes itself (CARRIED), carried along unless the branch holds another version
//   untest {worktree} [--abort]  the main checkout put back on the base branch, the branch and its entry kept; an update
//       under way: exit 3, or with --abort undone (the branch back at its entry's commit)
//       With `fixed_ports: true`, `test` takes the app's one instance for the branch, or a place behind the browser tests
//       (the result's `instance`: `holds`, or `waiting` with its `rank`), and `untest` leaves it (instance.mjs);
//       inside a session, `untest` is refused while the branch's app runs and that session did not start it
//       These four print the entry and an `action`; a refusal, `{worktree, action, reason, files?, conflicts?}`
//   `add` and `resync` run in the main checkout on a registered branch keep the entry's worktree, path, rank and
//       message: the commits made on top are squashed under it, their `Spec:` ids joined (joinSpecs); `workSha`, as
//       after any `resync`: the commit the work's own session registered, which the new one rewrites
//   land {worktree}… [--yes]  step 4, run from the checkout of the base branch, each name (a worktree, or its branch)
//       in order, stopping at the first failure; `prune` first (without --yes: what it would prune, on stderr).
//       Checks: the entry exists, its branch is still at its sha, its files (and, under `changelog: fragments`,
//       changelog.md) are clean in this checkout, `git merge-tree --write-tree` is clean, no spec sheet of the merged
//       tree (`.planning/pages/**`, `.planning/domain/*`) among its files holds a duplicate id, and its changelog
//       fragment, if any, holds entry lines only. Without --yes: prints what would land, writes nothing; each name is
//       checked against the tree the names before it would leave (commit objects only, no ref moved). With --yes:
//       status landing, a failed check `fail`s the entry; then `merge --squash`, under `changelog: fragments` the
//       fragment folded into changelog.md (under today's heading) and deleted, each touched component's `land` command
//       (read from the base checkout before the squash) run in its folder with the entry's files under it as arguments
//       (the files it prints staged; one another session had dirty before: exit 5, their content put back), and
//       `commit --only` of the entry's files it staged (and changelog.md, and the land commands' files), with the
//       entry's message, checks included in one lock (a failed merge or commit: those staged files restored from HEAD,
//       nothing else touched), the entry removed, the worktree unlocked
//       (worktree-unlock.mjs) and removed, its branch deleted; a worktree with a live session, a lock kept or a refused
//       remove is kept, said, not an error.
//       The build check (`project` BR-79): when the base branch is no longer the commit the work was last built on
//       (the entry's `builtOn`), after the checks and before the lock, the branch is resynced (as `resync`) and the
//       `build` of each component it touches, and of those that consume the contract (`handoff`) of one, runs in its
//       worktree, its packages brought first when they are behind (packages.mjs: the base checkout's copied and the
//       project's own install scripts run, else `npm install`), then its `prepare` run, a tracked file one of them rewrites put back; a
//       tracked edit in the worktree, or an untracked file in a component to build: exit 5; a base that moved meanwhile: again. The result
//       names them (`build`) and those with no build command (`noBuild`). A failure: the entry failed, the compiler's
//       error its reason, `compile` {component, command, output} in the result, nothing landed of it, and the train goes
//       on, a name whose branch holds the failed work's commit `skipped`; exit 8
//       Prints a JSON array, one result per name tried; exit 3 conflict (duplicate ids included), 4 branch moved,
//       5 dirty files, 6 missing entry, 1 any other error (a malformed fragment included).
// A detached project (rules-detached.md): the worktree's companion (`{worktree}/.selo`, on the same branch)
// is squashed too; `add` records its commit as the entry's `companion` ({branch, sha, subject, body, files}, null
// when its branch adds nothing) and reads the fragment from it; `resync` merges both branches before squashing either;
// `land` checks both, commits the project's squash, then the companion's in the base checkout's `.selo/` with a last
// line `Code: {the project's commit}` (the project's body dropped when it is in selo's format: `teamBody`), and removes
// the companion's worktree and branch with the project's; a companion commit failing after the project's keeps that
// commit on the entry (`landedCode`), and the next `land` lands the companion alone; `prune` keeps an entry whose
// companion's work is not landed yet. A home in the vault (`project` BR-37): the vault is the companion, its worktrees'
// branches `{folder}/{branch}` (companionBranchOf), and `land` refuses (exit 3, nothing landed) a vault on no branch or
// mid-merge, mid-rebase or mid-cherry-pick. Under `planning: project` (`project` BR-41), the changelog and its fragments
// are the project's: `add` reads the fragment from the project's branch, `land` folds it and keeps the project's body
// (its `Spec:` line) as written. `companion` reuses an existing companion branch only when it adds nothing (or
// the project's branch adds something too), and forgets stale companion worktree records first.
// Prints the entry (list: the array) as JSON; exit 1 on an unknown worktree or a git error, 2 on bad arguments.
import { execFileSync, execSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, posix, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { keptFromSession, leaveBranch, placeBranch } from "./instance.mjs";
import { companionBranchOf, findRoot, headBranch, HOME_RECORD, homeRecord, MANIFEST_FILE, readManifest, SELO_HOME, VAULT_DIR } from "./manifest.mjs";
import { isBehind, keepPackages, packagesDir, projectScripts, reusePackages } from "./packages.mjs";
import { run as runQuiet } from "./quiet.mjs";
import { isLive, normRoot, readSlots, seloDir, withLock } from "./slots.mjs";
import { checkSpec, parseBlueprint, renumberLine, specPath } from "./spec-check.mjs";
import { liveSession, normalize, worktreeUnlock } from "./worktree-unlock.mjs";

const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const tryGit = (cwd, ...args) => spawnSync("git", args, { cwd, encoding: "utf8" });

const claudeHome = () => process.env.SELO_CLAUDE_HOME || join(homedir(), ".claude");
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
// with the components that have a `land` command (`path` from the top, `dir` absolute). A detached project (rules-detached.md):
// the project's repository holds no changelog (mode `file`, no fragment); `companion` is its selo
// home's repository (`top` the clone's, `base` its base branch), holding the changelog and the fragments under the
// project's folder of a shared companion (`project` BR-28), else at its top.
const changelogOf = (top, cwd) => {
  const root = findRoot(cwd);
  const at = (p) => [relative(top, root ?? top).replace(/\\/g, "/"), p].filter(Boolean).join("/");
  const manifest = root ? readManifest(root) : null;
  const land = (manifest?.components ?? []).filter((c) => c.commands.land).map((c) => ({ name: c.name, path: at(c.path), dir: join(root, c.path), command: c.commands.land }));
  const mode = manifest?.changelog ?? "file";
  if (manifest?.detached) {
    const pre = manifest.folder ? `${manifest.folder}/` : "";
    const companion = { top: manifest.companion, base: manifest.companionBranch, vault: manifest.vault, branch: (b) => companionBranchOf(manifest, b), mode, file: `${pre}.planning/changelog.md`, fragment: (worktree) => `${pre}.planning/changelog.d/${worktree}.md`, land: [] };
    // `planning: project` (`project` BR-41): the changelog and its fragments are the project's, the companion holds none.
    if (manifest.planning === manifest.root) return { mode, file: at(".planning/changelog.md"), fragment: (worktree) => at(`.planning/changelog.d/${worktree}.md`), land, planning: true, companion: { ...companion, mode: "file", file: null, fragment: () => null } };
    return { mode: "file", file: null, fragment: () => null, land, companion };
  }
  return { mode, file: at(".planning/changelog.md"), fragment: (worktree) => at(`.planning/changelog.d/${worktree}.md`), land, companion: null };
};

// A side of the landing: the project's repository, or a detached project's companion (its entry's `companion`,
// with the companion's base branch, `cl.companion.base`, and the entry's worktree name).
const companionEntry = (entry, cl) => entry.companion && { ...entry.companion, baseBranch: cl.companion?.base ?? entry.baseBranch, worktree: entry.worktree };

// The `land` commands of the components the entry's files touch.
const landHooks = (entry, cl) => cl.land.filter((h) => entry.files.some((f) => f.startsWith(`${h.path}/`)));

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

export const add = (path, options) => {
  const top = git(path, "rev-parse", "--show-toplevel");
  // The main checkout on a registered worktree's branch (under test): the entry stays its worktree's.
  const kept = isMain(top) ? list(top).find((e) => e.branch === headBranch(top) && isElsewhere(e, top)) : null;
  if (kept) settle(top, kept, changelogOf(top, path));
  return register(path, top, options, kept);
};

// Registered from a worktree, not from the checkout `top` itself.
const isElsewhere = (entry, top) => entry.path !== normRoot(top);

// `kept`: the entry the main checkout keeps; `work`: the one whose commit this one rewrites (`workSha`).
const register = (path, top, { base, blueprint, changelog, keep = {} }, kept = null, work = kept) => {
  const branch = git(top, "branch", "--show-current");
  if (!branch) throw new Error(`${path} has no branch checked out`);
  if (branch === base) throw new Error(`${top} is the checkout of ${base}: register a worktree's branch`);
  const dir = landingsDir(top);
  const entry = {
    worktree: kept?.worktree ?? basename(top),
    path: kept?.path ?? normRoot(top),
    branch,
    baseBranch: base,
    sha: git(top, "rev-parse", "--short", "HEAD"),
    subject: git(top, "log", "-1", "--format=%s"),
    body: git(top, "log", "-1", "--format=%b"),
    // refs/heads: a remote or tag named like the base branch makes the bare name ambiguous.
    files: git(top, "diff", "--name-only", "--no-renames", `refs/heads/${base}...HEAD`).split(/\r?\n/).filter(Boolean),
    readyAt: kept?.readyAt ?? new Date().toISOString(),
    status: "ready",
    reason: null,
    // The base commit the work was last built on: its own session's word; a rewritten commit was built by nobody.
    builtOn: work ? (work.builtOn ?? null) : git(top, "merge-base", `refs/heads/${base}`, "HEAD"),
    ...keep,
    ...(kept?.freedAt && { freedAt: kept.freedAt }),
    ...(work && { workSha: work.workSha ?? work.sha }),
  };
  const cl = changelogOf(top, path);
  // A detached project: the companion's worktree, on the same branch, squashed too; null when its branch adds nothing.
  let companion = null;
  if (kept && cl.companion && !companionHere(top, cl)) companion = kept.companion ?? null; // the vault itself: untouched
  else if (cl.companion) {
    const ctop = cl.companion.top;
    const cbranch = git(ctop, "branch", "--show-current");
    if (cbranch !== cl.companion.branch(branch)) throw new Error(`the companion worktree ${normRoot(ctop)} is on ${cbranch || "a detached HEAD"}, not ${cl.companion.branch(branch)}`);
    const files = git(ctop, "diff", "--name-only", "--no-renames", `refs/heads/${cl.companion.base}...HEAD`).split(/\r?\n/).filter(Boolean);
    if (files.length) companion = { branch: cbranch, sha: git(ctop, "rev-parse", "--short", "HEAD"), subject: git(ctop, "log", "-1", "--format=%s"), body: git(ctop, "log", "-1", "--format=%b"), files };
  }
  const side = cl.companion && !cl.planning ? { top: cl.companion.top, cl: cl.companion } : { top, cl };
  const fragment = side.cl.mode === "file" ? null : tryGit(side.top, "show", `HEAD:${side.cl.fragment(entry.worktree)}`);
  const fromFragment = fragment?.status === 0 ? fragmentEntries(fragment.stdout, side.cl.fragment(entry.worktree)).join("\n") : null;
  return lock(dir, () => {
    const old = existsSync(file(dir, entry.worktree)) ? read(dir, entry.worktree) : {};
    // The review asked for this very commit stays; a new commit asks its own.
    const isSame = old.sha === entry.sha;
    const review = isSame && old.review !== undefined ? { review: old.review } : {};
    // Registered again by its session, the commit a landing rewrote, or a work that did not compile there, is no better
    // built: the next landing builds it.
    const unbuilt = !work && (old.buildFailed || (isSame && old.workSha)) ? { builtOn: old.builtOn ?? null, ...(old.buildFailed && { buildFailed: true }), ...(isSame && old.workSha && { workSha: old.workSha }) } : {};
    return write(dir, { ...entry, ...review, ...unbuilt, ...(cl.companion && { companion }), changelog: fromFragment ?? changelog ?? old.changelog ?? null, blueprint: blueprint ?? old.blueprint ?? null });
  });
};

// A detached project's selo worktree: the companion's worktree at `{worktree}/.selo`, on the branch of the project's
// worktree (in the vault, `{folder}/{branch}`: companionBranchOf), made from the companion's base branch, `{folder}/{baseBranch}` in a shared companion, or the existing
// branch of that name), added from the base checkout's `.selo/`. From a worktree's session too: the script runs the
// git command a worktree's isolation refuses typed (`git -C {checkout}`). Already there: said, nothing done.
export const companion = (path) => {
  const top = git(path, "rev-parse", "--show-toplevel");
  const branch = git(top, "branch", "--show-current");
  if (!branch) throw new Error(`${path} has no branch checked out`);
  const main = join(dirname(git(top, "rev-parse", "--path-format=absolute", "--git-common-dir")), relative(top, resolve(path)));
  const manifest = findRoot(main) === resolve(main) ? readManifest(main) : null;
  if (!manifest?.detached) throw new Error(`${normRoot(main)} is no detached project (no ${SELO_HOME}/selo.yaml, nor a project's folder in ${SELO_HOME}/, nor a home in a vault)`);
  const home = manifest.companion;
  const target = join(resolve(path), SELO_HOME);
  if (resolve(target) === resolve(home)) throw new Error(`${normRoot(main)} is the base checkout: its companion is ${SELO_HOME} itself`);
  return addCompanion(manifest, top, target, branch);
};

// `reuse`: a registered branch, whose companion branch is its own work whatever the project's branch adds.
const addCompanion = (manifest, top, target, branch, { reuse = false } = {}) => {
  const home = manifest.companion;
  const cbranch = companionBranchOf(manifest, branch);
  if (existsSync(target)) return { path: normRoot(target), branch: cbranch, action: "exists" };
  const base = manifest.companionBranch;
  if (!base) throw new Error(`the vault ${normRoot(home)} is on no branch (a rebase or a detached HEAD): put it back on its branch first`);
  // A companion worktree whose folder went with a project's worktree removed outside selo: its record forgotten, so
  // its branch can be checked out again.
  tryGit(home, "worktree", "prune");
  const known = tryGit(home, "rev-parse", "-q", "--verify", `refs/heads/${cbranch}`).status === 0;
  // An old companion branch of the same name holds selo work of an earlier work: reused only when it adds nothing, or
  // when the project's branch adds something too (the same work, its companion worktree made again).
  const ahead = (cwd, b) => Number(tryGit(cwd, "rev-list", "--count", `refs/heads/${base}..refs/heads/${b}`).stdout.trim() || 0);
  if (!reuse && known && ahead(home, cbranch) > 0 && ahead(top, branch) === 0)
    throw new Error(`the companion's branch ${cbranch} already holds ${ahead(home, cbranch)} commit(s) beyond ${base}, an earlier work's selo files: land or delete it (\`git -C ${normRoot(home)} branch -D ${cbranch}\`, from the base checkout, once checked), or name this worktree otherwise`);
  git(home, "worktree", "add", "-q", target, ...(known ? [cbranch] : ["-b", cbranch, `refs/heads/${base}`]));
  return { path: normRoot(target), branch: cbranch, action: known ? "added on its branch" : "added" };
};

// A project's folder of a shared companion (`project` BR-28), checked in its clone `top` before setup makes it: one
// git branch segment (no `/`, not starting with `.`), and free: taken when the clone knows a branch under
// `{folder}/` or named `{folder}` (its own or a remote's) or a branch holding `{folder}` at its top, the refusal naming where. With no
// branch at all (a `git init`, its remote added later), nothing to compare: free.
const checkName = (top, name) => {
  if (!/^[^/.\\][^/\\]*$/.test(name) || tryGit(top, "check-ref-format", "--branch", `${name}/main`).status !== 0)
    throw new Error(`${name} is no folder name: one git branch segment, no \`/\`, not starting with \`.\``);
};

// The repository's branches (its own and its remotes'), and the first named `name` or under `{name}/`: a branch named
// the folder itself (`main`) makes git refuse `{folder}/…` beside it (a ref directory/file conflict).
const branchRefs = (top) =>
  git(top, "for-each-ref", "--format=%(refname)%09%(symref)", "refs/heads", "refs/remotes")
    .split(/\r?\n/)
    .map((l) => l.split("\t"))
    .filter(([ref, symref]) => ref && !symref)
    .map(([ref]) => ref);
const shortRef = (ref) => ref.replace(/^refs\/(?:heads|remotes)\//, "");
const branchUnder = (refs, name) => refs.find((ref) => {
  const own = shortRef(ref.replace(/^refs\/remotes\/[^/]+\//, "refs/heads/"));
  return own === name || own.startsWith(`${name}/`);
});

export const folder = (top, name) => {
  checkName(top, name);
  const refs = branchRefs(top);
  const short = shortRef;
  const under = branchUnder(refs, name);
  const holding = under ? null : refs.find((ref) => tryGit(top, "cat-file", "-e", `${ref}:${name}`).status === 0);
  if (under || holding)
    throw new Error(`the folder ${name} is taken in ${normRoot(top)}: ${under ? `branch ${short(under)}` : `${name}/ on branch ${short(holding)}`}; name another`);
  return { folder: name, action: "free" };
};

// A project's selo home in the person's vault (`project` BR-37), recorded from the project's checkout `cwd`: `vault` a
// git checkout's top, `name` one branch segment (it names the vault branches of the project's worktrees), the folder
// `{vault}/Artefacts/{name}` absent and made (`existing`: present with its `selo.yaml`, the project's home cloned
// with the vault on another machine), then `{git-common-dir}/selo/home.json`. The same record again: said.
export const recordHome = (cwd, vault, name, { existing = false } = {}) => {
  const top = git(cwd, "rev-parse", "--show-toplevel");
  const vtop = tryGit(vault, "rev-parse", "--show-toplevel");
  const real = (p) => realpathSync.native(p).toLowerCase();
  if (!existsSync(vault) || vtop.status !== 0 || real(vtop.stdout.trim()) !== real(vault)) throw new Error(`${normRoot(resolve(vault))} is no git checkout's top: the vault is a clone of its repository`);
  checkName(vault, name);
  const home = join(resolve(vault), VAULT_DIR, name);
  const record = { vault: normRoot(resolve(vault)), folder: name };
  const old = homeRecord(top);
  if (old && (normRoot(old.vault) !== record.vault || old.folder !== name)) throw new Error(`${normRoot(top)} already records its home in ${normRoot(join(old.vault, VAULT_DIR, old.folder))}`);
  if (old) return { ...record, home: normRoot(home), action: "exists" };
  if (existing && !existsSync(join(home, MANIFEST_FILE))) throw new Error(`${normRoot(home)} holds no ${MANIFEST_FILE}: no project's home to record`);
  if (!existing && existsSync(home)) throw new Error(`the folder ${VAULT_DIR}/${name} is taken in ${record.vault}: name another`);
  // The folder names its worktrees' vault branches, `{name}/{branch}`: a vault branch named it or under it is taken.
  const taken = existing ? null : branchUnder(branchRefs(vault), name);
  if (taken) throw new Error(`the folder ${name} is taken in ${record.vault}: branch ${shortRef(taken)}; name another`);
  mkdirSync(home, { recursive: true });
  const path = join(git(top, "rev-parse", "--path-format=absolute", "--git-common-dir"), ...HOME_RECORD);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(record, null, 2) + "\n");
  return { ...record, home: normRoot(home), action: existing ? "recorded" : "made" };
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
export const EXIT = { conflict: 3, moved: 4, dirty: 5, missing: 6, todo: 7, build: 8 };
class LandError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    Object.assign(this, { exitCode: EXIT[code], ...extra });
  }
}

// ---- The test queue (rules-under-test.md): a registered branch tested in the main checkout ----

const lines = (out) => out.split(/\r?\n/).filter(Boolean);
const isMain = (top) => normalize(git(top, "rev-parse", "--absolute-git-dir")) === normalize(git(top, "rev-parse", "--path-format=absolute", "--git-common-dir"));
const entryOf = (top, name) => {
  const entry = findEntry(top, name);
  if (!entry) throw new LandError("missing", `no landing entry for ${name}`);
  return entry;
};
const mainCheckout = (cwd) => {
  const top = git(cwd, "rev-parse", "--show-toplevel");
  if (!isMain(top)) throw new Error(`run from the main checkout, not the worktree ${normRoot(top)}`);
  return top;
};
// The companion's repository when it lies in this checkout: a `.selo/` clone, or the vault's worktree a test put there;
// null attached, or when the companion is the vault itself.
const companionHere = (top, cl) => (cl.companion && resolve(cl.companion.top) === resolve(join(top, SELO_HOME)) ? cl.companion.top : null);

// The files Selo Ops writes in the checkout and never commits (`ticket` BR-01, `todo` BR-01, BR-05).
const CARRIED = /(?:^|\/)\.planning\/(?:tickets\.json|todo\.md|ideas\.md)$/;

// The files of a repository not committed, new ones included: `{file, change, unstaged, isUntracked}`, change modified, new or deleted.
const uncommitted = (repo) => {
  const out = tryGit(repo, "status", "--porcelain", "-z", "-uall", "--no-renames");
  if (out.status !== 0) throw new Error(out.stderr?.trim() || `git status failed in ${repo}`); // never read as clean
  return out.stdout.split("\0").filter(Boolean).map((l) => {
    const xy = l.slice(0, 2);
    return { file: l.slice(3), change: xy === "??" || xy[0] === "A" ? "new" : xy.includes("D") ? "deleted" : "modified", unstaged: xy[1] !== " ", isUntracked: xy === "??" };
  });
};
const unmergedIn = (s) => lines(git(s.repo, "-c", "core.quotePath=false", "diff", "--name-only", "--diff-filter=U")).map((f) => s.prefix + f);
// Those that block: all but the carried ones, which block only when the commit `to` holds another version than HEAD
// (git cannot carry them to it).
const blocking = (repo, to = null) => {
  const files = uncommitted(repo);
  const carried = files.filter((f) => CARRIED.test(f.file)).map((f) => f.file);
  const other = to && carried.length ? new Set(lines(git(repo, "-c", "core.quotePath=false", "diff", "--name-only", "--no-renames", "HEAD", to, "--", ...carried))) : new Set();
  return files.filter((f) => !carried.includes(f.file) || other.has(f.file));
};
const refuseDirty = (where, files) => {
  if (files.length) throw new LandError("dirty", `files not committed in ${where}: ${files.map((f) => f.file).join(", ")}`, { files: files.map(({ file, change }) => ({ file, change })) });
};
const from = (prefix, files) => files.map((f) => ({ ...f, file: prefix + f.file }));

// The merge, rebase or cherry-pick a repository is in the middle of, or null.
const midState = (repo) => {
  const dir = git(repo, "rev-parse", "--absolute-git-dir");
  return [["MERGE_HEAD", "mid-merge"], ["rebase-merge", "mid-rebase"], ["rebase-apply", "mid-rebase"], ["CHERRY_PICK_HEAD", "mid-cherry-pick"]].find(([f]) => existsSync(join(dir, f)))?.[1] ?? null;
};

// The ids of the `Spec:` lines of `bodies` joined to `body`'s own line: an id the work added stays added when a later
// commit edits it and goes when one removes it; else the later mark wins. No id in `bodies`: `body` as it is.
export const joinSpecs = (body, bodies) => {
  const idsOf = (text) =>
    [...text.matchAll(/^[ \t]*Spec:[ \t]*(.*)$/gm)].flatMap(([, line]) =>
      line.split("·").flatMap((group) => {
        const [slug, ...rest] = group.trim().split(/\s+/);
        return rest.map((t) => /^([+~-])((?:FR|BR|US|Q)-\d+)$/.exec(t)).filter(Boolean).map(([, op, id]) => ({ slug, op, id }));
      }));
  const added = bodies.flatMap(idsOf);
  if (!added.length) return body;
  const groups = new Map();
  for (const { slug, op, id } of [...idsOf(body), ...added]) {
    const group = groups.get(slug) ?? groups.set(slug, new Map()).get(slug);
    if (group.get(id) !== "+") group.set(id, op);
    else if (op === "-") group.delete(id);
  }
  const text = [...groups].filter(([, g]) => g.size).map(([slug, g]) => `${slug} ${[...g].map(([id, op]) => op + id).join(" ")}`).join(" · ");
  const line = `Spec: ${text || "none (added, then removed)"}`;
  let placed = false;
  const kept = body.split("\n").flatMap((l) => (!/^[ \t]*Spec:/.test(l) ? [l] : placed ? [] : ((placed = true), [line])));
  return placed ? kept.join("\n") : [body, line].filter(Boolean).join("\n\n");
};

// The registered branch checked out in the main checkout `top` (and its companion's there) brought to one commit under
// the work's own message: the commits made on top of the entry's folded in; with `merge`, its base merged first (every
// side before any squash, a conflict: exit 3, left mid-merge, concluded by a second run). Nothing to do: untouched.
const settle = (top, entry, cl, { merge = false, note = null } = {}) => {
  const ctop = companionHere(top, cl);
  const sides = [{ repo: top, prefix: "", entry, specs: !cl.companion || Boolean(cl.planning) }];
  if (ctop) sides.push({ repo: ctop, prefix: `${SELO_HOME}/`, specs: true, entry: companionEntry(entry, cl) ?? { baseBranch: cl.companion.base, branch: cl.companion.branch(entry.branch), files: [] } });
  for (const s of sides) {
    const current = headBranch(s.repo);
    if (current !== s.entry.branch) throw new Error(`${normRoot(s.repo)} is on ${current ?? "a detached HEAD"}, not ${s.entry.branch}`);
    const state = midState(s.repo);
    if (state === "mid-merge") {
      const conflicts = unmergedIn(s);
      if (conflicts.length || !merge) throw new LandError("conflict", conflicts.length ? `unresolved conflicts: ${conflicts.join(", ")}` : "an update is under way: `test` again concludes it", { conflicts });
    } else if (state) throw new Error(`${normRoot(s.repo)} is ${state}`);
    s.merging = state === "mid-merge";
    s.log = renumberLog(s.repo);
  }
  refuseDirty("the main checkout", sides.flatMap((s) => from(s.prefix, blocking(s.repo).filter((f) => !s.log.written.has(f.file) && !(s.merging && !f.unstaged)))));
  for (const s of sides) {
    // Carried files another tool staged: never swept into the work's commit.
    const staged = uncommitted(s.repo).map((f) => f.file).filter((f) => CARRIED.test(f));
    if (staged.length && !s.merging) git(s.repo, "reset", "-q", "--", ...staged);
    const base = `refs/heads/${s.entry.baseBranch}`;
    s.merged = s.merging;
    if (s.merging) git(s.repo, "commit", "--no-edit");
    if (merge && tryGit(s.repo, "merge-base", "--is-ancestor", base, "HEAD").status !== 0) {
      const out = tryGit(s.repo, "merge", "--no-edit", base);
      if (out.status !== 0) {
        const conflicts = unmergedIn(s);
        if (conflicts.length) throw new LandError("conflict", `conflicts: ${conflicts.join(", ")}`, { conflicts });
        throw new Error(out.stderr.trim() || out.stdout.trim() || "git merge failed");
      }
      s.merged = true;
    }
    s.onto = git(s.repo, "merge-base", base, "HEAD");
  }
  for (const s of sides) {
    const { repo, onto, log } = s;
    const registered = s.entry.sha && s.entry.files.length > 0;
    const range = ["--no-merges", "HEAD", `^refs/heads/${s.entry.baseBranch}`, ...(registered ? [`^${s.entry.sha}`] : [])];
    const asRegistered = registered ? git(repo, "rev-parse", "HEAD").startsWith(s.entry.sha) : Number(git(repo, "rev-list", "--count", `${onto}..HEAD`)) <= 1;
    if (asRegistered && !s.merged && !log.renumbers.length && !(note && s.specs)) continue;
    if (!log.renumbers.length && tryGit(repo, "diff", "--quiet", onto, "HEAD").status === 0) {
      git(repo, "reset", "--soft", onto); // nothing left of this side's work
      continue;
    }
    const bodies = git(repo, "log", "--reverse", "--format=%b%x00", ...range).split("\0");
    // A side the entry had nothing on: its last commit's message is the work's.
    const own = registered ? s.entry : { subject: git(repo, "log", "-1", "--format=%s", ...range), body: git(repo, "log", "-1", "--format=%b", ...range) };
    squashAgain(repo, { subject: own.subject, body: s.specs ? joinSpecs(own.body ?? "", bodies) : own.body }, s.specs ? note : null, onto, log);
  }
};

// The project's worktree and its companion's removed, their branches kept; `entry` returned with `freedAt`. Every check
// before either is touched. Called under the lock.
const freeWorktree = (entry, top, cl, home) => {
  const freed = () => write(landingsDir(top), { ...entry, freedAt: entry.freedAt ?? new Date().toISOString() });
  const wt = entry.path;
  const cwt = join(wt, SELO_HOME);
  const forget = () => [top, cl.companion?.top].filter(Boolean).forEach((repo) => tryGit(repo, "worktree", "prune"));
  // Freed before, a process holding its folder then: what is left of it is no worktree any more.
  if (entry.freedAt && !isListed(top, wt)) dropLeftover(wt);
  if (!existsSync(wt) || (entry.freedAt && !isListed(top, wt))) {
    unlockGone(wt, top, home);
    forget();
    return freed();
  }
  if (normalize(realpathSync.native(git(wt, "rev-parse", "--show-toplevel"))) !== normalize(realpathSync.native(wt))) throw new Error(`${wt} is no worktree`);
  const hasCompanion = cl.companion && existsSync(cwt);
  const sides = [{ repo: wt, prefix: "", branch: entry.branch, sha: entry.sha }];
  if (hasCompanion) sides.push({ repo: cwt, prefix: `${SELO_HOME}/`, branch: cl.companion.branch(entry.branch), sha: entry.companion?.sha });
  for (const s of sides) {
    const state = midState(s.repo);
    if (state) throw new Error(`${normRoot(s.repo)} is ${state}`);
    if (headBranch(s.repo) !== s.branch) throw new Error(`${normRoot(s.repo)} is on ${headBranch(s.repo) ?? "a detached HEAD"}, not ${s.branch}`);
  }
  refuseDirty(wt, sides.flatMap((s) => from(s.prefix, uncommitted(s.repo))));
  // No commit of the companion's on the entry: its branch must still add nothing.
  const moved = (s) => (s.sha ? !git(s.repo, "rev-parse", "HEAD").startsWith(s.sha) : tryGit(s.repo, "diff", "--quiet", `refs/heads/${cl.companion.base}...HEAD`).status !== 0);
  if (sides.some(moved)) throw new LandError("moved", "branch moved since the entry");
  if (readSlots(seloDir(top)).some((r) => r.root === wt && isLive(r))) throw new Error(`its app runs in ${wt}`);
  const live = liveSession(normalize(realpathSync.native(wt)), home);
  if (live) throw new Error(live);
  const unlock = worktreeUnlock(wt, { cwd: top, home });
  if (unlock.message.startsWith("kept:")) throw new Error(unlock.message);
  if (hasCompanion) dropWorktree(cl.companion.top, cwt);
  try {
    dropWorktree(top, wt);
  } catch (e) {
    if (hasCompanion) addCompanion(readManifest(top), top, cwt, entry.branch, { reuse: true });
    throw e;
  }
  return freed();
};

// A lock keeps git's record of a folder already gone.
const unlockGone = (wt, top, home) => {
  try {
    worktreeUnlock(wt, { cwd: top, home });
  } catch {
    // git no longer lists it
  }
};
const isListed = (repo, path) => lines(git(repo, "worktree", "list", "--porcelain")).some((l) => l.startsWith("worktree ") && normalize(l.slice(9)) === normalize(path));
const dropLeftover = (path) => {
  try {
    rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {
    // still held: the next command on it tries again
  }
};

// What a freed worktree's leftover holds beyond `branch` (a file edited or added there since), what git ignores aside.
const unknownIn = (top, path, branch) => {
  const index = join(git(top, "rev-parse", "--absolute-git-dir"), `selo-leftover-${process.pid}`);
  const out = (...args) => {
    const r = spawnSync("git", ["-c", "core.quotePath=false", `--work-tree=${path}`, ...args], { cwd: path, encoding: "utf8", env: { ...process.env, GIT_DIR: git(top, "rev-parse", "--absolute-git-dir"), GIT_INDEX_FILE: index } });
    if (r.status !== 0 && args[0] !== "update-index") throw new Error(r.stderr.trim());
    return lines(r.stdout);
  };
  try {
    out("read-tree", `refs/heads/${branch}`);
    out("update-index", "-q", "--refresh");
    // Marked so, a .gitignore already deleted there is read from the index.
    const ignores = out("ls-files", "--", "*.gitignore").filter((f) => !existsSync(join(path, f)));
    if (ignores.length) out("update-index", "--skip-worktree", "--", ...ignores);
    return [...out("diff-files", "--name-only", "--diff-filter=d"), ...out("ls-files", "-o", "--exclude-standard")];
  } finally {
    rmSync(index, { force: true });
  }
};

// `git worktree remove`, never forced. Git forgets the worktree even when Windows holds one of its files: what is left
// of its folder, checked clean before, is then deleted, or left to `restore` when it is still held. It also leaves, and
// says nothing, a link in node_modules whose target it deleted first (a workspace's package).
const dropWorktree = (repo, path) => {
  const rm = tryGit(repo, "worktree", "remove", path);
  if (rm.status !== 0 && isListed(repo, path)) throw new Error(rm.stderr.trim());
  dropLeftover(path);
};

export const free = (name, { cwd = process.cwd(), home = claudeHome() } = {}) => {
  const top = mainCheckout(cwd);
  return lock(landingsDir(top), () => {
    const entry = entryOf(top, name);
    if (entry.freedAt && !existsSync(entry.path)) return { ...entry, action: "already freed" };
    return { ...freeWorktree(entry, top, changelogOf(top, cwd), home), action: "freed" };
  });
};

export const restore = (name, { cwd = process.cwd() } = {}) => {
  const top = git(cwd, "rev-parse", "--show-toplevel");
  return lock(landingsDir(top), () => {
    const { freedAt, ...entry } = entryOf(top, name);
    const wt = entry.path;
    if (headBranch(top) === entry.branch) throw new Error(`${entry.branch} is under test in ${normRoot(top)}: its worktree is made again after the test`);
    if (tryGit(top, "rev-parse", "-q", "--verify", `refs/heads/${entry.branch}`).status !== 0) throw new Error(`the branch ${entry.branch} is gone`);
    if (!existsSync(wt)) unlockGone(wt, top, claudeHome());
    tryGit(top, "worktree", "prune");
    const there = existsSync(join(wt, ".git")) && isListed(top, wt); // a leftover may hold its `.git` file still
    if (!there) {
      if (existsSync(wt) && freedAt) refuseDirty(wt, unknownIn(top, wt, entry.branch).map((f) => ({ file: f, change: "modified" }))), rmSync(wt, { recursive: true, force: true }); // what `free` could not delete
      git(top, "worktree", "add", "-q", wt, entry.branch);
    }
    const manifest = findRoot(cwd) ? readManifest(cwd) : null;
    if (manifest?.detached) addCompanion(manifest, wt, join(wt, relative(top, manifest.root), SELO_HOME), entry.branch, { reuse: true });
    return { ...write(landingsDir(top), entry), action: there ? "exists" : "restored" };
  });
};

const switchTo = (repo, branch, base) => {
  const known = tryGit(repo, "rev-parse", "-q", "--verify", `refs/heads/${branch}`).status === 0;
  git(repo, "switch", "-q", "--no-guess", ...(known ? [branch] : ["-c", branch, `refs/heads/${base}`]));
};
// Several repositories switched, or none: a failure puts those already done back.
const switchAll = (moves) => {
  const done = [];
  try {
    for (const m of moves) {
      m.go();
      done.push(m);
    }
  } catch (e) {
    for (const m of done.reverse()) m.back();
    throw e;
  }
};

// The project's checkout and, in a `.selo/` clone, its companion's: the branch and the base each switches between.
const switchSides = (top, entry, cl) => [
  { repo: top, prefix: "", branch: entry.branch, base: entry.baseBranch },
  ...(cl.companion && !cl.companion.vault ? [{ repo: cl.companion.top, prefix: `${SELO_HOME}/`, branch: cl.companion.branch(entry.branch), base: cl.companion.base }] : []),
];

// The branch taken by the main checkout, under the lock: every check first, then its worktree freed, then the switch.
const take = (name, top, cwd, home) => {
  const entry = entryOf(top, name);
  inBase(top, entry);
  const cl = changelogOf(top, cwd);
  const sides = switchSides(top, entry, cl);
  if (tryGit(top, "rev-parse", "-q", "--verify", `refs/heads/${entry.branch}`).status !== 0) throw new Error(`the branch ${entry.branch} is gone`);
  for (const s of sides) {
    const state = midState(s.repo);
    if (state) throw new Error(`${normRoot(s.repo)} is ${state}`);
    if (headBranch(s.repo) !== s.base) throw new Error(`${normRoot(s.repo)} is on ${headBranch(s.repo) ?? "a detached HEAD"}, not ${s.base}`);
    s.known = tryGit(s.repo, "rev-parse", "-q", "--verify", `refs/heads/${s.branch}`).status === 0;
  }
  // The vault keeps its branch: the checkout gets the companion's worktree when the test needs its selo files.
  const target = cl.companion?.vault && (entry.companion || !cl.planning) ? join(top, SELO_HOME) : null;
  if (target && existsSync(target)) throw new Error(`${normRoot(target)} is already there: the companion's worktree cannot be made`);
  refuseDirty("the main checkout", sides.flatMap((s) => from(s.prefix, blocking(s.repo, s.known ? `refs/heads/${s.branch}` : null))));
  const manifest = target ? readManifest(cwd) : null;
  if (!entry.freedAt || existsSync(entry.path)) freeWorktree(entry, top, cl, home);
  switchAll([
    ...sides.map((s) => ({ go: () => switchTo(s.repo, s.branch, s.base), back: () => switchTo(s.repo, s.base) })),
    ...(target ? [{ go: () => addCompanion(manifest, top, target, entry.branch, { reuse: true }), back: () => {} }] : []),
  ]);
};

export const testBranch = async (name, { cwd = process.cwd(), home = claudeHome() } = {}) => {
  const top = mainCheckout(cwd);
  // A conflict being concluded belongs to the `test` that put the branch there.
  const isNew = headBranch(top) !== entryOf(top, name).branch || [top, join(top, SELO_HOME)].some((repo) => existsSync(join(repo, ".git")) && midState(repo) !== null);
  if (headBranch(top) !== entryOf(top, name).branch) await lock(landingsDir(top), () => take(name, top, cwd, home));
  const entry = await updateHere(entryOf(top, name), top, cwd);
  const instance = findRoot(cwd) ? await placeBranch(cwd, { isNew }) : null;
  return { ...entry, action: "testing", ...(instance && { instance }) };
};

const updateHere = (entry, top, cwd, note = null) => {
  settle(top, entry, changelogOf(top, cwd), { merge: true, note });
  return register(cwd, top, { base: entry.baseBranch }, entry);
};

// An update not finished, undone: the merge under way, or concluded and not squashed yet, the branch back at its commit.
// What was edited beyond the files the merge brings blocks, named, before anything is undone.
const undoUpdate = (sides) => {
  for (const s of sides) {
    s.merging = midState(s.repo) === "mid-merge";
    const files = s.merging ? new Set(lines(git(s.repo, "-c", "core.quotePath=false", "diff", "--name-only", "--no-renames", "HEAD...MERGE_HEAD"))) : new Set();
    const all = blocking(s.repo);
    s.brought = all.filter((f) => files.has(f.file)).map((f) => f.file);
    s.others = all.filter((f) => !files.has(f.file));
  }
  refuseDirty("the main checkout", sides.flatMap((s) => from(s.prefix, s.others)));
  for (const s of sides) {
    if (s.merging) {
      if (s.brought.length) git(s.repo, "add", "-A", "--", ...s.brought); // merge --abort keeps nothing of them
      git(s.repo, "merge", "--abort");
    } else if (s.sha && tryGit(s.repo, "rev-parse", "-q", "--verify", "HEAD^2").status === 0 && git(s.repo, "rev-parse", "HEAD^1").startsWith(s.sha)) git(s.repo, "reset", "-q", "--keep", "HEAD^1");
  }
};

export const untest = async (name, { cwd = process.cwd(), abort = false } = {}) => {
  const top = mainCheckout(cwd);
  const kept = findRoot(cwd) ? keptFromSession(cwd) : [];
  if (kept.length) throw new Error(`${kept.join(", ")} runs for the branch under test in ${normRoot(top)}, and this session did not start it: only the person ends the test`);
  const result = await lock(landingsDir(top), () => {
    const entry = entryOf(top, name);
    const cl = changelogOf(top, cwd);
    const current = headBranch(top);
    if (current !== entry.branch && current !== entry.baseBranch) throw new Error(`the main checkout is on ${current ?? "a detached HEAD"}, not ${entry.branch}`);
    // Those still on the branch: a run stopped halfway is finished by the next.
    const sides = switchSides(top, entry, cl).filter((s) => headBranch(s.repo) === s.branch);
    const vaultWt = cl.companion?.vault && companionHere(top, cl);
    const all = [...sides, ...(vaultWt ? [{ repo: vaultWt, prefix: `${SELO_HOME}/` }] : [])];
    for (const s of all) s.sha = s.prefix ? entry.companion?.sha : entry.sha;
    if (abort) undoUpdate(all);
    for (const s of all) {
      const state = midState(s.repo);
      if (state === "mid-merge") throw new LandError("conflict", "an update is under way: conclude it (`test`), or undo it (`untest --abort`)", { conflicts: unmergedIn(s) });
      if (state) throw new Error(`${normRoot(s.repo)} is ${state}`);
    }
    // The vault's worktree goes: nothing in it is carried.
    refuseDirty("the main checkout", all.flatMap((s) => from(s.prefix, s.base ? blocking(s.repo, `refs/heads/${s.base}`) : uncommitted(s.repo))));
    const manifest = vaultWt ? readManifest(cwd) : null;
    switchAll([
      ...(vaultWt ? [{ go: () => dropWorktree(cl.companion.vault, vaultWt), back: () => addCompanion({ ...manifest, companion: cl.companion.vault }, top, vaultWt, entry.branch, { reuse: true }) }] : []),
      ...sides.map((s) => ({ go: () => switchTo(s.repo, s.base), back: () => switchTo(s.repo, s.branch) })),
    ]);
    return { ...entry, action: all.length ? "untested" : "already on the base" };
  });
  if (findRoot(cwd)) await leaveBranch(cwd);
  return result;
};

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
const reasonIn = (repo, e) => {
  const branch = `refs/heads/${e.branch}`;
  const base = `refs/heads/${e.baseBranch}`;
  if (tryGit(repo, "rev-parse", "-q", "--verify", branch).status !== 0) return "branch gone";
  if (tryGit(repo, "merge-base", "--is-ancestor", branch, base).status === 0) return "already in base";
  const merged = tryGit(repo, "merge-tree", "--write-tree", base, branch);
  const baseTree = tryGit(repo, "rev-parse", `${base}^{tree}`).stdout.trim();
  return merged.status === 0 && baseTree && merged.stdout.split(/\r?\n/)[0] === baseTree ? "already in base" : null;
};

export const prune = (cwd = process.cwd(), { dryRun = false } = {}) => {
  const top = git(cwd, "rev-parse", "--show-toplevel");
  const dir = landingsDir(top);
  // A detached project's entry is stale only when its companion's work is landed (or gone) too.
  const cl = list(top).some((e) => e.companion) ? changelogOf(top, cwd) : null;
  const companionTop = cl?.companion?.top ?? null;
  const reasonOf = (e) => {
    const reason = reasonIn(top, e);
    if (!reason || !e.companion || !companionTop) return reason;
    return reasonIn(companionTop, companionEntry(e, cl)) && reason;
  };
  const stale = () => list(top).map((e) => ({ worktree: e.worktree, branch: e.branch, reason: reasonOf(e) })).filter((r) => r.reason);
  if (dryRun) return stale(); // reads only: no wait on a landing that holds the lock
  return lock(dir, () => stale().map((r) => (rmSync(file(dir, r.worktree), { force: true }), r)));
};

// resync: from the base checkout, the worktree's branch brought up to its base branch and squashed again (rules-landing.md,
// Conflicts and Duplicate ids), git run in the worktree. A conflict leaves the worktree mid-merge: resolved and
// `git add`ed there, then resync again concludes it.
// `keep`: fields the entry registered again keeps (a landing's own resync: its status, its rank).
export const resync = async (name, { note, cwd = process.cwd(), keep } = {}) => {
  const top = git(cwd, "rev-parse", "--show-toplevel");
  let entry = entryOf(top, name);
  // Under test: resynced where it is.
  if (headBranch(top) === entry.branch && isMain(top) && isElsewhere(entry, top)) return updateHere(entry, top, cwd, note);
  inBase(top, entry);
  const wt = entry.path;
  if (!existsSync(wt) || (entry.freedAt && !isListed(top, wt))) await restore(name, { cwd }); // freed for a test, or removed
  if (entry.buildFailed) entry = await foldFix(entry, top, cwd);
  // A detached project: the companion's worktree too, every merge before any squash, so a conflict on either side
  // leaves both branches where a second run finds them (the entry's sha, or a merge concluded on it).
  // The note is selo's: never in a detached project's own commit, but under `planning: project` (BR-41), whose specs
  // and `Spec:` line are that commit's.
  const cl = changelogOf(top, cwd);
  if (entry.companion && !existsSync(join(wt, ".selo"))) throw new Error(`the companion worktree ${normRoot(join(wt, ".selo"))} is gone: \`landing.mjs companion ${normRoot(wt)}\` adds it again on its branch`);
  const sides = [];
  if (!entry.companion || entry.files.length) sides.push({ wt, entry, note: cl.companion && !cl.planning ? null : note });
  if (entry.companion) sides.push({ wt: join(wt, ".selo"), entry: companionEntry(entry, cl), note });
  const squashes = sides.map((s) => prepareResync(s.wt, s.entry, s.note));
  for (const squash of squashes) squash();
  return register(wt, wt, { base: entry.baseBranch, keep }, null, entry);
};

// The fix of a build that failed at the landing, `git add`ed in the worktree: in the work's commit before any merge,
// the entry following it, so that a conflict met next is concluded as any other. What was not added blocks, named: a
// tracked edit, or a new file the build would read.
const foldFix = async (entry, top, cwd) => {
  const wt = entry.path;
  if (midState(wt) || !git(wt, "rev-parse", "HEAD").startsWith(entry.sha)) return entry;
  const { written } = renumberLog(wt);
  const files = uncommitted(wt).filter((f) => !written.has(f.file));
  const { root, build } = buildDue(entry, top, cwd, true);
  refuseDirty(wt, files.filter((f) => f.unstaged && (!f.isUntracked || isUnder(f, wt, root, build))));
  if (files.every((f) => f.isUntracked)) return entry;
  git(wt, "commit", "-q", "--amend", "--no-edit");
  return update(entry.worktree, { sha: git(wt, "rev-parse", "--short", "HEAD"), workSha: entry.workSha ?? entry.sha }, top);
};

// The ids and files spec-check --renumber logged: the Spec: line's renames, and the only edits staged here.
const renumberLog = (wt) => {
  const path = join(git(wt, "rev-parse", "--absolute-git-dir"), "selo-renumbered.json");
  const renumbers = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : [];
  return { path, renumbers, written: new Set(renumbers.flatMap((r) => r.files ?? [])) };
};

// The base branch's commit, read once for the merge and the squash: on its name, a commit landed in between would be reverted.
const tipOf = (repo, branch) => git(repo, "rev-parse", "--verify", `refs/heads/${branch}^{commit}`);

// One repository of a resync: checks and merge now; the squash it returns runs once every side merged.
const prepareResync = (wt, entry, note) => {
  const base = tipOf(wt, entry.baseBranch);
  const unmerged = () => lines(git(wt, "diff", "--name-only", "--diff-filter=U"));
  const contains = () => tryGit(wt, "merge-base", "--is-ancestor", base, "HEAD").status === 0;
  const rev = (r) => tryGit(wt, "rev-parse", "-q", "--verify", r);
  const log = renumberLog(wt);
  const merging = rev("MERGE_HEAD").status === 0;
  // The branch must be the registered one: at the entry's sha, or a merge concluded on top of it.
  const isSha = (r) => rev(r).stdout.trim().startsWith(entry.sha);
  if (!isSha("HEAD") && !(!merging && rev("HEAD^2").status === 0 && isSha("HEAD^1"))) throw new LandError("moved", `${entry.branch} moved since the entry: the worktree session squashes and registers again`);
  if (merging) {
    const files = unmerged();
    if (files.length) throw new LandError("conflict", `unresolved conflicts: ${files.join(", ")}`, { conflicts: files });
  }
  // Other tracked edits in the worktree are not this landing's: never swept into the squash.
  const dirty = [...lines(git(wt, "diff", "--name-only")), ...(merging ? [] : lines(git(wt, "diff", "--cached", "--name-only")))].filter((f) => !log.written.has(f));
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
  return () => squashAgain(wt, entry, note, base, log);
};

const squashAgain = (wt, entry, note, base, { path, renumbers, written }) => {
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
  const before = git(wt, "rev-parse", "HEAD");
  git(wt, "reset", "--soft", base);
  try {
    git(wt, "commit", "-m", entry.subject, ...(message ? ["-m", message] : []));
  } catch (e) {
    git(wt, "reset", "--soft", before); // a commit hook refused: the branch keeps its commits
    throw e;
  }
  rmSync(path, { force: true });
};

// ---- finish: the end of a work in its worktree (rules-landing.md, The landing, steps 1 to 3) ----

const SPEC_CHECK = fileURLToPath(new URL("./spec-check.mjs", import.meta.url));

// The message file: its first line, then the rest; null when none is given.
const messageOf = (path) => {
  if (!path) return null;
  const [subject, ...rest] = readFileSync(resolve(path), "utf8").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").split("\n");
  if (!subject.trim()) throw new Error(`${path}: its first line, the subject, is empty`);
  return { subject: subject.trim(), body: rest.join("\n").trim() };
};

// The base branch merged into the worktree's, or a merge under way concluded; the files it brought.
const syncBase = (top, base) => {
  const side = { repo: top, prefix: "" };
  const state = midState(top);
  if (state && state !== "mid-merge") throw new Error(`${normRoot(top)} is ${state}`);
  if (state) {
    const conflicts = unmergedIn(side);
    if (conflicts.length) throw new LandError("conflict", `unresolved conflicts: ${conflicts.join(", ")}`, { conflicts });
  }
  refuseDirty("the worktree", uncommitted(top).filter((f) => !state || f.unstaged));
  const before = git(top, "rev-parse", "HEAD");
  if (state) git(top, "commit", "--no-edit");
  // The base may have moved since a merge under way began.
  if (tryGit(top, "merge-base", "--is-ancestor", base, "HEAD").status !== 0) {
    const merge = tryGit(top, "merge", "--no-ff", "--no-edit", base);
    if (merge.status !== 0) {
      const conflicts = unmergedIn(side);
      if (conflicts.length) throw new LandError("conflict", `conflicts: ${conflicts.join(", ")}`, { conflicts });
      throw new Error(merge.stderr.trim() || merge.stdout.trim() || "git merge failed");
    }
  }
  return lines(git(top, "diff", "--name-only", "--no-renames", before, "HEAD"));
};

// What the message's `Spec:` line says, against the sheets as they are.
const checkSpecLine = (body, root, isCode) => {
  const line = /^[ \t]*Spec:[ \t]*(.+)$/m.exec(body)?.[1].trim();
  if (!line) {
    if (isCode) throw new Error("the message has no `Spec:` line");
    return;
  }
  if (/^pending\b/.test(line)) throw new Error("the message's `Spec:` line is still pending: the final ids are spec-check --merge's specLine");
  if (/^none\b/.test(line)) return;
  for (const group of line.split("·")) {
    const [slug, ...marks] = group.trim().split(/\s+/);
    const sheet = specPath(slug, root);
    if (!existsSync(sheet)) throw new Error(`the message's \`Spec:\` line: no spec ${slug}`);
    const { missing } = checkSpec(readFileSync(sheet, "utf8"), marks.map((m) => m.replace(/^[+~-]/, "")).filter((id) => /^(?:FR|BR|US|Q)-\d+$/.test(id)));
    if (missing.length) throw new Error(`the message's \`Spec:\` line: ${missing.map((id) => `${slug} ${id}`).join(", ")} not in the sheet`);
  }
};

export const finish = async (path, { message: messageFile, blueprint, changelog } = {}) => {
  const top = git(path, "rev-parse", "--show-toplevel");
  if (isMain(top)) throw new Error(`${normRoot(top)} is the main checkout: finish ends a work in its worktree`);
  const root = findRoot(resolve(path));
  if (!root) throw new Error(`no selo project at ${path}`);
  const manifest = readManifest(root);
  if (manifest.detached) throw new Error("a detached project lands two commits: rules-landing.md, The landing, steps 1 to 3 by hand, then `add`");
  const message = messageOf(messageFile);
  const plan = blueprint && resolve(root, blueprint);
  if (plan && !existsSync(plan)) throw new Error(`no blueprint at ${blueprint}`);
  const base = tipOf(top, manifest.baseBranch);

  const brought = syncBase(top, base);
  const files = lines(git(top, "diff", "--name-only", "--no-renames", `${base}...HEAD`));
  if (!files.length) throw new Error(`the branch adds nothing to ${manifest.baseBranch}`);
  const { holds, touched, scope } = scopeOf(manifest, relative(top, root), files);
  const suites = scope
    .map((c) => {
      const isTest = touched.includes(c) && c.commands.test && holds(c, brought);
      const isBuild = c.commands.build && [c, ...providersOf(manifest, c)].some((p) => holds(p, brought));
      return { component: c.name, path: c.path, ...(isTest && { test: c.commands.test }), ...(isBuild && { build: c.commands.build }) };
    })
    .filter((c) => c.test || c.build);
  let delta = null;
  try {
    const duplicates = files
      .filter((f) => SHEET.test(f) && existsSync(join(top, f)))
      .map((f) => ({ file: f, ids: checkSpec(readFileSync(join(top, f), "utf8")).duplicates }))
      .filter((d) => d.ids.length);
    if (duplicates.length) throw new LandError("conflict", `duplicate ids: ${duplicates.map((d) => `${d.file} ${d.ids.join(" ")}`).join(" · ")}`, { duplicates });
    if (plan && !parseBlueprint(readFileSync(plan, "utf8")).merged) {
      const out = spawnSync(process.execPath, [SPEC_CHECK, "--merge", plan], { cwd: root, encoding: "utf8" });
      if (!out.stdout.trim()) throw new Error(out.stderr.trim() || "spec-check --merge failed");
      delta = JSON.parse(out.stdout);
    }
  } catch (e) {
    // The merge is made: the next call brings nothing, and would not say them.
    throw suites.length ? Object.assign(e, { suites }) : e;
  }
  const worktree = basename(top);
  if (suites.length || delta || !message) return { worktree, action: "todo", ...(suites.length && { suites }), ...(delta && { delta }), ...(!message && { message: "missing" }) };

  checkSpecLine(message.body, root, touched.length > 0);
  // `register` would throw on it once the branch is squashed.
  const cl = changelogOf(top, root);
  const fragment = cl.mode === "file" ? null : tryGit(top, "show", `HEAD:${cl.fragment(worktree)}`);
  if (fragment?.status === 0) fragmentEntries(fragment.stdout, cl.fragment(worktree));
  // The message is written after any `--renumber`: its ids are final, the log of the renames only goes.
  squashAgain(top, message, null, base, { ...renumberLog(top), renumbers: [], written: new Set() });
  return { action: "registered", ...(await register(root, top, { base: manifest.baseBranch, blueprint, changelog })) };
};

// The worktree and its branch removed after the landing, never forced; kept, with the reason, when a session still
// runs there, its lock is not provably stale, or git refuses. `companionTop`: a detached project's companion, whose
// worktree (`{worktree}/.selo`) goes first, so the project's `worktree remove` never deletes it unseen, and whose
// branch goes with the project's (`-D` when the entry landed its work, else `-d`: only when it holds nothing more).
const removeWorktree = (entry, top, home, companionTop = null, cbranch = entry.branch) => {
  const companionBranch = () => {
    if (companionTop) tryGit(companionTop, "worktree", "prune");
    if (!companionTop || tryGit(companionTop, "rev-parse", "-q", "--verify", `refs/heads/${cbranch}`).status !== 0) return "";
    const br = tryGit(companionTop, "branch", entry.companion ? "-D" : "-d", cbranch);
    return br.status === 0 ? "" : `, companion branch kept: ${br.stderr.trim()}`;
  };
  if (entry.freedAt && !isListed(top, entry.path)) dropLeftover(entry.path);
  if (!existsSync(entry.path) || (entry.freedAt && !isListed(top, entry.path))) {
    // the folder already gone: git forgets the worktree, then the branch goes
    tryGit(top, "worktree", "prune");
    if (companionTop) tryGit(companionTop, "worktree", "prune");
    const br = tryGit(top, "branch", "-D", entry.branch);
    return (br.status === 0 ? "removed: branch (worktree folder already gone)" : `branch kept: ${br.stderr.trim()}`) + companionBranch();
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
  const companionWt = join(entry.path, ".selo");
  if (companionTop && existsSync(companionWt)) {
    const crm = tryGit(companionTop, "worktree", "remove", companionWt);
    if (crm.status !== 0) return `kept: companion worktree: ${crm.stderr.trim()}`;
  }
  const rm = tryGit(top, "worktree", "remove", entry.path);
  if (rm.status !== 0) return `kept: ${rm.stderr.trim()}`;
  dropLeftover(entry.path); // as in dropWorktree
  const br = tryGit(top, "branch", "-D", entry.branch);
  return (br.status === 0 ? "removed: worktree and branch" : `worktree removed, branch kept: ${br.stderr.trim()}`) + companionBranch();
};

// One repository's squash and commit (the project's, or a detached project's companion): `merge --squash` of the
// side's branch, its fragment folded, its land commands run, `commit --only` of the entry's files it staged (and
// changelog.md, and the land commands' files) with `message`. Only those files are committed: a file deleted on both
// sides is not, and `--only` would refuse it. On a failure, only those files go back to HEAD (other sessions' staged
// and unstaged changes in this shared checkout stay as they were) and the error is returned.
const squashSide = ({ entry, top, cl, hooks }, { subject, body }) => {
  const name = entry.worktree;
  const candidates = cl.mode === "fragments" ? [...entry.files, cl.file] : [...entry.files];
  const stagedOfEntry = () => {
    const staged = new Set(tryGit(top, "diff", "--cached", "--name-only", "--no-renames").stdout.split(/\r?\n/).filter(Boolean));
    return [...new Set(candidates)].filter((f) => staged.has(f));
  };
  const before = dirtyIn(top, hooks);
  const printed = [];
  try {
    // The vault may have started a rebase (LifeOS's sync) since the checks: checked again right before the squash.
    if (cl.vault) vaultReady(top);
    git(top, "merge", "--squash", `refs/heads/${entry.branch}`);
    foldFragment(entry, top, cl);
    runLand(entry, top, hooks, printed);
    candidates.push(...printed);
    const clash = printed.filter((f) => before.has(f));
    if (clash.length) throw new LandError("dirty", `dirty files in the base checkout that a land command wrote: ${clash.join(", ")}`);
    const files = stagedOfEntry();
    if (!files.length) throw new Error("the squash staged none of the entry's files");
    git(top, "commit", "--only", "-m", subject, ...(body ? ["-m", body] : []), "--", ...files);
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

// The vault, a home's companion (`project` BR-37), is the person's live checkout: one on no branch, or mid-merge,
// -rebase or -cherry-pick (LifeOS's sync, the person), lands nothing (exit 3), the entry kept for the next `land`.
const vaultReady = (top) => {
  const state = midState(top);
  const branch = tryGit(top, "branch", "--show-current").stdout.trim();
  if (state || !branch) throw new LandError("conflict", `the vault ${normRoot(top)} is ${state ?? "on no branch"}: land again once it is back on its branch`);
};

// A detached project's own commit body: in selo's format (a `Spec:` or `Code:` line), it is selo's, never the team's,
// and goes whole (the companion's commit carries selo's message); else kept as written.
export const teamBody = (body) => (/^[ \t]*(?:Spec|Code):/m.test(body ?? "") ? "" : (body ?? ""));

// ---- The build check of a landing (`project` BR-79) ----

// The components whose contract `c` consumes: those it needs that hand one off.
const providersOf = (manifest, c) => manifest.components.filter((p) => c.needs.includes(p.name) && p.handoff);

// The components `files` (from the repository's top, the project at `pre` under it) touch, and `scope`, those to build:
// them and the ones that consume their contract, in the manifest's order.
const scopeOf = (manifest, pre, files) => {
  const holds = (c, list) => {
    const at = posix.join(pre.replace(/\\/g, "/"), c.path);
    return list.some((f) => at === "." || f.startsWith(`${at}/`));
  };
  const touched = manifest.components.filter((c) => holds(c, files));
  return { holds, touched, scope: manifest.components.filter((c) => touched.includes(c) || providersOf(manifest, c).some((p) => touched.includes(p))) };
};

// What the landing of `entry` still has to build, in its worktree (`root`: the project there), or null: the base branch is where the work was last built. `isMoved`: whatever that commit.
// The worktree's manifest (a component the work adds), else the base checkout's: a detached project's worktree without
// its companion holds none.
const buildDue = (entry, top, cwd, isMoved = false) => {
  const base = tipOf(top, entry.baseBranch);
  // An entry registered before `builtOn` existed: the base commit its branch holds.
  const builtOn = entry.builtOn === undefined ? tryGit(top, "merge-base", base, `refs/heads/${entry.branch}`).stdout.trim() : entry.builtOn;
  const main = findRoot(cwd);
  if (!main || (!isMoved && builtOn === base)) return null;
  const pre = relative(top, main);
  const root = resolve(entry.path, pre);
  const { scope } = scopeOf(readManifest(findRoot(root) === root ? root : main), pre, entry.files);
  return { root, build: scope.filter((c) => c.commands.build), noBuild: scope.filter((c) => !c.commands.build).map((c) => c.name) };
};

const BUILD_SECONDS = 30 * 60;

// `f`, of `uncommitted(wt)`, lies in one of `components` of the project at `root`.
const isUnder = (f, wt, root, components) =>
  components.some((c) => {
    const at = relative(wt, join(root, c.path)).replace(/\\/g, "/");
    return !at || f.file.startsWith(`${at}/`);
  });

// The work brought onto the base branch as it is now, in its worktree, and built there: never in the base checkout. The
// entry then says the base commit it was built on; a component that does not compile is a LandError.
const compile = async (entry, top, cwd, seconds) => {
  const next = await resync(entry.worktree, { cwd, keep: { status: "landing", readyAt: entry.readyAt } });
  const wt = next.path;
  const base = git(wt, "merge-base", `refs/heads/${next.baseBranch}`, "HEAD");
  const { root, build } = buildDue(next, top, cwd, true);
  refuseDirty(wt, uncommitted(wt).filter((f) => isUnder(f, wt, root, build))); // the build would read what does not land
  // What lands is the work as committed: a tracked file a step rewrote goes back (all were clean: `resync`), so that a
  // failed one never blocks the next try; one git ignores (a client just generated) stays.
  const putBack = () => {
    const rewritten = uncommitted(wt).filter((f) => f.change !== "new").map((f) => f.file);
    if (rewritten.length) git(wt, "restore", "--", ...rewritten);
  };
  const provided = new Set(); // the lockfiles' folders whose packages this check brought: once for all their components
  for (const c of build) {
    const dir = join(root, c.path);
    const step = async (command, what, at = dir) => {
      const { code, text } = await runQuiet(command, seconds, at);
      putBack();
      if (code === 0) return;
      const lines = text.split("\n").slice(1).map((l) => l.trim()).filter(Boolean);
      const errors = lines.filter((l) => /\berror\b/i.test(l) && !/^npm error/i.test(l)); // npm's own say less than what it ran
      const said = (errors.length ? errors : lines).slice(0, 3).join(" · ").slice(0, 600);
      throw new LandError("build", `${c.name} ${what} on ${next.baseBranch} ${base.slice(0, 7)}: ${said || `exit ${code}`}`, { compile: { component: c.name, command, output: text } });
    };
    const packages = packagesDir(dir, wt);
    if (packages && !provided.has(packages) && isBehind(packages)) {
      const at = relative(wt, packages);
      const install = (command) => step(command, `does not install (${command} in ${at.replace(/\\/g, "/") || "."})`, packages);
      if (await reusePackages(join(top, at), packages, top, wt)) {
        for (const command of projectScripts(packages)) await install(command);
        keepPackages(packages); // a script that failed: brought and run again by the next check
      } else await install("npm install --no-save");
      provided.add(packages);
    }
    if (c.commands.prepare) await step(c.commands.prepare, "does not prepare");
    await step(c.commands.build, "does not compile");
  }
  await update(next.worktree, { builtOn: base }, top);
  return build.map((c) => c.name);
};

// `chain` (a dry run of several names): per base branch, the commit the names checked before would leave.
// A detached project's entry lands its companion's branch after the project's, in the base checkout's companion, its
// message ending with `Code: {the project's commit}` (rules-detached.md); both sides are checked before
// either commits, so a companion conflict stops the landing as a project conflict does.
export const landOne = async (name, { yes = false, cwd = process.cwd(), home = claudeHome(), chain = {}, built = [], buildSeconds = BUILD_SECONDS } = {}) => {
  const top = git(cwd, "rev-parse", "--show-toplevel");
  const entry = findEntry(top, name);
  if (!entry) throw new LandError("missing", `no landing entry for ${name}`);
  inBase(top, entry);
  name = entry.worktree;
  const cl = changelogOf(top, cwd);
  const hooks = landHooks(entry, cl);
  const project = { entry, top, cl, hooks, chainKey: entry.baseBranch };
  // The project's side is skipped when only the companion's branch adds something, or when an earlier run landed it
  // and the companion's commit failed after it (its commit kept on the entry as `landedCode`): the companion lands alone.
  const projectLanded = Boolean(entry.companion) && entry.files.length > 0 && reasonIn(top, entry) === "already in base";
  const sides = [...((!entry.companion || entry.files.length) && !projectLanded ? [project] : [])];
  const companion = entry.companion && cl.companion ? { entry: companionEntry(entry, cl), top: cl.companion.top, cl: cl.companion, hooks: [], chainKey: `companion:${cl.companion.base}` } : null;
  if (entry.companion && !cl.companion) throw new Error(`${name} has a companion's work, and this checkout is no detached project`);
  if (companion) sides.push(companion);
  const plan = { worktree: name, branch: entry.branch, sha: entry.sha, subject: entry.subject, body: entry.body, files: entry.files, land: hooks.map((h) => h.name), ...(companion && { companion: entry.companion }) };
  const dueNow = (isMoved) => (sides.includes(project) ? buildDue(entry, top, cwd, isMoved) : null);
  const check = (s, base) => {
    if (s === companion && cl.companion.vault) vaultReady(s.top);
    if (s === companion) inBase(s.top, s.entry);
    return checkLanding(s.entry, s.top, s.cl, base);
  };
  if (!yes) {
    const due = dueNow(chain[project.chainKey] !== undefined);
    for (const s of sides) {
      const base = chain[s.chainKey] ?? `refs/heads/${s.entry.baseBranch}`;
      const tree = check(s, base);
      // shortcut: the chained tree leaves the fragment unfolded; folding never conflicts, so the next checks hold.
      chain[s.chainKey] = git(s.top, "-c", "user.name=selo", "-c", "user.email=selo@localhost", "commit-tree", tree, "-p", base, "-p", `refs/heads/${s.entry.branch}`, "-m", `dry run: ${name}`);
    }
    return { ...plan, action: "would land", checks: "ok", build: due?.build.map((c) => c.name) ?? [], noBuild: due?.noBuild ?? [] };
  }
  await setLanding(name, top);
  const failWith = async (error, extra = {}) => {
    await update(name, { status: "failed", reason: error.stderr?.toString().trim() || error.message, ...extra }, top);
    throw error;
  };
  // Built outside the lock, so that no other landing waits for it; the lock checks that the base stayed there.
  const due = dueNow();
  if (due?.build.length) {
    try {
      inBase(top, entry);
      for (const s of sides) check(s);
      built = await compile(entry, top, cwd, buildSeconds);
    } catch (e) {
      await failWith(e, e.compile && { buildFailed: true });
    }
    return { noBuild: due.noBuild, ...(await landOne(name, { yes, cwd, home, built, buildSeconds })) };
  }
  // The checks, the squash and the commit in one lock, so no other landing moves the base between them.
  // shortcut: a holder past the lock's stale time (a pre-commit hook over 10 min) can be stolen from; lengthen it if one bites.
  // A companion commit failing after the project's leaves the project's landed: the entry fails with both named and
  // keeps that commit (`landedCode`), so a second run lands the companion alone, its `Code:` that commit.
  let code = projectLanded ? (entry.landedCode ?? null) : null;
  let isStale = false;
  const squash = () => {
    try {
      inBase(top, entry); // a test may have taken the checkout since
      for (const s of sides) check(s);
      isStale = Boolean(dueNow()?.build.length);
      if (isStale) return null; // the base moved since the build
    } catch (e) {
      return e;
    }
    if (sides.includes(project)) {
      // A detached project's commit carries nothing of selo: a body in selo's format stays in the companion's.
      // Under `planning: project` (BR-41) its `Spec:` line is the team's: the body kept as written.
      const error = squashSide(project, { subject: entry.subject, body: cl.companion && !cl.planning ? teamBody(entry.body) : entry.body });
      if (error) return error;
      code = git(top, "rev-parse", "--short", "HEAD");
    }
    if (!companion) return null;
    const c = entry.companion;
    const error = squashSide(companion, { subject: c.subject, body: [c.body, code && `Code: ${code}`].filter(Boolean).join("\n\n") });
    if (error && code) error.message = `${error.message} (the project's commit ${code} landed, the companion's did not)`;
    return error;
  };
  const error = await lock(landingsDir(top), squash);
  if (error) await failWith(error, code && !projectLanded && { landedCode: code });
  if (isStale) return landOne(name, { yes, cwd, home, buildSeconds });
  const commit = git(top, "rev-parse", "--short", "HEAD");
  const companionCommit = companion ? git(companion.top, "rev-parse", "--short", "HEAD") : null;
  await remove(name, top).catch(() => {}); // already pruned by another session: landed all the same
  return { ...plan, action: "landed", checks: "ok", build: built, ...(due && { noBuild: due.noBuild }), commit, ...(companion && { companionCommit }), worktreeRemoval: removeWorktree(entry, top, home, cl.companion?.top ?? null, entry.companion?.branch ?? cl.companion?.branch(entry.branch) ?? entry.branch) };
};

// Several names land in order, after `prune`; the first failure stops the rest, but a build's: only the names whose
// branch holds the failed work's commit (as registered now, or by its session: `workSha`) wait for it. A name prune removed (a dry run: would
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
  const broken = [];
  const top = git(options.cwd ?? process.cwd(), "rev-parse", "--show-toplevel");
  for (const name of names) {
    const gone = pruned.find((p) => p.worktree === name || p.branch === name);
    if (gone) {
      results.push({ worktree: gone.worktree, action: "pruned", reason: gone.reason });
      continue;
    }
    const entry = findEntry(top, name);
    const held = entry && broken.find((b) => [b.sha, b.workSha].some((sha) => sha && tryGit(top, "merge-base", "--is-ancestor", sha, `refs/heads/${entry.branch}`).status === 0));
    if (held) {
      results.push({ worktree: entry.worktree, action: "skipped", reason: `its branch holds ${held.worktree}, whose build failed` });
      continue;
    }
    try {
      results.push(await landOne(name, { ...options, chain }));
    } catch (e) {
      results.push({ worktree: name, action: "failed", reason: e.stderr?.toString().trim() || e.message, ...(e.conflicts && { conflicts: e.conflicts }), ...(e.duplicates && { duplicates: e.duplicates }), ...(e.compile && { compile: e.compile }) });
      if (!e.compile) return { results, pruned, exitCode: e.exitCode ?? 1 };
      broken.push(entry);
    }
  }
  return { results, pruned, exitCode: broken.length ? EXIT.build : 0 };
};

const usage = () => {
  process.stderr.write("usage: node landing.mjs add {worktree path} --base {baseBranch} [--blueprint {path}] [--changelog {line}] | finish {worktree path} [--message {file}] [--blueprint {path}] [--changelog {line}] | companion {worktree path} | home {vault} {folder} [--existing] | folder {companion path} {name} | list | show {worktree} | landing {worktree} | remove {worktree} | fail {worktree} {reason} | prune | resync {worktree} [--note {text}] | free {worktree} | restore {worktree} | test {worktree} | untest {worktree} [--abort] | land {worktree}… [--yes]\n");
  process.exit(2);
};

const options = (args, first = "base") => {
  const o = {};
  for (let i = 0; i < args.length; i += 2) {
    const key = { [`--${first}`]: first, "--blueprint": "blueprint", "--changelog": "changelog" }[args[i]];
    if (!key || args[i + 1] === undefined) usage();
    o[key] = args[i + 1];
  }
  if (first === "base" && !o.base) usage();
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
    for (const r of results.filter((x) => ["failed", "skipped"].includes(x.action))) process.stderr.write(`landing: ${r.worktree}: ${r.reason}\n`);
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
    finish: () => arg && !arg.startsWith("-") && finish(arg, options(rest, "message")),
    companion: () => arg && !rest.length && companion(arg),
    home: () => arg && (rest.length === 1 || (rest.length === 2 && rest[1] === "--existing")) && recordHome(process.cwd(), arg, rest[0], { existing: rest[1] === "--existing" }),
    folder: () => arg && rest.length === 1 && folder(arg, rest[0]),
    list: () => !arg && list(),
    prune: () => !arg && prune(),
    landing: () => arg && !rest.length && setLanding(arg),
    remove: () => arg && !rest.length && remove(arg),
    fail: () => arg && rest.length === 1 && fail(arg, rest[0]),
    free: () => arg && !rest.length && free(arg),
    restore: () => arg && !rest.length && restore(arg),
    test: () => arg && !rest.length && testBranch(arg),
    untest: () => arg && (!rest.length || (rest.length === 1 && rest[0] === "--abort")) && untest(arg, { abort: rest.length === 1 }),
  }[command];
  if (!run) usage();
  try {
    const result = await run();
    if (!result) usage();
    process.stdout.write(JSON.stringify(result, null, 2) + "\n");
    // As `git commit` prints it: selo-feed reads the session's commit from it.
    if (result.action === "registered") process.stderr.write(`[${result.branch} ${result.sha}] ${result.subject}\n`);
    if (result.action === "todo") process.exitCode = EXIT.todo;
  } catch (e) {
    const reason = e.stderr?.toString().trim() || e.message;
    if (["add", "finish", "free", "restore", "test", "untest"].includes(command)) process.stdout.write(JSON.stringify({ worktree: arg, action: e.conflicts || e.duplicates ? "conflict" : "refused", reason, ...(e.files && { files: e.files }), ...(e.conflicts && { conflicts: e.conflicts }), ...(e.duplicates && { duplicates: e.duplicates }), ...(e.suites && { suites: e.suites }) }, null, 2) + "\n");
    process.stderr.write(`landing: ${reason}${e.suites ? ` · suites owed: ${e.suites.map((s) => s.component).join(", ")}` : ""}\n`);
    process.exit(e.exitCode ?? 1);
  }
}
