import "./long-temp.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { hookOutput, MAX_CONTEXT } from "../scripts/instructions.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, "..", "scripts", "instructions.mjs");
const hooks = JSON.parse(readFileSync(join(here, "..", "hooks", "hooks.json"), "utf8")).hooks;

const detached = () => {
  const dir = mkdtempSync(join(tmpdir(), "selo-instructions-"));
  mkdirSync(join(dir, ".git"));
  mkdirSync(join(dir, "api"));
  writeFileSync(join(dir, "CLAUDE.md"), "# The team's own\n");
  mkdirSync(join(dir, ".selo", "rules"), { recursive: true });
  writeFileSync(join(dir, ".selo", "selo.yaml"), "name: d\ncomponents:\n  - {name: api, path: api}\n");
  writeFileSync(join(dir, ".selo", "CLAUDE.md"), "# d\n\nTalk in French.\n");
  writeFileSync(join(dir, ".selo", "rules", "memory.md"), "# Team memory\n\n- A fact.\n");
  writeFileSync(join(dir, ".selo", "rules", "versioning.md"), '---\ndescription: "Versioning: the VERSION file"\npaths:\n  - "VERSION"\n  - ".planning/changelog.md"\n---\n\n# Versioning\n\nLong text.\n');
  return dir;
};

test("hookOutput: a detached project's .selo/CLAUDE.md and rules for a session and a subagent, a path-scoped rule as a pointer", () => {
  const dir = detached();
  try {
    for (const name of ["SessionStart", "SubagentStart"]) {
      const out = hookOutput({ hook_event_name: name, cwd: join(dir, "api") }).hookSpecificOutput;
      assert.equal(out.hookEventName, name);
      const text = out.additionalContext;
      assert.match(text, /^selo, a detached project/);
      assert.match(text, /## \.selo\/CLAUDE\.md\n\n# d\n\nTalk in French\./);
      assert.match(text, /- `\.selo\/rules\/memory\.md`: read it before the first change\./, "a rule as one line to read");
      assert.match(text, /- `\.selo\/rules\/versioning\.md` \(Versioning: the VERSION file\): read it before working on `VERSION`, `\.planning\/changelog\.md`\./);
      assert.doesNotMatch(text, /Long text|A fact|The team's own/, "no rule's body, nor the team's CLAUDE.md");
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("hookOutput: nothing in an attached project, outside a project, on another event or bad input", () => {
  const dir = detached();
  const attached = mkdtempSync(join(tmpdir(), "selo-instructions-"));
  try {
    mkdirSync(join(attached, ".git"));
    writeFileSync(join(attached, "selo.yaml"), "name: a\ncomponents:\n  - {name: api, path: api}\n");
    assert.equal(hookOutput({ hook_event_name: "SessionStart", cwd: attached }, {}), null);
    assert.equal(hookOutput({ hook_event_name: "SessionStart", cwd: tmpdir() }), null);
    assert.equal(hookOutput({ hook_event_name: "UserPromptSubmit", cwd: dir }), null);
    assert.equal(hookOutput(null), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(attached, { recursive: true, force: true });
  }
});

test("CLI and hooks.json: wired on SessionStart and SubagentStart, prints the context as JSON, exit 0", () => {
  for (const name of ["SessionStart", "SubagentStart"]) assert.ok(hooks[name].some((h) => h.hooks.some((c) => c.command.includes("scripts/instructions.mjs"))), name);
  const dir = detached();
  try {
    const run = (input) => spawnSync(process.execPath, [script], { input, encoding: "utf8" });
    const ok = run(JSON.stringify({ hook_event_name: "SubagentStart", cwd: dir }));
    assert.equal(ok.status, 0);
    assert.equal(JSON.parse(ok.stdout).hookSpecificOutput.hookEventName, "SubagentStart");
    const bad = run("not json");
    assert.deepEqual([bad.status, bad.stdout], [0, ""]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("hookOutput: under Claude Code's cap on a hook's context; a long CLAUDE.md as its head and a line to read it whole", () => {
  const dir = detached();
  const templates = join(here, "..", "templates");
  try {
    const context = () => hookOutput({ hook_event_name: "SessionStart", cwd: dir }).hookSpecificOutput.additionalContext;
    // A fresh home: the CLAUDE.md template with the detached block, and the rules templates.
    writeFileSync(join(dir, ".selo", "CLAUDE.md"), readFileSync(join(templates, "CLAUDE.md"), "utf8") + readFileSync(join(templates, "detached.md"), "utf8"));
    for (const name of ["memory.md", "planning.md"]) writeFileSync(join(dir, ".selo", "rules", name), readFileSync(join(templates, "rules", name), "utf8"));
    assert.ok(MAX_CONTEXT <= 8000);
    assert.ok(context().length <= MAX_CONTEXT, `a fresh home: ${context().length}`);
    writeFileSync(join(dir, ".selo", "CLAUDE.md"), "# Big\n\nFirst line kept.\n" + "A long line of instructions.\n".repeat(1000));
    const text = context();
    assert.ok(text.length <= MAX_CONTEXT, `${text.length}`);
    assert.match(text, /Read `\.selo\/CLAUDE\.md` whole before anything else/);
    assert.match(text, /First line kept\./);
    assert.match(text, /- `\.selo\/rules\/planning\.md`/, "the rules' lines kept after the cut");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("hookOutput under planning: project (BR-41): .planning/ named at the root, the project's own", async () => {
  const { partialProject, detachedProject } = await import("./fixtures/detached.mjs");
  const { dir, home } = partialProject();
  const full = detachedProject();
  try {
    for (const h of [home, full.home]) writeFileSync(join(h, "CLAUDE.md"), "# Home\n");
    const text = (cwd) => hookOutput({ hook_event_name: "SessionStart", cwd }).hookSpecificOutput.additionalContext;
    assert.match(text(dir), /its `\.planning\/…` \(specs, blueprints, mockups, changelog\) is the project's own, at the root/);
    assert.match(text(full.dir), /\(`\.planning\/…`, `selo\.yaml`, `VERSION`\) are under `\.selo\/`/, "a full detach unchanged");
  } finally {
    for (const d of [dir, full.dir]) rmSync(d, { recursive: true, force: true });
  }
});

// Selo Ops #297: the style reaches every agent that commits, with a skill or without.
test("hookOutput: SELO_COMMIT_MESSAGE short or subject is told to a session and a subagent of any selo project, detailed is not", () => {
  const dir = detached();
  const attached = mkdtempSync(join(tmpdir(), "selo-instructions-"));
  try {
    mkdirSync(join(attached, ".git"));
    writeFileSync(join(attached, "selo.yaml"), "name: a\ncomponents:\n  - {name: api, path: api}\n");
    const text = (cwd, style, name = "SessionStart") => hookOutput({ hook_event_name: name, cwd }, { SELO_COMMIT_MESSAGE: style })?.hookSpecificOutput.additionalContext ?? null;
    for (const name of ["SessionStart", "SubagentStart"]) {
      assert.match(text(attached, "short", name), /^selo commit messages \(SELO_COMMIT_MESSAGE=short[^\n]*one or two lines, what changed and why[^\n]*`Spec:` line[^\n]*stays/);
      assert.match(text(attached, "subject", name), /the subject alone/);
    }
    const rules = readFileSync(join(here, "..", "reference", "rules-commits.md"), "utf8");
    const limit = /It only shortens: [^\n]*/.exec(rules)?.[0];
    assert.ok(limit && text(attached, "short").includes(limit), "the same limit as rules-commits.md");
    for (const style of ["detailed", "", "long", undefined]) assert.equal(text(attached, style), null, String(style));
    const both = text(join(dir, "api"), "subject");
    assert.match(both, /^selo, a detached project/, "after the detached project's instructions");
    assert.match(both, /\n\nselo commit messages \(SELO_COMMIT_MESSAGE=subject/);
    writeFileSync(join(dir, ".selo", "CLAUDE.md"), "A long line of instructions.\n".repeat(1000));
    assert.ok(text(dir, "short").length < 10_000, "under Claude Code's cap");
    assert.equal(text(tmpdir(), "short"), null, "outside a selo project");
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(attached, { recursive: true, force: true });
  }
});

test("hookOutput: a worktree of a detached project without its companion is told to make it", async () => {
  const { detachedProject, git } = await import("./fixtures/detached.mjs");
  const { dir } = detachedProject();
  try {
    const wt = join(dir, ".claude", "worktrees", "bare");
    git(dir, "worktree", "add", "-q", wt, "-b", "bare", "refs/heads/main");
    const text = hookOutput({ hook_event_name: "SubagentStart", cwd: join(wt, "api") }).hookSpecificOutput.additionalContext;
    assert.match(text, /no companion/);
    assert.match(text, new RegExp(`landing\\.mjs companion ${wt.replace(/\\/g, "/").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("hookOutput: a shared companion's project names its folder: CLAUDE.md and rules under .selo/{folder}/", async () => {
  const { sharedProject } = await import("./fixtures/detached.mjs");
  const { dir, home } = sharedProject({ folder: "cookies" });
  try {
    mkdirSync(join(home, "rules"));
    writeFileSync(join(home, "CLAUDE.md"), "# cookies\n\nTalk in French.\n");
    writeFileSync(join(home, "rules", "memory.md"), "# Team memory\n");
    for (const cwd of [join(dir, "api"), join(dir, ".selo"), home]) {
      const text = hookOutput({ hook_event_name: "SessionStart", cwd }).hookSpecificOutput.additionalContext;
      assert.match(text, /selo home `\.selo\/cookies\/`, this project's folder of the shared companion `\.selo\/`/, cwd);
      assert.match(text, /are under `\.selo\/cookies\/`\./);
      assert.match(text, /## \.selo\/cookies\/CLAUDE\.md\n\n# cookies/);
      assert.match(text, /- `\.selo\/cookies\/rules\/memory\.md`: read it before the first change\./);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("hookOutput: a home in the vault gives its CLAUDE.md and rules, from the base checkout (absolute) and a worktree (.selo/Artefacts/{folder})", async () => {
  const { vaultProject, vaultWorktree, git } = await import("./fixtures/detached.mjs");
  const { parent, dir, vault, home } = vaultProject();
  try {
    mkdirSync(join(home, "rules"));
    writeFileSync(join(home, "CLAUDE.md"), "# d\n\nTalk in French.\n");
    writeFileSync(join(home, "rules", "memory.md"), "# Team memory\n");
    git(vault, "add", ".");
    git(vault, "commit", "-q", "-m", "claude");
    const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const at = home.replace(/\\/g, "/");
    const text = hookOutput({ hook_event_name: "SessionStart", cwd: join(dir, "api") }).hookSpecificOutput.additionalContext;
    assert.match(text, new RegExp(`selo home \`${esc(at)}/\`, this project's folder of the person's vault \`${esc(vault.replace(/\\/g, "/"))}\``));
    assert.match(text, new RegExp(`## ${esc(at)}/CLAUDE\\.md\n\n# d`));
    const wt = vaultWorktree(dir, vault, "feature");
    const w = hookOutput({ hook_event_name: "SubagentStart", cwd: wt }).hookSpecificOutput.additionalContext;
    assert.match(w, /are under `\.selo\/Artefacts\/d\/`\./);
    assert.match(w, /- `\.selo\/Artefacts\/d\/rules\/memory\.md`: read it before the first change\./);
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});
