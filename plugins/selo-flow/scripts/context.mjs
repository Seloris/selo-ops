#!/usr/bin/env node
// What a role opens a work with, in one call and one screen: the person's settings, the checkout, the components, the
// first open line of a blueprint's Progress with its stage, the sheets with their zones and next ids, the uncommitted
// files, and the rule files this role reads here. Reads only (git included: no lock, no index refresh).
// Usage: node ${CLAUDE_PLUGIN_ROOT}/scripts/context.mjs {role} [{blueprint .md | sheet…}]   from the checkout
//   {role}   orchestrator (pilot), planner (blueprint), implementer (build with a blueprint, fastlane without),
//            reviewer, tester;
//   {sheet}  a page or domain slug, or a part of one (`sessions-live#detail`).
// What it cannot see is the prompt's options: the skills name the files those ask for.
// Every list is capped, so that the shell never cuts the output. Exits 1 outside a selo project, 2 on a usage error.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { instructions } from "./instructions.mjs";
import { list as landings } from "./landing.mjs";
import { findRoot, headBranch, missingCompanion, readManifest, stages } from "./manifest.mjs";
import { projectEnv, seloSettings } from "./settings.mjs";
import { currentSlot, normRoot, readSlots, seloDir } from "./slots.mjs";
import { checkSpec, nextAcrossWorktrees, parseBlueprint, specPath, zonesOf } from "./spec-check.mjs";

export const ROLES = ["orchestrator", "planner", "implementer", "reviewer", "tester"];

const git = (cwd, ...args) => execFileSync("git", ["--no-optional-locks", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trimEnd();
const tryGit = (...args) => {
  try {
    return git(...args);
  } catch {
    return "";
  }
};
const slashes = (path) => path.replace(/\\/g, "/");
const clip = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const capped = (items, max) => (items.length > max ? [...items.slice(0, max), `… ${items.length - max} more`] : items);
const count = (n) => n.toLocaleString("en-US");

// Where the session is: the base branch's shared checkout, a worktree, the main checkout on a branch under test
// (rules-under-test.md), or on another branch.
const checkoutOf = (m) => {
  const branch = headBranch(m.root);
  const isWorktree = resolve(m.root, git(m.root, "rev-parse", "--git-dir")) !== resolve(m.root, git(m.root, "rev-parse", "--git-common-dir"));
  const kind = branch === m.baseBranch ? "base" : isWorktree ? "worktree" : branch !== null && landings(m.root).some((e) => e.branch === branch) ? "under test" : "other branch";
  const [behind, ahead] = tryGit(m.root, "rev-list", "--left-right", "--count", `refs/heads/${m.baseBranch}...HEAD`).split(/\s+/);
  const hasSlot = readSlots(seloDir(m.root)).some((r) => r.root === normRoot(m.root));
  return { kind, branch, behind, ahead, slot: hasSlot ? `slot ${m.slot}` : "no slot yet" };
};

const KIND = {
  base: "the base branch, shared with other sessions",
  worktree: "a worktree",
  "under test": "the main checkout on a branch under test",
  "other branch": "the main checkout, on neither the base branch nor a branch under test",
};

const dirtyOf = (m) => {
  const of = (repo, prefix) => tryGit(repo, "-c", "core.quotePath=false", "status", "--porcelain", "--untracked-files=all").split("\n").filter(Boolean).map((l) => l.slice(0, 3) + prefix + l.slice(3));
  return [...of(m.root, ""), ...(m.companion ? of(m.companion, `${slashes(relative(m.root, m.companion))}/`) : [])];
};

// A component's commands a role runs; the orchestrator and the planner run none.
const COMMANDS = { implementer: ["prepare", "build", "test", "lint", "handoff"], reviewer: ["build", "test"], tester: ["demo", "serve"] };
const componentLines = (role, c) => {
  const facts = [c.name, `${c.path}/`, c.kind, c.stack, c.skin && `skin ${c.skin}`, c.layers?.length && `layers ${c.layers.join(" → ")}`, c.needs.length && `needs ${c.needs.join(", ")}`, c.handoff && `handoff ${c.handoff}`, role === "tester" && c.demoUrl && `demo ${c.demoUrl}`, role === "tester" && c.url && `url ${c.url}`, c.missingFile && "NO CLAUDE.md: /selo-flow:setup component"];
  const commands = (COMMANDS[role] ?? []).filter((k) => c.commands?.[k]).map((k) => `${k}: ${c.commands[k]}`);
  return [`- ${facts.filter(Boolean).join(" · ")}`, ...(commands.length ? [`  ${commands.join(" · ")}`] : [])];
};

const OPEN = /^\s*-\s+\[ \]\s+(.+?)\s*$/;
const progressOf = (text) => (/^## Progress\s*$([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(text)?.[1] ?? "").split(/\r?\n/).filter((l) => /^\s*-\s+\[.\]/.test(l));
const isOpenBlueprint = (text) => !/^Legacy:/m.test(text) && !parseBlueprint(text).merged;

// The lines of `## {name}` or `### {name}`, up to the next heading of its level or above; empty without one.
const sectionLines = (lines, name) => {
  const at = lines.findIndex((l) => new RegExp(`^##+ ${name}\\s*$`).test(l));
  if (at < 0) return [];
  const level = lines[at].indexOf(" ");
  const end = lines.findIndex((l, i) => i > at && /^#+ /.test(l) && l.indexOf(" ") <= level);
  return lines.slice(at + 1, end < 0 ? undefined : end);
};

const blueprintLines = (m, file, text) => {
  const lines = text.split(/\r?\n/);
  const progress = progressOf(text);
  const next = progress.map((l) => OPEN.exec(l)?.[1]).find(Boolean) ?? null;
  const number = /^Stage\s+(\d+)\b/.exec(next ?? "")?.[1];
  const headings = lines.flatMap((l, i) => (/^#{2,3} /.test(l) ? [{ name: l.replace(/^#+ /, ""), at: i + 1 }] : []));
  const ranges = headings.map(({ name, at }, i) => `${name} ${at}-${(headings[i + 1]?.at ?? lines.length + 1) - 1}`);
  const state = /^Legacy:/m.test(text) ? "LEGACY: history, never built" : parseBlueprint(text).merged ? "MERGED: the work is done" : tryGit(m.planning, "log", "-1", "--format=%h", "--", file) ? null : "NOT COMMITTED: a draft";
  const stage = [];
  if (number) {
    const all = sectionLines(lines, "Stages");
    const from = all.findIndex((l) => l.startsWith(`${number}. `));
    const to = all.findIndex((l, i) => i > from && /^\d+\. /.test(l));
    if (from >= 0) stage.push(...all.slice(from, to < 0 ? undefined : to).filter((l) => l.trim()));
  }
  const handover = sectionLines(lines, "Handover").filter((l) => l.trim());
  return [
    `Blueprint: ${[slashes(relative(m.root, file)), clip(lines[0].replace(/^# /, ""), 120), `${count(text.length)} characters`, state].filter(Boolean).join(" · ")}`,
    `Next: ${next ?? "nothing open in Progress"} (${progress.filter((l) => /\[[x-]\]/i.test(l)).length} of ${progress.length} lines ticked)`,
    ...(stage.length ? [clip(stage.join("\n"), 1800)] : []),
    ...(handover.length ? ["Handover:", ...capped(handover.map((l) => clip(l, 300)), 10)] : []),
    `Its lines, for Read's offset and limit: ${capped(ranges, 24).join(" · ")}`,
  ];
};

const sheetLine = (m, slug, deltaIds, self) => {
  const file = specPath(slug, m.root);
  if (!existsSync(file)) return `- ${slug} · no such sheet (a new one?)`;
  const text = readFileSync(file, "utf8");
  const next = nextAcrossWorktrees(file, checkSpec(text).next, self);
  const zones = capped(zonesOf(text).map((z) => z.slug), 14).join(", ");
  return `- ${slug} · ${count(text.length)} characters · zones ${zones || "none"} · next ${["FR", "BR", "Q"].map((k) => next[k]).join(" ")}${deltaIds.length ? ` · in the delta ${capped(deltaIds, 25).join(" ")}` : ""}`;
};

const markdownIn = (dir, prefix = "") => {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === "assets" ? [] : markdownIn(join(dir, e.name), `${prefix}${e.name}/`)) : e.name.endsWith(".md") ? [`${prefix}${e.name.slice(0, -3)}`] : [])).sort();
};

const openBlueprints = (m, slugs) =>
  markdownIn(join(m.planning, ".planning", "blueprints")).reverse().flatMap((name) => {
    const text = readFileSync(join(m.planning, ".planning", "blueprints", `${name}.md`), "utf8");
    if (!isOpenBlueprint(text)) return [];
    const bp = parseBlueprint(text);
    const touched = [...bp.pages, ...bp.domain, ...bp.lines.map((l) => l.slug)];
    if (slugs.length && !slugs.some((s) => touched.includes(s))) return [];
    return [`- ${name}.md · next: ${progressOf(text).map((l) => OPEN.exec(l)?.[1]).find(Boolean) ?? "nothing open"}`];
  });

// The files a role reads here whatever its prompt's options, `rules.md` aside; `finish`: a blueprint with no stage left.
const readsOf = (role, { m, checkout, settings, blueprint, finish }) => {
  const inWorktree = checkout.kind === "worktree";
  const own = {
    orchestrator: ["reference/rules-lanes.md", "reference/rules-autonomous.md", settings.questions !== "all" && "reference/rules-orchestrator.md", blueprint && "reference/rules-blueprint.md"],
    planner: ["reference/rules-blueprint.md", "reference/rules-specs.md", "reference/rules-commits.md", "templates/planning/blueprint.md"],
    implementer: blueprint
      ? ["reference/rules-blueprint.md", "reference/rules-commits.md", finish && "skills/build/end.md", finish && "reference/rules-changelog.md", finish && inWorktree && "reference/rules-landing.md"]
      : ["reference/rules-specs.md", "reference/rules-commits.md"],
    reviewer: [],
    tester: ["reference/rules-run.md"],
  }[role];
  const works = role === "orchestrator" || role === "planner" || role === "implementer";
  return [
    ...own,
    m.detached && "reference/rules-detached.md",
    works && inWorktree && "reference/rules-worktree.md",
    works && checkout.kind === "under test" && "reference/rules-under-test.md",
    role === "implementer" && settings.singleCommit === "on" && "reference/rules-single-commit.md",
  ].filter(Boolean);
};

export function contextOf(role, args = [], { cwd = process.cwd(), env = process.env } = {}) {
  const root = findRoot(cwd);
  const m = readManifest(cwd, { slot: root ? currentSlot(root) : 0, env });
  const settings = seloSettings(env, projectEnv(m.root));
  const checkout = checkoutOf(m);
  const file = args.filter((a) => a.endsWith(".md")).map((a) => [resolve(cwd, a), resolve(m.planning, a)].find((p) => existsSync(p)) ?? a)[0];
  if (file && !existsSync(file)) throw Object.assign(new Error(`No blueprint ${file} in this checkout`), { usage: true });
  const text = file ? readFileSync(file, "utf8") : null;
  const bp = text === null ? null : parseBlueprint(text);
  const asked = args.filter((a) => !a.endsWith(".md")).map((a) => a.split("#")[0]);
  const slugs = [...new Set([...asked, ...(bp ? [...bp.pages, ...bp.domain, ...bp.lines.filter((l) => l.slug).map((l) => l.slug)] : [])])];
  const idsOf = (slug) => (bp?.lines ?? []).filter((l) => l.slug === slug && l.id).map((l) => (l.op === "+" ? `+${l.id}` : l.id));
  const finish = text !== null && !progressOf(text).some((l) => /^\s*-\s+\[ \]\s+Stage\b/.test(l));
  const dirty = dirtyOf(m);
  const reads = readsOf(role, { m, checkout, settings, blueprint: bp !== null, finish });
  const components = stages(m);
  const model = (r) => `${r} ${m.models[r]}${m.efforts[r] ? ` (${m.efforts[r]})` : ""}`;

  const out = [
    `${m.name} · ${role} · ${slashes(m.root)}`,
    `Checkout: ${KIND[checkout.kind]} · branch ${checkout.branch ?? "none (detached HEAD)"} · base ${m.baseBranch}${checkout.ahead === undefined ? "" : ` (${checkout.ahead} ahead, ${checkout.behind} behind)`} · ${checkout.slot}${m.fixedPorts ? " · one instance of the app for every checkout (rules-run.md)" : ""}`,
    ...(m.detached ? [`Detached project: selo's files in ${slashes(m.home)} · .planning/ in ${slashes(m.planning)} · companion ${slashes(m.companion ?? m.home)}, base ${m.companionBranch}`] : []),
    `Settings: ${["questions", "commit", "land", "merge", "worktree", "singleCommit", "commitMessage"].map((k) => `${k} ${settings[k]}`).join(" · ")}${settings.unapplied.length ? ` · unapplied ${settings.unapplied.join(", ")}` : ""}`,
    `Language: chat ${m.language.chat}, repo ${m.language.repo} · changelog ${m.changelog} · models ${["planner", "implementer", "reviewer", "tester", "runner", "explorer"].map(model).join(", ")}`,
    ...capped(m.warnings, 4).map((w) => `Warning: ${clip(w, 300)}`),
    "Components, in stage order (the rest: manifest.mjs):",
    ...capped(components.map((c) => componentLines(role, c).join("\n")), 8),
  ];
  if (text !== null) out.push("", ...blueprintLines(m, file, text));
  if (slugs.length) out.push("", "Sheets (`spec-check.mjs {sheet} --read \"{zone | ids}\"` gives a part alone):", ...capped(slugs, 14).map((s) => (s.startsWith("…") ? s : sheetLine(m, s, idsOf(s), file ? basename(file) : null))));
  else out.push("", ...["pages", "domain"].map((d) => `${d}: ${capped(markdownIn(join(m.planning, ".planning", d)), 40).join(", ") || "none"}`));
  if (text === null) {
    const open = openBlueprints(m, asked);
    out.push(`Open blueprints${asked.length ? " on these sheets" : ""}: ${open.length || "none"}`, ...capped(open, 6));
  }
  out.push("", `Uncommitted: ${dirty.length ? `${dirty.length} file${dirty.length > 1 ? "s" : ""}` : "none"}`, ...capped(dirty, 10));
  const plugin = slashes(fileURLToPath(new URL("..", import.meta.url))).replace(/\/$/, "");
  out.push("", role === "reviewer" && !reads.length ? "Read now: nothing more, your instructions hold your rules" : `Read now, whole, in one message, from ${plugin}/ (reference/rules.md first, unless your instructions hold it): ${reads.join(" · ")}`);
  return out.join("\n");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [role, ...args] = process.argv.slice(2);
  if (!ROLES.includes(role)) {
    console.error(`usage: context.mjs {${ROLES.join(" | ")}} [{blueprint .md} | {sheet}…]`);
    process.exit(2);
  }
  const lost = missingCompanion(process.cwd());
  try {
    if (lost) throw new Error(instructions(process.cwd()));
    console.log(contextOf(role, args));
  } catch (e) {
    console.error(e.message);
    process.exit(e.usage ? 2 : 1);
  }
}
