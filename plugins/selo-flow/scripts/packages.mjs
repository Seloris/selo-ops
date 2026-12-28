// The npm packages of a landing's build check (landing.mjs, `project` BR-79): where a component's are, whether they are
// behind their lockfile, and the base checkout's reused in a worktree that has none.
// Reused by a copy, never by a link: a build, a generator or a later install writes in node_modules, and through a link
// that is the base checkout's. On an Nx and Angular workspace (49,000 files, Windows) the copy took 10 to 14 s,
// `npm install` from a warm cache 16 to 19 s.
// shortcut: npm alone (`package-lock.json`); another package manager's component builds with what its worktree has.
import { execSync } from "node:child_process";
import { constants, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { copyFile, mkdir, readdir, readlink, stat, symlink } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { isAlive } from "./slots.mjs";

const MODULES = "node_modules";
const LOCK = "package-lock.json";
const DONE = join(MODULES, ".package-lock.json"); // npm's own record of what it installed, written last
// There from the copy's start until the project's own scripts ran (`keepPackages`), naming its process and the folders it
// writes: one cut short is deleted, npm would take it for whole.
const MARK = ".selo-copying";
const COPYING = join(MODULES, MARK);
const CACHES = new Set([".cache", ".vite", ".vite-temp", ".tmp", ".angular"]); // the tools', made again by the build

const isInside = (root, path) => {
  const rel = relative(root, path);
  return rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
};

// The folder of the lockfile a component's packages come from: its own, else the nearest above, never out of `top` (an
// Nx workspace holds one for all its apps). null: none.
export const packagesDir = (dir, top) => {
  for (let at = dir; isInside(top, at); at = dirname(at)) if (existsSync(join(at, LOCK))) return at;
  return null;
};

// The packages of `dir`, a lockfile's folder, behind it or never installed. A linked node_modules is another checkout's:
// left as it is.
// shortcut: a linked one behind the lockfile builds on that checkout's old packages and may fail falsely: install there,
// land again.
export const isBehind = (dir) => {
  const modules = join(dir, MODULES);
  if (!existsSync(modules)) return true;
  if (lstatSync(modules).isSymbolicLink()) return false;
  return !existsSync(join(dir, DONE)) || existsSync(join(dir, COPYING)) || statSync(join(dir, DONE)).mtimeMs < statSync(join(dir, LOCK)).mtimeMs;
};

// Git may check one of the two out with CRLF.
const lockOf = (dir) => readFileSync(join(dir, LOCK), "utf8").replace(/\r\n/g, "\n");

const recordOf = (dir) => JSON.parse(readFileSync(join(dir, DONE), "utf8")).packages ?? {};

// Every node_modules an install of `dir` wrote: its own, and those of its workspaces (a version of their own).
const modulesOf = (dir) => {
  const nested = Object.keys(recordOf(dir))
    .filter((key) => key.includes(`/${MODULES}/`) && !key.startsWith(`${MODULES}/`))
    .map((key) => key.slice(0, key.indexOf(`/${MODULES}/`) + MODULES.length + 1));
  return [MODULES, ...new Set(nested)];
};

// A package of `modules`, scoped and nested ones included, whose folder changed after `at`. The tools' own folders start
// with a dot (.cache, .vite, .prisma): they change after an install, and say nothing of it.
const hasNewer = (modules, at) =>
  readdirSync(modules, { withFileTypes: true }).some((e) => {
    if (!e.isDirectory() || e.name.startsWith(".")) return false;
    const path = join(modules, e.name);
    if (e.name.startsWith("@")) return hasNewer(path, at);
    return statSync(path).mtimeMs > at || (existsSync(join(path, MODULES)) && hasNewer(join(path, MODULES), at));
  });

// The packages of `dir` are those of the record npm wrote at `at`, and no install is at work in them: npm writes its
// record last, so until then a package is newer than it, or gone (npm trusts its own record on the same two signs).
// shortcut: a package a tool added a file to after the install counts as newer: installed, slower, never wrong.
const isWhole = (dir, dirs, at) =>
  !isBehind(dir) && statSync(join(dir, DONE)).mtimeMs === at && Object.keys(recordOf(dir)).every((key) => existsSync(join(dir, key))) && !dirs.some((d) => hasNewer(join(dir, d), at));

// A copy deleted, its mark last: one that something holds stays marked, for the next try to delete, and is never installed
// over.
const dropCopy = (root, dirs) => {
  const rm = (path) => rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  const own = join(root, MODULES);
  try {
    for (const d of dirs) if (d !== MODULES) rm(join(root, d));
    if (existsSync(own)) for (const name of readdirSync(own)) if (name !== MARK) rm(join(own, name));
    rm(own);
  } catch (e) {
    throw new Error(`the packages copied to ${root} are not whole and could not be deleted, something holds them (${e.message}): close it, then land again`);
  }
};

// What a check before left of its copy in `root` deleted; one still at work is never touched.
const dropCut = (root) => {
  let cut = { dirs: [MODULES] }; // unreadable: cut before it copied anything
  try {
    cut = JSON.parse(readFileSync(join(root, COPYING), "utf8"));
  } catch (e) {
    if (e.code === "ENOENT") return;
  }
  if (cut.pid !== process.pid && isAlive(cut.pid)) throw new Error(`another landing (process ${cut.pid}) is bringing the packages of ${root}: land again once it ends (when none runs, delete ${join(root, MODULES)} first)`);
  dropCopy(root, cut.dirs);
};

// A link inside the checkout (a workspace's package, a POSIX `.bin`) made again to the same place in the other one.
const copyLink = async (from, to, fromTop, toTop) => {
  const text = await readlink(from);
  const target = resolve(dirname(from), text);
  if (!isInside(fromTop, target)) throw new Error(`${from} links out of its checkout`);
  const isDir = (await stat(from)).isDirectory();
  await symlink(isAbsolute(text) ? join(toTop, relative(fromTop, target)) : text, to, isDir ? "junction" : "file");
};

const copyTree = async (from, to, fromTop, toTop, skipped = new Set()) => {
  await mkdir(to, { recursive: true });
  const entries = (await readdir(from, { withFileTypes: true })).filter((e) => !skipped.has(e.name));
  // All settled before a failure is thrown: nothing is still being written when the caller deletes the copy.
  const results = await Promise.allSettled(
    entries.map((e) => {
      const [a, b] = [join(from, e.name), join(to, e.name)];
      if (e.isSymbolicLink()) return copyLink(a, b, fromTop, toTop);
      return e.isDirectory() ? copyTree(a, b, fromTop, toTop) : copyFile(a, b, constants.COPYFILE_FICLONE);
    }),
  );
  const failed = results.find((r) => r.status === "rejected");
  if (failed) throw failed.reason;
};

// The packages of `from` (in the checkout `fromTop`) copied to `to`, the same folder of `toTop`, when `to` has none and
// both lockfiles say the same. true: copied, `projectScripts` still to run, then `keepPackages`. false: nothing to reuse,
// or a copy that failed, nothing of it left: install. Throws when what is there can be neither used nor deleted.
export const reusePackages = async (from, to, fromTop, toTop) => {
  dropCut(to);
  let dirs, installedAt, done;
  try {
    if (!existsSync(join(from, LOCK)) || isBehind(from) || lstatSync(join(from, MODULES)).isSymbolicLink() || lockOf(from) !== lockOf(to)) return false;
    dirs = modulesOf(from);
    if (!dirs.every((d) => isInside(toTop, join(to, d)))) return false;
    if (dirs.some((d) => existsSync(join(to, d)))) return false;
    installedAt = statSync(join(from, DONE)).mtimeMs;
    done = readFileSync(join(from, DONE));
    if (!isWhole(from, dirs, installedAt)) return false;
  } catch {
    return false;
  }
  mkdirSync(join(to, MODULES)); // refused when another check made it meanwhile: its copy, not ours to delete
  try {
    writeFileSync(join(to, COPYING), JSON.stringify({ pid: process.pid, dirs }));
    for (const d of dirs) await copyTree(join(from, d), join(to, d), fromTop, toTop, d === MODULES ? new Set([...CACHES, ".package-lock.json"]) : CACHES);
    if (!isWhole(from, dirs, installedAt)) throw new Error("installed again during the copy");
    writeFileSync(join(to, DONE), done); // last, as npm does: newer than the lockfile and than every folder
    return true;
  } catch {
    dropCopy(to, dirs);
    return false;
  }
};

// The commands an install would have run in `dir` after its packages, in npm's order: the scripts of the project's own
// packages (what they generate, git ignores and no copy brings). `npm rebuild` runs a workspace's, `npm run install` its
// `preinstall` and `postinstall` too, `npm run prepare` its pre and post.
// shortcut: no `node-gyp` build of a root package that has a binding.gyp and no install script.
export const projectScripts = (dir) => {
  const scriptsOf = (at) => {
    const file = join(at, "package.json");
    return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, "")).scripts ?? {}) : {};
  };
  const linked = Object.entries(recordOf(dir))
    .filter(([, p]) => p.link && ["preinstall", "install", "postinstall", "prepare"].some((e) => scriptsOf(join(dir, p.resolved))[e]))
    .map(([key]) => key.slice(key.lastIndexOf(`${MODULES}/`) + MODULES.length + 1));
  const own = scriptsOf(dir);
  const group = (event) => (own[event] ? [event] : [`pre${event}`, `post${event}`].filter((e) => own[e]));
  const root = [...group("install"), ...(own.prepublish ? ["prepublish"] : []), ...group("prepare")];
  const commands = [...(linked.length ? [`npm rebuild ${linked.join(" ")}`] : []), ...root.map((e) => `npm run ${e}`)];
  // As for an install: none for a person who turned them off, which `npm run` does not look at.
  const isOff = commands.length > 0 && execSync("npm config get ignore-scripts", { cwd: dir, encoding: "utf8", windowsHide: true }).trim() === "true";
  return isOff ? [] : commands;
};

// The copy in `dir` is whole, its project's scripts run: used as it is from now on.
export const keepPackages = (dir) => rmSync(join(dir, COPYING), { force: true });
