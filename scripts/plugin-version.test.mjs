import "../plugins/selo-flow/tests/long-temp.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bump, release } from "./plugin-version.mjs";

const plugin = (fragments) => {
  const dir = mkdtempSync(join(tmpdir(), "plugin-version-"));
  mkdirSync(join(dir, ".claude-plugin"));
  writeFileSync(join(dir, ".claude-plugin", "plugin.json"), '{\n  "name": "p",\n  "version": "3.20.1",\n  "description": "d"\n}\n');
  writeFileSync(join(dir, "CHANGELOG.md"), "# Changelog\n\nIntro.\n\n## 2026-12-01 — p 3.20.1: old\n\nOld.\n");
  if (fragments) {
    mkdirSync(join(dir, "changelog.d"));
    for (const [n, t] of Object.entries(fragments)) writeFileSync(join(dir, "changelog.d", n), t);
  }
  return dir;
};

test("bump: major, minor, patch", () => {
  assert.deepEqual(["major", "minor", "patch"].map((l) => bump("3.20.1", l)), ["4.0.0", "3.21.0", "3.20.2"]);
});

test("release: the fragments folded under one new version, the highest level, newest first; plugin.json bumped; fragments gone", () => {
  const dir = plugin({ "a.md": "patch: a fix\n\nWhy a.\n", "b.md": "minor: a feature\n\nWhy b. Version {version}.\n" });
  try {
    const frag = (n) => join(dir, "changelog.d", n);
    assert.deepEqual(release(dir, [frag("b.md"), frag("a.md"), join(dir, "CHANGELOG.md")], "2026-12-10"), ["CHANGELOG.md", ".claude-plugin/plugin.json", "changelog.d/a.md", "changelog.d/b.md"]);
    assert.equal(readFileSync(join(dir, "CHANGELOG.md"), "utf8"), "# Changelog\n\nIntro.\n\n## 2026-12-10 — p 3.21.0: a fix\n\nWhy a.\n\n## 2026-12-10 — p 3.21.0: a feature\n\nWhy b. Version 3.21.0.\n\n## 2026-12-01 — p 3.20.1: old\n\nOld.\n");
    assert.equal(JSON.parse(readFileSync(join(dir, ".claude-plugin", "plugin.json"), "utf8")).version, "3.21.0");
    assert.ok(!existsSync(join(dir, "changelog.d", "a.md")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("release: no fragment writes nothing; a malformed one throws before any write", () => {
  const none = plugin(null);
  const bad = plugin({ "a.md": "A title without its level\n" });
  try {
    assert.deepEqual(release(none, [join(none, "changelog.d", "gone.md")]), []);
    assert.throws(() => release(bad, [join(bad, "changelog.d", "a.md")]), /changelog\.d\/a\.md: the first line/);
    assert.equal(JSON.parse(readFileSync(join(bad, ".claude-plugin", "plugin.json"), "utf8")).version, "3.20.1");
    assert.ok(existsSync(join(bad, "changelog.d", "a.md")));
  } finally {
    rmSync(none, { recursive: true, force: true });
    rmSync(bad, { recursive: true, force: true });
  }
});

test("release: a fragment not named (another session's, uncommitted) stays where it is, unfolded", () => {
  const dir = plugin({ "mine.md": "patch: mine\n", "theirs.md": "minor: theirs\n" });
  try {
    assert.deepEqual(release(dir, [join(dir, "changelog.d", "mine.md")], "2026-12-10"), ["CHANGELOG.md", ".claude-plugin/plugin.json", "changelog.d/mine.md"]);
    assert.equal(JSON.parse(readFileSync(join(dir, ".claude-plugin", "plugin.json"), "utf8")).version, "3.20.2", "their minor not counted");
    assert.doesNotMatch(readFileSync(join(dir, "CHANGELOG.md"), "utf8"), /theirs/);
    assert.equal(readFileSync(join(dir, "changelog.d", "theirs.md"), "utf8"), "minor: theirs\n");
    assert.deepEqual(release(dir), [], "none named: nothing written");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("release: no fragment but commit subjects: one patch, an entry each; ignored beside a fragment", () => {
  const dir = plugin({ "a.md": "minor: a feature\n" });
  try {
    assert.deepEqual(release(dir, [], "2026-12-10", ["fix(x): b", "fix(x): a"]), ["CHANGELOG.md", ".claude-plugin/plugin.json"]);
    assert.match(readFileSync(join(dir, "CHANGELOG.md"), "utf8"), /## 2026-12-10 — p 3\.20\.2: fix\(x\): b\n\n## 2026-12-10 — p 3\.20\.2: fix\(x\): a\n\n## 2026-12-01/);
    release(dir, [join(dir, "changelog.d", "a.md")], "2026-12-10", ["fix(x): c"]);
    assert.equal(JSON.parse(readFileSync(join(dir, ".claude-plugin", "plugin.json"), "utf8")).version, "3.21.0");
    assert.doesNotMatch(readFileSync(join(dir, "CHANGELOG.md"), "utf8"), /fix\(x\): c/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
