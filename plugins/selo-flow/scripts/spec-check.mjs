#!/usr/bin/env node
// Checks a spec's ids and gives the next free ones; reads a blueprint's spec delta against the current specs.
// Usage: node spec-check.mjs {slug | path to a spec .md} [--cite "FR-13 BR-23"]
//        node spec-check.mjs --merge {blueprint .md}
//        node spec-check.mjs --renumber {slug | sheet .md}
//        node spec-check.mjs {slug} --read "{zone | ids}"   (or {slug}#{zone | id} --read)
//   {slug}   a page (`home`, `web/home`), a domain sheet (`todo`), or a 1.0 area (`.planning/features/{slug}/00_spec.md`);
//   --cite   ids that must exist (a commit's Spec: group);
//   the ids the spec cites in another file (`` `todo` BR-01 ``) must exist there (badCitations);
//   --merge  each delta line with its final id and its status (ok, conflict, missing, invalid); writes nothing.
//   --renumber  the ids the branch added that the base branch's sheet defines too, moved to the next free ones,
//            references included (renumber below); a sheet path may name another worktree's copy.
//   --read  those zones and rules alone, as text: a zone is a `##` heading of the sheet in kebab-case, the grammar of a
//            launch's `touches` in Selo Ops (`sessions-live#detail`, api/src/features/sessions/sessions.sheets.ts); never
//            more than a shell shows (MAX_READ): a longer zone is given as the first words of its rules, to ask by id.
// `next` also counts the ids of the same sheet in every other worktree of the repository (its working copy) and the
// `+` ids the open blueprints of every worktree propose for it, so two parallel works never pick the same id.
// A detached project's sheets and blueprints are read under its selo home (`.selo/`, or its folder `.selo/{folder}/` of a
// shared companion), and git runs in that repository
// (its worktrees, its base branch, its git dir); a home in the vault (`project` BR-37) is found from the project's
// checkout (the working folder), the vault's own folders naming no project; `--merge`'s `files` are from the checkout (`.selo/.planning/…`), as
// the export gives them, `--renumber`'s from the companion. Under `planning: project` (`project` BR-41), the sheets and
// blueprints are the checkout's own (`.planning/…` at its root), git runs in the project's repository, as attached.
// Prints JSON; exits 1 when a check fails, 2 on a usage error.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findPlanning, findRoot, readManifest } from "./manifest.mjs";

const KINDS = ["FR", "BR", "US", "Q"];
const ID = /\b(?:FR|BR|US|Q)-\d+\b/g;

const DEF = /^\s*-\s+\*\*((?:FR|BR|US|Q)-\d+)\*\*/gm;

export const idsIn = (text) => [...new Set(text.match(ID) ?? [])];

export function checkSpec(text, cited = []) {
  const defs = [...text.matchAll(/^\s*-\s+\*\*((?:FR|BR|US|Q)-\d+)\*\*(.*)$/gm)].map((m) => ({ id: m[1], rule: m[2].trim() }));
  const defined = defs.map((d) => d.id);
  const retired = idsIn(/^Retired:\s*(.*)$/m.exec(text)?.[1] ?? "");

  // A second definition with the same rule text is the same rule (two works merged it twice): not a duplicate id, but
  // `repeated`, one copy to delete.
  const rules = new Map();
  const duplicates = [];
  const repeated = [];
  for (const { id, rule } of defs) {
    if (!rules.has(id)) rules.set(id, new Set([rule]));
    else if (rules.get(id).has(rule)) repeated.push(id);
    else rules.get(id).add(rule), duplicates.push(id);
  }
  const seen = new Set(defined);
  const retiredReused = defined.filter((id) => retired.includes(id));
  // A cited id may be one this commit retires (`-FR-07`): retired counts as known.
  const missing = cited.filter((id) => !seen.has(id) && !retired.includes(id));

  const next = {};
  for (const k of KINDS) {
    const nums = [...defined, ...retired].filter((id) => id.startsWith(k + "-")).map((id) => Number(id.split("-")[1]));
    next[k] = `${k}-${String((nums.length ? Math.max(...nums) : 0) + 1).padStart(2, "0")}`;
  }
  const ok = !duplicates.length && !retiredReused.length && !missing.length;
  return { ok, duplicates, repeated, retiredReused, missing, next };
}

// Ids a spec cites in another file: `` `todo` BR-01 ``, `` (`todo` BR-01, BR-02) ``. load(slug) gives that file's text, or null.
// Each one must be defined there (a retired id is a dangling citation too).
const CITE = /`([\w/-]+)`((?:[ ,]*(?:and |to |et |à )?(?:FR|BR|US|Q)-\d+)+)/g;
export function checkCitations(text, load) {
  const bad = [];
  for (const [, slug, run] of text.matchAll(CITE)) {
    const target = load(slug);
    const defined = target == null ? [] : [...target.matchAll(/^\s*-\s+\*\*((?:FR|BR|US|Q)-\d+)\*\*/gm)].map((m) => m[1]);
    for (const id of idsIn(run)) if (!defined.includes(id) && !bad.some((b) => b.slug === slug && b.id === id)) bad.push({ slug, id, reason: target == null ? `no spec ${slug}` : `${id} is not in ${slug}` });
  }
  return bad;
}

// A `##` heading as a part's slug: sessions.sheets.ts in Selo Ops' api has the same function, keep both in step.
export const zoneSlug = (heading) => heading.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// The zones of a sheet, in its order: `{ slug, text }`, the heading included.
export function zonesOf(text) {
  const zones = [];
  for (const line of text.split(/\r?\n/)) {
    const heading = /^## +(.+)$/.exec(line)?.[1];
    if (heading !== undefined) zones.push({ slug: zoneSlug(heading), lines: [] });
    zones.at(-1)?.lines.push(line);
  }
  return zones.map(({ slug, lines }) => ({ slug, text: lines.join("\n").trim() }));
}

// A rule's definition with the indented lines under it, or null.
const ruleOf = (text, id) => new RegExp(`^[ \\t]*-[ \\t]+\\*\\*${id}\\*\\*.*(?:\\r?\\n[ \\t]+\\S.*)*`, "m").exec(text)?.[0] ?? null;

// Under the 30,000 characters a shell call shows of an output.
export const MAX_READ = 28_000;

// The parts of a sheet asked by --read: `{ text, missing }`, each missing one with its reason.
export function readParts(text, parts) {
  const zones = zonesOf(text);
  const retired = idsIn(/^Retired:\s*(.*)$/m.exec(text)?.[1] ?? "");
  const out = [];
  const missing = [];
  const later = [];
  let size = 0;
  for (const part of parts) {
    const isId = new RegExp(`^(?:${KINDS.join("|")})-\\d+$`).test(part);
    let found = isId ? ruleOf(text, part) : zones.filter((z) => z.slug === part).map((z) => z.text).join("\n\n") || null;
    if (found === null) {
      missing.push(`${part}: ${retired.includes(part) ? "retired" : isId ? "no such rule" : `no such zone (${zones.map((z) => z.slug).join(", ")})`}`);
      continue;
    }
    if (!isId && found.length > MAX_READ) {
      const heads = found.split(/\r?\n/).filter((l) => new RegExp(DEF.source).test(l)).map((l) => (l.length > 120 ? `${l.slice(0, 119)}…` : l));
      found = [`## ${part}: ${found.length} characters, too long for one read. Its rules, to ask by id:`, ...heads].join("\n");
    }
    if (size + found.length > MAX_READ) {
      later.push(part);
      continue;
    }
    size += found.length + 2;
    out.push(found);
  }
  if (later.length) out.push(`Left out, over one read, to ask apart: ${later.join(" ")}`);
  return { text: out.join("\n\n"), missing };
}

// The spec file of a slug, from the project's root: a page, else a domain sheet, else a 1.0 area; a path ending in .md as it is.
export const specPath = (arg, cwd = process.cwd()) => {
  if (arg.endsWith(".md")) return resolve(cwd, arg);
  const root = findPlanning(cwd) ?? cwd;
  const candidates = [join(root, ".planning", "pages", `${arg}.md`), join(root, ".planning", "domain", `${arg}.md`), join(root, ".planning", "features", arg, "00_spec.md")];
  return candidates.find((p) => existsSync(p)) ?? candidates[0];
};

// One delta line: `- {slug} {+|~|-} {ID} — {text}` or `- {slug} {+|~|-} Non-goal: {text}`.
const DELTA = /^-\s+(\S+)\s+([+~-])\s+(?:((?:FR|BR|US|Q)-\d+)\s+—\s+|(Non-goal)\s*[:—]\s*)(.*)$/;
const QUOTE = /[«“"]\s*([^»”"]*?)\s*[»”"]/g;
const norm = (s) => s.replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();

// The quoted "before" of a `~` or `-` line, cut on `…`: every piece must still be in the spec.
const beforePieces = (op, text) => {
  const side = op === "~" ? text.split(" → ")[0] : text;
  return [...side.matchAll(QUOTE)].flatMap((m) => m[1].split(/…|\.\.\./)).map(norm).filter(Boolean);
};

export function parseBlueprint(text) {
  const header = /^Pages:.*$/m.exec(text)?.[0] ?? "";
  const namesOf = (label) => [...(new RegExp(`${label}:([^·]*)`).exec(header)?.[1] ?? "").matchAll(/`([\w/-]+)`/g)].map((m) => m[1]);
  const section = /^## Spec delta\s*$([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(text)?.[1] ?? "";
  const lines = section.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith("- ")).map((raw) => {
    const m = DELTA.exec(raw);
    if (!m) return { raw, invalid: true };
    const [, slug, op, id, nonGoal, body] = m;
    return { raw, slug, op, id: id ?? null, nonGoal: Boolean(nonGoal), text: body, before: op === "+" ? [] : beforePieces(op, body) };
  });
  return { pages: namesOf("Pages"), domain: namesOf("Domain"), lines, merged: /^\s*-\s+\[x\]\s+Spec merged/im.test(text) };
}

// specs: { [slug]: current text, or null when the file does not exist yet }.
// nexts: { [slug]: a `next` map that replaces the spec's own (the CLI's, widened across worktrees) }.
export function planMerge(blueprintText, specs, nexts = {}) {
  const bp = parseBlueprint(blueprintText);
  const counters = {};
  const nextOf = (slug, kind) => {
    counters[slug] ??= Object.fromEntries(Object.entries(nexts[slug] ?? checkSpec(specs[slug] ?? "").next).map(([k, v]) => [k, Number(v.split("-")[1])]));
    return `${kind}-${String(counters[slug][kind]++).padStart(2, "0")}`;
  };
  const lines = bp.lines.map((l) => {
    if (l.invalid) return { raw: l.raw, status: "invalid", reason: "not a delta line" };
    const current = specs[l.slug] ?? null;
    const out = { slug: l.slug, op: l.op, id: l.id, final: l.id, status: "ok" };
    if (l.op === "+") {
      if (l.id) out.final = nextOf(l.slug, l.id.split("-")[0]);
      return out;
    }
    if (current === null) return { ...out, status: "missing", reason: `no spec ${l.slug}` };
    let where = norm(current);
    if (l.id) {
      const def = new RegExp(`^\\s*-\\s+\\*\\*${l.id}\\*\\*\\s+—\\s+(.*)$`, "m").exec(current);
      if (!def) return { ...out, status: "missing", reason: `${l.id} is no longer in ${l.slug}` };
      where = norm(def[1]);
    }
    const lost = l.before.filter((piece) => !where.includes(piece));
    return lost.length ? { ...out, status: "conflict", reason: `before text not found: « ${lost.join(" … ")} »` } : out;
  });
  const slugs = [...new Set(lines.filter((l) => l.slug).map((l) => l.slug))];
  const create = slugs.filter((s) => specs[s] == null).map((slug) => ({ slug, kind: bp.domain.includes(slug) ? "domain" : "page" }));
  // Highest id first, so a `to` is never a `from` still waiting: replacing them in this order never merges two ids.
  const num = (id) => Number(id.split("-")[1]);
  const renames = lines.filter((l) => l.op === "+" && l.id && l.final !== l.id).map(({ slug, id, final }) => ({ slug, from: id, to: final })).sort((a, b) => num(b.from) - num(a.from));
  const groups = slugs.map((s) => [s, ...lines.filter((l) => l.slug === s && l.final).map((l) => `${l.op}${l.final}`)]).filter((g) => g.length > 1);
  const specLine = groups.length ? `Spec: ${groups.map((g) => g.join(" ")).join(" · ")}` : null;
  const ok = !bp.merged && lines.every((l) => l.status === "ok");
  return { ok, merged: bp.merged, lines, create, renames, specLine };
}

// The slug of a page or domain sheet from its path, else null.
const slugOf = (projectRoot, file) => {
  const m = /^\.planning\/(?:pages\/(.+)|domain\/([^/]+))\.md$/.exec(relative(projectRoot, file).replace(/\\/g, "/"));
  return m && (m[1] ?? m[2]);
};

// The selo home holding `file`: the one around it, else the working folder's project's when `file` is under it (a
// home in the vault, outside the checkout), else the file's folder.
const homeFor = (file) => {
  const around = findPlanning(dirname(file));
  if (around) return around;
  const here = findPlanning(process.cwd());
  const rel = here ? relative(here, file) : "..";
  return here && !rel.startsWith("..") && !isAbsolute(rel) ? here : dirname(file);
};

// `next` widened by the other works of the repository: the same sheet in every worktree (its working copy) and the
// `+` ids the open blueprints of every worktree propose for its slug, but those of the blueprint named `self` (the one
// being merged, whatever its worktree). Missing worktrees, files or git: skipped silently.
export function nextAcrossWorktrees(file, next, self = null) {
  const projectRoot = homeFor(file);
  const git = (...args) => execFileSync("git", args, { cwd: projectRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  let top, porcelain;
  try {
    top = git("rev-parse", "--show-toplevel").trim();
    porcelain = git("worktree", "list", "--porcelain");
  } catch {
    return next;
  }
  const rel = relative(top, file);
  if (rel.startsWith("..") || isAbsolute(rel)) return next;
  const project = relative(top, projectRoot);
  const slug = slugOf(projectRoot, file);
  const read = (p) => {
    try {
      return readFileSync(p, "utf8");
    } catch {
      return null;
    }
  };
  const texts = [];
  for (const [, wt] of porcelain.matchAll(/^worktree (.+)$/gm)) {
    texts.push(read(join(wt, rel)));
    if (!slug) continue;
    const dir = join(wt, project, ".planning", "blueprints");
    let names = [];
    try {
      names = readdirSync(dir).filter((f) => f.endsWith(".md") && f !== self);
    } catch {
      continue;
    }
    for (const name of names) {
      const bp = parseBlueprint(read(join(dir, name)) ?? "");
      if (!bp.merged) texts.push(bp.lines.filter((l) => l.op === "+" && l.id && l.slug === slug).map((l) => `- **${l.id}** —`).join("\n"));
    }
  }
  const num = (id) => Number(id.split("-")[1]);
  const out = { ...next };
  for (const text of texts.filter(Boolean)) for (const [k, v] of Object.entries(checkSpec(text).next)) if (num(v) > num(out[k])) out[k] = v;
  return out;
}

// One line of a file the branch wrote, its ids renamed by `map` (one pass: FR-77 → FR-79 never meets an existing
// FR-79 again) where they are the sheet `slug`'s: a `Spec:` line's group of that slug, a delta line of that slug, a
// citation of it (`` `slug` FR-18 ``); elsewhere on the line, unless `citesOnly` (another sheet: its bare ids are its own).
// `bare` is told when a bare id (no slug beside it) was renamed: outside the sheet itself, it may be another sheet's.
export function renumberLine(line, map, slug, citesOnly = false, bare = () => {}) {
  const swap = (s) => s.replace(ID, (id) => map[id] ?? id);
  const swapBare = (s) => {
    const out = swap(s);
    if (out !== s) bare();
    return out;
  };
  const spec = /^(\s*Spec:\s*)(.*)$/.exec(line);
  if (spec) return spec[1] + spec[2].split(" · ").map((g) => (g.trim().split(/\s+/)[0] === slug ? swap(g) : g)).join(" · ");
  const delta = DELTA.exec(line.trim());
  if (delta) return delta[1] === slug ? swap(line) : line;
  let out = "";
  let last = 0;
  for (const m of line.matchAll(CITE)) {
    const before = line.slice(last, m.index);
    out += (citesOnly ? before : swapBare(before)) + (m[1] === slug ? swap(m[0]) : m[0]);
    last = m.index + m[0].length;
  }
  const rest = line.slice(last);
  return out + (citesOnly ? rest : swapBare(rest));
}

// --renumber: the ids the branch defines in a sheet that the base branch defines too, with another rule (two works
// took the same id), moved to the next free ones (`next`, across worktrees), with every reference the branch wrote:
// only the lines absent from each file's base version, in the sheet and in every file the branch changed (committed
// since the base, or uncommitted), so the other work's lines keep their ids. The mapping is also left in the git dir
// (selo-renumbered.json) for `landing.mjs resync`, which renames the ids of the squashed commit's `Spec:` line.
export function renumber(file, base) {
  const root = homeFor(file);
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  const top = git("rev-parse", "--show-toplevel").trim();
  const relOf = (p) => relative(top, p).replace(/\\/g, "/");
  const atBase = (rel) => {
    try {
      return git("show", `refs/heads/${base}:${rel}`);
    } catch {
      return "";
    }
  };
  const lines = (text) => text.split("\n").map((l) => l.replace(/\r$/, ""));
  const slug = slugOf(root, file);
  const text = readFileSync(file, "utf8");
  const baseText = atBase(relOf(file));
  const baseLines = new Set(lines(baseText));
  const idsOf = (t) => new Set([...t.matchAll(DEF)].map((m) => m[1]));
  const baseIds = idsOf(baseText);
  // A clash is an id both sides define with another rule: twice in the merged sheet, or (before the merge) one the
  // branch added since the merge base. An id of the merge base the branch only edits (`~`) is never one.
  let forkText = "";
  try {
    forkText = git("show", `${git("merge-base", `refs/heads/${base}`, "HEAD").trim()}:${relOf(file)}`);
  } catch {
    // no merge base, or the sheet is new since it
  }
  const forkIds = idsOf(forkText);
  const doubled = new Set(checkSpec(text).duplicates);
  const num = (id) => Number(id.split("-")[1]);
  const clashes = [...new Set(lines(text).filter((l) => !baseLines.has(l)).map((l) => new RegExp(DEF.source).exec(l)?.[1]).filter((id) => id && baseIds.has(id) && (doubled.has(id) || !forkIds.has(id))))].sort((a, b) => num(a) - num(b));
  const counters = Object.fromEntries(Object.entries(nextAcrossWorktrees(file, checkSpec(`${text}\n${baseText}`).next)).map(([k, v]) => [k, num(v)]));
  const map = Object.fromEntries(clashes.map((id) => [id, `${id.split("-")[0]}-${String(counters[id.split("-")[0]]++).padStart(2, "0")}`]));
  const renumbered = Object.entries(map).map(([from, to]) => ({ from, to }));
  const changed = [];
  const ambiguous = [];
  if (renumbered.length) {
    const status = git("status", "--porcelain", "--untracked-files=all", "--no-renames").split(/\r?\n/).filter(Boolean).map((l) => l.slice(3));
    const committed = git("diff", "--name-only", "--no-renames", `refs/heads/${base}...HEAD`).split(/\r?\n/).filter(Boolean);
    for (const rel of new Set([relOf(file), ...committed, ...status])) {
      const path = join(top, rel);
      if (!existsSync(path)) continue;
      const content = readFileSync(path, "utf8");
      if (content.includes("\0")) continue;
      const sheet = rel === relOf(file);
      const otherSheet = !sheet && slugOf(root, path) !== null;
      const kept = new Set(lines(atBase(rel)));
      const out = content.split("\n").map((l, i) => {
        const cr = l.endsWith("\r") ? "\r" : "";
        const plain = l.slice(0, l.length - cr.length);
        if (kept.has(plain)) return l;
        let bare = false;
        const next = renumberLine(plain, map, slug, otherSheet, () => (bare = true));
        if (bare && !sheet) ambiguous.push({ file: rel, line: i + 1, text: next });
        return next + cr;
      }).join("\n");
      if (out !== content) writeFileSync(path, out), changed.push(rel);
    }
    // For resync: the mapping (its Spec: line) and the files written (the only edits it stages).
    const log = join(git("rev-parse", "--absolute-git-dir").trim(), "selo-renumbered.json");
    const before = existsSync(log) ? JSON.parse(readFileSync(log, "utf8")) : [];
    writeFileSync(log, JSON.stringify([...before, ...renumbered.map((r) => ({ slug, ...r, files: changed }))], null, 2) + "\n");
  }
  // ambiguous: bare ids renamed outside the sheet (a test, a blueprint's prose): they may belong to another sheet; check them.
  return { file: relOf(file), slug, base, renumbered, files: changed, ambiguous };
}

const optionOf = (argv, name) => {
  const i = argv.indexOf(name);
  return i < 0 ? null : (argv[i + 1] ?? "");
};

const fail = (message) => {
  console.error(message);
  process.exit(2);
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const blueprint = optionOf(argv, "--merge");
  if (blueprint !== null) {
    const file = resolve(blueprint);
    if (!existsSync(file)) fail(`No blueprint at ${file}`);
    const root = findPlanning(process.cwd()) ?? process.cwd();
    // `files` from the checkout, as the export gives them (`.selo/.planning/…` in a detached project): written from
    // the root, a sheet never lands at a root-level `.planning/`.
    const checkout = findRoot(process.cwd()) ?? root;
    const text = readFileSync(file, "utf8");
    const bp = parseBlueprint(text);
    const specs = {};
    const files = {};
    const nexts = {};
    for (const slug of new Set(bp.lines.filter((l) => l.slug).map((l) => l.slug))) {
      const found = specPath(slug, root);
      const exists = existsSync(found) && !found.endsWith("00_spec.md");
      const path = exists ? found : join(root, ".planning", bp.domain.includes(slug) ? "domain" : "pages", `${slug}.md`);
      specs[slug] = exists ? readFileSync(found, "utf8") : null;
      // A home outside the checkout (the vault's): its absolute path.
      const rel = relative(checkout, path);
      files[slug] = (rel.startsWith("..") || isAbsolute(rel) ? path : rel).replace(/\\/g, "/");
      // An id another worktree holds is never handed out again.
      nexts[slug] = nextAcrossWorktrees(path, checkSpec(specs[slug] ?? "").next, basename(file));
    }
    const r = { ...planMerge(text, specs, nexts), files };
    console.log(JSON.stringify(r, null, 2));
    process.exit(r.ok ? 0 : 1);
  }
  const sheet = optionOf(argv, "--renumber");
  if (sheet !== null) {
    if (!sheet) fail("usage: spec-check.mjs --renumber {slug | sheet .md}");
    const file = specPath(sheet);
    if (!existsSync(file)) fail(`No spec at ${file}`);
    const root = findRoot(dirname(file)) ?? findRoot(process.cwd());
    // A detached project's sheets are renumbered in its companion, against the companion's base branch; under
    // `planning: project` (`project` BR-41), in the project's repository, against its base branch.
    const m = root ? readManifest(root) : null;
    const inProject = m && m.planning === m.root;
    console.log(JSON.stringify(renumber(file, (inProject ? null : m?.companionBranch) ?? m?.baseBranch ?? "main"), null, 2));
    process.exit(0);
  }
  const asked = optionOf(argv, "--read");
  const [target, part = ""] = asked === null ? [argv[0]] : (argv[0] ?? "").split("#");
  if (!target || target.startsWith("--")) fail('usage: spec-check.mjs {slug | spec .md} [--cite "FR-13 BR-23"] | {slug} --read "{zone | ids}" | --merge {blueprint .md} | --renumber {slug | sheet .md}');
  const file = specPath(target);
  if (!existsSync(file)) fail(`No spec at ${file}`);
  const text = readFileSync(file, "utf8");
  if (asked !== null) {
    const parts = `${part} ${asked}`.split(/[\s,]+/).filter(Boolean);
    if (!parts.length) fail(`--read takes a zone of ${target} (${zonesOf(text).map((z) => z.slug).join(", ")}) or its ids`);
    const { text: found, missing } = readParts(text, parts);
    if (found) console.log(found);
    for (const line of missing) console.error(line);
    process.exit(missing.length ? 1 : 0);
  }
  const r = checkSpec(text, idsIn(optionOf(argv, "--cite") ?? ""));
  r.next = nextAcrossWorktrees(file, r.next);
  const root = findRoot(process.cwd()) ?? process.cwd();
  r.badCitations = checkCitations(text, (slug) => {
    const p = specPath(slug, root);
    return existsSync(p) && p !== file ? readFileSync(p, "utf8") : null;
  });
  if (r.badCitations.length) r.ok = false;
  console.log(JSON.stringify(r, null, 2));
  process.exit(r.ok ? 0 : 1);
}
