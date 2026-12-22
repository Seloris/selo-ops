#!/usr/bin/env node
// SessionStart and SubagentStart hook: in a detached project (rules.md, A detached project) Claude Code loads only the
// team's own CLAUDE.md files, so selo's instructions, its home's `CLAUDE.md` and `rules/*.md` (`.selo/`, or the
// project's folder `.selo/{folder}/` of a shared companion, or its folder `Artefacts/{folder}` of the person's vault), are given here as the
// context of the session and of each subagent, under Claude Code's cap on a hook's context (MAX_CONTEXT): the home's
// CLAUDE.md whole when it fits (else its head and a line to read it whole), each rule file as one line to read (a
// path-scoped one with its paths). A worktree whose companion is not made gets one line: how to make it. A component's instructions
// (`.selo/components/{name}.md`) are not given: the skills read them from the manifest's `file`. In any selo project,
// attached or detached, the person's SELO_COMMIT_MESSAGE `short` or `subject` (scripts/settings.mjs) is added as one
// paragraph, so that a commit made without a skill follows it too (`settings` BR-40). Nothing else in an attached project
// (Claude Code loads its files itself), nothing outside a selo project or on bad input. Always exits 0.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findPlanning, findRoot, missingCompanion, seloHome, vaultOf } from "./manifest.mjs";
import { seloSettings } from "./settings.mjs";

// A rule file's front matter: its `description` and `paths` (block list or inline), or null without one.
const frontMatter = (text) => {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!m) return null;
  const description = /^description:\s*"?(.*?)"?\s*$/m.exec(m[1])?.[1] ?? null;
  const inline = /^paths:\s*\[(.*)\]\s*$/m.exec(m[1])?.[1];
  const block = /^paths:\s*\r?\n((?:\s+-.*\r?\n?)+)/m.exec(m[1])?.[1];
  const paths = inline !== undefined ? inline.split(",") : block ? block.split(/\r?\n/).map((l) => l.replace(/^\s*-\s*/, "")) : [];
  return { description, paths: paths.map((p) => p.trim().replace(/^["']|["']$/g, "")).filter(Boolean), body: text.slice(m[0].length) };
};

// Claude Code caps a hook's context (about 10,000 characters; past it, a preview and a file path): the text stays
// under MAX_CONTEXT. `.selo/CLAUDE.md` in full when it fits, else its head and a line to read it whole; every rule
// file as one line to read (its description, and its paths for a path-scoped one).
export const MAX_CONTEXT = 8000;

// A detached project's worktree whose companion is not made: one line telling how to make it.
const lostLine = (lost) =>
  `selo, a detached project (its base checkout ${lost.base.replace(/\\/g, "/")} holds its companion \`.selo/\`): this worktree has no companion \`.selo/\` yet, so selo's instructions, specs and blueprints are missing here. Before anything else, run \`node ${join(dirname(fileURLToPath(import.meta.url)), "landing.mjs").replace(/\\/g, "/")} companion ${lost.worktree.replace(/\\/g, "/")}\`, then read its selo home's \`CLAUDE.md\` (\`.selo/CLAUDE.md\`, or \`.selo/{folder}/CLAUDE.md\` in a shared companion, \`.selo/Artefacts/{folder}/CLAUDE.md\` in the vault). Never commit a selo file nor a \`Spec:\` line in this repository.`;

// The instructions of the detached project holding `cwd`, as one text, or null.
export function instructions(cwd) {
  const lost = missingCompanion(cwd);
  if (lost) return lostLine(lost);
  const root = findRoot(cwd);
  if (root === null) return null;
  const home = seloHome(root);
  if (home === root) return null;
  // `.selo`, or `.selo/{folder}` in a shared companion (`project` BR-28), or the vault's folder (`project` BR-37):
  // every path below from the root, the vault's absolute in the base checkout.
  const rel = relative(root, home);
  const at = (rel.startsWith("..") || isAbsolute(rel) ? home : rel).replace(/\\/g, "/");
  const vault = vaultOf(root);
  const rules = join(home, "rules");
  const names = existsSync(rules) ? readdirSync(rules).filter((f) => f.endsWith(".md")).sort() : [];
  const pointers = names.map((name) => {
    const fm = frontMatter(readFileSync(join(rules, name), "utf8"));
    const what = fm?.description ? ` (${fm.description})` : "";
    return fm?.paths.length ? `- \`${at}/rules/${name}\`${what}: read it before working on ${fm.paths.map((p) => `\`${p}\``).join(", ")}.` : `- \`${at}/rules/${name}\`${what}: read it before the first change.`;
  });
  const claude = join(home, "CLAUDE.md");
  if (!existsSync(claude) && !pointers.length) return null;
  const where = vault && home === vault.home ? `\`${at}/\`, this project's folder of the person's vault \`${vault.companion.replace(/\\/g, "/")}\` (a repository of its own, never in the project's history; its commits touch this folder only)` : at === ".selo" ? "\`.selo/\` (a repository of its own, never in the project's history)" : `\`${at}/\`, this project's folder of the shared companion \`.selo/\` (a repository of its own, never in the project's history; its commits touch this folder only)`;
  // `planning: project` (`project` BR-41): `.planning/` is the project's own, at its root.
  const planning = findPlanning(root) === root;
  const head = planning
    ? `selo, a detached project: its instructions live in its selo home ${where} and hold as if they sat at the root. Paths they give from the root (\`selo.yaml\`, \`VERSION\`) are under \`${at}/\`; its \`.planning/…\` (specs, blueprints, mockups, changelog) is the project's own, at the root, committed with its code and its \`Spec:\` line (\`planning: project\`).`
    : `selo, a detached project: its instructions live in its selo home ${where} and hold as if they sat at the root. Paths they give from the root (\`.planning/…\`, \`selo.yaml\`, \`VERSION\`) are under \`${at}/\`.`;
  const tail = pointers.length ? `\n\n## Rules\n\n${pointers.join("\n")}` : "";
  if (!existsSync(claude)) return `${head}${tail}`;
  const text = readFileSync(claude, "utf8").trim();
  const whole = `${head}\n\n## ${at}/CLAUDE.md\n\n${text}${tail}`;
  if (whole.length <= MAX_CONTEXT) return whole;
  const cut = `\n\n[… cut: \`${at}/CLAUDE.md\` is longer than this context allows. Read it whole (the Read tool) before anything else.]`;
  const intro = `\n\n[Read \`${at}/CLAUDE.md\` whole before anything else: only its head is given here.]\n\n## ${at}/CLAUDE.md (head)\n\n`;
  const room = MAX_CONTEXT - head.length - intro.length - cut.length - tail.length;
  const lines = text.split("\n");
  let part = "";
  for (const line of lines) {
    if (part.length + line.length + 1 > room) break;
    part += `${line}\n`;
  }
  return `${head}${intro}${part.trimEnd()}${cut}${tail}`;
}

// What a commit says under its subject, for the two styles that shorten it; `detailed` is the rules' own, no note. A few
// hundred characters, added past MAX_CONTEXT but under Claude Code's cap.
const BODY = { subject: "nothing: the subject alone", short: "one or two lines, what changed and why" };
const commitNote = (style) =>
  BODY[style]
    ? `selo commit messages (SELO_COMMIT_MESSAGE=${style}, the person's setting): in every commit you make in this project, with a selo skill or without, the body under the subject is ${BODY[style]}. The \`Spec:\` line (and a companion commit's \`Code:\` line) stays where this project's commits carry one, as do the trailers; they do not count. This wins over any selo rule, skill or CLAUDE.md that asks for stages, decisions or details in a commit's body: list them (Business decisions, Technical defaults, conflicts resolved) in your report instead. It only shortens: it never adds a body the project's commits do not use, and a body the team's own convention requires (\`docs/CONTRIBUTING.md\`, « Team commits », a commit check) stays, as short as that convention allows.`
    : null;

// The hook's output for one event, or null. `env`: the person's settings. Never throws.
export function hookOutput(event, env = process.env) {
  try {
    const name = event?.hook_event_name;
    if (name !== "SessionStart" && name !== "SubagentStart") return null;
    const cwd = event.cwd ?? process.cwd();
    const given = instructions(cwd);
    const note = given !== null || findRoot(cwd) !== null ? commitNote(seloSettings(env).commitMessage) : null;
    const text = [given, note].filter(Boolean).join("\n\n");
    return text === "" ? null : { hookSpecificOutput: { hookEventName: name, additionalContext: text } };
  } catch {
    return null;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let data = "";
  for await (const chunk of process.stdin) data += chunk;
  let event = null;
  try {
    event = JSON.parse(data.replace(/^\uFEFF/, "").trim() || "{}");
  } catch {
    process.exit(0);
  }
  const out = hookOutput(event);
  if (out !== null) process.stdout.write(JSON.stringify(out) + "\n");
  process.exit(0);
}
