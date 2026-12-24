#!/usr/bin/env node
// PreToolUse hook on Bash / PowerShell: a `git commit` in a selo project gets warnings added to the
// agent's context, never a refusal. It warns on `-a`, `git add -A` / `git add .`, `--amend`, a commit that
// touches code without a `Spec:` line, a spec of the commit whose ids do not check (spec-check), and a
// `Spec: pending (…)` whose blueprint is missing or already merged. It runs on every shell call: manifest.mjs and
// spec-check.mjs are loaded only once the command is a commit. In a detached project (rules-detached.md), a
// commit in its selo home (`git -C .selo commit …`) is checked as above, from the home; a commit of the project's
// own repository asks no `Spec:` line, and one that names or stages a selo path (under `.selo/`, or a root-level
// `.planning/…`, `selo.yaml`, `VERSION`, `selo-run.mjs`) or whose message has a `Spec:` or `Code:` line is refused, the
// one refusal (a selo path it deletes aside: a converted project's removal commit); so is it in a detached project's
// worktree whose companion is not made yet. In a project's folder of a shared companion (`project` BR-28, BR-29), a
// companion commit that names or stages a path outside that folder is refused too; its spec checks read the folder.
// A home in the vault (`project` BR-37): a commit in the vault (`git -C {vault} commit …`, from the project's session)
// is its companion's, refused when it names or stages a path outside `Artefacts/{folder}/` (LifeOS's notes included).
// Under `planning: project` (`project` BR-41), a project commit may name the root's `.planning/…` and carry a `Spec:`
// line (its spec ids checked as attached; a `Code:` line and the other selo paths still refused), and a companion
// commit naming or staging a file of the home's `.planning/` (by its folder too; a removal aside) is refused.
// Its other check, on any command: a landing session never moves into a worktree (rules-landing.md, Who lands).
import { execFileSync } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync, readSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// spec-check's idsIn, kept here so a non-commit call loads nothing more.
const idsIn = (text) => [...new Set(text.match(/\b(?:FR|BR|US|Q)-\d+\b/g) ?? [])];

// The command with its quoted strings emptied: flags inside a message never count.
const bare = (command) => command.replace(/"(?:\\.|[^"\\])*"|'[^']*'/g, '""');

// `git` then its own options (`-C dir`, `-c key=value`) then `commit`, within one shell command.
export const isCommit = (command) => /\bgit(?:\s+-[Cc]\s+\S+|\s+--?[\w-]+(?:=\S*)?)*\s+commit\b/.test(bare(command));

// A file is code unless it is planning, prose or a version bump's metadata: `.planning/**`, `*.md`, `package.json`,
// `package-lock.json` and `plugin.json` carry no `Spec:` line (a release commit touches only those).
export const isCode = (file) => {
  const f = file.replace(/\\/g, "/");
  return !f.startsWith(".planning/") && !/\.md$/i.test(f) && !/(?:^|\/)(?:package(?:-lock)?|plugin)\.json$/i.test(f);
};

// The paths named after ` -- ` in the commit command (the `git commit --only … -- {files}` form).
// shortcut: a quoted path is dropped with the other quoted strings; the hook then misses that file.
export const namedFiles = (command) => {
  const b = bare(command);
  const m = /\s--(?:\s+([^;&|]*))?(?:[;&|]|$)/.exec(b.slice(b.search(/\bcommit\b/)));
  return m ? (m[1] ?? "").split(/\s+/).filter((f) => f && f !== '""') : null;
};

// The paths a `git add` before the commit stages in the same command: the hook runs before it, so they are not staged yet.
// A `git -C {dir} add` counts when the commit names the same `-C` (else it stages in another repository).
export const addedFiles = (command) => {
  const b = bare(command);
  const before = b.slice(0, Math.max(0, b.search(/\bcommit\b/)));
  const dir = /\bgit\s+-C\s+(\S+)[^;&|]*\scommit\b/.exec(b)?.[1];
  return [...before.matchAll(/\bgit(?:\s+-C\s+(\S+))?\s+add\s+([^;&|]*)/g)].filter((m) => !m[1] || m[1] === dir).flatMap((m) => m[2].split(/\s+/).filter((f) => f && f !== '""' && !f.startsWith("-")));
};

// The commit message as the hook reads it: the command, plus the message file of `-F` / `--file`, resolved from
// `git -C {dir}`, else a `cd {dir}` before the commit, else the working folder. Null when it cannot be read
// (`-` is stdin, or the file is missing): the Spec: line is then unknown.
const unquote = (s) => (/^(["']).*\1$/s.test(s) ? s.slice(1, -1) : s);
const ARG = `("[^"]*"|'[^']*'|[^\\s;&|"']+)`;
// Quoted strings blanked to their own length: a flag inside a message never counts, and positions still map to the command.
const mask = (command) => command.replace(/"(?:\\.|[^"\\])*"|'[^']*'/g, (q) => q[0] + " ".repeat(q.length - 2) + q[0]);
// The value of a match's last group, `ARG`, at the match's end.
const valueOf = (command, m, from) => unquote(command.substr(from + m.index + m[0].length - m.at(-1).length, m.at(-1).length));

// The folder the commit runs in, relative to the working folder: `git -C {dir}`, else the last `cd {dir}` before the commit, else ".".
export function commandDir(command) {
  const before = mask(command).slice(0, Math.max(0, mask(command).search(/\bcommit\b/)));
  const gm = new RegExp(`\\bgit\\s+-C\\s+${ARG}`).exec(before);
  const cds = [...before.matchAll(new RegExp(`\\bcd\\s+${ARG}`, "g"))];
  return gm ? valueOf(command, gm, 0) : cds.length ? valueOf(command, cds.at(-1), 0) : ".";
}

export function messageOf(command, cwd) {
  const masked = mask(command);
  const at = Math.max(0, masked.search(/\bcommit\b/));
  const fm = new RegExp(`\\s(?:-[A-Za-z]*F\\s*|--file(?:=|\\s+))${ARG}`).exec(masked.slice(at));
  if (!fm) return command;
  const file = valueOf(command, fm, at);
  // shortcut: a path the shell expands ($VAR, /tmp, /c/ under Git Bash) does not resolve here and reads as unreadable; resolve it if it matters.
  if (file === "-") return null;
  try {
    return `${command}\n${readFileSync(resolve(cwd, commandDir(command), file), "utf8")}`;
  } catch {
    return null;
  }
}

// The selo paths among a detached project's commit files, each given absolute: under its selo home `.selo/`, or a
// selo file another rule names at a checkout's root (`.planning/…`, `selo.yaml`, `VERSION`, `selo-run.mjs`), which
// a detached project keeps under `.selo/`: a stray copy at the root is never the team's. Returned from the checkout.
// `planning: true` (`planning: project`, `project` BR-41): the root's `.planning/` is the project's, never refused.
const ROOT_SELO = /^(?:\.planning(?:\/|$)|selo\.yaml$|VERSION$|selo-run\.mjs$)/;
export const seloPaths = (files, checkout, { planning = false } = {}) =>
  (files ?? [])
    .map((f) => relative(checkout, f).replace(/\\/g, "/"))
    .filter((r) => r && !r.startsWith("../") && r !== ".." && !isAbsolute(r))
    .filter((r) => /^\.selo(?:\/|$)/.test(r) || (ROOT_SELO.test(r) && !(planning && /^\.planning(?:\/|$)/.test(r))));

// A selo line of a commit message (`Spec:`, `Code:`), at a line's start or a quoted message's: never in a detached
// project's own history; under `planning: project` (BR-41) its `Spec:` line is the team's, only `Code:` refused.
export const seloLines = (message, { planning = false } = {}) => [...new Set([...(message ?? "").matchAll(/(?:^|\n|["'])[ \t]*(Spec|Code):[ \t]*\S/g)].map((m) => `${m[1]}:`))].filter((l) => !(planning && l === "Spec:"));

// `askSpec: false`: a detached project's own commit, which carries no `Spec:` line.
export function commitWarnings(command, files, message = command, { askSpec = true } = {}) {
  const b = bare(command);
  const warnings = [];
  const commitPart = b.slice(b.search(/\bcommit\b/));
  if (/\s(?:--all|-[A-Za-z]*a[A-Za-z]*)(?=\s|$)/.test(commitPart.split(/[;&|]/)[0])) warnings.push("`git commit -a` takes every tracked change, other sessions' included: name the files (`git commit --only -- {files}`).");
  if (/\bgit\s+add\s+(?:-A|--all|\.)(?=\s|$)/.test(b)) warnings.push("`git add -A` / `git add .` stages other sessions' files: add only the new files of this work.");
  if (/\s--amend\b/.test(commitPart)) warnings.push("`--amend` rewrites a commit another session may build on: make a new commit.");
  if (askSpec && files !== null && files.some(isCode) && message !== null && !/\bSpec:\s*\S/.test(message)) warnings.push("This commit touches code and has no `Spec:` line in its body: add `Spec: {slug} +FR-NN ~FR-NN · {slug} ~BR-NN`, `Spec: pending ({blueprint})` or `Spec: none ({reason})`, as a second `-m`.");
  return warnings;
}

// The `Spec:` line of a commit, from the raw command: `pending` with its blueprint, `none`, or one id group per file (` · ` between).
export const parseSpecLine = (command) => {
  const line = /\bSpec:\s*([^"'\n]*)/.exec(command)?.[1]?.trim();
  if (!line) return null;
  const pending = /^pending\s*\(([^)]+)\)/.exec(line);
  if (pending) return { pending: pending[1].trim(), groups: {} };
  if (/^none\b/.test(line)) return { none: true, groups: {} };
  const groups = {};
  for (const part of line.split("·")) {
    const [slug, ...rest] = part.trim().split(/\s+/);
    if (slug) groups[slug] = idsIn(rest.join(" "));
  }
  return { groups };
};

// The slug of a spec file: a page (`home`, `web/home`), a domain sheet, a 1.0 area; null for any other file.
export const specSlug = (file) => {
  const f = file.replace(/\\/g, "/");
  return /^\.planning\/pages\/(.+)\.md$/.exec(f)?.[1] ?? /^\.planning\/domain\/([^/]+)\.md$/.exec(f)?.[1] ?? /^\.planning\/features\/([^/]+)\/00_spec\.md$/.exec(f)?.[1] ?? null;
};

// The spec files of the commit, each checked against its group of the Spec: line; a pending blueprint must exist, not merged.
export async function specWarnings(root, command, files) {
  const { checkSpec } = await import("./spec-check.mjs");
  const warnings = [];
  const spec = parseSpecLine(command);
  if (spec?.pending) {
    const bp = join(root, spec.pending);
    if (!existsSync(bp)) warnings.push(`\`Spec: pending\` names ${spec.pending}, which does not exist: name the blueprint this stage builds.`);
    else if (/^\s*-\s+\[x\]\s+Spec merged/im.test(readFileSync(bp, "utf8"))) warnings.push(`\`Spec: pending\` names ${spec.pending}, already merged: cite the final ids (\`Spec: {slug} +FR-NN\`).`);
  }
  for (const file of files ?? []) {
    const slug = specSlug(file);
    if (!slug || !existsSync(join(root, file))) continue;
    const r = checkSpec(readFileSync(join(root, file), "utf8"), spec?.groups[slug] ?? []);
    const problems = [
      r.duplicates.length && `duplicate ids ${r.duplicates.join(", ")}`,
      r.retiredReused.length && `retired ids reused ${r.retiredReused.join(", ")}`,
      r.missing.length && `ids of the Spec: line missing from the spec ${r.missing.join(", ")}`,
    ].filter(Boolean);
    if (problems.length) warnings.push(`spec-check ${slug}: ${problems.join("; ")} (next free: ${r.next.FR}, ${r.next.BR}).`);
  }
  return warnings;
}

// A move at a command's place: its folder is the last group.
const MOVE = new RegExp(`(?:^|[;&|({\\n]|\\b(?:then|do|else)\\b)\\s*(?:cd|chdir|pushd|sl|Set-Location|Push-Location)(?:\\s+-[\\w-]+)*\\s+${ARG}`, "gi");
const ASSIGN = new RegExp(`(?:^|[\\s;&|({])\\$?(\\w+)\\s*=\\s*${ARG}`, "g");
const IN_WORKTREE = /^.*?\/\.claude\/worktrees\/[^/)]+/i;
const slashed = (path) => path.replace(/\\/g, "/");

// The folder under a worktree the command moves the session to, null when none. A Bash `( … )` runs apart, its moves with
// it; PowerShell's parentheses do not. A session already in a worktree is left alone: it has to get out.
export function worktreeMove(command, cwd, isBash = true) {
  if (!/worktrees/i.test(command) || IN_WORKTREE.test(slashed(cwd))) return null;
  // A heredoc's text is no command.
  const text = command.replace(/(<<-?\s*(["']?)(\w+)\2[^\n]*)\n[\s\S]*?\n[ \t]*\3(?=\s*(?:\n|$))/g, "$1");
  const masked = mask(text);
  const values = new Map([...masked.matchAll(ASSIGN)].map((m) => [m[1], valueOf(text, m, 0)]));
  let at = cwd;
  for (const m of masked.matchAll(MOVE)) {
    const before = masked.slice(0, m.index + m[0].length - m.at(-1).length);
    let depth = 0;
    for (const c of before) depth = c === "(" ? depth + 1 : c === ")" ? Math.max(0, depth - 1) : depth;
    if (isBash && depth > 0) continue;
    const folder = valueOf(text, m, 0).replace(/\$\{?(\w+)\}?/g, (whole, name) => values.get(name) ?? whole);
    // Git Bash's `/c/…` is `C:/…`.
    at = resolve(at, process.platform === "win32" ? folder.replace(/^\/([a-z])(?=\/|$)/i, "$1:/") : folder);
    const worktree = IN_WORKTREE.exec(slashed(at))?.[0];
    if (worktree !== undefined) return worktree;
  }
  return null;
}

// Whether a session's request is a landing: typed or launched as `/selo-flow:pilot land …`, or Selo Ops' own words around it.
export const isLandingRequest = (text) =>
  /^\s*(?:\/selo-flow:pilot\s+land\s|Land the (?:worktree|release train) [\s\S]*?\/selo-flow:pilot land\s)/.test(text) || (/^\s*<command-(?:name|message)>/.test(text) && /<command-name>\/selo-flow:pilot<\/command-name>\s*<command-args>\s*land\s/.test(text));

// The session's first prompt, from its transcript's head: the request it was opened with, whatever came after.
// shortcut: a landing typed later in a session opened for something else is not seen; read the last command if it matters.
const HEAD = 256 * 1024;
export function firstPrompt(transcript) {
  let fd;
  try {
    fd = openSync(transcript, "r");
    const head = Buffer.alloc(HEAD);
    for (const line of head.toString("utf8", 0, readSync(fd, head, 0, HEAD, 0)).split("\n")) {
      if (!line.includes('"user"')) continue;
      const row = JSON.parse(line);
      const content = row.message?.content;
      if (row.type !== "user" || row.isMeta || row.isSidechain || row.toolUseResult !== undefined || content === undefined) continue;
      return typeof content === "string" ? content : content.map((part) => part.text ?? "").join("");
    }
  } catch {
    // no transcript, or a first line longer than its head: nothing is refused on a guess
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
  return "";
}

const gitLines = (root, ...args) => {
  try {
    return execFileSync("git", args, { cwd: root, encoding: "utf8" }).split(/\r?\n/).filter(Boolean);
  } catch {
    return null;
  }
};
const gitFiles = (root, ...args) => gitLines(root, "diff", "--name-only", ...args);
const staged = (root) => gitFiles(root, "--cached");
// The tracked files a commit deletes: a named path commits the disk (gone from it), a staged one the index (`git rm`).
const deleted = (root, named) => gitFiles(root, "--no-renames", "--diff-filter=D", ...(named ? ["HEAD"] : ["--cached"])) ?? [];

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let data = "";
  for await (const chunk of process.stdin) data += chunk;
  let event = {};
  try {
    event = JSON.parse(data.replace(/^\uFEFF/, "").trim() || "{}");
  } catch {
    process.exit(0);
  }
  const command = String(event.tool_input?.command ?? "");
  const cwd = event.cwd ?? process.cwd();
  const output = (o) => (process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", ...o } }) + "\n"), process.exit(0));
  // A subagent's folder is its own: its moves never carry to the session. The transcript is read for a move into a worktree alone.
  const isBash = event.tool_name !== "PowerShell";
  const worktree = event.agent_id ? null : worktreeMove(command, cwd, isBash);
  if (worktree !== null && isLandingRequest(firstPrompt(event.transcript_path)))
    output({ permissionDecision: "deny", permissionDecisionReason: `selo: a landing session never moves into a worktree: this command would leave it in ${worktree}, which the landing has to remove, and the names left would stay unlanded. Run it from the base checkout: \`git -C ${worktree} …\` for git, \`node \${CLAUDE_PLUGIN_ROOT}/scripts/quiet.mjs "cd ${worktree}/{component path} && {command}"\` for a build, a test or a lint, else a subshell${isBash ? "" : ", with the Bash tool (PowerShell's parentheses do not isolate)"}: \`(cd ${worktree}/{component path} && {command})\`.` });
  if (!isCommit(command)) process.exit(0);
  const { findRoot, planningValue, seloHome, missingCompanion, vaultOf, vaultHomeAt } = await import("./manifest.mjs");
  // The repository the command commits in: a commit in another repository is none of this project's.
  const dir = resolve(cwd, commandDir(command));
  const at = existsSync(dir) ? dir : cwd;
  // A detached project's worktree without its companion: still the team's repository, its guard kept.
  const lost = missingCompanion(at);
  const inside = (dir, p) => !relative(dir, p).startsWith("..") && !isAbsolute(relative(dir, p));
  // The vault lies outside the checkout: its commit is the companion's of the session's project when the vault holds
  // that project's home.
  const vaultCheckout = () => {
    const root = findRoot(cwd);
    const vault = root === null ? null : vaultOf(root);
    return vault && inside(vault.companion, resolve(at)) ? root : null;
  };
  const checkout = lost?.worktree ?? vaultCheckout() ?? findRoot(at);
  // A vault's home with no project around (the session opened in the vault): its commits still stay in it (BR-29).
  const loose = checkout === null ? vaultHomeAt(at) : null;
  if (checkout === null && loose === null) process.exit(0);
  let home = loose?.home;
  if (!loose) {
    try {
      home = lost ? join(checkout, ".selo") : seloHome(checkout);
    } catch {
      home = join(checkout, ".selo"); // two projects' folders checked out: the project's guard kept, no folder's
    }
  }
  // The companion's clone: the home, or the `.selo/` around a project's folder of a shared companion, or the vault.
  const vault = lost || loose ? null : vaultOf(checkout);
  const companion = loose ? loose.companion : home === checkout ? checkout : vault && home === vault.home ? vault.companion : join(checkout, ".selo");
  // How the companion's git is named in a refusal: `.selo`, or the vault's path.
  const cdir = !loose && inside(checkout, companion) ? relative(checkout, companion).replace(/\\/g, "/") : companion.replace(/\\/g, "/");
  // A detached project: its companion's commits are selo's (checked from the home), the checkout's are the team's.
  const project = !loose && home !== checkout && !inside(companion, resolve(at));
  // `planning: project` (BR-41): the `.planning/` of a detached project is its checkout's, checked as attached.
  // Read from the home: a worktree without its companion has none, its base checkout's says it.
  let modeHome = home;
  if (lost) {
    try {
      modeHome = seloHome(lost.base);
    } catch {
      // two projects' folders checked out: the full guard kept
    }
  }
  const planning = home !== checkout && planningValue(modeHome) === "project";
  const root = project ? checkout : home;
  const cached = namedFiles(command) === null ? staged(project ? checkout : companion) : null;
  let files = namedFiles(command) ?? (cached === null ? null : [...new Set([...cached, ...addedFiles(command)])]);
  const message = messageOf(command, cwd);
  if (project) {
    // Named and added paths are from the commit's folder, staged ones from the repository's top.
    const absolute = [...(namedFiles(command) ?? addedFiles(command)).map((f) => resolve(at, f)), ...(cached ?? []).map((f) => resolve(root, f))];
    // A selo path the commit deletes takes selo out of the history: a converted project's removal commit (setup detached).
    const gone = new Set(seloPaths(deleted(root, namedFiles(command) !== null).map((f) => resolve(root, f)), checkout));
    const paths = seloPaths(absolute, checkout, { planning }).filter((p) => !gone.has(p));
    const lines = seloLines(message ?? command, { planning });
    const why = [paths.length && `names or stages ${paths.join(", ")}`, lines.length && `has a ${lines.join(" / ")} line`].filter(Boolean);
    if (why.length)
      output({ permissionDecision: "deny", permissionDecisionReason: `selo: this detached project's history holds nothing of selo, and this commit ${why.join(" and ")}. Selo's files and lines go to the companion: unstage them (\`git restore --staged -- {paths}\`), give the project's commit a message in the team's convention, and commit the selo files in the companion with \`git -C ${cdir} add {files}\`, \`git -C ${cdir} commit …\`${lost ? ` (this worktree has no companion yet: \`node \${CLAUDE_PLUGIN_ROOT}/scripts/landing.mjs companion ${checkout.replace(/\\/g, "/")}\`)` : ""}.` });
  }
  if (!project && home !== companion) {
    // A project's folder of a shared companion: its commits stay in it (BR-29); its files checked from the folder.
    const absolute = [...(namedFiles(command) ?? addedFiles(command)).map((f) => resolve(at, f)), ...(cached ?? []).map((f) => resolve(companion, f))];
    const outside = [...new Set(absolute.filter((p) => !inside(home, p)).map((p) => relative(companion, p).replace(/\\/g, "/") || "."))];
    const folder = relative(companion, home).replace(/\\/g, "/");
    if (outside.length)
      output({ permissionDecision: "deny", permissionDecisionReason: `selo: this project's companion commits touch its folder \`${folder}/\` only (\`project\` BR-29), and this commit names or stages ${outside.join(", ")}, outside it: unstage it (\`git -C ${cdir} restore --staged -- {paths}\`) and commit the folder's files only, \`git -C ${cdir} commit --only -m "{subject}" -m "{body}" -- ${folder}/{paths}\`.` });
    if (files !== null) files = absolute.map((p) => relative(home, p).replace(/\\/g, "/"));
  }
  if (!project && planning) {
    // Under `planning: project`, the home holds no `.planning/`: a companion commit staging one is refused.
    // A folder holding it (the home, `.planning/` itself) stands for the files the commit takes there: the tracked ones
    // changed, and, named on a `git add`, the untracked ones. A removal passes.
    const area = join(home, ".planning");
    const added = addedFiles(command).map((f) => resolve(at, f));
    const absolute = [...(namedFiles(command)?.map((f) => resolve(at, f)) ?? added), ...(cached ?? []).map((f) => resolve(companion, f))];
    const holds = (p) => inside(p, area);
    const gone = new Set(deleted(companion, namedFiles(command) !== null).map((f) => resolve(companion, f)));
    const changed = absolute.some(holds) ? (gitFiles(companion, "--no-renames", "--diff-filter=d", "HEAD", "--", area) ?? gitFiles(companion, "--cached", "--", area) ?? []) : [];
    const untracked = added.some(holds) ? (gitLines(companion, "ls-files", "--others", "--exclude-standard", "--", area) ?? []) : [];
    const files = [...absolute.filter((p) => inside(area, p) && !holds(p) && !gone.has(p)), ...[...changed, ...untracked].map((f) => resolve(companion, f))];
    const stray = [...new Set(files.map((p) => relative(companion, p).replace(/\\/g, "/")))];
    if (stray.length)
      output({ permissionDecision: "deny", permissionDecisionReason: `selo: this project keeps its .planning/ in its own repository (\`planning: project\`, \`project\` BR-41), and this companion commit names or stages ${stray.join(", ")}: unstage it (\`git -C ${cdir} restore --staged -- {paths}\`) and write the file at the checkout's root, \`.planning/…\`, committed with the project's code.` });
  }
  const warnings = [...commitWarnings(command, files, message, { askSpec: !project || planning }), ...(project && !planning ? [] : await specWarnings(root, message ?? command, files))];
  if (warnings.length === 0) process.exit(0);
  output({ additionalContext: `selo commit check (a warning, the commit is not blocked):\n- ${warnings.join("\n- ")}` });
}
