import "./long-temp.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { companionBranchOf, fencedBlock, findHome, findPlanning, findRoot, headBranch, homeRecord, missingCompanion, parseYaml, readManifest, resolveEfforts, resolveModels, seloHome, stages, vaultHomeAt } from "../scripts/manifest.mjs";
import { detachedProject, detachedWorktree, git, partialProject, sharedProject, sharedWorktree, vaultProject, vaultWorktree } from "./fixtures/detached.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const example = join(here, "..", "examples", "two-components");

test("parseYaml: maps, lists, scalars, flow, comments", () => {
  const out = parseYaml(`
name: my-app   # a comment
count: 3
flag: true
nothing:
language:
  chat: fr
  repo: en
tags: [a, b, "c d"]
inline: { x: 1, y: [2, 3] }
components:
  - name: api
    path: src/api
    needs: []
  - name: web
    path: "src/web"
    needs: [api]
plain:
  - one
  - two
url: http://localhost:4200
`);
  assert.equal(out.name, "my-app");
  assert.equal(out.count, 3);
  assert.equal(out.flag, true);
  assert.equal(out.nothing, null);
  assert.deepEqual(out.language, { chat: "fr", repo: "en" });
  assert.deepEqual(out.tags, ["a", "b", "c d"]);
  assert.deepEqual(out.inline, { x: 1, y: [2, 3] });
  assert.deepEqual(out.components, [
    { name: "api", path: "src/api", needs: [] },
    { name: "web", path: "src/web", needs: ["api"] },
  ]);
  assert.deepEqual(out.plain, ["one", "two"]);
  assert.equal(out.url, "http://localhost:4200");
});

test("parseYaml: list at the key's indentation", () => {
  const out = parseYaml("items:\n- a\n- b\nnext: 1\n");
  assert.deepEqual(out, { items: ["a", "b"], next: 1 });
});

test("fencedBlock: picks the right language", () => {
  const md = "# T\n\n```yaml\nx: 1\n```\n\n```factory\nname: a\n```\n";
  assert.equal(fencedBlock(md, "factory"), "name: a\n");
  assert.equal(fencedBlock(md, "component"), null);
});

test("resolveModels: the person's preset and overrides, from the environment", () => {
  assert.deepEqual(resolveModels({}), { preset: "standard", planner: "opus", implementer: "opus", reviewer: "opus", runner: "haiku", explorer: "haiku", tester: "opus" });
  assert.equal(resolveModels({ SELO_MODELS: "lean" }).implementer, "sonnet");
  const custom = resolveModels({ SELO_MODEL_REVIEWER: "fable", SELO_MODEL_PLANNER: " fable " });
  assert.deepEqual([custom.reviewer, custom.planner, custom.implementer], ["fable", "fable", "opus"]);
  const lean = resolveModels({ SELO_MODELS: "lean", SELO_MODEL_RUNNER: "sonnet", SELO_MODEL_EXPLORER: "  " });
  assert.deepEqual([lean.preset, lean.implementer, lean.runner, lean.explorer], ["lean", "sonnet", "sonnet", "haiku"]);
  const warnings = [];
  const typo = resolveModels({ SELO_MODELS: "gold", SELO_MODEL_REVIEWER: "fable" }, warnings);
  assert.deepEqual([typo.preset, typo.implementer, typo.reviewer], ["standard", "opus", "fable"]);
  assert.deepEqual(warnings, ['SELO_MODELS: unknown preset "gold" (known: standard, lean; standard used)']);
});

const NO_EFFORT = { planner: null, implementer: null, reviewer: null, runner: null, explorer: null, tester: null };

test("the tester runs on the implementer's model and effort unless it has its own", () => {
  assert.equal(resolveModels({ SELO_MODELS: "lean" }).tester, "sonnet");
  assert.equal(resolveModels({ SELO_MODEL_IMPLEMENTER: "fable" }).tester, "fable");
  assert.equal(resolveModels({ SELO_MODEL_IMPLEMENTER: "fable", SELO_MODEL_TESTER: " sonnet " }).tester, "sonnet");
  assert.equal(resolveEfforts({ SELO_EFFORT_IMPLEMENTER: "high" }).tester, "high");
  assert.deepEqual(resolveEfforts({ SELO_EFFORT_TESTER: "low" }), { ...NO_EFFORT, tester: "low" }, "never the implementer's");
  const warnings = [];
  assert.equal(resolveEfforts({ SELO_EFFORT_IMPLEMENTER: "high", SELO_EFFORT_TESTER: "huge" }, warnings).tester, null);
  assert.equal(warnings.length, 1);
});

test("resolveEfforts: the person's effort per role, null when unset, blank or unknown, whatever the preset", () => {
  assert.deepEqual(resolveEfforts({}), NO_EFFORT);
  assert.deepEqual(resolveEfforts({ SELO_MODELS: "lean" }), NO_EFFORT, "a preset sets none");
  for (const level of ["low", "medium", "high", "xhigh", "max"]) assert.equal(resolveEfforts({ SELO_EFFORT_PLANNER: level }).planner, level);
  assert.deepEqual(resolveEfforts({ SELO_EFFORT_PLANNER: " high ", SELO_EFFORT_RUNNER: "low", SELO_EFFORT_EXPLORER: "  " }), { ...NO_EFFORT, planner: "high", runner: "low" });
  const warnings = [];
  assert.deepEqual(resolveEfforts({ SELO_EFFORT_REVIEWER: "huge", SELO_EFFORT_PLANNER: "max" }, warnings), { ...NO_EFFORT, planner: "max" });
  assert.deepEqual(warnings, ['SELO_EFFORT_REVIEWER: unknown effort "huge" (known: low, medium, high, xhigh, max; none passed)']);
});

test("readManifest: `efforts` beside `models`, an unknown one a warning", () => {
  assert.deepEqual(readManifest(example, { env: {} }).efforts, NO_EFFORT);
  const m = readManifest(example, { env: { SELO_EFFORT_REVIEWER: "xhigh", SELO_EFFORT_RUNNER: "huge" } });
  assert.deepEqual(m.efforts, { ...NO_EFFORT, reviewer: "xhigh" });
  assert.ok(m.warnings.some((w) => w.startsWith('SELO_EFFORT_RUNNER: unknown effort "huge"')));
});

test("readManifest: the example project", () => {
  const m = readManifest(join(example, "web"), { env: {} });
  assert.equal(m.root, example);
  assert.equal(m.name, "two-components");
  assert.equal(m.selo, "2.0.0");
  assert.equal(m.baseBranch, "main");
  assert.deepEqual(m.language, { chat: "fr", repo: "en" });
  assert.equal(m.models.preset, "standard");
  assert.equal(m.models.reviewer, "opus");
  assert.equal(m.components.length, 2);
  const [api, web] = m.components;
  assert.equal(api.kind, "api");
  assert.deepEqual(api.layers, ["Domain", "Application", "Api"]);
  assert.equal(api.handoff, "api/openapi.json");
  assert.equal(api.commands.build, "node scripts/echo.mjs build api");
  assert.equal(api.commands.serve, "node scripts/echo.mjs serve api");
  assert.equal(api.commands.demo, "node scripts/echo.mjs demo api");
  assert.equal(api.demoUrl, "http://localhost:3101", "demo_port from the component block");
  assert.equal(web.demoUrl, "http://localhost:5181", "demo_port from the manifest");
  assert.deepEqual([api.port, api.demoPort, web.port, web.demoPort], [3000, 3101, 4200, 5181], "base ports");
  assert.equal(m.slot, 0);
  assert.deepEqual(m.warnings, []);
  assert.equal(api.url, null, "no url: no browser test on the api stage");
  assert.equal(api.serveUrl, "http://localhost:3000");
  assert.equal(web.kind, "front");
  assert.deepEqual(web.needs, ["api"]);
  assert.equal(web.url, "http://localhost:4200");
  assert.equal(web.serveUrl, "http://localhost:4200");
  assert.equal(web.commands.prepare, "node scripts/echo.mjs prepare web");
  assert.equal(web.commands.serve, "node scripts/echo.mjs serve web");
  assert.equal(web.logins, ".claude/local/test-logins.md");
  assert.equal(web.skin, "modern");
  assert.equal(api.skin, null);
  assert.deepEqual(stages(m).map((c) => c.name), ["api", "web"]);
});

test("readManifest: port and demo_port give the urls (slot 0), a front with a port is browser-tested", () => {
  const dir = mkdtempSync(join(tmpdir(), "selo-ports-"));
  try {
    writeFileSync(join(dir, "selo.yaml"), "name: p\ncomponents:\n  - {name: api, path: api, port: 3000, demo_port: 3101}\n  - {name: web, path: web, port: 5173}\n");
    for (const [name, kind] of [["api", "api"], ["web", "front"]]) {
      mkdirSync(join(dir, name));
      const demo = name === "web" ? "demo_port: 5181\n" : "";
      writeFileSync(join(dir, name, "CLAUDE.md"), "```component\nkind: " + kind + "\n" + demo + "commands:\n  build: b\n```\n");
    }
    const [api, web] = readManifest(dir).components;
    assert.deepEqual([api.url, api.serveUrl, api.demoUrl], [null, "http://localhost:3000", "http://localhost:3101"]);
    assert.deepEqual([web.url, web.serveUrl, web.demoUrl], ["http://localhost:5173", "http://localhost:5173", "http://localhost:5181"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("readManifest: a slot shifts every url by 10 per slot, the base ports stay", () => {
  const [api, web] = readManifest(example, { slot: 2 }).components;
  assert.deepEqual([api.url, api.serveUrl, api.demoUrl], [null, "http://localhost:3020", "http://localhost:3121"]);
  assert.deepEqual([web.url, web.serveUrl, web.demoUrl], ["http://localhost:4220", "http://localhost:4220", "http://localhost:5201"]);
  assert.deepEqual([api.port, web.demoPort], [3000, 5181]);
});

test("readManifest: the 1.0 url keys are still read, a local one gives its port and shifts", () => {
  const dir = mkdtempSync(join(tmpdir(), "selo-urls-"));
  try {
    writeFileSync(join(dir, "selo.yaml"), "name: p\ncomponents:\n  - {name: api, path: api, serve_url: http://localhost:3000, demo_url: http://localhost:3101}\n  - {name: web, path: web, url: http://localhost:4200}\n  - {name: ext, path: ext, url: https://staging.example.com}\n");
    for (const name of ["api", "web", "ext"]) {
      mkdirSync(join(dir, name));
      writeFileSync(join(dir, name, "CLAUDE.md"), "```component\nkind: " + (name === "api" ? "api" : "front") + "\ncommands:\n  build: b\n```\n");
    }
    const [api, web, ext] = readManifest(dir, { slot: 1 }).components;
    assert.deepEqual([api.port, api.url, api.serveUrl, api.demoUrl], [3000, null, "http://localhost:3010", "http://localhost:3111"]);
    assert.deepEqual([web.port, web.url, web.serveUrl], [4200, "http://localhost:4210", "http://localhost:4210"]);
    assert.deepEqual([ext.port, ext.url, ext.serveUrl], [null, "https://staging.example.com", "https://staging.example.com"], "a url elsewhere stays as it is");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("readManifest: a skin the plugin does not ship is an error", () => {
  const dir = mkdtempSync(join(tmpdir(), "selo-skin-"));
  try {
    writeFileSync(join(dir, "selo.yaml"), "name: s\ncomponents:\n  - {name: web, path: web}\n");
    mkdirSync(join(dir, "web"));
    writeFileSync(join(dir, "web", "CLAUDE.md"), "```component\nkind: front\nskin: neon\ncommands:\n  build: x\n```\n");
    assert.throws(() => readManifest(dir), /unknown skin "neon"/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("stages: needs order and cycles", () => {
  const m = { components: [{ name: "b", needs: ["a"] }, { name: "a", needs: [] }] };
  assert.deepEqual(stages(m).map((c) => c.name), ["a", "b"]);
  assert.throws(() => stages({ components: [{ name: "a", needs: ["b"] }, { name: "b", needs: ["a"] }] }));
});

test("readManifest: errors", () => {
  assert.throws(() => readManifest("/"), /No selo.yaml/);
});

test("findRoot: the project's selo.yaml from any folder under it, never past a nested repository's boundary", () => {
  const dir = mkdtempSync(join(tmpdir(), "selo-root-"));
  try {
    writeFileSync(join(dir, "selo.yaml"), "name: outer\ncomponents:\n  - {name: a, path: a}\n");
    const nested = join(dir, "vendor", "inner");
    mkdirSync(join(nested, "src"), { recursive: true });
    assert.equal(findRoot(join(nested, "src")), dir, "no manifest below: the project's is found from a subfolder");
    mkdirSync(join(nested, ".git"));
    assert.equal(findRoot(join(nested, "src")), null, "a .git folder stops the walk");
    writeFileSync(join(nested, "selo.yaml"), "name: inner\ncomponents:\n  - {name: b, path: b}\n");
    assert.equal(findRoot(join(nested, "src")), nested, "the nested project's own manifest wins");
    writeFileSync(join(nested, "CLAUDE.md"), "```factory\nname: legacy\n```\n");
    assert.equal(readManifest(nested).name, "inner", "a ```factory block in CLAUDE.md is no longer a manifest");
    assert.equal(readManifest(nested).selo, null, "no selo key: a project from before 1.0.0");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a detached project: root and home from the root, a sub-folder, the home itself and a worktree; components from .selo/components/", () => {
  const { dir, home } = detachedProject();
  try {
    assert.equal(findRoot(dir), dir);
    assert.equal(findRoot(join(dir, "api")), dir, "from a sub-folder");
    assert.equal(findRoot(join(home, ".planning", "domain")), dir, "from inside .selo/: the checkout around it");
    assert.equal(findHome(join(dir, "api")), home);
    assert.equal(seloHome(dir), home);
    const m = readManifest(join(dir, "api"), { env: {} });
    assert.equal(m.root, dir);
    assert.equal(m.home, home);
    assert.equal(m.detached, true);
    assert.deepEqual([m.companion, m.folder, m.companionBranch], [home, null, "main"], "a companion of its own: folder-less");
    assert.equal(m.changelog, "fragments");
    const [api] = m.components;
    assert.equal(api.file, join(".selo", "components", "api.md"), "the team's api/CLAUDE.md is never read");
    assert.equal(api.missingFile, false);
    assert.equal(api.kind, "api");
    assert.deepEqual(api.commands, { build: "node -e 0", test: "t" });
    const wt = detachedWorktree(dir, "feature");
    assert.equal(findRoot(join(wt, "api")), wt);
    const w = readManifest(join(wt, "api"), { env: {} });
    assert.deepEqual([w.root, w.home, w.detached], [wt, join(wt, ".selo"), true]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a shared companion: the home is the project's folder, from the root, a sub-folder, .selo/, the folder and a worktree", () => {
  const { dir, home, companion } = sharedProject();
  try {
    for (const from of [dir, join(dir, "api"), companion, home, join(home, ".planning", "domain")]) assert.equal(findRoot(from), dir, from);
    assert.equal(seloHome(dir), home);
    assert.equal(findHome(join(dir, "api")), home);
    const m = readManifest(join(dir, "api"), { env: {} });
    assert.deepEqual([m.root, m.home, m.detached, m.companion, m.folder, m.companionBranch], [dir, home, true, companion, "d", "d/main"]);
    assert.equal(m.components[0].file, join(".selo", "d", "components", "api.md"));
    assert.equal(m.components[0].kind, "api");
    assert.ok(!m.warnings.some((w) => /no branch/.test(w)), "the project's branch d/main exists");
    git(companion, "branch", "-m", "d/main", "d/x");
    assert.ok(readManifest(dir, { env: {} }).warnings.some((w) => /no branch d\/main .*folder d\//.test(w)));
    git(companion, "branch", "-m", "d/x", "d/main");
    const wt = sharedWorktree(dir, "feature");
    assert.equal(findRoot(join(wt, "api")), wt);
    const w = readManifest(join(wt, "api"), { env: {} });
    assert.deepEqual([w.root, w.home, w.companion, w.folder, w.companionBranch], [wt, join(wt, ".selo", "d"), join(wt, ".selo"), "d", "d/main"]);
    const bare = join(dir, ".claude", "worktrees", "bare");
    git(dir, "worktree", "add", "-q", bare, "-b", "bare", "refs/heads/main");
    assert.deepEqual(missingCompanion(join(bare, "api")), { worktree: bare, base: dir }, "a worktree without its companion");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a shared companion with two projects' folders checked out is an error naming them", () => {
  const { dir, companion } = sharedProject();
  try {
    mkdirSync(join(companion, "other"));
    writeFileSync(join(companion, "other", "selo.yaml"), "name: other\ncomponents:\n  - {name: b, path: b}\n");
    assert.throws(() => seloHome(dir), /2 projects' folders \(d, other\)/);
    assert.throws(() => readManifest(dir, { env: {} }), /d, other/);
    assert.equal(findRoot(join(dir, "api")), dir, "the root is still found");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("planning (BR-41): the home by default, the root under planning: project, a bad value or an attached project warned and ignored", () => {
  const full = detachedProject();
  const partial = partialProject();
  const attached = mkdtempSync(join(tmpdir(), "selo-attached-"));
  try {
    const m = readManifest(full.dir, { env: {} });
    assert.equal(m.planning, full.home, "absent: the home");
    assert.equal(findPlanning(join(full.dir, "api")), full.home);
    const p = readManifest(join(partial.dir, "api"), { env: {} });
    assert.deepEqual([p.planning, p.home, p.detached], [partial.dir, partial.home, true]);
    assert.deepEqual(p.warnings, []);
    assert.equal(findPlanning(join(partial.dir, ".planning", "domain")), partial.dir);
    assert.equal(findPlanning(partial.home), partial.dir, "from the home: the checkout's root");
    const wt = detachedWorktree(partial.dir, "feature");
    assert.equal(readManifest(wt, { env: {} }).planning, wt, "a worktree: its own root");
    writeFileSync(join(full.home, "selo.yaml"), "name: d\nplanning: home\ncomponents:\n  - {name: api, path: api}\n");
    assert.deepEqual([readManifest(full.dir, { env: {} }).planning, readManifest(full.dir, { env: {} }).warnings], [full.home, []], "home: as absent");
    writeFileSync(join(full.home, "selo.yaml"), "name: d\nplanning: projet\ncomponents:\n  - {name: api, path: api}\n");
    const bad = readManifest(full.dir, { env: {} });
    assert.equal(bad.planning, full.home);
    assert.ok(bad.warnings.some((w) => /planning is home or project \("projet" ignored/.test(w)), bad.warnings.join());
    assert.equal(findPlanning(full.dir), full.home);
    writeFileSync(join(attached, "selo.yaml"), "name: a\nplanning: project\ncomponents:\n  - {name: a, path: a}\n");
    const a = readManifest(attached, { env: {} });
    assert.equal(a.planning, attached);
    assert.ok(a.warnings.some((w) => /planning: project is for a detached project/.test(w)), a.warnings.join());
  } finally {
    for (const d of [full.dir, partial.dir, attached]) rmSync(d, { recursive: true, force: true });
  }
});

test("an attached project is unchanged: home is the root, a stray .selo/ never wins over its selo.yaml", () => {
  const m = readManifest(join(example, "web"), { env: {} });
  assert.deepEqual([m.home, m.detached, m.components[0].file], [example, false, join(m.components[0].path, "CLAUDE.md")]);
  const dir = mkdtempSync(join(tmpdir(), "selo-attached-"));
  try {
    writeFileSync(join(dir, "selo.yaml"), "name: x\ncomponents:\n  - {name: a, path: a}\n");
    mkdirSync(join(dir, ".selo"));
    writeFileSync(join(dir, ".selo", "selo.yaml"), "name: other\ncomponents:\n  - {name: b, path: b}\n");
    const a = readManifest(dir, { env: {} });
    assert.deepEqual([a.name, a.home, a.detached], ["x", dir, false]);
    assert.equal(findRoot(join(dir, ".selo")), join(dir, ".selo"), "an attached root's .selo/ is a folder like another");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("readManifest: an unknown key is a warning, never an error", () => {
  const dir = mkdtempSync(join(tmpdir(), "selo-keys-"));
  try {
    writeFileSync(join(dir, "selo.yaml"), "name: x\ncolour: red\ncomponents:\n  - {name: a, path: a, demo: oops}\n");
    mkdirSync(join(dir, "a"));
    writeFileSync(join(dir, "a", "CLAUDE.md"), "```component\nkind: api\ncommands:\n  build: b\n  deploy: d\n```\n");
    assert.deepEqual(readManifest(dir).warnings, [
      'selo.yaml: unknown key "colour" (ignored)',
      'selo.yaml, component "a": unknown key "demo" (ignored)',
      `${join("a", "CLAUDE.md")}, commands: unknown key "deploy" (ignored)`,
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("readManifest: unknown language keys are warned, so are a demo without its address and the person's unknown preset", () => {
  const dir = mkdtempSync(join(tmpdir(), "selo-keys-"));
  try {
    writeFileSync(join(dir, "selo.yaml"), "name: x\nlanguage:\n  chat: fr\n  ui: fr\ncomponents:\n  - {name: a, path: a}\n");
    mkdirSync(join(dir, "a"));
    writeFileSync(join(dir, "a", "CLAUDE.md"), "```component\nkind: front\ncommands:\n  demo: npm run demo\n```\n");
    const m = readManifest(dir, { env: { SELO_MODELS: "gold" } });
    assert.equal(m.models.preset, "standard");
    assert.deepEqual(m.warnings, [
      'selo.yaml, language: unknown key "ui" (ignored)',
      `${join("a", "CLAUDE.md")}: commands.demo without demo_port (the browser test runs on the dev servers)`,
      'SELO_MODELS: unknown preset "gold" (known: standard, lean; standard used)',
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("readManifest: `models` is a person's setting since 2.8.0, an unknown key here", () => {
  const dir = mkdtempSync(join(tmpdir(), "selo-models-"));
  try {
    mkdirSync(join(dir, "a"));
    writeFileSync(join(dir, "a", "CLAUDE.md"), "```component\nkind: api\ncommands:\n  build: b\n```\n");
    writeFileSync(join(dir, "selo.yaml"), "name: x\nmodels:\n  preset: lean\n  reviewer: fable\ncomponents:\n  - {name: a, path: a}\n");
    const m = readManifest(dir, { env: { SELO_MODEL_PLANNER: "fable" } });
    assert.deepEqual([m.models.preset, m.models.implementer, m.models.reviewer, m.models.planner], ["standard", "opus", "opus", "fable"]);
    assert.deepEqual(m.warnings, ['selo.yaml: unknown key "models" (ignored)']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("readManifest: `routing` is a person's setting since 2.6.0, an unknown key here", () => {
  const dir = mkdtempSync(join(tmpdir(), "selo-routing-"));
  try {
    mkdirSync(join(dir, "a"));
    writeFileSync(join(dir, "a", "CLAUDE.md"), "```component\nkind: api\ncommands:\n  build: b\n```\n");
    writeFileSync(join(dir, "selo.yaml"), "name: x\nrouting: auto\ncomponents:\n  - {name: a, path: a}\n");
    const m = readManifest(dir);
    assert.equal(m.routing, undefined);
    assert.deepEqual(m.warnings, ['selo.yaml: unknown key "routing" (ignored)']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("readManifest: services, fixed_ports, reloads; `needs` may name a service, never a stage", () => {
  const dir = mkdtempSync(join(tmpdir(), "selo-services-"));
  const write = (top) => writeFileSync(join(dir, "selo.yaml"), `name: x\n${top}components:\n  - {name: a, path: a, port: 3000, needs: [store]}\n  - {name: b, path: b, needs: [a]}\n`);
  try {
    mkdirSync(join(dir, "a"));
    writeFileSync(join(dir, "a", "CLAUDE.md"), "```component\nkind: api\nreloads: true\ncommands:\n  build: b\n```\n");
    write("fixed_ports: true\nservices:\n  - name: store\n    port: 10000\n    start: npx store --dir .store\n    colour: red\n");
    const m = readManifest(dir, { slot: 3 });
    assert.deepEqual(m.services, [{ name: "store", port: 10000, start: "npx store --dir .store", path: "." }]);
    assert.deepEqual(m.components.map((c) => [c.needs, c.services, c.reloads]), [[[], ["store"], true], [["a"], [], false]]);
    assert.deepEqual(stages(m).map((c) => c.name), ["a", "b"]);
    assert.deepEqual([m.fixedPorts, m.slot, m.components[0].serveUrl], [true, 0, "http://localhost:3000"], "no shift, whatever the slot asked");
    assert.deepEqual(m.warnings, ['selo.yaml, service "store": unknown key "colour" (ignored)']);

    write("services:\n  - {name: b, port: 1, start: s}\n");
    assert.throws(() => readManifest(dir), /service "b" has the name of another service or component/);
    write("services:\n  - {name: ../x, port: 1, start: s}\n");
    assert.throws(() => readManifest(dir), /service #1 needs/);
    write("services:\n  - {name: store, start: s}\n");
    assert.throws(() => readManifest(dir), /service #1 needs/);
    write("fixed_ports: yes\n");
    assert.throws(() => readManifest(dir), /fixed_ports/);
    write("changelog: fragments-keep\nservices:\n  - {name: store, port: 1, start: s}\n");
    assert.equal(readManifest(dir).changelog, "fragments-keep");
    assert.equal(readManifest(example).changelog, "file", "the default: one changelog.md");
    write("changelog: fragment\n");
    assert.throws(() => readManifest(dir), /`changelog` is file, fragments, fragments-keep/);
    write("");
    assert.throws(() => readManifest(dir), /needs unknown component "store"/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a detached project: a worktree without its companion is named, a companion without the base branch warned", async () => {
  const { spawnSync } = await import("node:child_process");
  const { dir, home } = detachedProject({ manifest: "name: d\nbase_branch: develop\ncomponents:\n  - {name: api, path: api}\n" });
  try {
    assert.ok(readManifest(dir).warnings.some((w) => /no branch develop/.test(w)), "the companion's only branch is main");
    git(home, "branch", "develop");
    assert.ok(!readManifest(dir).warnings.some((w) => /no branch/.test(w)));
    const wt = join(dir, ".claude", "worktrees", "bare");
    git(dir, "worktree", "add", "-q", wt, "-b", "bare", "refs/heads/main");
    assert.deepEqual(missingCompanion(join(wt, "api")), { worktree: wt, base: dir });
    assert.equal(missingCompanion(dir), null, "the base checkout itself");
    assert.equal(missingCompanion(tmpdir()), null);
    const cli = spawnSync(process.execPath, [join(here, "..", "scripts", "manifest.mjs")], { cwd: wt, encoding: "utf8" });
    assert.equal(cli.status, 1);
    assert.match(cli.stderr, /without its companion: run `node \$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/landing\.mjs companion/);
    detachedWorktree(dir, "full");
    assert.equal(missingCompanion(join(dir, ".claude", "worktrees", "full")), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a home in the vault: read through the git folder's record, from the root, a sub-folder and a worktree", () => {
  const { parent, dir, vault, home } = vaultProject();
  try {
    assert.deepEqual(homeRecord(dir), { vault, folder: "d" });
    for (const from of [dir, join(dir, "api")]) assert.equal(findRoot(from), dir, from);
    assert.equal(findHome(join(dir, "api")), home);
    for (const from of [home, join(home, ".planning"), vault]) assert.equal(findRoot(from), null, `${from}: the vault's folder is no checkout root`);
    assert.throws(() => readManifest(home, { env: {} }));
    assert.deepEqual(vaultHomeAt(join(home, ".planning")), { home, companion: vault });
    assert.equal(vaultHomeAt(join(vault, "Daily")), null);
    const m = readManifest(join(dir, "api"), { env: {} });
    assert.deepEqual([m.root, m.home, m.detached, m.companion, m.folder, m.companionBranch, m.vault], [dir, home, true, vault, "Artefacts/d", "main", vault]);
    assert.equal(join(dir, m.components[0].file), join(home, "components", "api.md"));
    assert.equal(m.components[0].kind, "api");
    assert.equal(companionBranchOf(m, "feature"), "d/feature");
    assert.deepEqual(m.warnings, []);
    const wt = vaultWorktree(dir, vault, "feature");
    for (const from of [join(wt, "api"), join(wt, ".selo"), join(wt, ".selo", "Artefacts", "d", ".planning")]) assert.equal(findRoot(from), wt, from);
    const w = readManifest(join(wt, "api"), { env: {} });
    assert.deepEqual([w.root, w.home, w.companion, w.folder, w.companionBranch, w.vault], [wt, join(wt, ".selo", "Artefacts", "d"), join(wt, ".selo"), "Artefacts/d", "main", vault]);
    assert.equal(headBranch(join(wt, ".selo")), "d/feature");
    const bare = join(dir, ".claude", "worktrees", "bare");
    git(dir, "worktree", "add", "-q", bare, "-b", "bare", "refs/heads/main");
    assert.equal(findRoot(join(bare, "api")), null);
    assert.deepEqual(missingCompanion(join(bare, "api")), { worktree: bare, base: dir }, "a worktree without its vault worktree");
    git(vault, "checkout", "-q", "--detach");
    assert.ok(readManifest(dir, { env: {} }).warnings.some((w) => /the vault .* is on no branch/.test(w)));
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});

test("a home in the vault: a record without its folder's selo.yaml is no home; an attached root and a .selo/ home win", () => {
  const { parent, dir, home } = vaultProject();
  try {
    rmSync(join(home, "selo.yaml"));
    assert.equal(findRoot(dir), null);
    writeFileSync(join(home, "selo.yaml"), "name: d\ncomponents:\n  - {name: api, path: api}\n");
    mkdirSync(join(dir, ".selo"));
    writeFileSync(join(dir, ".selo", "selo.yaml"), "name: own\ncomponents:\n  - {name: api, path: api}\n");
    assert.equal(seloHome(dir), join(dir, ".selo"), "a .selo/ made before keeps working");
    writeFileSync(join(dir, "selo.yaml"), "name: attached\ncomponents:\n  - {name: api, path: api}\n");
    assert.equal(seloHome(dir), dir);
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});
