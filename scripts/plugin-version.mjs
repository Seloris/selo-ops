#!/usr/bin/env node
// A plugin's version, owned by its landing (`project` BR-43): scripts/land.mjs calls `release` for selo-flow and
// selo-feed; run by hand before a commit on main, or as a component's `land` command by selo's landing.mjs.
// Folds the changelog.d/*.md fragments named (never another session's: on main, parallel sessions keep theirs
// uncommitted there) into CHANGELOG.md under one new version and bumps .claude-plugin/plugin.json to it. A fragment: its first line `{major|minor|patch}: {title}`, then its body;
// `{version}` in the body becomes the new version. Prints the files it wrote, one per line, from the plugin's
// folder; no fragment named: prints nothing (`release` given `subjects`, commit subjects: a patch, an entry each). A malformed fragment: exit 1, nothing written.
//   node plugin-version.mjs [plugin folder] [file…]   (default: the current folder)
// The files are paths from the current folder; only those in the plugin's changelog.d/ ending in .md and present are
// fragments, the others are ignored (the landing passes every file of the work under the plugin's folder).
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const LEVELS = ["patch", "minor", "major"];

export const bump = (version, level) => {
  const [major, minor, patch] = version.split(".").map(Number);
  return level === "major" ? `${major + 1}.0.0` : level === "minor" ? `${major}.${minor + 1}.0` : `${major}.${minor}.${patch + 1}`;
};

export const parseFragment = (text, name) => {
  const [first, ...rest] = text.replace(/\r\n/g, "\n").trim().split("\n");
  const m = /^(major|minor|patch):\s*(\S.*)$/.exec(first ?? "");
  if (!m) throw new Error(`${name}: the first line must be "{major|minor|patch}: {title}"`);
  return { level: m[1], title: m[2].trim(), body: rest.join("\n").trim() };
};

const today = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

export const release = (dir, files = [], day = today(), subjects = []) => {
  const fragDir = join(dir, "changelog.d");
  const names = [...new Set(files.map((f) => resolve(f)).filter((f) => dirname(f) === fragDir && f.endsWith(".md") && existsSync(f)).map((f) => basename(f)))].sort();
  const fragments = names.length ? names.map((n) => parseFragment(readFileSync(join(fragDir, n), "utf8"), `changelog.d/${n}`)) : subjects.map((title) => ({ level: "patch", title, body: "" }));
  if (!fragments.length) return [];
  const pluginFile = join(dir, ".claude-plugin", "plugin.json");
  const plugin = readFileSync(pluginFile, "utf8");
  const { name, version } = JSON.parse(plugin);
  const next = bump(version, LEVELS[Math.max(...fragments.map((f) => LEVELS.indexOf(f.level)))]);
  const entries = fragments.map((f) => `## ${day} — ${name} ${next}: ${f.title}\n\n${f.body ? `${f.body.replaceAll("{version}", next)}\n\n` : ""}`).join("");
  const changelogFile = join(dir, "CHANGELOG.md");
  const changelog = readFileSync(changelogFile, "utf8").replace(/\r\n/g, "\n");
  const at = changelog.search(/^## /m);
  writeFileSync(changelogFile, at < 0 ? `${changelog.trimEnd()}\n\n${entries}`.trimEnd() + "\n" : changelog.slice(0, at) + entries + changelog.slice(at));
  writeFileSync(pluginFile, plugin.replace(/("version"\s*:\s*")[^"]+(")/, `$1${next}$2`));
  for (const n of names) rmSync(join(fragDir, n));
  return ["CHANGELOG.md", ".claude-plugin/plugin.json", ...names.map((n) => `changelog.d/${n}`)];
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [first, ...rest] = process.argv.slice(2);
    const isDir = first !== undefined && existsSync(first) && statSync(first).isDirectory();
    const files = release(resolve(isDir ? first : "."), isDir ? rest : process.argv.slice(2));
    if (files.length) console.log(files.join("\n"));
  } catch (e) {
    process.stderr.write(`${e.message}\n`);
    process.exit(1);
  }
}
