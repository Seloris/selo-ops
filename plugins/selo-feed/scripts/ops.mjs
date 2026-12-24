#!/usr/bin/env node
// The ops export for Selo Ops (docs/revamp-2.0.0/ops-export.md): one JSON file per session and one per project
// root, under ~/.claude/selo/ (SELO_OPS_DIR, else CLAUDE_CONFIG_DIR/selo). Written only by the hooks of
// hooks/hooks.json, never read back by the workflow. Every session is exported: a root with no selo.yaml up
// the tree is a plain root (its git top level, else the cwd), exported without the workflow (docs/revamp-2.0.0/ops-plugin.md §3).
// manifest.mjs, spec-check.mjs, commit-hook.mjs and slots.mjs are byte-identical copies of the selo plugin's (tests/shared.test.mjs).
// usage.mjs reads what each run consumed from the transcript (since 2.2.0: docs/revamp-2.2.0/proposal.md §3 to §5).
// A detached root (selo's rules-detached.md) keeps its selo files in its home, `.selo/` (a companion of its
// own) or its folder `.selo/{folder}/` of a shared companion: they are read there and git about them runs in the
// companion, every path still given from the checkout (`.selo/{folder}/.planning/…`). A home in the person's vault
// (`project` BR-37), `{vault}/Artefacts/{folder}` from the base checkout, lies outside it: its paths are absolute
// (forward slashes), git about them runs in the vault; a worktree's is `.selo/Artefacts/{folder}/…` as above.
// A detached root whose manifest says `planning: project` (`project` BR-41) keeps its `.planning/` at the root,
// read and logged there as an attached root's; only its manifest stays in the home.
// Usage: node ops.mjs hook                       a hook: its input on stdin; prints nothing, always exits 0
//        node ops.mjs mark {substep} [sheet …]   a skill's mark: does nothing, the PostToolUse hook reads the command
//        node ops.mjs guided-review {open|done} {list file}   a guided review's mark: the same; the hook copies the list file into the run
//        node ops.mjs scan {root}                rescans a project with no session
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmdirSync, rmSync, statSync, openSync, readSync, closeSync } from "node:fs";
import { lstat, readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isCommit, parseSpecLine, specSlug } from "./commit-hook.mjs";
import { companionOf, findPlanning, findRoot, readManifest, seloHome } from "./manifest.mjs";
import { idsIn, checkSpec, parseBlueprint } from "./spec-check.mjs";
import { normRoot, withLock } from "./slots.mjs";
import { shapes } from "./footer.mjs";
import { addUsage, readSlice, readUsage, subUsage } from "./usage.mjs";
import { opsDir, writeJson } from "./remote.mjs";

export { opsDir, writeJson };

export const SCHEMA = 1;
// The selo skills (since 2.5.0): a lane skill sets the run's `flow`, a tool skill only its `skill`.
export const SKILLS = {
  fastlane: { kind: "lane", flow: "fastlane" },
  blueprint: { kind: "lane", flow: "blueprint" },
  build: { kind: "lane", flow: "blueprint" },
  pilot: { kind: "lane", flow: "pilot" },
  grill: { kind: "tool" }, mockup: { kind: "tool" }, review: { kind: "tool" }, try: { kind: "tool" }, run: { kind: "tool" }, setup: { kind: "tool" },
};
// The prefix of a selo skill: `selo-flow:`, `selo:` before 3.0.0 (older transcripts, rescans).
const SELO_PREFIX = /^selo(?:-flow)?:/;
const skillOf = (name) => (name && Object.hasOwn(SKILLS, name) ? SKILLS[name] : null);
// A run written before 2.5.0 has no `flow`: its lane's (`autopilot`, before selo 2.6.0, still read).
const flowOf = (run) => run?.flow ?? skillOf(run?.lane)?.flow ?? (run?.lane === "autopilot" ? "autopilot" : "free");
// The orchestrator, which stands for the subagents it spawns: `pilot --questions none|unforeseen|business` (old `--autonomous` still read), or a run of the old `autopilot`.
const orchestrates = (run) => flowOf(run) === "autopilot" || (flowOf(run) === "pilot" && ["autonomous", "unforeseen", "business"].includes(run?.mode));
export const SUBSTEPS = ["bootstrap", "tests", "code", "suites", "review", "try", "merge", "commit"];
// shortcut: a session keeps its 100 newest runs; raise it if a dashboard needs the whole history.
const MAX_RUNS = 100;
// A subagent run keeps the start of its prompt only.
const PROMPT_CAP = 300;
// A run's trail keeps its newest entries.
const TRAIL_MAX = 50;

const VERSION = (() => {
  try {
    return JSON.parse(readFileSync(new URL("../.claude-plugin/plugin.json", import.meta.url), "utf8")).version;
  } catch {
    return null;
  }
})();

// As ~/.claude/projects names its folders: `C:/WS/ia-projects/selo-ops` → `C--WS-ia-projects-selo-ops`.
export const rootKey = (root) => normRoot(root).replace(/[^A-Za-z0-9]/g, "-");
const now = () => new Date().toISOString();
const slash = (p) => p.replace(/\\/g, "/");

// A hook gives its git work a budget: once `gitDeadline` is near, git is not run and answers null.
let gitDeadline = Infinity;
export const setGitDeadline = (at) => {
  gitDeadline = at;
};
const git = (cwd, args) => {
  const left = gitDeadline - Date.now();
  if (left < 150) return null;
  try {
    return execFileSync("git", args, { cwd, encoding: "utf8", timeout: Math.min(2000, left), stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return null;
  }
};

// Uncommitted paths under `root` (modified, staged, untracked), relative to it: a root may be a sub-folder of its repository.
// A selo root (selo.yaml up the tree) or a plain one: the git top level of `cwd`, else `cwd` itself.
export function rootOf(cwd) {
  const selo = findRoot(cwd);
  if (selo) return { root: selo, selo: true };
  return { root: git(cwd, ["rev-parse", "--show-toplevel"])?.trim() || resolve(cwd), selo: false };
}

// A detached root's selo home (`{root}/.selo`, or its project's folder `{root}/.selo/{folder}`), else null: an
// attached or a plain root has none apart from itself; nor has a clone with two projects' folders checked out (the
// manifest's error, read by scanProject).
const detachedHome = (root) => {
  let home = null;
  try {
    home = seloHome(root);
  } catch {
    return null;
  }
  return home && home !== root ? home : null;
};
// The home holding a detached root's `.planning/`, else null: an attached root's, or a detached one's under
// `planning: project` (`project` BR-41), is at the root.
const planningHome = (root) => {
  const home = detachedHome(root);
  if (!home) return null;
  try {
    const at = findPlanning(root);
    return at && normRoot(at) === normRoot(root) ? null : home;
  } catch {
    return home;
  }
};
const within = (dir, p) => {
  const r = relative(dir, p);
  return !r.startsWith("..") && !isAbsolute(r);
};
// An absolute path from the checkout: relative inside it, else absolute (a vault home's, from the base checkout).
const fromCheckout = (root, p) => (within(root, p) ? slash(relative(root, p)) : slash(resolve(p)));
// A path git gives from the home, from the checkout instead: `.planning/x.md` → `.selo/{folder}/.planning/x.md`
// (or `{vault}/Artefacts/{folder}/.planning/x.md`, absolute).
const fromHome = (root, home) => (p) => (home ? fromCheckout(root, join(home, p)) : p);
// The repository a detached root's selo commits go to: the clone `.selo/`, or the vault (`project` BR-37).
const companionRepo = (root, home) => (home ? companionOf(root, home, "main")?.top ?? null : null);

const lines = (out) => (out ?? "").split(/\r?\n/).filter(Boolean);
// `strict`: null when a git command failed or ran out of budget; else what could be read.
const changedIn = (dir, strict) => {
  const a = git(dir, ["ls-files", "--modified", "--others", "--exclude-standard"]);
  if (strict && a === null) return null;
  const b = git(dir, ["diff", "--cached", "--name-only", "--relative"]);
  return strict && b === null ? null : [...lines(a), ...lines(b)];
};
// A detached root's: the project's and its companion's (which the project's git leaves out), from the checkout.
const changedOf = (root, strict) => {
  const own = changedIn(root, strict);
  const home = detachedHome(root);
  if (own === null || !home) return own && new Set(own);
  const selo = changedIn(home, strict);
  return selo === null ? null : new Set([...own, ...selo.map(fromHome(root, home))]);
};
// The same set, or null when a git command failed or ran out of budget.
const changedPathsOrNull = (root) => changedOf(root, true);
const changedPaths = (root) => changedOf(root, false);


const readJson = (file) => {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
};

// `session` BR-101: the selo plugins' versions a session loaded, recorded at its start or resume and kept until then. Each `{name}@selo` of
// Claude Code's installed_plugins.json: the install of the session's checkout (or of its main checkout) before the
// user's, another project's never; this plugin's own version as loaded. No file: its own only. From a marketplace that is
// a folder of this machine, Claude Code reads the plugin in that folder, not in the installed copy (`claude plugin list
// --json`: `readFromFolder`): the version is the folder's then.
const pluginsFile = (env = process.env) => join(env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "plugins", "installed_plugins.json");
const pathKey = (p) => normRoot(p).replace(/\/+$/, "").toLowerCase();
export function pluginsOf(root, { file = pluginsFile(), own = VERSION } = {}) {
  const here = pathKey(root);
  const main = here.replace(/\/\.claude\/worktrees\/[^/]+$/, "");
  const ofHere = (i) => typeof i.projectPath === "string" && [here, main].includes(pathKey(i.projectPath));
  const source = readJson(join(dirname(file), "known_marketplaces.json"))?.selo?.source;
  const folder = source?.source === "directory" && typeof source.path === "string" ? source.path : null;
  const listed = folder ? readJson(join(folder, ".claude-plugin", "marketplace.json"))?.plugins : null;
  const inFolder = (name) => {
    const path = Array.isArray(listed) ? listed.find((p) => p?.name === name)?.source : null;
    const version = typeof path === "string" ? readJson(join(folder, path, ".claude-plugin", "plugin.json"))?.version : null;
    return typeof version === "string" ? version : null;
  };
  const plugins = {};
  const installed = readJson(file)?.plugins;
  for (const [key, list] of Object.entries(installed && typeof installed === "object" ? installed : {})) {
    const [name, market] = key.split("@");
    if (market !== "selo" || !Array.isArray(list)) continue;
    const valid = list.filter((i) => i && typeof i.version === "string");
    const found = valid.find(ofHere) ?? valid.find((i) => i.scope === "user");
    if (found) plugins[name] = inFolder(name) ?? found.version;
  }
  if (own) plugins["selo-feed"] = own;
  return plugins;
}

// ---------- the export's leftovers ----------

const GONE_KEPT_MS = 7 * 24 * 3600 * 1000;
// Whether a root's folder is gone for sure: the system says it does not exist, and the folder that held it (a worktree's
// base checkout) is there with something in it. Anything else may be a drive not there, a network path or a failed read,
// and counts as present: a network path is never looked at, nor a folder where POSIX systems mount drives.
export async function isGone(root) {
  if (/^\/\/|^\/(Volumes|mnt|media|run\/media)\//.test(root)) return false;
  try {
    // A link whose target is not there still exists itself.
    await lstat(root);
    return false;
  } catch (e) {
    if (e.code !== "ENOENT") return false;
  }
  const base = root.replace(/\/\.claude\/worktrees\/.*$/, "");
  const holder = base === root ? dirname(root) : base;
  if (holder === root) return false;
  try {
    return (await readdir(holder)).length > 0;
  } catch (e) {
    // A worktree removed with its whole project.
    return e.code === "ENOENT" && holder === base && isGone(base);
  }
}

// Deletes the project files whose folder has been gone for a week. Nothing says when a folder went: `gone.json` keeps when
// each was first seen gone, from which the week counts; one that came back, or whose file was written since, starts again.
export async function pruneProjects(dir = opsDir(), at = Date.now()) {
  const projects = join(dir, "projects");
  if (!existsSync(projects)) return;
  const seen = readJson(join(dir, "gone.json")) ?? {};
  const gone = {};
  await Promise.all(readdirSync(projects).filter((f) => f.endsWith(".json")).map(async (f) => {
    try {
      const file = join(projects, f);
      // The root is among the first keys: these files weigh up to a megabyte.
      const root = JSON.parse(/"root":\s*("(?:[^"\\]|\\.)*")/.exec(headOf(file))?.[1] ?? "null");
      if (typeof root !== "string" || !(await isGone(root))) return;
      const since = Date.parse(seen[f]);
      if (!(since <= at) || statSync(file).mtimeMs > since) gone[f] = new Date(at).toISOString();
      else {
        gone[f] = seen[f];
        if (at - since < GONE_KEPT_MS) return;
        rmSync(file);
        delete gone[f];
      }
    } catch {
      // unreadable, or held by a reader: kept, looked at again at the next session's end
    }
  }));
  if (JSON.stringify(gone) !== JSON.stringify(seen)) writeJson(join(dir, "gone.json"), gone);
}

// ---------- the project file (§4) ----------

const titleOf = (text) => /^#\s+(.+)$/m.exec(text)?.[1].trim() ?? "";
const sectionOf = (text, name) => new RegExp(`^## ${name}\\s*$([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, "m").exec(text)?.[1] ?? "";
const bullets = (section) => section.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith("- ")).map((l) => l.slice(2).trim());
const ticked = (text, label) => new RegExp(`^\\s*-\\s+\\[x\\]\\s+${label}\\b`, "im").test(text);
const mtime = (file) => statSync(file).mtime.toISOString();

const walk = (dir) =>
  existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : e.name.endsWith(".md") ? [join(dir, e.name)] : [])) : [];

// `file` from the checkout: a detached root's under `.selo/`, or `.selo/{folder}/`, or a vault home's, absolute.
export function sheetOf(file, text) {
  const page = /^(?:.*\/)?\.planning\/pages\/(?:([^/]+)\/)?([^/]+)\.md$/.exec(file);
  const slug = page ? page[2] : basename(file, ".md");
  const defined = (k) => new Set([...text.matchAll(new RegExp(`^\\s*-\\s+\\*\\*(${k}-\\d+)\\*\\*`, "gm"))].map((m) => m[1])).size;
  const next = checkSpec(text).next;
  return {
    kind: page ? "page" : slug === "app" ? "app" : "domain",
    slug,
    component: page?.[1] ?? null,
    file,
    title: titleOf(text),
    route: /^Route:\s*`?([^`·\s]+)`?/m.exec(text)?.[1] ?? null,
    ids: { fr: defined("FR"), br: defined("BR"), retired: idsIn(/^Retired:\s*(.*)$/m.exec(text)?.[1] ?? "").length, next: { fr: next.FR, br: next.BR } },
  };
}

// The step a blueprint's Progress points at: its first unticked stage, else review, else the merge.
export function stepOf(text) {
  for (const m of text.matchAll(/^\s*-\s+\[( |x)\]\s+Stage\s+(\d+)\b/gim)) if (m[1] === " ") return `stage:${m[2]}`;
  return ticked(text, "Review") ? "merge" : /^\s*-\s+\[.\]\s+Stage\s+\d+/im.test(text) ? "review" : "stage:1";
}

const scopeOf = (name) => name.replace(/^\d{4}-\d{2}-\d{2}-/, "");

// `subjects`: commit subject → short sha, newest first wins; `draft`: the file is untracked.
export function blueprintOf(file, text, { subjects = new Map(), draft = false } = {}) {
  const name = basename(file, ".md");
  const bp = parseBlueprint(text);
  const header = /^Pages:.*$/m.exec(text)?.[0] ?? "";
  const components = [...(/Components:([^·]*)/.exec(header)?.[1] ?? "").matchAll(/`([\w/-]+)`/g)].map((m) => m[1]);
  const image = /!\[[^\]]*\]\(([^)\s]+)\)/.exec(sectionOf(text, "Mockup"))?.[1] ?? null;
  const stages = bullets(sectionOf(text, "Stages").replace(/^\s*(\d+)\.\s+/gm, "- $1. ")).map((l) => {
    const m = /^(\d+)\.\s+(.+?)\s+—\s+`([^`]+)`/.exec(l);
    if (!m) return null;
    const commit = m[3];
    return { number: Number(m[1]), component: m[2], commit, sha: subjects.get(commit) ?? null, done: ticked(text, `Stage ${m[1]}`) };
  }).filter(Boolean);
  const progress = { reviewDone: ticked(text, "Review"), specMerged: bp.merged };
  const mergeSubject = `docs(${scopeOf(name)}): spec merged`;
  const mergeCommit = subjects.has(mergeSubject) ? { sha: subjects.get(mergeSubject), subject: mergeSubject } : null;
  const state = /^Legacy:/m.test(text) ? "legacy"
    : draft ? "draft"
    : progress.specMerged ? "done"
    : progress.reviewDone ? "merging"
    : stages.length && stages.every((s) => s.done) ? "review"
    : stages.some((s) => s.done || s.sha) ? "building"
    : "ready";
  // A home outside the checkout (absolute `file`): the skills take the path from the home, as at the root.
  const arg = isAbsolute(file) ? `.planning/blueprints/${name}.md` : file;
  const pilot = `/selo-flow:pilot ${arg} --questions none`;
  const next = state === "ready" || state === "building" || state === "merging" ? { label: "build", prompt: `/selo-flow:build ${arg}`, pilot }
    : state === "review" ? { label: "review", prompt: `/selo-flow:review ${arg}`, pilot }
    : null;
  return {
    name,
    file,
    title: titleOf(text),
    sheets: [...bp.pages, ...bp.domain],
    components,
    mockup: image && !/^[a-z]+:/i.test(image) ? slash(join(dirname(file), image)).replace(/^\.\//, "") : null,
    state,
    delta: bp.lines.filter((l) => !l.invalid).map((l) => ({ sheet: l.slug, op: l.op, id: l.id ?? "Non-goal", text: l.text })),
    decisions: bullets(sectionOf(text, "Business decisions")),
    stages,
    progress,
    mergeCommit,
    next,
    sessions: [],
  };
}

const liveSessions = (dir, root) =>
  existsSync(join(dir, "sessions"))
    ? readdirSync(join(dir, "sessions")).filter((f) => f.endsWith(".json")).map((f) => readJson(join(dir, "sessions", f))).filter((s) => s?.status === "live" && s.root === root)
    : [];

// The first 8 KB of a file: where a mockup's <title> and validated mark sit (selo's rules-ops.md, **The mockup's validated mark**).
const headOf = (file, size = 8192) => {
  const fd = openSync(file, "r");
  try {
    const buf = Buffer.alloc(size);
    return buf.toString("utf8", 0, readSync(fd, buf, 0, size, 0));
  } finally {
    closeSync(fd);
  }
};

// One `.planning/mockups/*.html`: validated by the mockup skill's meta; not committed when git lists it untracked, modified or staged.
export function mockupOf(file, head, changed = new Set()) {
  return {
    file,
    title: /<title[^>]*>([^<]*)<\/title>/i.exec(head)?.[1].trim() || basename(file, ".html"),
    validated: /<meta\s+name=["']selo:mockup["']\s+content=["']validated["']\s*\/?>/i.test(head),
    committed: !changed.has(file),
  };
}

// A plain root (`selo` false): git counts only, no manifest, no `.planning`, no error.
export function scanProject(rootIn, { dir = opsDir(), selo = true, changed: known = null } = {}) {
  const root = normRoot(rootIn);
  // `detached`: the selo files are the companion's, under `.selo/` (branch, counts: the project's repository; changedCount: both).
  const home = selo ? detachedHome(root) : null;
  const out = { schemaVersion: SCHEMA, writtenAt: now(), selo: VERSION, root, repo: null, branch: null, baseBranch: "main", aheadCount: null, unpushedCount: null, changedCount: 0, detached: home !== null, manifest: null, sheets: [], blueprints: [], mockups: [], error: null };
  if (selo) try {
    const m = readManifest(root);
    const { preset, ...models } = m.models;
    out.baseBranch = m.baseBranch;
    out.manifest = { name: m.name, selo: m.selo, preset, models, components: m.components.map((c) => ({ name: c.name, path: c.path, kind: c.kind })) };
  } catch (e) {
    out.error = e.message;
  }
  const common = git(root, ["rev-parse", "--path-format=absolute", "--git-common-dir"])?.trim();
  let changed = new Set();
  if (common) {
    out.repo = normRoot(common);
    const branch = git(root, ["rev-parse", "--abbrev-ref", "HEAD"])?.trim();
    out.branch = branch && branch !== "HEAD" ? branch : null;
    const count = (range) => {
      const n = git(root, ["rev-list", "--count", range])?.trim();
      return n ? Number(n) : null;
    };
    out.aheadCount = out.branch && out.branch !== out.baseBranch ? count(`${out.baseBranch}..HEAD`) : null;
    out.unpushedCount = count("@{u}..HEAD");
    changed = known ?? changedPaths(root);
    out.changedCount = changed.size;
  }
  if (!selo) return out;
  // Where `.planning/` and its history are: the root, or the companion (BR-41: the root under `planning: project`).
  const planningIn = home && planningHome(root);
  const seloDir = planningIn || root;
  const toRoot = fromHome(root, planningIn || null);
  const planning = join(seloDir, ".planning");
  if (!existsSync(planning)) {
    out.error ??= "no .planning";
    return out;
  }
  try {
    // One pass over the log: each sheet's last commit, each subject's newest sha.
    const lastCommit = new Map();
    const subjects = new Map();
    let at = null;
    for (const line of (git(seloDir, ["log", "-2000", "--format=%x01%h%x09%cI%x09%s", "--name-only", "--relative"]) ?? "").split(/\r?\n/)) {
      if (line.startsWith("\x01")) {
        const [sha, date, ...rest] = line.slice(1).split("\t");
        at = { sha, subject: rest.join("\t"), at: date };
        if (!subjects.has(at.subject)) subjects.set(at.subject, sha);
      } else if (line && at && !lastCommit.has(toRoot(line))) lastCommit.set(toRoot(line), at);
    }
    const untracked = new Set(lines(git(seloDir, ["ls-files", "--others", "--exclude-standard", "--", ".planning/blueprints"])).map(toRoot));
    const rel = (f) => fromCheckout(root, f);
    out.blueprints = walk(join(planning, "blueprints"))
      .filter((f) => dirname(f) === join(planning, "blueprints"))
      .map((f) => ({ ...blueprintOf(rel(f), readFileSync(f, "utf8"), { subjects, draft: untracked.has(rel(f)) }), modifiedAt: mtime(f) }))
      .sort((a, b) => b.name.localeCompare(a.name));
    const open = out.blueprints.filter((b) => !["done", "legacy"].includes(b.state));
    out.sheets = [...walk(join(planning, "pages")), ...walk(join(planning, "domain"))].map((f) => {
      const s = sheetOf(rel(f), readFileSync(f, "utf8"));
      const key = s.component ? `${s.component}/${s.slug}` : s.slug;
      return { ...s, modifiedAt: mtime(f), lastCommit: lastCommit.get(s.file) ?? null, openBlueprints: open.filter((b) => b.sheets.includes(key) || b.delta.some((d) => d.sheet === key)).map((b) => b.name) };
    });
    const mockups = join(planning, "mockups");
    out.mockups = existsSync(mockups)
      ? readdirSync(mockups).filter((n) => n.endsWith(".html")).sort().map((n) => mockupOf(toRoot(`.planning/mockups/${n}`), headOf(join(mockups, n)), changed))
      : [];
    const sessions = liveSessions(dir, root);
    for (const b of out.blueprints) b.sessions = sessions.filter((s) => s.current?.blueprint === b.name).map((s) => s.sessionId);
  } catch (e) {
    out.error = e.message;
  }
  return out;
}

export const writeProject = (root, { dir = opsDir(), selo = true } = {}) => writeJson(join(dir, "projects", `${rootKey(root)}.json`), scanProject(root, { dir, selo }));

// ---------- the session file (§5) ----------

// Wrapper tags the harness puts around a prompt: a pasted block is the person's text, any other leading
// block (a view context, a reminder) is not. Stripped before the 200-character cut, which a long block ate whole.
const UNWRAP = new Set(["pasted_content"]);
export function stripWrappers(prompt) {
  let text = String(prompt ?? "").trimStart();
  for (;;) {
    const open = /^<([a-zA-Z][\w-]*)(?:\s[^>]*)?>/.exec(text);
    if (!open) return text;
    const name = open[1];
    const rest = text.slice(open[0].length);
    const close = rest.indexOf(`</${name}>`);
    // An unclosed tag is the person's own text.
    if (close < 0) return text;
    text = (UNWRAP.has(name) ? rest.slice(0, close) + rest.slice(close + name.length + 3) : rest.slice(close + name.length + 3)).trimStart();
  }
}

// §5.2: the run a prompt opens. `root` resolves a blueprint path to read its Progress; a plain root (`selo` false) opens `free` runs only.
export function parsePrompt(prompt, root, selo = true, env = process.env) {
  const clean = stripWrappers(prompt);
  const m = /^\s*\/selo(?:-flow)?:([\w-]+)\b\s*([\s\S]*)$/.exec(clean);
  const skill = selo && m && skillOf(m[1]) ? m[1] : null;
  // `lane`: the reading of selo-ops 2.4.0, kept one version for older readers (`/selo:run` was `free`).
  const lane = skill && skill !== "run" ? skill : "free";
  const rest = (skill ? m[2] : clean).trim();
  const file = /(\S*\.planning\/blueprints\/[^\s/]+\.md)/.exec(slash(rest))?.[1] ?? null;
  // From the root, else from a detached root's home (a skill names selo's files as at the root).
  const at = file && root ? [resolve(root, file), ...(skill && planningHome(root) ? [resolve(planningHome(root), file)] : [])].find(existsSync) : null;
  const text = at ? readFileSync(at, "utf8") : null;
  const stage = /(?:—|--)\s*stage\s+(\d+)/.exec(rest)?.[1];
  // `mode`: read from the whole text, before `request` is cut at 200 characters; the prompt's suffix, as it says it: `--{name}`, or the old ` — {name}`.
  // The questions: `--questions {v}`, else `--autonomous` (none); a `pilot` with neither takes the person's SELO_QUESTIONS, else SELO_PILOT=auto
  // for one version (selo-flow's scripts/settings.mjs, which this plugin cannot import). none → autonomous, unforeseen → unforeseen, business → business, all or unknown → null.
  const questions = /(?:—|--)\s*questions\s+(\w+)/.exec(rest)?.[1]
    ?? (/(?:—|--)\s*autonomous\b/.test(rest) ? "none" : skill === "pilot" ? env.SELO_QUESTIONS || (env.SELO_PILOT === "auto" ? "none" : "all") : "all");
  const mode = skill === "fastlane" && /(?:—|--)\s*iterate\b/.test(rest) ? "iterate" : !skill ? null : questions === "none" ? "autonomous" : questions === "unforeseen" || questions === "business" ? questions : null;
  const run = { lane, flow: skillOf(skill)?.flow ?? "free", skill, mode, request: rest.slice(0, 200), blueprint: file ? basename(file, ".md") : null, step: null, lastStep: null };
  if (skill === "build") Object.assign(run, { step: stage ? `stage:${stage}` : text ? stepOf(text) : "stage:1", lastStep: stage ? `stage:${stage}` : null });
  else if (skill === "pilot") run.step = file ? (text ? stepOf(text) : "stage:1") : null;
  else if (skill === "review") run.step = file ? "review" : null;
  else run.blueprint = null;
  return run;
}

// §5.3: where the run stands at the end of a turn, from its last message and the turn's wrap_up ask and recap.
// The shapes are read by footer.mjs, the one set of regexes Selo Ops' web mirrors.
// `status`, the turn's one-line recap: the footer's recap line, else the last `Status:` line, else the wrap_up recap.
// `actions`, the wrap_up box's buttons, kept with its ask.
export function classifyEnd(message, ask = null, wrapRecap = null, actions = []) {
  const shape = shapes(message);
  const end = phaseOf(shape, ask, ask ? actions : []);
  const status = end.recap?.text ?? shape.status ?? (wrapRecap ? String(wrapRecap).trim() : null);
  return { ...end, status: status ? status.slice(0, 300) : null };
}

function phaseOf({ done, commit, body }, ask, actions) {
  // A valid footer is never a question: an « Open questions » heading quoted in a report must not hold the job open.
  if (done) {
    const recap = { text: done.recap, commits: done.commits, changelogEntry: done.changelog };
    return { phase: "job-done", recap, next: done.next.map((n) => ({ text: n.summary, prompt: n.prompt })), pendingCommit: null, question: null, actions: [] };
  }
  if (commit) return { phase: "awaiting-commit", pendingCommit: commit, question: ask ? String(ask).slice(0, 200) : null, actions, recap: null, next: [] };
  const last = body.at(-1) ?? "";
  const q = ask || (last.endsWith("?") ? last : openQuestion(body.slice(-15)));
  if (q) return { phase: "awaiting-answer", question: String(q).slice(0, 200), actions, pendingCommit: null, recap: null, next: [] };
  return { phase: "turn-ended", pendingCommit: null, question: null, actions: [], recap: null, next: [] };
}

// The question under an open-questions heading (« À trancher : », `## Open questions`): the first later line ending with `?`,
// else a list item right under it. Null when none follows, or when the term only opens a sentence (« - **À trancher plus tard** : … »).
function openQuestion(body) {
  const at = body.findIndex((l) => /^[\s#*_-]*(à trancher|to decide|open questions?)\b/i.test(l) && (l.startsWith("#") || l.replace(/[*_\s]+$/, "").endsWith(":")));
  if (at < 0) return null;
  const after = body.slice(at + 1);
  return after.find((l) => l.endsWith("?")) ?? (/^([-*]|\d+[.)])\s/.test(after[0] ?? "") ? after[0] : null);
}

// The wrap_up box's buttons: an answer's `label` and `message`, or an app action (`commit`…) whose label the app ignores.
export function wrapActions(input) {
  const text = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);
  return (Array.isArray(input) ? input : [])
    .map((a) => ({ label: text(a?.label), message: text(a?.message), action: text(a?.action) }))
    .filter((a) => a.label || a.action)
    .slice(0, 2);
}

// §5.5: can the person close the session. A plain root has no done footer: an ended turn does not block there.
export function closeOf(s) {
  const cur = s.runs.find((r) => !r.agentId) ?? null;
  const blockers = [];
  if (cur?.phase !== "job-done" && s.selo !== false) blockers.push("not-done");
  if (cur?.pendingCommit) blockers.push("pending-commit");
  if (cur?.phase === "awaiting-answer") blockers.push("question");
  if (s.dirtyFiles.length) blockers.push("dirty-files");
  if (s.backgroundTasks.some((t) => t.status === "running")) blockers.push("background-tasks");
  if (s.runs.some((r) => r.agentId && r.phase === "working")) blockers.push("subagents");
  return { ok: blockers.length === 0, blockers };
}

// The session's recap: each main run's last word, oldest first, and what they committed. Set at each Stop; `final` at SessionEnd.
export function sessionRecap(s, final = false) {
  const runs = s.runs.filter((r) => !r.agentId).reverse();
  if (!runs.length) return null;
  const seen = new Set();
  const commits = runs.flatMap((r) => r.commits ?? []).filter((c) => !seen.has(c.sha) && seen.add(c.sha)).map((c) => ({ sha: c.sha, subject: c.subject }));
  return {
    at: now(),
    final,
    runs: runs.map((r) => ({ id: r.id, request: r.request, phase: r.phase, text: r.recap?.text ?? r.status ?? null })),
    commits,
    changelogEntries: runs.map((r) => r.recap?.changelogEntry).filter(Boolean),
  };
}

export const newSession = (id, root) => ({
  schemaVersion: SCHEMA, writtenAt: now(), writtenBy: VERSION, sessionId: id, root: normRoot(root), rootKey: rootKey(root), selo: true, repo: null, startedAt: now(), status: "live",
  transcriptPath: null, model: null, permissionMode: null, effort: null, pendingAgents: [], touchedFiles: [], dirtyFiles: [], backgroundTasks: [], close: { ok: false, blockers: ["not-done"] }, runs: [], current: null, ask: null, wrapRecap: null, wrapActions: [], recap: null, usage: null, context: null,
});

const openRun = (s, fields, agentId = null) => {
  const since = now();
  const run = { id: `${s.sessionId}:${Date.parse(since)}`, agentId, agentType: null, lane: "free", flow: "free", skill: null, mode: null, request: "", task: null, blueprint: null, sheets: [], step: null, lastStep: null, substep: null, error: null, phase: "working", pendingCommit: null, question: null, actions: [], recap: null, status: null, next: [], commits: [], resumePrompt: null, prompt: null, requestedModel: null, usage: null, transcriptFrom: null, trail: [], trailCut: false, since, updatedAt: since, ...fields };
  s.runs = [run, ...s.runs].slice(0, MAX_RUNS);
  return run;
};
const mainRun = (s) => s.runs.find((r) => !r.agentId) ?? null;
const runOf = (s, agentId) => (agentId ? s.runs.find((r) => r.agentId === agentId) ?? openRun(s, {}, agentId) : mainRun(s));
// An orchestrator stands for its subagents: its skill and step are the ones of the subagent it spawned last.
// A tool skill with no blueprint (a try) keeps the orchestrator's step.
const standFor = (main, p, t) => Object.assign(main, { skill: p.skill, step: p.step ?? (skillOf(p.skill).kind === "tool" ? main.step : null), blueprint: main.blueprint ?? p.blueprint, updatedAt: t });
const addSheets = (run, sheets) => (run.sheets = [...new Set([...run.sheets, ...sheets.filter(Boolean)])]);

// A selo skill on a run (`p` from parsePrompt): a run with no skill yet takes it whole, as its prompt would have;
// later, `skill` is replaced, `flow` set by the first lane skill only, a build's step taken.
const setSkill = (run, p) => {
  if (!run.skill && flowOf(run) === "free") return Object.assign(run, p);
  run.skill = p.skill;
  if (flowOf(run) === "free") run.flow = p.flow;
  if (p.step) run.step = p.step;
  run.blueprint ??= p.blueprint;
  run.mode ??= p.mode;
};
// A tool skill has no end event: the run's lane skill comes back at its next mark or its done footer.
// An orchestrator's main run keeps its subagent's skill.
const laneOf = (run) => {
  if (skillOf(run.skill)?.kind !== "tool" || (orchestrates(run) && !run.agentId)) return run.skill;
  return [...(run.trail ?? [])].reverse().find((x) => skillOf(x.skill)?.kind === "lane")?.skill ?? (skillOf(run.lane)?.kind === "lane" ? run.lane : run.skill);
};
const laneBack = (run) => {
  run.skill = laneOf(run);
};
// A mark on the run of `agentId` (§5.4): its substep and sheets. An orchestrator stands for its subagents: their marks are its marks too.
const markRun = (s, agentId, substep, sheets = [], run = runOf(s, agentId)) => {
  const main = mainRun(s);
  laneBack(run);
  const auto = agentId && orchestrates(main);
  if (auto && run.skill) main.skill = run.skill;
  for (const r of auto ? [run, main] : [run]) {
    if (SUBSTEPS.includes(substep)) r.substep = substep;
    addSheets(r, sheets);
    r.updatedAt = now();
  }
};
// A mark the feed derives from what it already sees (`review`, `try`, `merge`, `commit`): only on a fastlane's or a build's run.
const derivedMark = (s, agentId, substep) => {
  const run = s.selo && (agentId ? s.runs.find((r) => r.agentId === agentId) : mainRun(s));
  if (run && ["fastlane", "build"].includes(laneOf(run))) markRun(s, agentId, substep, [], run);
};
const MERGE = /\bspec-check\.mjs\b[^;&|\n]*\s--merge\b/;
// selo-flow's end of a work in a worktree: its script squashes and prints git's `[branch sha] subject` itself.
const FINISH = /\blanding\.mjs["']?\s+finish\b/;
// A guided review's mark (selo-flow's rules-guided-review.md): `ops.mjs guided-review {open|done} "{list file}"`, the path its last argument.
const GUIDED = /ops\.mjs["']?\s+guided-review\s+(open|done)\b([^;&|\n]*)/;
const LIST_MAX = 256 * 1024;
// The run's guided review, its list copied from the list file at each mark; a missing, oversized or malformed file keeps the last.
const guidedRun = (run, step, args, root) => {
  const arg = /(?:"([^"]+)"|'([^']+)'|(\S+))\s*$/.exec(args.trim());
  const path = arg && (arg[1] ?? arg[2] ?? arg[3]);
  if (!run || !path) return;
  // Git Bash writes `/c/…` for `C:/…`.
  const file = resolve(root, process.platform === "win32" ? path.replace(/^\/([a-z])\//i, "$1:/") : path);
  try {
    if (statSync(file).size > LIST_MAX) return;
  } catch {
    return;
  }
  const list = readJson(file);
  if (!list || typeof list !== "object" || Array.isArray(list) || !Array.isArray(list.files)) return;
  laneBack(run);
  run.guidedReview = { step, file: slash(path), list, at: now() };
  run.updatedAt = run.guidedReview.at;
};
const isReviewer = (i) => String(i.subagent_type ?? "").replace(SELO_PREFIX, "") === "reviewer" || /^reviewer\b/i.test(String(i.description ?? ""));
const isTry = (i, cmd) => /\btry$/i.test(String(i.description ?? "").trim()) || /^\/selo(?:-flow)?:try\b/.test(cmd ?? "");
// The trail: one entry at each change of skill, step, substep or phase; the flat fields are its last entry.
// A run written before 2.5.0 gets none: its history is unknown.
export const syncTrail = (run, at = now()) => {
  const trail = run.trail;
  if (!Array.isArray(trail)) return;
  const last = trail.at(-1);
  const entry = { at, skill: run.skill ?? null, step: run.step ?? null, substep: run.substep ?? null, phase: run.phase };
  run.trailCut ??= false;
  if (last && ["skill", "step", "substep", "phase"].every((k) => last[k] === entry[k])) return;
  trail.push(entry);
  if (trail.length > TRAIL_MAX) {
    trail.splice(0, trail.length - TRAIL_MAX);
    run.trailCut = true;
  }
};

// A background subagent's end comes back as a prompt holding nothing but `<task-notification>` blocks (§5.5 of the 2.2 proposal).
export const isTaskNotification = (prompt) =>
  /<task-notification>/.test(prompt ?? "") && !stripWrappers(String(prompt).replace(/<task-notification>[\s\S]*?<\/task-notification>/g, "")).trim();

// The agent a hand-back comes from, when the prompt holds nothing but `<agent-message from="…">` blocks,
// after the harness's blocks, the "Another Claude session sent a message:" preamble and the harness's trailing
// paragraph (only its own line: any text after it is the person's); else null. Read on the raw prompt:
// stripWrappers would drop a leading `<agent-message>` block whole, as the hook gets it (no preamble).
export function handBackFrom(prompt) {
  const text = String(prompt ?? "");
  const from = /<agent-message from="([^"]+)"/.exec(text)?.[1];
  if (!from) return null;
  const rest = text
    .replace(/<agent-message\b[\s\S]*?(?:<\/agent-message>|$)/g, "")
    .replace(/Another Claude session sent a message:/g, "")
    .replace(/^That "other Claude session" is an agent working inside this same session\b.*$/gm, "");
  return stripWrappers(rest).trim() ? null : from;
}

// What a prompt does to the main run: `keep` it (an answer, a hand-back, a task notification) or `open` a new one.
// Called before the lock (to read the settled run's slice) and under it (to apply the prompt), on the same rules.
export function promptAction(s, prompt, root) {
  const cur = mainRun(s);
  if (isTaskNotification(prompt)) return { kind: "keep", cur, p: null };
  // A subagent's hand-back comes as a prompt: it continues the main run, it asks nothing.
  const from = handBackFrom(prompt);
  if (from && cur && s.runs.some((r) => r.agentId === from)) return { kind: "keep", cur, p: null };
  const p = parsePrompt(prompt, root, s.selo);
  // A short `/fastlane …` comes raw: it opens a run (retagged from the transcript), it answers nothing.
  const short = s.selo && skillOf(/^\/([\w-]+)(?=\s|$)/.exec(stripWrappers(prompt))?.[1]);
  // A prompt that answers the run (a commit's yes, an answer, a word after an Esc) keeps it.
  if (!p.skill && !short && cur && ["awaiting-commit", "awaiting-answer", "working"].includes(cur.phase)) return { kind: "keep", cur, p };
  return { kind: "open", cur, p };
}

// A run's usage set, the session's totals moved by the difference: a run dropped past MAX_RUNS keeps its share.
const setUsage = (s, run, usage) => {
  s.usage = addUsage(subUsage(s.usage, run.usage), usage);
  run.usage = usage;
};

// A usage read before the lock lands only on the run it was read for: a main run by its id and transcriptFrom, a subagent run by its agent.
const applyRead = (s, read) => {
  if (!read) return;
  const run = read.runId === null
    ? s.runs.find((r) => r.agentId === read.agentId)
    : s.runs.find((r) => r.id === read.runId && (r.agentId ?? null) === read.agentId && (r.transcriptFrom ?? null) === read.from);
  if (run) setUsage(s, run, read.usage);
};

const sizeOf = (path) => {
  try {
    return path ? statSync(path).size : 0;
  } catch {
    return 0;
  }
};

// Before the lock (§5.3 of the 2.2 proposal): the slice of the run this hook reads, and the transcript's size
// at a prompt. `s` is the session file as read without the lock. Returns the `ctx` of applyHook.
// A main run's usage on its slice [transcriptFrom, to). A run written by 1.0.0 has no transcriptFrom: it gets
// no usage, never the whole transcript. An empty slice (the transcript replaced) changes nothing.
const mainRead = (path, run, to, settled) => {
  if (!run || run.transcriptFrom == null || !path) return null;
  try {
    const { text, partial } = readSlice(path, run.transcriptFrom, to);
    if (!text) return null;
    return { runId: run.id, agentId: null, from: run.transcriptFrom, usage: readUsage(text, { prompts: true, settled, partial }) };
  } catch {
    return null; // the next read catches up
  }
};

// A subagent's title and requested model from the meta file beside its transcript, its prompt from its first user row.
export function agentOf(path, text) {
  let meta = {};
  try {
    meta = JSON.parse(readFileSync(path.replace(/\.jsonl$/, ".meta.json"), "utf8"));
  } catch {
    // no meta file: the Agent call's description stays
  }
  let prompt = null;
  for (const line of text.split("\n")) {
    if (!line.includes('"user"')) continue;
    try {
      const row = JSON.parse(line);
      if (row.type !== "user") continue;
      const c = row.message?.content;
      prompt = (typeof c === "string" ? c : Array.isArray(c) ? c.filter((p) => p?.type === "text").map((p) => p.text).join("\n") : "").slice(0, PROMPT_CAP) || null;
      break;
    } catch {
      // a line being written
    }
  }
  return { task: meta.description ? String(meta.description).slice(0, 200) : null, requestedModel: meta.model ? String(meta.model) : null, prompt };
}

const ROW = /"type"\s*:\s*"(?:assistant|user)"/;

// The selo skill a run's prompt typed as a command, from the run's first user rows (before any assistant row):
// `/selo-flow:{name}` (`/selo:{name}` before 3.0.0), or a short `/{name}` whose next row's skill base directory is the selo plugin's (not a project's
// own `.claude/skills/{name}`, nor another plugin's). `seen`: the prompt's row is in the text.
export function commandOf(text) {
  let cmd = null;
  let seen = false;
  for (const line of text.split("\n")) {
    if (!ROW.test(line)) continue;
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      continue; // a line cut by the read
    }
    if (row.type === "assistant") break;
    if (row.type !== "user" || row.isSidechain) continue;
    const c = row.message?.content;
    const t = typeof c === "string" ? c : Array.isArray(c) ? c.filter((p) => p?.type === "text").map((p) => p.text ?? "").join("\n") : "";
    if (cmd) {
      const base = /^Base directory for this skill:\s*(.+)$/m.exec(t)?.[1].trim();
      if (base) return { seen, cmd: /[\\/]selo(?:-flow)?(?:[\\/]\d[\w.-]*)?[\\/]skills[\\/]([\w-]+)[\\/]?$/.exec(base)?.[1] === cmd.name ? cmd : null };
      continue;
    }
    if (!t.trim() || t.startsWith("<local-command-")) continue;
    seen = true;
    const name = /<command-name>\/?([^<]+)<\/command-name>/.exec(t)?.[1].trim();
    if (!name) return { seen, cmd: null };
    const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(t)?.[1].trim() ?? "";
    const short = name.replace(SELO_PREFIX, "");
    if (!skillOf(short)) return { seen, cmd: null };
    if (SELO_PREFIX.test(name)) return { seen, cmd: { name: short, args } };
    cmd = { name: short, args };
  }
  return { seen, cmd: null };
}

// A main run opened by a raw prompt that may be a short command: read once, at its first tool hook or its Stop.
const commandPending = (s, run) => s.selo !== false && run && !run.agentId && run.flow === "free" && !run.skill && run.phase === "working" && !run.commandRead && run.transcriptFrom != null;

const commandRead = (path, run) => {
  try {
    const { text } = readSlice(path, run.transcriptFrom, run.transcriptFrom + 256 * 1024);
    return { runId: run.id, ...commandOf(text) };
  } catch {
    return null;
  }
};

export function readFor(s, e, root) {
  const path = e.transcript_path ?? s.transcriptPath;
  const main = mainRun(s);
  const command = ["PreToolUse", "PostToolUse", "Stop"].includes(e.hook_event_name) && !e.agent_id && path && commandPending(s, main) ? commandRead(path, main) : null;
  return { ...readEvent(s, e, root, path), command };
}

function readEvent(s, e, root, path) {
  const event = e.hook_event_name;
  if (event === "UserPromptSubmit") {
    const size = sizeOf(path);
    const act = promptAction(s, e.prompt, root);
    return { size, opens: act.kind === "open", read: act.kind === "open" ? mainRead(path, act.cur, size, true) : null };
  }
  // The baseline is read once, before the lock.
  if (event === "Stop") return { read: mainRead(path, mainRun(s), null, false), baseline: s.context?.baseline ?? (path ? firstContext(path) : null) };
  if (event === "SessionEnd") return { read: mainRead(path, mainRun(s), null, true) };
  if (event === "SubagentStop" && e.agent_id && e.agent_transcript_path) {
    const { text, partial } = readSlice(e.agent_transcript_path, 0, null);
    if (!text) return {};
    // Matched by its agent alone: its run may not be in the file read without the lock yet.
    return { read: { runId: null, agentId: e.agent_id, from: null, usage: readUsage(text, { prompts: false, sidechain: true, settled: true, partial }) }, agent: agentOf(e.agent_transcript_path, text) };
  }
  return {};
}

// The assistant messages of a transcript, newest first, read from its tail.
function* assistantTail(path) {
  let text;
  try {
    const size = statSync(path).size;
    const len = Math.min(size, 512 * 1024);
    const buf = Buffer.alloc(len);
    const fd = openSync(path, "r");
    readSync(fd, buf, 0, len, size - len);
    closeSync(fd);
    text = buf.toString("utf8");
  } catch {
    return; // no transcript
  }
  for (const line of text.split("\n").reverse()) {
    if (!line.includes('"assistant"')) continue;
    try {
      const e = JSON.parse(line);
      if (e.type === "assistant" && e.message && !e.isSidechain) yield e.message;
    } catch {
      // a line cut by the tail read
    }
  }
}

// The last assistant text of a transcript: for a Stop input without last_assistant_message.
export function lastAssistantText(path) {
  for (const { content } of assistantTail(path)) {
    const text = Array.isArray(content) ? content.filter((c) => c.type === "text").map((c) => c.text).join("\n") : typeof content === "string" ? content : "";
    if (text.trim()) return text;
  }
  return null;
}

// The model of the last assistant message; no hook input carries it (SessionStart rarely does).
export function lastModel(path) {
  for (const { model } of assistantTail(path)) if (model && model !== "<synthetic>") return model;
  return null;
}

const contextOf = (u) => (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);

// The lead's context now: what its last API call sent (input, cache read, cache write), and that call's model.
export function lastContext(path) {
  for (const { model, usage: u } of assistantTail(path)) {
    if (!u || model === "<synthetic>") continue;
    return { tokens: contextOf(u), model: model ?? null };
  }
  return null;
}

// The tokens of the session's first API call: the base instructions (system prompt, tools, instruction files)
// and the first prompt, re-read on every later call. From the transcript's first 2 MB.
export function firstContext(path) {
  const { text } = readSlice(path, 0, 2 * 1024 * 1024);
  for (const line of text.split("\n")) {
    if (!line.includes('"assistant"')) continue;
    try {
      const row = JSON.parse(line);
      const u = row.message?.usage;
      if (row.type === "assistant" && !row.isSidechain && u && row.message.model !== "<synthetic>")
        return { input: u.input_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0, output: u.output_tokens ?? 0 };
    } catch {
      // a line cut by the read
    }
  }
  return null;
}

const dirtyOf = (root, touched, changed = changedPaths(root)) => touched.filter((f) => changed.has(f));

// The command with each quoted string's inside masked, its length kept: a `-m` or a `;` inside a message never counts.
const masked = (command) => command.replace(/"(?:\\.|[^"\\])*"|'[^']*'/g, (q) => q[0] + "_".repeat(q.length - 2) + q[0]);

// Each `git commit` of a shell command: `from`, where its arguments start; `part`, its masked arguments up to the end
// of its command (`;`, a pipe, `&&`, a new line; never the `&` of `2>&1`); `cut` when its output goes to a pipe or a
// file, which may drop git's `[branch sha]` line; `dir`, the folder it commits in, from the working folder: its
// `git -C {dir}`, else the last `cd {dir}` before it, else ".".
const commitParts = (command) => {
  const mask = masked(command);
  const raw = (at, len) => command.substr(at, len).replace(/^(["'])(.*)\1$/s, "$2");
  return [...mask.matchAll(/\bgit(?:\s+-[Cc]\s+\S+|\s+--?[\w-]+(?:=\S*)?)*\s+commit\b/g)].map((m) => {
    const from = m.index + m[0].length;
    const end = mask.slice(from).search(/[;\n|]|&&|(?<!>)&(?![>&])/);
    const part = mask.slice(from, end < 0 ? undefined : from + end);
    const cut = (end >= 0 && mask[from + end] === "|" && mask[from + end + 1] !== "|") || /(?:^|\s)[1&]?>>?(?!&)/.test(part);
    const c = /\s-C\s+(\S+)/.exec(m[0]);
    const cd = [...mask.slice(0, m.index).matchAll(/\bcd\s+([^\s;&|]+)/g)].at(-1);
    const dir = c ? raw(m.index + c.index + c[0].length - c[1].length, c[1].length) : cd ? raw(cd.index + cd[0].length - cd[1].length, cd[1].length) : ".";
    return { from, part, cut, dir };
  });
};

// A message's subject as git's `%s` gives it: its first paragraph, lines joined.
const subjectOf = (text) => text.trim().split(/\r?\n\s*\r?\n/)[0].split(/\r?\n/).map((l) => l.trim()).join(" ");

// The body of the first heredoc in `text` (`<<'EOF'`, `<<-EOF`): its lines up to its end line; null without one.
const heredocOf = (text) => /<<-?\s*(['"]?)(\w+)\1[^\n]*\n([\s\S]*?)\n[ \t]*\2[ \t]*(?:\n|\)|$)/.exec(text)?.[3] ?? null;

// The subject of each `git commit` of a shell command: from its first `-m` (or `--message`), a heredoc inside it
// (`-m "$(cat <<'EOF' …)"`) read; else from `-F -` fed by a heredoc, or from the file of `-F` (`--file`) that `read`
// returns, a literal path only (`$T/msg.txt` gives none).
export const commitSubjects = (command, read = () => null, parts = commitParts(command)) => {
  const mask = masked(command);
  const subjects = [];
  for (const { from, part } of parts) {
    let text = null;
    const flag = /(?:^|\s)(?:-[A-Za-z]*m|--message)(?:=|\s*)(?=["'])/.exec(part);
    if (flag) {
      const at = from + flag.index + flag[0].length;
      const quote = command[at];
      text = command.slice(at + 1, mask.indexOf(quote, at + 1));
      // Inside double quotes the shell drops the backslash before `"`, `\`, `$` and a backtick.
      if (quote === '"') text = text.replace(/\\(["\\$`])/g, "$1");
      text = heredocOf(text) ?? text;
    } else {
      const file = /(?:^|\s)(?:-[A-Za-z]*F|--file)(?:=|\s*)(\S+)/.exec(part)?.[1];
      if (file === "-") text = part.includes("<<") ? heredocOf(command.slice(from)) : null;
      else if (file && !/[$`"'*?~]/.test(file)) text = read(file);
    }
    const subject = text ? subjectOf(text) : "";
    if (subject) subjects.push(subject);
  }
  return subjects;
};

// How recent a commit must be to be taken by its subject: the command that made it has just ended.
const RECENT_MS = 10 * 60 * 1000;

// The commits a `git commit` command made, oldest first; null when git cannot be read.
// git prints `[branch sha] subject` for each loud commit: those shas are this command's, never another session's
// that landed meanwhile. A quiet commit (`-q`) or an output cut by a pipe (`| tail -3`) prints none: a recent
// commit whose subject is one of the command's subjects (`-m`, a heredoc, a readable `-F` file) is then this
// command's. An output where git says it committed nothing takes none. A command whose subjects cannot be read
// falls back to a recent HEAD when its output may be cut; a loud, uncut one with no `[branch sha]` made none.
// A detached root commits in two repositories: each `git commit` is read in the one its folder (`cwd`, then its `-C`
// or `cd`) lies in, the companion's (the clone `.selo/`, around a shared companion's project folder) marked
// `companion: true` (so is the vault's, for a home in it); elsewhere, every commit is read at the root.
export const commitsOf = (root, command, response, cwd = root) => {
  const parts = commitParts(command);
  const home = companionRepo(root, detachedHome(root));
  if (!home) return commitsIn(root, command, response, parts);
  const repoOf = (p) => (within(home, resolve(cwd, p.dir)) ? home : root);
  const repos = parts.length ? [...new Set(parts.map(repoOf))] : [root];
  const all = [];
  for (const repo of repos) {
    const found = commitsIn(repo, command, response, parts.filter((p) => repoOf(p) === repo));
    if (found === null) return null;
    all.push(...(repo === home ? found.map((c) => ({ ...c, companion: true })) : found));
  }
  return all;
};

// The commits the `parts` of a command made in the repository at `root`.
const commitsIn = (root, command, response, parts) => {
  const out = response == null ? "" : JSON.stringify(response);
  const printed = [...out.matchAll(/\[[^\]\s]+(?: \(root-commit\))? ([0-9a-f]{7,40})\]/g)].map((m) => m[1]);
  const read = (file) => {
    try {
      // Git Bash writes `/c/…` for `C:/…`.
      return readFileSync(resolve(root, process.platform === "win32" ? file.replace(/^\/([a-z])\//i, "$1:/") : file), "utf8");
    } catch {
      return null;
    }
  };
  const subjects = commitSubjects(command, read, parts);
  const isQuiet = /\s(?:-[A-Za-z]*q|--quiet)\b/.test(masked(command));
  const mayBeCut = response == null || isQuiet || parts.some((p) => p.cut);
  const failed = /nothing (?:added )?to commit|no changes added to commit|(?:"|\\n)(?:error|fatal):/.test(out);
  if (printed.length === 0 && subjects.length === 0 && (failed || !mayBeCut)) return [];
  const log = git(root, ["log", "-30", "--format=%h%x09%cI%x09%s%x00%B%x1e", "HEAD"]);
  if (log === null) return null;
  const recent = log.split("\x1e").map((entry) => entry.replace(/^\s+/, "")).filter(Boolean).map((entry) => {
    const [meta, body = ""] = entry.split("\0");
    const [sha, at, ...rest] = meta.split("\t");
    return { sha, subject: rest.join("\t"), spec: /^Spec:\s*(.+)$/m.exec(body)?.[1].trim() ?? null, at };
  });
  const isPrinted = (sha) => printed.some((p) => p.startsWith(sha) || sha.startsWith(p));
  const bySubject = (c) => !failed && subjects.includes(c.subject) && Date.now() - Date.parse(c.at) < RECENT_MS;
  let found = recent.filter((c) => isPrinted(c.sha) || bySubject(c));
  // shortcut: "made during the command" is read as made in the last 10 minutes, so another session's commit on a
  // shared checkout in that window is taken too; a PreToolUse timestamp of the command would narrow it.
  if (found.length === 0 && printed.length === 0 && subjects.length === 0 && recent[0] && Date.now() - Date.parse(recent[0].at) < RECENT_MS) found = [recent[0]];
  // A subject made twice (a commit, then a retry) is this command's once: its newest.
  const seen = new Set();
  found = found.filter((c) => isPrinted(c.sha) || (!seen.has(c.subject) && seen.add(c.subject)));
  return found.reverse();
};

// A stage commit moves its run: to the next stage, the last one to review; the merge commit to `merge`.
const stepAfter = (run, subject, project) => {
  if (/^docs\([^)]+\): spec merged\b/.test(subject)) return "merge";
  const bp = project?.blueprints.find((b) => b.name === run.blueprint) ?? project?.blueprints.find((b) => b.stages.some((st) => st.commit === subject));
  const i = bp?.stages.findIndex((st) => st.commit === subject) ?? -1;
  if (i < 0) return null;
  run.blueprint ??= bp.name;
  return i + 1 < bp.stages.length ? `stage:${bp.stages[i + 1].number}` : "review";
};

const resumeOf = (run, root) => {
  if (!run?.blueprint) return null;
  const file = fromHome(root, planningHome(root))(`.planning/blueprints/${run.blueprint}.md`);
  return existsSync(resolve(root, file)) ? blueprintOf(file, readFileSync(resolve(root, file), "utf8")).next?.prompt ?? null : null;
};

// One hook: `s` is the session (mutated), `e` the hook's input, `ctx` what readFor read before the lock
// (`size`: the transcript's size at a prompt; `read`: a run's usage). Returns true when the project needs a rescan.
export function applyHook(s, e, root, ctx = {}) {
  const rescan = applyEvent(s, e, root, ctx);
  for (const r of s.runs) syncTrail(r);
  return rescan;
}

function applyEvent(s, e, root, ctx) {
  const event = e.hook_event_name;
  // A short command read from the transcript retags its run as its `/selo-flow:` form would have, before the event.
  const main = mainRun(s);
  if (ctx.command && main?.id === ctx.command.runId && commandPending(s, main)) {
    // The run was that skill from its prompt: its free entries leave the trail.
    if (ctx.command.cmd) Object.assign(main, parsePrompt(`/selo-flow:${ctx.command.cmd.name} ${ctx.command.cmd.args}`, root), { trail: [] });
    if (ctx.command.seen) main.commandRead = true;
  }
  const agentId = e.agent_id ?? null;
  if (e.permission_mode) s.permissionMode = e.permission_mode;
  const effort = e.effort?.level ?? (typeof e.effort === "string" ? e.effort : null);
  if (effort) s.effort = effort;
  if (e.transcript_path) s.transcriptPath = slash(e.transcript_path);
  s.root = normRoot(root);
  s.rootKey = rootKey(root);
  const t = now();
  const touch = (run) => run && (run.updatedAt = t);

  if (event === "SessionStart") {
    s.status = "live";
    if (e.model) s.model = typeof e.model === "string" ? e.model : e.model.id ?? s.model;
    const common = git(root, ["rev-parse", "--path-format=absolute", "--git-common-dir"])?.trim();
    s.repo = common ? normRoot(common) : null;
    // A start or a resume (`claude --resume`) loads the plugins installed now; a compaction or a clear keeps what the session loaded.
    if (!s.plugins || e.source === "startup" || e.source === "resume") s.plugins = pluginsOf(root);
    return true;
  }
  if (event === "UserPromptSubmit") {
    s.ask = null;
    s.wrapActions = [];
    const { kind, cur, p } = promptAction(s, e.prompt, root);
    if (kind === "keep") {
      if (cur) {
        Object.assign(cur, { phase: "working", pendingCommit: null, question: null, actions: [], error: null });
        touch(cur);
      }
      return false;
    }
    // The previous main run is settled on its slice up to now, then the new one starts where it ends.
    // When the read before the lock failed or kept the run (a prompt between the two), both are done here: rare.
    const path = e.transcript_path ?? s.transcriptPath;
    const size = ctx.size ?? sizeOf(path);
    applyRead(s, ctx.opens ? ctx.read : mainRead(path, cur, size, true));
    openRun(s, { ...p, transcriptFrom: size });
    return false;
  }
  // SubagentStart carries no prompt: the Agent call's task waits here for the subagent of its type.
  if (event === "PreToolUse" && (e.tool_name === "Agent" || e.tool_name === "Task")) {
    const i = e.tool_input ?? {};
    const task = String(i.description || i.prompt || "").slice(0, 200);
    const prompt = i.prompt ? String(i.prompt).slice(0, PROMPT_CAP) : null;
    // A step of pilot reads its SKILL.md, no Skill call: its typed `/selo-flow:{skill} …`, read on the whole prompt, stands for one.
    const cmd = s.selo && [...String(i.prompt ?? "").matchAll(/\/selo(?:-flow)?:([\w-]+)[^\n`]*/g)].find((m) => skillOf(m[1]))?.[0];
    const agent = { type: String(i.subagent_type || "general-purpose"), task, prompt, ...(cmd ? { cmd: cmd.slice(0, PROMPT_CAP) } : {}) };
    s.pendingAgents = [...(s.pendingAgents ?? []), agent].slice(-10);
    if (isReviewer(i)) derivedMark(s, agentId, "review");
    else if (isTry(i, cmd)) derivedMark(s, agentId, "try");
    return false;
  }
  if (event === "PreToolUse" && e.tool_name === "Skill") {
    // `selo-flow:fastlane` (`selo:` before 3.0.0), or the short `fastlane` when it is a selo skill's name.
    const name = String(e.tool_input?.skill ?? "").replace(SELO_PREFIX, "");
    if (!s.selo || !skillOf(name)) return false;
    // Before the skill is set: the mark brings the lane back, the try then replaces it.
    if (name === "try") derivedMark(s, agentId, "try");
    const p = parsePrompt(`/selo-flow:${name} ${e.tool_input?.args ?? ""}`, root);
    if (agentId) {
      const run = runOf(s, agentId);
      setSkill(run, p);
      touch(run);
      if (orchestrates(main)) standFor(main, p, t);
    } else if (main && main.phase === "working") {
      setSkill(main, p);
      touch(main);
    }
    return false;
  }
  if (event === "PostToolUse") {
    const tool = e.tool_name;
    if (tool === "Edit" || tool === "Write" || tool === "NotebookEdit") {
      const path = e.tool_input?.file_path ?? e.tool_input?.notebook_path;
      if (!path) return false;
      // A plain root has no blueprints nor sheets; a detached root's are under its home, read from there (a vault
      // home's files, outside the checkout, count as the checkout's).
      const home = s.selo ? detachedHome(root) : null;
      if (!within(root, resolve(root, path)) && !(home && within(home, resolve(root, path)))) return false;
      const rel = fromCheckout(root, resolve(root, path));
      s.touchedFiles = [...new Set([...s.touchedFiles, rel])];
      const run = runOf(s, agentId);
      if (!run) return false;
      // Under `planning: project` (BR-41), the root's `.planning/`, as attached.
      const ph = home && planningHome(root);
      const sel = ph ? (within(ph, resolve(root, path)) ? slash(relative(ph, resolve(root, path))) : null) : rel;
      const bp = s.selo && sel && /^\.planning\/blueprints\/([^/]+)\.md$/.exec(sel)?.[1];
      if (bp) run.blueprint = bp;
      const sheet = s.selo && sel && specSlug(sel);
      if (sheet && !sel.startsWith(".planning/features/")) addSheets(run, [sheet]);
      touch(run);
      return false;
    }
    if (tool === "mcp__ccd_turn__wrap_up") {
      if (!agentId) {
        s.ask = e.tool_input?.ask ? String(e.tool_input.ask) : null;
        s.wrapRecap = e.tool_input?.recap ? String(e.tool_input.recap) : null;
        s.wrapActions = wrapActions(e.tool_input?.actions);
      }
      return false;
    }
    const command = String(e.tool_input?.command ?? "");
    const mark = /ops\.mjs["']?\s+mark\s+([\w-]+)([^;&|\n]*)/.exec(command);
    if (mark && s.selo) markRun(s, agentId, mark[1], mark[2].trim().split(/\s+/).filter((w) => /^[\w/-]+$/.test(w)));
    const guided = GUIDED.exec(command);
    if (guided && s.selo) guidedRun(runOf(s, agentId), guided[1], guided[2], root);
    if (MERGE.test(command)) derivedMark(s, agentId, "merge");
    // A mark and its commit may share one command (`… mark commit; git commit …`): the commit still counts.
    if (!isCommit(command) && !FINISH.test(command)) return false;
    derivedMark(s, agentId, "commit");
    const run = runOf(s, agentId);
    const found = commitsOf(root, command, e.tool_response, e.cwd ?? root);
    if (!found || !run) return true;
    // The command may have failed: a commit found is then one this session already has.
    const fresh = found.filter(({ sha }) => !s.runs.some((r) => r.commits.some((c) => c.sha === sha)));
    if (fresh.length === 0) return false;
    for (const commit of fresh) {
      run.commits.push(commit);
      const spec = commit.spec && s.selo ? parseSpecLine(`Spec: ${commit.spec}`) : null;
      if (spec?.pending) run.blueprint ??= basename(spec.pending, ".md");
      addSheets(run, Object.keys(spec?.groups ?? {}));
      if (agentId && orchestrates(main)) main.commits.push(commit);
    }
    s.pendingStep = { agentId, subjects: fresh.map((c) => c.subject) };
    touch(run);
    return true;
  }
  if (event === "SubagentStart") {
    const type = String(e.agent_type ?? "");
    // A resumed subagent (SendMessage) is the same agent: its run goes on, moved first so MAX_RUNS keeps it, and its
    // next SubagentStop replaces its usage with the whole transcript; a second run would count it twice. No queued call is its.
    const known = agentId && s.runs.find((r) => r.agentId === agentId);
    if (known) {
      s.runs = [known, ...s.runs.filter((r) => r !== known)];
      Object.assign(known, { phase: "working", updatedAt: t });
      return false;
    }
    // shortcut: two calls of one type started together may swap tasks; upgrade if a SubagentStart ever carries its prompt.
    const pending = s.pendingAgents ?? [];
    const i = pending.findIndex((p) => p.type === type);
    const { task = null, prompt = null, cmd = null } = i >= 0 ? pending.splice(i, 1)[0] : {};
    s.pendingAgents = pending;
    const run = openRun(s, { agentType: type || null, request: type, task, prompt }, agentId);
    if (cmd) {
      const p = parsePrompt(cmd, root);
      setSkill(run, p);
      if (orchestrates(main)) standFor(main, p, t);
    }
    return false;
  }
  if (event === "SubagentStop") {
    const run = agentId && s.runs.find((r) => r.agentId === agentId);
    if (run) Object.assign(run, classifyEnd(e.last_assistant_message ?? lastAssistantText(e.agent_transcript_path)), { updatedAt: t });
    if (run?.phase === "job-done") laneBack(run);
    // Its own files are the truth: they fix a task swapped between two calls of one type.
    const a = ctx.agent;
    if (run && a) Object.assign(run, { task: a.task ?? run.task, prompt: a.prompt ?? run.prompt ?? null, requestedModel: a.requestedModel ?? run.requestedModel ?? null });
    applyRead(s, ctx.read);
    return false;
  }
  if (event === "Stop") {
    const cur = mainRun(s);
    if (cur) {
      Object.assign(cur, classifyEnd(e.last_assistant_message ?? lastAssistantText(e.transcript_path), s.ask, s.wrapRecap, s.wrapActions), { updatedAt: t });
      if (cur.phase === "job-done") laneBack(cur);
      cur.resumePrompt = resumeOf(cur, root);
    }
    // Read at Stop, the run may lack its last message: settled at the next run's prompt or at SessionEnd.
    applyRead(s, ctx.read);
    s.ask = null;
    s.wrapRecap = null;
    s.wrapActions = [];
    s.model = lastModel(e.transcript_path) ?? s.model;
    const context = lastContext(e.transcript_path);
    if (context) s.context = { ...context, baseline: s.context?.baseline ?? ctx.baseline ?? null };
    s.backgroundTasks =(e.background_tasks ?? []).map((b) => ({ id: String(b.id ?? ""), type: String(b.type ?? ""), status: String(b.status ?? ""), description: String(b.description ?? "") }));
    // A foreground subagent cannot outlive its turn: one with no SubagentStop (an Esc) is stopped.
    if (!s.backgroundTasks.some((b) => b.status === "running")) for (const r of s.runs) if (r.agentId && r.phase === "working") Object.assign(r, { phase: "stopped", updatedAt: t });
    // `ctx.defer`: the hook writes the phase first; handle settles the dirty files and the project right after.
    if (ctx.defer) {
      s.close = closeOf(s);
      s.recap = sessionRecap(s);
      return false;
    }
    s.dirtyFiles = dirtyOf(root, s.touchedFiles);
    s.close = closeOf(s);
    s.recap = sessionRecap(s);
    return true;
  }
  if (event === "StopFailure") {
    const cur = mainRun(s);
    if (cur) Object.assign(cur, { phase: "stopped", error: String(e.error?.message ?? e.error ?? e.message ?? "API error").slice(0, 500), updatedAt: t });
    return false;
  }
  if (event === "SessionEnd") {
    s.status = "ended";
    applyRead(s, ctx.read);
    for (const r of s.runs) if (r.phase === "working") Object.assign(r, { phase: "stopped", updatedAt: t });
    s.close = closeOf(s);
    s.recap = sessionRecap(s, true);
    return false;
  }
  return false;
}

// A commit's step move needs the rescanned project (its blueprints' stages): done after the scan.
const moveStep = (s, project) => {
  const p = s.pendingStep;
  delete s.pendingStep;
  if (!p) return;
  const run = p.agentId ? s.runs.find((r) => r.agentId === p.agentId) : mainRun(s);
  const main = mainRun(s);
  if (!run || !["blueprint", "pilot", "autopilot"].includes(flowOf(run))) return;
  // One command may chain several commits: the last one that moves a step wins.
  const step = (p.subjects ?? [p.subject]).reduce((last, subject) => stepAfter(run, subject, project) ?? last, null);
  if (!step) return;
  run.step = step;
  if (p.agentId && orchestrates(main)) Object.assign(main, { step, blueprint: main.blueprint ?? run.blueprint });
};

// Written under the lock: the session file, then the project file the scan gave.
const store = (s, dir, root, project) => {
  moveStep(s, project);
  for (const r of s.runs) syncTrail(r);
  s.writtenAt = now();
  s.writtenBy = VERSION;
  s.current = mainRun(s);
  writeJson(join(dir, "sessions", `${s.sessionId}.json`), s);
  // After the session file: the project's blueprints list the sessions working on them, this one included.
  if (project) {
    const live = liveSessions(dir, project.root);
    for (const b of project.blueprints) b.sessions = live.filter((x) => x.current?.blueprint === b.name).map((x) => x.sessionId);
    writeJson(join(dir, "projects", `${rootKey(root)}.json`), project);
  }
};

// The session's lock, whose folder goes with the session: a hook that waited for it while SessionEnd removed it takes it
// again. `fn` answers whether the session is over.
async function underLock(lock, fn, options) {
  let isIn = false;
  const run = () => ((isIn = true), fn());
  const over = await withLock(lock, run, options).catch((e) => {
    if (isIn || e.code !== "ENOENT") throw e;
    return withLock(lock, run, options);
  });
  if (!over) return;
  try {
    rmdirSync(lock);
  } catch {
    // another hook of the session holds it: not empty, it stays
  }
}

// `deadline`: when the lock must have been taken; a hook stops itself at 4.5 s. Its git work stops 0.3 s after it.
// A Stop writes the run's phase first (JSON and the transcript only); the dirty files and the project scan, which
// run git, come second, so a slow git never leaves the session at `working`.
export async function handle(e, { dir = opsDir(), deadline = Date.now() + 4000 } = {}) {
  if (!e.cwd || !e.session_id) return;
  setGitDeadline(deadline + 300);
  try {
    const { root, selo } = rootOf(e.cwd);
    const file = join(dir, "sessions", `${e.session_id}.json`);
    const lock = join(dir, "locks", String(e.session_id));
    const fresh = () => ({ ...newSession(e.session_id, root), ...(readJson(file) ?? {}), selo });
    const defer = e.hook_event_name === "Stop";
    // The transcript is read before the lock (each write is an atomic rename): a slow read never makes a
    // concurrent hook of the session wait for the lock and lose its write. Under it, only JSON is read and written.
    let ctx = {};
    try {
      ctx = readFor(fresh(), e, root);
    } catch {
      // no usage this time: the next Stop or the settling read catches up
    }
    // The read ate the hook's time: nothing is written rather than a write cut by the 4.5 s exit.
    if (Date.now() >= deadline) return;
    await underLock(
      lock,
      () => {
        const s = fresh();
        const rescan = applyHook(s, e, root, { ...ctx, defer });
        store(s, dir, root, rescan ? scanProject(root, { dir, selo }) : null);
        return s.status === "ended";
      },
      { timeoutMs: Math.min(2000, deadline - Date.now()), staleMs: 10000 },
    );
    if (e.hook_event_name === "SessionEnd") await pruneProjects(dir);
    if (!defer) return;
    // Second step, outside the lock: git. A git that failed or ran out of budget changes nothing.
    const changed = changedPathsOrNull(root);
    if (!changed) return;
    const project = scanProject(root, { dir, selo, changed });
    await underLock(
      lock,
      () => {
        const s = fresh();
        s.dirtyFiles = dirtyOf(root, s.touchedFiles, changed);
        s.close = closeOf(s);
        s.recap = sessionRecap(s);
        store(s, dir, root, project);
        return s.status === "ended";
      },
      { timeoutMs: Math.max(0, Math.min(2000, deadline + 300 - Date.now())), staleMs: 10000 },
    );
  } finally {
    setGitDeadline(Infinity);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const started = Date.now();
  const [mode, ...args] = process.argv.slice(2);
  if (mode === "scan") {
    try {
      const { root, selo } = rootOf(args[0] ?? process.cwd());
      writeProject(root, { selo });
    } catch {
      // read-only for its caller: nothing to report
    }
  } else if (mode === "hook") {
    // A hook never blocks nor slows the session: silent, exit 0, gives up after 4.5 s.
    setTimeout(() => process.exit(0), 4500).unref();
    try {
      let data = "";
      for await (const chunk of process.stdin) data += chunk;
      const e = JSON.parse(data.replace(/^\uFEFF/, "").trim() || "{}");
      const cmd = String(e.tool_input?.command ?? "");
      // Most Bash calls are neither a commit, a merge nor a mark, and any PreToolUse but Skill|Agent|Task (hooks.json
      // registers only those; an older install, any tool): they only read a short command, once per run, checked on the
      // file read without the lock; else they leave before any git or file work.
      const plainBash = e.hook_event_name === "PostToolUse" && /^(Bash|PowerShell)$/.test(e.tool_name) && !isCommit(cmd) && !FINISH.test(cmd) && !MERGE.test(cmd) && !/ops\.mjs["']?\s+mark\b/.test(cmd) && !GUIDED.test(cmd);
      if (plainBash || (e.hook_event_name === "PreToolUse" && !/^(Skill|Agent|Task)$/.test(e.tool_name))) {
        const s = readJson(join(opsDir(), "sessions", `${e.session_id}.json`));
        if (e.agent_id || !s?.runs || !commandPending(s, mainRun(s))) process.exit(0);
      }
      await handle(e, { deadline: started + 4000 });
    } catch {
      // fail silent
    }
  }
  // `mark` and `guided-review` do nothing: the PostToolUse hook reads their command.
  process.exit(0);
}
