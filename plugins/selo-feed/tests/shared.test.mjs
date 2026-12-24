import "./long-temp.mjs";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readManifest } from "../scripts/manifest.mjs";

// selo-feed ships no skins: its copy reads a component's skin without checking it, or every skinned project errs.
test("the manifest copy reads a component's skin it does not ship", () => {
  const dir = mkdtempSync(join(tmpdir(), "selo-feed-skin-"));
  try {
    writeFileSync(join(dir, "selo.yaml"), "name: s\ncomponents:\n  - {name: web, path: web}\n");
    mkdirSync(join(dir, "web"));
    writeFileSync(join(dir, "web", "CLAUDE.md"), "```component\nkind: front\nskin: aurora\ncommands:\n  build: x\n```\n");
    assert.equal(readManifest(dir).components[0].skin, "aurora");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// A plugin cannot import another's files: selo-ops carries copies of selo's scripts. selo is the source;
// on a failure, copy the file over, in the same commit as the change to the source.
for (const name of ["manifest.mjs", "spec-check.mjs", "commit-hook.mjs", "slots.mjs"]) {
  test(`scripts/${name} is a byte-identical copy of selo's`, () => {
    const copy = readFileSync(new URL(`../scripts/${name}`, import.meta.url));
    const source = readFileSync(new URL(`../../selo-flow/scripts/${name}`, import.meta.url));
    assert.ok(copy.equals(source), `plugins/selo-feed/scripts/${name} differs from plugins/selo-flow/scripts/${name}: copy it over`);
  });
}
