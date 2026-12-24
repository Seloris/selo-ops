// The single reader of a project's manifest: the `selo.yaml` of its selo home and the ```component
// block of each component's CLAUDE.md (a detached project's: `components/{name}.md` under its home). Used by the skills, through the CLI below. No dependency:
// a small YAML subset is parsed here (maps, lists, scalars, inline [a, b] and {a: b}, # comments),
// which is all a manifest needs.
//
// CLI: node manifest.mjs [dir] [--slot N]   → the resolved manifest as JSON, urls on slot N
//      (default: this root's run slot, scripts/run.mjs; exit 1 with a message on error)
// From the project's root: node ${CLAUDE_PLUGIN_ROOT}/scripts/manifest.mjs

export const MANIFEST_FILE = "selo.yaml";
// A detached project's selo home (rules-detached.md): a repository of its own nested in the checkout.
export const SELO_HOME = ".selo";
// A detached project's selo home in the person's vault (`project` BR-37): `{vault}/Artefacts/{folder}`, recorded in the
// project's git common dir (`selo/home.json`, `{vault, folder}`), never in a file of its checkout.
export const VAULT_DIR = "Artefacts";
export const HOME_RECORD = ["selo", "home.json"];

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { currentSlot } from "./slots.mjs";

export const PRESETS = {
  standard: { planner: "opus", implementer: "opus", reviewer: "opus", runner: "haiku", explorer: "haiku" },
  lean: { planner: "opus", implementer: "sonnet", reviewer: "opus", runner: "haiku", explorer: "haiku" },
};
export const ROLES = Object.keys(PRESETS.standard);
// The levels Claude Code's Agent tool takes as a subagent's `effort`.
export const EFFORTS = ["low", "medium", "high", "xhigh", "max"];
export const COMMAND_KEYS = ["build", "test", "lint", "handoff", "prepare", "integration_tests", "serve", "demo", "land"];
// The keys the parser reads; any other is reported in `warnings`, never an error.
export const MANIFEST_KEYS = ["selo", "name", "base_branch", "language", "fixed_ports", "changelog", "planning", "services", "components"];
// Where a detached project's `.planning/` lies (`project` BR-41): `home`, the default, in its selo home; `project`, at
// its checkout's root, tracked in the project's repository.
export const PLANNING_MODES = ["home", "project"];
// Where a worktree's work writes its changelog entry (rules-changelog.md): `file`, changelog.md by its last
// commit; `fragments`, its own .planning/changelog.d/{worktree}.md, folded by the landing; `fragments-keep`, the same,
// left for the project's release script.
export const CHANGELOG_MODES = ["file", "fragments", "fragments-keep"];
export const SERVICE_KEYS = ["name", "port", "start", "path"];
export const COMPONENT_KEYS = ["name", "path", "handoff", "needs", "port", "demo_port", "url", "serve_url", "demo_url"];
export const BLOCK_KEYS = ["kind", "stack", "skin", "layers", "commands", "logins", "reloads", "port", "demo_port", "url", "serve_url", "demo_url"];

// `port` and `demo_port` replace the 1.0 urls (selo 2.0 §4.8): a front with a `port` is browser-tested.
// They are base ports: a run on slot n listens on base + 10 × n (scripts/run.mjs), and the urls follow.
export const SLOT_STEP = 10;
// The port of a 1.0 url on this machine, so the old keys shift with the slot too; any other url: null.
const portOf = (url) => {
  const m = /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::(\d+))?\/?$/.exec(url ?? "");
  return m ? Number(m[1] ?? 80) : null;
};
// The component's base ports and its urls on `slot`, from the new keys, else the 1.0 ones.
const addresses = (c, spec, slot) => {
  const at = (port) => (port == null ? null : `http://localhost:${port + SLOT_STEP * slot}`);
  const url = c.url ?? spec.url ?? null;
  const serveUrl = c.serve_url ?? spec.serve_url ?? null;
  const demoUrl = c.demo_url ?? spec.demo_url ?? null;
  const port = c.port ?? spec.port ?? portOf(serveUrl ?? url);
  const demoPort = c.demo_port ?? spec.demo_port ?? portOf(demoUrl);
  return {
    port,
    demoPort,
    url: url !== null && portOf(url) === null ? url : url !== null || spec.kind === "front" ? at(portOf(url) ?? port) : null,
    serveUrl: port !== null ? at(port) : serveUrl ?? url,
    demoUrl: demoPort !== null ? at(demoPort) : demoUrl,
  };
};

const unknownKeys = (map, known, where) =>
  map && typeof map === "object" ? Object.keys(map).filter((k) => !known.includes(k)).map((k) => `${where}: unknown key "${k}" (ignored)`) : [];
// The plugin's skins: one folder per skin holding its tokens.css (see skins/README.md).
export const SKINS_DIR = fileURLToPath(new URL("../skins/", import.meta.url));

// ---------- YAML subset ----------

const stripComment = (line) => {
  let out = "";
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      out += c;
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'") {
      quote = c;
      out += c;
    } else if (c === "#" && (i === 0 || /\s/.test(line[i - 1]))) {
      break;
    } else out += c;
  }
  return out.replace(/\s+$/, "");
};

const scalar = (raw) => {
  const s = raw.trim();
  if (s === "") return null;
  if (s.startsWith("[") || s.startsWith("{")) return flow(s);
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) return s.slice(1, -1);
  if (s === "true") return true;
  if (s === "false") return false;
  if (s === "null" || s === "~") return null;
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  return s;
};

const splitTop = (s, sep) => {
  const parts = [];
  let depth = 0;
  let quote = null;
  let cur = "";
  for (const c of s) {
    if (quote) {
      cur += c;
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    else if (c === "[" || c === "{") depth++;
    else if (c === "]" || c === "}") depth--;
    if (c === sep && depth === 0) {
      parts.push(cur);
      cur = "";
    } else cur += c;
  }
  if (cur.trim() !== "") parts.push(cur);
  return parts;
};

const flow = (s) => {
  if (s.startsWith("[")) {
    if (!s.endsWith("]")) throw new Error(`Unterminated list: ${s}`);
    return splitTop(s.slice(1, -1), ",").map((p) => scalar(p));
  }
  if (!s.endsWith("}")) throw new Error(`Unterminated map: ${s}`);
  const out = {};
  for (const pair of splitTop(s.slice(1, -1), ",")) {
    const idx = pair.indexOf(":");
    if (idx < 0) throw new Error(`Bad map entry: ${pair}`);
    out[pair.slice(0, idx).trim()] = scalar(pair.slice(idx + 1));
  }
  return out;
};

const keyValue = (text) => {
  // "key: value" outside quotes and flow; returns null for a plain scalar line
  let quote = null;
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === "[" || c === "{") depth++;
    else if (c === "]" || c === "}") depth--;
    else if (c === ":" && depth === 0 && (i === text.length - 1 || /\s/.test(text[i + 1]))) {
      return { key: text.slice(0, i).trim(), rest: text.slice(i + 1).trim() };
    }
  }
  return null;
};

export const parseYaml = (source) => {
  const lines = [];
  for (const raw of source.replace(/\r\n?/g, "\n").split("\n")) {
    const text = stripComment(raw);
    if (text.trim() === "") continue;
    lines.push({ indent: text.length - text.trimStart().length, text: text.trim() });
  }
  if (lines.length === 0) return {};

  const parseBlock = (i, indent) => (lines[i].text.startsWith("- ") || lines[i].text === "-" ? parseList(i, indent) : parseMap(i, indent));

  const parseMap = (i, indent) => {
    const out = {};
    while (i < lines.length && lines[i].indent === indent && !lines[i].text.startsWith("- ")) {
      const kv = keyValue(lines[i].text);
      if (!kv) throw new Error(`Expected "key: value" at line "${lines[i].text}"`);
      if (kv.rest !== "") {
        out[kv.key] = scalar(kv.rest);
        i++;
      } else {
        i++;
        if (i < lines.length && (lines[i].indent > indent || (lines[i].indent === indent && lines[i].text.startsWith("- ")))) {
          const [value, next] = parseBlock(i, lines[i].indent);
          out[kv.key] = value;
          i = next;
        } else out[kv.key] = null;
      }
    }
    if (i < lines.length && lines[i].indent > indent) throw new Error(`Bad indentation at line "${lines[i].text}"`);
    return [out, i];
  };

  const parseList = (i, indent) => {
    const out = [];
    while (i < lines.length && lines[i].indent === indent && (lines[i].text.startsWith("- ") || lines[i].text === "-")) {
      const content = lines[i].text === "-" ? "" : lines[i].text.slice(2).trim();
      if (content === "") {
        i++;
        if (i < lines.length && lines[i].indent > indent) {
          const [value, next] = parseBlock(i, lines[i].indent);
          out.push(value);
          i = next;
        } else out.push(null);
        continue;
      }
      const kv = keyValue(content);
      if (kv && !content.startsWith("[") && !content.startsWith("{") && !content.startsWith('"') && !content.startsWith("'")) {
        // "- key: value": a map whose first entry sits on the dash line
        const itemIndent = indent + 2;
        lines[i] = { indent: itemIndent, text: content };
        const [value, next] = parseMap(i, itemIndent);
        out.push(value);
        i = next;
      } else {
        out.push(scalar(content));
        i++;
      }
    }
    return [out, i];
  };

  const [value, next] = parseBlock(0, lines[0].indent);
  if (next < lines.length) throw new Error(`Unexpected content at line "${lines[next].text}"`);
  return value;
};

// ---------- fenced blocks ----------

export const fencedBlock = (markdown, lang) => {
  const re = new RegExp("^```" + lang + "[ \\t]*\\r?\\n([\\s\\S]*?)^```[ \\t]*$", "m");
  const m = markdown.match(re);
  return m ? m[1] : null;
};

// ---------- manifest ----------

// The selo homes a checkout root may have, in their order: the root itself when it holds `selo.yaml` (attached), else
// its `.selo/` when that holds it (a detached project's companion of its own, folder-less), else every folder of
// `.selo/` holding one (a project's folder of a shared companion, `project` BR-28). An attached root wins: a stray
// `.selo/` never changes an attached project; so does a folder-less companion over its sub-folders.
// Last, a home in the vault the project's git folder records (vaultOf, `project` BR-37), when it holds `selo.yaml`.
const homesOf = (root) => {
  if (vaultFolder(root)) return [];
  if (existsSync(join(root, MANIFEST_FILE))) return [root];
  const companion = join(root, SELO_HOME);
  const own = () => {
    if (!existsSync(companion)) return [];
    if (existsSync(join(companion, MANIFEST_FILE))) return [companion];
    let names = [];
    try {
      names = readdirSync(companion, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith(".")).map((d) => d.name);
    } catch {
      return [];
    }
    return names.sort().filter((n) => existsSync(join(companion, n, MANIFEST_FILE))).map((n) => join(companion, n));
  };
  const homes = own();
  if (homes.length) return homes;
  const vault = vaultOf(root);
  return vault && existsSync(join(vault.home, MANIFEST_FILE)) ? [vault.home] : [];
};

// A folder of a vault's `Artefacts` (`{vault}/Artefacts/{folder}`, no repository of its own, the vault's top above):
// a project's home, never a checkout root, though it holds `selo.yaml` (`project` BR-37).
const vaultFolder = (dir) => basename(dirname(dir)) === VAULT_DIR && !existsSync(join(dir, ".git")) && existsSync(join(dirname(dirname(dir)), ".git"));

// The vault's home holding `dir` (`{home, companion}`, the companion the vault's top), found from the path alone, or
// null: a commit run in a vault's folder with no project around (a session opened in the vault) is still kept in it.
export const vaultHomeAt = (dir) => {
  for (let cur = resolve(dir); ; cur = dirname(cur)) {
    if (vaultFolder(cur) && existsSync(join(cur, MANIFEST_FILE))) return { home: cur, companion: dirname(dirname(cur)) };
    if (existsSync(join(cur, ".git")) || dirname(cur) === cur) return null;
  }
};

// The home a repository's git folder records (`landing.mjs home`), read from the files: `{vault, folder}` with
// `vault` absolute, or null (no record, a folder that is no repository's top, a malformed record).
export const homeRecord = (top) => {
  if (!existsSync(join(top, ".git"))) return null;
  const common = gitCommonDir(top);
  if (common === null) return null;
  try {
    const r = JSON.parse(readFileSync(join(common, ...HOME_RECORD), "utf8"));
    return typeof r?.vault === "string" && r.vault && typeof r?.folder === "string" && r.folder ? { vault: resolve(r.vault), folder: r.folder } : null;
  } catch {
    return null;
  }
};

// A project's home in the vault (`project` BR-37), from a checkout's top: in the base checkout (its `.git` a folder)
// the vault's own `Artefacts/{folder}`, in a worktree its companion's (`{worktree}/.selo`, a worktree of the vault);
// so in the base checkout while a branch is tested there and `landing.mjs test` put that companion in its `.selo/`
// (the vault, the person's live folder, never changes branch). `companion` the repository holding it. Null without a record.
export const vaultOf = (top) => {
  const r = homeRecord(top);
  if (r === null) return null;
  let base = false;
  try {
    base = statSync(join(top, ".git")).isDirectory();
  } catch {
    return null;
  }
  const own = join(top, SELO_HOME);
  const companion = base && !existsSync(join(own, VAULT_DIR, r.folder, MANIFEST_FILE)) ? r.vault : own;
  return { ...r, companion, home: join(companion, VAULT_DIR, r.folder) };
};

// The branch a checkout has checked out, read from its HEAD (no git process); null on a detached HEAD (a rebase).
export const headBranch = (top) => {
  let gitdir = join(top, ".git");
  try {
    const own = readFileSync(gitdir, "utf8").match(/^gitdir:\s*(.+?)\s*$/m)?.[1];
    if (own) gitdir = resolve(top, own);
  } catch {
    // `.git` a folder: the gitdir itself
  }
  try {
    return readFileSync(join(gitdir, "HEAD"), "utf8").match(/^ref:\s*refs\/heads\/(.+?)\s*$/m)?.[1] ?? null;
  } catch {
    return null;
  }
};

// The selo home of a checkout root (homesOf), or null; two folders of a shared companion holding a `selo.yaml` are
// an error naming them: a clone checks out one project's branch, which holds its folder only.
export const seloHome = (root) => {
  const homes = homesOf(root);
  if (homes.length > 1) throw new Error(`${SELO_HOME}/ holds ${homes.length} projects' folders (${homes.map((h) => basename(h)).join(", ")}): check out one project's branch (\`{folder}/{base branch}\`) in ${normPath(join(root, SELO_HOME))}`);
  return homes[0] ?? null;
};

// A detached project's companion: the clone's top (`.selo/`), its project's folder in it (null for a companion of
// its own) and the branch its worktrees start from, `{folder}/{baseBranch}` (else `{baseBranch}`). Null attached.
// A home in the vault: the vault (a worktree's `.selo/`), `Artefacts/{folder}`, the vault's checked-out branch (null
// on a detached HEAD), with `vault` the vault's path and `prefix` the folder naming its worktrees' branches.
export const companionOf = (root, home, baseBranch) => {
  if (home === root) return null;
  const vault = vaultOf(root);
  if (vault && home === vault.home) return { top: vault.companion, folder: `${VAULT_DIR}/${vault.folder}`, branch: headBranch(vault.vault), vault: vault.vault, prefix: vault.folder };
  const top = join(root, SELO_HOME);
  const folder = home === top ? null : basename(home);
  return { top, folder, branch: folder === null ? baseBranch : `${folder}/${baseBranch}`, vault: null, prefix: null };
};

// The companion's branch of a selo worktree on `branch`: the same name in a `.selo/` clone; `{folder}/{branch}` in the
// vault, which every project's worktrees share (`manifest` a resolved manifest).
export const companionBranchOf = (manifest, branch) => (manifest.vault ? `${manifest.folder.split("/").at(-1)}/${branch}` : branch);

const normPath = (p) => p.replace(/\\/g, "/");

// Walks up from `dir` to the nearest checkout root, a folder with a selo home (homesOf): the project's root, from any
// folder under it. From inside a detached project's `.selo/` (or its folder there), the checkout around it.
// Stops at the repository boundary (a folder holding `.git`) once it is passed: a nested repository never inherits
// the manifest of the one around it.
export const findRoot = (dir) => {
  let cur = resolve(dir);
  for (;;) {
    // `cur` is a companion's top (`.selo/`) or a folder of it holding the home (`.selo/{folder}`, `.selo/Artefacts`,
    // `.selo/Artefacts/{folder}`): the checkout around, when that is its home.
    const selo = [cur, dirname(cur), dirname(dirname(cur))].find((p) => basename(p) === SELO_HOME);
    if (selo && homesOf(dirname(selo)).some((h) => h === cur || h.startsWith(cur + sep))) return dirname(selo);
    if (homesOf(cur).length) return cur;
    if (existsSync(join(cur, ".git"))) return null;
    const parent = dirname(cur);
    if (parent === cur) return null;
    cur = parent;
  }
};

// The selo home of the project holding `dir`, or null outside one.
export const findHome = (dir) => {
  const root = findRoot(dir);
  return root === null ? null : seloHome(root);
};

// The folder holding a project's `.planning/` (`project` BR-41): the root when a detached project's manifest says
// `planning: project`, else its home. Another value, or `planning: project` on an attached project: a warning, ignored.
export const planningOf = (root, home, value, warnings = []) => {
  if (value == null || value === "home") return home;
  if (!PLANNING_MODES.includes(value)) warnings.push(`selo.yaml: planning is ${PLANNING_MODES.join(" or ")} ("${value}" ignored: .planning/ stays in the selo home)`);
  else if (home === root) warnings.push("selo.yaml: planning: project is for a detached project (ignored: an attached project's .planning/ is already at its root)");
  else return root;
  return home;
};

// The `planning` value of a selo home's manifest; null when absent or unreadable.
export const planningValue = (home) => {
  try {
    return parseYaml(readFileSync(join(home, MANIFEST_FILE), "utf8"))?.planning ?? null;
  } catch {
    return null;
  }
};

// The folder holding the `.planning/` of the project holding `dir` (planningOf), or null outside one.
export const findPlanning = (dir) => {
  const root = findRoot(dir);
  if (root === null) return null;
  const home = seloHome(root);
  return planningOf(root, home, planningValue(home));
};

// A git folder's common dir, read from the files (no git process): `.git` a folder is its own; a worktree's `.git`
// file names its gitdir, whose `commondir` leads to the base checkout's. Null when unreadable.
export const gitCommonDir = (top) => {
  const dotGit = join(top, ".git");
  try {
    const own = readFileSync(dotGit, "utf8").match(/^gitdir:\s*(.+?)\s*$/m)?.[1];
    if (!own) return null;
    const gitdir = resolve(top, own);
    const common = existsSync(join(gitdir, "commondir")) ? readFileSync(join(gitdir, "commondir"), "utf8").trim() : ".";
    return resolve(gitdir, common);
  } catch (e) {
    return e.code === "EISDIR" ? dotGit : null;
  }
};

// A detached project's worktree whose companion is missing (`{worktree}/.selo` not made): findRoot finds no home
// there, yet the base checkout, through the git common dir, holds a companion (`.selo/selo.yaml`, or a project's
// folder's). `{worktree, base}` (absolute), or null (a selo project, a plain folder, an attached base).
export const missingCompanion = (dir) => {
  if (findRoot(dir) !== null) return null;
  let cur = resolve(dir);
  while (!existsSync(join(cur, ".git"))) {
    if (dirname(cur) === cur) return null;
    cur = dirname(cur);
  }
  const common = gitCommonDir(cur);
  if (common === null || basename(common) !== ".git") return null;
  const base = dirname(common);
  const homes = resolve(base) === resolve(cur) ? [] : homesOf(base);
  if (!homes.length || homes[0] === base) return null;
  return { worktree: cur, base };
};

// Whether a repository (its top folder) has the branch `name`, read from its refs (loose or packed), no git process.
export const hasBranch = (top, name) => {
  const common = gitCommonDir(top);
  if (common === null) return false;
  if (existsSync(join(common, "refs", "heads", ...name.split("/")))) return true;
  try {
    return readFileSync(join(common, "packed-refs"), "utf8").split(/\r?\n/).some((l) => l.endsWith(` refs/heads/${name}`));
  } catch {
    return false;
  }
};

// A setting of the environment, trimmed; null when absent or blank.
const set = (v) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);

// The roles' models are the person's setting, not the project's (since 2.8.0): the `env` block of
// ~/.claude/settings.json. SELO_MODELS: the preset (`standard` by default); SELO_MODEL_{ROLE}: one role's model.
// An unknown preset reads as `standard`, with a warning: a typo in the person's file never breaks a project.
// The tester is no role of the presets: it runs on the implementer's model and effort unless it has its own.
export const resolveModels = (env = process.env, warnings = []) => {
  let preset = set(env.SELO_MODELS) ?? "standard";
  if (!PRESETS[preset]) {
    warnings.push(`SELO_MODELS: unknown preset "${preset}" (known: ${Object.keys(PRESETS).join(", ")}; standard used)`);
    preset = "standard";
  }
  const out = { preset, ...PRESETS[preset] };
  for (const role of ROLES) out[role] = set(env[`SELO_MODEL_${role.toUpperCase()}`]) ?? out[role];
  out.tester = set(env.SELO_MODEL_TESTER) ?? out.implementer;
  return out;
};

// The roles' efforts, the person's too: SELO_EFFORT_{ROLE}, null when unset (Claude Code's own rules apply), whatever
// the preset. An unknown level is null, with a warning.
export const resolveEfforts = (env = process.env, warnings = []) => {
  const out = Object.fromEntries([...ROLES, "tester"].map((role) => {
    const key = `SELO_EFFORT_${role.toUpperCase()}`;
    const level = set(env[key]);
    if (level === null || EFFORTS.includes(level)) return [role, level];
    warnings.push(`${key}: unknown effort "${level}" (known: ${EFFORTS.join(", ")}; none passed)`);
    return [role, null];
  }));
  if (set(env.SELO_EFFORT_TESTER) === null) out.tester = out.implementer;
  return out;
};

// A component's instructions: its CLAUDE.md, or in a detached project `components/{name}.md` under its home (the team's own
// CLAUDE.md files are never selo's). `file` is relative to the checkout root.
const readComponent = (root, home, c, warnings, slot) => {
  // A home outside the checkout (the vault's): `rel` is absolute across drives, else from the root.
  const file = home === root ? join(root, c.path, "CLAUDE.md") : join(home, "components", `${c.name}.md`);
  const rel = relative(root, file);
  warnings.push(...unknownKeys(c, COMPONENT_KEYS, `selo.yaml, component "${c.name}"`));
  const base = { name: c.name, path: c.path, handoff: c.handoff ?? null, needs: c.needs ?? [], reloads: false, ...addresses(c, {}, slot), file: rel };
  if (!existsSync(file)) return { ...base, missingFile: true, kind: null, stack: null, skin: null, layers: [], commands: {}, logins: null };
  const block = fencedBlock(readFileSync(file, "utf8"), "component");
  if (block === null) return { ...base, missingFile: false, missingBlock: true, kind: null, stack: null, skin: null, layers: [], commands: {}, logins: null };
  const spec = parseYaml(block) ?? {};
  warnings.push(...unknownKeys(spec, BLOCK_KEYS, base.file), ...unknownKeys(spec.commands, COMMAND_KEYS, `${base.file}, commands`));
  const commands = {};
  for (const key of COMMAND_KEYS) if (spec.commands?.[key] != null) commands[key] = String(spec.commands[key]);
  const where = addresses(c, spec, slot);
  // Without its address the demo cannot be awaited: try falls back to the dev servers.
  if (commands.demo && where.demoUrl === null) warnings.push(`${base.file}: commands.demo without demo_port (the browser test runs on the dev servers)`);
  const skin = spec.skin == null ? null : String(spec.skin);
  // A copy of this file in a plugin that ships no skins (selo-feed's) cannot tell a skin from a typo: it checks none.
  if (skin !== null && existsSync(SKINS_DIR) && !existsSync(join(SKINS_DIR, skin, "tokens.css"))) throw new Error(`Manifest: component "${c.name}" names unknown skin "${skin}" in ${base.file}`);
  return {
    ...base,
    missingFile: false,
    kind: spec.kind ?? null,
    stack: spec.stack ?? null,
    skin,
    layers: Array.isArray(spec.layers) ? spec.layers.map(String) : [],
    commands,
    logins: spec.logins ?? null,
    reloads: spec.reloads === true,
    ...where,
  };
};

// The processes the project needs that are not components (an emulator, a queue): a fixed port, one per repository.
const services = (spec, names, warnings) => {
  const list = spec.services ?? [];
  if (!Array.isArray(list)) throw new Error("Manifest: `services` must be a list");
  const taken = new Set(names);
  return list.map((s, i) => {
    // The name is also the record's file name.
    if (!/^[\w.-]+$/.test(s?.name ?? "") || !Number.isInteger(s.port) || !s.start) throw new Error(`Manifest: service #${i + 1} needs \`name\` (letters, digits, - _ .), \`port\` and \`start\``);
    if (taken.has(s.name)) throw new Error(`Manifest: service "${s.name}" has the name of another service or component`);
    taken.add(s.name);
    warnings.push(...unknownKeys(s, SERVICE_KEYS, `selo.yaml, service "${s.name}"`));
    return { name: s.name, port: s.port, start: String(s.start), path: s.path ?? "." };
  });
};

// `slot`: the run's slot (scripts/run.mjs), which shifts every url; the base ports stay as written.
// `fixed_ports: true` (the project's commands ignore PORT): slot 0, whatever the caller asks.
// `env`: where the person's models and efforts are read (resolveModels, resolveEfforts).
export const readManifest = (dir = process.cwd(), { slot = 0, env = process.env } = {}) => {
  const root = findRoot(dir);
  if (!root) throw new Error(`No ${MANIFEST_FILE} found from ${resolve(dir)} upwards`);
  const home = seloHome(root);
  const spec = parseYaml(readFileSync(join(home, MANIFEST_FILE), "utf8")) ?? {};
  if (!spec.name) throw new Error("Manifest: `name` is required");
  if (!Array.isArray(spec.components) || spec.components.length === 0) throw new Error("Manifest: `components` must list at least one component");
  const warnings = [
    ...unknownKeys(spec, MANIFEST_KEYS, "selo.yaml"),
    ...unknownKeys(spec.language, ["chat", "repo"], "selo.yaml, language"),
  ];
  if (![undefined, null, true, false].includes(spec.fixed_ports)) throw new Error("Manifest: `fixed_ports` is true or false");
  const fixedPorts = spec.fixed_ports === true;
  if (spec.changelog != null && !CHANGELOG_MODES.includes(spec.changelog)) throw new Error(`Manifest: \`changelog\` is ${CHANGELOG_MODES.join(", ")}`);
  if (fixedPorts) slot = 0;
  const planning = planningOf(root, home, spec.planning ?? null, warnings);
  const components = spec.components.map((c, i) => {
    if (!c || !c.name || !c.path) throw new Error(`Manifest: component #${i + 1} needs \`name\` and \`path\``);
    return readComponent(root, home, c, warnings, slot);
  });
  const names = new Set(components.map((c) => c.name));
  const declared = services(spec, names, warnings);
  // `needs` may name a service: split, so whatever follows `needs` (the stages, a run) meets components only.
  for (const c of components) {
    c.services = c.needs.filter((n) => declared.some((s) => s.name === n));
    c.needs = c.needs.filter((n) => !c.services.includes(n));
    for (const n of c.needs) if (!names.has(n)) throw new Error(`Manifest: component "${c.name}" needs unknown component "${n}"`);
  }
  const baseBranch = spec.base_branch ? String(spec.base_branch) : "main";
  const companion = companionOf(root, home, baseBranch);
  // A companion's worktrees branch from its project's branch (companionOf): without it, none can be made.
  if (companion?.vault && !companion.branch) warnings.push(`the vault ${normPath(companion.vault)} is on no branch (a rebase or a detached HEAD): put it back on its branch before any worktree or landing`);
  else if (companion?.vault && !hasBranch(companion.vault, companion.branch)) warnings.push(`the vault ${normPath(companion.vault)} has no commit on its branch ${companion.branch}: make its first commit before any worktree`);
  else if (companion && !companion.vault && !hasBranch(companion.top, companion.branch)) warnings.push(`the companion ${SELO_HOME}/ has no branch ${companion.branch} (the project's base branch${companion.folder ? `, under its folder ${companion.folder}/` : ""}): make it, \`git -C ${SELO_HOME} branch ${companion.branch}\` (or its first commit on it), before any worktree`);
  return {
    root,
    // Where selo's files live: the root, or a detached project's `.selo/`, or its folder `.selo/{folder}/` of a shared
    // companion, or `{vault}/Artefacts/{folder}` (a worktree's `.selo/Artefacts/{folder}`); `companion` the clone's top
    // (git runs there), `folder` that folder from it (null: a companion of its own), `companionBranch` the companion's
    // base branch, `vault` the vault's path (null outside one). All four null attached.
    home,
    detached: home !== root,
    // The folder holding `.planning/`: the home, or a detached project's root under `planning: project` (BR-41).
    planning,
    companion: companion?.top ?? null,
    folder: companion?.folder ?? null,
    companionBranch: companion?.branch ?? null,
    vault: companion?.vault ?? null,
    name: String(spec.name),
    // The plugin version that wrote or last updated the project (`setup`, `setup update`); null before 1.0.0.
    selo: spec["selo"] == null ? null : String(spec["selo"]),
    slot,
    fixedPorts,
    changelog: spec.changelog ?? "file",
    baseBranch,
    language: { chat: spec.language?.chat ?? "en", repo: spec.language?.repo ?? "en" },
    models: resolveModels(env, warnings),
    efforts: resolveEfforts(env, warnings),
    services: declared,
    components,
    warnings,
  };
};

// Stage order: the manifest's order, each component after the ones it needs.
export const stages = (manifest) => {
  const done = [];
  const pending = [...manifest.components];
  while (pending.length) {
    const idx = pending.findIndex((c) => c.needs.every((n) => done.some((d) => d.name === n)));
    if (idx < 0) throw new Error(`Manifest: circular \`needs\` among ${pending.map((c) => c.name).join(", ")}`);
    done.push(pending.splice(idx, 1)[0]);
  }
  return done;
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    const at = args.indexOf("--slot");
    const slot = at < 0 ? null : Number(args.splice(at, 2)[1]);
    if (slot !== null && !(Number.isInteger(slot) && slot >= 0)) throw new Error("--slot takes a slot number (0, 1, …)");
    const dir = args[0] ?? process.cwd();
    const lost = missingCompanion(dir);
    if (lost) throw new Error(`${lost.worktree} is a worktree of the detached project ${lost.base} without its companion: run \`node \${CLAUDE_PLUGIN_ROOT}/scripts/landing.mjs companion ${lost.worktree.replace(/\\/g, "/")}\` first`);
    const current = slot ?? currentSlot(findRoot(dir) ?? dir);
    const m = readManifest(dir, { slot: current });
    process.stdout.write(JSON.stringify({ ...m, stages: stages(m).map((c) => c.name) }, null, 2) + "\n");
  } catch (e) {
    process.stderr.write(`${e.message}\n`);
    process.exit(1);
  }
}
